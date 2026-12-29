#!/usr/bin/env node
/**
 * sync-version.mjs — stamp the current workspace version into README.md,
 * and (on request) keep its "N tests" figure and sub-package versions honest.
 *
 * Why: the README carries a prominent "vX.Y.Z — N tests, ..." line just under
 * the badges. Historically (pre-v4.4) it was hand-edited every release, and at
 * the v4.3.0 → v4.4.0 bump it drifted (INF-B-001). This script is the version
 * authority for that line — root package.json is authoritative, README is
 * generated.
 *
 * SCOPE (read this before assuming more than the code does): this script
 * owns exactly two figures — the README's version token and, on request, its
 * test-count figure. A prior audit (wave-1, F-006) found a coordinator brief
 * describing this script as stamping "root package.json → all 6 packages and
 * the README block" — that write authority does not exist in this file and
 * never has; it has no code path that touches any packages/<pkg>/package.json.
 * Whatever keeps those 6 files' versions at root's value (they all currently
 * match, verified while writing this note) is a different mechanism, owned by
 * whichever domain owns those files. `--check` now verifies (read-only) that
 * they still match root, specifically so that class of drift is CAUGHT
 * somewhere instead of silently assumed — but this script still has no write
 * path for it, on purpose: writing those files is not this file's job, and
 * inventing that job here would just move the "who owns this" question
 * rather than answer it.
 *
 * Contract:
 *   - The README must contain a single block delimited by
 *     <!-- version:start --> ... <!-- version:end -->.
 *   - That block's vX.Y.Z token and (with --sync-tests) "N tests" figure are
 *     rewritten. Everything else inside the block — package count, mode
 *     count, short descriptor — is preserved, still hand-curated per release.
 *
 * Usage:
 *   node scripts/sync-version.mjs
 *     Rewrite the vX.Y.Z token if it has drifted. Fast (no test execution) —
 *     this is the mode wired to npm `prebuild`, so it runs on every
 *     `npm run build` without taxing it. In CI / GITHUB_ACTIONS this write
 *     is a no-op (F-adf9c645) so prebuild cannot stamp the runner workspace
 *     and hide committed README drift from a later `--check`.
 *
 *   node scripts/sync-version.mjs --check [--vitest-report <path>]
 *     Exit non-zero if ANY of the following has drifted: the version token,
 *     the "N tests" figure (checked against a REAL measurement, not a
 *     literal), or any packages/*\/package.json version no longer matching
 *     root. Pass --vitest-report <path> (or --vitest-report=<path>) to reuse
 *     an existing Vitest JSON report instead of spawning a second Vitest run.
 *     This is the CI gate — run it as its own explicit step, not via
 *     prebuild (see "why measuring is not part of the default write" below).
 *
 *   node scripts/sync-version.mjs --sync-tests [--vitest-report <path>]
 *     Re-measure the real vitest test count (runs the full suite unless
 *     --vitest-report <path> is provided) and stamp BOTH the version token
 *     and the "N tests" figure. This is the manual, deliberate "make the
 *     README honest before a release" step — the "write" side the coordinator
 *     asked to keep manual rather than wiring into prebuild.
 *
 * Why measuring the test count is not part of the default/prebuild write:
 * getting a REAL count means actually running the suite
 * (`vitest run --reporter=json`), which is not free — measured directly
 * while building this capability: ~4s wall-clock for a single representative
 * package alone (packages/export-unreal/src — 7 files, 122 tests, most of it
 * fixed per-invocation startup cost), and ~5s for the FULL suite (136 files,
 * ~2450 tests at time of writing). Five seconds is fast in absolute terms,
 * but `prebuild` fires before EVERY `npm run build`, including routine local
 * and incremental builds — taxing all of those with a full test run for a
 * figure that only needs to be current at release time is the wrong trade
 * regardless of how fast that run is; it duplicates what CI's own `npm test`
 * step already does, on a hook that has nothing to do with testing. So:
 * `--check` pays the measurement cost (as an explicit, opt-in CI step, never
 * via prebuild), the default write does not,
 * and `--sync-tests` is the explicit manual trigger for the write side. An
 * honest gated number beats an ungated one either way.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const thisFile = fileURLToPath(import.meta.url);
const here = dirname(thisFile);
const repoRoot = process.env.WORLD_FORGE_SYNC_VERSION_ROOT
  ? resolve(process.env.WORLD_FORGE_SYNC_VERSION_ROOT)
  : resolve(here, '..');
const pkgPath = resolve(repoRoot, 'package.json');
const readmePath = resolve(repoRoot, 'README.md');

/**
 * F-36fb1605: Verify that a Vitest JSON report represents a clean, passing run
 * before trusting `numTotalTests` for `--check` or `--sync-tests`.
 */
