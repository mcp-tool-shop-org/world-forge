/**
 * export.ts — Full export pipeline: WorldProject → UnrealContentPack + fidelity report.
 *
 * Peer to `@world-forge/export-ai-rpg` but targeted at UE5 2.5D games. The two
 * exporters consume the same WorldProject but emit different content packs.
 */

import type { WorldProject, ValidationError } from '@world-forge/schema';
import { validateProject } from '@world-forge/schema';

import type { PackSignature, SigningAlgorithm } from './signing.js';
export type { PackSignature, SigningAlgorithm } from './signing.js';
import { convertZones, type UnrealZoneDataAsset } from './convert-zones.js';
import { convertDistricts, type UnrealDistrictDataAsset } from './convert-districts.js';
import { convertEntities, type UnrealActorManifest } from './convert-entities.js';
import { convertConnections, type UnrealLevelStreamingHint } from './convert-connections.js';
import { convertWorldPartition, type UnrealWorldPartitionHint } from './convert-world-partition.js';
import { convertParallax, type UnrealParallaxManifest } from './convert-parallax.js';
import { convertTransitions, type UnrealTransitionEntity } from './convert-transitions.js';
import { convertStrata, type UnrealStrataManifest } from './convert-strata.js';
import { convertTileLayers, type UnrealTileManifest } from './convert-tile-layers.js';
import { convertProps, type UnrealPropManifest } from './convert-props.js';
import { convertHazards, type UnrealHazardManifest } from './convert-hazards.js';
import { convertSpawnPoints, type UnrealPlayerStart } from './convert-spawn-points.js';
import { buildFidelityReport, type FidelityEntry, type FidelityReport } from './fidelity.js';
import { DEFAULT_TILE_SIZE_CM } from './coordinate-transform.js';
import { collectDroppedFieldFidelity } from './field-coverage.js';

export interface UnrealPackMeta {
  Id: string;
  Name: string;
  Description: string;
  Version: string;
  Author?: string;
  License?: string;
  Category?: string;
  Tags?: string[];
  /** Source project id at export time — lets the UE5 loader detect stale packs. */
  SourceProjectId: string;
  /** Tile size in cm used for all coordinate transforms in this pack. */
  TileSizeCm: number;
  /** Original pixel tile size from WorldProject.map.tileSize — preserved for lossless round-trip. */
  SourceTileSizePx: number;
  /**
   * Pack format version (semver). Distinct from `Version` (the project's iteration version).
   * Loaders should check this to detect pack-format breakage independently of project
   * content changes. Bumped only when the UnrealContentPack *structure* changes.
   */
  FormatVersion: string;
  /**
   * UE-FT-007: optional integrity hash over the pack `Meta` and (for on-disk
   * signed packs via CLI `--sign` or `applyPackSigning(..., { packDir })`)
   * every exported payload file under `Signature.files`. Importers do NOT
   * auto-verify — Node callers verifying an on-disk pack should call
   * `verifyPackSignature(meta, { packDir })` or `await verifyPackPayloadOnDisk(meta, packDir)`
   * from `@world-forge/export-unreal/signing` (calling `verifyPackSignature(meta)`
   * without `{ packDir }` verifies only in-memory `Meta` and the embedded
   * `Signature.files` map without hashing payload files on disk).
   */
  Signature?: PackSignature;
}

/**
 * Current Unreal content-pack format version. Bumped when the structure of
 * UnrealContentPack changes in a way that a loader must know about. This is
 * NOT the project version.
 *
 * Versioning rules (see migrations.ts for the full framework):
 *   - Major bump — required field added/removed, or semantics change.
 *   - Minor bump — optional field added (additive, back-compatible).
 *   - Patch bump — doc-only clarification.
 *
 * v1.0.0 → v1.1.0 (UE-FT-007): optional `Signature` Meta field added.
 * v1.1.0 → v1.2.0: additive pack arrays for strata, tiles, props, hazards.
 * v1.2.0 → v1.3.0: additive Spawns[] PlayerStart locations (F-dd8da467).
 * v1.3.0 → v1.4.0: additive HISM InstancingHints on Props/Tiles (UE-FT-006) + full-pack migrateUnrealPack (UE-FT-008).
 */
