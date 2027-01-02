/**
 * export.ts — Full export pipeline: WorldProject → ContentPack + GameManifest + PackMetadata
 *
 * ## Export Pipeline Architecture
 *
 * The export pipeline converts a {@link WorldProject} into engine-compatible artifacts:
 *
 * 1. **Validation** — The project is validated via `validateProject`. Invalid projects
 *    produce an {@link ExportError} and halt the pipeline.
 *
 * 2. **Per-domain conversion** — Each domain is converted by a dedicated converter:
 *    - `convertZones` → engine `ZoneDefinition[]`
 *    - `convertDistricts` → engine `DistrictDefinition[]`
 *    - `convertEntities` → engine `EntityBlueprint[]`
 *    - `convertItems` → engine `ItemDefinition[]`
 *    - `convertDialogues` → engine `DialogueDefinition[]`
 *    - `convertPlayerTemplate` → engine player template
 *    - `convertBuildCatalog` → engine build catalog
 *    - `convertProgressionTrees` → engine progression trees
 *
 * 3. **Manifest + metadata** — `convertManifest` and `convertPackMeta` produce the
 *    engine's `GameManifest` and `PackMetadata` from project-level fields.
 *
 * 4. **Asset binding collection** — Asset references (backgrounds, sprites, icons)
 *    are collected into an {@link AssetBindingMap} for round-trip preservation.
 *
 * 5. **Result assembly** — All pieces are combined into an {@link ExportResult}.
 *
 * ## How to Add a Custom Export Target
 *
 * 1. Create a new converter module (e.g. `convert-my-target.ts`) that accepts a
 *    {@link WorldProject} and returns your target format.
 * 2. If your target needs the full pipeline output, write a wrapper around
 *    {@link exportToEngine} that post-processes the {@link ExportResult}.
 * 3. If your target needs a completely different pipeline, write a new top-level
 *    export function following the same validate → convert → assemble pattern.
 * 4. Re-export your new function/types from `index.ts`.
 *
 * @module export
 */

import type { WorldProject, ValidationError, AssetEntry, AssetPack, EncounterAnchor, FactionPresence, PressureHotspot, HazardDefinition, CraftingStation, MarketNode, Building, Hub, Stronghold, Stratum, StratumLink, TransitionEntity } from '@world-forge/schema';
import { validateProject, SCHEMA_VERSION } from '@world-forge/schema';
import type { EntityBlueprint, DialogueDefinition, ProgressionTreeDefinition } from '@ai-rpg-engine/content-schema';
import type { GameManifest } from '@ai-rpg-engine/core';
import type { PackMetadata } from '@ai-rpg-engine/pack-registry';
import type { ItemDefinition } from '@ai-rpg-engine/equipment';

import { convertZones, type ExportedZone } from './convert-zones.js';
import { convertDistricts, type ExportedDistrict } from './convert-districts.js';
import { convertFactions, type ExportedFactionRecord } from './convert-factions.js';
import { convertEntities } from './convert-entities.js';
import { convertPlacements, type ExportedPlacement } from './convert-placements.js';
import { convertItems } from './convert-items.js';
import { convertItemPlacements, type ExportedItemPlacement } from './convert-item-placements.js';
import { convertConnections, type ExportedConnection } from './convert-connections.js';
import { convertSpawnPoints, type ExportedSpawnPoint } from './convert-spawn-points.js';
import { convertLandmarks, type ExportedLandmark } from './convert-landmarks.js';
import { convertLootTables, type ExportedLootTable } from './convert-loot-tables.js';
import { convertDialogues, listAiRpgDialogueSpeakerBlockers, type AiRpgDialogueSpeakerBlocker } from './convert-dialogues.js';
import { convertPlayerTemplate, type ExportedPlayerTemplate } from './convert-player-template.js';
import { convertBuildCatalog, type ExportedBuildCatalog } from './convert-build-catalog.js';
import { convertProgressionTrees } from './convert-progression-trees.js';
import { convertManifest, convertPackMeta } from './convert-pack.js';
import { computeContentHashV2 } from './content-hash.js';
import { cloneAndSortJson } from './json-clone.js';
import { buildFidelityReport, type FidelityEntry, type FidelityReport } from './fidelity.js';
import {
  evaluateSemanticPolicy,
  resolveMappingAction,
  type SemanticPolicyBlocker,
  type SemanticPolicyInput,
  type SemanticPolicySummary,
  type SemanticPolicyVerdict,
} from './semantic-policy.js';
import {
  convertEncounterAnchors,
  listAiRpgEncounterAdjustments,
  listAiRpgEncounterBlockers,
  type AiRpgEncounterAdjustment,
  type AiRpgEncounterBlocker,
} from './encounter-types.js';

// AIR-FT-005: Schema version is imported directly from @world-forge/schema
// as SCHEMA_VERSION. This is browser-safe (no node:module dependency) and
// guaranteed to match the schema this build was linked against.
function resolveSchemaVersion(): string {
  return SCHEMA_VERSION;
}

/**
 * Export profile controls how much diagnostic metadata is emitted.
 *
 * - `'release'` (default) — minimal, stable, deterministic output suitable for
 *   shipping. No `ExportResult.debug` metadata. Fidelity entries are emitted
 *   normally.
 * - `'debug'` — attaches diagnostic metadata (timestamp, schemaVersion,
 *   sourceProjectId, fidelityVerbose: true) to `ExportResult.debug` (never on
 *   `ContentPack`, so engine `runLoadGate` key allowlists continue to pass)
 *   and instructs downstream consumers to preserve every fidelity entry (no
 *   level filtering). Still deterministic for a fixed project + fixed timestamp.
 */
export type ExportProfile = 'debug' | 'release';

