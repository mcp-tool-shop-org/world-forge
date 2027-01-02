/**
 * import.ts — Main import pipeline: ContentPack / ExportResult / WorldProject → WorldProject
 *
 * ## Import Pipeline Architecture
 *
 * The import pipeline follows a three-stage process:
 *
 * 1. **Format Detection** (`detectImportFormat`)
 *    Inspects the shape of parsed JSON to determine which import format it matches.
 *    Supported formats: `world-project`, `content-pack`, `export-result`, `project-bundle`, `world-forge-pack`.
 *
 * 2. **Conversion** (per-domain converter functions)
 *    Each domain (zones, entities, items, dialogues, etc.) has a dedicated import
 *    converter in its own module (e.g. `import-zones.ts`, `import-entities.ts`).
 *    Converters transform engine-format data back into WorldProject domain objects
 *    and produce {@link FidelityEntry} records documenting any data loss.
 *
 * 3. **Assembly** (`importProject` / `importFromContentPack` / `importFromExportResult`)
 *    Combines converted domains into a complete {@link WorldProject}, infers missing
 *    metadata (mode, connections, spawn points), runs validation, and builds the
 *    {@link FidelityReport}.
 *
 * ## How to Add a New Import Format
 *
 * 1. Add the new format name to the {@link ImportFormat} union type.
 * 2. Add a detection clause in {@link detectImportFormat} that identifies the new
 *    format by its structural shape (check for unique top-level keys).
 * 3. Write a converter function (e.g. `importFromMyFormat`) that accepts the raw
 *    data and returns an {@link ImportResult}. Use per-domain importers where possible.
 * 4. Add a branch in {@link importProject} that dispatches to your converter.
 * 5. Re-export any new public functions/types from `index.ts`.
 *
 * ## Extension Points
 *
 * - {@link detectImportFormat} — Add detection logic for new shapes.
 * - Per-domain converters (`importZones`, `importEntities`, etc.) — Reuse or extend
 *   for formats that share the engine's domain schemas.
 * - {@link importProject} — The main entry point; add dispatch branches here.
 * - {@link ImportFormat} — The union type listing all recognized formats.
 * - {@link FidelityEntry} / {@link FidelityDomain} (in `fidelity.ts`) — Extend with
 *   new domains if your format introduces data categories not yet tracked.
 *
 * @module import
 */

import type {
  WorldProject,
  ZoneConnection,
  AuthoringMode,
  ValidationError,
  LootTable,
  ItemRarity,
  Landmark,
  AssetEntry,
  AssetPack,
  EncounterAnchor,
  FactionPresence,
  PressureHotspot,
  CraftingStation,
  MarketNode,
  HazardDefinition,
  Stratum,
  StratumLink,
  TransitionEntity,
  Building,
  Hub,
  Stronghold,
} from '@world-forge/schema';
import {
  validateProject,
  normalizeProjectShape,
  isValidMode,
  SCHEMA_VERSION,
  formatConditionSpec,
  validateSpawnCondition,
  VALID_ITEM_RARITIES,
} from '@world-forge/schema';
import type { ContentPack, ExportResult, AssetBindingMap } from './export.js';
import type { PackMetadata } from '@ai-rpg-engine/pack-registry';
import type { FidelityEntry, FidelityReport } from './fidelity.js';
import { buildFidelityReport } from './fidelity.js';
import { computeExpectedContentHash } from './content-hash.js';
import { safeLookup } from './safe-lookup.js';
import { GENRE_MAP, DIFFICULTY_MAP, ENGINE_VERSION_RANGE, RETIRED_PHANTOM_MODULES } from './convert-pack.js';
import { AI_RPG_ENCOUNTER_TYPE_MAP } from './encounter-types.js';
import type { ExportedZone } from './convert-zones.js';
import type { ExportedDistrict } from './convert-districts.js';
import type { ExportedPlacement } from './convert-placements.js';
import type { ExportedItemPlacement } from './convert-item-placements.js';
import type { ExportedLootTable, ExportedLootEntry } from './convert-loot-tables.js';
import type {
  EntityBlueprint,
  ZoneDefinition,
  DialogueDefinition as EngineDialogue,
  ProgressionTreeDefinition as EngineTree,
} from '@ai-rpg-engine/content-schema';
import type { ItemDefinition } from '@ai-rpg-engine/equipment';

import { importZones } from './import-zones.js';
import { importDistricts } from './import-districts.js';
import { importEntities } from './import-entities.js';
import { importItems } from './import-items.js';
import { importDialogues } from './import-dialogues.js';
import { importPlayerTemplate } from './import-player-template.js';
import { importBuildCatalog } from './import-build-catalog.js';
import { importProgressionTrees } from './import-progression-trees.js';
import { importConnections } from './import-connections.js';
import { importSpawnPoints } from './import-spawn-points.js';
import {
  WORLD_FORGE_PACK_FORMAT,
  isWorldForgePackShape,
  describeInvalidWorldForgePack,
  importFromWorldForgePack,
} from './import-world-forge-pack.js';

export type ImportFormat =
  | 'world-project'
  | 'content-pack'
  | 'export-result'
  | 'project-bundle'
  | 'world-forge-pack';

export interface ImportResult {
  success: true;
  project: WorldProject;
  format: ImportFormat;
  warnings: string[];
  lossless: boolean;
  fidelityReport: FidelityReport;
  isValid: boolean;
  validationErrors: ValidationError[];
}

export interface ImportError {
  success: false;
  message: string;
  errors: ValidationError[];
}

// EB-012: Reverse maps must stay in sync with GENRE_MAP / DIFFICULTY_MAP in convert-pack.ts.
// F-0fdda22c: canonical reverse is IDENTITY, not the editor alias — a pack
// that exported genre 'mystery' must import as 'mystery', not 'detective'.
// Derived from the forward-map VALUES so a newly added VALID_GENRES identity
// cannot sit in GENRE_MAP and miss the reverse table.
/** @internal Exported for drift-guard tests only (AIR-A-005/006). */
export const REVERSE_GENRE: Record<string, string> = Object.fromEntries(
  [...new Set(Object.values(GENRE_MAP))].map((g) => [g, g]),
);

/** @internal Exported for drift-guard tests only (AIR-A-005/006). */
export const REVERSE_DIFFICULTY: Record<string, string> = Object.fromEntries(
  [...new Set(Object.values(DIFFICULTY_MAP))].map((d) => [d, d]),
);