export function evaluateVitestReport(report, exitStatus = 0) {
  if (
    !report ||
    typeof report !== 'object' ||
    typeof report.numTotalTests !== 'number' ||
    !Number.isFinite(report.numTotalTests) ||
    report.numTotalTests < 0
  ) {
    return {
      ok: false,
      exitCode: 2,
      error: '[sync-version] vitest JSON report had no numeric numTotalTests field.',
    };
  }
  const failedTests = typeof report.numFailedTests === 'number' ? report.numFailedTests : 0;
  const failedSuites = typeof report.numFailedTestSuites === 'number' ? report.numFailedTestSuites : 0;
  if (exitStatus !== 0 || report.success === false || failedTests > 0 || failedSuites > 0) {
    return {
      ok: false,
      exitCode: 1,
      error:
        `[sync-version] vitest suite failed while measuring test count ` +
        `(exit=${exitStatus}, success=${String(report.success)}, ` +
        `failedTests=${failedTests}, failedSuites=${failedSuites}). ` +
        `Refusing to trust or stamp test count from a failing run.`,
    };
  }
  return { ok: true, count: report.numTotalTests };
}

export const TESTS_COUNT_REGEX = /(?<![\d,])(\d{1,3}(?:,\d{3})+|\d+)(\s+tests\b)/;

/**
 * F-6c2a00a6: Match and optionally rewrite the "N tests" token inside README's
 * version block. Handles both plain ("4031 tests") and comma-grouped
 * ("4,031 tests") counts, comparing numeric values after stripping commas and
 * preserving the existing comma-formatting style when rewriting.
 */
export function syncTestCountInBlock(block, measuredCount) {
  const match = TESTS_COUNT_REGEX.exec(block);
  if (!match) {
    return { found: false, drifted: false, currentCount: null, nextBlock: block };
  }
  const [, currentToken, suffix] = match;
  const parsedCurrent = Number(currentToken.replaceAll(',', ''));
  const formattedNext = currentToken.includes(',')
    ? String(measuredCount).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    : String(measuredCount);
  const drifted = parsedCurrent !== measuredCount;
  if (!drifted) {
    return { found: true, drifted: false, currentCount: currentToken, nextBlock: block };
  }
  const nextBlock =
    block.slice(0, match.index) +
    `${formattedNext}${suffix}` +
    block.slice(match.index + match[0].length);
  return { found: true, drifted: true, currentCount: currentToken, nextBlock };
}

/**
 * F-6599865e: Build actionable remediation hints for `sync-version --check`
 * failures, including when only sub-package manifests drifted from root.
 */
export function formatDriftRemediation({
  version,
  versionDrifted,
  testCountDrifted,
  subPackageMismatches,
}) {
  const hints = [];
  if (versionDrifted || testCountDrifted) {
    hints.push(`Run: node scripts/sync-version.mjs${testCountDrifted ? ' --sync-tests' : ''}`);
  }
  if (Array.isArray(subPackageMismatches) && subPackageMismatches.length > 0) {
    hints.push(
      `Align the mismatched packages/*/package.json "version" field(s) to match root v${version} ` +
        `(sync-version.mjs only updates README.md).`
    );
  }
  return hints;
}

const KNOWN_FLAGS = new Set(['--check', '--sync-tests', '--vitest-report', '--help', '-h']);

/**
 * 225b6d60: Parse CLI arguments explicitly so `--vitest-report <path>` and
 * `--vitest-report=<path>` validate missing values, flag collisions, and
 * unknown flags before touching any files or spawning Vitest.
 */