/** Optional settings for {@link exportToEngine}. */
export interface ExportOptions {
  /** Export profile — `'release'` by default. */
  profile?: ExportProfile;
  /**
   * Override the timestamp used in the debug block. Only consulted when
   * `profile === 'debug'`. Defaults to `new Date().toISOString()`. Tests and
   * reproducible pipelines can pin this to get byte-identical output across
   * runs.
   */
  debugTimestamp?: string;
  /**
   * Include `schemaVersion` in the ContentPack (AIR-FT-005). Defaults to
   * `true`. When `true`, the version is pulled from `@world-forge/schema`'s
   * `package.json`.
   */
  emitSchemaVersion?: boolean;
  /**
   * Scoped 4-tier semantic mapping policy (`'legacy'`, `'strict'`, or a
   * fine-grained {@link SemanticPolicyConfig}). Defaults to `'legacy'` for
   * 100% backward-compatible wire output while still recording structured
   * `policyVerdicts` in `FidelityReport`.
   */
  semanticPolicy?: SemanticPolicyInput;
}

/**
 * Debug metadata block attached to `ExportResult.debug` (and written by the CLI
 * to `debug.json` beside `content-pack.json`) when `profile === 'debug'`.
 *
 * Kept off `ContentPack` because `@ai-rpg-engine/content-schema`'s
 * `ALLOWED_PACK_KEYS` rejects unknown top-level keys (`F-7cbe757d`).
 *
 * Field ordering here (timestamp → schemaVersion → sourceProjectId →
 * fidelityVerbose) is stable across runs — JSON.stringify preserves object
 * insertion order, so identical inputs produce byte-identical output.
 */
export interface ExportDebugBlock {
  timestamp: string;
  schemaVersion: string;
  sourceProjectId: string;
  fidelityVerbose: true;
}

export type ContentPack = {
  /** Schema version pulled from `@world-forge/schema`. Omitted when `emitSchemaVersion: false`. */
  schemaVersion?: string;
  entities: EntityBlueprint[];
  /**
   * WHERE the entities stand (C3/P1). Closes C0 §2's single most consequential
   * drop: `EntityBlueprint` has no location field, so before this key an
   * exported pack knew every NPC and where none of them stood.
   *
   * A separate channel rather than a field on the blueprint, because a blueprint
   * is a template and the engine's spawn system clones templates per instance.
   */
  placements: ExportedPlacement[];
  /** `ExportedZone`, not `ZoneDefinition` — the C3/P2 `entryGate` field lives on engine `main` and is unpublished. */
  zones: ExportedZone[];
  /**
   * F-2d93b8d0 — typed inter-zone edges (kind / bidirectional / compiled
   * condition / label). Zone.neighbors still cross on each zone; this channel
   * is the graph the engine's space model actually walks.
   */
  connections: ExportedConnection[];
  /** `ExportedDistrict`, not stock `DistrictDefinition` — F-229409a8 adds economyProfile. */
  districts: ExportedDistrict[];
  dialogues: DialogueDefinition[];
  items: ItemDefinition[];
  /**
   * F-42772fc9 — WHERE the items stand. ItemDefinition is the catalog;
   * this channel carries zoneId / grid / container / lootTableId / hidden.
   */
  itemPlacements: ExportedItemPlacement[];
  playerTemplate?: ExportedPlayerTemplate;
  /**
   * F-0e432e10 — spawn records (id, zoneId, isDefault, grid). playerTemplate.spawnPointId
   * is a pointer into this array, not a dangling string.
   */
  spawnPoints: ExportedSpawnPoint[];
  buildCatalog?: ExportedBuildCatalog;
  progressionTrees: ProgressionTreeDefinition[];
  encounterAnchors: EncounterAnchor[];
  /**
   * Engine-facing faction registry derived from `project.factionPresences`,
   * hydrated into `WorldState.factions` by `applyContentPack` so district
   * `controllingFaction` pointers and entity faction bindings resolve at runtime.
   * Omitted when no faction presences are authored.
   */
  factions?: Record<string, ExportedFactionRecord>;
  factionPresences: FactionPresence[];
  pressureHotspots: PressureHotspot[];
  /**
   * C3/P3 — TYPED hazard definitions, the vocabulary that lets hazard data MEAN
   * something. C0 §9: "the highest-value single item, because it closes a
   * structural hole rather than a wire hole." Zones bind by id via `hazardRefs`.
   */
  hazardDefinitions: HazardDefinition[];
  /**
   * F-ee46a52c (swarm wave-2) — CLOSED. `WorldProject.lootTables` was read
   * NOWHERE in this package: no key on `ContentPack`, no warning at export,
   * a complete silent drop of an entire authored subsystem despite the
   * schema validating loot tables extensively (duplicate-id checks,
   * SpawnCondition-grammar entry conditions, two-way referential integrity
   * with `itemPlacements[].lootTableId` — packages/schema/src/validate.ts
   * lines 888-975).
   *
   * A RAW PASS-THROUGH, deliberately — the same class as `factionPresences`,
   * `pressureHotspots`, and `encounterAnchors` above: the engine has no
   * `LootTable`-shaped type of its own to convert INTO (confirmed: zero hits
   * for `LootTable`/`loot` across every installed `@ai-rpg-engine/*` .d.ts),
   * so there is nothing to mirror convert-progression-trees.ts's per-field
   * reconstruction against. `entries[].itemId` needs no remapping either:
   * convertItems already emits items keyed by the same `itemId` the author
   * used, so a loot table's references resolve into `items[]` unchanged.
   *
   * `entries[].condition` crosses as the RAW authored SpawnCondition-grammar
   * string, uncompiled — unlike zone exits / entryGate / entity placements,
   * which compile through `parseSpawnCondition`. That is a deliberate
   * narrower scope, not an oversight: the engine has no loot-table reader yet
   * to define what shape it expects, so compiling now would guess at a
   * contract that does not exist. Revisit when the engine actually consumes
   * this channel.
   */
  lootTables: ExportedLootTable[];
  /**
   * F-3c90bcc5 — landmarks as a first-class pack channel (id, name, zoneId,
   * interactionType, tags, description, grid). iconId still lives in
   * assetBindings when present.
   */
  landmarks: ExportedLandmark[];
  /**
   * F-5dcb8b8a — remaining v4.3–v4.5 spatial subsystems. Raw pass-through
   * like buildings: the engine has no Stratum/Transition type yet.
   */
  strata: Stratum[];
  stratumLinks: StratumLink[];
  transitions: TransitionEntity[];
  /**
   * F-f216da1a (swarm wave-4) — CLOSED. `WorldProject.craftingStations` and
   * `WorldProject.marketNodes` were read NOWHERE in this package: no key on
   * `ContentPack`, no warning at export, no fidelity entry — despite BOTH
   * being REQUIRED (not optional, unlike `lootTables` above) `WorldProject`
   * fields, validated extensively (duplicate-id checks, dangling-zone checks,
   * and for marketNodes a dangling-merchant-entity check —
   * packages/schema/src/validate.ts lines 1382-1414). An author who places
   * stations/nodes in the editor's Economy panel got a ContentPack with zero
   * warnings and zero fidelity entries mentioning either field — the same
   * silent-drop shape as the already-fixed F-ee46a52c (`lootTables`).
   *
   * RAW PASS-THROUGH, same class as `lootTables`: this package's own
   * `ContentPack` has no dedicated station/market vocabulary of its own to
   * convert INTO, so there is nothing to mirror a per-field converter
   * against. UNLIKE `lootTables`, no `?? []` here — both fields are
   * REQUIRED on `WorldProject` (see project.ts:64-65, no `?`), and
   * `validateProject` already refuses a project where either is not a real
   * array (validate.ts:120-121), so by the time this line runs both are
   * guaranteed present, exactly like `encounterAnchors` / `factionPresences`
   * / `pressureHotspots` above.
   *
   * Compounding factor this fix ALSO closes: `convertManifest`'s
   * `DEFAULT_MODULES` unconditionally listed `'crafting-core'`, so a project
   * with ZERO crafting stations still shipped a manifest claiming the
   * crafting module was active. `convertManifest` now drops `'crafting-core'`
   * from the emitted list when `craftingStations` is empty — see its doc
   * comment in convert-pack.ts. `exportToEngine` also warns (below) when
   * either field is non-empty, so an author knows this content crossed as an
   * unconverted raw channel rather than assuming full engine support.
   */
  craftingStations: CraftingStation[];
  marketNodes: MarketNode[];
  /**
   * F-5f16cf2e — v4.5 town structures as a RAW PASS-THROUGH (same class as
   * lootTables / craftingStations). Engine has no Building/Hub/Stronghold type
   * yet, so the F-aa2c07bb dropped *warning* is kept; the data itself now
   * crosses so it can round-trip and be consumed as untyped data.
   */
  buildings: Building[];
  hubs: Hub[];
  strongholds: Stronghold[];
};

