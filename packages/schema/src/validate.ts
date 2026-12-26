// validate.ts — WorldProject validation

import type { WorldProject } from './project.js';
import {
  WORLD_PROJECT_OPTIONAL_ARRAY_FIELDS,
  WORLD_PROJECT_REQUIRED_ARRAY_FIELDS,
} from './project.js';
import type {
  ConnectionKind, TransitionEntityType, Interactable, Landmark,
  PhysicsMode, GravityDirection,
} from './spatial.js';
import type { AssetKind } from './assets.js';
import type { EntityRole, ItemSlot, ItemRarity } from './entities.js';
import type { AmbientLayer } from './visual.js';
import { validateSpawnCondition } from './spawn-condition.js';
import { AUTHORING_MODES, isValidMode } from './authoring-mode.js';
import { PRESENTATION_FACINGS, PRESENTATION_VIEWS } from './presentation.js';
import { AI_RPG_ENCOUNTER_ANCHOR_TYPES } from './ai-rpg-encounter-types.js';
import { backfillOmittedRequiredArrays } from './project-shape.js';
import { safeDisplay } from './safe-display.js';

function formatEncounterTypeExamples(types: readonly string[]): string {
  const quoted = types.map((t) => `"${t}"`);
  if (quoted.length <= 1) return quoted[0] ?? '';
  if (quoted.length === 2) return `${quoted[0]} or ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')}, or ${quoted[quoted.length - 1]}`;
}

export type ValidationError = {
  path: string;
  message: string;
};

export type ValidationResult = {
  valid: boolean;
  errors: ValidationError[];
  /** Number of validation errors. Always emitted by validateProject(). */
  errorCount: number;
  /**
   * Deprecated alias of {@link errorCount}. Historically assigned
   * `errors.length` (not an advisory count). Kept so existing callers that
   * match `warningCount` continue to work; new code should read errorCount.
   */
  warningCount: number;
  /**
   * Schema version that produced this result. Always emitted.
   *
   * SCH-B-001 (v4.4): downstream tooling (export-ai-rpg, export-unreal, editor
   * migration helpers) needs to know which schema generation validated a given
   * project so that cross-version imports can fall back to migration paths.
   * Missing this field would force callers to guess, so it is always emitted.
   *
   * This is the *producing validator* version. Authored documents carry their
   * own optional `WorldProject.schemaVersion` (generation that wrote the JSON).
   * Exporters should read `project.schemaVersion` first and this field second.
   */
  schemaVersion: string;
  /**
   * Extra diagnostic lines. Populated when {@link ValidateOptions.verbose} is
   * true; omitted otherwise so the default result shape stays compact.
   */
  diagnostics?: string[];
};

/**
 * The stable schema major+minor+patch this package ships. Update in lockstep
 * with the workspace root package.json when cutting a release.
 *
 * SCH-B-001: Exposed as a public export so downstream tools (editor, exporters,
 * future migration CLI) can read it programmatically instead of parsing the
 * package.json. `validateProject()` also stamps this value into every
 * ValidationResult so error logs carry the producing schema version.
 */
export const SCHEMA_VERSION = '5.4.0';

/**
 * Stamp `SCHEMA_VERSION` onto a WorldProject when missing or blank, and
 * backfill omitted required arrays (craftingStations, tilesets, …) added after
 * v4.0. Present-but-wrong types are left untouched so validateProject still
 * reports them. create-empty / editor save / export CLIs should call this
 * (or normalizeProjectShape) before validateProject so a legally authored
 * v4.0 JSON is structurally valid under v4.x.
 *
 * validateProject itself does not mutate the document; it records the
 * producing schema on ValidationResult.
 */
export function stampProjectSchemaVersion(project: WorldProject): WorldProject {
  if (!isPlainObjectValue(project)) return project;
  const filled = backfillOmittedRequiredArrays(project);
  if (typeof filled.schemaVersion === 'string' && filled.schemaVersion.trim().length > 0) {
    return filled;
  }
  return { ...filled, schemaVersion: SCHEMA_VERSION };
}

/** Options for validateProject. */
export interface ValidateOptions {
  /**
   * When true, attach a `diagnostics` array of `"path: message"` lines so
   * editor integrations can show inline detail without reshaping `errors`.
   */
  verbose?: boolean;
}

/**
 * Closed-union lookup set. Derived from Record<Union, true> so a missing union
 * member is a compile error; `.has()` accepts string so JSON importers can
 * refuse-to-guess without a cast.
 */
export type ClosedUnionSet<T extends string> = ReadonlySet<T> & { has(value: string): boolean };

function closedUnionSet<T extends string>(lookup: Record<T, true>): ClosedUnionSet<T> {
  return new Set(Object.keys(lookup) as T[]) as ClosedUnionSet<T>;
}

/**
 * All valid connection kinds — the set is DERIVED from a Record<ConnectionKind, true>
 * lookup so it can never drift from the ConnectionKind union in spatial.ts.
 *
 * SCH-A-002: Adding a new ConnectionKind now produces a compile-time error on the
 * lookup object (missing key) rather than silently allowing invalid kinds through.
 * The set is computed from Object.keys() so it automatically gains the new kind
 * once the lookup is updated — no second manual edit needed.
 */
const VALID_CONNECTION_KINDS_LOOKUP: Record<ConnectionKind, true> = {
  passage: true, door: true, stairs: true, road: true, portal: true,
  secret: true, hazard: true, channel: true, route: true, docking: true,
  warp: true, trail: true,
};
export const VALID_CONNECTION_KINDS: ClosedUnionSet<ConnectionKind> =
  closedUnionSet(VALID_CONNECTION_KINDS_LOOKUP);
const VALID_CONNECTION_KINDS_ARRAY: ReadonlyArray<ConnectionKind> = [...VALID_CONNECTION_KINDS];

// Bidirectional compile-time exhaustiveness: this assignment fails to type-check
// if VALID_CONNECTION_KINDS_ARRAY ever loses coverage of a ConnectionKind, so the
// derived array + lookup stay strictly locked to the union.
const _assertConnectionKindCoverage: ConnectionKind =
  VALID_CONNECTION_KINDS_ARRAY[0] as ConnectionKind;
void _assertConnectionKindCoverage;

/**
 * All valid asset kinds — derived from a Record<AssetKind, true> lookup.
 *
 * SCH-A-001: Same pattern as VALID_CONNECTION_KINDS above. Adding a new AssetKind
 * in assets.ts forces a compile-time error on this lookup (missing key). The
 * set is derived via Object.keys() so it cannot silently drift from the union.
 */
const VALID_ASSET_KINDS_LOOKUP: Record<AssetKind, true> = {
  portrait: true, sprite: true, background: true, icon: true, tileset: true,
};
export const VALID_ASSET_KINDS: ClosedUnionSet<AssetKind> = closedUnionSet(VALID_ASSET_KINDS_LOOKUP);
const VALID_ASSET_KINDS_ARRAY: ReadonlyArray<AssetKind> = [...VALID_ASSET_KINDS];

const _assertAssetKindCoverage: AssetKind = VALID_ASSET_KINDS_ARRAY[0] as AssetKind;
void _assertAssetKindCoverage;

const VALID_TRANSITION_TYPES_LOOKUP: Record<TransitionEntityType, true> = {
  elevator: true, warp: true, transporter: true, 'cargo-lift': true, stairwell: true,
};
export const VALID_TRANSITION_TYPES: ClosedUnionSet<TransitionEntityType> =
  closedUnionSet(VALID_TRANSITION_TYPES_LOOKUP);

const VALID_PHYSICS_MODES_LOOKUP: Record<PhysicsMode, true> = {
  normal: true, platformer: true, 'zero-g': true, aquatic: true,
};
export const VALID_PHYSICS_MODES: ClosedUnionSet<PhysicsMode> =
  closedUnionSet(VALID_PHYSICS_MODES_LOOKUP);

const VALID_GRAVITY_DIRECTIONS_LOOKUP: Record<GravityDirection, true> = {
  down: true, up: true, none: true,
};
export const VALID_GRAVITY_DIRECTIONS: ClosedUnionSet<GravityDirection> =
  closedUnionSet(VALID_GRAVITY_DIRECTIONS_LOOKUP);

type InteractableType = Interactable['type'];
type LandmarkInteractionType = Landmark['interactionType'];
type AmbientLayerType = AmbientLayer['type'];

const VALID_ENTITY_ROLES_LOOKUP: Record<EntityRole, true> = {
  npc: true, enemy: true, merchant: true, 'quest-giver': true, companion: true, boss: true,
};
export const VALID_ENTITY_ROLES: ClosedUnionSet<EntityRole> = closedUnionSet(VALID_ENTITY_ROLES_LOOKUP);

const VALID_ITEM_SLOTS_LOOKUP: Record<ItemSlot, true> = {
  weapon: true, armor: true, trinket: true, tool: true, accessory: true, consumable: true,
};
export const VALID_ITEM_SLOTS: ClosedUnionSet<ItemSlot> = closedUnionSet(VALID_ITEM_SLOTS_LOOKUP);

const VALID_ITEM_RARITIES_LOOKUP: Record<ItemRarity, true> = {
  common: true, uncommon: true, rare: true, legendary: true,
};
export const VALID_ITEM_RARITIES: ClosedUnionSet<ItemRarity> = closedUnionSet(VALID_ITEM_RARITIES_LOOKUP);

const VALID_INTERACTABLE_TYPES_LOOKUP: Record<InteractableType, true> = {
  inspect: true, use: true, enter: true, talk: true, none: true,
};
export const VALID_INTERACTABLE_TYPES: ClosedUnionSet<InteractableType> =
  closedUnionSet(VALID_INTERACTABLE_TYPES_LOOKUP);

const VALID_LANDMARK_INTERACTION_TYPES_LOOKUP: Record<LandmarkInteractionType, true> = {
  inspect: true, use: true, enter: true, talk: true, none: true,
};
export const VALID_LANDMARK_INTERACTION_TYPES: ClosedUnionSet<LandmarkInteractionType> =
  closedUnionSet(VALID_LANDMARK_INTERACTION_TYPES_LOOKUP);

const VALID_AMBIENT_LAYER_TYPES_LOOKUP: Record<AmbientLayerType, true> = {
  fog: true, rain: true, dust: true, glow: true, shadow: true, custom: true,
};
export const VALID_AMBIENT_LAYER_TYPES: ClosedUnionSet<AmbientLayerType> =
  closedUnionSet(VALID_AMBIENT_LAYER_TYPES_LOOKUP);

const DISTRICT_METRIC_KEYS = ['commerce', 'morale', 'safety', 'stability'] as const;

/** Semver pattern for pack version validation (x.y.z). */
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;

function expectedArrayMessage(field: string, value: unknown): string {
  if (value === undefined) {
    return `Expected "${field}" to be an array but got undefined. Initialize "${field}" to [] (or run stampProjectSchemaVersion() or normalizeProjectShape() to backfill omitted v4.x arrays).`;
  }
  return `Expected "${field}" to be an array but got ${describeValue(value)}. Provide an array (e.g. []); the project file may be corrupted or truncated.`;
}

/** Guard a required nested array: report and skip iteration instead of throwing. */
function isArrayOrReport(value: unknown, path: string, errors: ValidationError[]): boolean {
  if (Array.isArray(value)) return true;
  errors.push({ path, message: expectedArrayMessage(path, value) });
  return false;
}

/** True when value is a string with at least one non-whitespace character. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Empty/whitespace vs wrong-type copy for isNonEmptyString failures. */
function nonEmptyStringIssue(subject: string, field: string, value: unknown): string {
  if (typeof value !== 'string') {
    return `${subject} ${field} must be a non-empty string (got ${describeValue(value)})`;
  }
  return `${subject} has empty ${field}`;
}

/**
 * Validate a required primary ID on a collection item before dedup insertion.
 * Returns the ID string when valid, or null after pushing a ValidationError.
 */
function requireEntityId(
  id: unknown,
  collection: string,
  index: number,
  subject: string,
  idField: string,
  errors: ValidationError[],
): string | null {
  if (!isNonEmptyString(id)) {
    errors.push({
      path: `${collection}[${index}].${idField}`,
      message: nonEmptyStringIssue(`${subject} at ${collection}[${index}]`, idField, id),
    });
    return null;
  }
  return id;
}

/** Safe JSON representation for structured presentation error messages. */
function safeJson(value: unknown): string {
  try {
    const out = JSON.stringify(value);
    if (typeof out === 'string') return out;
  } catch {
    // Fall back to safeDisplay for circular objects or throwing toJSON.
  }
  return safeDisplay(value);
}

/** Author-facing locator: from/to pair plus optional label. */
function connectionLocator(c: { fromZoneId: unknown; toZoneId: unknown; label?: unknown }): string {
  const labelPart = typeof c.label === 'string' && c.label.trim().length > 0 ? ` (label "${c.label}")` : '';
  return `Connection from "${safeDisplay(c.fromZoneId)}" to "${safeDisplay(c.toZoneId)}"${labelPart}`;
}

/** Present-and-not-an-array is an error; omitted stays valid (caller skips). */
function isOptionalArrayOrReport(value: unknown, path: string, errors: ValidationError[]): boolean {
  if (value === undefined) return false;
  return isArrayOrReport(value, path, errors);
}

function finishResult(
  errors: ValidationError[],
  verbose: boolean,
): ValidationResult {
  const errorCount = errors.length;
  const result: ValidationResult = {
    valid: errorCount === 0,
    errors,
    errorCount,
    warningCount: errorCount,
    schemaVersion: SCHEMA_VERSION,
  };
  if (verbose) {
    result.diagnostics = errors.map((e) => `${e.path}: ${e.message}`);
  }
  return result;
}

function isPlainObjectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function filterPlainObjects<T>(items: readonly T[], path: string, errors: ValidationError[]): T[] {
  const valid: T[] = [];
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    if (!isPlainObjectValue(item)) {
      errors.push({
        path: `${path}[${i}]`,
        message: `Expected "${path}[${i}]" to be an object but got ${describeValue(item)}.`,
      });
    } else {
      valid.push(item as T);
    }
  }
  return valid;
}

/** A cell / tile pair: exactly two finite numbers. */
function isNumberPair(value: unknown): boolean {
  return Array.isArray(value)
    && value.length === 2
    && value.every((n) => typeof n === 'number' && Number.isFinite(n));
}

/**
 * Structural guard for `WorldProject.presentation`. Absent ⇒ zero errors: most
 * worlds have no presentation block and must not be penalised for it. Present
 * ⇒ it has to actually be one.
 */
