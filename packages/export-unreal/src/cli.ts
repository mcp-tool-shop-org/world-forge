#!/usr/bin/env node
// cli.ts — world-forge-export-unreal CLI

import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { lstat, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  exportToUnreal,
  applyPackSigning,
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealExportResult,
} from './export.js';
import type { FidelityEntry, FidelitySummary } from './fidelity.js';
import { summarizePack, formatSummary } from './summary.js';
import { diffPacks, formatDiff } from './diff.js';
import { runWatchLoop, sleepMs, type WatchBuildOutcome } from './watch.js';
import { unwrapWorldProjectEnvelope, type WorldProject } from '@world-forge/schema';

// UE-A-003: help text is parametrized by UNREAL_PACK_FORMAT_VERSION so the
// "pack format" line stays in sync with the exporter. New Meta fields may land
// in minor versions (e.g. UE-FT-007 signing, UE-FT-008 version migration) —
// callers are told to rely on the format version, not a frozen field list.
export const USAGE = `Usage: world-forge-export-unreal <project.json> [options]
       world-forge-export-unreal --summary <pack-dir>
       world-forge-export-unreal --verify <pack-dir>
       world-forge-export-unreal --diff <prev-dir> <new-dir>  [--detailed]

Export options:
  --out <dir>          Output directory (default: ./UnrealPack).
                       Also accepts --out=<dir>. <dir> must be a path and must not start with '-'
  --tile-size-cm N     Override world scale (default: 100 cm per tile; also --tile-size-cm=N)
  --sign               Attach a sha256 integrity hash (Meta + payload files) to Meta.Signature
  --watch              Watch <project.json> and rebuild --out atomically on changes
  --validate-only      Validate without writing files
  --verbose            Show detailed export diagnostics
  --warnings-only      Show non-lossless/warning fidelity entries (hides lossless/info)
  --strict             Exit 1 when fidelity reports dropped entries or incomplete actors
  -v, -V, --version    Print package and pack format versions and exit 0
  -h, --help           Show this help

Summary / diff options:
  --summary <dir>      Print summary of the pack at <dir> (also --summary=<dir>).
                       <dir> must be a path and must not start with '-'
  --verify <dir>       Verify pack FormatVersion and Signature (Meta + payload files on disk);
                       exit non-zero on mismatch, unsigned, or incompatible major (also --verify=<dir>).
                       <dir> must be a path and must not start with '-'
  --diff <a> <b>       Compare packs at <a> (previous) and <b> (new)
  --detailed           With --diff, list added/removed/changed ids

Exit codes:
  0  success (export completed, --validate-only passed, --watch stopped cleanly,
     --summary printed even when Signature is INVALID, or --diff completed even when changes exist)
  1  runtime/export error (unreadable/invalid input, validation failure, write failure,
     --strict triggered by dropped/incomplete content, or --verify on an unsigned,
     tampered, malformed, or incompatible-major pack)
  2  invalid CLI usage (unknown option, missing/invalid option value, conflicting flags,
     missing <project.json>, or unexpected positional argument)

Pack format version: ${UNREAL_PACK_FORMAT_VERSION}
  Additional Meta fields may be added in minor versions (e.g. integrity hash,
  schema version). Loaders should gate on pack format version, not field list.

Produces (under --out):
  pack.json                      — manifest (includes pack format version; Meta fields may grow in minor versions)
  zones/<id>.json                — one Primary Data Asset JSON per zone (stale files pruned on re-export)
  districts/<id>.json            — one per district (stale files pruned on re-export)
  actors/manifest.json           — entity placements grouped by zone, BP-class tag per role
  actors/parallax-manifest.json  — one parallax actor per ParallaxLayer across all zones
  actors/transitions.json        — placed transition entities (elevators, warps, lifts)
  actors/strata.json             — discrete vertical strata + stratum links
  actors/tiles.json              — per-layer tile cells, walkable collision, HISM hints
  actors/props.json              — placed props with walkable collision + HISM hints
  actors/hazards.json            — typed hazard definitions + zone volume actors
  actors/spawns.json             — PlayerStart spawn locations (cm, Z-up)
  connections.json               — ZoneConnection → LevelStreamingHint
  world-partition.json           — grid cell hints (gridWidth/gridHeight → UE cells)
  fidelity.json                  — what was lossless / approximated / dropped

See also: world-forge-export-godot (Godot 4), world-forge-export (AI RPG Engine).`;

export const USAGE_ERROR = 2;

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  stderrWrite: (line: string) => void;
}

const defaultIo: CliIo = {
  log: (line) => console.log(line),
  error: (line) => console.error(line),
  stderrWrite: (line) => process.stderr.write(line),
};

export interface RunUnrealCliOptions {
  signal?: AbortSignal;
  debounceMs?: number;
}

function getPackageVersion(): string {
  try {
    const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), '../package.json');
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.length > 0 ? parsed.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    const st = await stat(path);
    return st.isFile();
  } catch {
    return false;
  }
}

function detectExportedPackKind(parsed: unknown): string | null {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  if ('zones' in rec && 'map' in rec) return null;
  if (typeof rec.FormatVersion === 'string' && typeof rec.SourceProjectId === 'string') {
    return 'Unreal pack.json';
  }
  if (
    rec.Meta !== null &&
    typeof rec.Meta === 'object' &&
    !Array.isArray(rec.Meta) &&
    typeof (rec.Meta as Record<string, unknown>).FormatVersion === 'string'
  ) {
    return 'Unreal content pack';
  }
  if (
    rec.meta !== null &&
    typeof rec.meta === 'object' &&
    !Array.isArray(rec.meta) &&
    typeof (rec.meta as Record<string, unknown>).formatVersion === 'string'
  ) {
    return 'Godot pack.json';
  }
  return null;
}

type CliProjectUnwrapResult =
  | { ok: true; project: WorldProject; warnings: string[] }
  | { ok: false; message: string; hint: string };