/** Infer authoring mode from project content when mode is not set. */
export function inferMode(project: WorldProject): AuthoringMode {
  if (!isPlainObject(project)) return 'dungeon';
  // If mode is explicitly set and valid, use it
  if (project.mode && isValidMode(project.mode)) return project.mode;

  const connections = Array.isArray(project.connections) ? project.connections : [];
  const kinds = new Set(connections.filter(isPlainObject).map((c) => c.kind).filter(Boolean));
  const mapObj = isPlainObject(project.map) ? project.map : undefined;
  const gridWidth = typeof mapObj?.gridWidth === 'number' && Number.isFinite(mapObj.gridWidth) ? mapObj.gridWidth : 40;
  const gridHeight = typeof mapObj?.gridHeight === 'number' && Number.isFinite(mapObj.gridHeight) ? mapObj.gridHeight : 30;
  const area = gridWidth * gridHeight;

  // Connection-kind heuristics
  if (kinds.has('channel') || kinds.has('route')) return 'ocean';
  if (kinds.has('warp') || kinds.has('docking')) return 'space';

  // Tag-based heuristics for wilderness
  const zones = Array.isArray(project.zones) ? project.zones : [];
  const allZoneTags = zones.filter(isPlainObject).flatMap((z) => Array.isArray(z.tags) ? z.tags : []);
  if (kinds.has('trail') && (allZoneTags.includes('camp') || allZoneTags.includes('wild'))) return 'wilderness';

  // Size-based heuristics
  if (area <= 400) return 'interior';   // small grid (e.g. 20×15 = 300)
  if (area >= 4000) return 'world';     // large grid (e.g. 80×60 = 4800)

  // Fallback
  return 'dungeon';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function describeValueType(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

const ASSET_BINDING_TOP_KEYS = new Set(['entities', 'items', 'landmarks', 'zones']);
const ASSET_BINDING_LEAF_KEYS = ['backgroundId', 'tilesetId', 'portraitId', 'spriteId', 'iconId'] as const;

function looksLikeAssetBindingsSidecar(obj: Record<string, unknown>, keys: string[]): boolean {
  if (keys.length === 0 || !keys.every((k) => ASSET_BINDING_TOP_KEYS.has(k))) return false;
  for (const k of keys) {
    const sub = obj[k];
    if (!isPlainObject(sub)) return false;
    if (!Object.values(sub).every(isPlainObject)) return false;
  }
  return (
    keys.includes('items') ||
    keys.includes('landmarks') ||
    keys.some((k) =>
      Object.values(obj[k] as Record<string, unknown>).some(
        (entry) => isPlainObject(entry) && ASSET_BINDING_LEAF_KEYS.some((leaf) => leaf in entry),
      ),
    )
  );
}

function describeUnrecognizedImportInput(data: unknown): string {
  const expectedSuffix =
    'Expected a WorldProject (.map + .zones + .entityPlacements), ContentPack (.entities + .zones), ExportResult (.contentPack + .manifest), ProjectBundle (.bundleVersion + .project), or Storyboard OS world-forge-pack (.format="world-forge-pack" + .zones + .playerStart).';

  if (!isPlainObject(data)) {
    if (Array.isArray(data)) {
      const first = data.find(isPlainObject);
      if (first && typeof first.kind === 'string' && typeof first.path === 'string') {
        return `Unrecognized file format (observed top-level JSON array; looks like an assets.json sidecar). Companion sidecar files cannot be imported standalone — import content-pack.json instead, or pass the pack directory to --from-pack <dir>. ${expectedSuffix}`;
      }
      if (first && typeof first.version === 'string' && typeof first.label === 'string') {
        return `Unrecognized file format (observed top-level JSON array; looks like an asset-packs.json sidecar). Companion sidecar files cannot be imported standalone — import content-pack.json instead, or pass the pack directory to --from-pack <dir>. ${expectedSuffix}`;
      }
      return `Unrecognized file format (observed top-level JSON array of length ${data.length}, expected a JSON object). ${expectedSuffix}`;
    }
    return `Unrecognized file format (observed top-level ${describeValueType(data)}, expected a JSON object). ${expectedSuffix}`;
  }

  const keys = Object.keys(data);
  const keySummary =
    keys.length === 0
      ? 'empty object {}'
      : `object with keys: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? `, … (+${keys.length - 8} more)` : ''}`;

  let hint = '';
  const hasZonesOrEntities = 'zones' in data || 'entities' in data;

  if (
    !hasZonesOrEntities &&
    ('modules' in data || 'ruleset' in data || 'contentPacks' in data) &&
    (Array.isArray(data.modules) || typeof data.ruleset === 'string' || Array.isArray(data.contentPacks))
  ) {
    hint =
      'This looks like a GameManifest (manifest.json) companion file — import content-pack.json instead, or pass the pack directory to --from-pack <dir>.';
  } else if (
    !hasZonesOrEntities &&
    (('genres' in data && 'tones' in data) || ('tagline' in data && 'narratorTone' in data))
  ) {
    hint =
      'This looks like a PackMetadata (pack-meta.json) companion file — import content-pack.json instead, or pass the pack directory to --from-pack <dir>.';
  } else if (
    !hasZonesOrEntities &&
    'entries' in data &&
    'summary' in data &&
    Array.isArray(data.entries) &&
    isPlainObject(data.summary)
  ) {
    hint =
      'This looks like a FidelityReport (fidelity.json) diagnostic report rather than importable world data — import content-pack.json instead, or pass the pack directory to --from-pack <dir>.';
  } else if (looksLikeAssetBindingsSidecar(data, keys)) {
    hint =
      'This looks like an AssetBindingMap (asset-bindings.json) sidecar — pass the pack directory to --from-pack <dir> so bindings load alongside content-pack.json.';
  } else if (data.format === WORLD_FORGE_PACK_FORMAT) {
    hint = describeInvalidWorldForgePack(data).message;
  } else if ('bundleVersion' in data) {
    hint = 'Near-miss ProjectBundle: found .bundleVersion, but required .project (WorldProject object) is missing.';
  } else if ('contentPack' in data) {
    hint = 'Near-miss ExportResult: found .contentPack, but required .manifest (object) is missing.';
  } else if ('manifest' in data && 'packMeta' in data) {
    hint = 'Near-miss ExportResult: found .manifest and .packMeta, but required .contentPack (object) is missing.';
  } else if ('map' in data || 'entityPlacements' in data || 'itemPlacements' in data || 'spawnPoints' in data) {
    const issues: string[] = [];
    if (!('map' in data)) issues.push('missing .map (object)');
    else if (!isPlainObject(data.map)) issues.push(`.map must be an object (got ${describeValueType(data.map)})`);
    if (!('zones' in data)) issues.push('missing .zones (array)');
    else if (!Array.isArray(data.zones)) issues.push(`.zones must be an array (got ${describeValueType(data.zones)})`);
    if (!('entityPlacements' in data)) issues.push('missing .entityPlacements (array)');
    else if (!Array.isArray(data.entityPlacements)) {
      issues.push(`.entityPlacements must be an array (got ${describeValueType(data.entityPlacements)})`);
    }
    if (issues.length > 0) {
      hint = `Near-miss WorldProject: ${issues.join('; ')}.`;
    }
  } else if ('entities' in data || 'zones' in data || 'placements' in data || 'dialogues' in data || 'progressionTrees' in data) {
    const issues: string[] = [];
    if (!('entities' in data)) issues.push('missing .entities (array)');
    else if (!Array.isArray(data.entities)) issues.push(`.entities must be an array (got ${describeValueType(data.entities)})`);
    if (!('zones' in data)) issues.push('missing .zones (array)');
    else if (!Array.isArray(data.zones)) issues.push(`.zones must be an array (got ${describeValueType(data.zones)})`);
    if (issues.length > 0) {
      hint = `Near-miss ContentPack: ${issues.join('; ')}.`;
    }
  }

  return `Unrecognized file format (observed ${keySummary}).${hint ? ` ${hint}` : ''} ${expectedSuffix}`;
}

function filterPlainObjectEntries<T>(
  raw: unknown,
  field: string,
  domain: FidelityEntry['domain'],
  warnings: string[],
  fidelity: FidelityEntry[],
): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  let droppedCount = 0;
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (isPlainObject(entry)) {
      out.push(entry as T);
    } else {
      droppedCount++;
      fidelity.push({
        level: 'dropped',
        domain,
        severity: 'warning',
        fieldPath: `${field}[${i}]`,
        message: `Malformed non-object entry at ${field}[${i}] (${entry === null ? 'null' : Array.isArray(entry) ? 'array' : typeof entry}) dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
    }
  }
  if (droppedCount > 0) {
    warnings.push(`Dropped ${droppedCount} malformed non-object entr${droppedCount === 1 ? 'y' : 'ies'} from ${field}[].`);
  }
  return out;
}

const SUPPORTED_BUNDLE_VERSION = 1;

/** Detect the format of parsed JSON data. */
export function detectImportFormat(data: unknown): ImportFormat | null {
  if (!isPlainObject(data)) return null;
  const obj = data;

  // Storyboard OS world-forge-pack (must check before ContentPack / WorldProject)
  if (isWorldForgePackShape(obj)) return 'world-forge-pack';

  // ProjectBundle has bundleVersion + project (with WorldProject shape; must check before WorldProject)
  if ('bundleVersion' in obj && 'project' in obj
    && isPlainObject(obj.project)
    && isPlainObject(obj.project.map)
    && Array.isArray(obj.project.zones)
    && Array.isArray(obj.project.entityPlacements)) return 'project-bundle';

  // WorldProject has map + entityPlacements + zones (all must be correct types)
  if ('map' in obj && 'entityPlacements' in obj && 'zones' in obj
    && isPlainObject(obj.map)
    && Array.isArray(obj.zones)
    && Array.isArray(obj.entityPlacements)) return 'world-project';

  // ExportResult has contentPack (with entities + zones arrays) + manifest (both non-array objects)
  if ('contentPack' in obj && 'manifest' in obj
    && isPlainObject(obj.contentPack)
    && Array.isArray(obj.contentPack.entities)
    && Array.isArray(obj.contentPack.zones)
    && isPlainObject(obj.manifest)) return 'export-result';

  // ContentPack has entities + zones arrays (F-4fb6c531: allow extension `map` key;
  // world-project was already ruled out above).
  if ('entities' in obj && 'zones' in obj
    && Array.isArray(obj.entities)
    && Array.isArray(obj.zones)) return 'content-pack';

  return null;
}

/** Import from any supported format. */
export function importProject(data: unknown): ImportResult | ImportError {
  const format = detectImportFormat(data);

  // EB-010 / F-4fb6c531: Explicit error path for null/unrecognized or partially malformed envelopes
  if (format === null) {
    if (isPlainObject(data) && data.format === WORLD_FORGE_PACK_FORMAT) {
      return describeInvalidWorldForgePack(data);
    }
    if (isPlainObject(data) && 'bundleVersion' in data && 'project' in data) {
      const message = 'Invalid ProjectBundle: .project must be a WorldProject object containing .map (object), .zones (array), and .entityPlacements (array).';
      return {
        success: false,
        message,
        errors: [{ path: 'project', message }],
      };
    }
    if (isPlainObject(data) && 'contentPack' in data && 'manifest' in data) {
      const message = 'Invalid ExportResult: .contentPack must be an object containing .entities (array) and .zones (array), and .manifest must be an object.';
      return {
        success: false,
        message,
        errors: [{ path: 'contentPack', message }],
      };
    }
    const message = describeUnrecognizedImportInput(data);
    return {
      success: false,
      message,
      errors: [{ path: 'import', message }],
    };
  }

  if (format === 'world-forge-pack') {
    try {
      return importFromWorldForgePack(data);
    } catch (err) {
      return converterFailed(err);
    }
  }

  if (format === 'world-project') {
    // F-159f42a6: fail closed, matching exportToEngine's ExportError path.
    // A truncated project that passes detectImportFormat (map+zones+entityPlacements)
    // but fails validateProject is NOT a successful import, and lossless:true
    // was a lie when validation.errors is non-empty.
    try {
      const project = data as WorldProject;
      const validation = validateProject(project);
      if (!validation.valid) {
        return {
          success: false,
          message: `WorldProject failed schema validation (${validation.errors.length} error(s)).`,
          errors: validation.errors,
        };
      }
      return {
        success: true,
        project,
        format: 'world-project',
        warnings: [],
        lossless: true,
        fidelityReport: buildFidelityReport([]),
        isValid: true,
        validationErrors: [],
      };
    } catch (err) {
      return converterFailed(err);
    }
  }

  if (format === 'export-result') {
    return importFromExportResult(data as ExportResult);
  }

  if (format === 'content-pack') {
    return importFromContentPack(data as ContentPack);
  }

  // F-4fb6c531: project-bundle — validate embedded project directly without
  // clobbering format to 'world-project', check bundleVersion provenance, and
  // avoid unbounded recursion on cyclic objects.
  if (format === 'project-bundle') {
    try {
      const bundle = data as { bundleVersion?: unknown; project: WorldProject };
      const project = bundle.project;
      const validation = validateProject(project);
      if (!validation.valid) {
        return {
          success: false,
          message: `ProjectBundle embedded WorldProject failed schema validation (${validation.errors.length} error(s)).`,
          errors: validation.errors,
        };
      }
      const warnings: string[] = [];
      const fidelityEntries: FidelityEntry[] = [];
      const rawVer = bundle.bundleVersion;
      if (typeof rawVer !== 'number' || !Number.isFinite(rawVer) || !Number.isInteger(rawVer)) {
        const msg = `ProjectBundle.bundleVersion '${String(rawVer)}' is not a valid integer version (supported bundleVersion is ${SUPPORTED_BUNDLE_VERSION}).`;
        warnings.push(msg);
        fidelityEntries.push({
          level: 'approximated',
          domain: 'world',
          severity: 'warning',
          fieldPath: 'bundleVersion',
          message: msg,
          reason: 'bundle-version-unknown',
        });
      } else if (rawVer < 1) {
        const msg = `ProjectBundle.bundleVersion ${rawVer} is behind the minimum supported version 1.`;
        warnings.push(msg);
        fidelityEntries.push({
          level: 'approximated',
          domain: 'world',
          severity: 'warning',
          fieldPath: 'bundleVersion',
          message: msg,
          reason: 'bundle-version-behind',
        });
      } else if (rawVer > SUPPORTED_BUNDLE_VERSION) {
        const msg = `ProjectBundle.bundleVersion ${rawVer} is ahead of the supported bundleVersion ${SUPPORTED_BUNDLE_VERSION} — newer bundle metadata may be ignored.`;
        warnings.push(msg);
        fidelityEntries.push({
          level: 'approximated',
          domain: 'world',
          severity: 'warning',
          fieldPath: 'bundleVersion',
          message: msg,
          reason: 'bundle-version-ahead',
        });
      }
      const fidelityReport = buildFidelityReport(fidelityEntries);
      return {
        success: true,
        project,
        format: 'project-bundle',
        warnings,
        lossless: fidelityReport.summary.approximated === 0 && fidelityReport.summary.dropped === 0,
        fidelityReport,
        isValid: true,
        validationErrors: [],
      };
    } catch (err) {
      return converterFailed(err);
    }
  }

  // Exhaustive: this should never be reached
  const message = `Internal error: unhandled import format '${format as string}'.`;
  return { success: false, message, errors: [{ path: 'import', message }] };
}

/** Import from an ExportResult (has contentPack + manifest + packMeta). */
export function importFromExportResult(result: ExportResult, projectName?: string): ImportResult | ImportError {
  if (!isPlainObject(result)) {
    const message = 'Invalid ExportResult: expected a non-null object.';
    return {
      success: false,
      message,
      errors: [{ path: 'import', message }],
    };
  }
  const rawManifest = (result as { manifest?: unknown }).manifest;
  if (rawManifest !== undefined && !isPlainObject(rawManifest)) {
    const message = `Invalid ExportResult: .manifest must be a JSON object, got ${describeValueType(rawManifest)}.`;
    return {
      success: false,
      message,
      errors: [{ path: 'manifest', message }],
    };
  }
  const rawPackMeta = (result as { packMeta?: unknown }).packMeta;
  if (rawPackMeta !== undefined && !isPlainObject(rawPackMeta)) {
    const message = `Invalid ExportResult: .packMeta must be a JSON object, got ${describeValueType(rawPackMeta)}.`;
    return {
      success: false,
      message,
      errors: [{ path: 'packMeta', message }],
    };
  }
  try {
    const meta = isPlainObject(result.packMeta) ? (result.packMeta as PackMetadata) : undefined;
    const manifest = isPlainObject(result.manifest) ? (result.manifest as ManifestLike) : undefined;
    const metaName = typeof meta?.name === 'string' ? meta.name : undefined;
    const imported = importFromContentPack(result.contentPack, projectName ?? metaName, meta, manifest);
    if (!imported.success) return imported;
    imported.format = 'export-result';

    let fidelityChanged = false;
    let projectMutatedAfterValidation = false;
    const reasonsToRemove = new Set<string>();

    // F-727557a0: Verify manifest.contentHash (when present) against the matching
    // v1/v2 content hash so tampered, stale, or partially written exports warn loudly
    // and fail under --strict.
    const rawContentHash = (result.manifest as { contentHash?: unknown } | undefined)?.contentHash;
    if (rawContentHash !== undefined) {
      const actualHash = computeExpectedContentHash(result.contentPack, rawContentHash);
      if (typeof rawContentHash !== 'string' || rawContentHash !== actualHash) {
        const expectedLabel = typeof rawContentHash === 'string' ? rawContentHash : String(rawContentHash);
        const msg =
          `manifest.json contentHash mismatch: manifest declares '${expectedLabel}', ` +
          `but computed hash for content-pack.json is '${actualHash}'. ` +
          `The pack may be tampered, stale, or partially written — re-export from the source project to regenerate matching files.`;
        imported.warnings.push(msg);
        imported.fidelityReport.entries.push({
          level: 'approximated',
          domain: 'world',
          severity: 'warning',
          fieldPath: 'manifest.contentHash',
          message: msg,
          reason: 'content-hash-mismatch',
        });
        fidelityChanged = true;
      }
    }

    // Recover mode from PackMetadata tags if present (e.g. "mode:ocean")
    if (Array.isArray(meta?.tags)) {
      const modeTag = meta.tags.find((t: unknown): t is string => typeof t === 'string' && t.startsWith('mode:'));
      if (modeTag) {
        const modeValue = modeTag.slice(5); // strip "mode:"
        if (isValidMode(modeValue)) {
          imported.project.mode = modeValue;
          reasonsToRemove.add('mode-inferred');
          fidelityChanged = true;
          projectMutatedAfterValidation = true;
        }
      }
    }

    // Recover assets + bindings from ExportResult (not available in raw ContentPack)
    if (Array.isArray(result.assets) && result.assets.length > 0) {
      const validAssets = filterPlainObjectEntries<AssetEntry>(
        result.assets,
        'assets',
        'assets',
        imported.warnings,
        imported.fidelityReport.entries,
      );
      imported.project.assets = validAssets;
      if (isPlainObject(result.assetBindings)) {
        applyAssetBindings(imported.project, result.assetBindings as AssetBindingMap);
      }
      reasonsToRemove.add('assets-dropped');
      if (validAssets.length > 0) {
        imported.fidelityReport.entries.push({
          level: 'lossless', domain: 'assets', severity: 'info',
          message: `${validAssets.length} asset(s) recovered from export result`,
          reason: 'assets-recovered',
        });
      }
      fidelityChanged = true;
      projectMutatedAfterValidation = true;
    } else if (isPlainObject(result.assetBindings)) {
      applyAssetBindings(imported.project, result.assetBindings as AssetBindingMap);
      projectMutatedAfterValidation = true;
    }

    // Recover asset packs from ExportResult
    if (Array.isArray(result.assetPacks) && result.assetPacks.length > 0) {
      const validPacks = filterPlainObjectEntries<AssetPack>(
        result.assetPacks,
        'assetPacks',
        'packs',
        imported.warnings,
        imported.fidelityReport.entries,
      );
      imported.project.assetPacks = validPacks;
      reasonsToRemove.add('asset-packs-dropped');
      if (validPacks.length > 0) {
        imported.fidelityReport.entries.push({
          level: 'lossless', domain: 'packs', severity: 'info',
          message: `${validPacks.length} asset pack(s) recovered from export result`,
          reason: 'asset-packs-recovered',
        });
      }
      fidelityChanged = true;
      projectMutatedAfterValidation = true;
    }

    if (fidelityChanged) {
      const entries = imported.fidelityReport.entries.filter((e) => !reasonsToRemove.has(e.reason));
      imported.fidelityReport = buildFidelityReport(entries);
      imported.lossless =
        imported.fidelityReport.summary.approximated === 0 &&
        imported.fidelityReport.summary.dropped === 0;
    }

    if (projectMutatedAfterValidation) {
      const normalized = normalizeProjectShape(imported.project) ?? imported.project;
      imported.project = normalized;
      const revalidation = validateProject(imported.project);
      imported.isValid = revalidation.valid;
      imported.validationErrors = revalidation.errors;
      const nonValidationWarnings = imported.warnings.filter((w) => !w.startsWith('Validation: '));
      const validationWarnings = revalidation.valid
        ? []
        : revalidation.errors.map((err) => `Validation: ${err.path} — ${err.message}`);
      imported.warnings = [...nonValidationWarnings, ...validationWarnings];
    }

    return imported;
  } catch (err) {
    return converterFailed(err);
  }
}

/** Apply asset bindings from an ExportResult back onto a WorldProject. */
function applyAssetBindings(project: WorldProject, bindings: AssetBindingMap): void {
  if (isPlainObject(bindings.zones)) {
    for (const z of project.zones) {
      const b = safeLookup(bindings.zones, z.id);
      if (isPlainObject(b)) {
        if (typeof b.backgroundId === 'string' && b.backgroundId.length > 0) z.backgroundId = b.backgroundId;
        if (typeof b.tilesetId === 'string' && b.tilesetId.length > 0) z.tilesetId = b.tilesetId;
      }
    }
  }
  if (isPlainObject(bindings.entities)) {
    for (const e of project.entityPlacements) {
      const b = safeLookup(bindings.entities, e.entityId);
      if (isPlainObject(b)) {
        if (typeof b.portraitId === 'string' && b.portraitId.length > 0) e.portraitId = b.portraitId;
        if (typeof b.spriteId === 'string' && b.spriteId.length > 0) e.spriteId = b.spriteId;
      }
    }
  }
  if (isPlainObject(bindings.items)) {
    for (const i of project.itemPlacements) {
      const b = safeLookup(bindings.items, i.itemId);
      if (isPlainObject(b)) {
        if (typeof b.iconId === 'string' && b.iconId.length > 0) i.iconId = b.iconId;
      }
    }
  }
  if (isPlainObject(bindings.landmarks)) {
    for (const l of project.landmarks) {
      const b = safeLookup(bindings.landmarks, l.id);
      if (isPlainObject(b)) {
        if (typeof b.iconId === 'string' && b.iconId.length > 0) l.iconId = b.iconId;
      }
    }
  }
}

type ManifestLike = { engineVersion?: string; modules?: string[] };

function parseSemverTriple(version: unknown): [number, number, number] | null {
  if (typeof version !== 'string') return null;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function cmpTriple(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function classifyAgainstCurrent(
  version: unknown,
  current: string,
): 'ok' | 'missing' | 'behind' | 'ahead' | 'unknown' {
  if (version === undefined || version === '') return 'missing';
  if (typeof version !== 'string') return 'unknown';
  if (version === current) return 'ok';
  const v = parseSemverTriple(version);
  const c = parseSemverTriple(current);
  if (!v || !c) return 'unknown';
  const cmp = cmpTriple(v, c);
  if (cmp === 0) return 'ok';
  return cmp < 0 ? 'behind' : 'ahead';
}

function classifyAgainstRange(
  version: unknown,
  range: string,
): 'ok' | 'missing' | 'behind' | 'ahead' | 'unknown' {
  if (version === undefined || version === '') return 'missing';
  if (typeof version !== 'string') return 'unknown';
  if (version === range) return 'ok';
  const v = parseSemverTriple(version);
  if (!v) return 'unknown';
  const ge = />=\s*(\d+\.\d+\.\d+)/.exec(range);
  const lt = /<\s*(\d+\.\d+\.\d+)/.exec(range);
  if (!ge || !lt) return 'unknown';
  const floor = parseSemverTriple(ge[1]);
  const ceil = parseSemverTriple(lt[1]);
  if (!floor || !ceil) return 'unknown';
  if (cmpTriple(v, floor) < 0) return 'behind';
  if (cmpTriple(v, ceil) >= 0) return 'ahead';
  return 'ok';
}

/** F-64b9e73d: warn when schemaVersion / engineVersion / retired modules are off. */
function collectProvenanceNotes(
  pack: ContentPack,
  meta?: PackMetadata,
  manifest?: ManifestLike,
): { warnings: string[]; fidelity: FidelityEntry[] } {
  const warnings: string[] = [];
  const fidelity: FidelityEntry[] = [];

  const rawSchemaVersion = (pack as { schemaVersion?: unknown }).schemaVersion;
  const schemaClass = classifyAgainstCurrent(rawSchemaVersion, SCHEMA_VERSION);
  if (schemaClass !== 'ok') {
    const schemaLabel = typeof rawSchemaVersion === 'string' ? rawSchemaVersion : String(rawSchemaVersion);
    const msg = schemaClass === 'missing'
      ? `ContentPack.schemaVersion is missing — importer cannot pick a migration path (current schema is ${SCHEMA_VERSION}).`
      : schemaClass === 'behind'
        ? `ContentPack.schemaVersion '${schemaLabel}' is behind the current schema ${SCHEMA_VERSION}.`
        : schemaClass === 'ahead'
          ? `ContentPack.schemaVersion '${schemaLabel}' is unknown-ahead of the current schema ${SCHEMA_VERSION}.`
          : `ContentPack.schemaVersion '${schemaLabel}' is not a recognised semver (current schema is ${SCHEMA_VERSION}).`;
    warnings.push(msg);
    fidelity.push({
      level: 'approximated', domain: 'world', severity: 'warning',
      fieldPath: 'schemaVersion',
      message: msg,
      reason: `schema-version-${schemaClass}`,
    });
  }

  // engineVersion lives on the manifest (and packMeta). A raw ContentPack
  // has no such field — don't invent a miss when the caller didn't pass one.
  if (manifest !== undefined || meta !== undefined) {
    const rawEngineVersion = (manifest as { engineVersion?: unknown } | undefined)?.engineVersion !== undefined
      ? (manifest as { engineVersion?: unknown }).engineVersion
      : (meta as { engineVersion?: unknown } | undefined)?.engineVersion;
    const engineClass = classifyAgainstRange(rawEngineVersion, ENGINE_VERSION_RANGE);
    if (engineClass !== 'ok') {
      const labelled = rawEngineVersion === undefined || rawEngineVersion === '' ? '(missing)' : `'${String(rawEngineVersion)}'`;
      const msg = engineClass === 'missing'
        ? `engineVersion is missing — importer expected a version in ${ENGINE_VERSION_RANGE}.`
        : engineClass === 'behind'
          ? `engineVersion ${labelled} is behind the supported range ${ENGINE_VERSION_RANGE}.`
          : engineClass === 'ahead'
            ? `engineVersion ${labelled} is unknown-ahead of the supported range ${ENGINE_VERSION_RANGE}.`
            : `engineVersion ${labelled} is not a recognised version in ${ENGINE_VERSION_RANGE}.`;
      warnings.push(msg);
      fidelity.push({
        level: 'approximated', domain: 'world', severity: 'warning',
        fieldPath: 'engineVersion',
        message: msg,
        reason: `engine-version-${engineClass}`,
      });
    }
  }

  const modules = Array.isArray(manifest?.modules) ? manifest.modules : [];
  for (const id of modules) {
    if (typeof id !== 'string' || !Object.hasOwn(RETIRED_PHANTOM_MODULES, id)) continue;
    const replacement = RETIRED_PHANTOM_MODULES[id];
    const msg = replacement
      ? `Retired module '${id}' is remapped to '${replacement}' (the engine no longer registers '${id}').`
      : `Retired phantom module '${id}' has no engine counterpart and will not load.`;
    warnings.push(msg);
    fidelity.push({
      level: 'dropped', domain: 'world', severity: 'warning',
      fieldPath: 'modules',
      message: msg,
      reason: replacement ? 'retired-module-remapped' : 'retired-module-phantom',
    });
  }

  return { warnings, fidelity };
}

function converterFailed(err: unknown): ImportError {
  const message = err instanceof Error ? err.message : String(err);
  return {
    success: false,
    message: `Converter failed: ${message}. Report this as a bug.`,
    errors: [{ path: 'converter', message: `Converter failed: ${message}. Report this as a bug.` }],
  };
}

/** Import from a ContentPack (lossy — zones lose grid positions, entities lose zones). */
export function importFromContentPack(
  pack: ContentPack,
  projectName?: string,
  meta?: PackMetadata,
  manifest?: ManifestLike,
): ImportResult | ImportError {
  if (!isPlainObject(pack)) {
    const message = 'Invalid ContentPack: expected a non-null object.';
    return {
      success: false,
      message,
      errors: [{ path: 'import', message }],
    };
  }
  if (!Array.isArray(pack.entities) || !Array.isArray(pack.zones)) {
    const missing = [
      ...(!Array.isArray(pack.entities) ? ['entities'] : []),
      ...(!Array.isArray(pack.zones) ? ['zones'] : []),
    ].join(', ');
    const message = `Invalid ContentPack: expected array field(s) for ${missing}.`;
    return {
      success: false,
      message,
      errors: [{ path: 'contentPack', message }],
    };
  }

  const safeMeta = isPlainObject(meta) ? meta : undefined;
  const safeManifest = isPlainObject(manifest) ? manifest : undefined;

  const allFidelity: FidelityEntry[] = [];
  const passthroughWarnings: string[] = [];

  // F-1d5f2ce5 / F-9651beae / F-fed6e79f / F-06e3c29b: filter malformed non-object
  // entries across all 9 converted domain arrays before per-domain conversion, and
  // wrap the body in try/catch so unexpected errors still become ImportError.
  try {
    const engineZones = filterPlainObjectEntries<ZoneDefinition | ExportedZone>(
      pack.zones,
      'zones',
      'zones',
      passthroughWarnings,
      allFidelity,
    );
    const engineDistricts = filterPlainObjectEntries<ExportedDistrict>(
      pack.districts,
      'districts',
      'districts',
      passthroughWarnings,
      allFidelity,
    );
    const engineEntities = filterPlainObjectEntries<EntityBlueprint>(
      pack.entities,
      'entities',
      'entities',
      passthroughWarnings,
      allFidelity,
    );
    const filteredPlacements = Array.isArray(pack.placements)
      ? filterPlainObjectEntries<ExportedPlacement>(
          pack.placements,
          'placements',
          'entities',
          passthroughWarnings,
          allFidelity,
        )
      : undefined;
    const engineItems = filterPlainObjectEntries<ItemDefinition>(
      pack.items,
      'items',
      'items',
      passthroughWarnings,
      allFidelity,
    );
    const filteredItemPlacements = Array.isArray(pack.itemPlacements)
      ? filterPlainObjectEntries<ExportedItemPlacement>(
          pack.itemPlacements,
          'itemPlacements',
          'items',
          passthroughWarnings,
          allFidelity,
        )
      : undefined;
    const engineDialogues = filterPlainObjectEntries<EngineDialogue>(
      pack.dialogues,
      'dialogues',
      'dialogues',
      passthroughWarnings,
      allFidelity,
    );
    const engineTrees = filterPlainObjectEntries<EngineTree>(
      pack.progressionTrees,
      'progressionTrees',
      'progression',
      passthroughWarnings,
      allFidelity,
    );

    // 1. Import each domain (destructure fidelity from each converter).
    const zoneResult = importZones(engineZones);
    const zones = zoneResult.zones;
    const districtResult = importDistricts(engineDistricts);
    const districts = districtResult.districts;
    // F-5a257bc8 (swarm wave-2, headline fix): pack.placements is threaded
    // through so importEntities can restore each entity's REAL authored zoneId
    // (and spawnCondition) instead of always falling back to round-robin. See
    // importEntities's own doc comment for the per-entity fallback rule.
    const knownFactionIds = new Set<string>();
    if (Array.isArray(pack.factionPresences)) {
      for (const fp of pack.factionPresences) {
        if (isPlainObject(fp) && typeof fp.factionId === 'string' && fp.factionId.length > 0) {
          knownFactionIds.add(fp.factionId);
        }
      }
    }
    const entityResult = importEntities(
      engineEntities,
      zones.map((z) => z.id),
      filteredPlacements,
      knownFactionIds,
    );
    const entityPlacements = entityResult.placements;
    const entityWarnings = entityResult.warnings;
    const entityFidelity = entityResult.fidelity;
    const itemResult = importItems(
      engineItems,
      zones.map((z) => z.id),
      filteredItemPlacements,
    );
    const itemPlacements = itemResult.placements;
    const itemWarnings = itemResult.warnings;
    const itemFidelity = itemResult.fidelity;
    const dialogueResult = importDialogues(engineDialogues);
    const dialogues = dialogueResult.dialogues;
    const playerResult = importPlayerTemplate(pack.playerTemplate);
    const playerTemplate = playerResult.template;
    const buildResult = importBuildCatalog(pack.buildCatalog);
    const buildCatalog = buildResult.catalog;
    const treeResult = importProgressionTrees(engineTrees);
    const progressionTrees = treeResult.trees;
    const landmarks = landmarksFromPack(pack, passthroughWarnings, allFidelity);
    const lootResult = lootTablesFromPack(pack.lootTables, passthroughWarnings);
    const lootTables = lootResult.lootTables;

    // Collect all domain fidelity entries
    allFidelity.push(
      ...zoneResult.fidelity, ...districtResult.fidelity, ...entityFidelity, ...itemResult.fidelity,
      ...dialogueResult.fidelity, ...playerResult.fidelity, ...buildResult.fidelity, ...treeResult.fidelity,
      ...lootResult.fidelity,
    );

    // 2. Cross-reference districts → zones: set parentDistrictId
    for (const d of districts) {
      for (const zid of d.zoneIds) {
        const zone = zones.find((z) => z.id === zid);
        if (zone) zone.parentDistrictId = d.id;
      }
    }

    // 3. Restore typed connections from the pack channel (F-2d93b8d0). Legacy
    // packs without connections[] still reconstruct unlabeled bidirectional
    // pairs from zone.neighbors.
    const connResult = importConnections(pack.connections);
    allFidelity.push(...connResult.fidelity);
    const connections: ZoneConnection[] = connResult.connections;
    if (!connResult.fromPack) {
      // F-7c0e49af: Check mutual neighbor presence to distinguish bidirectional vs
      // one-way neighbor edges, and join keys with '\0' so zone IDs containing '|'
      // never collide.
      const neighborSets = new Map<string, Set<string>>(
        zones.map((z) => [z.id, new Set(z.neighbors)]),
      );
      const seen = new Set<string>();
      for (const zone of zones) {
        for (const nid of zone.neighbors) {
          const isMutual = neighborSets.get(nid)?.has(zone.id) === true;
          const key = isMutual
            ? (zone.id <= nid ? `${zone.id}\0${nid}` : `${nid}\0${zone.id}`)
            : `${zone.id}\0->\0${nid}`;
          if (!seen.has(key)) {
            seen.add(key);
            connections.push({ fromZoneId: zone.id, toZoneId: nid, bidirectional: isMutual });
          }
        }
      }
      if (connections.length > 0) {
        allFidelity.push({
          level: 'lossless', domain: 'world', severity: 'info',
          message: `${connections.length} connection(s) reconstructed from zone neighbor data`,
          reason: 'connections-reconstructed',
        });
      }
    }

    // 4. Compute map dimensions from auto-layout bounds (40×30 minimum floor)
    let maxX = 0, maxY = 0;
    for (const z of zones) {
      maxX = Math.max(maxX, z.gridX + z.gridWidth + 4);
      maxY = Math.max(maxY, z.gridY + z.gridHeight + 4);
    }
    maxX = Math.max(maxX, 40);
    maxY = Math.max(maxY, 30);

    // 5. Restore spawn points from the pack channel (F-0e432e10). Legacy packs
    // without spawnPoints[] still synthesize a single imported-spawn on zones[0].
    const spawnResult = importSpawnPoints(pack.spawnPoints);
    allFidelity.push(...spawnResult.fidelity);
    let spawnPoints = spawnResult.spawnPoints;
    if (!spawnResult.fromPack) {
      if (zones.length === 0) {
        allFidelity.push({
          level: 'dropped', domain: 'zones', severity: 'warning',
          message: 'No zones found — cannot create spawn point. The imported world will have no navigable areas.',
          reason: 'no-zones-no-spawn',
        });
      }
      const spawnZone = zones[0];
      const spawnPointId = (playerTemplate?.spawnPointId && playerTemplate.spawnPointId !== '') ? playerTemplate.spawnPointId : 'imported-spawn';
      spawnPoints = spawnZone ? [{
        id: spawnPointId,
        zoneId: spawnZone.id,
        gridX: spawnZone.gridX + 1,
        gridY: spawnZone.gridY + 1,
        isDefault: true,
      }] : [];
    }

    // Update player template spawnPointId if it was created fresh (check empty string too)
    if (playerTemplate && (!playerTemplate.spawnPointId || playerTemplate.spawnPointId === '') && spawnPoints.length > 0) {
      playerTemplate.spawnPointId = spawnPoints[0].id;
    }

    // 6. Recover metadata from PackMetadata if available
    // EB-015 / F-fed6e79f: Guard Array.isArray on meta.genres and meta.tones so
    // non-array strings do not character-index or throw TypeError on .map().
    // F-d0f3a1ed: reverse maps go through safeLookup so a prototype-name key
    // ('__proto__' / 'constructor' / 'toString') misses instead of resolving to
    // Object.prototype / Object / Function.
    const rawGenre = Array.isArray(safeMeta?.genres) ? safeMeta.genres[0] : undefined;
    const authoredGenre = typeof rawGenre === 'string' && rawGenre.length > 0 ? rawGenre : undefined;
    const genre = authoredGenre
      ? (safeLookup(REVERSE_GENRE, authoredGenre) ?? authoredGenre)
      : 'fantasy';
    const rawTones = Array.isArray(safeMeta?.tones)
      ? safeMeta.tones.filter((t) => t !== null && t !== undefined).map(String).filter((t) => t.length > 0)
      : [];
    const tones = rawTones.length > 0 ? rawTones : ['atmospheric'];
    const authoredDifficulty = typeof safeMeta?.difficulty === 'string' && safeMeta.difficulty.length > 0
      ? safeMeta.difficulty
      : undefined;
    const difficulty = authoredDifficulty
      ? (safeLookup(REVERSE_DIFFICULTY, authoredDifficulty) ?? 'intermediate')
      : 'intermediate';
    const narratorTone = typeof safeMeta?.narratorTone === 'string' ? safeMeta.narratorTone : '';
    const resolvedName = typeof projectName === 'string' ? projectName : 'Imported World';
    const resolvedDescription = typeof safeMeta?.description === 'string'
      ? safeMeta.description
      : 'Imported from engine content pack.';

    // 7. Build the WorldProject (filtering non-plain-object items from raw pass-through arrays)
    const rawProject: WorldProject = {
      id: `imported-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: resolvedName,
      description: resolvedDescription,
      version: '0.1.0',
      genre,
      tones,
      difficulty,
      narratorTone,

      map: { id: 'map-1', name: resolvedName, description: '', gridWidth: maxX, gridHeight: maxY, tileSize: 32 },
      zones,
      connections,
      districts,
      landmarks,

      factionPresences: filterPlainObjectEntries<FactionPresence>(pack.factionPresences, 'factionPresences', 'world', passthroughWarnings, allFidelity),
      pressureHotspots: filterPlainObjectEntries<PressureHotspot>(pack.pressureHotspots, 'pressureHotspots', 'world', passthroughWarnings, allFidelity),
      dialogues,

      playerTemplate,
      buildCatalog,
      progressionTrees,

      entityPlacements,
      itemPlacements,
      encounterAnchors: encounterAnchorsFromPack(pack, passthroughWarnings, allFidelity),
      spawnPoints,
      craftingStations: filterPlainObjectEntries<CraftingStation>(pack.craftingStations, 'craftingStations', 'world', passthroughWarnings, allFidelity),
      marketNodes: filterPlainObjectEntries<MarketNode>(pack.marketNodes, 'marketNodes', 'world', passthroughWarnings, allFidelity),
      hazardDefinitions: filterPlainObjectEntries<HazardDefinition>(pack.hazardDefinitions, 'hazardDefinitions', 'world', passthroughWarnings, allFidelity),
      lootTables,
      strata: filterPlainObjectEntries<Stratum>(pack.strata, 'strata', 'world', passthroughWarnings, allFidelity),
      stratumLinks: filterPlainObjectEntries<StratumLink>(pack.stratumLinks, 'stratumLinks', 'world', passthroughWarnings, allFidelity),
      transitions: filterPlainObjectEntries<TransitionEntity>(pack.transitions, 'transitions', 'world', passthroughWarnings, allFidelity),
      buildings: filterPlainObjectEntries<Building>(pack.buildings, 'buildings', 'world', passthroughWarnings, allFidelity),
      hubs: filterPlainObjectEntries<Hub>(pack.hubs, 'hubs', 'world', passthroughWarnings, allFidelity),
      strongholds: filterPlainObjectEntries<Stronghold>(pack.strongholds, 'strongholds', 'world', passthroughWarnings, allFidelity),

      tilesets: [],
      tileLayers: [],
      props: [],
      propPlacements: [],
      ambientLayers: [],
      assets: [],
      assetPacks: [],
    };

    // 7b. Infer and apply mode if not set
    if (!rawProject.mode) {
      const inferred = inferMode(rawProject);
      rawProject.mode = inferred;
      allFidelity.push({
        level: 'approximated', domain: 'world', severity: 'info',
        message: `Authoring mode inferred as '${inferred}' from project content`,
        reason: 'mode-inferred',
      });
    }

    // 8. Add structural fidelity entries
    allFidelity.push({
      level: 'dropped', domain: 'world', severity: 'warning',
      message: 'Visual layers not imported (tilesets, props, ambient)',
      reason: 'visual-layers-dropped',
    });
    allFidelity.push({
      level: 'dropped', domain: 'assets', severity: 'warning',
      message: 'Asset manifest not available in ContentPack format',
      reason: 'assets-dropped',
    });
    allFidelity.push({
      level: 'dropped', domain: 'packs', severity: 'warning',
      message: 'Asset packs not available in ContentPack format',
      reason: 'asset-packs-dropped',
    });

    // F-64b9e73d: consult schemaVersion / engineVersion / retired modules instead
    // of stamping the pack with the same mapping regardless of provenance.
    const provenance = collectProvenanceNotes(pack, safeMeta, safeManifest);
    allFidelity.push(...provenance.fidelity);

    // 9. Build fidelity report
    const fidelityReport = buildFidelityReport(allFidelity);

    // 10. Derive backwards-compatible warnings from fidelity + entity/item warnings
    const warnings: string[] = [...entityWarnings, ...itemWarnings, ...passthroughWarnings, ...provenance.warnings];
    if (zones.length > 0) warnings.push('Zone grid positions auto-generated (original layout unknown)');
    const roundRobinFallbackCount = entityFidelity.filter(
      (f) => f.domain === 'entities' && f.reason === 'zone-placement-round-robin',
    ).length;
    if (roundRobinFallbackCount > 0) {
      warnings.push(
        roundRobinFallbackCount === entityPlacements.length
          ? 'Entity zone placements reconstructed (original zones unknown) — this pack has no placements[] data.'
          : `Entity zone placements reconstructed for ${roundRobinFallbackCount} of ${entityPlacements.length} entities (original zone unknown for these; the rest were restored from the pack's placements[] data).`,
      );
    }
    const itemFallbackCount = itemFidelity.filter(
      (f) => f.domain === 'items' && f.reason === 'zone-placement-first-zone',
    ).length;
    if (itemFallbackCount > 0) {
      warnings.push(
        itemFallbackCount === itemPlacements.length
          ? 'Item zone placements reconstructed (original zones unknown) — this pack has no itemPlacements[] data.'
          : `Item zone placements reconstructed for ${itemFallbackCount} of ${itemPlacements.length} items (original zone unknown for these; the rest were restored from the pack's itemPlacements[] data).`,
      );
    }
    warnings.push('Visual layers not imported (tilesets, props, ambient)');

    // 11. Normalize structural shape, validate, and surface any remaining issues
    const project = normalizeProjectShape(rawProject) ?? rawProject;
    const validation = validateProject(project);
    if (!validation.valid) {
      for (const err of validation.errors) {
        warnings.push(`Validation: ${err.path} — ${err.message}`);
      }
    }

    const lossless = fidelityReport.summary.approximated === 0 && fidelityReport.summary.dropped === 0;

    return {
      success: true,
      project,
      format: 'content-pack',
      warnings,
      lossless,
      fidelityReport,
      isValid: validation.valid,
      validationErrors: validation.errors,
    };
  } catch (err) {
    return converterFailed(err);
  }
}

function landmarksFromPack(
  pack: ContentPack,
  warnings: string[],
  fidelity: FidelityEntry[],
): Landmark[] {
  const raw = filterPlainObjectEntries<Record<string, unknown>>(
    pack.landmarks,
    'landmarks',
    'world',
    warnings,
    fidelity,
  );
  return raw.map((l) => ({
    id: typeof l.id === 'string' ? l.id : l.id !== undefined && l.id !== null ? String(l.id) : '',
    name: typeof l.name === 'string' ? l.name : l.name !== undefined && l.name !== null ? String(l.name) : '',
    zoneId: typeof l.zoneId === 'string' ? l.zoneId : l.zoneId !== undefined && l.zoneId !== null ? String(l.zoneId) : '',
    gridX: typeof l.gridX === 'number' && Number.isFinite(l.gridX) ? l.gridX : 0,
    gridY: typeof l.gridY === 'number' && Number.isFinite(l.gridY) ? l.gridY : 0,
    tags: Array.isArray(l.tags) ? l.tags.filter((t): t is string => typeof t === 'string') : [],
    interactionType: (typeof l.interactionType === 'string'
      ? l.interactionType
      : l.interactionType !== undefined && l.interactionType !== null
        ? String(l.interactionType)
        : '') as Landmark['interactionType'],
    ...(typeof l.description === 'string' ? { description: l.description } : {}),
  }));
}

function encounterAnchorsFromPack(
  pack: ContentPack,
  warnings: string[],
  fidelity: FidelityEntry[],
): EncounterAnchor[] {
  const raw = filterPlainObjectEntries<EncounterAnchor>(
    pack.encounterAnchors,
    'encounterAnchors',
    'world',
    warnings,
    fidelity,
  );
  // F-7c0e49af: Reverse `worldforge-type:<original>` tags stamped by convertEncounterAnchors
  // and strip the synthetic tag so export -> import round-trips preserve authored encounter types.
  return raw.map((ea) => {
    const rawTags = Array.isArray(ea.tags) ? ea.tags.filter((t): t is string => typeof t === 'string') : [];
    let encounterType = typeof ea.encounterType === 'string' ? ea.encounterType : '';
    let matchedOriginTag: string | undefined;
    for (const t of rawTags) {
      if (t.startsWith('worldforge-type:')) {
        const candidate = t.slice('worldforge-type:'.length);
        if (
          Object.hasOwn(AI_RPG_ENCOUNTER_TYPE_MAP, candidate) &&
          (!encounterType || encounterType === AI_RPG_ENCOUNTER_TYPE_MAP[candidate])
        ) {
          encounterType = candidate;
          matchedOriginTag = t;
          break;
        }
      }
    }
    return {
      ...ea,
      encounterType,
      enemyIds: Array.isArray(ea.enemyIds) ? ea.enemyIds.filter((id): id is string => typeof id === 'string') : [],
      tags: matchedOriginTag ? rawTags.filter((t) => t !== matchedOriginTag) : rawTags,
    };
  });
}

function lootTablesFromPack(
  tables: ContentPack['lootTables'] | undefined,
  warnings: string[] = [],
): { lootTables: LootTable[]; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (!Array.isArray(tables)) {
    return { lootTables: [], fidelity };
  }
  const validTables = filterPlainObjectEntries<ExportedLootTable>(
    tables,
    'lootTables',
    'world',
    warnings,
    fidelity,
  );
  const lootTables: LootTable[] = validTables.map((table, tableIdx) => {
    const tableId = typeof table.id === 'string' ? table.id : table.id !== undefined && table.id !== null ? String(table.id) : '';
    const rawRolls = table.rolls as unknown;
    const hasValidRolls = typeof rawRolls === 'number' && Number.isFinite(rawRolls);
    if (rawRolls !== undefined && rawRolls !== null && !hasValidRolls) {
      fidelity.push({
        level: 'dropped',
        domain: 'world',
        severity: 'warning',
        entityId: tableId,
        fieldPath: `lootTables.${tableId || tableIdx}.rolls`,
        message: `Loot table '${tableId}' has non-finite or non-numeric rolls (${String(rawRolls)}) — dropped on import.`,
        reason: 'loot-table-rolls-dropped',
      });
    }
    const validEntries = filterPlainObjectEntries<ExportedLootEntry>(
      table.entries,
      `lootTables.${tableId || tableIdx}.entries`,
      'world',
      warnings,
      fidelity,
    );
    return {
      id: tableId,
      ...(hasValidRolls ? { rolls: rawRolls } : {}),
      entries: validEntries.map((entry, idx) => {
        const entryItemId = typeof entry.itemId === 'string' ? entry.itemId : entry.itemId !== undefined && entry.itemId !== null ? String(entry.itemId) : '';
        const rawWeight = entry.weight as unknown;
        const hasValidWeight = typeof rawWeight === 'number' && Number.isFinite(rawWeight);
        const entryWeight = hasValidWeight ? rawWeight : 1;
        if (!hasValidWeight) {
          fidelity.push({
            level: 'approximated',
            domain: 'world',
            severity: 'warning',
            entityId: tableId,
            fieldPath: `lootTables.${tableId || tableIdx}.entries[${idx}].weight`,
            message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') has malformed or non-finite weight (${String(rawWeight)}) — defaulted to 1.`,
            reason: 'loot-entry-weight-defaulted',
          });
        }
        let condition: string | undefined;
        const rawCond = entry.condition as unknown;
        if (rawCond !== undefined && rawCond !== null && rawCond !== '') {
          if (typeof rawCond === 'string') {
            const trimmed = rawCond.trim();
            if (trimmed.length > 0 && validateSpawnCondition(trimmed) === null) {
              condition = trimmed;
            } else {
              fidelity.push({
                level: 'approximated',
                domain: 'world',
                severity: 'warning',
                entityId: tableId,
                fieldPath: `lootTables.${tableId}.entries[${idx}].condition`,
                message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') has invalid raw SpawnCondition '${rawCond}' — dropped on import.`,
                reason: 'loot-entry-condition-not-expressible-in-grammar',
              });
            }
          } else if (isPlainObject(rawCond)) {
            const decompiled = formatConditionSpec(rawCond as { type?: unknown; params?: unknown });
            if (typeof decompiled === 'string' && decompiled.length > 0) {
              condition = decompiled;
            } else {
              const typeLabel = 'type' in rawCond ? String(rawCond.type) : String(rawCond);
              fidelity.push({
                level: 'approximated',
                domain: 'world',
                severity: 'warning',
                entityId: tableId,
                fieldPath: `lootTables.${tableId}.entries[${idx}].condition`,
                message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') condition (type '${typeLabel}') could not be decompiled back into SpawnCondition grammar — dropped on import.`,
                reason: 'loot-entry-condition-not-expressible-in-grammar',
              });
            }
          } else {
            fidelity.push({
              level: 'approximated',
              domain: 'world',
              severity: 'warning',
              entityId: tableId,
              fieldPath: `lootTables.${tableId}.entries[${idx}].condition`,
              message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') condition (type '${String(rawCond)}') could not be decompiled back into SpawnCondition grammar — dropped on import.`,
              reason: 'loot-entry-condition-not-expressible-in-grammar',
            });
          }
        }
        const rawQtyField = entry.quantity as unknown;
        const rawQty = isPlainObject(rawQtyField) ? rawQtyField : undefined;
        const hasValidQty =
          rawQty !== undefined &&
          typeof rawQty.min === 'number' &&
          Number.isFinite(rawQty.min) &&
          typeof rawQty.max === 'number' &&
          Number.isFinite(rawQty.max);
        if (rawQtyField !== undefined && rawQtyField !== null && !hasValidQty) {
          fidelity.push({
            level: 'approximated',
            domain: 'world',
            severity: 'warning',
            entityId: tableId,
            fieldPath: `lootTables.${tableId || tableIdx}.entries[${idx}].quantity`,
            message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') has malformed or non-finite quantity (${JSON.stringify(rawQtyField)}) — dropped on import.`,
            reason: 'loot-entry-quantity-dropped',
          });
        }
        const rawRarity = entry.rarity as unknown;
        const hasValidRarity = typeof rawRarity === 'string' && VALID_ITEM_RARITIES.has(rawRarity as ItemRarity);
        if (rawRarity !== undefined && rawRarity !== null && !hasValidRarity) {
          fidelity.push({
            level: 'dropped',
            domain: 'world',
            severity: 'warning',
            entityId: tableId,
            fieldPath: `lootTables.${tableId || tableIdx}.entries[${idx}].rarity`,
            message: `Loot table '${tableId}' entry ${idx} (item '${entryItemId}') has invalid rarity '${String(rawRarity)}' — dropped on import.`,
            reason: 'invalid-item-rarity-dropped',
          });
        }
        return {
          itemId: entryItemId,
          weight: entryWeight,
          ...(hasValidQty && rawQty
            ? { quantity: { min: rawQty.min as number, max: rawQty.max as number } }
            : {}),
          ...(condition !== undefined ? { condition } : {}),
          ...(hasValidRarity ? { rarity: rawRarity as ItemRarity } : {}),
        };
      }),
      ...(Array.isArray(table.tags) ? { tags: table.tags.filter((t): t is string => typeof t === 'string') } : {}),
    };
  });
  return { lootTables, fidelity };
}