function validatePresentationShape(value: unknown, errors: ValidationError[]): void {
  if (!isPlainObjectValue(value)) {
    errors.push({
      path: 'presentation',
      message: `Expected "presentation" to be an object when present but got ${describeValue(value)}.`,
    });
    return;
  }

  const views = [...PRESENTATION_VIEWS] as readonly string[];
  if (typeof value.view !== 'string' || !views.includes(value.view)) {
    errors.push({
      path: 'presentation.view',
      message: `Presentation view ${safeJson(value.view)} is not a supported view (expected one of: ${views.join(', ')}).`,
    });
  }

  if (!isNumberPair(value.tile) || (value.tile as number[]).some((n) => n <= 0)) {
    errors.push({
      path: 'presentation.tile',
      message: 'Presentation tile must be a 2-tuple of positive numbers, e.g. [256, 128].',
    });
  }

  if (typeof value.span !== 'number' || !Number.isInteger(value.span) || value.span <= 0) {
    errors.push({
      path: 'presentation.span',
      message: `Presentation span (${safeJson(value.span)}) must be a positive integer.`,
    });
  }

  if (!isPlainObjectValue(value.zoneCells)) {
    errors.push({
      path: 'presentation.zoneCells',
      message: `Expected "presentation.zoneCells" to be an object of zone id -> [x, y] but got ${describeValue(value.zoneCells)}.`,
    });
  } else {
    for (const [zoneId, cell] of Object.entries(value.zoneCells)) {
      if (!isNumberPair(cell)) {
        errors.push({
          path: `presentation.zoneCells.${zoneId}`,
          message: `Presentation anchor for zone "${zoneId}" must be a 2-tuple of numbers, e.g. [2, 2].`,
        });
      }
    }
  }

  if (value.floor !== undefined) {
    if (!isPlainObjectValue(value.floor)) {
      errors.push({
        path: 'presentation.floor',
        message: `Expected "presentation.floor" to be an object of zone id -> floor plate id when present but got ${describeValue(value.floor)}.`,
      });
    } else {
      for (const [zoneId, floorId] of Object.entries(value.floor)) {
        if (!isNonEmptyString(floorId)) {
          errors.push({
            path: `presentation.floor.${zoneId}`,
            message: `Presentation floor for zone "${zoneId}" must be a non-empty string.`,
          });
        }
      }
    }
  }

  if (!Array.isArray(value.occupancy)) {
    errors.push({
      path: 'presentation.occupancy',
      message: `Expected "presentation.occupancy" to be an array but got ${describeValue(value.occupancy)}.`,
    });
    return;
  }

  const facings = [...PRESENTATION_FACINGS] as readonly string[];
  for (let i = 0; i < value.occupancy.length; i++) {
    const row: unknown = value.occupancy[i];
    if (!isPlainObjectValue(row)) {
      errors.push({
        path: `presentation.occupancy[${i}]`,
        message: `Expected occupancy row ${i} to be an object but got ${describeValue(row)}.`,
      });
      continue;
    }
    for (const field of ['id', 'character', 'zone'] as const) {
      if (typeof row[field] !== 'string' || row[field] === '') {
        errors.push({
          path: `presentation.occupancy[${i}].${field}`,
          message: `Occupancy row ${i} must carry a non-empty string "${field}".`,
        });
      }
    }
    if (!isNumberPair(row.cell)) {
      errors.push({
        path: `presentation.occupancy[${i}].cell`,
        message: `Occupancy row ${i} cell must be a 2-tuple of numbers, e.g. [4, 4].`,
      });
    }
    if (typeof row.facing !== 'string' || !facings.includes(row.facing)) {
      errors.push({
        path: `presentation.occupancy[${i}].facing`,
        message: `Occupancy row ${i} facing ${safeJson(row.facing)} is not a supported facing (expected one of: ${facings.join(', ')}).`,
      });
    }
  }
}