function unwrapCliProjectInput(
  parsedJson: unknown,
  projectPath: string,
  projectAbs: string,
): CliProjectUnwrapResult {
  const exportedPackKind = detectExportedPackKind(parsedJson);
  if (exportedPackKind) {
    return {
      ok: false,
      message: `"${projectPath}" looks like an exported ${exportedPackKind}, not an authored WorldProject JSON file.`,
      hint: `<project.json> expects an authored WorldProject document. To inspect an exported Unreal pack directory, use --summary "${dirname(projectPath)}" or --verify "${dirname(projectPath)}".`,
    };
  }

  const unwrapped = unwrapWorldProjectEnvelope(parsedJson, {
    normalize: false,
    fileName: basename(projectAbs),
  });
  if (!unwrapped.ok) {
    return {
      ok: false,
      message: `"${projectPath}": ${unwrapped.message}`,
      hint: unwrapped.hint,
    };
  }

  return { ok: true, project: unwrapped.project, warnings: unwrapped.warnings };
}

function formatFidelitySummaryLine(summary: FidelitySummary, indent = ''): string {
  return `${indent}Fidelity: ${summary.losslessPercent}% lossless (${summary.total} entries, ${summary.dropped} dropped, ${summary.approximated} approximated); incomplete=${summary.incomplete}`;
}

function reportIncompletePackDiagnostics(result: UnrealExportResult, io: CliIo): void {
  // UE-B-003: surface dropped entities to stderr so users (and CI) see exactly
  // which actors the pack is missing and why.
  const droppedActors = result.contentPack.Actors.Dropped;
  if (droppedActors.length > 0) {
    io.error(
      `Warning: pack is INCOMPLETE — ${droppedActors.length} entity placement(s) dropped:`,
    );
    for (const d of droppedActors) {
      io.error(`  - Entity "${d.ActorId}" in missing zone "${d.ZoneId}": ${d.Reason}`);
    }
    io.error(
      `Hint: fix the missing zones in the source project, or remove the stale entity placements. UE5 loader should check Actors.Incomplete on this pack.`,
    );
  }

  // F-5aa31629: mirror Actors.Dropped for dropped/ghost-target transitions.
  const droppedTransitions = result.fidelity.entries.filter(
    (e) =>
      e.domain === 'transitions' &&
      (e.level === 'dropped' || e.level === 'approximated') &&
      (e.severity === 'warning' || e.severity === 'error'),
  );
  if (droppedTransitions.length > 0) {
    io.error(`Warning: ${droppedTransitions.length} transition(s) dropped:`);
    for (const e of droppedTransitions) {
      const id = e.entityId ?? e.fieldPath ?? '(unknown)';
      io.error(`  - Transition "${id}": ${e.message}${e.reason ? ` (${e.reason})` : ''}`);
    }
    io.error(
      `Hint: fix the missing zoneId/targetZoneId refs in the source project so the UE5 loader can place these lifts/warps.`,
    );
  }
}

function printFidelityEntries(
  entries: FidelityEntry[],
  verbose: boolean,
  warningsOnly: boolean,
  io: CliIo,
): void {
  if (!verbose && !warningsOnly) return;
  // UE-B-008 / F-9a40d48a: `--warnings-only` filters to meaningful entries even without `--verbose`.
  const filtered = warningsOnly
    ? entries.filter((e) => e.level !== 'lossless' || e.severity !== 'info')
    : entries;
  const header = warningsOnly
    ? `\n--- Fidelity entries (warnings only: ${filtered.length}/${entries.length}) ---`
    : '\n--- Fidelity entries ---';
  io.log(header);
  for (const e of filtered) {
    io.log(`  [${e.level}/${e.severity}] ${e.domain}: ${e.message}`);
  }
}

function formatStrictFailureLines(result: UnrealExportResult): { error: string; hint: string } | null {
  const s = result.fidelity.summary;
  const incomplete = s.incomplete || result.contentPack.Actors.Incomplete;
  if (incomplete || s.dropped > 0) {
    return {
      error: `Error: --strict failed — fidelity reported ${s.dropped} dropped entr${s.dropped === 1 ? 'y' : 'ies'} (incomplete=${incomplete}).`,
      hint: 'Hint: inspect --warnings-only or fidelity.json to resolve dropped fields/references in the source project, or omit --strict.',
    };
  }
  return null;
}

interface StagedWrite {
  label: string;
  tmpPath: string;
  finalPath: string;
  body: string;
}

function stagePathFor(finalPath: string, nonce: string): string {
  return join(dirname(finalPath), `.${basename(finalPath)}${nonce}`);
}

function isPathContained(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  if (
    rel === '..'
    || rel.startsWith('..' + sep)
    || rel.startsWith('../')
    || rel.startsWith('..\\')
    || isAbsolute(rel)
  ) {
    return false;
  }
  return true;
}

