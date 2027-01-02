#!/usr/bin/env node
// cli.ts — world-forge export CLI

import { readFile, stat, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { exportToEngine, splitExportFailureErrors, type ExportProfile, type ExportResult } from './export.js';
import {
  importProject,
  importFromExportResult,
  type ImportResult,
  type ImportError,
} from './import.js';
import type { WorldProject } from '@world-forge/schema';
import { buildFidelityReport, type FidelityEntry } from './fidelity.js';
import { computeExpectedContentHash } from './content-hash.js';
import { checkContentPackConformance, formatConformanceReport } from './conformance.js';
import {
  SEMANTIC_MAPPING_IDS,
  SEMANTIC_POLICY_PRESETS,
  SEMANTIC_POLICY_TIERS,
  isSemanticMappingId,
  isSemanticPolicyPreset,
  isSemanticPolicyTier,
  type SemanticMappingId,
  type SemanticPolicyInput,
  type SemanticPolicyTier,
} from './semantic-policy.js';
import {
  MAX_JSON_INPUT_BYTES,
  OPTIONAL_EXPORT_SIDECARS,
  stripUtf8Bom,
  readBoundedJsonText,
  ensureOutputDirectory,
  writeFilesAtomically,
  collectExportFiles,
  isConverterFailure,
  printWarningsAndFidelityList,
  printFidelityLine,
  printVerboseSuccess,
  printAiRpgBlockers,
  strictFailureExitCode,
  watchProjectExport,
} from './watch.js';

const USAGE = `Usage: world-forge-export <project.json> [options]
       world-forge-export <project.json> --out <dir> --watch [options]
       world-forge-export --import <file-or-pack-dir> [options]
       world-forge-export --from-pack <pack-dir> [options]

Options:
  --out <dir>               Output directory, created if missing (default: ./export
                            for export; omit with --import/--from-pack to write to stdout).
                            <dir> must be a directory path and must not start with '-'.
                            Mutually exclusive with --validate-only and --dry-run.
                            Required when --watch is enabled.
  --watch                   Watch <project.json> for changes and recompile into --out <dir>.
                            Requires a <project.json> file and explicit --out <dir>.
                            Mutually exclusive with --import, --from-pack, --validate-only,
                            and --dry-run. Survives transient/JSON/validation errors;
                            logs --strict status per rebuild; exits 0 on SIGINT/SIGTERM.
  --import <file-or-dir>    Import a WorldProject, ContentPack, ExportResult, ProjectBundle
                            JSON file, or a pack directory. Writes WorldProject JSON to
                            --out (world-project.json) or stdout if --out is omitted.
                            Mutually exclusive with <project.json> export and --from-pack.
  --from-pack <dir>         Import a pack directory as importFromExportResult
                            (content-pack.json + pack-meta.json + manifest.json).
                            Also reads optional sidecars: assets.json,
                            asset-bindings.json, and asset-packs.json when present.
  --validate-only           Validate without writing files
                            (mutually exclusive with --out, --dry-run, and --watch)
  --profile <name>          Export profile: 'release' (default) or 'debug' (export-only).
                            debug writes debug.json beside content-pack.json
                            (timestamp, schemaVersion, sourceProjectId, fidelityVerbose)
                            and keeps every fidelity entry. release is the stable, minimal output.
  --dry-run                 Validate + report sizes without writing files
                            (mutually exclusive with --out, --validate-only, and --watch)
  --no-emit-schema-version  Strip the ContentPack.schemaVersion field (export-only)
  --emit-schema-version     Force-on (export-only). Wins over --no-emit-schema-version
                            and over WORLD_FORGE_EMIT_SCHEMA_VERSION=0/false/off.
                            (default: schemaVersion IS emitted; the env var
                            WORLD_FORGE_EMIT_SCHEMA_VERSION=0 disables it)
  --verbose                 Show detailed diagnostics on every path
                            (success, --validate-only, --dry-run, --watch, and failure;
                            includes err.stack on failure)
  --strict                  Exit 1 when warnings.length > 0 or fidelity has
                            dropped/approximated entries (CI-friendly; in --watch mode
                            logs strict status per rebuild without exiting)
  --semantic-policy <mode>  Scoped 4-tier semantic mapping policy (export-only):
                            legacy (default, backward compatible), strict (fail-closed on
                            active semantic inversions; capabilities natively enforced by
                            ai-rpg-engine@4.3.0 resolve as preserved), preserve,
                            approximate-with-scoped-consent, drop-with-ledger, or block.
  --allow-approximation <id>
                            Grant scoped consent for a specific semantic mapping ID
                            (export-only; repeatable or comma-separated). Active lossy IDs
                            on 4.3.0: district.safety-to-surveillance,
                            item.hidden-to-contraband, item.consumable-to-trinket.
                            Engine-4.3.0-preserved IDs (accepted for config/legacy compat):
                            item.hidden-spawn-condition-ignored,
                            zone.gated-edge-in-neighbors, hazard.passable-uncalled-in-engine,
                            entity.spawn-condition-ignored.
                            Cannot be combined with --semantic-policy block or preserve.
  --drop-approximation <id> Configure drop-with-ledger for a specific semantic mapping ID
                            (export-only; repeatable or comma-separated).
  --conformance             Run thin @ai-rpg-engine/content-schema pre-boot conformance
                            checks (load gate, schema load, cross-refs, hash parity,
                            semantic-policy invariants, and key-routing inventory).
                            Works on export, --validate-only, --dry-run, and --from-pack.
  --version, -V, -v         Print package version and exit
  --help, -h                Show this help

Produces (under --out):
  content-pack.json         — engine ContentPack
  manifest.json             — GameManifest
  pack-meta.json            — PackMetadata
  fidelity.json             — lossless / approximated / dropped report
  debug.json                — when exported with --profile debug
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
  0  success (or --validate-only / --dry-run / --watch stopped cleanly / --help / --version passed)
  1  runtime/export error (bad args, unreadable input, invalid JSON, schema validation failure,
     AI RPG readiness blocker or semantic policy blocker, conformance failure, import failure,
     --strict failure, or write failure)
  2  invalid semantic-policy CLI usage (unknown mapping ID, unknown --semantic-policy value,
     conflicting policy flags, or semantic-policy flags combined with --import/--from-pack)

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
  '--watch',
  '--conformance',
  '--no-emit-schema-version',
  '--emit-schema-version',
]);
const FLAGS_WITH_VALUE = new Set(['--out', '--profile', '--import', '--from-pack', '--semantic-policy']);
const REPEATABLE_FLAGS_WITH_VALUE = new Set(['--allow-approximation', '--drop-approximation']);
const VALID_SEMANTIC_POLICY_VALUES = [...SEMANTIC_POLICY_PRESETS, ...SEMANTIC_POLICY_TIERS] as const;

/** Column width for filenames and the Total label in `--dry-run` size tables. */
const DRY_RUN_NAME_COL = 22;

// F-36ef8817: Exit cleanly when a downstream pipe reader (head, jq, Select-Object -First) closes early.
process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE' || err.code === 'EOF') {
    process.exit(0);
  }
  throw err;
});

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

  const packWarnings: string[] = [];
  const packFidelity: FidelityEntry[] = [];
  const contentPackObj = contentPack as Record<string, unknown>;
  const manifestObj = manifest as Record<string, unknown>;
  const packMetaObj = packMeta as Record<string, unknown>;

  // F-727557a0: Cross-check manifest.json and pack-meta.json against content-pack.json
  // so tampered, stale, or mismatched pack directories warn loudly (and fail under --strict).
  if (manifestObj.contentHash !== undefined) {
    const actualHash = computeExpectedContentHash(contentPackObj, manifestObj.contentHash);
    if (typeof manifestObj.contentHash !== 'string' || manifestObj.contentHash !== actualHash) {
      const expectedLabel =
        typeof manifestObj.contentHash === 'string' ? manifestObj.contentHash : String(manifestObj.contentHash);
      const msg =
        `manifest.json contentHash mismatch in "${dir}": manifest declares '${expectedLabel}', ` +
        `but computed hash for content-pack.json is '${actualHash}'. ` +
        `Re-export the pack directory from the source project to regenerate matching files.`;
      packWarnings.push(msg);
      packFidelity.push({
        level: 'approximated',
        domain: 'world',
        severity: 'warning',
        fieldPath: 'manifest.contentHash',
        message: msg,
        reason: 'content-hash-mismatch',
      });
    }
  }

  const manifestId = typeof manifestObj.id === 'string' && manifestObj.id.length > 0 ? manifestObj.id : undefined;
  const packMetaId = typeof packMetaObj.id === 'string' && packMetaObj.id.length > 0 ? packMetaObj.id : undefined;
  if (manifestId && packMetaId && manifestId !== packMetaId) {
    const msg =
      `Pack ID mismatch in "${dir}": manifest.json id '${manifestId}' does not match pack-meta.json id '${packMetaId}'. ` +
      `Ensure all files in the pack directory came from the same export run (re-export if stale).`;
    packWarnings.push(msg);
    packFidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'packMeta.id',
      message: msg,
      reason: 'pack-id-mismatch',
    });
  }

  const manifestContentPacks = Array.isArray(manifestObj.contentPacks)
    ? manifestObj.contentPacks.filter((p): p is string => typeof p === 'string')
    : undefined;
  if (
    packMetaId &&
    manifestContentPacks &&
    manifestContentPacks.length > 0 &&
    !manifestContentPacks.includes(packMetaId)
  ) {
    const msg =
      `Pack reference mismatch in "${dir}": manifest.json contentPacks [${manifestContentPacks.map((p) => `'${p}'`).join(', ')}] ` +
      `does not include pack-meta.json id '${packMetaId}'. Re-export the pack directory to keep metadata aligned.`;
    packWarnings.push(msg);
    packFidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'manifest.contentPacks',
      message: msg,
      reason: 'pack-id-mismatch',
    });
  }

  const buildCatalogObj =
    contentPackObj.buildCatalog !== null &&
    typeof contentPackObj.buildCatalog === 'object' &&
    !Array.isArray(contentPackObj.buildCatalog)
      ? (contentPackObj.buildCatalog as Record<string, unknown>)
      : undefined;
  const catalogPackId =
    buildCatalogObj && typeof buildCatalogObj.packId === 'string' && buildCatalogObj.packId.length > 0
      ? buildCatalogObj.packId
      : undefined;
  const expectedPackId = manifestId ?? packMetaId;
  if (catalogPackId && expectedPackId && catalogPackId !== expectedPackId) {
    const msg =
      `Content pack ID mismatch in "${dir}": content-pack.json buildCatalog.packId '${catalogPackId}' ` +
      `does not match ${manifestId ? 'manifest.json' : 'pack-meta.json'} id '${expectedPackId}'. ` +
      `Re-export the pack directory to ensure consistent pack files.`;
    packWarnings.push(msg);
    packFidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'contentPack.buildCatalog.packId',
      message: msg,
      reason: 'pack-id-mismatch',
    });
  }

  return {
    success: true,
    contentPack: contentPack as ExportResult['contentPack'],
    manifest: manifest as ExportResult['manifest'],
    packMeta: packMeta as ExportResult['packMeta'],
    warnings: packWarnings,
    fidelity: buildFidelityReport(packFidelity),
    assets: assets as ExportResult['assets'] | undefined,
    assetBindings: assetBindings as ExportResult['assetBindings'] | undefined,
    assetPacks: assetPacks as ExportResult['assetPacks'] | undefined,
  };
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
  conformance: boolean;
}): Promise<void> {
  const { importPath, forcePackDir, outDir, hasOut, validateOnly, dryRun, verbose, strict, conformance } = opts;
  let imported: ImportResult | ImportError;
  try {
    const asDir = forcePackDir || await isDirectory(importPath);
    if (conformance && !asDir) {
      console.error('Error: --conformance with --import requires a pack directory (or use --from-pack <pack-dir> --conformance).');
      process.exitCode = 1;
      return;
    }
    if (asDir) {
      const pack = await loadPackDirectory(importPath);
      if (conformance) {
        const confReport = checkContentPackConformance(pack);
        console.log(formatConformanceReport(confReport));
        if (!confReport.ok) {
          for (const err of confReport.errors) {
            console.error(`  ${err}`);
          }
          process.exitCode = 1;
          return;
        }
      }
      imported = importFromExportResult(pack);
      if (imported.success && (pack.warnings.length > 0 || pack.fidelity.entries.length > 0)) {
        const extraFidelity = pack.fidelity.entries.filter(
          (e) =>
            !(
              e.reason === 'content-hash-mismatch' &&
              imported.success &&
              imported.fidelityReport.entries.some((ie) => ie.reason === 'content-hash-mismatch')
            ),
        );
        const hasImportedHashMismatch = imported.fidelityReport.entries.some(
          (ie) => ie.reason === 'content-hash-mismatch',
        );
        const extraWarnings = pack.warnings.filter(
          (w) => !(hasImportedHashMismatch && w.includes('contentHash mismatch')),
        );
        if (extraWarnings.length > 0 || extraFidelity.length > 0) {
          imported.warnings.push(...extraWarnings);
          imported.fidelityReport = buildFidelityReport([
            ...imported.fidelityReport.entries,
            ...extraFidelity,
          ]);
          imported.lossless =
            imported.fidelityReport.summary.approximated === 0 &&
            imported.fidelityReport.summary.dropped === 0;
        }
      }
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
      console.error(`  Mode: ${forcePackDir ? 'from-pack' : 'import'}`);
      console.error(`  Error count: ${imported.errors.length}`);
      console.error(`  Import did not succeed (${imported.errors.length} error(s)).`);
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
    console.log('');
    console.log('Planned output:');
    console.log(`  ${'world-project.json'.padEnd(DRY_RUN_NAME_COL)} ${Buffer.byteLength(projectJson, 'utf-8')} bytes`);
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
    process.exitCode = 1;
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
  const multiValues = new Map<string, string[]>();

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
      if (REPEATABLE_FLAGS_WITH_VALUE.has(flagName)) {
        const val = inlineVal !== undefined ? inlineVal : args[i + 1];
        if (!val || val.startsWith('-')) {
          const displayVal = val && val.length > 0 ? val : '(missing)';
          console.error(
            `Error: ${flagName} requires a semantic mapping ID that does not start with '-' (got '${displayVal}')` +
              (val?.startsWith('-') ? ` — '${val}' looks like a swallowed flag, not a mapping ID` : '') +
              `. Valid mapping IDs: ${SEMANTIC_MAPPING_IDS.join(', ')}`,
          );
          process.exitCode = 2;
          return;
        }
        present.add(flagName);
        const bucket = multiValues.get(flagName) ?? [];
        for (const piece of val.split(',')) {
          const trimmed = piece.trim();
          if (trimmed.length === 0) {
            console.error(
              `Error: ${flagName} received an empty mapping ID in '${val}'. Valid mapping IDs: ${SEMANTIC_MAPPING_IDS.join(', ')}`,
            );
            process.exitCode = 2;
            return;
          }
          bucket.push(trimmed);
        }
        multiValues.set(flagName, bucket);
        if (inlineVal === undefined) i++;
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
          } else if (flagName === '--semantic-policy') {
            console.error(
              `Error: --semantic-policy requires a value: ${VALID_SEMANTIC_POLICY_VALUES.join(' | ')} (got '${displayVal}')` +
                (val?.startsWith('-') ? ` — '${val}' looks like a swallowed flag, not a policy` : ''),
            );
            process.exitCode = 2;
            return;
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
  const watchMode = present.has('--watch');
  const conformance = present.has('--conformance');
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

  if (watchMode) {
    if (hasImport || hasFromPack) {
      const modeFlag = hasFromPack ? '--from-pack' : '--import';
      console.error(
        `Error: --watch cannot be used with ${modeFlag} (watch mode only exports a <project.json> file).`,
      );
      process.exitCode = 1;
      return;
    }
    if (validateOnly) {
      console.error('Error: --watch and --validate-only are mutually exclusive (--watch writes exported files to --out).');
      process.exitCode = 1;
      return;
    }
    if (dryRun) {
      console.error('Error: --watch and --dry-run are mutually exclusive (--watch writes exported files to --out).');
      process.exitCode = 1;
      return;
    }
    if (!hasOut) {
      console.error(
        'Error: --watch requires an explicit --out <dir> output directory (e.g., world-forge-export project.json --out ./my-pack --watch).',
      );
      process.exitCode = 1;
      return;
    }
    if (conformance) {
      console.error('Error: --watch and --conformance cannot be combined (run --conformance on one-shot export, --validate-only, --dry-run, or --from-pack).');
      process.exitCode = 1;
      return;
    }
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
    const semanticExportOnlyFlags = [
      '--semantic-policy',
      '--allow-approximation',
      '--drop-approximation',
    ].filter((f) => present.has(f));
    if (semanticExportOnlyFlags.length > 0) {
      const modeFlag = hasFromPack ? '--from-pack' : '--import';
      console.error(
        `Error: ${semanticExportOnlyFlags.join(', ')} cannot be used with ${modeFlag} (export-only option${semanticExportOnlyFlags.length === 1 ? '' : 's'})`,
      );
      process.exitCode = 2;
      return;
    }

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

  // Validate semantic-policy flags (F-2e971b53)
  const semanticPolicyRaw = values.get('--semantic-policy');
  if (
    semanticPolicyRaw !== undefined &&
    !isSemanticPolicyPreset(semanticPolicyRaw) &&
    !isSemanticPolicyTier(semanticPolicyRaw)
  ) {
    console.error(
      `Error: --semantic-policy must be one of ${VALID_SEMANTIC_POLICY_VALUES.join(', ')} (got '${semanticPolicyRaw}')`,
    );
    process.exitCode = 2;
    return;
  }

  const allowRaw = multiValues.get('--allow-approximation') ?? [];
  const dropRaw = multiValues.get('--drop-approximation') ?? [];
  const allowApproximations: SemanticMappingId[] = [];
  const dropApproximations: SemanticMappingId[] = [];

  for (const id of allowRaw) {
    if (!isSemanticMappingId(id)) {
      console.error(
        `Error: unknown mapping ID '${id}' for --allow-approximation. Valid mapping IDs: ${SEMANTIC_MAPPING_IDS.join(', ')}`,
      );
      process.exitCode = 2;
      return;
    }
    if (!allowApproximations.includes(id)) allowApproximations.push(id);
  }
  for (const id of dropRaw) {
    if (!isSemanticMappingId(id)) {
      console.error(
        `Error: unknown mapping ID '${id}' for --drop-approximation. Valid mapping IDs: ${SEMANTIC_MAPPING_IDS.join(', ')}`,
      );
      process.exitCode = 2;
      return;
    }
    if (!dropApproximations.includes(id)) dropApproximations.push(id);
  }

  if (
    allowApproximations.length > 0 &&
    (semanticPolicyRaw === 'block' || semanticPolicyRaw === 'preserve')
  ) {
    console.error(
      `Error: --allow-approximation cannot be combined with --semantic-policy ${semanticPolicyRaw}. ` +
        `Use --semantic-policy strict or --semantic-policy approximate-with-scoped-consent to grant scoped consent.`,
    );
    process.exitCode = 2;
    return;
  }

  const conflictingMappingIds = allowApproximations.filter((id) => dropApproximations.includes(id));
  if (conflictingMappingIds.length > 0) {
    console.error(
      `Error: mapping ID(s) ${conflictingMappingIds.join(', ')} cannot appear in both --allow-approximation and --drop-approximation.`,
    );
    process.exitCode = 2;
    return;
  }

  let semanticPolicy: SemanticPolicyInput | undefined;
  if (
    semanticPolicyRaw !== undefined ||
    allowApproximations.length > 0 ||
    dropApproximations.length > 0
  ) {
    const rules: Partial<Record<SemanticMappingId, SemanticPolicyTier>> = {};
    for (const id of dropApproximations) {
      rules[id] = 'drop-with-ledger';
    }
    if (
      semanticPolicyRaw !== undefined &&
      isSemanticPolicyPreset(semanticPolicyRaw) &&
      allowApproximations.length === 0 &&
      dropApproximations.length === 0
    ) {
      semanticPolicy = semanticPolicyRaw;
    } else if (semanticPolicyRaw !== undefined && isSemanticPolicyTier(semanticPolicyRaw)) {
      semanticPolicy = {
        defaultTier: semanticPolicyRaw,
        ...(Object.keys(rules).length > 0 ? { rules } : {}),
        ...(allowApproximations.length > 0 ? { allowApproximations } : {}),
      };
    } else {
      semanticPolicy = {
        preset: semanticPolicyRaw && isSemanticPolicyPreset(semanticPolicyRaw) ? semanticPolicyRaw : 'legacy',
        ...(Object.keys(rules).length > 0 ? { rules } : {}),
        ...(allowApproximations.length > 0 ? { allowApproximations } : {}),
      };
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
      conformance,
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

  if (watchMode) {
    const controller = new AbortController();
    const onSignal = () => {
      controller.abort();
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    const watchResult = await watchProjectExport({
      projectPath,
      outDir: values.get('--out')!,
      signal: controller.signal,
      profile,
      emitSchemaVersion,
      semanticPolicy,
      verbose,
      strict,
    });
    process.exitCode = watchResult.started ? 0 : 1;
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

  // Export (single source of truth for schema validation plus encounter, speaker, & semantic policy blockers)
  const result = exportToEngine(project, { profile, emitSchemaVersion, semanticPolicy });

  if (!result.success) {
    const { encounterBlockers, speakerBlockers, semanticBlockers, schemaOrConverterErrors } =
      splitExportFailureErrors(result);
    const blockerCount = encounterBlockers.length + speakerBlockers.length + semanticBlockers.length;

    if (schemaOrConverterErrors.length > 0) {
      // F-3b0e3f5f: converter throws are not schema validation.
      const converter = isConverterFailure(schemaOrConverterErrors);
      console.error(converter ? 'Export failed (converter):' : 'Validation failed:');
      for (const e of schemaOrConverterErrors) {
        console.error(`  [${e.path}] ${e.message}`);
      }
      if (blockerCount > 0) {
        printAiRpgBlockers(validateOnly, encounterBlockers, speakerBlockers, semanticBlockers);
      }
      // F-f54a9f8b: --verbose must fire on the failure path, not only after a write.
      if (verbose) {
        console.error('\n--- Verbose Diagnostics ---');
        console.error(`  Input: ${resolve(projectPath)}`);
        console.error(`  Profile: ${profile}`);
        console.error(`  Error count: ${schemaOrConverterErrors.length + blockerCount}`);
        if (converter) {
          console.error('  This is a converter crash, not a project-schema error. Report this as a bug.');
        } else {
          console.error(`  Export did not succeed (${schemaOrConverterErrors.length} error(s) listed above).`);
        }
      }
      process.exitCode = 1;
      return;
    }

    printAiRpgBlockers(validateOnly, encounterBlockers, speakerBlockers, semanticBlockers);
    if (verbose) {
      const unresolvedSpeakerCount = speakerBlockers.filter((b) => !b.nodeId).length;
      const emptyNodeSpeakerCount = speakerBlockers.filter((b) => Boolean(b.nodeId)).length;
      console.error('\n--- Verbose Diagnostics ---');
      console.error(
        `  AI RPG readiness blocked by ${encounterBlockers.length} encounter anchor(s), ${unresolvedSpeakerCount} unresolved speaker entry/entries, ${emptyNodeSpeakerCount} empty node speaker(s), and ${semanticBlockers.length} semantic policy blocker(s).`,
      );
    }
    process.exitCode = 1;
    return;
  }

  const exportResult = result; // narrowed to ExportResult

  if (conformance) {
    const confReport = checkContentPackConformance(exportResult);
    console.log(formatConformanceReport(confReport));
    if (!confReport.ok) {
      for (const err of confReport.errors) {
        console.error(`  ${err}`);
      }
      process.exitCode = 1;
      return;
    }
  }

  if (validateOnly) {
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
    console.log('');
    console.log('Planned output:');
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
    process.exitCode = 1;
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
  if (exportResult.debug) console.log(`  debug.json`);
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
