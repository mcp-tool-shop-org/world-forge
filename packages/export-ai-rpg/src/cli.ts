#!/usr/bin/env node
// cli.ts — world-forge export CLI

import { readFile, writeFile, mkdir, stat, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { exportToEngine, splitExportFailureErrors, type ExportProfile, type ExportResult } from './export.js';
import {
  importProject,
  importFromExportResult,
  type ImportResult,
  type ImportError,
} from './import.js';
import type { WorldProject } from '@world-forge/schema';
import { buildFidelityReport, type FidelityEntry, type FidelityReport } from './fidelity.js';
import type { AiRpgEncounterBlocker } from './encounter-types.js';
import type { AiRpgDialogueSpeakerBlocker } from './convert-dialogues.js';

const USAGE = `Usage: world-forge-export <project.json> [options]
       world-forge-export --import <file-or-pack-dir> [options]
       world-forge-export --from-pack <pack-dir> [options]

Options:
  --out <dir>               Output directory (default: ./export) (created if missing).
                            <dir> must be a directory path and must not start with '-'.
                            Mutually exclusive with --validate-only and --dry-run.
  --import <file-or-dir>    Import a WorldProject, ContentPack, ExportResult, ProjectBundle
                            JSON file, or a pack directory. Writes WorldProject JSON to
                            --out (world-project.json) or stdout if --out is omitted.
                            Mutually exclusive with <project.json> export and --from-pack.
  --from-pack <dir>         Import a pack directory as importFromExportResult
                            (content-pack.json + pack-meta.json + manifest.json).
                            Reads sidecar assets.json /
                            asset-bindings.json / asset-packs.json when present.
  --validate-only           Validate without writing files
                            (mutually exclusive with --out and --dry-run)
  --profile <name>          Export profile: 'release' (default) or 'debug' (export-only).
                            debug adds a _debug block (timestamp, schemaVersion,
                            sourceProjectId, fidelityVerbose) and keeps every
                            fidelity entry. release is the stable, minimal output.
  --dry-run                 Validate + report sizes without writing files
                            (mutually exclusive with --out and --validate-only)
  --no-emit-schema-version  Strip the ContentPack.schemaVersion field (export-only)
  --emit-schema-version     Force-on (export-only). Wins over --no-emit-schema-version
                            and over WORLD_FORGE_EMIT_SCHEMA_VERSION=0/false/off.
                            (default: schemaVersion IS emitted; the env var
                            WORLD_FORGE_EMIT_SCHEMA_VERSION=0 disables it)
  --verbose                 Show detailed diagnostics on every path
                            (success, --validate-only, --dry-run, and failure;
                            includes err.stack on failure)
  --strict                  Exit 1 when warnings.length > 0 or fidelity has
                            dropped/approximated entries (CI-friendly)
  --version, -V, -v         Print package version and exit
  --help, -h                Show this help

Produces (under --out):
  content-pack.json         — engine ContentPack
  manifest.json             — GameManifest
  pack-meta.json            — PackMetadata
  fidelity.json             — lossless / approximated / dropped report
  assets.json               — when ExportResult.assets is present
  asset-bindings.json       — when ExportResult.assetBindings is present
  asset-packs.json          — when ExportResult.assetPacks is present

<project.json> may be the first argument or the first non-option token
(so \`world-forge-export --validate-only project.json\` is accepted).
Value flags accept both \`--flag <value>\` and \`--flag=<value>\` syntax.
Unknown options (any token starting with '-' that is not listed above)
are errors: the CLI prints "Error: unknown option '<flag>'. See --help."
and exits 1. This tool has no --pretty flag.

Exit codes:
  0  success (or --validate-only / --dry-run / --help / --version passed)
  1  any error (bad args, unreadable input, invalid JSON, schema validation failure,
     AI RPG readiness blocker, import failure, --strict warning/fidelity failure,
     or write failure)

See also: world-forge-export-godot (for Godot 4 2D RPGs),
          world-forge-export-unreal (for Unreal Engine 5 2.5D games).`;

const FLAGS_NO_VALUE = new Set([
  '--help',
  '-h',
  '--version',
  '-V',
  '-v',
  '--validate-only',
  '--verbose',
  '--dry-run',
  '--strict',
  '--no-emit-schema-version',
  '--emit-schema-version',
]);
const FLAGS_WITH_VALUE = new Set(['--out', '--profile', '--import', '--from-pack']);

/** F-cdc8dd23: Guard against accidentally buffering multi-hundred-MB binary inputs as JSON. */
const MAX_JSON_INPUT_BYTES = 50 * 1024 * 1024;
const OPTIONAL_EXPORT_SIDECARS = ['assets.json', 'asset-bindings.json', 'asset-packs.json'] as const;
/** Column width for filenames and the Total label in `--dry-run` size tables. */
const DRY_RUN_NAME_COL = 22;

// F-36ef8817: Exit cleanly when a downstream pipe reader (head, jq, Select-Object -First) closes early.
process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE' || err.code === 'EOF') {
    process.exit(0);
  }
  throw err;
});

function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