async function assertNotSymlink(targetPath: string, label: string): Promise<void> {
  try {
    const st = await lstat(targetPath);
    if (st.isSymbolicLink()) {
      throw new Error(`refusing to traverse symlink at ${label} ("${targetPath}")`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
}

const IO_CONCURRENCY = 16;

async function runBounded<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;
  let firstError: unknown;
  let hasError = false;
  const workers = Array.from({ length: limit }, async () => {
    while (!hasError) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      try {
        await worker(items[idx], idx);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        return;
      }
    }
  });
  await Promise.all(workers);
  if (hasError) throw firstError;
}

async function ensureContainedDir(
  realOut: string,
  targetDir: string,
  label: string,
  dirCache?: Map<string, Promise<string>>,
): Promise<string> {
  const resolvedTarget = resolve(targetDir);
  const cached = dirCache?.get(resolvedTarget);
  if (cached) return cached;

  const promise = (async () => {
    if (!isPathContained(realOut, resolvedTarget)) {
      throw new Error(`target directory "${label}" escapes output root ("${realOut}")`);
    }
    const rel = relative(realOut, resolvedTarget);
    const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : [];
    let current = realOut;
    for (const part of parts) {
      current = join(current, part);
      const stepCached = current !== resolvedTarget ? dirCache?.get(current) : undefined;
      if (stepCached) {
        current = await stepCached;
        continue;
      }
      const stepTarget = current;
      const stepPromise = (async () => {
        try {
          const st = await lstat(stepTarget);
          if (st.isSymbolicLink()) {
            throw new Error(`refusing to traverse symlink at "${stepTarget}" (inside ${label})`);
          }
          if (!st.isDirectory()) {
            throw new Error(`path "${stepTarget}" exists and is not a directory`);
          }
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            try {
              await mkdir(stepTarget);
            } catch (mkErr) {
              if ((mkErr as NodeJS.ErrnoException).code !== 'EEXIST') throw mkErr;
              const st2 = await lstat(stepTarget);
              if (st2.isSymbolicLink()) {
                throw new Error(`refusing to traverse symlink at "${stepTarget}" (inside ${label})`);
              }
              if (!st2.isDirectory()) {
                throw new Error(`path "${stepTarget}" exists and is not a directory`);
              }
            }
          } else {
            throw err;
          }
        }
        const realStep = await realpath(stepTarget);
        if (!isPathContained(realOut, realStep)) {
          throw new Error(`resolved directory "${stepTarget}" escapes output root ("${realOut}")`);
        }
        return realStep;
      })();
      dirCache?.set(stepTarget, stepPromise);
      current = await stepPromise;
    }
    if (parts.length === 0) {
      const realTarget = await realpath(current);
      if (!isPathContained(realOut, realTarget)) {
        throw new Error(`resolved directory "${current}" escapes output root ("${realOut}")`);
      }
      return realTarget;
    }
    return current;
  })();
  dirCache?.set(resolvedTarget, promise);
  return promise;
}

async function ensureContainedDestination(
  realOut: string,
  destPath: string,
  label: string,
  dirCache?: Map<string, Promise<string>>,
): Promise<string> {
  const resolvedDest = resolve(destPath);
  if (!isPathContained(realOut, resolvedDest)) {
    throw new Error(`destination "${label}" escapes output root ("${realOut}")`);
  }
  const realParent = await ensureContainedDir(realOut, dirname(resolvedDest), label, dirCache);
  const candidateDest = join(realParent, basename(resolvedDest));
  await assertNotSymlink(candidateDest, label);
  return candidateDest;
}