export const UNREAL_PACK_FORMAT_VERSION = '1.4.0';

export interface UnrealContentPack {
  Meta: UnrealPackMeta;
  Zones: UnrealZoneDataAsset[];
  Districts: UnrealDistrictDataAsset[];
  Actors: UnrealActorManifest;
  Connections: UnrealLevelStreamingHint[];
  WorldPartition: UnrealWorldPartitionHint;
  /** UE-FT-004: one actor entry per parallax layer across all zones. */
  Parallax: UnrealParallaxManifest;
  /** SCH-FT-004 passthrough: placed transition entities with presentation metadata. */
  Transitions: UnrealTransitionEntity[];
  /** F-a05c69b8: discrete vertical strata + cross-level links. */
  Strata: UnrealStrataManifest;
  /** F-9615478f: per-layer tile cells, walkable collision, HISM hints. */
  Tiles: UnrealTileManifest;
  /** F-9615478f: placed props with walkable collision. */
  Props: UnrealPropManifest;
  /** F-c1f4acbd: typed hazard definitions + zone-covering volume actors. */
  Hazards: UnrealHazardManifest;
  /** F-dd8da467: PlayerStart-shaped spawn locations (cm, Z-up). Optional on pre-1.3 packs. */
  Spawns?: UnrealPlayerStart[];
}

export interface UnrealHismOptions {
  /** Override minimum repeated prop placements per zone to emit prop InstancingHints (default: 2). */
  propThreshold?: number;
  /** Override minimum tiles per zone to emit tile HismClusters + InstancingHints (default: HISM_TILE_THRESHOLD = 50). */
  tileThreshold?: number;
  /** Set false to suppress additive InstancingHints on Props and Tiles manifests (default: true). */
  enabled?: boolean;
}

export interface UnrealExportOptions {
  /** Override the default world scale (100 cm/tile). */
  tileSizeCm?: number;
  /**
   * UE-FT-007: attach a `Signature` integrity hash to the exported Meta.
   * Pass `{ algorithm: 'sha256' }` to enable. Default (undefined) leaves the
   * pack unsigned for backward compatibility.
   */
  signing?: { algorithm: SigningAlgorithm };
  /** UE-FT-006: configure additive HISM instancing hint thresholds for Props and Tiles. */
  hism?: UnrealHismOptions;
}

export interface UnrealExportResult {
  success: true;
  contentPack: UnrealContentPack;
  warnings: string[];
  fidelity: FidelityReport;
}

export interface UnrealExportError {
  success: false;
  errors: ValidationError[];
}

