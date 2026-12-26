#!/usr/bin/env node
// check-pack.mjs — F-c3504879 / F-d557e320: SHIP_GATE D runs `npm pack --dry-run`
// and verifies required files, declared entrypoints (main/types/bin/exports),
// forbidden test/logo/translation artifacts, and tarball size budgets.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const root = process.env.WORLD_FORGE_CHECK_PACK_ROOT
  ? resolve(process.env.WORLD_FORGE_CHECK_PACK_ROOT)
  : join(dirname(thisFile), '..');
const packagesDir = join(root, 'packages');
const required = ['README.md', 'LICENSE'];
const MAX_TARBALL_BYTES = 1_150_000;
const MAX_UNPACKED_BYTES = 3_500_000;
const NPM_PACK_TIMEOUT_MS = 60_000;

function resolveNpmCliJs() {
  const candidates = [];
  if (process.env.npm_execpath && /\.[cm]?js$/i.test(process.env.npm_execpath)) {
    candidates.push(process.env.npm_execpath);
  }
  const execDir = dirname(process.execPath);
  candidates.push(
    join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(execDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function runNpmPackDryRunJson(pkgDir) {
  const npmCliJs = resolveNpmCliJs();
  const opts = {
    cwd: pkgDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: NPM_PACK_TIMEOUT_MS,
  };
  if (npmCliJs) {
    return execFileSync(process.execPath, [npmCliJs, 'pack', '--dry-run', '--json'], opts);
  }
  if (process.platform === 'win32') {
    return execFileSync(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', 'npm pack --dry-run --json'],
      opts,
    );
  }
  return execFileSync('npm', ['pack', '--dry-run', '--json'], opts);
}

/**
 * F-d557e320: Extract the trailing JSON payload from `npm pack --dry-run --json`
 * even when `prepack` / `prepare` hooks emit non-JSON stdout lines beforehand.
 */
export function parsePackJson(raw) {
  const trimmed = String(raw).trim();
  if (!trimmed) {
    throw new SyntaxError('Empty output from npm pack --dry-run --json');
  }
  try {
    return JSON.parse(trimmed);
  } catch (directErr) {
    for (let idx = trimmed.indexOf('['); idx !== -1; idx = trimmed.indexOf('[', idx + 1)) {
      try {
        const candidate = JSON.parse(trimmed.slice(idx));
        if (
          Array.isArray(candidate)
          && candidate.length > 0
          && typeof candidate[0] === 'object'
          && candidate[0] !== null
        ) {
          return candidate;
        }
      } catch {
        // Keep scanning for the trailing JSON array start.
      }
    }
    for (let idx = trimmed.indexOf('{'); idx !== -1; idx = trimmed.indexOf('{', idx + 1)) {
      try {
        const candidate = JSON.parse(trimmed.slice(idx));
        if (typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)) {
          return candidate;
        }
      } catch {
        // Keep scanning for a trailing JSON object.
      }
    }
    throw directErr;
  }
}

function normalizePackTarget(target) {
  return target.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * F-d557e320 / F-9bbb1236: Collect every relative file target declared in `main`,
 * `module`, `browser`, `types`, `typings`, `typesVersions`, `bin`, and `exports`
 * so broken entrypoints cannot ship in a tarball.
 */
export function collectDeclaredEntrypoints(pkg) {
  const results = [];
  if (!pkg || typeof pkg !== 'object') return results;

  const pushTarget = (label, value) => {
    if (typeof value !== 'string') return;
    const normalized = normalizePackTarget(value);
    if (!normalized) return;
    results.push({ label, target: normalized });
  };

  pushTarget('main', pkg.main);
  pushTarget('module', pkg.module);
  if (typeof pkg.browser === 'string') {
    pushTarget('browser', pkg.browser);
  } else if (pkg.browser && typeof pkg.browser === 'object' && !Array.isArray(pkg.browser)) {
    for (const [key, val] of Object.entries(pkg.browser)) {
      if (typeof val === 'string') {
        pushTarget(`browser["${key}"]`, val);
      }
    }
  }
  pushTarget('types', pkg.types);
  pushTarget('typings', pkg.typings);

  if (pkg.typesVersions && typeof pkg.typesVersions === 'object' && !Array.isArray(pkg.typesVersions)) {
    for (const [range, mappings] of Object.entries(pkg.typesVersions)) {
      if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) continue;
      for (const [pattern, targets] of Object.entries(mappings)) {
        if (!Array.isArray(targets)) continue;
        for (let i = 0; i < targets.length; i++) {
          pushTarget(`typesVersions["${range}"]["${pattern}"][${i}]`, targets[i]);
        }
      }
    }
  }

  if (typeof pkg.bin === 'string') {
    pushTarget('bin', pkg.bin);
  } else if (pkg.bin && typeof pkg.bin === 'object' && !Array.isArray(pkg.bin)) {
    for (const [binName, binPath] of Object.entries(pkg.bin)) {
      pushTarget(`bin.${binName}`, binPath);
    }
  }

  const walkExports = (node, label) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      pushTarget(label, node);
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walkExports(node[i], `${label}[${i}]`);
      }
      return;
    }
    if (typeof node === 'object') {
      for (const [key, val] of Object.entries(node)) {
        const nextLabel = key.startsWith('.') ? `exports["${key}"]` : `${label}.${key}`;
        walkExports(val, nextLabel);
      }
    }
  };

  if (pkg.exports !== undefined) {
    walkExports(pkg.exports, 'exports');
  }

  return results;
}