export type AssetBindingMap = {
  zones?: Record<string, { backgroundId?: string; tilesetId?: string }>;
  entities?: Record<string, { portraitId?: string; spriteId?: string }>;
  items?: Record<string, { iconId?: string }>;
  landmarks?: Record<string, { iconId?: string }>;
};

/**
 * The manifest this exporter emits.
 *
 * ⚠ CORRECTED 2026-07-29 by the engine-deps errand. This comment used to read
 * "`contentHash` was added to the engine's `GameManifest` in engine 3.8.0+, but
 * this repo's `@ai-rpg-engine/core` dependency is still installed at 2.0.1 (C0
 * version-skew checklist item 1, open)". Item 1 is closed — `core` resolves
 * 3.8.0 — and BOTH halves of that sentence were wrong. The published 3.8.0
 * `GameManifest` (`core/dist/types.d.ts`) has no `contentHash`: the field was
 * added by C1 on engine `main` (commit `bf496e7`) and has never been released,
 * the same unpublished surface that blocks the content-hash de-duplication.
 *
 * So the intersection stays, for a different reason than the one it recorded:
 * not a range behind, a release behind. Delete it when a published engine
 * carries the field — the same release that unblocks
 * `__tests__/engine-deps-3x.test.ts`.
 */
export type ExportedManifest = GameManifest & { contentHash?: string };

export type ExportResult = {
  success: true;
  contentPack: ContentPack;
  manifest: ExportedManifest;
  packMeta: PackMetadata;
  warnings: string[];
  fidelity: FidelityReport;
  /** Debug metadata — present only when exported with `profile: 'debug'`. Kept off `contentPack` so engine `runLoadGate` passes (`F-7cbe757d`). */
  debug?: ExportDebugBlock;
  assets?: AssetEntry[];
  assetBindings?: AssetBindingMap;
  assetPacks?: AssetPack[];
};

export type ExportError = {
  success: false;
  errors: ValidationError[];
  encounterBlockers?: AiRpgEncounterBlocker[];
  speakerBlockers?: AiRpgDialogueSpeakerBlocker[];
  semanticBlockers?: SemanticPolicyBlocker[];
};

export type AiRpgReadinessCheck = {
  ready: boolean;
  validationErrors: ValidationError[];
  encounterBlockers: AiRpgEncounterBlocker[];
  speakerBlockers: AiRpgDialogueSpeakerBlocker[];
  semanticBlockers: SemanticPolicyBlocker[];
  blockerErrors: ValidationError[];
  encounterAdjustments: AiRpgEncounterAdjustment[];
  policyVerdicts: SemanticPolicyVerdict[];
  policySummary: SemanticPolicySummary;
};

function encounterBlockerToValidationError(b: AiRpgEncounterBlocker): ValidationError {
  return {
    path: `encounterAnchors.${b.anchorId}.encounterType`,
    message: b.message,
  };
}

function speakerBlockerToValidationError(b: AiRpgDialogueSpeakerBlocker): ValidationError {
  return {
    path: b.nodeId ? `dialogues.${b.dialogueId}.nodes.${b.nodeId}.speaker` : `dialogues.${b.dialogueId}.speakers`,
    message: b.message,
  };
}

function semanticBlockerToValidationError(b: SemanticPolicyBlocker): ValidationError {
  return {
    path: b.fieldPath,
    message: `[${b.mappingId}] ${b.message}`,
  };
}

/**
 * Evaluate structural validation, engine blockers, semantic policy blockers,
 * and encounter translations/drops without running domain converters or content
 * hashing. Shared by `exportToEngine` and the editor readiness banner so both
 * enforce the exact same blocker rules.
 */