export function parseCliArgs(argv) {
  let check = false;
  let syncTests = false;
  let help = false;
  let vitestReportPath = null;
  const unknownFlags = [];
  const unexpectedArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--check') {
      check = true;
      continue;
    }
    if (arg === '--sync-tests') {
      syncTests = true;
      continue;
    }
    if (arg === '--vitest-report') {
      if (vitestReportPath !== null) {
        return {
          ok: false,
          exitCode: 2,
          error: '[sync-version] --vitest-report may only be specified once.',
        };
      }
      const next = argv[i + 1];
      if (!next || next.trim() === '' || next.startsWith('-')) {
        return {
          ok: false,
          exitCode: 2,
          error: '[sync-version] --vitest-report requires a file path.',
        };
      }
      vitestReportPath = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--vitest-report=')) {
      if (vitestReportPath !== null) {
        return {
          ok: false,
          exitCode: 2,
          error: '[sync-version] --vitest-report may only be specified once.',
        };
      }
      const value = arg.slice('--vitest-report='.length);
      if (!value || value.trim() === '' || value.startsWith('-')) {
        return {
          ok: false,
          exitCode: 2,
          error: '[sync-version] --vitest-report requires a file path.',
        };
      }
      vitestReportPath = value;
      continue;
    }
    if (arg.startsWith('-')) {
      if (!KNOWN_FLAGS.has(arg)) {
        unknownFlags.push(arg);
      }
      continue;
    }
    unexpectedArgs.push(arg);
  }

  if (help) {
    return { ok: true, help: true, check, syncTests, vitestReportPath };
  }
  if (unknownFlags.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      error: `[sync-version] unknown flag: ${unknownFlags.join(', ')}`,
    };
  }
  if (unexpectedArgs.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      error: `[sync-version] unexpected argument: ${unexpectedArgs.join(', ')}`,
    };
  }
  // F-36fb1605: --check (read-only gate) and --sync-tests (write) are mutually exclusive.
  if (check && syncTests) {
    return {
      ok: false,
      exitCode: 2,
      error: '[sync-version] --check and --sync-tests cannot be combined.',
    };
  }
  if (vitestReportPath !== null && !check && !syncTests) {
    return {
      ok: false,
      exitCode: 2,
      error: '[sync-version] --vitest-report requires --check or --sync-tests.',
    };
  }
  return { ok: true, help: false, check, syncTests, vitestReportPath };
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(thisFile);
  } catch {
    return resolve(process.argv[1]) === resolve(thisFile);
  }
}

if (isExecutedDirectly()) {
  runCli();
}

function runCli() {
const argv = process.argv.slice(2);

// F-2c5673a7: --help/-h used to fall through to WRITE mode (and locally stamp
// README.md). Unknown flags did the same. Print the three modes and leave
// the tree untouched.
const USAGE = `Usage:
  node scripts/sync-version.mjs
    Rewrite the vX.Y.Z token if it has drifted. Fast (no test execution) —
    this is the mode wired to npm \`prebuild\`, so it runs on every
    \`npm run build\` without taxing it. In CI / GITHUB_ACTIONS this write
    is a no-op (F-adf9c645) so prebuild cannot stamp the runner workspace
    and hide committed README drift from a later --check.

  node scripts/sync-version.mjs --check [--vitest-report <path>]
    Exit non-zero if ANY of the following has drifted: the version token,
    the "N tests" figure (checked against a REAL measurement, not a
    literal), or any packages/*/package.json version no longer matching
    root. This is the CI gate — run it as its own explicit step, not via
    prebuild.

  node scripts/sync-version.mjs --sync-tests [--vitest-report <path>]
    Re-measure the real vitest test count (runs the full suite unless
    --vitest-report is provided) and stamp BOTH the version token and the
    "N tests" figure. This is the manual, deliberate "make the README honest
    before a release" step — the write side the coordinator asked to keep
    manual rather than wiring into prebuild.

  Options:
    --vitest-report <path>  (also --vitest-report=<path>)
      Read an existing Vitest JSON reporter output file (produced by
      \`vitest run --reporter=json --outputFile.json=<path>\`) instead of
      spawning a second Vitest run. Validated via evaluateVitestReport()
      before trusting numTotalTests.

  node scripts/sync-version.mjs --help
    Print this help and exit 0.`;

const parsed = parseCliArgs(argv);
if (!parsed.ok) {
  console.error(parsed.error);
  console.error(USAGE);
  process.exit(parsed.exitCode);
}
if (parsed.help) {
  console.log(USAGE);
  process.exit(0);
}

const CHECK = parsed.check;
const SYNC_TESTS = parsed.syncTests;
const VITEST_REPORT_PATH = parsed.vitestReportPath;

// F-adf9c645: default (write) mode used to stamp README during `npm prebuild`,
// which CI runs before `npm run check-version`. --check then compared against
// the already-rewritten file and could not see committed README drift.
const IN_CI = process.env.CI === 'true' || process.env.CI === '1' || Boolean(process.env.GITHUB_ACTIONS);

if (!CHECK && IN_CI) {
  // Refuse every write path in CI (default stamp and --sync-tests) before
  // reading repo files or running Vitest. --check is the only CI-safe mode:
  // a read-only comparison against the committed README.
  console.log(
    `[sync-version] CI/GITHUB_ACTIONS set — refusing to write README.md. ` +
      `Use --check to compare the committed README against package.json.`
  );
  process.exit(0);
}

let pkg;
try {
  pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
} catch (err) {
  console.error(
    `[sync-version] could not read or parse root package.json (${pkgPath}): ${err instanceof Error ? err.message : err}`
  );
  process.exit(2);
}
if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
  console.error(`[sync-version] root package.json (${pkgPath}) must be a JSON object.`);
  process.exit(2);
}
const version = pkg.version;
if (!version) {
  console.error('[sync-version] root package.json has no version field');
  process.exit(2);
}