export function exportToUnreal(
  project: WorldProject,
  options?: UnrealExportOptions,
): UnrealExportResult | UnrealExportError {
  // UE-B-001: guard bad `tileSizeCm` up front with the same contract the CLI uses.
  // This keeps API callers from ever entering a converter with a broken scale.
  const rawTileSizeCm = options?.tileSizeCm;
  if (rawTileSizeCm !== undefined && (!Number.isFinite(rawTileSizeCm) || rawTileSizeCm <= 0)) {
    return {
      success: false,
      errors: [
        {
          path: 'options.tileSizeCm',
          message: `tileSizeCm must be a positive finite number (got "${String(rawTileSizeCm)}").`,
        },
      ],
    };
  }

  const validation = validateProject(project);
  if (!validation.valid) {
    return { success: false, errors: validation.errors };
  }

  const tileSizeCm = rawTileSizeCm ?? DEFAULT_TILE_SIZE_CM;
  const warnings: string[] = [];
  const fidelityEntries: FidelityEntry[] = [];

  // UE-B-005: wrap converter calls in a single try/catch so a converter bug
  // surfaces as a structured ValidationError rather than a raw exception on
  // the public API. CLI already has an outer catch; this keeps API callers safe.
  let zonesResult: ReturnType<typeof convertZones>;
  let districtsResult: ReturnType<typeof convertDistricts>;
  let entitiesResult: ReturnType<typeof convertEntities>;
  let connectionsResult: ReturnType<typeof convertConnections>;
  let worldPartitionResult: ReturnType<typeof convertWorldPartition>;
  let parallaxResult: ReturnType<typeof convertParallax>;
  let transitionsResult: ReturnType<typeof convertTransitions>;
  let strataResult: ReturnType<typeof convertStrata>;
  let tilesResult: ReturnType<typeof convertTileLayers>;
  let propsResult: ReturnType<typeof convertProps>;
  let hazardsResult: ReturnType<typeof convertHazards>;
  let spawnsResult: ReturnType<typeof convertSpawnPoints>;
  try {
    zonesResult = convertZones(project, tileSizeCm);
    districtsResult = convertDistricts(project);
    entitiesResult = convertEntities(project, tileSizeCm);
    connectionsResult = convertConnections(project);
    worldPartitionResult = convertWorldPartition(project, tileSizeCm);
    parallaxResult = convertParallax(project, tileSizeCm);
    transitionsResult = convertTransitions(project, tileSizeCm);
    strataResult = convertStrata(project, tileSizeCm);
    tilesResult = convertTileLayers(project, tileSizeCm, {
      hismThreshold: options?.hism?.tileThreshold,
      emitInstancingHints: options?.hism?.enabled,
    });
    propsResult = convertProps(project, tileSizeCm, {
      hismThreshold: options?.hism?.propThreshold,
      emitInstancingHints: options?.hism?.enabled,
    });
    hazardsResult = convertHazards(project, tileSizeCm);
    spawnsResult = convertSpawnPoints(project, tileSizeCm);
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

  fidelityEntries.push(...zonesResult.fidelity);
  fidelityEntries.push(...districtsResult.fidelity);
  fidelityEntries.push(...entitiesResult.fidelity);
  fidelityEntries.push(...connectionsResult.fidelity);
  fidelityEntries.push(...worldPartitionResult.fidelity);
  fidelityEntries.push(...parallaxResult.fidelity);
  fidelityEntries.push(...transitionsResult.fidelity);
  fidelityEntries.push(...strataResult.fidelity);
  fidelityEntries.push(...tilesResult.fidelity);
  fidelityEntries.push(...propsResult.fidelity);
  fidelityEntries.push(...hazardsResult.fidelity);
  fidelityEntries.push(...spawnsResult.fidelity);
  // F-e2908aac: previously NO known-dropped field (24 of them before this v4.5
  // wave, 30 after) ever produced a fidelity entry, so the summary could claim
  // 100% lossless while dozens of authored fields silently vanished. This
  // reports every KNOWN_DROPPED field the project actually populated.
  fidelityEntries.push(...collectDroppedFieldFidelity(project));
  const worldPartition = worldPartitionResult.hint;

  // Advisory warnings (non-fatal).
  if (options?.signing) {
    warnings.push(
      'options.signing is Node-only and was not applied by this browser-safe export. Use CLI --sign or composeSignedMeta from @world-forge/export-unreal/signing.',
    );
  }
  if (project.entityPlacements.length === 0) {
    warnings.push('No entity placements — the exported world will spawn no actors.');
  }
  if (project.connections.length === 0 && project.zones.length > 1) {
    warnings.push('Multiple zones but no connections — UE5 loader cannot stream between them.');
  }
  if (project.zones.every((z) => z.elevation === undefined && z.elevationRange === undefined)) {
    warnings.push('No zone elevation authored — everything exports at Z=0. Fine for top-down, flat for 2.5D.');
  }
  if (project.zones.every((z) => !z.parallaxLayers || z.parallaxLayers.length === 0)) {
    warnings.push('No parallax layers authored — 2.5D backdrops will be bare.');
  }

  const contentPack: UnrealContentPack = {
    Meta: buildMeta(project, tileSizeCm, options),
    Zones: zonesResult.zones,
    Districts: districtsResult.districts,
    Actors: entitiesResult.manifest,
    Connections: connectionsResult.connections,
    WorldPartition: worldPartition,
    Parallax: parallaxResult.manifest,
    Transitions: transitionsResult.transitions,
    Strata: strataResult.manifest,
    Tiles: tilesResult.manifest,
    Props: propsResult.manifest,
    Hazards: hazardsResult.manifest,
    Spawns: spawnsResult.spawns,
  };

  // UE-B-003: surface dropped-entity count on the fidelity summary so callers
  // (CLI stderr, UE5 loader) can detect an incomplete pack without walking
  // manifest.Actors.Dropped themselves.
  const droppedEntityCount = entitiesResult.manifest.Dropped.length;

  return {
    success: true,
    contentPack,
    warnings,
    fidelity: buildFidelityReport(fidelityEntries, { droppedEntityCount }),
  };
}

/**
 * UE-B-005 / UE-FT-007 / UE-FT-008 seam: the pack meta is built as a
 * composition chain so later passes (pack signing, schema migration) can slot
 * in without rewriting this file. Each step takes the previous meta and
 * returns an extended meta.
 *
 * Current pipeline: base → (future: signed → versioned). UE-FT-007 will add
 * `composeSignedMeta`, UE-FT-008 will add `composeVersionedMeta`. Both will
 * live here and be invoked from `buildMeta()`.
 */
export type MetaStep<TIn extends UnrealPackMeta, TOut extends UnrealPackMeta> = (meta: TIn) => TOut;

/**
 * UE-B-005: base meta builder. Starts the composition chain with fields that
 * don't require signing keys or schema migration context.
 */
export function composeBaseMeta(project: WorldProject, tileSizeCm: number): UnrealPackMeta {
  return {
    Id: project.id,
    Name: project.name,
    Description: project.description,
    Version: project.version,
    Author: project.author,
    License: project.license,
    Category: project.category,
    Tags: project.projectTags,
    SourceProjectId: project.id,
    TileSizeCm: tileSizeCm,
    SourceTileSizePx: project.map.tileSize,
    FormatVersion: UNREAL_PACK_FORMAT_VERSION,
  };
}

/**
 * UE-B-005 / F-36785d5f: final meta builder. Base meta only — signing is
 * applied by the Node-only CLI (`--sign`) or `composeSignedMeta` from
 * `@world-forge/export-unreal/signing`. A static import of signing.ts here
 * would pull `node:crypto` into every consumer of `exportToUnreal`, including
 * browsers that never sign.
 */
function buildMeta(
  project: WorldProject,
  tileSizeCm: number,
  _options: UnrealExportOptions | undefined,
): UnrealPackMeta {
  return composeBaseMeta(project, tileSizeCm);
}

/**
 * F-36785d5f: dynamically import signing.ts so the static graph of this
 * module never contains `node:crypto`. Node callers (CLI `--sign`) await
 * this after a successful export. Browser consumers must not call it.
 */
export async function applyPackSigning(
  meta: UnrealPackMeta,
  signing: {
    algorithm: SigningAlgorithm;
    packDir?: string;
    precomputedDigests?: Readonly<Record<string, string>>;
  },
): Promise<UnrealPackMeta> {
  const { composeSignedMeta, signPackDirectory } = await import('./signing.js');
  if (signing.packDir) {
    return signPackDirectory(meta, signing.packDir, {
      algorithm: signing.algorithm,
      precomputedDigests: signing.precomputedDigests,
    });
  }
  return composeSignedMeta(meta, signing);
}