export function checkAiRpgExportReadiness(
  project: WorldProject,
  options?: Pick<ExportOptions, 'semanticPolicy'>,
): AiRpgReadinessCheck {
  const validation = validateProject(project);
  const policyEval = evaluateSemanticPolicy(project, options?.semanticPolicy);
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    return {
      ready: false,
      validationErrors: validation.errors,
      encounterBlockers: [],
      speakerBlockers: [],
      semanticBlockers: [],
      blockerErrors: [],
      encounterAdjustments: [],
      policyVerdicts: policyEval.verdicts,
      policySummary: policyEval.summary,
    };
  }
  const encounterBlockers = listAiRpgEncounterBlockers(project);
  const speakerBlockers = listAiRpgDialogueSpeakerBlockers(project);
  const semanticBlockers = policyEval.blockers;
  const blockerErrors: ValidationError[] = [
    ...encounterBlockers.map(encounterBlockerToValidationError),
    ...speakerBlockers.map(speakerBlockerToValidationError),
    ...semanticBlockers.map(semanticBlockerToValidationError),
  ];
  const ready =
    validation.valid &&
    encounterBlockers.length === 0 &&
    speakerBlockers.length === 0 &&
    semanticBlockers.length === 0;
  return {
    ready,
    validationErrors: validation.errors,
    encounterBlockers,
    speakerBlockers,
    semanticBlockers,
    blockerErrors,
    encounterAdjustments: listAiRpgEncounterAdjustments(project),
    policyVerdicts: policyEval.verdicts,
    policySummary: policyEval.summary,
  };
}

/**
 * Separate schema/converter errors from typed encounter, dialogue speaker, and
 * semantic policy blockers regardless of `result.errors` ordering.
 */
export function splitExportFailureErrors(result: ExportError): {
  encounterBlockers: AiRpgEncounterBlocker[];
  speakerBlockers: AiRpgDialogueSpeakerBlocker[];
  semanticBlockers: SemanticPolicyBlocker[];
  schemaOrConverterErrors: ValidationError[];
} {
  const encounterBlockers = result.encounterBlockers ?? [];
  const speakerBlockers = result.speakerBlockers ?? [];
  const semanticBlockers = result.semanticBlockers ?? [];
  const blockerCounts = new Map<string, number>();
  const keyOf = (path: string, message: string) => `${path}\0${message}`;

  for (const b of encounterBlockers) {
    const err = encounterBlockerToValidationError(b);
    const key = keyOf(err.path, err.message);
    blockerCounts.set(key, (blockerCounts.get(key) ?? 0) + 1);
  }
  for (const b of speakerBlockers) {
    const err = speakerBlockerToValidationError(b);
    const key = keyOf(err.path, err.message);
    blockerCounts.set(key, (blockerCounts.get(key) ?? 0) + 1);
  }
  for (const b of semanticBlockers) {
    const err = semanticBlockerToValidationError(b);
    const key = keyOf(err.path, err.message);
    blockerCounts.set(key, (blockerCounts.get(key) ?? 0) + 1);
  }

  const schemaOrConverterErrors: ValidationError[] = [];
  for (const err of result.errors) {
    const key = keyOf(err.path, err.message);
    const remaining = blockerCounts.get(key) ?? 0;
    if (remaining > 0) {
      blockerCounts.set(key, remaining - 1);
    } else {
      schemaOrConverterErrors.push(err);
    }
  }
  return { encounterBlockers, speakerBlockers, semanticBlockers, schemaOrConverterErrors };
}

/**
 * Collect deterministically sorted asset reference bindings from zones, entity
 * placements, item placements, and landmarks regardless of whether
 * `project.assets` is populated. When bindings exist while `project.assets` is
 * empty, records a warning and `approximated` fidelity entry so missing asset
 * metadata is never silently dropped.
 */
export function collectAssetBindings(
  project: WorldProject,
  warnings?: string[],
  fidelityEntries?: FidelityEntry[],
): AssetBindingMap | undefined {
  const sortedObject = <V>(source: Record<string, V>): Record<string, V> => {
    const sorted: Record<string, V> = {};
    for (const k of Object.keys(source).sort()) sorted[k] = cloneAndSortJson(source[k]);
    return sorted;
  };

  const zoneBindingsRaw: Record<string, { backgroundId?: string; tilesetId?: string }> = {};
  for (const z of project.zones) {
    if (z.backgroundId || z.tilesetId) {
      zoneBindingsRaw[z.id] = {
        ...(z.backgroundId ? { backgroundId: z.backgroundId } : {}),
        ...(z.tilesetId ? { tilesetId: z.tilesetId } : {}),
      };
    }
  }
  const entityBindingsRaw: Record<string, { portraitId?: string; spriteId?: string }> = {};
  for (const e of project.entityPlacements) {
    if (e.portraitId || e.spriteId) {
      const next = {
        ...(e.portraitId ? { portraitId: e.portraitId } : {}),
        ...(e.spriteId ? { spriteId: e.spriteId } : {}),
      };
      const existing = entityBindingsRaw[e.entityId];
      if (!existing) {
        entityBindingsRaw[e.entityId] = next;
      } else if (existing.portraitId !== next.portraitId || existing.spriteId !== next.spriteId) {
        const msg = `Entity "${e.entityId}" appears multiple times in entityPlacements with conflicting asset bindings — keeping first placement's bindings in assetBindings.entities.`;
        warnings?.push(msg);
        fidelityEntries?.push({
          level: 'approximated',
          domain: 'assets',
          severity: 'warning',
          entityId: e.entityId,
          fieldPath: 'assetBindings.entities',
          message: msg,
          reason: 'duplicate-entity-binding-conflict',
        });
      }
    }
  }
  const itemBindingsRaw: Record<string, { iconId?: string }> = {};
  for (const i of project.itemPlacements) {
    if (i.iconId) {
      const existing = itemBindingsRaw[i.itemId];
      if (!existing) {
        itemBindingsRaw[i.itemId] = { iconId: i.iconId };
      } else if (existing.iconId !== i.iconId) {
        const msg = `Item "${i.itemId}" appears multiple times in itemPlacements with conflicting iconId values ('${existing.iconId}' vs '${i.iconId}') — keeping '${existing.iconId}' in assetBindings.items.`;
        warnings?.push(msg);
        fidelityEntries?.push({
          level: 'approximated',
          domain: 'assets',
          severity: 'warning',
          entityId: i.itemId,
          fieldPath: 'iconId',
          message: msg,
          reason: 'duplicate-item-icon-conflict',
        });
      }
    }
  }
  const landmarkBindingsRaw: Record<string, { iconId?: string }> = {};
  for (const l of project.landmarks) {
    if (l.iconId) {
      landmarkBindingsRaw[l.id] = { iconId: l.iconId };
    }
  }

  const zoneBindings = sortedObject(zoneBindingsRaw);
  const entityBindings = sortedObject(entityBindingsRaw);
  const itemBindings = sortedObject(itemBindingsRaw);
  const landmarkBindings = sortedObject(landmarkBindingsRaw);

  // Top-level keys are also assembled in alphabetical order: entities, items,
  // landmarks, zones. Any future binding category should slot into this order.
  const assembled: AssetBindingMap = {};
  if (Object.keys(entityBindings).length > 0) assembled.entities = entityBindings;
  if (Object.keys(itemBindings).length > 0) assembled.items = itemBindings;
  if (Object.keys(landmarkBindings).length > 0) assembled.landmarks = landmarkBindings;
  if (Object.keys(zoneBindings).length > 0) assembled.zones = zoneBindings;
  const assetBindings = Object.keys(assembled).length > 0 ? assembled : undefined;

  if (assetBindings && (!project.assets || project.assets.length === 0)) {
    const msg =
      'Asset binding references were found on project records while project.assets is empty — assetBindings were still emitted, but referenced asset entries are missing.';
    warnings?.push(msg);
    fidelityEntries?.push({
      level: 'approximated',
      domain: 'assets',
      severity: 'warning',
      fieldPath: 'assetBindings',
      message: msg,
      reason: 'asset-bindings-without-assets-manifest',
    });
  }

  return assetBindings;
}

