#!/usr/bin/env node
// cli.ts — world-forge-export-unreal CLI

import { readFileSync, realpathSync } from 'node:fs';
import { readFile, readdir, stat, unlink, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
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
import type { WorldProject } from '@world-forge/schema';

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
  --validate-only      Validate without writing files
  --verbose            Show detailed export diagnostics
  --warnings-only      Show non-lossless/warning fidelity entries (hides lossless/info)
  --strict             Exit 1 when fidelity reports dropped entries or incomplete actors
  -v, -V, --version    Print package and pack format versions and exit 0
  -h, --help           Show this help

Summary / diff options:
  --summary <dir>      Print summary of the pack at <dir> (also --summary=<dir>).
                       <dir> must be a path and must not start with '-'
  --verify <dir>       Verify pack Signature (Meta + payload files on disk);
                       exit non-zero on mismatch or unsigned (also --verify=<dir>).
                       <dir> must be a path and must not start with '-'
  --diff <a> <b>       Compare packs at <a> (previous) and <b> (new)
  --detailed           With --diff, list added/removed/changed ids

Exit codes:
  0  success (export completed, --validate-only passed, --summary printed even when
     Signature is INVALID, or --diff completed even when changes exist)
  1  error (bad args, unreadable/invalid input, validation failure, write failure,
     --strict triggered by dropped/incomplete content, or --verify on an unsigned
     or tampered pack)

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
  actors/props.json              — placed props with walkable collision
  actors/hazards.json            — typed hazard definitions + zone volume actors
  actors/spawns.json             — PlayerStart spawn locations (cm, Z-up)
  connections.json               — ZoneConnection → LevelStreamingHint
  world-partition.json           — grid cell hints (gridWidth/gridHeight → UE cells)
  fidelity.json                  — what was lossless / approximated / dropped

See also: world-forge-export-godot (Godot 4), world-forge-export (AI RPG Engine).`;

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

function formatFidelitySummaryLine(summary: FidelitySummary, indent = ''): string {
  return `${indent}Fidelity: ${summary.losslessPercent}% lossless (${summary.total} entries, ${summary.dropped} dropped, ${summary.approximated} approximated); incomplete=${summary.incomplete}`;
}

function reportIncompletePackDiagnostics(result: UnrealExportResult): void {
  // UE-B-003: surface dropped entities to stderr so users (and CI) see exactly
  // which actors the pack is missing and why.
  const droppedActors = result.contentPack.Actors.Dropped;
  if (droppedActors.length > 0) {
    console.error(
      `Warning: pack is INCOMPLETE — ${droppedActors.length} entity placement(s) dropped:`,
    );
    for (const d of droppedActors) {
      console.error(`  - Entity "${d.ActorId}" in missing zone "${d.ZoneId}": ${d.Reason}`);
    }
    console.error(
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
    console.error(`Warning: ${droppedTransitions.length} transition(s) dropped:`);
    for (const e of droppedTransitions) {
      const id = e.entityId ?? e.fieldPath ?? '(unknown)';
      console.error(`  - Transition "${id}": ${e.message}${e.reason ? ` (${e.reason})` : ''}`);
    }
    console.error(
      `Hint: fix the missing zoneId/targetZoneId refs in the source project so the UE5 loader can place these lifts/warps.`,
    );
  }
}

function printFidelityEntries(entries: FidelityEntry[], verbose: boolean, warningsOnly: boolean): void {
  if (!verbose && !warningsOnly) return;
  // UE-B-008 / F-9a40d48a: `--warnings-only` filters to meaningful entries even without `--verbose`.
  const filtered = warningsOnly
    ? entries.filter((e) => e.level !== 'lossless' || e.severity !== 'info')
    : entries;
  const header = warningsOnly
    ? `\n--- Fidelity entries (warnings only: ${filtered.length}/${entries.length}) ---`
    : '\n--- Fidelity entries ---';
  console.log(header);
  for (const e of filtered) {
    console.log(`  [${e.level}/${e.severity}] ${e.domain}: ${e.message}`);
  }
}

function exitIfStrictFailed(result: UnrealExportResult, strict: boolean): void {
  const s = result.fidelity.summary;
  const incomplete = s.incomplete || result.contentPack.Actors.Incomplete;
  if (strict && (incomplete || s.dropped > 0)) {
    console.error(
      `Error: --strict failed — fidelity reported ${s.dropped} dropped entr${s.dropped === 1 ? 'y' : 'ies'} (incomplete=${incomplete}).`,
    );
    console.error(
      'Hint: inspect --warnings-only or fidelity.json to resolve dropped fields/references in the source project, or omit --strict.',
    );
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log(USAGE);
    process.exit(0);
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
      const suggestion = suggestFlag(flagName);
      console.error(`Error: unknown option '${tok}'.` + (suggestion ? ` Did you mean ${suggestion}?` : ''));
      if (args[0]?.startsWith('-') && !hasModeInArgs && suggestion && !STANDALONE_MODE_FLAGS.has(suggestion)) {
        console.error('Hint: project.json must be the first argument; flags follow.');
      } else if (!suggestion) {
        console.error('Hint: run world-forge-export-unreal --help to see valid options.');
      }
      process.exit(1);
    }

    if (flagName === '--diff' && inlineVal !== undefined) {
      console.error('Error: --diff requires two pack directory paths (e.g., --diff ./prev ./new)');
      process.exit(1);
    }

    if (inlineVal !== undefined && !SINGLE_VALUE_FLAGS.has(flagName)) {
      console.error(`Error: option '${flagName}' does not take a value (got '${tok}').`);
      process.exit(1);
    }

    if (flagName === '--help' || flagName === '-h') {
      wantHelp = true;
    } else if (flagName === '--version' || flagName === '-v' || flagName === '-V') {
      wantVersion = true;
    } else if (flagName === '--summary') {
      if (summaryDir !== undefined) {
        console.error('Error: duplicate --summary option — pass --summary only once.');
        process.exit(1);
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      summaryDir = requirePathArg('--summary', val, './UnrealPack');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--verify') {
      if (verifyDir !== undefined) {
        console.error('Error: duplicate --verify option — pass --verify only once.');
        process.exit(1);
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      verifyDir = requirePathArg('--verify', val, './UnrealPack');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--diff') {
      if (diffDirs !== undefined) {
        console.error('Error: duplicate --diff option — pass --diff only once.');
        process.exit(1);
      }
      const prev = args[i + 1];
      const next = args[i + 2];
      if (!prev || !next || prev.startsWith('-') || next.startsWith('-')) {
        console.error('Error: --diff requires two pack directory paths (e.g., --diff ./prev ./new)');
        process.exit(1);
      }
      diffDirs = [prev, next];
      i += 2;
    } else if (flagName === '--detailed') {
      detailed = true;
    } else if (flagName === '--out') {
      if (outDir !== undefined) {
        console.error('Error: duplicate --out option — pass --out only once.');
        console.error('Hint: world-forge-export-unreal <project.json> [--out ./UnrealPack]');
        process.exit(1);
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      outDir = requirePathArg('--out', val, './UnrealPack');
      exportFlagsUsed.push('--out');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--tile-size-cm') {
      if (tileSizeRaw !== undefined) {
        console.error('Error: duplicate --tile-size-cm option — pass --tile-size-cm only once.');
        console.error('Hint: world-forge-export-unreal <project.json> [--tile-size-cm 100]');
        process.exit(1);
      }
      const val = inlineVal !== undefined ? inlineVal : args[i + 1];
      if (!val) {
        console.error('Error: --tile-size-cm requires a numeric value (e.g., --tile-size-cm 200)');
        process.exit(1);
      }
      tileSizeRaw = val;
      exportFlagsUsed.push('--tile-size-cm');
      if (inlineVal === undefined) i += 1;
    } else if (flagName === '--sign') {
      sign = true;
      exportFlagsUsed.push('--sign');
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
    console.log(USAGE);
    process.exit(0);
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
      console.error('Error: --version cannot be combined with other arguments.');
      process.exit(1);
    }
    console.log(`world-forge-export-unreal v${getPackageVersion()} (pack format ${UNREAL_PACK_FORMAT_VERSION})`);
    process.exit(0);
  }

  const activeModes = [
    summaryDir !== undefined ? '--summary' : null,
    verifyDir !== undefined ? '--verify' : null,
    diffDirs !== undefined ? '--diff' : null,
  ].filter((m): m is string => m !== null);

  if (activeModes.length > 1) {
    console.error(`Error: ${activeModes.join(' and ')} cannot be combined.`);
    process.exit(1);
  }

  // UE-FT-005: read-only subcommands (--summary, --verify, --diff) run after full arg validation.
  if (summaryDir !== undefined) {
    if (detailed) {
      console.error("Error: option '--detailed' cannot be used with --summary (only valid with --diff).");
      process.exit(1);
    }
    if (exportFlagsUsed.length > 0) {
      console.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --summary.`);
      process.exit(1);
    }
    if (positionals.length > 0) {
      console.error(`Error: unexpected argument '${positionals[0]}' with --summary.`);
      console.error('Hint: world-forge-export-unreal --summary <pack-dir>');
      process.exit(1);
    }
    const result = await summarizePack(resolve(summaryDir));
    if ('error' in result) {
      console.error(`Error: ${result.error}`);
      if (result.hint) console.error(`Hint: ${result.hint}`);
      process.exit(1);
    }
    console.log(formatSummary(result));
    process.exit(0);
  }

  if (verifyDir !== undefined) {
    if (detailed) {
      console.error("Error: option '--detailed' cannot be used with --verify (only valid with --diff).");
      process.exit(1);
    }
    if (exportFlagsUsed.length > 0) {
      console.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --verify.`);
      process.exit(1);
    }
    if (positionals.length > 0) {
      console.error(`Error: unexpected argument '${positionals[0]}' with --verify.`);
      console.error('Hint: world-forge-export-unreal --verify <pack-dir>');
      process.exit(1);
    }
    const result = await summarizePack(resolve(verifyDir));
    if ('error' in result) {
      console.error(`Error: ${result.error}`);
      if (result.hint) console.error(`Hint: ${result.hint}`);
      process.exit(1);
    }
    if (!result.meta.signed) {
      console.error('Error: pack is not signed (no Signature on pack.json).');
      console.error('Hint: re-export with --sign, then --verify.');
      process.exit(1);
    }
    if (result.meta.signatureValid !== true) {
      console.error(`Error: pack signature is INVALID${result.meta.signatureReason ? `: ${result.meta.signatureReason}` : '.'}`);
      process.exit(1);
    }
    console.log(`Signature valid (${result.meta.signatureAlgorithm ?? 'sha256'}).`);
    process.exit(0);
  }

  if (diffDirs !== undefined) {
    if (exportFlagsUsed.length > 0) {
      console.error(`Error: option '${exportFlagsUsed[0]}' cannot be used with --diff.`);
      process.exit(1);
    }
    if (positionals.length > 0) {
      console.error(`Error: unexpected argument '${positionals[0]}' with --diff.`);
      console.error('Hint: world-forge-export-unreal --diff <prev-dir> <new-dir> [--detailed]');
      process.exit(1);
    }
    const [prev, next] = diffDirs;
    const result = await diffPacks(resolve(prev), resolve(next));
    if ('error' in result) {
      console.error(`Error: ${result.error}`);
      if (result.hint) console.error(`Hint: ${result.hint}`);
      process.exit(1);
    }
    console.log(formatDiff(result, detailed));
    process.exit(0);
  }

  if (detailed) {
    console.error('Error: --detailed is only valid with --diff.');
    console.error('Hint: world-forge-export-unreal --diff <prev-dir> <new-dir> --detailed');
    process.exit(1);
  }

  if (args[0]?.startsWith('-')) {
    console.error(`Error: expected a project.json path as the first argument (got '${args[0]}').`);
    console.error('Hint: project.json must be the first argument; flags follow.');
    process.exit(1);
  }

  if (positionals.length > 1) {
    console.error(`Error: unexpected argument '${positionals[1]}'.`);
    console.error(
      `Hint: pass --out <dir> to set the output directory (e.g., world-forge-export-unreal ${positionals[0]} --out ${positionals[1]}).`,
    );
    process.exit(1);
  }

  const projectPath = positionals[0];
  const finalOutDir = outDir ?? './UnrealPack';

  const tileSizeCm = tileSizeRaw !== undefined ? Number(tileSizeRaw) : undefined;
  if (tileSizeCm !== undefined && (!Number.isFinite(tileSizeCm) || tileSizeCm <= 0)) {
    console.error(`Error: --tile-size-cm must be a positive finite number (got "${tileSizeRaw}")`);
    process.exit(1);
  }

  const projectAbs = resolve(projectPath);
  let projectStat;
  try {
    projectStat = await stat(projectAbs);
  } catch (err) {
    console.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
    console.error(
      'Hint: pass a readable WorldProject JSON file as the first argument (e.g., world-forge-export-unreal ./my-world.json --out ./UnrealPack).',
    );
    process.exit(1);
  }

  if (projectStat.isDirectory()) {
    const hasPackJson = await fileExists(join(projectAbs, 'pack.json'));
    if (hasPackJson) {
      console.error(`Error: "${projectPath}" is an exported Unreal pack directory, not a WorldProject JSON file.`);
      console.error(
        `Hint: Did you mean --summary "${projectPath}" or --verify "${projectPath}"? To export, pass an authored WorldProject .json file.`,
      );
    } else {
      console.error(`Error: "${projectPath}" is a directory, not a WorldProject JSON file.`);
      console.error(
        `Hint: pass an authored WorldProject .json file path (e.g., ${join(projectPath, 'project.json')}), or use --summary <dir> / --verify <dir> on an exported pack directory.`,
      );
    }
    process.exit(1);
  }

  let raw: string;
  try {
    raw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
  } catch (err) {
    console.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
    console.error('Hint: pass a readable WorldProject JSON file as the first argument.');
    process.exit(1);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    console.error(`Error: "${projectPath}" is not valid JSON: ${(err as Error).message}`);
    console.error(
      'Hint: check for syntax errors (trailing commas, unquoted keys, or truncated text) in the WorldProject JSON file.',
    );
    process.exit(1);
  }

  const exportedPackKind = detectExportedPackKind(parsedJson);
  if (exportedPackKind) {
    console.error(`Error: "${projectPath}" looks like an exported ${exportedPackKind}, not an authored WorldProject JSON file.`);
    console.error(
      `Hint: <project.json> expects an authored WorldProject document. To inspect an exported Unreal pack directory, use --summary "${dirname(projectPath)}" or --verify "${dirname(projectPath)}".`,
    );
    process.exit(1);
  }

  const project = parsedJson as WorldProject;
  const exportOptions: { tileSizeCm?: number } = {};
  if (tileSizeCm !== undefined) exportOptions.tileSizeCm = tileSizeCm;
  const result = exportToUnreal(
    project,
    Object.keys(exportOptions).length > 0 ? exportOptions : undefined,
  );

  if (!result.success) {
    console.error('Validation failed:');
    for (const e of result.errors) {
      console.error(`  [${e.path}] ${e.message}`);
    }
    console.error(
      'Hint: fix the listed validation errors in the source WorldProject JSON, then re-run. Use --validate-only to check without writing files.',
    );
    process.exit(1);
  }

  if (validateOnly) {
    console.log('Validation passed.');
    for (const w of result.warnings) console.log(`  - ${w}`);
    console.log(formatFidelitySummaryLine(result.fidelity.summary));
    reportIncompletePackDiagnostics(result);
    printFidelityEntries(result.fidelity.entries, verbose, warningsOnly);
    exitIfStrictFailed(result, strict);
    process.exit(0);
  }

  const resolvedOut = resolve(finalOutDir);
  try {
    const existing = await stat(resolvedOut);
    if (!existing.isDirectory()) {
      console.error(`Error: --out path "${resolvedOut}" already exists and is not a directory.`);
      console.error(
        `Hint: pass a writable directory path to --out (or remove the existing file at ${resolvedOut}) and retry.`,
      );
      process.exit(1);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Error: cannot access --out path "${resolvedOut}": ${msg}`);
      console.error(
        `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
      );
      process.exit(1);
    }
  }

  try {
    await mkdir(resolvedOut, { recursive: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: cannot create --out directory "${resolvedOut}": ${msg}`);
    console.error(
      `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
    );
    process.exit(1);
  }

  const zoneCount = result.contentPack.Zones.length;
  const districtCount = result.contentPack.Districts.length;
  const zoneFiles = assignUniqueFilenames(result.contentPack.Zones.map((z) => z.Id));
  const districtFiles = assignUniqueFilenames(result.contentPack.Districts.map((d) => d.Id));

  let writeStep = 'subdirectories';
  try {
    writeStep = 'zones/';
    await mkdir(join(resolvedOut, 'zones'), { recursive: true });
    writeStep = 'districts/';
    await mkdir(join(resolvedOut, 'districts'), { recursive: true });
    writeStep = 'actors/';
    await mkdir(join(resolvedOut, 'actors'), { recursive: true });

    // UE-B-002: progress signal for long exports. Emit a single-line status to
    // stderr before multi-second batches so users don't see a silent pause.
    process.stderr.write(
      `Converting Unreal pack: ${zoneCount} zones, ${districtCount} districts — writing to disk...\n`,
    );

    // F-c05ddc11: prune stale zones/*.json and districts/*.json left behind by
    // prior exports into the same --out directory before writing current files.
    writeStep = 'zones/ (stale cleanup)';
    await pruneUnreferencedJsonFiles(
      join(resolvedOut, 'zones'),
      new Set(zoneFiles.map((f) => `${f}.json`)),
    );
    writeStep = 'districts/ (stale cleanup)';
    await pruneUnreferencedJsonFiles(
      join(resolvedOut, 'districts'),
      new Set(districtFiles.map((f) => `${f}.json`)),
    );

    // Single-file writes stay sequential for determinism.
    const sequentialWrites: Array<[string, string, unknown]> = [
      ['world-partition.json', join(resolvedOut, 'world-partition.json'), result.contentPack.WorldPartition],
      ['connections.json', join(resolvedOut, 'connections.json'), result.contentPack.Connections],
      ['fidelity.json', join(resolvedOut, 'fidelity.json'), result.fidelity],
      ['actors/manifest.json', join(resolvedOut, 'actors', 'manifest.json'), result.contentPack.Actors],
      [
        'actors/parallax-manifest.json',
        join(resolvedOut, 'actors', 'parallax-manifest.json'),
        result.contentPack.Parallax,
      ],
      ['actors/transitions.json', join(resolvedOut, 'actors', 'transitions.json'), result.contentPack.Transitions],
      ['actors/strata.json', join(resolvedOut, 'actors', 'strata.json'), result.contentPack.Strata],
      ['actors/tiles.json', join(resolvedOut, 'actors', 'tiles.json'), result.contentPack.Tiles],
      ['actors/props.json', join(resolvedOut, 'actors', 'props.json'), result.contentPack.Props],
      ['actors/hazards.json', join(resolvedOut, 'actors', 'hazards.json'), result.contentPack.Hazards],
      ['actors/spawns.json', join(resolvedOut, 'actors', 'spawns.json'), result.contentPack.Spawns ?? []],
    ];

    for (const [label, dest, payload] of sequentialWrites) {
      writeStep = label;
      await writeFile(dest, JSON.stringify(payload, null, 2));
    }

    // UE-B-001: zone + district writes are concurrent; aggregate per-file failures.
    const zoneWrites = await Promise.allSettled(
      result.contentPack.Zones.map((zone, i) => {
        const path = join(resolvedOut, 'zones', `${zoneFiles[i]}.json`);
        return writeFile(path, JSON.stringify(zone, null, 2)).then(() => ({ path, id: zone.Id }));
      }),
    );
    const districtWrites = await Promise.allSettled(
      result.contentPack.Districts.map((district, i) => {
        const path = join(resolvedOut, 'districts', `${districtFiles[i]}.json`);
        return writeFile(path, JSON.stringify(district, null, 2)).then(() => ({ path, id: district.Id }));
      }),
    );

    const writeFailures: Array<{ kind: 'zone' | 'district'; index: number; message: string }> = [];
    zoneWrites.forEach((r, i) => {
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
        writeFailures.push({ kind: 'zone', index: i, message: `zones/${zoneFiles[i]}.json: ${msg}` });
      }
    });
    districtWrites.forEach((r, i) => {
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
        writeFailures.push({ kind: 'district', index: i, message: `districts/${districtFiles[i]}.json: ${msg}` });
      }
    });

    if (writeFailures.length > 0) {
      console.error(
        `Pack incomplete: ${writeFailures.length} file write(s) failed. The pack at ${resolvedOut} is corrupted and must not be loaded by UE5:`,
      );
      for (const f of writeFailures) console.error(`  - ${f.message}`);
      console.error(
        `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
      );
      process.exit(1);
    }

    if (sign) {
      // F-36785d5f / F-c05ddc11: dynamic import keeps exportToUnreal browser-safe;
      // signing after payload writes hashes every exported payload file on disk.
      writeStep = 'pack.json (signing)';
      result.contentPack.Meta = await applyPackSigning(result.contentPack.Meta, {
        algorithm: 'sha256',
        packDir: resolvedOut,
      });
    }

    writeStep = 'pack.json';
    await writeFile(join(resolvedOut, 'pack.json'), JSON.stringify(result.contentPack.Meta, null, 2));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(
      `Pack incomplete: 1 file write(s) failed. The pack at ${resolvedOut} is corrupted and must not be loaded by UE5:`,
    );
    console.error(`  - ${writeStep}: ${msg}`);
    console.error(
      `Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`,
    );
    process.exit(1);
  }

  console.log(`Exported to ${resolvedOut}/`);
  console.log(
    `  ${result.contentPack.Zones.length} zones, ${result.contentPack.Districts.length} districts, ${result.contentPack.Actors.All.length} actors, ${result.contentPack.Connections.length} connections`,
  );
  console.log(
    `  WorldPartition cells: ${result.contentPack.WorldPartition.CellsX} × ${result.contentPack.WorldPartition.CellsY} @ ${result.contentPack.WorldPartition.CellSizeCm} cm`,
  );
  console.log(formatFidelitySummaryLine(result.fidelity.summary, '  '));

  reportIncompletePackDiagnostics(result);

  for (const w of result.warnings) console.log(`  - ${w}`);

  printFidelityEntries(result.fidelity.entries, verbose, warningsOnly);
  exitIfStrictFailed(result, strict);
}

async function pruneUnreferencedJsonFiles(dir: string, keepFileNames: Set<string>): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.json') && !keepFileNames.has(entry.name)) {
      await unlink(join(dir, entry.name));
    }
  }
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
    while (used.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }
    used.add(candidate);
    return candidate;
  });
}

/** F-42820520: a following token that starts with '-' is another flag, not a path. */
function requirePathArg(flag: string, value: string | undefined, example: string): string {
  if (!value || value.startsWith('-')) {
    const got = value ?? '(missing)';
    const extra = value?.startsWith('-')
      ? ` — '${value}' looks like a swallowed flag, not a directory`
      : ` (e.g., ${flag} ${example})`;
    console.error(
      `Error: ${flag} requires a path value that does not start with '-' (got '${got}')${extra}`,
    );
    process.exit(1);
    throw new Error('unreachable');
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
  main().catch((err: Error) => {
    console.error(`Fatal: ${err.message}`);
    if (process.argv.includes('--verbose') && err.stack) {
      console.error(err.stack);
    }
    process.exit(1);
  });
}