async function readPackageVersion(): Promise<string> {
  const raw = await readFile(new URL('../package.json', import.meta.url), 'utf-8');
  const pkg = JSON.parse(stripUtf8Bom(raw)) as { version?: unknown };
  return typeof pkg.version === 'string' && pkg.version.length > 0 ? pkg.version : '0.0.0';
}

function describeJsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

async function readBoundedJsonText(
  filePath: string,
  displayLabel: string,
  opts?: { hintImportOnDir?: boolean },
): Promise<string> {
  let st;
  try {
    st = await stat(filePath);
  } catch (err) {
    throw new Error(`cannot read "${displayLabel}": ${(err as Error).message}`);
  }
  if (st.isDirectory()) {
    if (opts?.hintImportOnDir) {
      throw new Error(
        `"${displayLabel}" is a directory, not a WorldProject JSON file. To import an exported pack directory, use '--import "${displayLabel}"' or '--from-pack "${displayLabel}"'.`,
      );
    }
    throw new Error(`cannot read "${displayLabel}": path is a directory, expected a JSON file`);
  }
  if (st.size > MAX_JSON_INPUT_BYTES) {
    throw new Error(
      `cannot read "${displayLabel}": file size (${st.size} bytes) exceeds the ${MAX_JSON_INPUT_BYTES}-byte JSON limit`,
    );
  }
  try {
    const raw = await readFile(filePath, 'utf-8');
    return stripUtf8Bom(raw);
  } catch (err) {
    throw new Error(`cannot read "${displayLabel}": ${(err as Error).message}`);
  }
}

async function ensureOutputDirectory(resolvedOut: string, displayOut: string): Promise<boolean> {
  try {
    const st = await stat(resolvedOut);
    if (!st.isDirectory()) {
      console.error(
        `Error: --out path "${displayOut}" already exists and is a file, not a directory. Pass a directory path to --out (e.g., --out ./my-export).`,
      );
      process.exitCode = 1;
      return false;
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      console.error(`Error: cannot access --out path "${displayOut}": ${(err as Error).message}`);
      process.exitCode = 1;
      return false;
    }
  }
  try {
    await mkdir(resolvedOut, { recursive: true });
  } catch (err) {
    console.error(`Error: cannot create --out directory "${displayOut}": ${(err as Error).message}`);
    process.exitCode = 1;
    return false;
  }
  return true;
}