export function isForbiddenPackFile(p) {
  return (
    p === 'logo.png'
    || p === 'public/logo.png'
    || p === 'dist/logo.png'
    || /^README\..+\.md$/.test(p)
    || /^dist\/__tests__\//.test(p)
    || /(?:^|\/)__tests__\//.test(p)
    || /\.test\.(?:d\.[cm]?ts|[cm]?[jt]sx?)(?:\.map)?$/.test(p)
  );
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return `${String(bytes)} B`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`;
  return `${bytes} B`;
}

export function formatPackSummaryLine(fileCount, size, unpackedSize) {
  const tarballTag = size >= 1_000 ? `tarball ${formatBytes(size)}, ` : '';
  const unpackedTag = unpackedSize >= 1_000
    ? `unpacked ${formatBytes(unpackedSize)} (${unpackedSize} bytes)`
    : `unpacked ${unpackedSize} bytes`;
  return `  ok ${fileCount} files (${size} bytes) — ${tarballTag}${unpackedTag}`;
}

export function validatePackManifest(pkg, packInfo) {
  const { files, size, unpackedSize } = packInfo;
  const fileSet = new Set(files);
  const missingSet = new Set();

  const claimsDist = Array.isArray(pkg.files) && pkg.files.some((f) => f === 'dist' || f === 'dist/');
  if (claimsDist && !files.some((p) => p === 'dist' || p.startsWith('dist/'))) {
    missingSet.add('dist/ (listed in files but not in the tarball)');
  }
  for (const need of required) {
    if (!fileSet.has(need)) missingSet.add(need);
  }

  for (const { label, target } of collectDeclaredEntrypoints(pkg)) {
    if (target.includes('*')) {
      const pattern = new RegExp(
        '^' + target.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$',
      );
      if (!files.some((f) => pattern.test(f))) {
        missingSet.add(`${target} (declared in ${label})`);
      }
    } else if (!fileSet.has(target)) {
      missingSet.add(`${target} (declared in ${label})`);
    }
  }

  if (pkg.name === '@world-forge/editor' && claimsDist) {
    if (!fileSet.has('dist/index.html')) {
      missingSet.add('dist/index.html');
    }
    if (!files.some((p) => /^dist\/assets\/.+\.js$/.test(p))) {
      missingSet.add('dist/assets/*.js');
    }
  }

  const forbiddenSet = new Set(files.filter(isForbiddenPackFile));
  if (pkg.name === '@world-forge/editor') {
    for (const p of files) {
      if (/\.map$/i.test(p)) forbiddenSet.add(p);
    }
  }
  const forbidden = [...forbiddenSet];
  const sizeErrors = [];
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    sizeErrors.push(`invalid or missing tarball size (${String(size)})`);
  } else if (size > MAX_TARBALL_BYTES) {
    sizeErrors.push(`tarball size ${size} bytes (${formatBytes(size)}) exceeds ${MAX_TARBALL_BYTES} bytes (${formatBytes(MAX_TARBALL_BYTES)})`);
  }
  if (typeof unpackedSize !== 'number' || !Number.isFinite(unpackedSize) || unpackedSize <= 0) {
    sizeErrors.push(`invalid or missing unpacked size (${String(unpackedSize)})`);
  } else if (unpackedSize > MAX_UNPACKED_BYTES) {
    sizeErrors.push(`unpacked size ${unpackedSize} bytes (${formatBytes(unpackedSize)}) exceeds ${MAX_UNPACKED_BYTES} bytes (${formatBytes(MAX_UNPACKED_BYTES)})`);
  }

  return {
    missing: [...missingSet],
    forbidden,
    sizeErrors,
  };
}

export const USAGE = `Usage:
  node scripts/check-pack.mjs
    Run \`npm pack --dry-run --json\` across every publishable packages/* workspace
    and verify required files (README.md, LICENSE), declared entrypoints
    (main/module/browser/types/typings/typesVersions/bin/exports), forbidden
    tarball files (tests, logo.png, README.*.md), and tarball/unpacked byte caps.

  node scripts/check-pack.mjs --help
    Print this help and exit 0.`;

export function formatPackFailures(pkgRelDir, { missing, forbidden, sizeErrors }) {
  const lines = [];
  if (missing.length > 0) {
    lines.push(
      `  FAIL missing: ${missing.join(', ')} — run 'npm run build' if dist/* entrypoints are missing, or list required files in ${pkgRelDir}/package.json "files".`,
    );
  }
  if (forbidden.length > 0) {
    lines.push(
      `  FAIL forbidden tarball files: ${forbidden.join(', ')} — update ${pkgRelDir}/package.json "files" exclusions (e.g. '!dist/__tests__', '!README.*.md', and omit logo.png).`,
    );
  }
  if (sizeErrors.length > 0) {
    lines.push(
      `  FAIL size guard: ${sizeErrors.join('; ')} — trim oversized assets or tighten ${pkgRelDir}/package.json "files" exclusions ('!dist/__tests__', '!README.*.md').`,
    );
  }
  return lines;
}

function packListing(pkgDir) {
  const raw = runNpmPackDryRunJson(pkgDir);
  const parsed = parsePackJson(raw);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!entry || typeof entry !== 'object') {
    throw new Error('npm pack --dry-run --json returned no package entry');
  }
  const size = entry.size;
  const unpackedSize = entry.unpackedSize;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    throw new Error(`npm pack --dry-run --json missing or invalid numeric "size" field (${String(size)})`);
  }
  if (typeof unpackedSize !== 'number' || !Number.isFinite(unpackedSize) || unpackedSize <= 0) {
    throw new Error(`npm pack --dry-run --json missing or invalid numeric "unpackedSize" field (${String(unpackedSize)})`);
  }
  const rawFiles = Array.isArray(entry.files) ? entry.files : [];
  const files = rawFiles.map((f) => (typeof f === 'string' ? f : f?.path)).filter(Boolean);
  return {
    files,
    size,
    unpackedSize,
  };
}