let readme;
try {
  readme = readFileSync(readmePath, 'utf8');
} catch (err) {
  console.error(
    `[sync-version] could not read README.md (${readmePath}): ${err instanceof Error ? err.message : err}`
  );
  process.exit(2);
}
const START = '<!-- version:start -->';
const END = '<!-- version:end -->';
const startIdx = readme.indexOf(START);
const endIdx = readme.indexOf(END);
if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
  console.error(
    `[sync-version] README.md is missing the <!-- version:start --> / <!-- version:end --> block.\n` +
      `Add one around the "v${version} — ..." line so this script can keep it current.`
  );
  process.exit(2);
}

const before = readme.slice(0, startIdx + START.length);
const after = readme.slice(endIdx);
const inner = readme.slice(startIdx + START.length, endIdx);

// ── Version token ─────────────────────────────────────────────
// Replace the first vX.Y.Z(-prerelease)? token inside the block. This
// preserves the surrounding "— N tests, ..." copy, which stays hand-curated
// per release except for the "N tests" figure itself (see below).
const versionRegex = /v\d+\.\d+\.\d+(?:-[\w.]+)?/;
if (!versionRegex.test(inner)) {
  console.error('[sync-version] version block does not contain a vX.Y.Z token to replace.');
  process.exit(2);
}
let nextInner = inner.replace(versionRegex, `v${version}`);
const versionDrifted = nextInner !== inner;

// ── Test count ────────────────────────────────────────────────
// Only measured when asked (--check or --sync-tests) — see the header for
// why this doesn't run on every bare invocation.
let testCountDrifted = false;
let currentTestCount = null;
let measuredCount = null;

if (CHECK || SYNC_TESTS) {
  if (!TESTS_COUNT_REGEX.test(inner)) {
    console.error('[sync-version] version block does not contain an "N tests" figure to check/replace.');
    process.exit(2);
  }
  measuredCount = VITEST_REPORT_PATH !== null ? readVitestReport(VITEST_REPORT_PATH) : measureTestCount();
  const synced = syncTestCountInBlock(nextInner, measuredCount);
  currentTestCount = synced.currentCount;
  testCountDrifted = synced.drifted;
  if (SYNC_TESTS) nextInner = synced.nextBlock;
}

// ── Sub-package version consistency (read-only — --check only) ──
// See the SCOPE note above: this script verifies but does not write these.
const subPackageMismatches = CHECK ? checkSubPackageVersions() : [];

// ── Report / gate / write ────────────────────────────────────────
if (CHECK) {
  const problems = [];
  if (versionDrifted) {
    problems.push(`version token is stale — expected v${version}.`);
  }
  if (testCountDrifted) {
    problems.push(
      `test count is stale — README says "${currentTestCount ?? '?'} tests", vitest reports ${measuredCount}.`
    );
  }
  for (const m of subPackageMismatches) {
    problems.push(`sub-package version drift: ${m}`);
  }

  if (problems.length === 0) {
    console.log(
      `[sync-version] README matches package.json v${version}` +
        (measuredCount !== null ? ` and vitest's real count (${measuredCount} tests)` : '') +
        `. All packages/*/package.json versions match root.`
    );
    process.exit(0);
  }

  console.error('[sync-version] drift detected:');
  for (const p of problems) console.error(`  - ${p}`);
  const hints = formatDriftRemediation({
    version,
    versionDrifted,
    testCountDrifted,
    subPackageMismatches,
  });
  if (hints.length > 0) {
    console.error(`\n${hints.join('\n')}`);
  }
  process.exit(1);
}

if (nextInner === inner) {
  console.log(`[sync-version] README already matches v${version}${SYNC_TESTS ? ' and the measured test count' : ''}.`);
  process.exit(0);
}

