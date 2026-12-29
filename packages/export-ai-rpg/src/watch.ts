// watch.ts — CLI-only debounced file watcher for world-forge-export.
// Intentionally NOT re-exported from src/index.ts so browser bundles remain node:*-free.

import { watch, type FSWatcher } from 'node:fs';
import { readFile, writeFile, mkdir, stat, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { WorldProject } from '@world-forge/schema';
import {
  exportToEngine,
  splitExportFailureErrors,
  type ExportProfile,
  type ExportResult,
} from './export.js';
import type { FidelityEntry, FidelityReport } from './fidelity.js';
import type { AiRpgEncounterBlocker } from './encounter-types.js';
import type { AiRpgDialogueSpeakerBlocker } from './convert-dialogues.js';
import type { SemanticPolicyBlocker, SemanticPolicyInput } from './semantic-policy.js';

/** F-cdc8dd23: Guard against accidentally buffering multi-hundred-MB binary inputs as JSON. */
export const MAX_JSON_INPUT_BYTES = 50 * 1024 * 1024;
export const OPTIONAL_EXPORT_SIDECARS = ['debug.json', 'assets.json', 'asset-bindings.json', 'asset-packs.json'] as const;
export const DEFAULT_WATCH_DEBOUNCE_MS = 120;

export function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

export async function readBoundedJsonText(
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

export async function ensureOutputDirectory(
  resolvedOut: string,
  displayOut: string,
  logError: (...args: unknown[]) => void = (...args) => console.error(...args),
): Promise<boolean> {
  try {
    const st = await stat(resolvedOut);
    if (!st.isDirectory()) {
      logError(
        `Error: --out path "${displayOut}" already exists and is a file, not a directory. Pass a directory path to --out (e.g., --out ./my-export).`,
      );
      return false;
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      logError(`Error: cannot access --out path "${displayOut}": ${(err as Error).message}`);
      return false;
    }
  }
  try {
    await mkdir(resolvedOut, { recursive: true });
  } catch (err) {
    logError(`Error: cannot create --out directory "${displayOut}": ${(err as Error).message}`);
    return false;
  }
  return true;
}

export async function writeFilesAtomically(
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

export function collectExportFiles(exportResult: ExportResult): Array<{ name: string; json: string }> {
  const files: Array<{ name: string; json: string }> = [
    { name: 'content-pack.json', json: JSON.stringify(exportResult.contentPack, null, 2) },
    { name: 'manifest.json', json: JSON.stringify(exportResult.manifest, null, 2) },
    { name: 'pack-meta.json', json: JSON.stringify(exportResult.packMeta, null, 2) },
    { name: 'fidelity.json', json: JSON.stringify(exportResult.fidelity, null, 2) },
  ];
  if (exportResult.debug) {
    files.push({ name: 'debug.json', json: JSON.stringify(exportResult.debug, null, 2) });
  }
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

export function isConverterFailure(errors: Array<{ path: string; message: string }>): boolean {
  return (
    errors.length > 0 &&
    (errors.every((e) => e.path === 'converter') ||
      errors.some((e) => e.message.startsWith('Converter failed')))
  );
}

export function formatFidelitySummary(fidelity: FidelityReport): string {
  const { summary } = fidelity;
  if (!summary.observed || summary.losslessPercent === null) {
    return 'unmeasured';
  }
  return `${summary.losslessPercent}% lossless (${summary.lossless} lossless, ${summary.approximated} approximated, ${summary.dropped} dropped of ${summary.total})`;
}

export function printWarningsAndFidelityList(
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
    log(`  Summary: ${formatFidelitySummary(fidelity)}`);
    if (fidelity.policySummary) {
      const ps = fidelity.policySummary;
      log(
        `  Semantic policy (${ps.mode}): ${ps.total} verdict(s) (${ps.preserved} preserved, ${ps.approximated} approximated, ${ps.dropped} dropped, ${ps.blocked} blocked)`,
      );
    }
    for (const e of fidelity.entries) {
      printFidelityLine(e, '  ', log);
    }
  } else {
    log(`Fidelity: ${formatFidelitySummary(fidelity)}`);
    if (fidelity.policySummary) {
      const ps = fidelity.policySummary;
      log(
        `  Semantic policy (${ps.mode}): ${ps.total} verdict(s) (${ps.preserved} preserved, ${ps.approximated} approximated, ${ps.dropped} dropped, ${ps.blocked} blocked)`,
      );
    }
  }
}

export function printFidelityLine(
  e: FidelityEntry,
  indent = '  ',
  log: (...args: unknown[]) => void = (...args) => console.log(...args),
): void {
  const lines = e.message.split(/\r?\n/);
  log(`${indent}[${e.level}/${e.domain}] ${e.reason}: ${lines[0]}`);
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (trimmed.length > 0) {
      log(`${indent}  ${trimmed}`);
    }
  }
}

export function printVerboseSuccess(
  exportResult: ExportResult,
  profile: ExportProfile,
  emitSchemaVersion: boolean,
  log: (...args: unknown[]) => void = (...args) => console.log(...args),
): void {
  log('\n--- Verbose Diagnostics ---');
  log(`  Profile: ${profile}`);
  log(`  schemaVersion emitted: ${emitSchemaVersion ? 'yes' : 'no'}`);
  log(`  Zones: ${exportResult.contentPack.zones.length}`);
  log(`  Entities: ${exportResult.contentPack.entities.length}`);
  log(`  Districts: ${exportResult.contentPack.districts.length}`);
  log(`  Dialogues: ${exportResult.contentPack.dialogues.length}`);
  log(`  Items: ${exportResult.contentPack.items.length}`);
  log(`  Progression Trees: ${exportResult.contentPack.progressionTrees.length}`);
  log(`  Encounter Anchors: ${exportResult.contentPack.encounterAnchors.length}`);
  log(`  Faction Presences: ${exportResult.contentPack.factionPresences.length}`);
  log(`  Pressure Hotspots: ${exportResult.contentPack.pressureHotspots.length}`);
  log(`  Landmarks: ${exportResult.contentPack.landmarks.length}`);
  log(`  Loot Tables: ${exportResult.contentPack.lootTables.length}`);
  log(`  Crafting Stations: ${exportResult.contentPack.craftingStations.length}`);
  log(`  Market Nodes: ${exportResult.contentPack.marketNodes.length}`);
  log(`  Buildings: ${exportResult.contentPack.buildings.length}`);
  log(`  Hubs: ${exportResult.contentPack.hubs.length}`);
  log(`  Strongholds: ${exportResult.contentPack.strongholds.length}`);
  log(`  Strata: ${exportResult.contentPack.strata.length}`);
  log(`  Stratum Links: ${exportResult.contentPack.stratumLinks.length}`);
  log(`  Transitions: ${exportResult.contentPack.transitions.length}`);
  log(`  Spawn Points: ${exportResult.contentPack.spawnPoints.length}`);
  log(`  Player Template: ${exportResult.contentPack.playerTemplate ? 'yes' : 'no'}`);
  log(`  Build Catalog: ${exportResult.contentPack.buildCatalog ? 'yes' : 'no'}`);
  if (exportResult.fidelity.policySummary) {
    const ps = exportResult.fidelity.policySummary;
    log(
      `  Semantic Policy: ${ps.mode} (${ps.total} verdict(s): ${ps.preserved} preserved, ${ps.approximated} approximated, ${ps.dropped} dropped, ${ps.blocked} blocked)`,
    );
  }
  log(`  Fidelity entries: ${exportResult.fidelity.entries.length}`);
  for (const e of exportResult.fidelity.entries) {
    printFidelityLine(e, '    ', log);
  }
}

export function printAiRpgBlockers(
  validateOnly: boolean,
  encounterBlockers: AiRpgEncounterBlocker[],
  speakerBlockers: AiRpgDialogueSpeakerBlocker[],
  semanticBlockersOrLogError?: SemanticPolicyBlocker[] | ((...args: unknown[]) => void),
  logErrorArg?: (...args: unknown[]) => void,
): void {
  const semanticBlockers = Array.isArray(semanticBlockersOrLogError) ? semanticBlockersOrLogError : [];
  const logError: (...args: unknown[]) => void =
    typeof semanticBlockersOrLogError === 'function'
      ? semanticBlockersOrLogError
      : (logErrorArg ?? ((...args) => console.error(...args)));

  logError(validateOnly ? 'AI RPG validation blocked:' : 'AI RPG export blocked:');
  for (const b of encounterBlockers) {
    logError(`  [encounterAnchors.${b.anchorId}.encounterType] ${b.message}`);
  }
  for (const b of speakerBlockers) {
    const path = b.nodeId ? `dialogues.${b.dialogueId}.nodes.${b.nodeId}.speaker` : `dialogues.${b.dialogueId}.speakers`;
    logError(`  [${path}] ${b.message}`);
  }
  for (const b of semanticBlockers) {
    logError(`  [${b.mappingId}] (${b.fieldPath}) ${b.message}`);
    logError(`    Impact: ${b.runtimeImpact}`);
    logError(`    Override: --allow-approximation ${b.mappingId}`);
  }
}

export function countStrictIssues(warnings: string[], fidelity: FidelityReport): {
  warningCount: number;
  droppedOrApproximatedCount: number;
} {
  const dropped = fidelity.entries.filter((e) => e.level === 'dropped' || e.level === 'approximated');
  return {
    warningCount: warnings.length,
    droppedOrApproximatedCount: dropped.length,
  };
}

export function strictFailureExitCode(
  warnings: string[],
  fidelity: FidelityReport,
  strict: boolean,
  logError: (...args: unknown[]) => void = (...args) => console.error(...args),
): number {
  if (!strict) return 0;
  const { warningCount, droppedOrApproximatedCount } = countStrictIssues(warnings, fidelity);
  if (warningCount > 0 || droppedOrApproximatedCount > 0) {
    logError(
      `--strict: ${warningCount} warning(s), ${droppedOrApproximatedCount} dropped/approximated fidelity entr${droppedOrApproximatedCount === 1 ? 'y' : 'ies'}.`,
    );
    return 1;
  }
  return 0;
}

export interface WatchRebuildEvent {
  attempt: number;
  trigger: 'initial' | 'change';
  success: boolean;
  strictWarningOrFidelityCount: number;
  writtenFiles?: string[];
  errorMessage?: string;
}

export interface WatchProjectExportOptions {
  /** Path to the source WorldProject JSON file. */
  projectPath: string;
  /** Target output directory (must be a directory; created if missing). */
  outDir: string;
  /** Optional display label for projectPath in diagnostics. */
  projectLabel?: string;
  /** Optional display label for outDir in diagnostics. */
  outLabel?: string;
  /** Signal to stop watching cleanly after any in-flight write completes. */
  signal?: AbortSignal;
  /** Trailing debounce window in milliseconds (default: 120). */
  debounceMs?: number;
  /** Export profile ('release' | 'debug'). */
  profile?: ExportProfile;
  /** Whether to emit ContentPack.schemaVersion (default: true). */
  emitSchemaVersion?: boolean;
  /** Optional scoped 4-tier semantic policy passed through to exportToEngine. */
  semanticPolicy?: SemanticPolicyInput;
  /** Print verbose diagnostics on each rebuild. */
  verbose?: boolean;
  /** Log per-rebuild --strict warning/fidelity counts without terminating the watcher. */
  strict?: boolean;
  /** Stdout logger (defaults to console.log). */
  log?: (...args: unknown[]) => void;
  /** Stderr logger (defaults to console.error). */
  error?: (...args: unknown[]) => void;
  /** Optional callback invoked after each compile attempt. */
  onRebuild?: (event: WatchRebuildEvent) => void;
  /** Optional fs.watch override for deterministic debounce testing (defaults to node:fs watch). */
  fsWatch?: typeof watch;
}

export interface WatchProjectExportResult {
  /** False if initial --out or input-file validation failed fast; true otherwise. */
  started: boolean;
  buildsCompleted: number;
  buildsSucceeded: number;
}

function matchesWatchedFile(eventFilename: string | Buffer | null | undefined, targetName: string): boolean {
  if (eventFilename == null) return true;
  const name = typeof eventFilename === 'string' ? eventFilename : eventFilename.toString('utf8');
  if (process.platform === 'win32') {
    return name.toLowerCase() === targetName.toLowerCase();
  }
  return name === targetName;
}

/**
 * Watch a WorldProject JSON file and recompile atomically into `outDir` on changes.
 * Watches `dirname(resolvedInput)` filtered to `basename(resolvedInput)` so atomic
 * rename-on-save editors never drop the watcher.
 */
export async function watchProjectExport(
  opts: WatchProjectExportOptions,
): Promise<WatchProjectExportResult> {
  const {
    projectPath,
    outDir,
    projectLabel = projectPath,
    outLabel = outDir,
    signal,
    debounceMs = DEFAULT_WATCH_DEBOUNCE_MS,
    profile = 'release',
    emitSchemaVersion = true,
    semanticPolicy,
    verbose = false,
    strict = false,
    log = (...args: unknown[]) => console.log(...args),
    error = (...args: unknown[]) => console.error(...args),
    onRebuild,
    fsWatch = watch,
  } = opts;

  const resolvedInput = resolve(projectPath);
  const resolvedOut = resolve(outDir);
  const effectiveDebounceMs = Math.max(0, Number.isFinite(debounceMs) ? debounceMs : DEFAULT_WATCH_DEBOUNCE_MS);

  if (!(await ensureOutputDirectory(resolvedOut, outLabel, error))) {
    return { started: false, buildsCompleted: 0, buildsSucceeded: 0 };
  }

  let inputStat;
  try {
    inputStat = await stat(resolvedInput);
  } catch (err) {
    error(`Error: cannot read "${projectLabel}": ${(err as Error).message}`);
    return { started: false, buildsCompleted: 0, buildsSucceeded: 0 };
  }
  if (inputStat.isDirectory()) {
    error(
      `Error: "${projectLabel}" is a directory, not a WorldProject JSON file. To import an exported pack directory, use '--import "${projectLabel}"' or '--from-pack "${projectLabel}"'.`,
    );
    return { started: false, buildsCompleted: 0, buildsSucceeded: 0 };
  }

  if (signal?.aborted) {
    return { started: true, buildsCompleted: 0, buildsSucceeded: 0 };
  }

  const parentDir = dirname(resolvedInput);
  const targetName = basename(resolvedInput);

  let buildsCompleted = 0;
  let buildsSucceeded = 0;

  async function runSingleBuild(trigger: 'initial' | 'change'): Promise<void> {
    buildsCompleted += 1;
    const attempt = buildsCompleted;
    const prefix = trigger === 'initial' ? '[watch:initial]' : '[watch:rebuild]';

    let raw: string;
    try {
      raw = await readBoundedJsonText(resolvedInput, projectLabel, { hintImportOnDir: true });
    } catch (err) {
      const msg = (err as Error).message;
      error(`${prefix} Error: ${msg}`);
      if (verbose && err instanceof Error && err.stack) {
        error(err.stack);
      }
      onRebuild?.({ attempt, trigger, success: false, strictWarningOrFidelityCount: 0, errorMessage: msg });
      return;
    }

    let project: WorldProject;
    try {
      project = JSON.parse(raw) as WorldProject;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const msg = `"${projectLabel}" is not valid JSON — ${detail}. Fix the syntax at that location and save again.`;
      error(`${prefix} Error: ${msg}`);
      if (verbose && err instanceof Error && err.stack) {
        error(err.stack);
      }
      onRebuild?.({ attempt, trigger, success: false, strictWarningOrFidelityCount: 0, errorMessage: msg });
      return;
    }

    let result;
    try {
      result = exportToEngine(project, { profile, emitSchemaVersion, semanticPolicy });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      error(`${prefix} Export failed: ${msg}`);
      if (verbose && err instanceof Error && err.stack) {
        error(err.stack);
      }
      onRebuild?.({ attempt, trigger, success: false, strictWarningOrFidelityCount: 0, errorMessage: msg });
      return;
    }

    if (!result.success) {
      const { encounterBlockers, speakerBlockers, semanticBlockers, schemaOrConverterErrors } =
        splitExportFailureErrors(result);
      const blockerCount = encounterBlockers.length + speakerBlockers.length + semanticBlockers.length;

      if (schemaOrConverterErrors.length > 0) {
        const converter = isConverterFailure(schemaOrConverterErrors);
        error(`${prefix} ${converter ? 'Export failed (converter):' : 'Validation failed:'}`);
        for (const e of schemaOrConverterErrors) {
          error(`  [${e.path}] ${e.message}`);
        }
        if (blockerCount > 0) {
          printAiRpgBlockers(false, encounterBlockers, speakerBlockers, semanticBlockers, error);
        }
        if (verbose) {
          error('\n--- Verbose Diagnostics ---');
          error(`  Input: ${resolvedInput}`);
          error(`  Profile: ${profile}`);
          error(`  Error count: ${schemaOrConverterErrors.length + blockerCount}`);
          if (converter) {
            error('  This is a converter crash, not a project-schema error. Report this as a bug.');
          } else {
            error(`  Export did not succeed (${schemaOrConverterErrors.length} error(s) listed above).`);
          }
        }
      } else {
        printAiRpgBlockers(false, encounterBlockers, speakerBlockers, semanticBlockers, error);
        if (verbose) {
          const unresolvedSpeakerCount = speakerBlockers.filter((b) => !b.nodeId).length;
          const emptyNodeSpeakerCount = speakerBlockers.filter((b) => Boolean(b.nodeId)).length;
          error('\n--- Verbose Diagnostics ---');
          error(
            `  AI RPG readiness blocked by ${encounterBlockers.length} encounter anchor(s), ${unresolvedSpeakerCount} unresolved speaker entry/entries, ${emptyNodeSpeakerCount} empty node speaker(s), and ${semanticBlockers.length} semantic policy blocker(s).`,
          );
        }
      }

      const firstError =
        schemaOrConverterErrors[0]?.message ??
        encounterBlockers[0]?.message ??
        speakerBlockers[0]?.message ??
        semanticBlockers[0]?.message ??
        'Export failed';
      onRebuild?.({ attempt, trigger, success: false, strictWarningOrFidelityCount: 0, errorMessage: firstError });
      return;
    }

    const files = collectExportFiles(result);
    try {
      await writeFilesAtomically(resolvedOut, files);
      const emittedNames = new Set(files.map((f) => f.name));
      for (const sidecar of OPTIONAL_EXPORT_SIDECARS) {
        if (!emittedNames.has(sidecar)) {
          await rm(join(resolvedOut, sidecar), { force: true });
        }
      }
    } catch (err) {
      const msg = (err as Error).message;
      error(`${prefix} Error: failed to write exported files to "${outLabel}": ${msg}`);
      if (verbose && err instanceof Error && err.stack) {
        error(err.stack);
      }
      onRebuild?.({ attempt, trigger, success: false, strictWarningOrFidelityCount: 0, errorMessage: msg });
      return;
    }

    buildsSucceeded += 1;
    log(
      `${prefix} Exported to ${resolvedOut}/ (${result.contentPack.zones.length} zones, ${result.contentPack.entities.length} entities)`,
    );
    for (const f of files) {
      log(`  ${f.name}`);
    }
    printWarningsAndFidelityList(result.warnings, result.fidelity, log);
    if (verbose) {
      printVerboseSuccess(result, profile, emitSchemaVersion, log);
    }

    const { warningCount, droppedOrApproximatedCount } = countStrictIssues(result.warnings, result.fidelity);
    const strictTotal = warningCount + droppedOrApproximatedCount;
    if (strict) {
      if (strictTotal > 0) {
        error(
          `[watch:--strict] ${warningCount} warning(s), ${droppedOrApproximatedCount} dropped/approximated fidelity entr${droppedOrApproximatedCount === 1 ? 'y' : 'ies'} (watcher active).`,
        );
      } else {
        log('[watch:--strict] clean (0 warnings, 0 dropped/approximated fidelity entries).');
      }
    }

    onRebuild?.({
      attempt,
      trigger,
      success: true,
      strictWarningOrFidelityCount: strictTotal,
      writtenFiles: files.map((f) => f.name),
    });
  }

  return await new Promise<WatchProjectExportResult>((resolvePromise) => {
    let settled = false;
    let watcher: FSWatcher | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let rearmTimer: ReturnType<typeof setTimeout> | undefined;
    let inFlight: Promise<void> | null = null;
    let queuedTrigger: 'initial' | 'change' | null = null;
    let aborted = Boolean(signal?.aborted);

    const closeWatcher = () => {
      if (watcher) {
        try {
          watcher.close();
        } catch {
          // Ignore close errors during teardown
        }
        watcher = undefined;
      }
    };

    const finishIfReady = () => {
      if (settled || !aborted || inFlight !== null) return;
      settled = true;
      if (debounceTimer !== undefined) {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      if (rearmTimer !== undefined) {
        clearTimeout(rearmTimer);
        rearmTimer = undefined;
      }
      closeWatcher();
      signal?.removeEventListener('abort', onAbort);
      log('Watch stopped.');
      resolvePromise({
        started: true,
        buildsCompleted,
        buildsSucceeded,
      });
    };

    const kickBuildLoop = (trigger: 'initial' | 'change') => {
      if (aborted) {
        finishIfReady();
        return;
      }
      if (inFlight !== null) {
        queuedTrigger = 'change';
        return;
      }
      inFlight = (async () => {
        let nextTrigger: 'initial' | 'change' | null = trigger;
        while (nextTrigger !== null && !aborted) {
          const current = nextTrigger;
          queuedTrigger = null;
          await runSingleBuild(current);
          nextTrigger = queuedTrigger;
        }
      })().finally(() => {
        inFlight = null;
        finishIfReady();
      });
    };

    const scheduleDebouncedRebuild = () => {
      if (aborted) return;
      if (debounceTimer !== undefined) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined;
        kickBuildLoop('change');
      }, effectiveDebounceMs);
    };

    const armWatcher = () => {
      if (aborted) return;
      closeWatcher();
      try {
        watcher = fsWatch(parentDir, { persistent: true }, (_eventType, filename) => {
          if (aborted) return;
          if (matchesWatchedFile(filename, targetName)) {
            scheduleDebouncedRebuild();
          }
        });
      } catch (err) {
        error(`[watch] Watcher setup warning on "${parentDir}": ${(err as Error).message}`);
        if (!aborted && rearmTimer === undefined) {
          rearmTimer = setTimeout(() => {
            rearmTimer = undefined;
            armWatcher();
          }, effectiveDebounceMs);
        }
        return;
      }

      watcher.on('error', (err) => {
        if (aborted) return;
        error(`[watch] Filesystem watcher error: ${(err as Error).message}`);
        closeWatcher();
        if (rearmTimer === undefined) {
          rearmTimer = setTimeout(() => {
            rearmTimer = undefined;
            armWatcher();
          }, effectiveDebounceMs);
        }
      });
    };

    const onAbort = () => {
      if (aborted) return;
      aborted = true;
      if (debounceTimer !== undefined) {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      if (rearmTimer !== undefined) {
        clearTimeout(rearmTimer);
        rearmTimer = undefined;
      }
      closeWatcher();
      finishIfReady();
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    log(`Watching ${resolvedInput} -> ${resolvedOut}/ (debounce ${effectiveDebounceMs}ms)`);
    armWatcher();
    kickBuildLoop('initial');
  });
}