/**
 * Export a WorldProject to engine-compatible ContentPack, GameManifest, and PackMetadata.
 *
 * Refuses any project that fails structural validation or carries unmapped encounter types
 * or unresolved dialogue speaker IDs, returning `ExportError` with no `contentPack`.
 *
 * @param project The authored world.
 * @param options Optional export settings. Backward compatible — omitting
 *   `options` behaves identically to pre-AIR-FT-001 callers.
 */
export function exportToEngine(
  project: WorldProject,
  options?: ExportOptions,
): ExportResult | ExportError {
  const profile: ExportProfile = options?.profile ?? 'release';
  const emitSchemaVersion = options?.emitSchemaVersion ?? true;

  // 1. Validate the project and refuse engine-incompatible encounter/speaker/semantic blockers
  const readiness = checkAiRpgExportReadiness(project, options);
  if (!readiness.ready) {
    return {
      success: false,
      errors: [...readiness.validationErrors, ...readiness.blockerErrors],
      ...(readiness.encounterBlockers.length > 0 ? { encounterBlockers: readiness.encounterBlockers } : {}),
      ...(readiness.speakerBlockers.length > 0 ? { speakerBlockers: readiness.speakerBlockers } : {}),
      ...(readiness.semanticBlockers.length > 0 ? { semanticBlockers: readiness.semanticBlockers } : {}),
    };
  }

  const policyEval = evaluateSemanticPolicy(project, options?.semanticPolicy);
  const resolvedPolicy = policyEval.policy;
  const warnings: string[] = [];
  const fidelityEntries: FidelityEntry[] = [];

  // 2–8. Per-domain conversion (wrapped in try/catch to surface internal
  // converter errors as structured ExportErrors rather than raw exceptions).
  let zones: ReturnType<typeof convertZones>;
  let connections: ReturnType<typeof convertConnections>;
  let districts: ReturnType<typeof convertDistricts>;
  let factions: ReturnType<typeof convertFactions>;
  let entities: ReturnType<typeof convertEntities>;
  let placements: ReturnType<typeof convertPlacements>;
  let items: ReturnType<typeof convertItems>;
  let itemPlacements: ReturnType<typeof convertItemPlacements>;
  let dialogues: ReturnType<typeof convertDialogues>;
  let playerTemplate: ReturnType<typeof convertPlayerTemplate>;
  let spawnPoints: ReturnType<typeof convertSpawnPoints>;
  let landmarks: ReturnType<typeof convertLandmarks>;
  let convertedLootTables: ReturnType<typeof convertLootTables>;
  let buildCatalog: ReturnType<typeof convertBuildCatalog>;
  let progressionTrees: ReturnType<typeof convertProgressionTrees>;
  let encounterAnchors: EncounterAnchor[];
  let manifest: ReturnType<typeof convertManifest>;
  let packMeta: ReturnType<typeof convertPackMeta>;

  try {
    // 2. Convert zones (AIR-B-002: forward warnings for broken exit refs;
    // F-b372b7e0: interactable name-only collapse reports on warnings+fidelity)
    zones = convertZones(project, warnings, fidelityEntries, resolvedPolicy);

    // F-2d93b8d0: typed connections (kind / bidirectional / compiled condition / label)
    connections = convertConnections(project, warnings, fidelityEntries);

    // 3. Convert districts (F-6cd32f2d: safety->surveillance; F-229409a8: economyProfile)
    districts = convertDistricts(project, warnings, fidelityEntries, resolvedPolicy);

    // 3b. Convert faction registry from factionPresences for engine intake hydration
    factions = convertFactions(project);

    // 4. Convert entities
    if (project.entityPlacements.length === 0) {
      warnings.push('No entities found — exported world will have no NPCs or encounters. Add entity placements in the editor to populate your world.');
    }

    // AIR-B-007: Track entities whose zoneId doesn't resolve to a real zone in
    // the export. convertEntities currently emits a blueprint regardless, but
    // entities-in-deleted-zones used to vanish silently once the engine
    // positioned them. We surface the orphans BEFORE conversion so the user
    // sees entity + zone ids together and can fix the authoring issue.
    const exportedZoneIds = new Set(zones.map((z) => z.id));
    const orphanedEntities: { entityId: string; zoneId: string; name: string }[] = [];
    for (const ep of project.entityPlacements) {
      if (!exportedZoneIds.has(ep.zoneId)) {
        orphanedEntities.push({
          entityId: ep.entityId,
          zoneId: ep.zoneId,
          name: ep.name || ep.entityId,
        });
      }
    }
    if (orphanedEntities.length > 0) {
      const lines = orphanedEntities
        .map((o) => `  - entity "${o.entityId}" (${o.name}) → zone "${o.zoneId}"`)
        .join('\n');
      warnings.push(
        `${orphanedEntities.length} entity placement(s) reference zones that do not exist and will be unreachable at runtime:\n${lines}\nRestore the missing zones or move these entities to a surviving zone.`,
      );
    }

    // AIR-B-003: forward warnings for dangling faction refs.
    entities = convertEntities(project, fidelityEntries, warnings);
    // C3/P1 — WHERE they stand. Emitted alongside the blueprints, from the same
    // authored `entityPlacements`, so the two cannot disagree about which
    // entities exist. The orphan check above already named any placement whose
    // zone was deleted; the engine's intake now REFUSES it rather than
    // narrating it.
    placements = convertPlacements(project, fidelityEntries, warnings, resolvedPolicy);
    // Note: convertEntities 1:1 maps project.entityPlacements, so if placements exist,
    // entities will exist. The earlier "no placements" warning above is sufficient.

    // 5. Convert items (F-1c1a6e56: warnings/fidelity report the slot/rarity fallback)
    items = convertItems(project, warnings, fidelityEntries, resolvedPolicy);
    // Part B: write ContentPack.itemPlacements only where container names an
    // exported entity; zone-loose items are dropped to fidelity (gate.ts:91-110).
    const exportedEntityIds = new Set(entities.map((e) => e.id));
    const exportedItemIds = new Set(items.map((i) => i.id));
    itemPlacements = convertItemPlacements(
      project,
      warnings,
      fidelityEntries,
      exportedEntityIds,
      resolvedPolicy,
      exportedItemIds,
    );

    // 6. Convert dialogues
    dialogues = convertDialogues(project);

    // 7. Convert player template, build catalog, progression trees (AIR-B-009)
    playerTemplate = convertPlayerTemplate(project, warnings);
    // F-0e432e10: spawn records themselves, not just the dangling spawnPointId.
    spawnPoints = convertSpawnPoints(project, warnings, fidelityEntries);
    landmarks = convertLandmarks(project, fidelityEntries);
    convertedLootTables = convertLootTables(project, warnings, fidelityEntries);
    buildCatalog = convertBuildCatalog(project);
    progressionTrees = convertProgressionTrees(project);
    encounterAnchors = convertEncounterAnchors(project, warnings, fidelityEntries);

    // 8. Build manifest and pack metadata
    manifest = convertManifest(project, { hasItems: items.length > 0 });
    // AIR-B-008 / F-1ccde3cd: Pass warnings + fidelityEntries so genre/tone/difficulty/tagline
    // approximations reach both ExportResult.warnings and ExportResult.fidelity without console.warn noise.
    packMeta = convertPackMeta(project, warnings, fidelityEntries);

    // 9. Warn on missing features
    // Leave authored templates and explicit player entities alone. The host
    // otherwise needs a template to create its player at a declared start.
    if (!playerTemplate && !entities.some(entity => entity.type === 'player')) {
      const starts = spawnPoints.filter(sp => project.zones.some(zone => zone.id === sp.zoneId));
      const start = starts.find(sp => sp.isDefault) ?? starts[0];
      if (start) {
        playerTemplate = {
          name: 'Player', spawnPointId: start.id, tags: ['player'],
          baseStats: {}, baseResources: {}, startingInventory: [], startingEquipment: {}, custom: {},
        };
        const message = 'No player template authored. Exported a default player at spawn ' + start.id + '.';
        warnings.push(message);
        fidelityEntries.push({
          domain: 'world', level: 'approximated', severity: 'warning', fieldPath: 'playerTemplate',
          message, reason: 'generated-player-template',
        });
      } else {
        warnings.push('No player template — engine will need manual player setup');
      }
    }
    if (!buildCatalog) {
      warnings.push('No build catalog — character creation will use engine defaults');
    }
    if (progressionTrees.length === 0) {
      warnings.push('No progression trees — character advancement will be inactive');
    }

    // 10. Warn on other missing features
    // F-aa2c07bb: landmarks used to warn when EMPTY ('consider adding points of
    // interest') and stay silent when authored-and-dropped (only iconId can
    // survive in assetBindings; name/description/zone/position never reach the
    // engine). Flip to the craftingStations polarity: loud on present, silent
    // on empty.
    if (landmarks.length > 0) {
      const msg = `${landmarks.length} landmark(s) exported on ContentPack.landmarks (iconId still in assetBindings when present).`;
      fidelityEntries.push({
        level: 'lossless', domain: 'world', severity: 'info',
        message: msg,
        reason: 'landmarks-converted',
      });
    }
    if (project.pressureHotspots.length === 0) {
      warnings.push('No pressure hotspots — world pressures will not spawn');
    }
    if (project.factionPresences.length === 0) {
      warnings.push('No faction presences defined — faction system will be inactive');
    }

    // 10b. F-f216da1a: warn on RAW PASS-THROUGH content, not on absence.
    //
    // Deliberately the opposite polarity from the missing-feature warnings just
    // above: an empty crafting/market layer is an ordinary, unremarkable world
    // (plenty of dungeon-crawl-shaped projects author neither), so warning on
    // EMPTY here would just be noise — see the accompanying control test that
    // pins a silent, warning-free export for that shape. The loud case is the
    // opposite one: there IS authored content, and it crosses onto
    // ContentPack.craftingStations / .marketNodes with no dedicated converter
    // behind it, so the author should know to verify their engine build's
    // consumer for it before shipping.
    if (project.craftingStations.length > 0) {
      const msg = `${project.craftingStations.length} crafting station(s) exported as raw pass-through data on ContentPack.craftingStations — this package has no dedicated converter for them yet; verify your engine build's crafting-core module reads this field before shipping.`;
      warnings.push(msg);
      fidelityEntries.push({
        level: 'lossless', domain: 'world', severity: 'info',
        message: `${project.craftingStations.length} crafting station(s) passed through to ContentPack.craftingStations verbatim (no dedicated converter yet)`,
        reason: 'crafting-stations-raw-passthrough',
      });
    }
    if (project.marketNodes.length > 0) {
      const msg = `${project.marketNodes.length} market node(s) exported as raw pass-through data on ContentPack.marketNodes — this package has no dedicated converter for them yet; verify your engine build's economy systems read this field before shipping.`;
      warnings.push(msg);
      fidelityEntries.push({
        level: 'lossless', domain: 'world', severity: 'info',
        message: `${project.marketNodes.length} market node(s) passed through to ContentPack.marketNodes verbatim (no dedicated converter yet)`,
        reason: 'market-nodes-raw-passthrough',
      });
    }

    // 10c. F-aa2c07bb / F-5f16cf2e: leftover v4.5 authored subsystems.
    //
    // buildings/hubs/strongholds now have a ContentPack channel (raw pass-through,
    // F-5f16cf2e) — stamp lossless-passthrough fidelity when non-empty, but KEEP
    // the dropped *warning* until a real engine type exists. F-5dcb8b8a: strata /
    // stratumLinks / transitions now share that passthrough class.
    const townPassthrough: Array<{ key: 'buildings' | 'hubs' | 'strongholds'; label: string; passReason: string }> = [
      { key: 'buildings', label: 'building(s)', passReason: 'buildings-raw-passthrough' },
      { key: 'hubs', label: 'hub(s)', passReason: 'hubs-raw-passthrough' },
      { key: 'strongholds', label: 'stronghold(s)', passReason: 'strongholds-raw-passthrough' },
    ];
    for (const { key, label, passReason } of townPassthrough) {
      const list = project[key];
      if (Array.isArray(list) && list.length > 0) {
        // F-aa2c07bb warning kept (no engine type yet) even though the data now
        // crosses as a raw pass-through — do not treat that warning as the converter.
        const msg = `${list.length} ${label} exported as raw pass-through data on ContentPack.${key} — this package has no dedicated engine type for them yet; verify any consumer reads this field before shipping.`;
        warnings.push(msg);
        fidelityEntries.push({
          level: 'lossless', domain: 'world', severity: 'info',
          message: `${list.length} ${label} passed through to ContentPack.${key} verbatim (no dedicated engine type yet)`,
          reason: passReason,
        });
      }
    }
    const spatialPassthrough: Array<{ key: 'strata' | 'stratumLinks' | 'transitions'; label: string; passReason: string }> = [
      { key: 'strata', label: 'stratum/strata', passReason: 'strata-raw-passthrough' },
      { key: 'stratumLinks', label: 'stratum link(s)', passReason: 'stratum-links-raw-passthrough' },
      { key: 'transitions', label: 'transition(s)', passReason: 'transitions-raw-passthrough' },
    ];
    for (const { key, label, passReason } of spatialPassthrough) {
      const list = project[key];
      if (Array.isArray(list) && list.length > 0) {
        const msg = `${list.length} ${label} exported as raw pass-through data on ContentPack.${key} — this package has no dedicated engine type for them yet; verify any consumer reads this field before shipping.`;
        warnings.push(msg);
        fidelityEntries.push({
          level: 'lossless', domain: 'world', severity: 'info',
          message: `${list.length} ${label} passed through to ContentPack.${key} verbatim (no dedicated engine type yet)`,
          reason: passReason,
        });
      }
    }

    // 11. Collect asset manifest and bindings for round-trip preservation.
    // F-74e56eb7: collectAssetBindings runs even when project.assets is empty so
    // any zone/entity/item/landmark asset reference IDs are still captured.
    const assets = project.assets.length > 0 ? cloneAndSortJson(project.assets) : undefined;
    const assetBindings = collectAssetBindings(project, warnings, fidelityEntries);

    // 12. Collect asset packs for round-trip preservation (F-9bcffb2c: deep-clone)
    const assetPacks = project.assetPacks.length > 0 ? cloneAndSortJson(project.assetPacks) : undefined;

    // AIR-FT-001 / AIR-FT-005 / F-9bcffb2c: Assemble the ContentPack with deterministic
    // key order at every depth and zero shared mutable references with WorldProject.
    // `schemaVersion` goes FIRST (when present) so it is easy to spot at the top of
    // the JSON. Debug metadata stays out-of-pack on `ExportResult.debug` (F-7cbe757d)
    // so `runLoadGate` never rejects the pack for an unknown `_debug` key.
    const hazardPassableAction = resolveMappingAction(resolvedPolicy, 'hazard.passable-uncalled-in-engine');
    const exportedHazards: HazardDefinition[] = (project.hazardDefinitions ?? []).map((h) => {
      if (h.passable === 'never' || h.passable === 'flying-only') {
        if (hazardPassableAction.effectiveAction === 'preserved') {
          fidelityEntries.push({
            domain: 'zones',
            level: 'lossless',
            severity: 'info',
            entityId: h.id,
            fieldPath: `hazardDefinitions.${h.id}.passable`,
            message:
              `Hazard "${h.id}" (${h.name}) passable:'${h.passable}' preserved for movement enforcement ` +
              `in ai-rpg-engine@${resolvedPolicy.capabilities.engineVersion}.`,
            reason: 'hazard-passable-preserved',
            mappingId: 'hazard.passable-uncalled-in-engine',
            policyTier: hazardPassableAction.configuredTier,
          });
          return h;
        }
        if (hazardPassableAction.effectiveAction === 'dropped') {
          const msg =
            `Hazard "${h.id}" (${h.name}) stripped un-enforced passable:'${h.passable}' ` +
            `(semantic policy drop-with-ledger: hazardBlocksEntry() has zero callers in ai-rpg-engine@4.0.0/4.1.1 traversal-core.ts).`;
          warnings.push(msg);
          fidelityEntries.push({
            domain: 'zones',
            level: 'dropped',
            severity: 'warning',
            entityId: h.id,
            fieldPath: `hazardDefinitions.${h.id}.passable`,
            message: msg,
            reason: 'hazard-passable-dropped-by-policy',
            mappingId: 'hazard.passable-uncalled-in-engine',
            policyTier: hazardPassableAction.configuredTier,
          });
          const copy = { ...h } as Partial<HazardDefinition>;
          delete copy.passable;
          return copy as HazardDefinition;
        }
        fidelityEntries.push({
          domain: 'zones',
          level: 'approximated',
          severity: 'warning',
          entityId: h.id,
          fieldPath: `hazardDefinitions.${h.id}.passable`,
          message:
            `Hazard "${h.id}" (${h.name}) declares passable:'${h.passable}', which is carried on wire ` +
            `but UNCALLED during movement in ai-rpg-engine@4.0.0/4.1.1 (hazardBlocksEntry() has zero callers in traversal-core.ts).`,
          reason: 'hazard-passable-uncalled-in-engine',
          mappingId: 'hazard.passable-uncalled-in-engine',
          policyTier: hazardPassableAction.configuredTier,
        });
      }
      return h;
    });

    const normalizedDomains = {
      entities: cloneAndSortJson(entities),
      placements: cloneAndSortJson(placements),
      zones: cloneAndSortJson(zones),
      connections: cloneAndSortJson(connections),
      districts: cloneAndSortJson(districts),
      dialogues: cloneAndSortJson(dialogues),
      items: cloneAndSortJson(items),
      itemPlacements: cloneAndSortJson(itemPlacements),
      playerTemplate: playerTemplate ? cloneAndSortJson(playerTemplate) : undefined,
      spawnPoints: cloneAndSortJson(spawnPoints),
      buildCatalog: buildCatalog ? cloneAndSortJson(buildCatalog) : undefined,
      progressionTrees: cloneAndSortJson(progressionTrees),
      encounterAnchors: cloneAndSortJson(encounterAnchors),
      factions: factions ? cloneAndSortJson(factions) : undefined,
      factionPresences: cloneAndSortJson(project.factionPresences),
      pressureHotspots: cloneAndSortJson(project.pressureHotspots),
      hazardDefinitions: cloneAndSortJson(exportedHazards),
      lootTables: cloneAndSortJson(convertedLootTables),
      landmarks: cloneAndSortJson(landmarks),
      strata: cloneAndSortJson(project.strata ?? []),
      stratumLinks: cloneAndSortJson(project.stratumLinks ?? []),
      transitions: cloneAndSortJson(project.transitions ?? []),
      craftingStations: cloneAndSortJson(project.craftingStations),
      marketNodes: cloneAndSortJson(project.marketNodes),
      buildings: cloneAndSortJson(project.buildings ?? []),
      hubs: cloneAndSortJson(project.hubs ?? []),
      strongholds: cloneAndSortJson(project.strongholds ?? []),
    };

    const debug: ExportDebugBlock | undefined =
      profile === 'debug'
        ? {
            timestamp: options?.debugTimestamp ?? new Date().toISOString(),
            schemaVersion: resolveSchemaVersion(),
            sourceProjectId: project.id,
            fidelityVerbose: true,
          }
        : undefined;

    const finalPack = {} as ContentPack;
    if (emitSchemaVersion) {
      finalPack.schemaVersion = resolveSchemaVersion();
    }
    finalPack.entities = normalizedDomains.entities;
    finalPack.placements = normalizedDomains.placements;
    finalPack.zones = normalizedDomains.zones;
    finalPack.connections = normalizedDomains.connections;
    finalPack.districts = normalizedDomains.districts;
    finalPack.dialogues = normalizedDomains.dialogues;
    finalPack.items = normalizedDomains.items;
    finalPack.itemPlacements = normalizedDomains.itemPlacements;
    if (normalizedDomains.playerTemplate) finalPack.playerTemplate = normalizedDomains.playerTemplate;
    finalPack.spawnPoints = normalizedDomains.spawnPoints;
    if (normalizedDomains.buildCatalog) finalPack.buildCatalog = normalizedDomains.buildCatalog;
    finalPack.progressionTrees = normalizedDomains.progressionTrees;
    finalPack.encounterAnchors = normalizedDomains.encounterAnchors;
    if (normalizedDomains.factions) finalPack.factions = normalizedDomains.factions;
    finalPack.factionPresences = normalizedDomains.factionPresences;
    finalPack.pressureHotspots = normalizedDomains.pressureHotspots;
    finalPack.hazardDefinitions = normalizedDomains.hazardDefinitions;
    finalPack.lootTables = normalizedDomains.lootTables;
    finalPack.landmarks = normalizedDomains.landmarks;
    finalPack.strata = normalizedDomains.strata;
    finalPack.stratumLinks = normalizedDomains.stratumLinks;
    finalPack.transitions = normalizedDomains.transitions;
    finalPack.craftingStations = normalizedDomains.craftingStations;
    finalPack.marketNodes = normalizedDomains.marketNodes;
    finalPack.buildings = normalizedDomains.buildings;
    finalPack.hubs = normalizedDomains.hubs;
    finalPack.strongholds = normalizedDomains.strongholds;

    return {
      success: true,
      contentPack: finalPack,
      // C1/P2: stamp the content hash. It can only be computed once the pack is
      // FINAL, which is why it is attached here rather than inside
      // convertManifest — that function sees only the project.
      manifest: {
        ...manifest,
        modules: [...manifest.modules],
        ...(manifest.optionalModules ? { optionalModules: [...manifest.optionalModules] } : {}),
        contentPacks: [...manifest.contentPacks],
        contentHash: computeContentHashV2(finalPack),
      },
      packMeta,
      warnings,
      fidelity: buildFidelityReport(fidelityEntries, {
        verdicts: policyEval.verdicts,
        summary: policyEval.summary,
      }),
      ...(debug ? { debug } : {}),
      assets,
      assetBindings,
      assetPacks,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      errors: [
        {
          path: 'converter',
          message: `Converter failed: ${message}. Report this as a bug.`,
        },
      ],
    };
  }
}