export function validateProject(project: WorldProject, options?: ValidateOptions): ValidationResult {
  const errors: ValidationError[] = [];
  const verbose = options?.verbose ?? false;

  if (!isPlainObjectValue(project)) {
    errors.push({
      path: 'project',
      message: `Expected project to be an object but got ${describeValue(project)}.`,
    });
    return finishResult(errors, verbose);
  }

  // Structural guards: ensure top-level array fields exist and are arrays.
  // Corrupted/truncated JSON imports may have undefined or wrong types here.
  // Field lists live on WorldProject so they cannot drift from createEmptyProject
  // / normalizeProjectShape / stampProjectSchemaVersion. Omitted required arrays
  // still fail here — call stampProjectSchemaVersion (or normalizeProjectShape)
  // first so a v4.0 JSON missing post-v4.0 arrays becomes valid.
  for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
    const value = project[field];
    if (!Array.isArray(value)) {
      errors.push({
        path: field,
        message: expectedArrayMessage(field, value),
      });
    }
  }

  // Optional WorldProject arrays cannot join the required list — a legacy project
  // that omits them is valid. Present-but-not-an-array (including null) is an
  // error; undefined stays valid. Town arrays (F-4b9345d3) plus leftover
  // loot/transitions/strata/hazardDefinitions (F-7282f981).
  for (const field of WORLD_PROJECT_OPTIONAL_ARRAY_FIELDS) {
    const value = project[field];
    if (value !== undefined && !Array.isArray(value)) {
      errors.push({
        path: field,
        message: expectedArrayMessage(field, value),
      });
    }
  }

  // WorldMap is a required object (not an array). Truncated JSON that drops
  // `map` used to pass the structural gate that exists to catch truncated JSON.
  const mapValue = (project as { map?: unknown }).map;
  if (
    mapValue === undefined
    || mapValue === null
    || typeof mapValue !== 'object'
    || Array.isArray(mapValue)
  ) {
    errors.push({
      path: 'map',
      message: `Expected "map" to be an object but got ${mapValue === null ? 'null' : Array.isArray(mapValue) ? 'array' : typeof mapValue}. The project file may be corrupted or truncated.`,
    });
  }

  if (errors.length > 0) {
    return finishResult(errors, verbose);
  }

  // F-b75abba7: filter non-plain-object elements out of top-level object collections
  // (recording an error per malformed index) so downstream rules never dereference null/primitives.
  const rawProject = project;
  project = {
    ...rawProject,
    zones: filterPlainObjects(rawProject.zones, 'zones', errors),
    connections: filterPlainObjects(rawProject.connections, 'connections', errors),
    districts: filterPlainObjects(rawProject.districts, 'districts', errors),
    entityPlacements: filterPlainObjects(rawProject.entityPlacements, 'entityPlacements', errors),
    itemPlacements: filterPlainObjects(rawProject.itemPlacements, 'itemPlacements', errors),
    spawnPoints: filterPlainObjects(rawProject.spawnPoints, 'spawnPoints', errors),
    landmarks: filterPlainObjects(rawProject.landmarks, 'landmarks', errors),
    dialogues: filterPlainObjects(rawProject.dialogues, 'dialogues', errors),
    progressionTrees: filterPlainObjects(rawProject.progressionTrees, 'progressionTrees', errors),
    encounterAnchors: filterPlainObjects(rawProject.encounterAnchors, 'encounterAnchors', errors),
    factionPresences: filterPlainObjects(rawProject.factionPresences, 'factionPresences', errors),
    pressureHotspots: filterPlainObjects(rawProject.pressureHotspots, 'pressureHotspots', errors),
    assets: filterPlainObjects(rawProject.assets, 'assets', errors),
    assetPacks: filterPlainObjects(rawProject.assetPacks, 'assetPacks', errors),
    craftingStations: filterPlainObjects(rawProject.craftingStations, 'craftingStations', errors),
    marketNodes: filterPlainObjects(rawProject.marketNodes, 'marketNodes', errors),
    tilesets: filterPlainObjects(rawProject.tilesets, 'tilesets', errors),
    tileLayers: filterPlainObjects(rawProject.tileLayers, 'tileLayers', errors),
    props: filterPlainObjects(rawProject.props, 'props', errors),
    propPlacements: filterPlainObjects(rawProject.propPlacements, 'propPlacements', errors),
    ambientLayers: filterPlainObjects(rawProject.ambientLayers, 'ambientLayers', errors),
    buildings: rawProject.buildings ? filterPlainObjects(rawProject.buildings, 'buildings', errors) : undefined,
    hubs: rawProject.hubs ? filterPlainObjects(rawProject.hubs, 'hubs', errors) : undefined,
    strongholds: rawProject.strongholds ? filterPlainObjects(rawProject.strongholds, 'strongholds', errors) : undefined,
    lootTables: rawProject.lootTables ? filterPlainObjects(rawProject.lootTables, 'lootTables', errors) : undefined,
    transitions: rawProject.transitions ? filterPlainObjects(rawProject.transitions, 'transitions', errors) : undefined,
    strata: rawProject.strata ? filterPlainObjects(rawProject.strata, 'strata', errors) : undefined,
    stratumLinks: rawProject.stratumLinks ? filterPlainObjects(rawProject.stratumLinks, 'stratumLinks', errors) : undefined,
    hazardDefinitions: rawProject.hazardDefinitions ? filterPlainObjects(rawProject.hazardDefinitions, 'hazardDefinitions', errors) : undefined,
  };

  // SCH-A-004 + F-d03d8132: Project metadata type & non-empty guards.
  // Required identity metadata (id, name, version) must be non-empty strings;
  // required string metadata that may legitimately be empty in starter/export
  // fixtures (description, genre, difficulty, narratorTone) must still be strings.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const projAny = project as any;
  for (const field of ['id', 'name', 'version'] as const) {
    if (!isNonEmptyString(projAny[field])) {
      errors.push({
        path: field,
        message: nonEmptyStringIssue('Project', field, projAny[field]),
      });
    }
  }
  for (const field of ['description', 'genre', 'difficulty', 'narratorTone'] as const) {
    if (typeof projAny[field] !== 'string') {
      errors.push({
        path: field,
        message: `Project ${field} must be a string (got ${describeValue(projAny[field])}).`,
      });
    }
  }
  for (let i = 0; i < project.tones.length; i++) {
    const tone: unknown = project.tones[i];
    if (!isNonEmptyString(tone)) {
      errors.push({
        path: `tones[${i}]`,
        message: nonEmptyStringIssue(`Project tones[${i}]`, 'entry', tone),
      });
    }
  }
  if (project.projectTags !== undefined) {
    for (let i = 0; i < project.projectTags.length; i++) {
      const tag: unknown = project.projectTags[i];
      if (typeof tag !== 'string') {
        errors.push({
          path: `projectTags[${i}]`,
          message: `Project projectTags[${i}] must be a string (got ${describeValue(tag)}).`,
        });
      }
    }
  }
  if (projAny.author !== undefined && typeof projAny.author !== 'string') {
    errors.push({
      path: 'author',
      message: `Project author must be a string when present (got ${describeValue(projAny.author)}).`,
    });
  }
  if (projAny.license !== undefined && typeof projAny.license !== 'string') {
    errors.push({
      path: 'license',
      message: `Project license must be a string when present (got ${describeValue(projAny.license)}).`,
    });
  }
  if (projAny.category !== undefined && typeof projAny.category !== 'string') {
    errors.push({
      path: 'category',
      message: `Project category must be a string when present (got ${describeValue(projAny.category)}).`,
    });
  }
  if (projAny.schemaVersion !== undefined && typeof projAny.schemaVersion !== 'string') {
    errors.push({
      path: 'schemaVersion',
      message: `Project schemaVersion must be a string when present (got ${describeValue(projAny.schemaVersion)}).`,
    });
  }

  // F-004: isValidMode() was exported specifically to guard this field but was
  // never called from here, so a garbage `mode` value passed validateProject
  // silently and only surfaced later as a soft, non-blocking advisory.
  if (project.mode !== undefined && !isValidMode(project.mode)) {
    errors.push({
      path: 'mode',
      message: `Project mode "${safeDisplay(project.mode)}" is not a supported authoring mode (expected one of: ${AUTHORING_MODES.join(', ')}).`,
    });
  }

  // `presentation` is an optional OBJECT, so it joins neither closed array list
  // and the structural array guard above never sees it. These are STRUCTURAL
  // checks only — "is this a presentation block at all". The semantic rules
  // (cell inside its zone's span, drawn zone agrees with the sim) are
  // ADVISORIES in presentation.ts, because ValidationResult has no warnings
  // channel and a drawing hint must never block an export.
  const presentationValue = (project as { presentation?: unknown }).presentation;
  if (presentationValue !== undefined) {
    validatePresentationShape(presentationValue, errors);
  }

  // Map grid dimensions must be finite and > 0 (NaN/0 used to pass silently).
  const map = project.map;
  for (const dim of ['gridWidth', 'gridHeight', 'tileSize'] as const) {
    const value = map[dim];
    if (!Number.isFinite(value) || value <= 0) {
      errors.push({
        path: `map.${dim}`,
        message: `Map ${dim} (${safeDisplay(value)}) must be a finite number > 0.`,
      });
    }
  }

  // 1. At least one spawn point
  if (project.spawnPoints.length === 0) {
    errors.push({
      path: 'spawnPoints',
      message: 'At least one spawn point is required — add an entry to spawnPoints[] with isDefault: true.',
    });
  }

  // 2. At least one default spawn point
  if (project.spawnPoints.length > 0 && !project.spawnPoints.some((sp) => sp.isDefault === true)) {
    errors.push({
      path: 'spawnPoints',
      message: 'At least one spawn point must be marked as default — set isDefault: true on one entry in spawnPoints[].',
    });
  }

  // 3. ID uniqueness — zones; parentDistrictId, elevation, interactable types
  const zoneIds = new Set<string>();
  for (let zi = 0; zi < project.zones.length; zi++) {
    const z = project.zones[zi];
    const zId = safeDisplay(z.id);
    if (requireEntityId(z.id, 'zones', zi, 'Zone', 'id', errors)) {
      if (zoneIds.has(z.id)) {
        errors.push({ path: `zones.${zId}`, message: `Duplicate zone ID: ${zId}` });
      }
      zoneIds.add(z.id);
    }
    if (!Number.isFinite(z.gridX)) {
      errors.push({
        path: `zones.${zId}.gridX`,
        message: `Zone "${zId}" gridX (${safeDisplay(z.gridX)}) must be a finite number.`,
      });
    }
    if (!Number.isFinite(z.gridY)) {
      errors.push({
        path: `zones.${zId}.gridY`,
        message: `Zone "${zId}" gridY (${safeDisplay(z.gridY)}) must be a finite number.`,
      });
    }
    if (!Number.isFinite(z.gridWidth) || z.gridWidth <= 0) {
      errors.push({
        path: `zones.${zId}.gridWidth`,
        message: `Zone "${zId}" gridWidth (${safeDisplay(z.gridWidth)}) must be a finite number > 0.`,
      });
    }
    if (!Number.isFinite(z.gridHeight) || z.gridHeight <= 0) {
      errors.push({
        path: `zones.${zId}.gridHeight`,
        message: `Zone "${zId}" gridHeight (${safeDisplay(z.gridHeight)}) must be a finite number > 0.`,
      });
    }
    if (z.elevation !== undefined && !Number.isFinite(z.elevation)) {
      errors.push({
        path: `zones.${zId}.elevation`,
        message: `Zone "${zId}" elevation (${safeDisplay(z.elevation)}) must be a finite number.`,
      });
    }
    if (z.light !== undefined && !Number.isFinite(z.light)) {
      errors.push({
        path: `zones.${zId}.light`,
        message: `Zone "${zId}" light (${safeDisplay(z.light)}) must be a finite number.`,
      });
    }
    if (z.noise !== undefined && !Number.isFinite(z.noise)) {
      errors.push({
        path: `zones.${zId}.noise`,
        message: `Zone "${zId}" noise (${safeDisplay(z.noise)}) must be a finite number.`,
      });
    }
    if (isArrayOrReport(z.interactables, `zones.${zId}.interactables`, errors)) {
      for (let i = 0; i < z.interactables.length; i++) {
        const it = z.interactables[i];
        if (!isPlainObjectValue(it)) {
          errors.push({
            path: `zones.${zId}.interactables[${i}]`,
            message: `Expected "zones.${zId}.interactables[${i}]" to be an object but got ${describeValue(it)}.`,
          });
          continue;
        }
        if (!VALID_INTERACTABLE_TYPES.has(it.type)) {
          errors.push({
            path: `zones.${zId}.interactables[${i}].type`,
            message: `Zone "${zId}" interactable has unsupported type "${safeDisplay(it.type)}" (expected one of: ${[...VALID_INTERACTABLE_TYPES].join(', ')}).`,
          });
        }
      }
    }
  }

  // 4. ID uniqueness — districts
  const districtIds = new Set<string>();
  for (let di = 0; di < project.districts.length; di++) {
    const d = project.districts[di];
    const dId = safeDisplay(d.id);
    if (requireEntityId(d.id, 'districts', di, 'District', 'id', errors)) {
      if (districtIds.has(d.id)) {
        errors.push({ path: `districts.${dId}`, message: `Duplicate district ID: ${dId}` });
      }
      districtIds.add(d.id);
    }
  }

  // parentDistrictId is the same kind of id as District.zoneIds (rule 7).
  for (const z of project.zones) {
    if (z.parentDistrictId !== undefined && !districtIds.has(z.parentDistrictId)) {
      const zId = safeDisplay(z.id);
      errors.push({
        path: `zones.${zId}.parentDistrictId`,
        message: `Zone "${zId}" references nonexistent parent district "${safeDisplay(z.parentDistrictId)}"`,
      });
    }
  }

  // 5. Zone neighbors must reference existing zones
  for (const z of project.zones) {
    const zId = safeDisplay(z.id);
    if (!isArrayOrReport(z.neighbors, `zones.${zId}.neighbors`, errors)) continue;
    for (const nid of z.neighbors) {
      if (!zoneIds.has(nid)) {
        errors.push({ path: `zones.${zId}.neighbors`, message: `Zone "${zId}" references nonexistent neighbor "${safeDisplay(nid)}"` });
      }
    }
  }

  // 6. Symmetrical neighbors — if A lists B, B should list A
  // Build neighbor Sets for O(1) lookups (avoids O(n²) find + O(n³) includes).
  // F-a79e2338: preserve the first declaration when duplicate zone IDs exist
  // instead of overwriting with a later duplicate entry.
  const neighborSets = new Map<string, Set<string>>();
  for (const z of project.zones) {
    if (isNonEmptyString(z.id) && !neighborSets.has(z.id)) {
      neighborSets.set(
        z.id,
        new Set(Array.isArray(z.neighbors) ? z.neighbors.filter((n): n is string => typeof n === 'string') : []),
      );
    }
  }
  for (const z of project.zones) {
    if (!isNonEmptyString(z.id) || !Array.isArray(z.neighbors)) continue;
    for (const nid of z.neighbors) {
      // Skip symmetry check for nonexistent neighbors — already reported in step 5.
      // Without this guard, we'd silently skip instead of making intent clear.
      if (typeof nid !== 'string' || !neighborSets.has(nid)) continue;
      const neighborSet = neighborSets.get(nid)!;
      if (!neighborSet.has(z.id)) {
        errors.push({
          path: `zones.${z.id}.neighbors`,
          message: `Zone "${z.id}" lists "${nid}" as neighbor, but "${nid}" does not list "${z.id}" back. Add "${z.id}" to zones["${nid}"].neighbors[], or remove "${nid}" from zones["${z.id}"].neighbors[].`,
        });
      }
    }
  }

  // 6b. Zone exits must reference existing zones, and each exit's condition
  // (when set) must be a legal SpawnCondition (F-007). ZoneExit.targetZoneId
  // is the same kind of zone-to-zone reference as neighbors[] (rule 5) and
  // ZoneConnection.toZoneId (rule 11) — checked the same way for consistency.
  for (const z of project.zones) {
    const zId = safeDisplay(z.id);
    if (!isArrayOrReport(z.exits, `zones.${zId}.exits`, errors)) continue;
    for (const exit of z.exits) {
      if (!isPlainObjectValue(exit)) {
        errors.push({
          path: `zones.${zId}.exits`,
          message: `Expected exit in zone "${zId}" to be an object but got ${describeValue(exit)}.`,
        });
        continue;
      }
      const targetId = safeDisplay(exit.targetZoneId);
      if (!zoneIds.has(exit.targetZoneId)) {
        errors.push({
          path: `zones.${zId}.exits`,
          message: `Zone "${zId}" has an exit to nonexistent zone "${targetId}"`,
        });
      }
      const exitCondErr = validateSpawnCondition(exit.condition);
      if (exitCondErr) {
        errors.push({
          path: `zones.${zId}.exits`,
          message: `Zone "${zId}" exit to "${targetId}": ${exitCondErr}`,
        });
      }
    }
  }

  // 7. District zoneIds must reference existing zones
  for (const d of project.districts) {
    const dId = safeDisplay(d.id);
    if (!isArrayOrReport(d.zoneIds, `districts.${dId}.zoneIds`, errors)) continue;
    for (const zid of d.zoneIds) {
      if (!zoneIds.has(zid)) {
        errors.push({ path: `districts.${dId}.zoneIds`, message: `District "${dId}" references nonexistent zone "${safeDisplay(zid)}"` });
      }
    }
    const metrics = d.baseMetrics;
    if (metrics !== undefined && !isPlainObjectValue(metrics)) {
      errors.push({
        path: `districts.${dId}.baseMetrics`,
        message: `Expected "districts.${dId}.baseMetrics" to be an object when present but got ${describeValue(metrics)}.`,
      });
    } else if (isPlainObjectValue(metrics)) {
      for (const key of DISTRICT_METRIC_KEYS) {
        const value = metrics[key];
        if (value === undefined) continue;
        if (!Number.isFinite(value) || value < 0 || value > 100) {
          errors.push({
            path: `districts.${dId}.baseMetrics.${key}`,
            message: `District "${dId}" ${key} (${safeDisplay(value)}) must be a finite number in [0, 100].`,
          });
        }
      }
    }
  }

  // 8. Entity placements must have valid entityId, reference valid zones + closed EntityRole
  for (let i = 0; i < project.entityPlacements.length; i++) {
    const ep = project.entityPlacements[i];
    const epId = safeDisplay(ep.entityId);
    requireEntityId(ep.entityId, 'entityPlacements', i, 'Entity placement', 'entityId', errors);
    if (!zoneIds.has(ep.zoneId)) {
      errors.push({ path: `entityPlacements.${epId}`, message: `Entity "${epId}" placed in nonexistent zone "${safeDisplay(ep.zoneId)}"` });
    }
    if (!VALID_ENTITY_ROLES.has(ep.role)) {
      errors.push({
        path: `entityPlacements.${epId}.role`,
        message: `Entity "${epId}" has unsupported role "${safeDisplay(ep.role)}" (expected one of: ${[...VALID_ENTITY_ROLES].join(', ')}).`,
      });
    }
  }

  // 9. Item placements must have valid itemId, reference valid zones + closed slot/rarity
  for (let i = 0; i < project.itemPlacements.length; i++) {
    const ip = project.itemPlacements[i];
    const ipId = safeDisplay(ip.itemId);
    requireEntityId(ip.itemId, 'itemPlacements', i, 'Item placement', 'itemId', errors);
    if (!zoneIds.has(ip.zoneId)) {
      errors.push({ path: `itemPlacements.${ipId}`, message: `Item "${ipId}" placed in nonexistent zone "${safeDisplay(ip.zoneId)}"` });
    }
    if (ip.slot !== undefined && !VALID_ITEM_SLOTS.has(ip.slot)) {
      errors.push({
        path: `itemPlacements.${ipId}.slot`,
        message: `Item "${ipId}" has unsupported slot "${safeDisplay(ip.slot)}" (expected one of: ${[...VALID_ITEM_SLOTS].join(', ')}).`,
      });
    }
    if (ip.rarity !== undefined && !VALID_ITEM_RARITIES.has(ip.rarity)) {
      errors.push({
        path: `itemPlacements.${ipId}.rarity`,
        message: `Item "${ipId}" has unsupported rarity "${safeDisplay(ip.rarity)}" (expected one of: ${[...VALID_ITEM_RARITIES].join(', ')}).`,
      });
    }
  }

  // 10. Spawn points must have valid id and reference valid zones
  for (let i = 0; i < project.spawnPoints.length; i++) {
    const sp = project.spawnPoints[i];
    const spId = safeDisplay(sp.id);
    requireEntityId(sp.id, 'spawnPoints', i, 'Spawn point', 'id', errors);
    if (!zoneIds.has(sp.zoneId)) {
      errors.push({ path: `spawnPoints.${spId}`, message: `Spawn point "${spId}" in nonexistent zone "${safeDisplay(sp.zoneId)}"` });
    }
  }

  // 11. Connections must reference valid zones (kinds validated against VALID_CONNECTION_KINDS — module-level constant)
  for (let i = 0; i < rawProject.connections.length; i++) {
    const c = rawProject.connections[i];
    if (!isPlainObjectValue(c)) continue;
    const path = `connections[${i}]`;
    const loc = connectionLocator(c);
    if (!zoneIds.has(c.fromZoneId)) {
      errors.push({ path, message: `${loc} references nonexistent fromZoneId "${safeDisplay(c.fromZoneId)}"` });
    }
    if (!zoneIds.has(c.toZoneId)) {
      errors.push({ path, message: `${loc} references nonexistent toZoneId "${safeDisplay(c.toZoneId)}"` });
    }
    // 11b. Connection kind must be valid
    if (c.kind !== undefined && !VALID_CONNECTION_KINDS.has(c.kind)) {
      errors.push({
        path,
        message: `${loc} has unsupported kind "${safeDisplay(c.kind)}" (expected one of: ${VALID_CONNECTION_KINDS_ARRAY.join(', ')}).`,
      });
    }
    // 11c. Connection condition must be a legal SpawnCondition (F-007) —
    // mirrors rule 59/78's use of the shared validator.
    const connCondErr = validateSpawnCondition(c.condition);
    if (connCondErr) {
      errors.push({ path, message: `${loc}: ${connCondErr}` });
    }
  }

  // 12. Landmark id + zoneIds must exist + closed interactionType
  for (let i = 0; i < project.landmarks.length; i++) {
    const lm = project.landmarks[i];
    const lmId = safeDisplay(lm.id);
    requireEntityId(lm.id, 'landmarks', i, 'Landmark', 'id', errors);
    if (!zoneIds.has(lm.zoneId)) {
      errors.push({ path: `landmarks.${lmId}`, message: `Landmark "${lmId}" in nonexistent zone "${safeDisplay(lm.zoneId)}"` });
    }
    if (!VALID_LANDMARK_INTERACTION_TYPES.has(lm.interactionType)) {
      errors.push({
        path: `landmarks.${lmId}.interactionType`,
        message: `Landmark "${lmId}" has unsupported interactionType "${safeDisplay(lm.interactionType)}" (expected one of: ${[...VALID_LANDMARK_INTERACTION_TYPES].join(', ')}).`,
      });
    }
  }

  // 13a. Encounter anchor ID uniqueness
  const encounterIds = new Set<string>();
  for (let i = 0; i < project.encounterAnchors.length; i++) {
    const ea = project.encounterAnchors[i];
    const eaId = safeDisplay(ea.id);
    if (requireEntityId(ea.id, 'encounterAnchors', i, 'Encounter anchor', 'id', errors)) {
      if (encounterIds.has(ea.id)) {
        errors.push({ path: `encounterAnchors.${eaId}`, message: `Duplicate encounter anchor ID: ${eaId}` });
      }
      encounterIds.add(ea.id);
    }
  }

  // 13b. Encounter anchor zoneId must exist; probability must be finite in [0, 1].
  // enemyIds are free-form engine catalog ids (not WorldProject entityPlacement
  // ids) — the engine resolves them against its own entity registry.
  for (const ea of project.encounterAnchors) {
    const eaId = safeDisplay(ea.id);
    if (!zoneIds.has(ea.zoneId)) {
      errors.push({ path: `encounterAnchors.${eaId}`, message: `Encounter anchor "${eaId}" in nonexistent zone "${safeDisplay(ea.zoneId)}"` });
    }
    if (!Number.isFinite(ea.probability) || ea.probability < 0 || ea.probability > 1) {
      errors.push({
        path: `encounterAnchors.${eaId}.probability`,
        message: `Encounter anchor "${eaId}" probability (${safeDisplay(ea.probability)}) must be a finite number in [0, 1].`,
      });
    }
  }

  // 13c. Encounter anchor encounterType must be a non-empty, non-whitespace string.
  // Non-strings (e.g. 123 from truncated JSON) must return ValidationResult, not throw on .trim().
  const encounterTypeExamples = formatEncounterTypeExamples(AI_RPG_ENCOUNTER_ANCHOR_TYPES);
  for (const ea of project.encounterAnchors) {
    if (!isNonEmptyString(ea.encounterType)) {
      const eaId = safeDisplay(ea.id);
      errors.push({
        path: `encounterAnchors.${eaId}`,
        message: `Encounter anchor "${eaId}" has ${typeof ea.encounterType !== 'string' || !ea.encounterType ? 'missing' : 'whitespace-only'} encounterType — provide a type like ${encounterTypeExamples}`,
      });
    }
  }

  // 14. Faction districtIds must reference valid districts; patrolRoutes.zoneIds
  // are the same kind of zone ref as connection zone refs (rule 11).
  for (let fi = 0; fi < project.factionPresences.length; fi++) {
    const fp = project.factionPresences[fi];
    const fpId = safeDisplay(fp.factionId);
    requireEntityId(fp.factionId, 'factionPresences', fi, 'Faction presence', 'factionId', errors);
    if (!isArrayOrReport(fp.districtIds, `factionPresences.${fpId}.districtIds`, errors)) continue;
    for (const did of fp.districtIds) {
      if (!districtIds.has(did)) {
        errors.push({ path: `factionPresences.${fpId}`, message: `Faction "${fpId}" references nonexistent district "${safeDisplay(did)}"` });
      }
    }
    if (isOptionalArrayOrReport(fp.patrolRoutes, `factionPresences.${fpId}.patrolRoutes`, errors)) {
      for (let i = 0; i < fp.patrolRoutes!.length; i++) {
        const route = fp.patrolRoutes![i];
        const routePath = `factionPresences.${fpId}.patrolRoutes[${i}].zoneIds`;
        if (!isPlainObjectValue(route)) {
          errors.push({
            path: `factionPresences.${fpId}.patrolRoutes[${i}]`,
            message: `Expected patrol route in faction "${fpId}" to be an object but got ${describeValue(route)}.`,
          });
          continue;
        }
        if (!isArrayOrReport(route.zoneIds, routePath, errors)) continue;
        for (const zid of route.zoneIds) {
          if (!zoneIds.has(zid)) {
            errors.push({
              path: routePath,
              message: `Faction "${fpId}" patrol route references nonexistent zone "${safeDisplay(zid)}"`,
            });
          }
        }
      }
    }
  }

  // 15a. Pressure hotspot ID uniqueness
  const hotspotIds = new Set<string>();
  for (let i = 0; i < project.pressureHotspots.length; i++) {
    const ph = project.pressureHotspots[i];
    const phId = safeDisplay(ph.id);
    if (requireEntityId(ph.id, 'pressureHotspots', i, 'Pressure hotspot', 'id', errors)) {
      if (hotspotIds.has(ph.id)) {
        errors.push({ path: `pressureHotspots.${phId}`, message: `Duplicate pressure hotspot ID: ${phId}` });
      }
      hotspotIds.add(ph.id);
    }
  }

  // 15b. Pressure hotspot zoneId must exist
  for (const ph of project.pressureHotspots) {
    if (!zoneIds.has(ph.zoneId)) {
      const phId = safeDisplay(ph.id);
      errors.push({ path: `pressureHotspots.${phId}`, message: `Pressure hotspot "${phId}" in nonexistent zone "${safeDisplay(ph.zoneId)}"` });
    }
  }

  // --- Dialogue validation ---

  const dialogueIds = new Set<string>();

  for (let di = 0; di < project.dialogues.length; di++) {
    const dlg = project.dialogues[di];
    const dlgId = safeDisplay(dlg.id);
    const entryNodeDisplay = safeDisplay(dlg.entryNodeId);

    // 16. Dialogue ID uniqueness
    if (requireEntityId(dlg.id, 'dialogues', di, 'Dialogue', 'id', errors)) {
      if (dialogueIds.has(dlg.id)) {
        errors.push({ path: `dialogues.${dlgId}`, message: `Duplicate dialogue ID: ${dlgId}` });
      }
      dialogueIds.add(dlg.id);
    }

    // 17-19. Node graph — `nodes` is a required Record. Omitted/corrupt JSON
    // must return ValidationResult, not throw on `dlg.nodes[entry]`.
    if (dlg.nodes === undefined || dlg.nodes === null || typeof dlg.nodes !== 'object' || Array.isArray(dlg.nodes)) {
      errors.push({
        path: `dialogues.${dlgId}.nodes`,
        message: `Expected "dialogues.${dlgId}.nodes" to be an object but got ${dlg.nodes === null ? 'null' : Array.isArray(dlg.nodes) ? 'array' : typeof dlg.nodes}. The project file may be corrupted or truncated.`,
      });
      continue;
    }

    // 17. Entry node must exist (guard typeof === 'string' before Object.hasOwn to avoid ToPropertyKey TypeError)
    const hasEntryNode = typeof dlg.entryNodeId === 'string'
      && Object.hasOwn(dlg.nodes, dlg.entryNodeId)
      && Boolean(dlg.nodes[dlg.entryNodeId]);
    if (!hasEntryNode) {
      errors.push({
        path: `dialogues.${dlgId}.entryNodeId`,
        message: `Dialogue "${dlgId}" entry node "${entryNodeDisplay}" does not exist in nodes`,
      });
    }

    // 18. All nextNodeId references must point to existing nodes
    const nodeIds = new Set(Object.keys(dlg.nodes));
    for (const [nodeId, node] of Object.entries(dlg.nodes)) {
      if (!isPlainObjectValue(node)) {
        errors.push({
          path: `dialogues.${dlgId}.nodes.${nodeId}`,
          message: `Expected dialogue node "${nodeId}" in "${dlgId}" to be an object but got ${describeValue(node)}.`,
        });
        continue;
      }
      if (node.nextNodeId !== undefined) {
        if (typeof node.nextNodeId !== 'string') {
          errors.push({
            path: `dialogues.${dlgId}.nodes.${nodeId}.nextNodeId`,
            message: `Node "${nodeId}" nextNodeId must be a string when present (got ${describeValue(node.nextNodeId)}).`,
          });
        } else if (!nodeIds.has(node.nextNodeId)) {
          errors.push({
            path: `dialogues.${dlgId}.nodes.${nodeId}.nextNodeId`,
            message: `Node "${nodeId}" auto-advances to nonexistent node "${node.nextNodeId}"`,
          });
        }
      }
      // choices is optional; omitted (undefined) is valid. Present-but-not-an-array
      // (null / {} / 123) must report, not throw. Falsy skip of null hid unreachable nodes.
      if (node.choices !== undefined && isArrayOrReport(node.choices, `dialogues.${dlgId}.nodes.${nodeId}.choices`, errors)) {
        for (const choice of node.choices) {
          if (!isPlainObjectValue(choice)) {
            errors.push({
              path: `dialogues.${dlgId}.nodes.${nodeId}.choices`,
              message: `Expected choice in node "${nodeId}" to be an object but got ${describeValue(choice)}.`,
            });
            continue;
          }
          if (!nodeIds.has(choice.nextNodeId)) {
            const choiceId = safeDisplay(choice.id);
            errors.push({
              path: `dialogues.${dlgId}.nodes.${nodeId}.choices.${choiceId}`,
              message: `Choice "${choiceId}" in node "${nodeId}" points to nonexistent node "${safeDisplay(choice.nextNodeId)}"`,
            });
          }
        }
      }
    }

    // 19. Unreachable nodes (not reachable from entry)
    //
    // SCH-B-002 (v4.4): Previously this entire check was silently skipped when
    // `dlg.entryNodeId` was missing or pointed at a nonexistent node. That hid
    // orphaned nodes until the export step crashed. Now:
    //   (a) when the entry is broken, we still report every node as unreachable
    //       so the user sees exactly what is orphaned — with dialogue id context;
    //   (b) we also emit an explicit guidance error naming the broken entry.
    if (hasEntryNode) {
      const reachable = new Set<string>();
      const queue = [dlg.entryNodeId];
      while (queue.length > 0) {
        const current = queue.pop();
        if (!current || reachable.has(current)) continue;
        reachable.add(current);
        const nd = Object.hasOwn(dlg.nodes, current) ? dlg.nodes[current] : undefined;
        if (!isPlainObjectValue(nd)) continue;
        if (typeof nd.nextNodeId === 'string' && nodeIds.has(nd.nextNodeId)) queue.push(nd.nextNodeId);
        if (nd.choices !== undefined && isArrayOrReport(nd.choices, `dialogues.${dlgId}.nodes.${current}.choices`, errors)) {
          for (const ch of nd.choices) {
            if (isPlainObjectValue(ch) && typeof ch.nextNodeId === 'string' && nodeIds.has(ch.nextNodeId)) {
              queue.push(ch.nextNodeId);
            }
          }
        }
      }
      for (const nid of nodeIds) {
        if (!reachable.has(nid)) {
          errors.push({
            path: `dialogues.${dlgId}.nodes.${nid}`,
            message: `Node "${nid}" in dialogue "${dlgId}" is unreachable from entry node "${entryNodeDisplay}". Add a nextNodeId or choice that reaches it, or remove the node.`,
          });
        }
      }
    } else if (nodeIds.size > 0) {
      // Entry is broken AND the dialogue has nodes. Step 17 already flagged the
      // broken entry; surface the reachability gap too so orphans don't hide.
      errors.push({
        path: `dialogues.${dlgId}`,
        message: `Unreachable dialogue detected: dialogue "${dlgId}" has ${nodeIds.size} node(s) but the entry "${entryNodeDisplay}" does not resolve, so reachability cannot be checked. Fix entryNodeId to point at a real node so orphaned nodes can be validated.`,
      });
      for (const nid of nodeIds) {
        errors.push({
          path: `dialogues.${dlgId}.nodes.${nid}`,
          message: `Node "${nid}" in dialogue "${dlgId}" is unreachable because entry node "${entryNodeDisplay}" does not exist. Fix the entryNodeId first, then re-validate.`,
        });
      }
    }
  }

  // 20. Entity dialogueId must reference existing dialogue
  for (const ep of project.entityPlacements) {
    if (ep.dialogueId !== undefined) {
      const epId = safeDisplay(ep.entityId);
      if (typeof ep.dialogueId !== 'string') {
        errors.push({
          path: `entityPlacements.${epId}.dialogueId`,
          message: `Entity "${epId}" dialogueId must be a string when present (got ${describeValue(ep.dialogueId)}).`,
        });
      } else if (!dialogueIds.has(ep.dialogueId)) {
        errors.push({
          path: `entityPlacements.${epId}.dialogueId`,
          message: `Entity "${epId}" references nonexistent dialogue "${ep.dialogueId}"`,
        });
      }
    }
  }

  // --- Player template validation ---

  const spawnPointIds = new Set(project.spawnPoints.map((sp) => sp.id).filter(isNonEmptyString));

  const rawPlayerTemplate = (rawProject as { playerTemplate?: unknown }).playerTemplate;
  const rawBuildCatalog = (rawProject as { buildCatalog?: unknown }).buildCatalog;

  if (rawPlayerTemplate !== undefined && !isPlainObjectValue(rawPlayerTemplate)) {
    errors.push({
      path: 'playerTemplate',
      message: `Expected "playerTemplate" to be an object when present but got ${describeValue(rawPlayerTemplate)}.`,
    });
  } else if (isPlainObjectValue(rawPlayerTemplate)) {
    const pt = project.playerTemplate!;

    // 21. Spawn point must exist
    if (!isNonEmptyString(pt.spawnPointId)) {
      errors.push({
        path: 'playerTemplate.spawnPointId',
        message: 'Player template spawnPointId is empty — pick an id from spawnPoints[].',
      });
    } else if (!spawnPointIds.has(pt.spawnPointId)) {
      errors.push({
        path: 'playerTemplate.spawnPointId',
        message: `Player template spawnPointId "${pt.spawnPointId}" is not in spawnPoints[]. Add a spawn point with that id, or pick an existing id.`,
      });
    }

    // 22. Starting inventory items must exist in item placements (not catalog-only ids)
    const itemIds = new Set(project.itemPlacements.map((ip) => ip.itemId).filter(isNonEmptyString));
    if (isArrayOrReport(pt.startingInventory, 'playerTemplate.startingInventory', errors)) {
      for (let i = 0; i < pt.startingInventory.length; i++) {
        const itemId = pt.startingInventory[i];
        if (!itemIds.has(itemId)) {
          errors.push({
            path: `playerTemplate.startingInventory[${i}]`,
            message: `Player template startingInventory[${i}] item "${safeDisplay(itemId)}" is not in itemPlacements[]. Add a placement with that itemId, pick an existing itemId, or remove this entry.`,
          });
        }
      }
    }

    // 23. Starting equipment items must exist in item placements (not catalog-only ids)
    if (pt.startingEquipment !== undefined && !isPlainObjectValue(pt.startingEquipment)) {
      errors.push({
        path: 'playerTemplate.startingEquipment',
        message: `Expected "playerTemplate.startingEquipment" to be an object when present but got ${describeValue(pt.startingEquipment)}.`,
      });
    } else if (isPlainObjectValue(pt.startingEquipment)) {
      for (const [slot, itemId] of Object.entries(pt.startingEquipment)) {
        if (typeof itemId !== 'string' || !itemIds.has(itemId)) {
          errors.push({
            path: `playerTemplate.startingEquipment.${slot}`,
            message: `Player template startingEquipment.${slot} item "${safeDisplay(itemId)}" is not in itemPlacements[]. Add a placement with that itemId, pick an existing itemId, or clear this slot.`,
          });
        }
      }
    }

    // 24-25. Default archetype requires buildCatalog + must exist in buildCatalog.archetypes[].
    // Use explicit !== undefined guard (F-54cc965b) so falsy non-strings (false, 0, null)
    // and empty strings are rejected instead of silently bypassed.
    if (pt.defaultArchetypeId !== undefined) {
      if (typeof pt.defaultArchetypeId !== 'string') {
        errors.push({
          path: 'playerTemplate.defaultArchetypeId',
          message: `Player template defaultArchetypeId must be a string when present (got ${describeValue(pt.defaultArchetypeId)}).`,
        });
      } else if (rawBuildCatalog === undefined) {
        errors.push({
          path: 'playerTemplate.defaultArchetypeId',
          message: `Player template references archetype "${pt.defaultArchetypeId}" but no buildCatalog is defined. Add a buildCatalog with archetypes[], or clear playerTemplate.defaultArchetypeId.`,
        });
      } else {
        const archetypes = isPlainObjectValue(rawBuildCatalog) ? rawBuildCatalog.archetypes : undefined;
        const listed = Array.isArray(archetypes) && archetypes.some(
          (a) => isPlainObjectValue(a) && isNonEmptyString(a.id) && a.id === pt.defaultArchetypeId,
        );
        if (!listed) {
          errors.push({
            path: 'playerTemplate.defaultArchetypeId',
            message: `Player template references archetype "${pt.defaultArchetypeId}" which is not in buildCatalog.archetypes[]. Add it to the catalog, or pick an existing archetype id.`,
          });
        }
      }
    }

    // 24b/26. Default background requires buildCatalog + must exist in buildCatalog.backgrounds[].
    if (pt.defaultBackgroundId !== undefined) {
      if (typeof pt.defaultBackgroundId !== 'string') {
        errors.push({
          path: 'playerTemplate.defaultBackgroundId',
          message: `Player template defaultBackgroundId must be a string when present (got ${describeValue(pt.defaultBackgroundId)}).`,
        });
      } else if (rawBuildCatalog === undefined) {
        errors.push({
          path: 'playerTemplate.defaultBackgroundId',
          message: `Player template references background "${pt.defaultBackgroundId}" but no buildCatalog is defined. Add a buildCatalog with backgrounds[], or clear playerTemplate.defaultBackgroundId.`,
        });
      } else {
        const backgrounds = isPlainObjectValue(rawBuildCatalog) ? rawBuildCatalog.backgrounds : undefined;
        const listed = Array.isArray(backgrounds) && backgrounds.some(
          (b) => isPlainObjectValue(b) && isNonEmptyString(b.id) && b.id === pt.defaultBackgroundId,
        );
        if (!listed) {
          errors.push({
            path: 'playerTemplate.defaultBackgroundId',
            message: `Player template references background "${pt.defaultBackgroundId}" which is not in buildCatalog.backgrounds[]. Add it to the catalog, or pick an existing background id.`,
          });
        }
      }
    }
  }

  // --- Build catalog validation ---

  if (rawBuildCatalog !== undefined && !isPlainObjectValue(rawBuildCatalog)) {
    errors.push({
      path: 'buildCatalog',
      message: `Expected "buildCatalog" to be an object when present but got ${describeValue(rawBuildCatalog)}.`,
    });
  } else if (isPlainObjectValue(rawBuildCatalog)) {
    const bc = project.buildCatalog!;
    const archetypeIds = new Set<string>();
    const traitIds = new Set<string>();
    const disciplineIds = new Set<string>();

    // 27. Archetype ID uniqueness + progression tree refs
    const progressionTreeIds = new Set(project.progressionTrees.map((t) => t.id).filter(isNonEmptyString));
    if (isArrayOrReport(bc.archetypes, 'buildCatalog.archetypes', errors)) {
      const validArchetypes = filterPlainObjects(bc.archetypes, 'buildCatalog.archetypes', errors);
      for (let i = 0; i < validArchetypes.length; i++) {
        const arch = validArchetypes[i];
        const archId = safeDisplay(arch.id);
        if (requireEntityId(arch.id, 'buildCatalog.archetypes', i, 'Archetype', 'id', errors)) {
          if (archetypeIds.has(arch.id)) {
            errors.push({ path: `buildCatalog.archetypes.${archId}`, message: `Duplicate archetype ID: ${archId}` });
          }
          archetypeIds.add(arch.id);
        }

        if (!progressionTreeIds.has(arch.progressionTreeId)) {
          errors.push({
            path: `buildCatalog.archetypes.${archId}.progressionTreeId`,
            message: `Archetype "${archId}" references nonexistent progression tree "${safeDisplay(arch.progressionTreeId)}"`,
          });
        }
      }
    }

    // 28. Background ID uniqueness
    const backgroundIds = new Set<string>();
    if (isArrayOrReport(bc.backgrounds, 'buildCatalog.backgrounds', errors)) {
      const validBackgrounds = filterPlainObjects(bc.backgrounds, 'buildCatalog.backgrounds', errors);
      for (let i = 0; i < validBackgrounds.length; i++) {
        const bg = validBackgrounds[i];
        const bgId = safeDisplay(bg.id);
        if (requireEntityId(bg.id, 'buildCatalog.backgrounds', i, 'Background', 'id', errors)) {
          if (backgroundIds.has(bg.id)) {
            errors.push({ path: `buildCatalog.backgrounds.${bgId}`, message: `Duplicate background ID: ${bgId}` });
          }
          backgroundIds.add(bg.id);
        }
      }
    }

    // 29. Trait ID uniqueness + incompatibility refs
    if (isArrayOrReport(bc.traits, 'buildCatalog.traits', errors)) {
      const validTraits = filterPlainObjects(bc.traits, 'buildCatalog.traits', errors);
      for (let i = 0; i < validTraits.length; i++) {
        const trait = validTraits[i];
        const traitId = safeDisplay(trait.id);
        if (requireEntityId(trait.id, 'buildCatalog.traits', i, 'Trait', 'id', errors)) {
          if (traitIds.has(trait.id)) {
            errors.push({ path: `buildCatalog.traits.${traitId}`, message: `Duplicate trait ID: ${traitId}` });
          }
          traitIds.add(trait.id);
        }
      }
      for (const trait of validTraits) {
        const traitId = safeDisplay(trait.id);
        if (trait.incompatibleWith !== undefined && isArrayOrReport(
          trait.incompatibleWith,
          `buildCatalog.traits.${traitId}.incompatibleWith`,
          errors,
        )) {
          for (const incompat of trait.incompatibleWith) {
            if (!traitIds.has(incompat)) {
              errors.push({
                path: `buildCatalog.traits.${traitId}.incompatibleWith`,
                message: `Trait "${traitId}" lists incompatible trait "${safeDisplay(incompat)}" that does not exist`,
              });
            }
          }
        }
      }
    }

    // 30. Discipline ID uniqueness
    if (isArrayOrReport(bc.disciplines, 'buildCatalog.disciplines', errors)) {
      const validDisciplines = filterPlainObjects(bc.disciplines, 'buildCatalog.disciplines', errors);
      for (let i = 0; i < validDisciplines.length; i++) {
        const disc = validDisciplines[i];
        const discId = safeDisplay(disc.id);
        if (requireEntityId(disc.id, 'buildCatalog.disciplines', i, 'Discipline', 'id', errors)) {
          if (disciplineIds.has(disc.id)) {
            errors.push({ path: `buildCatalog.disciplines.${discId}`, message: `Duplicate discipline ID: ${discId}` });
          }
          disciplineIds.add(disc.id);
        }
      }
    }

    // 31. Cross-title refs must point to existing archetypes + disciplines
    if (isArrayOrReport(bc.crossTitles, 'buildCatalog.crossTitles', errors)) {
      const validCrossTitles = filterPlainObjects(bc.crossTitles, 'buildCatalog.crossTitles', errors);
      for (const ct of validCrossTitles) {
        if (!archetypeIds.has(ct.archetypeId)) {
          errors.push({
            path: `buildCatalog.crossTitles`,
            message: `Cross-title references nonexistent archetype "${safeDisplay(ct.archetypeId)}"`,
          });
        }
        if (!disciplineIds.has(ct.disciplineId)) {
          errors.push({
            path: `buildCatalog.crossTitles`,
            message: `Cross-title references nonexistent discipline "${safeDisplay(ct.disciplineId)}"`,
          });
        }
      }
    }

    // 32. Entanglement refs must point to existing archetypes + disciplines
    if (isArrayOrReport(bc.entanglements, 'buildCatalog.entanglements', errors)) {
      const validEntanglements = filterPlainObjects(bc.entanglements, 'buildCatalog.entanglements', errors);
      for (let i = 0; i < validEntanglements.length; i++) {
        const ent = validEntanglements[i];
        const entId = safeDisplay(ent.id);
        requireEntityId(ent.id, 'buildCatalog.entanglements', i, 'Entanglement', 'id', errors);
        if (!archetypeIds.has(ent.archetypeId)) {
          errors.push({
            path: `buildCatalog.entanglements.${entId}`,
            message: `Entanglement "${entId}" references nonexistent archetype "${safeDisplay(ent.archetypeId)}"`,
          });
        }
        if (!disciplineIds.has(ent.disciplineId)) {
          errors.push({
            path: `buildCatalog.entanglements.${entId}`,
            message: `Entanglement "${entId}" references nonexistent discipline "${safeDisplay(ent.disciplineId)}"`,
          });
        }
      }
    }
  }

  // --- Progression tree validation ---

  const treeIds = new Set<string>();

  for (let ti = 0; ti < project.progressionTrees.length; ti++) {
    const tree = project.progressionTrees[ti];
    const treeId = safeDisplay(tree.id);
    // 33. Tree ID uniqueness
    if (requireEntityId(tree.id, 'progressionTrees', ti, 'Progression tree', 'id', errors)) {
      if (treeIds.has(tree.id)) {
        errors.push({ path: `progressionTrees.${treeId}`, message: `Duplicate progression tree ID: ${treeId}` });
      }
      treeIds.add(tree.id);
    }

    if (!isArrayOrReport(tree.nodes, `progressionTrees.${treeId}.nodes`, errors)) {
      continue;
    }

    const treeNodes = filterPlainObjects(tree.nodes, `progressionTrees.${treeId}.nodes`, errors);
    const nodeIds = new Set(treeNodes.map((n) => n.id).filter(isNonEmptyString));
    const nodeIdDupes = new Set<string>();

    for (let ni = 0; ni < treeNodes.length; ni++) {
      const node = treeNodes[ni];
      const nodeId = safeDisplay(node.id);
      // 34. Node ID uniqueness within tree
      if (requireEntityId(node.id, `progressionTrees.${treeId}.nodes`, ni, `Progression node in tree "${treeId}"`, 'id', errors)) {
        if (nodeIdDupes.has(node.id)) {
          errors.push({
            path: `progressionTrees.${treeId}.nodes.${nodeId}`,
            message: `Duplicate node ID "${nodeId}" in tree "${treeId}"`,
          });
        }
        nodeIdDupes.add(node.id);
      }

      // 35. Required node refs must exist. requires is optional; present-but-not-an-array
      // ({} / 5 / null) must report, not throw on for...of.
      if (node.requires !== undefined && isArrayOrReport(
        node.requires,
        `progressionTrees.${treeId}.nodes.${nodeId}.requires`,
        errors,
      )) {
        for (const reqId of node.requires) {
          if (!nodeIds.has(reqId)) {
            errors.push({
              path: `progressionTrees.${treeId}.nodes.${nodeId}.requires`,
              message: `Node "${nodeId}" requires nonexistent node "${safeDisplay(reqId)}" in tree "${treeId}"`,
            });
          }
        }
      }
    }

    // 36. Unreachable nodes — a node is reachable/unlockable only when it IS a
    // root (no requires) or when EVERY node in its requires[] list is itself
    // reachable (F-003). This is a Kahn's-algorithm-style fixpoint: seed with
    // roots, then repeatedly unlock any node whose full requires[] is already
    // satisfied, until nothing new unlocks. It mirrors rule 19's dialogue
    // `reachable` Set + queue pattern, but is AND-gated (not OR) because
    // ProgressionNode.requires is a real prerequisite list, not a branch.
    //
    // The OLD check only verified `roots.length > 0` — it never walked the
    // graph, so a real root elsewhere in the tree masked a fully disconnected
    // requires-cycle island (e.g. "x requires y" + "y requires x", neither
    // ever reachable from any root). That island now correctly stays
    // unreached: neither node's prerequisites are ever satisfied.
    const roots = treeNodes.filter((n) => !Array.isArray(n.requires) || n.requires.length === 0);
    if (roots.length === 0 && treeNodes.length > 0) {
      errors.push({
        path: `progressionTrees.${treeId}`,
        message: `Progression tree "${treeId}" has no root nodes (all nodes have requirements). Omit requires or set requires: [] on at least one root node in progressionTrees["${treeId}"].nodes[].`,
      });
    } else {
      const reachable = new Set<string>(roots.map((n) => n.id).filter(isNonEmptyString));
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of treeNodes) {
          if (!isNonEmptyString(node.id) || reachable.has(node.id)) continue;
          const reqs = Array.isArray(node.requires) ? node.requires : [];
          if (reqs.length > 0 && reqs.every((r) => typeof r === 'string' && reachable.has(r))) {
            reachable.add(node.id);
            changed = true;
          }
        }
      }
      for (const node of treeNodes) {
        if (isNonEmptyString(node.id) && !reachable.has(node.id)) {
          errors.push({
            path: `progressionTrees.${treeId}.nodes.${node.id}`,
            message: `Node "${node.id}" in progression tree "${treeId}" is unreachable — its requirement chain never resolves back to a root node (check for a requires cycle or a dependency on a node that is itself unreachable).`,
          });
        }
      }
    }
  }

  // --- Asset validation ---

  // Asset kinds validated against VALID_ASSET_KINDS — module-level constant derived from AssetKind type
  const assetIds = new Set<string>();
  const assetMap = new Map<string, { kind: unknown }>();

  // 37. Asset ID uniqueness
  for (let i = 0; i < project.assets.length; i++) {
    const a = project.assets[i];
    const aId = safeDisplay(a.id);
    if (requireEntityId(a.id, 'assets', i, 'Asset', 'id', errors)) {
      if (assetIds.has(a.id)) {
        errors.push({ path: `assets.${aId}`, message: `Duplicate asset ID: ${aId}` });
      } else {
        // F-a79e2338: preserve the first declaration so duplicate IDs do not
        // mask kind mismatches on references.
        assetIds.add(a.id);
        assetMap.set(a.id, { kind: a.kind });
      }
    }
  }

  // 38. Asset path must be a non-empty string (non-strings must not throw on .trim())
  for (const a of project.assets) {
    if (!isNonEmptyString(a.path)) {
      const aId = safeDisplay(a.id);
      errors.push({ path: `assets.${aId}.path`, message: nonEmptyStringIssue(`Asset "${aId}"`, 'path', a.path) });
    }
  }

  // 39. Asset kind must be valid
  for (const a of project.assets) {
    if (!VALID_ASSET_KINDS.has(a.kind)) {
      const aId = safeDisplay(a.id);
      errors.push({
        path: `assets.${aId}.kind`,
        message: `Asset "${aId}" has unsupported kind "${safeDisplay(a.kind)}" (expected one of: ${VALID_ASSET_KINDS_ARRAY.join(', ')}).`,
      });
    }
  }

  // Helper: check asset ref exists and has correct kind.
  // Provides full source context (who references what, which field, expected kind)
  // so the user can locate and fix the issue quickly.
  //
  // Undefined refs are skipped — they express an unset optional asset binding.
  // Present falsy non-strings (false, 0, null) and empty strings are rejected (F-54cc965b).
  function checkAssetRef(refId: unknown, expectedKind: string, path: string, label: string) {
    if (refId === undefined) return;
    if (typeof refId !== 'string') {
      errors.push({
        path,
        message: `${label} asset reference must be a string when present (got ${describeValue(refId)}).`,
      });
      return;
    }
    if (!assetIds.has(refId)) {
      errors.push({
        path,
        message: `${label} references nonexistent asset "${refId}" (expected a "${expectedKind}" asset). Check that the asset ID is correct and exists in the assets array.`,
      });
      return;
    }
    const asset = assetMap.get(refId);
    if (asset && asset.kind !== expectedKind) {
      errors.push({
        path,
        message: `${label} references asset "${refId}" of kind "${safeDisplay(asset.kind)}", expected "${expectedKind}". Assign a "${expectedKind}" asset instead.`,
      });
    }
  }

  // 40-41. Zone asset refs
  for (const z of project.zones) {
    const zId = safeDisplay(z.id);
    checkAssetRef(z.backgroundId, 'background', `zones.${zId}.backgroundId`, `Zone "${zId}"`);
    checkAssetRef(z.tilesetId, 'tileset', `zones.${zId}.tilesetId`, `Zone "${zId}"`);
  }

  // 42-43. Entity asset refs
  for (const ep of project.entityPlacements) {
    const epId = safeDisplay(ep.entityId);
    checkAssetRef(ep.portraitId, 'portrait', `entityPlacements.${epId}.portraitId`, `Entity "${epId}"`);
    checkAssetRef(ep.spriteId, 'sprite', `entityPlacements.${epId}.spriteId`, `Entity "${epId}"`);
  }

  // 44. Item asset refs
  for (const ip of project.itemPlacements) {
    const ipId = safeDisplay(ip.itemId);
    checkAssetRef(ip.iconId, 'icon', `itemPlacements.${ipId}.iconId`, `Item "${ipId}"`);
  }

  // 45. Landmark asset refs
  for (const lm of project.landmarks) {
    const lmId = safeDisplay(lm.id);
    checkAssetRef(lm.iconId, 'icon', `landmarks.${lmId}.iconId`, `Landmark "${lmId}"`);
  }

  // 46. Orphaned assets (in manifest but unreferenced)
  const referencedAssetIds = new Set<string>();
  const recordAssetRef = (value: unknown) => {
    if (typeof value === 'string' && value.length > 0) referencedAssetIds.add(value);
  };
  for (const z of project.zones) {
    recordAssetRef(z.backgroundId);
    recordAssetRef(z.tilesetId);
    // 2.5D (v4.2.0): skyline + parallax assetRefs also count as valid references.
    recordAssetRef(z.skylineRef);
    recordAssetRef(z.skyAtmosphereRef);
    if (Array.isArray(z.parallaxLayers)) {
      for (const layer of z.parallaxLayers) {
        if (isPlainObjectValue(layer)) recordAssetRef(layer.assetRef);
      }
    }
  }
  for (const ep of project.entityPlacements) {
    recordAssetRef(ep.portraitId);
    recordAssetRef(ep.spriteId);
  }
  for (const ip of project.itemPlacements) {
    recordAssetRef(ip.iconId);
  }
  for (const lm of project.landmarks) {
    recordAssetRef(lm.iconId);
  }
  for (const a of project.assets) {
    if (isNonEmptyString(a.id) && !referencedAssetIds.has(a.id)) {
      errors.push({
        path: `assets.${a.id}`,
        message: `Asset "${a.id}" (${safeDisplay(a.kind)}) is not referenced by any zone, entity, item, or landmark (including 2.5D zone bindings skylineRef, skyAtmosphereRef, and parallaxLayers[].assetRef). Bind it to a placement or zone field, or remove the unused entry from assets[].`,
      });
    }
  }

  // --- Asset pack validation ---

  const packIds = new Set<string>();

  // 47. Pack ID uniqueness
  for (let i = 0; i < project.assetPacks.length; i++) {
    const pack = project.assetPacks[i];
    const packId = safeDisplay(pack.id);
    if (requireEntityId(pack.id, 'assetPacks', i, 'Asset pack', 'id', errors)) {
      if (packIds.has(pack.id)) {
        errors.push({ path: `assetPacks.${packId}`, message: `Duplicate asset pack ID: ${packId}` });
      }
      packIds.add(pack.id);
    }
  }

  // 48. Pack label must be a non-empty string (non-strings must not throw on .trim())
  for (const pack of project.assetPacks) {
    if (!isNonEmptyString(pack.label)) {
      const packId = safeDisplay(pack.id);
      errors.push({ path: `assetPacks.${packId}.label`, message: nonEmptyStringIssue(`Asset pack "${packId}"`, 'label', pack.label) });
    }
  }

  // 49. Pack version must be a non-empty string (non-strings must not throw on .trim())
  for (const pack of project.assetPacks) {
    if (!isNonEmptyString(pack.version)) {
      const packId = safeDisplay(pack.id);
      errors.push({ path: `assetPacks.${packId}.version`, message: nonEmptyStringIssue(`Asset pack "${packId}"`, 'version', pack.version) });
    }
  }

  // 50. Asset packId must reference existing pack (explicit !== undefined guard, F-54cc965b)
  for (const a of project.assets) {
    if (a.packId !== undefined) {
      const aId = safeDisplay(a.id);
      if (typeof a.packId !== 'string') {
        errors.push({
          path: `assets.${aId}.packId`,
          message: `Asset "${aId}" packId must be a string when present (got ${describeValue(a.packId)}).`,
        });
      } else if (!packIds.has(a.packId)) {
        errors.push({ path: `assets.${aId}.packId`, message: `Asset "${aId}" references nonexistent pack "${a.packId}"` });
      }
    }
  }

  // 51. Orphaned packs (no assets use this packId)
  const usedPackIds = new Set<string>();
  for (const a of project.assets) {
    if (typeof a.packId === 'string' && a.packId.length > 0) usedPackIds.add(a.packId);
  }
  for (const pack of project.assetPacks) {
    if (isNonEmptyString(pack.id) && !usedPackIds.has(pack.id)) {
      errors.push({
        path: `assetPacks.${pack.id}`,
        message: `Asset pack "${pack.id}" has no assets assigned to it. Set packId: "${pack.id}" on at least one entry in assets[], or remove the unused pack from assetPacks[].`,
      });
    }
  }

  // 52. Pack version must be valid semver format (x.y.z) — uses module-level SEMVER_PATTERN
  for (const pack of project.assetPacks) {
    if (isNonEmptyString(pack.version) && !SEMVER_PATTERN.test(pack.version)) {
      const packId = safeDisplay(pack.id);
      errors.push({ path: `assetPacks.${packId}.version`, message: `Asset pack "${packId}" version "${pack.version}" is not valid semver (expected x.y.z)` });
    }
  }

  // 53. 2.5D elevation range sanity — floor < ceiling, both must be finite.
  // Without the finite-number guard, NaN/Infinity slip through because
  // `!(NaN < Infinity)` evaluates true and would fail silently elsewhere.
  for (const zone of project.zones) {
    const zId = safeDisplay(zone.id);
    const rawElevationRange = (zone as { elevationRange?: unknown }).elevationRange;
    if (rawElevationRange !== undefined && !isPlainObjectValue(rawElevationRange)) {
      errors.push({
        path: `zones.${zId}.elevationRange`,
        message: `Expected "zones.${zId}.elevationRange" to be an object when present but got ${describeValue(rawElevationRange)}.`,
      });
    } else if (isPlainObjectValue(rawElevationRange)) {
      const { floor, ceiling } = zone.elevationRange!;
      if (!Number.isFinite(floor) || !Number.isFinite(ceiling)) {
        errors.push({
          path: `zones.${zId}.elevationRange`,
          message: `Zone "${zId}" elevationRange floor and ceiling must be finite numbers (got floor=${safeDisplay(floor)}, ceiling=${safeDisplay(ceiling)}).`,
        });
      } else if (!(floor < ceiling)) {
        errors.push({
          path: `zones.${zId}.elevationRange`,
          message: `Zone "${zId}" elevationRange requires floor (${floor}) < ceiling (${ceiling}).`,
        });
      }
    }
  }

  // 54. 2.5D parallax layer depth must be unique per zone.
  // Also validates assetRef resolves to an asset of kind 'background' or 'sprite'
  // (SCH-A-002) and that scrollFactor is finite in [0.0, 1.0] (SCH-A-003).
  // Present-but-not-an-array used to skip this rule entirely (F-9aaa76cf).
  for (const zone of project.zones) {
    const zId = safeDisplay(zone.id);
    if (zone.parallaxLayers === undefined) continue;
    if (!isArrayOrReport(zone.parallaxLayers, `zones.${zId}.parallaxLayers`, errors)) continue;
    if (zone.parallaxLayers.length === 0) continue;
    const seenDepths = new Map<number, string>();
    const seenIds = new Set<string>();
    const validLayers = filterPlainObjects(zone.parallaxLayers, `zones.${zId}.parallaxLayers`, errors);
    for (const layer of validLayers) {
      const layerId = safeDisplay(layer.id);
      // SCH-A-006: layer.id must be non-empty and not whitespace-only.
      // Checked before dedup so an empty id still errors informatively instead
      // of colliding under the dedup Set on the empty string.
      if (!isNonEmptyString(layer.id)) {
        errors.push({
          path: `zones.${zId}.parallaxLayers.${layerId}`,
          message: `Zone "${zId}" has a parallax layer with ${typeof layer.id !== 'string' || !layer.id ? 'missing' : 'whitespace-only'} id — provide a non-empty id.`,
        });
      } else if (seenIds.has(layer.id)) {
        errors.push({
          path: `zones.${zId}.parallaxLayers.${layerId}`,
          message: `Zone "${zId}" has duplicate parallax layer id "${layerId}".`,
        });
      } else {
        seenIds.add(layer.id);
      }
      // SCH-A-005: layer.depth must be a finite number. Without this guard
      // NaN/Infinity slip through dedup (NaN !== NaN) and break renderer sort.
      if (!Number.isFinite(layer.depth)) {
        errors.push({
          path: `zones.${zId}.parallaxLayers.${layerId}.depth`,
          message: `Zone "${zId}" parallax layer "${layerId}" depth (${safeDisplay(layer.depth)}) must be a finite number.`,
        });
      } else {
        const prior = seenDepths.get(layer.depth);
        if (prior !== undefined) {
          errors.push({
            path: `zones.${zId}.parallaxLayers.${layerId}.depth`,
            message: `Zone "${zId}" parallax layers "${prior}" and "${layerId}" share depth ${layer.depth}. Depth must be unique within a zone.`,
          });
        } else {
          seenDepths.set(layer.depth, layerId);
        }
      }

      // SCH-A-002: assetRef must resolve to a 'background' or 'sprite' asset.
      // checkAssetRef only supports a single expectedKind, so we inline the
      // two-kind variant here rather than extending the helper signature.
      const refId = layer.assetRef;
      const refPath = `zones.${zId}.parallaxLayers.${layerId}.assetRef`;
      const refLabel = `Zone "${zId}" parallax layer "${layerId}"`;
      if (refId === undefined || (typeof refId === 'string' && refId.trim().length === 0)) {
        errors.push({
          path: refPath,
          message: `${refLabel} is missing assetRef (expected a "background" or "sprite" asset).`,
        });
      } else if (typeof refId !== 'string') {
        errors.push({
          path: refPath,
          message: `${refLabel} assetRef must be a non-empty string (got ${describeValue(refId)}).`,
        });
      } else if (!assetIds.has(refId)) {
        errors.push({
          path: refPath,
          message: `${refLabel} references nonexistent asset "${refId}" (expected a "background" or "sprite" asset). Check that the asset ID is correct and exists in the assets array.`,
        });
      } else {
        const asset = assetMap.get(refId);
        if (asset && asset.kind !== 'background' && asset.kind !== 'sprite') {
          errors.push({
            path: refPath,
            message: `${refLabel} references asset "${refId}" of kind "${safeDisplay(asset.kind)}", expected "background" or "sprite". Assign a "background" or "sprite" asset instead.`,
          });
        }
      }

      // SCH-A-003: scrollFactor must be finite and within [0.0, 1.0] inclusive.
      // Rejects NaN, Infinity, negatives, and values > 1.
      const sf = layer.scrollFactor;
      if (!Number.isFinite(sf) || sf < 0 || sf > 1) {
        errors.push({
          path: `zones.${zId}.parallaxLayers.${layerId}.scrollFactor`,
          message: `Zone "${zId}" parallax layer "${layerId}" scrollFactor (${safeDisplay(sf)}) must be a finite number in [0.0, 1.0].`,
        });
      }
    }
  }

  // 55. 2.5D Zone.skylineRef — if set, must resolve to a 'background' asset.
  // (SCH-A-004) Mirrors the zone backgroundId/tilesetId pattern above.
  for (const zone of project.zones) {
    const zId = safeDisplay(zone.id);
    checkAssetRef(zone.skylineRef, 'background', `zones.${zId}.skylineRef`, `Zone "${zId}"`);
    checkAssetRef(zone.skyAtmosphereRef, 'background', `zones.${zId}.skyAtmosphereRef`, `Zone "${zId}"`);
  }

  // --- LootTable validation (SCH-FT-001) ---

  const lootTables = project.lootTables ?? [];
  const lootTableIds = new Set<string>();

  // 56. LootTable ID uniqueness
  for (let lti = 0; lti < lootTables.length; lti++) {
    const lt = lootTables[lti];
    const ltId = safeDisplay(lt.id);
    if (requireEntityId(lt.id, 'lootTables', lti, 'Loot table', 'id', errors)) {
      if (lootTableIds.has(lt.id)) {
        errors.push({ path: `lootTables.${ltId}`, message: `Duplicate loot table ID: ${ltId}` });
      }
      lootTableIds.add(lt.id);
    }

    if (!Array.isArray(lt.entries)) {
      errors.push({
        path: `lootTables.${ltId}.entries`,
        message: expectedArrayMessage(`lootTables.${ltId}.entries`, lt.entries),
      });
    } else if (lt.entries.length === 0) {
      errors.push({
        path: `lootTables.${ltId}.entries`,
        message: `Loot table "${ltId}" must contain at least one entry`,
      });
    }

    // 58 (rolls half): rolls >= 1 when provided.
    if (lt.rolls !== undefined) {
      if (!Number.isFinite(lt.rolls) || lt.rolls < 1) {
        errors.push({
          path: `lootTables.${ltId}.rolls`,
          message: `Loot table "${ltId}" rolls (${safeDisplay(lt.rolls)}) must be a finite number >= 1`,
        });
      }
    }

    if (!Array.isArray(lt.entries)) continue;
    for (let i = 0; i < lt.entries.length; i++) {
      const entry = lt.entries[i];
      if (!isPlainObjectValue(entry)) {
        errors.push({
          path: `lootTables.${ltId}.entries[${i}]`,
          message: `Expected "lootTables.${ltId}.entries[${i}]" to be an object but got ${describeValue(entry)}.`,
        });
        continue;
      }
      const entryItemId = safeDisplay(entry.itemId);
      // 57. Each entry's weight must be > 0 and finite.
      if (!Number.isFinite(entry.weight) || entry.weight <= 0) {
        errors.push({
          path: `lootTables.${ltId}.entries[${i}]`,
          message: `Loot table "${ltId}" entry "${entryItemId}" weight (${safeDisplay(entry.weight)}) must be a finite number > 0`,
        });
      }

      // 58 (quantity half): quantity.min <= quantity.max, both >= 0 and finite.
      const rawQuantity = (entry as { quantity?: unknown }).quantity;
      if (rawQuantity !== undefined && !isPlainObjectValue(rawQuantity)) {
        errors.push({
          path: `lootTables.${ltId}.entries[${i}].quantity`,
          message: `Expected "lootTables.${ltId}.entries[${i}].quantity" to be an object when present but got ${describeValue(rawQuantity)}.`,
        });
      } else if (isPlainObjectValue(rawQuantity)) {
        const { min, max } = entry.quantity!;
        if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < 0) {
          errors.push({
            path: `lootTables.${ltId}.entries[${i}].quantity`,
            message: `Loot table "${ltId}" entry "${entryItemId}" quantity min (${safeDisplay(min)}) and max (${safeDisplay(max)}) must be finite numbers >= 0`,
          });
        } else if (min > max) {
          errors.push({
            path: `lootTables.${ltId}.entries[${i}].quantity`,
            message: `Loot table "${ltId}" entry "${entryItemId}" quantity.min (${min}) must be <= quantity.max (${max})`,
          });
        }
      }

      // Entry condition reuses SpawnCondition grammar (F-54cc965b: validate unconditionally
      // so falsy non-strings like false, 0, null are rejected rather than skipped).
      const condErr = validateSpawnCondition(entry.condition);
      if (condErr) {
        errors.push({
          path: `lootTables.${ltId}.entries[${i}].condition`,
          message: `Loot table "${ltId}" entry "${entryItemId}": ${condErr}`,
        });
      }
    }
  }

  // ItemPlacement.lootTableId must reference an existing loot table when set (F-54cc965b).
  for (const ip of project.itemPlacements) {
    if (ip.lootTableId !== undefined) {
      const ipId = safeDisplay(ip.itemId);
      if (typeof ip.lootTableId !== 'string') {
        errors.push({
          path: `itemPlacements.${ipId}.lootTableId`,
          message: `Item "${ipId}" lootTableId must be a string when present (got ${describeValue(ip.lootTableId)}).`,
        });
      } else if (!lootTableIds.has(ip.lootTableId)) {
        errors.push({
          path: `itemPlacements.${ipId}.lootTableId`,
          message: `Item "${ipId}" references nonexistent loot table "${ip.lootTableId}"`,
        });
      }
    }
  }

  // LootTableEntry.itemId is an ItemPlacement.itemId OR a free-form engine id.
  // Do not require every lootable item to also be a world placement.

  // 59. EntityPlacement.spawnCondition grammar (SCH-FT-003).
  for (const ep of project.entityPlacements) {
    const condErr = validateSpawnCondition(ep.spawnCondition);
    if (condErr) {
      const epId = safeDisplay(ep.entityId);
      errors.push({
        path: `entityPlacements.${epId}.spawnCondition`,
        message: `Entity "${epId}": ${condErr}`,
      });
    }
  }

  // --- TransitionEntity validation (SCH-FT-004) ---

  const transitions = project.transitions ?? [];
  const transitionIds = new Set<string>();
  for (let i = 0; i < transitions.length; i++) {
    const t = transitions[i];
    const tId = safeDisplay(t.id);
    // 60. TransitionEntity id uniqueness.
    if (requireEntityId(t.id, 'transitions', i, 'Transition', 'id', errors)) {
      if (transitionIds.has(t.id)) {
        errors.push({ path: `transitions.${tId}`, message: `Duplicate transition ID: ${tId}` });
      }
      transitionIds.add(t.id);
    }

    // 61. type is a closed union — imported JSON can smuggle stray strings.
    if (!VALID_TRANSITION_TYPES.has(t.type)) {
      errors.push({
        path: `transitions.${tId}.type`,
        message: `Transition "${tId}" has unsupported type "${safeDisplay(t.type)}" (expected one of: ${[...VALID_TRANSITION_TYPES].join(', ')}).`,
      });
    }

    // 61b. zoneId + targetZoneId must reference existing zones.
    if (!zoneIds.has(t.zoneId)) {
      errors.push({
        path: `transitions.${tId}.zoneId`,
        message: `Transition "${tId}" in nonexistent zone "${safeDisplay(t.zoneId)}"`,
      });
    }
    if (!zoneIds.has(t.targetZoneId)) {
      errors.push({
        path: `transitions.${tId}.targetZoneId`,
        message: `Transition "${tId}" targets nonexistent zone "${safeDisplay(t.targetZoneId)}"`,
      });
    }

    // 62. durationSeconds must be finite and >= 0 when present.
    if (t.durationSeconds !== undefined) {
      if (!Number.isFinite(t.durationSeconds) || t.durationSeconds < 0) {
        errors.push({
          path: `transitions.${tId}.durationSeconds`,
          message: `Transition "${tId}" durationSeconds (${safeDisplay(t.durationSeconds)}) must be a finite number >= 0`,
        });
      }
    }
  }

  // --- Zone physics + sky + collision validation (SCH-FT-006, UE-FT-002, UE-FT-003) ---

  const VALID_COLLISION_TYPES = new Set(['walkable', 'water', 'hazard', 'void', 'custom']);

  for (const zone of project.zones) {
    const zId = safeDisplay(zone.id);
    // 63. gravityOverride must be finite when set (can be 0 for zero-g).
    if (zone.gravityOverride !== undefined && !Number.isFinite(zone.gravityOverride)) {
      errors.push({
        path: `zones.${zId}.gravityOverride`,
        message: `Zone "${zId}" gravityOverride (${safeDisplay(zone.gravityOverride)}) must be a finite number`,
      });
    }

    // 64. Sky + lighting metadata sanity (only when set).
    if (zone.directionalLightYaw !== undefined) {
      if (!Number.isFinite(zone.directionalLightYaw) || zone.directionalLightYaw < -360 || zone.directionalLightYaw > 360) {
        errors.push({
          path: `zones.${zId}.directionalLightYaw`,
          message: `Zone "${zId}" directionalLightYaw (${safeDisplay(zone.directionalLightYaw)}) must be finite and within [-360, 360]`,
        });
      }
    }
    if (zone.directionalLightPitch !== undefined) {
      if (!Number.isFinite(zone.directionalLightPitch) || zone.directionalLightPitch < -90 || zone.directionalLightPitch > 90) {
        errors.push({
          path: `zones.${zId}.directionalLightPitch`,
          message: `Zone "${zId}" directionalLightPitch (${safeDisplay(zone.directionalLightPitch)}) must be finite and within [-90, 90]`,
        });
      }
    }
    if (zone.skyLightIntensity !== undefined) {
      if (!Number.isFinite(zone.skyLightIntensity) || zone.skyLightIntensity < 0) {
        errors.push({
          path: `zones.${zId}.skyLightIntensity`,
          message: `Zone "${zId}" skyLightIntensity (${safeDisplay(zone.skyLightIntensity)}) must be finite and >= 0`,
        });
      }
    }

    // 65. collisionType runtime guard (TS enforces at compile time for authored code,
    // but imported JSON can still smuggle in stray strings).
    if (zone.collisionType !== undefined && !VALID_COLLISION_TYPES.has(zone.collisionType)) {
      errors.push({
        path: `zones.${zId}.collisionType`,
        message: `Zone "${zId}" has unsupported collisionType "${safeDisplay(zone.collisionType)}" (expected one of: walkable, water, hazard, void, custom)`,
      });
    }

    if (zone.physicsMode !== undefined && !VALID_PHYSICS_MODES.has(zone.physicsMode)) {
      errors.push({
        path: `zones.${zId}.physicsMode`,
        message: `Zone "${zId}" has unsupported physicsMode "${safeDisplay(zone.physicsMode)}" (expected one of: ${[...VALID_PHYSICS_MODES].join(', ')})`,
      });
    }
    if (zone.gravityDirection !== undefined && !VALID_GRAVITY_DIRECTIONS.has(zone.gravityDirection)) {
      errors.push({
        path: `zones.${zId}.gravityDirection`,
        message: `Zone "${zId}" has unsupported gravityDirection "${safeDisplay(zone.gravityDirection)}" (expected one of: ${[...VALID_GRAVITY_DIRECTIONS].join(', ')})`,
      });
    }
  }

  // --- World-modeling: strata + stratum links (SCH world-modeling slice 1) ---

  const strata = project.strata ?? [];
  const stratumIds = new Set<string>();

  // 66. Stratum ID uniqueness.
  for (let i = 0; i < strata.length; i++) {
    const s = strata[i];
    const sId = safeDisplay(s.id);
    if (requireEntityId(s.id, 'strata', i, 'Stratum', 'id', errors)) {
      if (stratumIds.has(s.id)) {
        errors.push({ path: `strata.${sId}`, message: `Duplicate stratum ID: ${sId}` });
      }
      stratumIds.add(s.id);
    }
  }

  // 67. Stratum zRange must be finite with floor < ceiling (mirrors elevationRange).
  for (const s of strata) {
    const sId = safeDisplay(s.id);
    const rawZRange = (s as { zRange?: unknown }).zRange;
    if (rawZRange !== undefined && !isPlainObjectValue(rawZRange)) {
      errors.push({
        path: `strata.${sId}.zRange`,
        message: `Expected "strata.${sId}.zRange" to be an object when present but got ${describeValue(rawZRange)}.`,
      });
    } else if (isPlainObjectValue(rawZRange)) {
      const { floor, ceiling } = s.zRange!;
      if (!Number.isFinite(floor) || !Number.isFinite(ceiling)) {
        errors.push({
          path: `strata.${sId}.zRange`,
          message: `Stratum "${sId}" zRange floor and ceiling must be finite numbers (got floor=${safeDisplay(floor)}, ceiling=${safeDisplay(ceiling)}).`,
        });
      } else if (!(floor < ceiling)) {
        errors.push({
          path: `strata.${sId}.zRange`,
          message: `Stratum "${sId}" zRange requires floor (${floor}) < ceiling (${ceiling}).`,
        });
      }
    }
  }

  // 68. Stratum order must be a finite number.
  for (const s of strata) {
    if (!Number.isFinite(s.order)) {
      const sId = safeDisplay(s.id);
      errors.push({
        path: `strata.${sId}.order`,
        message: `Stratum "${sId}" order (${safeDisplay(s.order)}) must be a finite number.`,
      });
    }
  }

  // 69. Stratum.visibleStrata must reference existing strata.
  for (const s of strata) {
    const sId = safeDisplay(s.id);
    if (!isOptionalArrayOrReport(s.visibleStrata, `strata.${sId}.visibleStrata`, errors)) continue;
    for (const vid of s.visibleStrata!) {
      if (!stratumIds.has(vid)) {
        errors.push({
          path: `strata.${sId}.visibleStrata`,
          message: `Stratum "${sId}" lists visible stratum "${safeDisplay(vid)}" that does not exist.`,
        });
      }
    }
  }

  // 70. Zone.stratumId must reference an existing stratum when set.
  for (const z of project.zones) {
    if (z.stratumId !== undefined && !stratumIds.has(z.stratumId)) {
      const zId = safeDisplay(z.id);
      errors.push({
        path: `zones.${zId}.stratumId`,
        message: `Zone "${zId}" references nonexistent stratum "${safeDisplay(z.stratumId)}".`,
      });
    }
  }

  // 71. StratumLink ID uniqueness.
  const stratumLinks = project.stratumLinks ?? [];
  const stratumLinkIds = new Set<string>();
  for (let i = 0; i < stratumLinks.length; i++) {
    const l = stratumLinks[i];
    const lId = safeDisplay(l.id);
    if (requireEntityId(l.id, 'stratumLinks', i, 'Stratum link', 'id', errors)) {
      if (stratumLinkIds.has(l.id)) {
        errors.push({ path: `stratumLinks.${lId}`, message: `Duplicate stratum link ID: ${lId}` });
      }
      stratumLinkIds.add(l.id);
    }
  }

  // 72. StratumLink endpoints must reference existing strata; anchor zones (when set) existing zones.
  for (const l of stratumLinks) {
    const lId = safeDisplay(l.id);
    if (!stratumIds.has(l.fromStratumId)) {
      errors.push({ path: `stratumLinks.${lId}.fromStratumId`, message: `Stratum link "${lId}" references nonexistent stratum "${safeDisplay(l.fromStratumId)}".` });
    }
    if (!stratumIds.has(l.toStratumId)) {
      errors.push({ path: `stratumLinks.${lId}.toStratumId`, message: `Stratum link "${lId}" references nonexistent stratum "${safeDisplay(l.toStratumId)}".` });
    }
    if (l.fromZoneId !== undefined && !zoneIds.has(l.fromZoneId)) {
      errors.push({ path: `stratumLinks.${lId}.fromZoneId`, message: `Stratum link "${lId}" anchors to nonexistent zone "${safeDisplay(l.fromZoneId)}".` });
    }
    if (l.toZoneId !== undefined && !zoneIds.has(l.toZoneId)) {
      errors.push({ path: `stratumLinks.${lId}.toZoneId`, message: `Stratum link "${lId}" anchors to nonexistent zone "${safeDisplay(l.toZoneId)}".` });
    }
  }

  // --- World-modeling: typed hazard definitions (SCH world-modeling slice 4) ---

  const VALID_HAZARD_TRIGGERS = new Set(['on-enter', 'per-turn', 'on-exit', 'timed']);
  const VALID_HAZARD_PASSABILITY = new Set(['yes', 'flying-only', 'never']);
  const VALID_HAZARD_EFFECT_KINDS = ['damage', 'status', 'ignite', 'instakill'] as const;
  const hazardDefs = project.hazardDefinitions ?? [];
  const hazardIds = new Set<string>();

  for (let hi = 0; hi < hazardDefs.length; hi++) {
    const h = hazardDefs[hi];
    const hId = safeDisplay(h.id);
    // 73. HazardDefinition ID uniqueness.
    if (requireEntityId(h.id, 'hazardDefinitions', hi, 'Hazard definition', 'id', errors)) {
      if (hazardIds.has(h.id)) {
        errors.push({ path: `hazardDefinitions.${hId}`, message: `Duplicate hazard ID: ${hId}` });
      }
      hazardIds.add(h.id);
    }

    // 74. Trigger must be a valid kind (TS guards authored code; imported JSON may not).
    if (!VALID_HAZARD_TRIGGERS.has(h.trigger)) {
      errors.push({ path: `hazardDefinitions.${hId}.trigger`, message: `Hazard "${hId}" has unsupported trigger "${safeDisplay(h.trigger)}" (expected on-enter, per-turn, on-exit, or timed).` });
    }

    // 75. Passability + moveCostDelta sanity when set.
    if (h.passable !== undefined && !VALID_HAZARD_PASSABILITY.has(h.passable)) {
      errors.push({ path: `hazardDefinitions.${hId}.passable`, message: `Hazard "${hId}" has unsupported passable "${safeDisplay(h.passable)}" (expected yes, flying-only, or never).` });
    }
    if (h.moveCostDelta !== undefined && !Number.isFinite(h.moveCostDelta)) {
      errors.push({ path: `hazardDefinitions.${hId}.moveCostDelta`, message: `Hazard "${hId}" moveCostDelta (${safeDisplay(h.moveCostDelta)}) must be a finite number.` });
    }

    // 76. Each effect must be well-formed for its kind (F-006). A `switch`
    // with a `default` arm gives compile-time exhaustiveness against future
    // HazardEffect variants AND a runtime catch-all for a `kind` that matches
    // none of the four known arms — the old if/else-if chain had no trailing
    // branch, so a garbled/typo'd/future kind silently produced zero errors.
    // 'instakill' is handled explicitly (no extra fields) so it is never
    // misflagged by that catch-all.
    if (!isArrayOrReport(h.effects, `hazardDefinitions.${hId}.effects`, errors)) {
      continue;
    }
    for (let i = 0; i < h.effects.length; i++) {
      const e = h.effects[i];
      const base = `hazardDefinitions.${hId}.effects[${i}]`;
      if (!isPlainObjectValue(e)) {
        errors.push({
          path: base,
          message: `Expected hazard "${hId}" effect at index ${i} to be an object but got ${describeValue(e)}.`,
        });
        continue;
      }
      switch (e.kind) {
        case 'damage': {
          if (!Number.isFinite(e.amount)) {
            errors.push({ path: base, message: `Hazard "${hId}" damage amount (${safeDisplay(e.amount)}) must be a finite number.` });
          }
          if (e.durationTicks !== undefined && (!Number.isFinite(e.durationTicks) || e.durationTicks < 0)) {
            errors.push({ path: base, message: `Hazard "${hId}" damage durationTicks (${safeDisplay(e.durationTicks)}) must be a finite number >= 0.` });
          }
          // F-006: tickOn is REQUIRED on a damage effect but was never checked.
          if (e.tickOn !== 'turn-start' && e.tickOn !== 'turn-end') {
            errors.push({ path: base, message: `Hazard "${hId}" damage effect has unsupported tickOn "${safeDisplay(e.tickOn)}" (expected turn-start or turn-end).` });
          }
          break;
        }
        case 'status': {
          if (!isNonEmptyString(e.statusId)) {
            errors.push({ path: base, message: `Hazard "${hId}" status effect has a missing statusId.` });
          }
          if (!Number.isFinite(e.chance) || e.chance < 0 || e.chance > 1) {
            errors.push({ path: base, message: `Hazard "${hId}" status chance (${safeDisplay(e.chance)}) must be a finite number in [0, 1].` });
          }
          if (e.stacking !== 'refresh' && e.stacking !== 'stack' && e.stacking !== 'ignore') {
            errors.push({
              path: base,
              message: `Hazard "${hId}" status effect has unsupported stacking "${safeDisplay(e.stacking)}" (expected refresh, stack, or ignore).`,
            });
          }
          break;
        }
        case 'ignite': {
          if (!Number.isFinite(e.igniteChance) || e.igniteChance < 0 || e.igniteChance > 1) {
            errors.push({ path: base, message: `Hazard "${hId}" igniteChance (${safeDisplay(e.igniteChance)}) must be a finite number in [0, 1].` });
          }
          break;
        }
        case 'instakill':
          // No extra fields to validate.
          break;
        default: {
          // Compile-time exhaustiveness: fails to type-check if HazardEffect
          // ever grows a fifth `kind` variant without a case above. `never` has
          // no properties, so read `.kind` back off a widened cast — the
          // runtime value is whatever garbage/future data actually arrived.
          const _exhaustive: never = e;
          const unknownKind = (_exhaustive as { kind?: unknown }).kind;
          errors.push({
            path: base,
            message: `Hazard "${hId}" has an unsupported effect kind "${safeDisplay(unknownKind)}" (expected one of: ${VALID_HAZARD_EFFECT_KINDS.join(', ')}).`,
          });
        }
      }
    }
  }

  // 77. Zone.hazardRefs must reference existing hazard definitions.
  for (const z of project.zones) {
    const zId = safeDisplay(z.id);
    if (!isOptionalArrayOrReport(z.hazardRefs, `zones.${zId}.hazardRefs`, errors)) continue;
    for (const ref of z.hazardRefs!) {
      if (!hazardIds.has(ref)) {
        errors.push({ path: `zones.${zId}.hazardRefs`, message: `Zone "${zId}" references nonexistent hazard "${safeDisplay(ref)}".` });
      }
    }
  }

  // 78. Zone entry gates — valid mode + every condition is a legal SpawnCondition.
  const VALID_GATE_MODES = new Set(['hard', 'soft']);
  for (const z of project.zones) {
    const zId = safeDisplay(z.id);
    const rawGate = (z as { entryGate?: unknown }).entryGate;
    if (rawGate === undefined) continue;
    if (!isPlainObjectValue(rawGate)) {
      errors.push({
        path: `zones.${zId}.entryGate`,
        message: `Expected "zones.${zId}.entryGate" to be an object when present but got ${describeValue(rawGate)}.`,
      });
      continue;
    }
    const gate = z.entryGate!;
    if (!VALID_GATE_MODES.has(gate.mode)) {
      errors.push({ path: `zones.${zId}.entryGate.mode`, message: `Zone "${zId}" entry gate has unsupported mode "${safeDisplay(gate.mode)}" (expected hard or soft).` });
    }
    if (!Array.isArray(gate.conditions)) {
      errors.push({
        path: `zones.${zId}.entryGate.conditions`,
        message: expectedArrayMessage(`zones.${zId}.entryGate.conditions`, gate.conditions),
      });
    } else if (gate.conditions.length === 0) {
      errors.push({ path: `zones.${zId}.entryGate.conditions`, message: `Zone "${zId}" entry gate must have at least one condition.` });
    } else {
      for (let i = 0; i < gate.conditions.length; i++) {
        const condErr = validateSpawnCondition(gate.conditions[i]);
        if (condErr) {
          errors.push({ path: `zones.${zId}.entryGate.conditions[${i}]`, message: `Zone "${zId}" entry gate: ${condErr}` });
        }
      }
    }
  }

  // --- World visual + economy layer validation (F-001, CRITICAL) ---
  //
  // craftingStations, marketNodes, tilesets, tileLayers, props, propPlacements,
  // and ambientLayers are required WorldProject fields (the structural guard
  // at the top of this function now enforces their array-ness) but previously
  // received NO further validation at all — no id-uniqueness, no
  // cross-reference checks anywhere in this ~80-rule pipeline. This section
  // brings them up to the same standard every other required-array field
  // already gets.

  // 79. CraftingStation ID uniqueness + zoneId existence.
  const craftingStationIds = new Set<string>();
  for (let i = 0; i < project.craftingStations.length; i++) {
    const cs = project.craftingStations[i];
    const csId = safeDisplay(cs.id);
    if (requireEntityId(cs.id, 'craftingStations', i, 'Crafting station', 'id', errors)) {
      if (craftingStationIds.has(cs.id)) {
        errors.push({ path: `craftingStations.${csId}`, message: `Duplicate crafting station ID: ${csId}` });
      }
      craftingStationIds.add(cs.id);
    }
    if (!zoneIds.has(cs.zoneId)) {
      errors.push({ path: `craftingStations.${csId}.zoneId`, message: `Crafting station "${csId}" in nonexistent zone "${safeDisplay(cs.zoneId)}"` });
    }
  }

  // 80. MarketNode ID uniqueness + zoneId + merchantEntityId existence.
  const marketNodeIds = new Set<string>();
  const entityPlacementIds = new Set(project.entityPlacements.map((ep) => ep.entityId).filter(isNonEmptyString));
  for (let i = 0; i < project.marketNodes.length; i++) {
    const mn = project.marketNodes[i];
    const mnId = safeDisplay(mn.id);
    if (requireEntityId(mn.id, 'marketNodes', i, 'Market node', 'id', errors)) {
      if (marketNodeIds.has(mn.id)) {
        errors.push({ path: `marketNodes.${mnId}`, message: `Duplicate market node ID: ${mnId}` });
      }
      marketNodeIds.add(mn.id);
    }
    if (!zoneIds.has(mn.zoneId)) {
      errors.push({ path: `marketNodes.${mnId}.zoneId`, message: `Market node "${mnId}" in nonexistent zone "${safeDisplay(mn.zoneId)}"` });
    }
    if (mn.merchantEntityId !== undefined) {
      if (typeof mn.merchantEntityId !== 'string') {
        errors.push({
          path: `marketNodes.${mnId}.merchantEntityId`,
          message: `Market node "${mnId}" merchantEntityId must be a string when present (got ${describeValue(mn.merchantEntityId)}).`,
        });
      } else if (!entityPlacementIds.has(mn.merchantEntityId)) {
        errors.push({ path: `marketNodes.${mnId}.merchantEntityId`, message: `Market node "${mnId}" references nonexistent merchant entity "${mn.merchantEntityId}"` });
      }
    }
    if (!Number.isFinite(mn.priceModifier)) {
      errors.push({
        path: `marketNodes.${mnId}.priceModifier`,
        message: `Market node "${mnId}" priceModifier (${safeDisplay(mn.priceModifier)}) must be a finite number.`,
      });
    }
  }

  // 81. Tileset ID uniqueness.
  const tilesetIds = new Set<string>();
  for (let i = 0; i < project.tilesets.length; i++) {
    const ts = project.tilesets[i];
    const tsId = safeDisplay(ts.id);
    if (requireEntityId(ts.id, 'tilesets', i, 'Tileset', 'id', errors)) {
      if (tilesetIds.has(ts.id)) {
        errors.push({ path: `tilesets.${tsId}`, message: `Duplicate tileset ID: ${tsId}` });
      }
      tilesetIds.add(ts.id);
    }
  }

  // 82. TileDefinition ID uniqueness (global across all tilesets — TileLayer's
  // TilePlacement.tileId references tile ids in a single flat namespace with
  // no tileset scoping) and TileDefinition.tilesetId must reference an
  // existing tileset.
  const tileDefinitionIds = new Set<string>();
  for (const ts of project.tilesets) {
    const tsId = safeDisplay(ts.id);
    if (!isArrayOrReport(ts.tiles, `tilesets.${tsId}.tiles`, errors)) continue;
    const validTiles = filterPlainObjects(ts.tiles, `tilesets.${tsId}.tiles`, errors);
    for (let i = 0; i < validTiles.length; i++) {
      const td = validTiles[i];
      const tdId = safeDisplay(td.id);
      if (requireEntityId(td.id, `tilesets.${tsId}.tiles`, i, `Tile definition in tileset "${tsId}"`, 'id', errors)) {
        if (tileDefinitionIds.has(td.id)) {
          errors.push({ path: `tilesets.${tsId}.tiles.${tdId}`, message: `Duplicate tile definition ID: ${tdId}` });
        }
        tileDefinitionIds.add(td.id);
      }
      if (!tilesetIds.has(td.tilesetId)) {
        errors.push({ path: `tilesets.${tsId}.tiles.${tdId}.tilesetId`, message: `Tile "${tdId}" references nonexistent tileset "${safeDisplay(td.tilesetId)}"` });
      } else if (isNonEmptyString(ts.id) && td.tilesetId !== ts.id) {
        errors.push({
          path: `tilesets.${tsId}.tiles.${tdId}.tilesetId`,
          message: `Tile "${tdId}" in tileset "${tsId}" declares mismatched tilesetId "${safeDisplay(td.tilesetId)}" (expected "${tsId}").`,
        });
      }
    }
  }

  // 83. TileLayer ID uniqueness + TilePlacement.tileId existence (against the
  // global tile-definition id set built above).
  const tileLayerIds = new Set<string>();
  for (let i = 0; i < project.tileLayers.length; i++) {
    const tl = project.tileLayers[i];
    const tlId = safeDisplay(tl.id);
    if (requireEntityId(tl.id, 'tileLayers', i, 'Tile layer', 'id', errors)) {
      if (tileLayerIds.has(tl.id)) {
        errors.push({ path: `tileLayers.${tlId}`, message: `Duplicate tile layer ID: ${tlId}` });
      }
      tileLayerIds.add(tl.id);
    }
    if (!isArrayOrReport(tl.tiles, `tileLayers.${tlId}.tiles`, errors)) continue;
    for (const placement of filterPlainObjects(tl.tiles, `tileLayers.${tlId}.tiles`, errors)) {
      if (!tileDefinitionIds.has(placement.tileId)) {
        errors.push({ path: `tileLayers.${tlId}.tiles`, message: `Tile layer "${tlId}" references nonexistent tile "${safeDisplay(placement.tileId)}"` });
      }
    }
  }

  // 84. PropDefinition ID uniqueness.
  const propDefinitionIds = new Set<string>();
  for (let i = 0; i < project.props.length; i++) {
    const pd = project.props[i];
    const pdId = safeDisplay(pd.id);
    if (requireEntityId(pd.id, 'props', i, 'Prop definition', 'id', errors)) {
      if (propDefinitionIds.has(pd.id)) {
        errors.push({ path: `props.${pdId}`, message: `Duplicate prop definition ID: ${pdId}` });
      }
      propDefinitionIds.add(pd.id);
    }
  }

  // 85. PropPlacement ID uniqueness + propId / zoneId (when set) existence.
  const propPlacementIds = new Set<string>();
  for (let i = 0; i < project.propPlacements.length; i++) {
    const pp = project.propPlacements[i];
    const ppId = safeDisplay(pp.id);
    if (requireEntityId(pp.id, 'propPlacements', i, 'Prop placement', 'id', errors)) {
      if (propPlacementIds.has(pp.id)) {
        errors.push({ path: `propPlacements.${ppId}`, message: `Duplicate prop placement ID: ${ppId}` });
      }
      propPlacementIds.add(pp.id);
    }
    if (!propDefinitionIds.has(pp.propId)) {
      errors.push({ path: `propPlacements.${ppId}.propId`, message: `Prop placement "${ppId}" references nonexistent prop definition "${safeDisplay(pp.propId)}"` });
    }
    if (pp.zoneId !== undefined && !zoneIds.has(pp.zoneId)) {
      errors.push({ path: `propPlacements.${ppId}.zoneId`, message: `Prop placement "${ppId}" in nonexistent zone "${safeDisplay(pp.zoneId)}"` });
    }
  }

  // 86. AmbientLayer ID uniqueness + zoneIds[] existence.
  const ambientLayerIds = new Set<string>();
  for (let i = 0; i < project.ambientLayers.length; i++) {
    const al = project.ambientLayers[i];
    const alId = safeDisplay(al.id);
    if (requireEntityId(al.id, 'ambientLayers', i, 'Ambient layer', 'id', errors)) {
      if (ambientLayerIds.has(al.id)) {
        errors.push({ path: `ambientLayers.${alId}`, message: `Duplicate ambient layer ID: ${alId}` });
      }
      ambientLayerIds.add(al.id);
    }
    if (!isArrayOrReport(al.zoneIds, `ambientLayers.${alId}.zoneIds`, errors)) continue;
    for (const zid of al.zoneIds) {
      if (!zoneIds.has(zid)) {
        errors.push({ path: `ambientLayers.${alId}.zoneIds`, message: `Ambient layer "${alId}" references nonexistent zone "${safeDisplay(zid)}"` });
      }
    }
    if (!VALID_AMBIENT_LAYER_TYPES.has(al.type)) {
      errors.push({
        path: `ambientLayers.${alId}.type`,
        message: `Ambient layer "${alId}" has unsupported type "${safeDisplay(al.type)}" (expected one of: ${[...VALID_AMBIENT_LAYER_TYPES].join(', ')}).`,
      });
    }
    if (!Number.isFinite(al.intensity)) {
      errors.push({
        path: `ambientLayers.${alId}.intensity`,
        message: `Ambient layer "${alId}" intensity (${safeDisplay(al.intensity)}) must be a finite number.`,
      });
    }
  }

  // 87. Building ID uniqueness + zoneId / interiorZoneId existence.
  // interiorZoneId is the field town.ts's own header calls the link "from the
  // town map to the interiors layer" — functionally the same thing as
  // TransitionEntity.targetZoneId, which rule 61 already checks. Unchecked, a
  // typo'd interiorZoneId means the player enters a building and arrives
  // nowhere, with validateProject reporting the project clean.
  const buildings = project.buildings ?? [];
  const buildingIds = new Set<string>();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const bId = safeDisplay(b.id);
    if (requireEntityId(b.id, 'buildings', i, 'Building', 'id', errors)) {
      if (buildingIds.has(b.id)) {
        errors.push({ path: `buildings.${bId}`, message: `Duplicate building ID: ${bId}` });
      }
      buildingIds.add(b.id);
    }
    if (b.zoneId !== undefined && !zoneIds.has(b.zoneId)) {
      errors.push({ path: `buildings.${bId}.zoneId`, message: `Building "${bId}" in nonexistent zone "${safeDisplay(b.zoneId)}"` });
    }
    if (b.interiorZoneId !== undefined && !zoneIds.has(b.interiorZoneId)) {
      errors.push({ path: `buildings.${bId}.interiorZoneId`, message: `Building "${bId}" enters nonexistent interior zone "${safeDisplay(b.interiorZoneId)}"` });
    }
    if (!Number.isFinite(b.width) || b.width <= 0) {
      errors.push({
        path: `buildings.${bId}.width`,
        message: `Building "${bId}" width (${safeDisplay(b.width)}) must be a finite number > 0.`,
      });
    }
    if (!Number.isFinite(b.height) || b.height <= 0) {
      errors.push({
        path: `buildings.${bId}.height`,
        message: `Building "${bId}" height (${safeDisplay(b.height)}) must be a finite number > 0.`,
      });
    }
  }

  // 88. Hub ID uniqueness + zoneId (required) + connectedZoneIds[] existence.
  const hubs = project.hubs ?? [];
  const hubIds = new Set<string>();
  for (let i = 0; i < hubs.length; i++) {
    const h = hubs[i];
    const hId = safeDisplay(h.id);
    if (requireEntityId(h.id, 'hubs', i, 'Hub', 'id', errors)) {
      if (hubIds.has(h.id)) {
        errors.push({ path: `hubs.${hId}`, message: `Duplicate hub ID: ${hId}` });
      }
      hubIds.add(h.id);
    }
    if (!zoneIds.has(h.zoneId)) {
      errors.push({ path: `hubs.${hId}.zoneId`, message: `Hub "${hId}" anchored to nonexistent zone "${safeDisplay(h.zoneId)}"` });
    }
    if (!isArrayOrReport(h.connectedZoneIds, `hubs.${hId}.connectedZoneIds`, errors)) continue;
    for (const zid of h.connectedZoneIds) {
      if (!zoneIds.has(zid)) {
        errors.push({ path: `hubs.${hId}.connectedZoneIds`, message: `Hub "${hId}" serves nonexistent zone "${safeDisplay(zid)}"` });
      }
    }
  }

  // 89. Stronghold ID uniqueness + zoneId (required) + garrisonEntityIds[]
  // existence + defenseLevel finiteness. factionId is deliberately NOT checked:
  // there is no faction registry in the schema (factions exist only as
  // FactionPresence.factionId strings scoped to districts), so a stronghold
  // held by a faction with no district presence is legitimately authorable.
  const strongholds = project.strongholds ?? [];
  const strongholdIds = new Set<string>();
  for (let i = 0; i < strongholds.length; i++) {
    const s = strongholds[i];
    const sId = safeDisplay(s.id);
    if (requireEntityId(s.id, 'strongholds', i, 'Stronghold', 'id', errors)) {
      if (strongholdIds.has(s.id)) {
        errors.push({ path: `strongholds.${sId}`, message: `Duplicate stronghold ID: ${sId}` });
      }
      strongholdIds.add(s.id);
    }
    if (!zoneIds.has(s.zoneId)) {
      errors.push({ path: `strongholds.${sId}.zoneId`, message: `Stronghold "${sId}" in nonexistent zone "${safeDisplay(s.zoneId)}"` });
    }
    if (isArrayOrReport(s.garrisonEntityIds, `strongholds.${sId}.garrisonEntityIds`, errors)) {
      for (const eid of s.garrisonEntityIds) {
        if (!entityPlacementIds.has(eid)) {
          errors.push({ path: `strongholds.${sId}.garrisonEntityIds`, message: `Stronghold "${sId}" garrisons nonexistent entity "${safeDisplay(eid)}"` });
        }
      }
    }
    if (!Number.isFinite(s.defenseLevel) || s.defenseLevel < 0) {
      errors.push({ path: `strongholds.${sId}.defenseLevel`, message: `Stronghold "${sId}" has invalid defenseLevel ${safeDisplay(s.defenseLevel)} — expected a finite number >= 0` });
    }
  }

  return finishResult(errors, verbose);
}