writeFileSync(readmePath, before + nextInner + after);
console.log(
  `[sync-version] README.md stamped: version v${version}` +
    (SYNC_TESTS ? `, test count ${measuredCount}.` : '.')
);

// ── Helpers ───────────────────────────────────────────────────

/**
 * 225b6d60: Read and validate an existing Vitest JSON reporter output file so
 * CI (and local workflows) can verify or stamp README test counts without
 * spawning a second full Vitest run.
 */
function readVitestReport(reportPath) {
  const resolvedPath = resolve(reportPath);
  let raw;
  try {
    raw = readFileSync(resolvedPath, 'utf8');
  } catch (err) {
    console.error(
      `[sync-version] could not read vitest report (${resolvedPath}): ${err instanceof Error ? err.message : err}`
    );
    process.exit(2);
  }

  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    console.error(
      `[sync-version] could not parse vitest JSON report (${resolvedPath}): ${err instanceof Error ? err.message : err}`
    );
    process.exit(2);
  }

  const verdict = evaluateVitestReport(report, 0);
  if (!verdict.ok) {
    console.error(verdict.error);
    process.exit(verdict.exitCode);
  }
  return verdict.count;
}

/**
 * Run the full vitest suite with the JSON reporter and return the real
 * `numTotalTests` count. Invoked via `node <resolved vitest.mjs path>`
 * (execFileSync + process.execPath), NOT `npx vitest` / a shell string —
 * `npx`/`vitest` resolve to `.cmd` shims on Windows that execFile can't run
 * without `shell: true`, and a shell string reintroduces the
 * unquoted-interpolation class of bug this repo's own dogfood harness was
 * just fixed for (see dogfood/run-godot-smoke.ts). Resolving vitest's own
 * bin entry and handing it to `node` directly sidesteps both problems on
 * every platform.
 */
function measureTestCount() {
  let vitestBin;
  try {
    // vitest 4 no longer exports './vitest.mjs'; './package.json' is exported in
    // both 3 and 4, so read the bin entry from there.
    const vitestPkgPath = fileURLToPath(import.meta.resolve('vitest/package.json'));
    const vitestPkg = JSON.parse(readFileSync(vitestPkgPath, 'utf8'));
    const binRel = typeof vitestPkg.bin === 'string' ? vitestPkg.bin : vitestPkg.bin.vitest;
    vitestBin = resolve(dirname(vitestPkgPath), binRel);
  } catch (err) {
    console.error(`[sync-version] could not resolve vitest to measure the test count: ${err.message}`);
    process.exit(2);
  }

  let stdout;
  let exitStatus = 0;
  const configPath = existsSync(resolve(repoRoot, 'vitest.config.ts'))
    ? resolve(repoRoot, 'vitest.config.ts')
    : resolve(repoRoot, 'vitest.config.mjs');
  try {
    stdout = execFileSync(
      process.execPath,
      [vitestBin, 'run', '--reporter=json', '--config', configPath],
      { cwd: repoRoot, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
    );
  } catch (err) {
    exitStatus = typeof err.status === 'number' && err.status !== 0 ? err.status : 1;
    stdout = err.stdout;
    if (!stdout) {
      console.error(`[sync-version] running vitest to measure the test count failed with no output: ${err.message}`);
      process.exit(2);
    }
  }

  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    console.error('[sync-version] could not parse vitest --reporter=json output while measuring the test count.');
    process.exit(2);
  }
  const verdict = evaluateVitestReport(report, exitStatus);
  if (!verdict.ok) {
    console.error(verdict.error);
    process.exit(verdict.exitCode);
  }
  return verdict.count;
}

/** Read-only: list packages/*\/package.json versions that don't match root. */
function checkSubPackageVersions() {
  const packagesDir = resolve(repoRoot, 'packages');
  const mismatches = [];
  if (!existsSync(packagesDir)) return mismatches;

  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const subPkgPath = join(packagesDir, entry.name, 'package.json');
    if (!existsSync(subPkgPath)) continue;
    let subPkg;
    try {
      subPkg = JSON.parse(readFileSync(subPkgPath, 'utf8'));
    } catch (err) {
      mismatches.push(`packages/${entry.name}/package.json could not be parsed: ${err.message}`);
      continue;
    }
    if (subPkg.version !== version) {
      mismatches.push(`packages/${entry.name} is v${subPkg.version ?? '(missing)'}, expected v${version}`);
    }
  }
  return mismatches;
}
}