function runCli() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const unknownFlags = argv.filter((a) => a.startsWith('-'));
  if (unknownFlags.length > 0) {
    console.error(`[check-pack] unknown flag: ${unknownFlags.join(', ')}`);
    console.error(USAGE);
    process.exit(2);
  }
  if (argv.length > 0) {
    console.error(`[check-pack] unexpected argument (package filtering is not supported): ${argv.join(', ')}`);
    console.error(USAGE);
    process.exit(2);
  }

  if (!existsSync(packagesDir)) {
    console.error(`[check-pack] packages directory not found: ${packagesDir}`);
    process.exit(2);
  }

  let dirEntries;
  try {
    dirEntries = readdirSync(packagesDir, { withFileTypes: true });
  } catch (err) {
    console.error(
      `[check-pack] could not read packages directory (${packagesDir}): ${err instanceof Error ? err.message : err}`,
    );
    process.exit(2);
  }

  let failed = 0;
  let checked = 0;
  const dirs = dirEntries
    .filter((d) => d.isDirectory() && existsSync(join(packagesDir, d.name, 'package.json')))
    .map((d) => d.name)
    .sort();

  for (const name of dirs) {
    const pkgDir = join(packagesDir, name);
    const pkgJsonPath = join(pkgDir, 'package.json');
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    } catch (err) {
      console.error(
        `pack packages/${name}\n  FAIL package.json: could not read or parse ${pkgJsonPath}: ${err instanceof Error ? err.message : err}`,
      );
      failed += 1;
      continue;
    }
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
      console.error(`pack packages/${name}\n  FAIL package.json: expected a JSON object in ${pkgJsonPath}`);
      failed += 1;
      continue;
    }
    if (pkg.private) continue;
    const pkgLabel = typeof pkg.name === 'string' && pkg.name ? pkg.name : `packages/${name}`;
    checked += 1;
    let packInfo;
    try {
      packInfo = packListing(pkgDir);
    } catch (err) {
      // F-6599865e: keep failed package header + diagnostic grouped on stderr.
      console.error(
        `pack ${pkgLabel}\n  FAIL npm pack --dry-run: ${err instanceof Error ? err.message : err}`,
      );
      failed += 1;
      continue;
    }
    const { files, size, unpackedSize } = packInfo;
    const { missing, forbidden, sizeErrors } = validatePackManifest(pkg, packInfo);

    if (missing.length > 0 || forbidden.length > 0 || sizeErrors.length > 0) {
      const failureLines = formatPackFailures(`packages/${name}`, { missing, forbidden, sizeErrors });
      console.error([`pack ${pkgLabel}`, ...failureLines].join('\n'));
      failed += 1;
    } else {
      console.log(`pack ${pkgLabel}\n${formatPackSummaryLine(files.length, size, unpackedSize)}`);
    }
  }

  if (failed > 0) {
    console.error(`check-pack: ${failed} package(s) failed`);
    process.exit(1);
  }
  if (checked === 0) {
    console.error(`[check-pack] no publishable packages found under ${packagesDir}`);
    process.exit(1);
  }
  console.log(`check-pack: ${checked} package(s) ok`);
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