async function writeUnrealPackToDisk(
  resolvedOut: string,
  result: UnrealExportResult,
  sign: boolean,
  io: CliIo,
  emitProgress: boolean,
): Promise<{ ok: true } | { ok: false; writeStep: string; message: string }> {
  const zoneCount = result.contentPack.Zones.length;
  const districtCount = result.contentPack.Districts.length;
  const zoneFiles = assignUniqueFilenames(result.contentPack.Zones.map((z) => z.Id));
  const districtFiles = assignUniqueFilenames(result.contentPack.Districts.map((d) => d.Id));

  const nonce = `.wf-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  const staged: StagedWrite[] = [];
  let writeStep = 'subdirectories';

  try {
    writeStep = '--out';
    await assertNotSymlink(resolvedOut, '--out');
    await mkdir(resolvedOut, { recursive: true });
    await assertNotSymlink(resolvedOut, '--out');
    const realOut = await realpath(resolvedOut);
    const dirCache = new Map<string, Promise<string>>([[realOut, Promise.resolve(realOut)]]);

    writeStep = 'zones/';
    await ensureContainedDir(realOut, join(realOut, 'zones'), 'zones/', dirCache);
    writeStep = 'districts/';
    await ensureContainedDir(realOut, join(realOut, 'districts'), 'districts/', dirCache);
    writeStep = 'actors/';
    await ensureContainedDir(realOut, join(realOut, 'actors'), 'actors/', dirCache);

    if (emitProgress) {
      // UE-B-002: progress signal for long exports. Emit a single-line status to
      // stderr before multi-second batches so users don't see a silent pause.
      io.stderrWrite(
        `Converting Unreal pack: ${zoneCount} zones, ${districtCount} districts — writing to disk...\n`,
      );
    }

    const payloadSpecs: Array<[string, string, unknown]> = [
      ['world-partition.json', join(realOut, 'world-partition.json'), result.contentPack.WorldPartition],
      ['connections.json', join(realOut, 'connections.json'), result.contentPack.Connections],
      ['fidelity.json', join(realOut, 'fidelity.json'), result.fidelity],
      ['actors/manifest.json', join(realOut, 'actors', 'manifest.json'), result.contentPack.Actors],
      [
        'actors/parallax-manifest.json',
        join(realOut, 'actors', 'parallax-manifest.json'),
        result.contentPack.Parallax,
      ],
      ['actors/transitions.json', join(realOut, 'actors', 'transitions.json'), result.contentPack.Transitions],
      ['actors/strata.json', join(realOut, 'actors', 'strata.json'), result.contentPack.Strata],
      ['actors/tiles.json', join(realOut, 'actors', 'tiles.json'), result.contentPack.Tiles],
      ['actors/props.json', join(realOut, 'actors', 'props.json'), result.contentPack.Props],
      ['actors/hazards.json', join(realOut, 'actors', 'hazards.json'), result.contentPack.Hazards],
      ['actors/spawns.json', join(realOut, 'actors', 'spawns.json'), result.contentPack.Spawns ?? []],
    ];

    for (let i = 0; i < result.contentPack.Zones.length; i++) {
      const zone = result.contentPack.Zones[i];
      payloadSpecs.push([
        `zones/${zoneFiles[i]}.json`,
        join(realOut, 'zones', `${zoneFiles[i]}.json`),
        zone,
      ]);
    }
    for (let i = 0; i < result.contentPack.Districts.length; i++) {
      const district = result.contentPack.Districts[i];
      payloadSpecs.push([
        `districts/${districtFiles[i]}.json`,
        join(realOut, 'districts', `${districtFiles[i]}.json`),
        district,
      ]);
    }

    // Stage all payload temp files with bounded concurrency so serialization or
    // disk failures never leave half-updated files in --out.
    const precomputedDigests: Record<string, string> | undefined = sign ? Object.create(null) : undefined;
    await runBounded(payloadSpecs, IO_CONCURRENCY, async ([label, finalPath, payload]) => {
      writeStep = label;
      const safeFinalPath = await ensureContainedDestination(realOut, finalPath, label, dirCache);
      const body = JSON.stringify(payload, null, 2);
      const buf = Buffer.from(body, 'utf8');
      if (precomputedDigests && label !== 'fidelity.json') {
        precomputedDigests[label] = createHash('sha256').update(buf).digest('hex');
      }
      const tmpPath = stagePathFor(safeFinalPath, nonce);
      staged.push({ label, tmpPath, finalPath: safeFinalPath, body: '' });
      await writeFile(tmpPath, buf);
    });

    // Commit staged payload files atomically with bounded concurrency.
    const failedCommits: string[] = [];
    await runBounded(staged, IO_CONCURRENCY, async (s) => {
      try {
        await rename(s.tmpPath, s.finalPath);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        failedCommits.push(`${s.label}: ${msg}`);
      }
    });
    if (failedCommits.length > 0) {
      return {
        ok: false,
        writeStep: failedCommits[0],
        message: failedCommits.join('; '),
      };
    }

    // Prune stale zones/*.json and districts/*.json in parallel before signing so
    // Signature.files only records active files.
    writeStep = 'zones/ & districts/ (stale cleanup)';
    await Promise.all([
      pruneUnreferencedJsonFiles(
        join(realOut, 'zones'),
        new Set(zoneFiles.map((f) => `${f}.json`)),
        realOut,
      ),
      pruneUnreferencedJsonFiles(
        join(realOut, 'districts'),
        new Set(districtFiles.map((f) => `${f}.json`)),
        realOut,
      ),
    ]);

    if (sign) {
      // F-36785d5f / F-c05ddc11: dynamic import keeps exportToUnreal browser-safe;
      // pass precomputed digests for freshly written payload files so signing avoids
      // sequentially re-reading every file from disk while still verifying symlinks
      // and hashing any pre-existing payload files.
      writeStep = 'pack.json (signing)';
      result.contentPack.Meta = await applyPackSigning(result.contentPack.Meta, {
        algorithm: 'sha256',
        packDir: realOut,
        precomputedDigests,
      });
    }

    writeStep = 'pack.json';
    const metaFinal = await ensureContainedDestination(realOut, join(realOut, 'pack.json'), 'pack.json', dirCache);
    const metaTmp = stagePathFor(metaFinal, nonce);
    staged.push({ label: 'pack.json', tmpPath: metaTmp, finalPath: metaFinal, body: '' });
    await writeFile(metaTmp, JSON.stringify(result.contentPack.Meta, null, 2));
    await rename(metaTmp, metaFinal);

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, writeStep, message: msg };
  } finally {
    await Promise.all(
      staged.map((s) => rm(s.tmpPath, { force: true }).catch(() => {})),
    );
  }
}

export async function runUnrealCli(
  args: string[],
  io: CliIo = defaultIo,
  options?: RunUnrealCliOptions,
): Promise<number> {
  if (args.length === 0) {
    io.log(USAGE);
    return 0;
  }

  let wantHelp = false;
  let wantVersion = false;
  let summaryDir: string | undefined;
  let verifyDir: string | undefined;
  let diffDirs: [string, string] | undefined;
  let detailed = false;
  let outDir: string | undefined;
  let tileSizeRaw: string | undefined;
  let sign = false;
  let watch = false;
  let validateOnly = false;
  let verbose = false;
  let warningsOnly = false;
  let strict = false;
  const positionals: string[] = [];
  const exportFlagsUsed: string[] = [];

  const hasModeInArgs = args.some(
    (a) =>
      a === '--summary' ||
      a.startsWith('--summary=') ||
      a === '--verify' ||
      a.startsWith('--verify=') ||
      a === '--diff',
  );
  const hasWatchInArgs = args.some((a) => a === '--watch' || a.startsWith('--watch='));

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (!tok.startsWith('-')) {
      positionals.push(tok);
      continue;
    }

    const eqIdx = tok.startsWith('--') ? tok.indexOf('=') : -1;
    const flagName = eqIdx !== -1 ? tok.slice(0, eqIdx) : tok;
    const inlineVal = eqIdx !== -1 ? tok.slice(eqIdx + 1) : undefined;

    if (!KNOWN_FLAGS.has(flagName)) {
      if (flagName === '--dry-run' && hasWatchInArgs) {
        io.error("Error: --watch cannot be combined with '--dry-run' (unknown option '--dry-run').");
        io.error('Hint: remove --dry-run when using --watch, or run world-forge-export-unreal --help.');
        return USAGE_ERROR;
      }
      const suggestion = suggestFlag(flagName);
      io.error(`Error: unknown option '${tok}'.` + (suggestion ? ` Did you mean ${suggestion}?` : ''));
      if (args[0]?.startsWith('-') && !hasModeInArgs && suggestion && !STANDALONE_MODE_FLAGS.has(suggestion)) {
        io.error('Hint: project.json must be the first argument; flags follow.');
      } else if (!suggestion) {
        io.error('Hint: run world-forge-export-unreal --help to see valid options.');
      }
      return USAGE_ERROR;
    }

    if (flagName === '--diff' && inlineVal !== undefined) {
      io.error('Error: --diff requires two pack directory paths (e.g., --diff ./prev ./new)');
      return USAGE_ERROR;
    }

    if (inlineVal !== undefined && !SINGLE_VALUE_FLAGS.has(flagName)) {
      io.error(`Error: option '${flagName}' does not take a value (got '${tok}').`);
      return USAGE_ERROR;
    }

    if (flagName === '--help' || flagName === '-h') {
      wantHelp = true;
    } else if (flagName === '--version' || flagName === '-v' || flagName === '-V') {
      wantVersion = true;
    } else if (flagName === '--summary') {
      if (summaryDir !== undefined) {
        io.error('Error: duplicate --summary option — pass --summary only once.');
        return USAGE_ERROR;
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      const parsedVal = requirePathArg('--summary', val, './UnrealPack', io);
      if (parsedVal === null) return USAGE_ERROR;
      summaryDir = parsedVal;
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--verify') {
      if (verifyDir !== undefined) {
        io.error('Error: duplicate --verify option — pass --verify only once.');
        return USAGE_ERROR;
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      const parsedVal = requirePathArg('--verify', val, './UnrealPack', io);
      if (parsedVal === null) return USAGE_ERROR;
      verifyDir = parsedVal;
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--diff') {
      if (diffDirs !== undefined) {
        io.error('Error: duplicate --diff option — pass --diff only once.');
        return USAGE_ERROR;
      }
      const prev = args[i + 1];
      const next = args[i + 2];
      if (
        !prev
        || !next
        || prev.trim().length === 0
        || next.trim().length === 0
        || prev.startsWith('-')
        || next.startsWith('-')
      ) {
        io.error('Error: --diff requires two pack directory paths (e.g., --diff ./prev ./new)');
        return USAGE_ERROR;
      }
      diffDirs = [prev, next];
      i += 2;
    } else if (flagName === '--detailed') {
      detailed = true;
    } else if (flagName === '--out') {
      if (outDir !== undefined) {
        io.error('Error: duplicate --out option — pass --out only once.');
        io.error('Hint: world-forge-export-unreal <project.json> [--out ./UnrealPack]');
        return USAGE_ERROR;
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      const parsedVal = requirePathArg('--out', val, './UnrealPack', io);
      if (parsedVal === null) return USAGE_ERROR;
      outDir = parsedVal;
      exportFlagsUsed.push('--out');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--tile-size-cm') {
      if (tileSizeRaw !== undefined) {
        io.error('Error: duplicate --tile-size-cm option — pass --tile-size-cm only once.');
        io.error('Hint: world-forge-export-unreal <project.json> [--tile-size-cm 100]');
        return USAGE_ERROR;
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      if (!val) {
        io.error('Error: --tile-size-cm requires a numeric value (e.g., --tile-size-cm 200)');
        return USAGE_ERROR;
      }
      tileSizeRaw = val;
      exportFlagsUsed.push('--tile-size-cm');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--sign') {
      sign = true;
      exportFlagsUsed.push('--sign');
    } else if (flagName === '--watch') {
      watch = true;
      exportFlagsUsed.push('--watch');
    } else if (flagName === '--validate-only') {
      validateOnly = true;
      exportFlagsUsed.push('--validate-only');
    } else if (flagName === '--verbose') {
      verbose = true;
      exportFlagsUsed.push('--verbose');
    } else if (flagName === '--warnings-only') {
      warningsOnly = true;
      exportFlagsUsed.push('--warnings-only');
    } else if (flagName === '--strict') {
      strict = true;
      exportFlagsUsed.push('--strict');
    }
  }

  if (wantHelp) {
    io.log(USAGE);
    return 0;
  }

  if (wantVersion) {
    if (
      summaryDir !== undefined ||
      verifyDir !== undefined ||
      diffDirs !== undefined ||
      detailed ||
      exportFlagsUsed.length > 0 ||
      positionals.length > 0
    ) {
      io.error('Error: --version cannot be combined with other arguments.');
      io.error('Hint: run `world-forge-export-unreal --version` on its own.');
      return USAGE_ERROR;
    }
    io.log(`world-forge-export-unreal v${getPackageVersion()} (pack format ${UNREAL_PACK_FORMAT_VERSION})`);
    return 0;
  }

  const activeModes = [
    summaryDir !== undefined ? '--summary' : null,
    verifyDir !== undefined ? '--verify' : null,
    diffDirs !== undefined ? '--diff' : null,
  ].filter((m): m is string => m !== null);

  if (activeModes.length > 1) {
    io.error(`Error: ${activeModes.join(' and ')} cannot be combined.`);
    return USAGE_ERROR;
  }

  // UE-FT-005: read-only subcommands (--summary, --verify, --diff) run after full arg validation.
  if (summaryDir !== undefined) {
    if (detailed) {
      io.error("Error: option '--detailed' cannot be used with --summary (only valid with --diff).");
      io.error('Hint: remove --detailed when running --summary.');
      return USAGE_ERROR;
    }
    if (exportFlagsUsed.length > 0) {
      io.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --summary.`);
      io.error('Hint: world-forge-export-unreal --summary <pack-dir>');
      return USAGE_ERROR;
    }
    if (positionals.length > 0) {
      io.error(`Error: unexpected argument '${positionals[0]}' with --summary.`);
      io.error('Hint: world-forge-export-unreal --summary <pack-dir>');
      return USAGE_ERROR;
    }
    const result = await summarizePack(resolve(summaryDir));
    if ('error' in result) {
      io.error(`Error: ${result.error}`);
      if (result.hint) io.error(`Hint: ${result.hint}`);
      return 1;
    }
    io.log(formatSummary(result));
    return 0;
  }

  if (verifyDir !== undefined) {
    if (detailed) {
      io.error("Error: option '--detailed' cannot be used with --verify (only valid with --diff).");
      io.error('Hint: remove --detailed when running --verify.');
      return USAGE_ERROR;
    }
    if (exportFlagsUsed.length > 0) {
      io.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --verify.`);
      io.error('Hint: world-forge-export-unreal --verify <pack-dir>');
      return USAGE_ERROR;
    }
    if (positionals.length > 0) {
      io.error(`Error: unexpected argument '${positionals[0]}' with --verify.`);
      io.error('Hint: world-forge-export-unreal --verify <pack-dir>');
      return USAGE_ERROR;
    }
    const result = await summarizePack(resolve(verifyDir));
    if ('error' in result) {
      io.error(`Error: ${result.error}`);
      if (result.hint) io.error(`Hint: ${result.hint}`);
      return 1;
    }
    if (result.meta.formatStatus === 'malformed' || result.meta.formatStatus === 'incompatible') {
      io.error(
        `Error: pack FormatVersion "${result.meta.formatVersion}" is ${result.meta.formatStatus}${result.meta.formatDetail ? ` — ${result.meta.formatDetail}` : '.'}`,
      );
      io.error(
        `Hint: re-export the pack with a compatible exporter (this loader supports format ${UNREAL_PACK_FORMAT_VERSION} / major 1.x).`,
      );
      return 1;
    }
    if (!result.meta.signed) {
      io.error('Error: pack is not signed (no Signature on pack.json).');
      io.error('Hint: re-export with --sign, then --verify.');
      return 1;
    }
    if (result.meta.signatureValid !== true) {
      io.error(`Error: pack signature is INVALID${result.meta.signatureReason ? `: ${result.meta.signatureReason}` : '.'}`);
      return 1;
    }
    io.log(`Signature valid (${result.meta.signatureAlgorithm ?? 'sha256'}).`);
    return 0;
  }

  if (diffDirs !== undefined) {
    if (exportFlagsUsed.length > 0) {
      io.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --diff.`);
      io.error('Hint: world-forge-export-unreal --diff <prev-dir> <new-dir> [--detailed]');
      return USAGE_ERROR;
    }
    if (positionals.length > 0) {
      io.error(`Error: unexpected argument '${positionals[0]}' with --diff.`);
      io.error('Hint: world-forge-export-unreal --diff <prev-dir> <new-dir> [--detailed]');
      return USAGE_ERROR;
    }
    const [prev, next] = diffDirs;
    const result = await diffPacks(resolve(prev), resolve(next));
    if ('error' in result) {
      io.error(`Error: ${result.error}`);
      if (result.hint) io.error(`Hint: ${result.hint}`);
      return 1;
    }
    io.log(formatDiff(result, detailed));
    return 0;
  }

  if (detailed) {
    io.error('Error: --detailed is only valid with --diff.');
    io.error('Hint: world-forge-export-unreal --diff <prev-dir> <new-dir> --detailed');
    return USAGE_ERROR;
  }

  if (watch && validateOnly) {
    io.error('Error: --watch cannot be combined with --validate-only.');
    io.error('Hint: remove --validate-only to watch and write --out on changes, or omit --watch for a one-shot validation.');
    return USAGE_ERROR;
  }

  if (args[0]?.startsWith('-')) {
    io.error(`Error: expected a project.json path as the first argument (got '${args[0]}').`);
    io.error('Hint: project.json must be the first argument; flags follow.');
    return USAGE_ERROR;
  }

  if (positionals.length === 0) {
    io.error('Error: missing <project.json> path.');
    io.error('Hint: pass an authored WorldProject JSON file as the first argument (e.g., world-forge-export-unreal ./my-world.json --out ./UnrealPack).');
    return USAGE_ERROR;
  }

  if (positionals.length > 1) {
    io.error(`Error: unexpected argument '${positionals[1]}'.`);
    io.error(
      `Hint: pass --out <dir> to set the output directory (e.g., world-forge-export-unreal ${positionals[0]} --out ${positionals[1]}).`,
    );
    return USAGE_ERROR;
  }

  const projectPath = positionals[0];
  const finalOutDir = outDir ?? './UnrealPack';

  const tileSizeCm = tileSizeRaw !== undefined ? Number(tileSizeRaw) : undefined;
  if (tileSizeCm !== undefined && (!Number.isFinite(tileSizeCm) || tileSizeCm <= 0)) {
    io.error(`Error: --tile-size-cm must be a positive finite number (got "${tileSizeRaw}")`);
    return USAGE_ERROR;
  }

  const projectAbs = resolve(projectPath);
  let projectStat;
  try {
    projectStat = await stat(projectAbs);
  } catch (err) {
    io.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
    io.error(
      'Hint: pass a readable WorldProject JSON file as the first argument (e.g., world-forge-export-unreal ./my-world.json --out ./UnrealPack).',
    );
    return 1;
  }

  if (projectStat.isDirectory()) {
    const hasPackJson = await fileExists(join(projectAbs, 'pack.json'));
    if (hasPackJson) {
      io.error(`Error: "${projectPath}" is an exported Unreal pack directory, not a WorldProject JSON file.`);
      io.error(
        `Hint: Did you mean --summary "${projectPath}" or --verify "${projectPath}"? To export, pass an authored WorldProject .json file.`,
      );
    } else {
      io.error(`Error: "${projectPath}" is a directory, not a WorldProject JSON file.`);
      io.error(
        `Hint: pass an authored WorldProject .json file path (e.g., ${join(projectPath, 'project.json')}), or use --summary <dir> / --verify <dir> on an exported pack directory.`,
      );
    }
    return 1;
  }

  const resolvedOut = resolve(finalOutDir);
  if (!validateOnly) {
    try {
      const existing = await lstat(resolvedOut);
      if (existing.isSymbolicLink()) {
        io.error(`Error: --out path "${resolvedOut}" is a symlink; refusing to write through a symlink.`);
        io.error('Hint: pass a real writable directory path to --out and retry.');
        return 1;
      }
      if (!existing.isDirectory()) {
        io.error(`Error: --out path "${resolvedOut}" already exists and is not a directory.`);
        io.error(
          `Hint: pass a writable directory path to --out (or remove the existing file at ${resolvedOut}) and retry.`,
        );
        return 1;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        const msg = err instanceof Error ? err.message : String(err);
        io.error(`Error: cannot access --out path "${resolvedOut}": ${msg}`);
        io.error(
          `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
        );
        return 1;
      }
    }

    const realProjectAbs = await realpath(projectAbs).catch(() => projectAbs);
    let realOutForCheck = resolvedOut;
    try {
      realOutForCheck = await realpath(resolvedOut);
    } catch {
      // --out does not exist yet; lexical resolvedOut check applies.
    }
    if (
      isPathContained(resolvedOut, projectAbs)
      || isPathContained(realOutForCheck, realProjectAbs)
    ) {
      io.error(`Error: --out path "${resolvedOut}" cannot match or contain the input project "${projectAbs}".`);
      io.error(
        'Hint: pass a dedicated output subdirectory to --out (e.g., --out ./UnrealPack) so source files cannot be overwritten or pruned.',
      );
      return 1;
    }
  }

  const exportOptions: { tileSizeCm?: number } = {};
  if (tileSizeCm !== undefined) exportOptions.tileSizeCm = tileSizeCm;
  const exportOptsArg = Object.keys(exportOptions).length > 0 ? exportOptions : undefined;

  if (watch) {
    // Preflight: reject exported packs, Starter Kits (.wfkit.json), and unsupported bundle envelopes.
    try {
      const initialRaw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
      const initialParsed = JSON.parse(initialRaw) as unknown;
      const initialUnwrap = unwrapCliProjectInput(initialParsed, projectPath, projectAbs);
      if (!initialUnwrap.ok) {
        io.error(`Error: ${initialUnwrap.message}`);
        io.error(`Hint: ${initialUnwrap.hint}`);
        return 1;
      }
    } catch {
      // Syntax/transient read issues are handled cleanly inside the watch loop.
    }

    try {
      await mkdir(resolvedOut, { recursive: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      io.error(`Error: cannot create --out directory "${resolvedOut}": ${msg}`);
      io.error(
        `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
      );
      return 1;
    }

    const buildOnce = async (): Promise<WatchBuildOutcome> => {
      let raw: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          raw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
          if (raw.trim().length === 0 && attempt === 0) {
            await sleepMs(25);
            continue;
          }
          break;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if ((code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY') && attempt === 0) {
            await sleepMs(25);
            continue;
          }
          const msg = err instanceof Error ? err.message : String(err);
          return {
            ok: false,
            transient: code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY',
            diagnostics: [
              `Waiting for "${projectPath}" (${code ?? msg}) — keeping last-known-good output.`,
            ],
          };
        }
      }

      if (raw === undefined || raw.trim().length === 0) {
        return {
          ok: false,
          transient: true,
          diagnostics: [`"${projectPath}" is empty mid-save — keeping last-known-good output.`],
        };
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          diagnostics: [
            `Error: "${projectPath}" is not valid JSON: ${msg} — keeping last-known-good output.`,
          ],
        };
      }

      const unwrapped = unwrapCliProjectInput(parsedJson, projectPath, projectAbs);
      if (!unwrapped.ok) {
        return {
          ok: false,
          diagnostics: [
            `Error: ${unwrapped.message} — keeping last-known-good output.`,
            `Hint: ${unwrapped.hint}`,
          ],
        };
      }

      const result = exportToUnreal(unwrapped.project, exportOptsArg);
      if (!result.success) {
        return {
          ok: false,
          diagnostics: [
            'Validation failed — keeping last-known-good output:',
            ...result.errors.map((e) => `  [${e.path}] ${e.message}`),
          ],
        };
      }

      const writeRes = await writeUnrealPackToDisk(resolvedOut, result, sign, io, false);
      if (!writeRes.ok) {
        return {
          ok: false,
          diagnostics: [
            `Write failed at ${writeRes.writeStep}: ${writeRes.message}`,
          ],
        };
      }

      reportIncompletePackDiagnostics(result, io);
      printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);

      const strictMsg = strict ? formatStrictFailureLines(result)?.error : undefined;
      const propHints = result.contentPack.Props.InstancingHints?.length ?? 0;
      const tileHints = result.contentPack.Tiles.InstancingHints?.length ?? 0;
      const summary =
        `${result.contentPack.Zones.length} zones, ${result.contentPack.Actors.All.length} actors` +
        (propHints + tileHints > 0 ? `, ${propHints + tileHints} HISM hint(s)` : '');

      return {
        ok: true,
        summary,
        warnings: result.warnings,
        strictDiagnostic: strictMsg,
      };
    };

    return runWatchLoop({
      projectPath,
      projectAbs,
      outDir: resolvedOut,
      debounceMs: options?.debounceMs,
      signal: options?.signal,
      io,
      buildOnce,
    });
  }

  // Standard one-shot export / --validate-only path
  let raw: string;
  try {
    raw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
  } catch (err) {
    io.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
    io.error('Hint: pass a readable WorldProject JSON file as the first argument.');
    return 1;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    io.error(`Error: "${projectPath}" is not valid JSON: ${(err as Error).message}`);
    io.error(
      'Hint: check for syntax errors (trailing commas, unquoted keys, or truncated text) in the WorldProject JSON file.',
    );
    return 1;
  }

  const unwrapped = unwrapCliProjectInput(parsedJson, projectPath, projectAbs);
  if (!unwrapped.ok) {
    io.error(`Error: ${unwrapped.message}`);
    io.error(`Hint: ${unwrapped.hint}`);
    return 1;
  }

  for (const w of unwrapped.warnings) {
    io.error(`Warning: ${w}`);
  }

  const project = unwrapped.project;
  const result = exportToUnreal(project, exportOptsArg);

  if (!result.success) {
    io.error('Validation failed:');
    for (const e of result.errors) {
      io.error(`  [${e.path}] ${e.message}`);
    }
    io.error(
      'Hint: fix the listed validation errors in the source WorldProject JSON, then re-run. Use --validate-only to check without writing files.',
    );
    return 1;
  }

  if (validateOnly) {
    io.log('Validation passed.');
    for (const w of result.warnings) io.log(`  - ${w}`);
    io.log(formatFidelitySummaryLine(result.fidelity.summary));
    reportIncompletePackDiagnostics(result, io);
    printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);
    const strictFail = strict ? formatStrictFailureLines(result) : null;
    if (strictFail) {
      io.error(strictFail.error);
      io.error(strictFail.hint);
      return 1;
    }
    return 0;
  }

  try {
    await mkdir(resolvedOut, { recursive: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    io.error(`Error: cannot create --out directory "${resolvedOut}": ${msg}`);
    io.error(
      `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
    );
    return 1;
  }

  const writeRes = await writeUnrealPackToDisk(resolvedOut, result, sign, io, true);
  if (!writeRes.ok) {
    io.error(
      `Pack incomplete: 1 file write(s) failed. The pack at ${resolvedOut} is corrupted and must not be loaded by UE5:`,
    );
    io.error(`  - ${writeRes.writeStep}: ${writeRes.message}`);
    io.error(
      `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
    );
    return 1;
  }

  io.log(`Exported to ${resolvedOut}/`);
  io.log(
    `  ${result.contentPack.Zones.length} zones, ${result.contentPack.Districts.length} districts, ${result.contentPack.Actors.All.length} actors, ${result.contentPack.Connections.length} connections`,
  );
  io.log(
    `  WorldPartition cells: ${result.contentPack.WorldPartition.CellsX} × ${result.contentPack.WorldPartition.CellsY} @ ${result.contentPack.WorldPartition.CellSizeCm} cm`,
  );
  io.log(formatFidelitySummaryLine(result.fidelity.summary, '  '));

  reportIncompletePackDiagnostics(result, io);

  for (const w of result.warnings) io.log(`  - ${w}`);

  printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);
  const strictFail = strict ? formatStrictFailureLines(result) : null;
  if (strictFail) {
    io.error(strictFail.error);
    io.error(strictFail.hint);
    return 1;
  }
  return 0;
}