async function writeFilesAtomically(
  dir: string,
  files: Array<{ name: string; json: string }>,
): Promise<void> {
  const nonce = `.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  // Commit manifest.json last so manifest + contentHash never precede updated content-pack.json.
  const ordered = [
    ...files.filter((f) => f.name !== 'manifest.json'),
    ...files.filter((f) => f.name === 'manifest.json'),
  ];
  const staged: Array<{ tmpPath: string; finalPath: string }> = [];
  try {
    for (const f of ordered) {
      const tmpPath = join(dir, `.${f.name}${nonce}`);
      const finalPath = join(dir, f.name);
      await writeFile(tmpPath, f.json);
      staged.push({ tmpPath, finalPath });
    }
    for (const s of staged) {
      await rename(s.tmpPath, s.finalPath);
    }
  } catch (err) {
    for (const s of staged) {
      await rm(s.tmpPath, { force: true }).catch(() => {});
    }
    throw err;
  }
}

/** F-4ac43db0: --emit-schema-version wins over --no-emit-schema-version and over env. */
function resolveEmitSchemaVersion(present: ReadonlySet<string>): boolean {
  if (present.has('--emit-schema-version')) return true;
  if (present.has('--no-emit-schema-version')) return false;
  const raw = process.env.WORLD_FORGE_EMIT_SCHEMA_VERSION;
  if (raw !== undefined) {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'yes' || v === 'on' || v === '') return true;
  }
  return true;
}

function printWarningsAndFidelityList(
  warnings: string[],
  fidelity: FidelityReport,
  log: (...args: unknown[]) => void = (...args) => console.log(...args),
): void {
  if (warnings.length > 0) {
    log('Warnings:');
    for (const w of warnings) {
      const lines = w.split(/\r?\n/);
      log(`  - ${lines[0]}`);
      for (let i = 1; i < lines.length; i++) {
        const trimmed = lines[i].trimStart();
        if (trimmed.length > 0) {
          log(`    ${trimmed}`);
        }
      }
    }
  }
  if (fidelity.entries.length > 0) {
    log('Fidelity:');
    for (const e of fidelity.entries) {
      log(`  [${e.level}/${e.domain}] ${e.reason}: ${e.message}`);
    }
  }
}

function printWarningsAndFidelity(exportResult: ExportResult): void {
  printWarningsAndFidelityList(exportResult.warnings, exportResult.fidelity);
}

function parsePackJson(raw: string, filename: string, dir: string): unknown {
  try {
    return JSON.parse(stripUtf8Bom(raw));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`invalid JSON in ${filename} in "${dir}": ${detail}`);
  }
}

async function readPackFileText(filePath: string, filename: string, dir: string): Promise<string> {
  let st;
  try {
    st = await stat(filePath);
  } catch (err) {
    throw new Error(`cannot read ${filename} in "${dir}": ${(err as Error).message}`);
  }
  if (st.isDirectory()) {
    throw new Error(`cannot read ${filename} in "${dir}": expected a JSON file, found a directory`);
  }
  if (st.size > MAX_JSON_INPUT_BYTES) {
    throw new Error(
      `cannot read ${filename} in "${dir}": file size (${st.size} bytes) exceeds the ${MAX_JSON_INPUT_BYTES}-byte JSON limit`,
    );
  }
  try {
    const raw = await readFile(filePath, 'utf-8');
    return stripUtf8Bom(raw);
  } catch (err) {
    throw new Error(`cannot read ${filename} in "${dir}": ${(err as Error).message}`);
  }
}

async function readJsonIfExists(path: string, filename: string, dir: string): Promise<unknown | undefined> {
  let st;
  try {
    st = await stat(path);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return undefined;
    throw new Error(`cannot read ${filename} in "${dir}": ${(err as Error).message}`);
  }
  if (st.isDirectory()) {
    throw new Error(`invalid sidecar ${filename} in "${dir}": expected a JSON file, found a directory`);
  }
  if (st.size > MAX_JSON_INPUT_BYTES) {
    throw new Error(
      `cannot read ${filename} in "${dir}": file size (${st.size} bytes) exceeds the ${MAX_JSON_INPUT_BYTES}-byte JSON limit`,
    );
  }
  let raw: string;
  try {
    raw = await readFile(path, 'utf-8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return undefined;
    throw new Error(`cannot read ${filename} in "${dir}": ${(err as Error).message}`);
  }
  return parsePackJson(raw, filename, dir);
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    const s = await stat(path);
    return s.isDirectory();
  } catch {
    return false;
  }
}

async function loadPackDirectory(dir: string): Promise<ExportResult> {
  let dirStat;
  try {
    dirStat = await stat(dir);
  } catch (err) {
    throw new Error(`cannot read pack directory "${dir}": ${(err as Error).message}`);
  }
  if (!dirStat.isDirectory()) {
    throw new Error(`"${dir}" is not a directory (use --import "${dir}" to import a single JSON file)`);
  }
  const contentPackRaw = await readPackFileText(join(dir, 'content-pack.json'), 'content-pack.json', dir);
  const manifestRaw = await readPackFileText(join(dir, 'manifest.json'), 'manifest.json', dir);
  const packMetaRaw = await readPackFileText(join(dir, 'pack-meta.json'), 'pack-meta.json', dir);
  const contentPack = parsePackJson(contentPackRaw, 'content-pack.json', dir);
  const manifest = parsePackJson(manifestRaw, 'manifest.json', dir);
  const packMeta = parsePackJson(packMetaRaw, 'pack-meta.json', dir);
  if (contentPack === null || typeof contentPack !== 'object' || Array.isArray(contentPack)) {
    throw new Error(
      `invalid content-pack.json in "${dir}": expected a JSON object, got ${describeJsonType(contentPack)}`,
    );
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error(
      `invalid manifest.json in "${dir}": expected a JSON object, got ${describeJsonType(manifest)}`,
    );
  }
  if (packMeta === null || typeof packMeta !== 'object' || Array.isArray(packMeta)) {
    throw new Error(
      `invalid pack-meta.json in "${dir}": expected a JSON object, got ${describeJsonType(packMeta)}`,
    );
  }
  const assets = await readJsonIfExists(join(dir, 'assets.json'), 'assets.json', dir);
  const assetBindings = await readJsonIfExists(join(dir, 'asset-bindings.json'), 'asset-bindings.json', dir);
  const assetPacks = await readJsonIfExists(join(dir, 'asset-packs.json'), 'asset-packs.json', dir);

  if (assets !== undefined && !Array.isArray(assets)) {
    throw new Error(
      `invalid sidecar assets.json in "${dir}": expected a JSON array, got ${describeJsonType(assets)}`,
    );
  }
  if (
    assetBindings !== undefined &&
    (assetBindings === null || typeof assetBindings !== 'object' || Array.isArray(assetBindings))
  ) {
    throw new Error(
      `invalid sidecar asset-bindings.json in "${dir}": expected a JSON object, got ${describeJsonType(assetBindings)}`,
    );
  }
  if (assetPacks !== undefined && !Array.isArray(assetPacks)) {
    throw new Error(
      `invalid sidecar asset-packs.json in "${dir}": expected a JSON array, got ${describeJsonType(assetPacks)}`,
    );
  }

  return {
    success: true,
    contentPack: contentPack as ExportResult['contentPack'],
    manifest: manifest as ExportResult['manifest'],
    packMeta: packMeta as ExportResult['packMeta'],
    warnings: [],
    fidelity: buildFidelityReport([]),
    assets: assets as ExportResult['assets'] | undefined,
    assetBindings: assetBindings as ExportResult['assetBindings'] | undefined,
    assetPacks: assetPacks as ExportResult['assetPacks'] | undefined,
  };
}

function printFidelityLine(e: FidelityEntry, indent = '  '): void {
  console.log(`${indent}[${e.level}/${e.domain}] ${e.reason}: ${e.message}`);
}

function printVerboseSuccess(
  exportResult: ExportResult,
  profile: ExportProfile,
  emitSchemaVersion: boolean,
): void {
  console.log('\n--- Verbose Diagnostics ---');
  console.log(`  Profile: ${profile}`);
  console.log(`  schemaVersion emitted: ${emitSchemaVersion ? 'yes' : 'no'}`);
  console.log(`  Zones: ${exportResult.contentPack.zones.length}`);
  console.log(`  Entities: ${exportResult.contentPack.entities.length}`);
  console.log(`  Districts: ${exportResult.contentPack.districts.length}`);
  console.log(`  Dialogues: ${exportResult.contentPack.dialogues.length}`);
  console.log(`  Items: ${exportResult.contentPack.items.length}`);
  console.log(`  Progression Trees: ${exportResult.contentPack.progressionTrees.length}`);
  console.log(`  Encounter Anchors: ${exportResult.contentPack.encounterAnchors.length}`);
  console.log(`  Faction Presences: ${exportResult.contentPack.factionPresences.length}`);
  console.log(`  Pressure Hotspots: ${exportResult.contentPack.pressureHotspots.length}`);
  console.log(`  Landmarks: ${exportResult.contentPack.landmarks.length}`);
  console.log(`  Loot Tables: ${exportResult.contentPack.lootTables.length}`);
  console.log(`  Crafting Stations: ${exportResult.contentPack.craftingStations.length}`);
  console.log(`  Market Nodes: ${exportResult.contentPack.marketNodes.length}`);
  console.log(`  Buildings: ${exportResult.contentPack.buildings.length}`);
  console.log(`  Hubs: ${exportResult.contentPack.hubs.length}`);
  console.log(`  Strongholds: ${exportResult.contentPack.strongholds.length}`);
  console.log(`  Strata: ${exportResult.contentPack.strata.length}`);
  console.log(`  Stratum Links: ${exportResult.contentPack.stratumLinks.length}`);
  console.log(`  Transitions: ${exportResult.contentPack.transitions.length}`);
  console.log(`  Spawn Points: ${exportResult.contentPack.spawnPoints.length}`);
  console.log(`  Player Template: ${exportResult.contentPack.playerTemplate ? 'yes' : 'no'}`);
  console.log(`  Build Catalog: ${exportResult.contentPack.buildCatalog ? 'yes' : 'no'}`);
  console.log(`  Fidelity entries: ${exportResult.fidelity.entries.length}`);
  for (const e of exportResult.fidelity.entries) {
    printFidelityLine(e, '    ');
  }
}

function writeStdout(text: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    process.stdout.write(text, (err) => {
      if (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EPIPE' || code === 'EOF') {
          resolvePromise();
          return;
        }
        rejectPromise(err);
      } else {
        resolvePromise();
      }
    });
  });
}

async function runImport(opts: {
  importPath: string;
  forcePackDir: boolean;
  outDir: string | undefined;
  hasOut: boolean;
  validateOnly: boolean;
  dryRun: boolean;
  verbose: boolean;
  strict: boolean;
}): Promise<void> {
  const { importPath, forcePackDir, outDir, hasOut, validateOnly, dryRun, verbose, strict } = opts;
  let imported: ImportResult | ImportError;
  try {
    const asDir = forcePackDir || await isDirectory(importPath);
    if (asDir) {
      const pack = await loadPackDirectory(importPath);
      imported = importFromExportResult(pack);
    } else {
      let raw: string;
      try {
        raw = await readBoundedJsonText(importPath, importPath);
      } catch (err) {
        console.error(`Error: ${(err as Error).message}`);
        if (verbose && err instanceof Error && err.stack) {
          console.error(err.stack);
        }
        process.exitCode = 1;
        return;
      }
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        console.error(
          `Error: "${importPath}" is not valid JSON — ${detail}. Fix the syntax at that location and re-run.`,
        );
        if (verbose && err instanceof Error && err.stack) {
          console.error(err.stack);
        }
        process.exitCode = 1;
        return;
      }
      imported = importProject(data);
    }
  } catch (err) {
    console.error(`Import failed: ${(err as Error).message}`);
    if (verbose && err instanceof Error && err.stack) {
      console.error(err.stack);
    }
    process.exitCode = 1;
    return;
  }

  if (!imported.success) {
    console.error(`Import failed: ${imported.message}`);
    const isSingleDuplicateError =
      imported.errors.length === 1 && imported.errors[0].message === imported.message;
    if (!isSingleDuplicateError) {
      for (const e of imported.errors) {
        console.error(`  [${e.path}] ${e.message}`);
      }
    }
    if (verbose) {
      console.error('\n--- Verbose Diagnostics ---');
      console.error(`  Input: ${importPath}`);
      console.error(`  Import did not succeed (${imported.errors.length} error(s)).`);
      for (const e of imported.errors) {
        console.error(`  [${e.path}] ${e.message}`);
      }
    }
    process.exitCode = 1;
    return;
  }

  const projectJson = JSON.stringify(imported.project, null, 2);

  if (validateOnly) {
    if (imported.isValid) {
      console.log(`Validation passed. (${imported.format})`);
    } else {
      console.log(`Import completed with ${imported.validationErrors.length} schema validation warning(s). (${imported.format})`);
    }
    printWarningsAndFidelityList(imported.warnings, imported.fidelityReport);
    if (verbose) {
      console.log('\n--- Verbose Diagnostics ---');
      console.log(`  Format: ${imported.format}`);
      console.log(`  Lossless: ${imported.lossless ? 'yes' : 'no'}`);
      console.log(`  Schema valid: ${imported.isValid ? 'yes' : 'no'}`);
      console.log(`  Zones: ${imported.project.zones.length}`);
      console.log(`  Entities: ${imported.project.entityPlacements.length}`);
      console.log(`  Items: ${imported.project.itemPlacements.length}`);
      console.log(`  Dialogues: ${imported.project.dialogues.length}`);
      console.log(`  Fidelity entries: ${imported.fidelityReport.entries.length}`);
      for (const e of imported.fidelityReport.entries) {
        printFidelityLine(e, '    ');
      }
    }
    process.exitCode = strictFailureExitCode(imported.warnings, imported.fidelityReport, strict);
    return;
  }

  if (dryRun) {
    console.log('Dry run — no files written.');
    console.log(`  Format: ${imported.format}`);
    console.log(`  Zones: ${imported.project.zones.length}`);
    console.log(`  Entities: ${imported.project.entityPlacements.length}`);
    console.log(`  world-project.json: ${Buffer.byteLength(projectJson, 'utf-8')} bytes`);
    printWarningsAndFidelityList(imported.warnings, imported.fidelityReport);
    if (verbose) {
      console.log('\n--- Verbose Diagnostics ---');
      console.log(`  Format: ${imported.format}`);
      console.log(`  Lossless: ${imported.lossless ? 'yes' : 'no'}`);
      console.log(`  Schema valid: ${imported.isValid ? 'yes' : 'no'}`);
      console.log(`  Zones: ${imported.project.zones.length}`);
      console.log(`  Entities: ${imported.project.entityPlacements.length}`);
      console.log(`  Items: ${imported.project.itemPlacements.length}`);
      console.log(`  Dialogues: ${imported.project.dialogues.length}`);
      console.log(`  Fidelity entries: ${imported.fidelityReport.entries.length}`);
      for (const e of imported.fidelityReport.entries) {
        printFidelityLine(e, '    ');
      }
    }
    process.exitCode = strictFailureExitCode(imported.warnings, imported.fidelityReport, strict);
    return;
  }

  if (!hasOut || !outDir) {
    await writeStdout(projectJson.endsWith('\n') ? projectJson : `${projectJson}\n`);
    printWarningsAndFidelityList(imported.warnings, imported.fidelityReport, (...args) => console.error(...args));
    if (verbose) {
      console.error('\n--- Verbose Diagnostics ---');
      console.error(`  Format: ${imported.format}`);
      console.error(`  Lossless: ${imported.lossless ? 'yes' : 'no'}`);
      console.error(`  Schema valid: ${imported.isValid ? 'yes' : 'no'}`);
      console.error(`  Zones: ${imported.project.zones.length}`);
      console.error(`  Entities: ${imported.project.entityPlacements.length}`);
      console.error(`  Fidelity entries: ${imported.fidelityReport.entries.length}`);
    }
    process.exitCode = strictFailureExitCode(imported.warnings, imported.fidelityReport, strict);
    return;
  }

  const resolvedOut = resolve(outDir);
  if (!(await ensureOutputDirectory(resolvedOut, outDir))) {
    return;
  }
  await writeFilesAtomically(resolvedOut, [{ name: 'world-project.json', json: projectJson }]);
  console.log(`Imported to ${resolvedOut}/`);
  console.log(`  world-project.json (${imported.project.zones.length} zones, ${imported.project.entityPlacements.length} entities, format ${imported.format})`);
  printWarningsAndFidelityList(imported.warnings, imported.fidelityReport);
  if (verbose) {
    console.log('\n--- Verbose Diagnostics ---');
    console.log(`  Format: ${imported.format}`);
    console.log(`  Fidelity entries: ${imported.fidelityReport.entries.length}`);
  }
  process.exitCode = strictFailureExitCode(imported.warnings, imported.fidelityReport, strict);
}

function collectExportFiles(exportResult: ExportResult): Array<{ name: string; json: string }> {
  const files: Array<{ name: string; json: string }> = [
    { name: 'content-pack.json', json: JSON.stringify(exportResult.contentPack, null, 2) },
    { name: 'manifest.json', json: JSON.stringify(exportResult.manifest, null, 2) },
    { name: 'pack-meta.json', json: JSON.stringify(exportResult.packMeta, null, 2) },
    { name: 'fidelity.json', json: JSON.stringify(exportResult.fidelity, null, 2) },
  ];
  if (exportResult.assets && exportResult.assets.length > 0) {
    files.push({ name: 'assets.json', json: JSON.stringify(exportResult.assets, null, 2) });
  }
  if (exportResult.assetBindings) {
    files.push({ name: 'asset-bindings.json', json: JSON.stringify(exportResult.assetBindings, null, 2) });
  }
  if (exportResult.assetPacks && exportResult.assetPacks.length > 0) {
    files.push({ name: 'asset-packs.json', json: JSON.stringify(exportResult.assetPacks, null, 2) });
  }
  return files;
}

function isConverterFailure(errors: Array<{ path: string; message: string }>): boolean {
  return (
    errors.length > 0 &&
    (errors.every((e) => e.path === 'converter') ||
      errors.some((e) => e.message.startsWith('Converter failed')))
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h') || args.length === 0) {
    console.log(USAGE);
    process.exitCode = 0;
    return;
  }

  if (args.includes('--version') || args.includes('-V') || args.includes('-v')) {
    console.log(await readPackageVersion());
    process.exitCode = 0;
    return;
  }

  // Walk argv: known flags, their values, first non-option as the project path.
  // F-08ce4899: any leftover token that starts with '-' is an unknown option.
  // F-b2103ece: flag-first invocations take the first non-option as <project.json>.
  // F-cdc8dd23: reject extra positional tokens instead of silently discarding them.
  // F-4b060808: support --flag=value tokens for FLAGS_WITH_VALUE.
  let projectPath: string | undefined;
  const extraPositionals: string[] = [];
  let leadingFlag: string | undefined;
  const present = new Set<string>();
  const values = new Map<string, string>();

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok.startsWith('-')) {
      if (leadingFlag === undefined) leadingFlag = tok;
      const eqIdx = tok.startsWith('--') ? tok.indexOf('=') : -1;
      const flagName = eqIdx > 0 ? tok.slice(0, eqIdx) : tok;
      const inlineVal = eqIdx > 0 ? tok.slice(eqIdx + 1) : undefined;
      if (inlineVal === undefined && FLAGS_NO_VALUE.has(tok)) {
        present.add(tok);
        continue;
      }
      if (FLAGS_WITH_VALUE.has(flagName)) {
        const val = inlineVal !== undefined ? inlineVal : args[i + 1];
        if (!val || val.startsWith('-')) {
          const displayVal = val && val.length > 0 ? val : '(missing)';
          if (flagName === '--out') {
            console.error(
              `Error: --out requires a path value that does not start with '-' (got '${displayVal}')` +
                (val?.startsWith('-') ? ` — '${val}' looks like a swallowed flag, not a directory` : ' (e.g., --out ./my-export)'),
            );
          } else if (flagName === '--import' || flagName === '--from-pack') {
            console.error(
              `Error: ${flagName} requires a path value that does not start with '-' (got '${displayVal}')` +
                (val?.startsWith('-') ? ` — '${val}' looks like a swallowed flag, not a path` : ''),
            );
          } else {
            console.error(
              `Error: --profile requires a value: release | debug (got '${displayVal}')` +
                (val?.startsWith('-') ? ` — '${val}' looks like a swallowed flag, not a profile` : ''),
            );
          }
          process.exitCode = 1;
          return;
        }
        present.add(flagName);
        values.set(flagName, val);
        if (inlineVal === undefined) i++;
        continue;
      }
      console.error(`Error: unknown option '${tok}'. See --help.`);
      process.exitCode = 1;
      return;
    } else if (projectPath === undefined) {
      projectPath = tok;
    } else {
      extraPositionals.push(tok);
    }
  }

  if (extraPositionals.length > 0) {
    console.error(
      `Error: unexpected extra positional argument '${extraPositionals[0]}' after '${projectPath}'. Did you mean '--out ${extraPositionals[0]}'?`,
    );
    process.exitCode = 1;
    return;
  }

  const validateOnly = present.has('--validate-only');
  const verbose = present.has('--verbose');
  const dryRun = present.has('--dry-run');
  const strict = present.has('--strict');
  const hasOut = present.has('--out');
  const hasImport = present.has('--import');
  const hasFromPack = present.has('--from-pack');

  if (hasImport && hasFromPack) {
    console.error('Error: --import and --from-pack are mutually exclusive');
    process.exitCode = 1;
    return;
  }

  if (!projectPath && !hasImport && !hasFromPack) {
    console.error(
      `Error: missing input path — pass a <project.json> file (e.g., world-forge-export <project.json> ${leadingFlag ?? '[options]'}), or use --import <file-or-dir> / --from-pack <dir>.`,
    );
    process.exitCode = 1;
    return;
  }

  if (projectPath && (hasImport || hasFromPack)) {
    console.error('Error: --import / --from-pack do not take a <project.json> argument');
    process.exitCode = 1;
    return;
  }

  if (validateOnly && dryRun) {
    console.error('Error: --validate-only and --dry-run are mutually exclusive');
    process.exitCode = 1;
    return;
  }

  // AIR-FT-005: --dry-run is mutually exclusive with --out
  if (dryRun && hasOut) {
    console.error('Error: --dry-run and --out are mutually exclusive (dry-run never writes files)');
    process.exitCode = 1;
    return;
  }

  // F-608e5fc5: --validate-only is the other no-write mode — same exclusivity.
  if (validateOnly && hasOut) {
    console.error(
      'Error: --validate-only and --out are mutually exclusive (validate-only never writes files)',
    );
    process.exitCode = 1;
    return;
  }

  if (hasImport || hasFromPack) {
    const exportOnlyFlags = ['--profile', '--emit-schema-version', '--no-emit-schema-version'].filter((f) =>
      present.has(f),
    );
    if (exportOnlyFlags.length > 0) {
      const modeFlag = hasFromPack ? '--from-pack' : '--import';
      console.error(
        `Error: ${exportOnlyFlags.join(', ')} cannot be used with ${modeFlag} (export-only option${exportOnlyFlags.length === 1 ? '' : 's'})`,
      );
      process.exitCode = 1;
      return;
    }
  }

  const outDir = hasOut ? values.get('--out')! : './export';

  const profileRaw = values.get('--profile') ?? 'release';
  if (profileRaw !== 'release' && profileRaw !== 'debug') {
    console.error(`Error: --profile must be 'release' or 'debug' (got '${profileRaw}')`);
    process.exitCode = 1;
    return;
  }
  const profile: ExportProfile = profileRaw;

  // AIR-FT-005 / F-4ac43db0: schemaVersion emission.
  // Priority: --emit-schema-version (force on) > --no-emit-schema-version
  // (force off) > WORLD_FORGE_EMIT_SCHEMA_VERSION env (0/false/off disables)
  // > default on. The positive flag exists to override the env.
  const emitSchemaVersion = resolveEmitSchemaVersion(present);

  if (hasImport || hasFromPack) {
    const importPath = resolve((hasFromPack ? values.get('--from-pack') : values.get('--import'))!);
    await runImport({
      importPath,
      forcePackDir: hasFromPack,
      outDir: hasOut ? values.get('--out')! : undefined,
      hasOut,
      validateOnly,
      dryRun,
      verbose,
      strict,
    });
    return;
  }

  // Read project file
  if (!projectPath) {
    console.error(
      `Error: missing input path — pass a <project.json> file (e.g., world-forge-export <project.json> ${leadingFlag ?? '[options]'}), or use --import <file-or-dir> / --from-pack <dir>.`,
    );
    process.exitCode = 1;
    return;
  }
  let raw: string;
  try {
    raw = await readBoundedJsonText(resolve(projectPath), projectPath, { hintImportOnDir: true });
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    process.exitCode = 1;
    return;
  }

  let project: WorldProject;
  try {
    project = JSON.parse(raw) as WorldProject;
  } catch (err) {
    // F-a7f30487: keep the parser's location text (position / unexpected token).
    const detail = err instanceof Error ? err.message : String(err);
    console.error(
      `Error: "${projectPath}" is not valid JSON — ${detail}. Fix the syntax at that location and re-run.`,
    );
    if (verbose && err instanceof Error && err.stack) {
      console.error(err.stack);
    }
    process.exitCode = 1;
    return;
  }

  // Export (single source of truth for schema validation plus encounter & speaker blockers)
  const result = exportToEngine(project, { profile, emitSchemaVersion });

  if (!result.success) {
    const { encounterBlockers, speakerBlockers, schemaOrConverterErrors } = splitExportFailureErrors(result);
    const blockerCount = encounterBlockers.length + speakerBlockers.length;

    if (schemaOrConverterErrors.length > 0) {
      // F-3b0e3f5f: converter throws are not schema validation.
      const converter = isConverterFailure(schemaOrConverterErrors);
      console.error(converter ? 'Export failed (converter):' : 'Validation failed:');
      for (const e of schemaOrConverterErrors) {
        console.error(`  [${e.path}] ${e.message}`);
      }
      if (blockerCount > 0) {
        printAiRpgBlockers(validateOnly, encounterBlockers, speakerBlockers);
      }
      // F-f54a9f8b: --verbose must fire on the failure path, not only after a write.
      if (verbose) {
        console.error('\n--- Verbose Diagnostics ---');
        if (converter) {
          console.error('  This is a converter crash, not a project-schema error. Report this as a bug.');
        } else {
          console.error(`  Export did not succeed (${schemaOrConverterErrors.length} error(s) listed above).`);
        }
        for (const e of schemaOrConverterErrors) {
          console.error(`  [${e.path}] ${e.message}`);
        }
      }
      process.exitCode = 1;
      return;
    }

    printAiRpgBlockers(validateOnly, encounterBlockers, speakerBlockers);
    if (verbose) {
      const unresolvedSpeakerCount = speakerBlockers.filter((b) => !b.nodeId).length;
      const emptyNodeSpeakerCount = speakerBlockers.filter((b) => Boolean(b.nodeId)).length;
      console.error('\n--- Verbose Diagnostics ---');
      console.error(
        `  AI RPG readiness blocked by ${encounterBlockers.length} encounter anchor(s), ${unresolvedSpeakerCount} unresolved speaker entry/entries, and ${emptyNodeSpeakerCount} empty node speaker(s).`,
      );
    }
    process.exitCode = 1;
    return;
  }

  const exportResult = result; // narrowed to ExportResult

  if (validateOnly) {
    const encounterFidelity = exportResult.fidelity.entries.filter(
      (e) => e.reason === 'encounter-type-translated' || e.reason === 'encounter-type-dropped',
    );
    for (const entry of encounterFidelity) {
      console.error(`  [${entry.fieldPath ?? 'encounterAnchors'}] (${entry.level}) ${entry.message}`);
    }
    console.log('Validation passed.');
    printWarningsAndFidelity(exportResult);
    if (verbose) printVerboseSuccess(exportResult, profile, emitSchemaVersion);
    exitAfterExport(exportResult, strict);
    return;
  }

  // AIR-FT-005: --dry-run — report sizes, never touch disk
  if (dryRun) {
    const files = collectExportFiles(exportResult);
    let totalBytes = 0;
    console.log('Dry run — no files written.');
    console.log(`  Profile: ${profile}`);
    console.log(`  Zones: ${exportResult.contentPack.zones.length}`);
    console.log(`  Entities: ${exportResult.contentPack.entities.length}`);
    console.log(`  Districts: ${exportResult.contentPack.districts.length}`);
    console.log(`  Items: ${exportResult.contentPack.items.length}`);
    console.log(`  Dialogues: ${exportResult.contentPack.dialogues.length}`);
    console.log(`  Landmarks: ${exportResult.contentPack.landmarks.length}`);
    console.log(`  Loot Tables: ${exportResult.contentPack.lootTables.length}`);
    console.log(`  Buildings: ${exportResult.contentPack.buildings.length}`);
    console.log(`  Strata: ${exportResult.contentPack.strata.length}`);
    console.log(`  Transitions: ${exportResult.contentPack.transitions.length}`);
    console.log(`  Spawn Points: ${exportResult.contentPack.spawnPoints.length}`);
    for (const f of files) {
      const n = Buffer.byteLength(f.json, 'utf-8');
      totalBytes += n;
      console.log(`  ${f.name.padEnd(DRY_RUN_NAME_COL)} ${n} bytes`);
    }
    console.log(`  ${'Total:'.padEnd(DRY_RUN_NAME_COL)} ${totalBytes} bytes`);
    printWarningsAndFidelity(exportResult);
    if (verbose) printVerboseSuccess(exportResult, profile, emitSchemaVersion);
    exitAfterExport(exportResult, strict);
    return;
  }

  // Write output files (F-7b6d5f1f: preflight directory check, atomic stage+rename, purge stale sidecars)
  const resolvedOut = resolve(outDir);
  if (!(await ensureOutputDirectory(resolvedOut, outDir))) {
    return;
  }

  const files = collectExportFiles(exportResult);
  await writeFilesAtomically(resolvedOut, files);

  const emittedNames = new Set(files.map((f) => f.name));
  for (const sidecar of OPTIONAL_EXPORT_SIDECARS) {
    if (!emittedNames.has(sidecar)) {
      await rm(join(resolvedOut, sidecar), { force: true });
    }
  }

  console.log(`Exported to ${resolvedOut}/`);
  console.log(`  content-pack.json (${exportResult.contentPack.zones.length} zones, ${exportResult.contentPack.entities.length} entities)`);
  console.log(`  manifest.json`);
  console.log(`  pack-meta.json`);
  console.log(`  fidelity.json`);
  if (exportResult.assets && exportResult.assets.length > 0) console.log(`  assets.json`);
  if (exportResult.assetBindings) console.log(`  asset-bindings.json`);
  if (exportResult.assetPacks && exportResult.assetPacks.length > 0) console.log(`  asset-packs.json`);

  printWarningsAndFidelity(exportResult);

  // EB-013 / F-f54a9f8b: verbose diagnostics on the write path too.
  if (verbose) {
    printVerboseSuccess(exportResult, profile, emitSchemaVersion);
  }
  exitAfterExport(exportResult, strict);
}

function printAiRpgBlockers(
  validateOnly: boolean,
  encounterBlockers: AiRpgEncounterBlocker[],
  speakerBlockers: AiRpgDialogueSpeakerBlocker[],
): void {
  console.error(validateOnly ? 'AI RPG validation blocked:' : 'AI RPG export blocked:');
  for (const b of encounterBlockers) {
    console.error(`  [encounterAnchors.${b.anchorId}.encounterType] ${b.message}`);
  }
  for (const b of speakerBlockers) {
    const path = b.nodeId ? `dialogues.${b.dialogueId}.nodes.${b.nodeId}.speaker` : `dialogues.${b.dialogueId}.speakers`;
    console.error(`  [${path}] ${b.message}`);
  }
}

function strictFailureExitCode(warnings: string[], fidelity: FidelityReport, strict: boolean): number {
  if (!strict) return 0;
  const dropped = fidelity.entries.filter((e) => e.level === 'dropped' || e.level === 'approximated');
  if (warnings.length > 0 || dropped.length > 0) {
    console.error(
      `--strict: ${warnings.length} warning(s), ${dropped.length} dropped/approximated fidelity entr${dropped.length === 1 ? 'y' : 'ies'}.`,
    );
    return 1;
  }
  return 0;
}

function exitAfterExport(exportResult: ExportResult, strict: boolean): void {
  process.exitCode = strictFailureExitCode(exportResult.warnings, exportResult.fidelity, strict);
}

main().catch((err: Error) => {
  console.error(`Fatal: ${err.message}`);
  // AIR-B-005: When --verbose is set, also print the stack trace to aid
  // debugging of unexpected top-level failures (e.g. write/permission errors).
  if (process.argv.includes('--verbose') && err.stack) {
    console.error(err.stack);
  }
  process.exitCode = 1;
});