async function pruneUnreferencedJsonFiles(
  dir: string,
  keepFileNames: Set<string>,
  realOut: string,
): Promise<void> {
  const resolvedDir = resolve(dir);
  if (!isPathContained(realOut, resolvedDir)) {
    throw new Error(`refusing to prune directory "${dir}" outside output root ("${realOut}")`);
  }
  try {
    const dirStat = await lstat(resolvedDir);
    if (dirStat.isSymbolicLink()) {
      throw new Error(`refusing to traverse symlink directory "${resolvedDir}" during pruning`);
    }
    if (!dirStat.isDirectory()) {
      throw new Error(`refusing to prune non-directory path "${resolvedDir}"`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  const realDir = await realpath(resolvedDir);
  if (!isPathContained(realOut, realDir)) {
    throw new Error(`refusing to prune directory "${dir}" whose realpath escapes output root ("${realOut}")`);
  }
  let entries;
  try {
    entries = await readdir(realDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  const keepLower = new Set<string>();
  for (const name of keepFileNames) {
    keepLower.add(name.toLowerCase());
  }
  await runBounded(entries, IO_CONCURRENCY, async (entry) => {
    const full = join(realDir, entry.name);
    const st = await lstat(full);
    if (st.isSymbolicLink()) {
      throw new Error(`refusing to traverse or delete symlink "${full}" during pruning`);
    }
    if (
      st.isFile()
      && entry.name.toLowerCase().endsWith('.json')
      && !keepLower.has(entry.name.toLowerCase())
    ) {
      if (!isPathContained(realOut, full)) {
        throw new Error(`refusing to delete "${full}" outside output root ("${realOut}")`);
      }
      await unlink(full);
    }
  });
}

function safeFile(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..' || /^\.+$/.test(cleaned)) {
    return 'entry';
  }
  return cleaned;
}

export function assignUniqueFilenames(ids: string[]): string[] {
  const used = new Set<string>();
  return ids.map((id) => {
    const base = safeFile(id);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix++}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** F-42820520 / F-0167c1f5: reject missing, whitespace-only, or swallowed-flag path arguments. */
function requirePathArg(flag: string, value: string | undefined, example: string, io: CliIo): string | null {
  if (!value || value.trim().length === 0 || value.startsWith('-')) {
    const got = value ?? '(missing)';
    const extra = value?.startsWith('-')
      ? ` — '${value}' looks like a swallowed flag, not a directory`
      : ` (e.g., ${flag} ${example})`;
    io.error(
      `Error: ${flag} requires a path value that does not start with '-' (got '${got}')${extra}`,
    );
    return null;
  }
  return value;
}

const LONG_FLAGS = [
  '--help',
  '--version',
  '--summary',
  '--verify',
  '--diff',
  '--detailed',
  '--out',
  '--tile-size-cm',
  '--sign',
  '--watch',
  '--validate-only',
  '--verbose',
  '--warnings-only',
  '--strict',
] as const;

const KNOWN_FLAGS = new Set<string>([...LONG_FLAGS, '-h', '-v', '-V']);
const STANDALONE_MODE_FLAGS = new Set<string>([
  '--help',
  '-h',
  '--version',
  '-v',
  '-V',
  '--summary',
  '--verify',
  '--diff',
]);
const SINGLE_VALUE_FLAGS = new Set<string>(['--out', '--tile-size-cm', '--summary', '--verify']);

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => {
    const row = new Array<number>(n + 1);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function suggestFlag(unknown: string): string | undefined {
  const uStem = unknown.replace(/^-+/, '');
  if (uStem.length < 2) return undefined;
  let best: string | undefined;
  let bestD = Infinity;
  for (const flag of LONG_FLAGS) {
    const fStem = flag.replace(/^-+/, '');
    const maxAllowed = Math.min(3, Math.floor(Math.min(uStem.length, fStem.length) / 2));
    if (maxAllowed < 1) continue;
    const d = levenshtein(uStem, fStem);
    if (d <= maxAllowed && d < bestD) {
      bestD = d;
      best = flag;
    }
  }
  return best;
}

function invokedAsCli(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url));
    const entryPath = realpathSync(resolve(entry));
    return pathToFileURL(selfPath).href === pathToFileURL(entryPath).href;
  } catch {
    return false;
  }
}

if (invokedAsCli()) {
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
  runUnrealCli(process.argv.slice(2)).then((code) => process.exit(code)).catch((err: Error) => {
    console.error(`Fatal: ${err.message}`);
    if (process.argv.includes('--verbose') && err.stack) {
      console.error(err.stack);
    }
    process.exit(1);
  });
}
