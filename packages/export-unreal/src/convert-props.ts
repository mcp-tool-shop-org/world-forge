/**
 * convert-props.ts — WorldProject prop placements → Unreal actor payload.
 *
 * F-9615478f: props were KNOWN_DROPPED with "Blueprint catalogs". The pack now
 * emits each resolved placement (LocationCm, footprint, Walkable, Interactable)
 * plus a CollisionBox when PropDefinition.walkable is false, so the UE5 loader
 * can reconstruct interior blockers the editor shows.
 *
 * Orphan placements (propId not in any definition) are dropped with a warning.
 */

import type { WorldProject } from '@world-forge/schema';
import { formatDroppedIdentities, type FidelityEntry } from './fidelity.js';
import {
  gridToUnrealAxis,
  DEFAULT_TILE_SIZE_CM,
  type UnrealVec3,
} from './coordinate-transform.js';
import type { UnrealCollisionBox, UnrealInstancingHint } from './convert-tile-layers.js';

/** Default repeated prop placements per (ZoneId, PropId) to emit an HISM hint (UE-FT-006). */
export const DEFAULT_PROP_HISM_THRESHOLD = 2;

export type UnrealPropInstancingHint = UnrealInstancingHint;

export interface ConvertPropsOptions {
  /** Minimum repeated placements per (ZoneId, PropId) to emit a hint (default: 2). */
  hismThreshold?: number;
  /** Set false to omit additive InstancingHints from the prop manifest. */
  emitInstancingHints?: boolean;
}

export interface UnrealPropActor {
  Id: string;
  PropId: string;
  DisplayName: string;
  LocationCm: UnrealVec3;
  WidthTiles: number;
  HeightTiles: number;
  Walkable: boolean;
  Interactable: boolean;
  ImagePath?: string;
  ZoneId?: string;
  Tags: string[];
  CollisionBox?: UnrealCollisionBox;
}

export interface UnrealPropManifest {
  Actors: UnrealPropActor[];
  CollisionBoxes: UnrealCollisionBox[];
  /** UE-FT-006 (v1.4.0): additive HISM batching hints for repeated prop placements per zone. */
  InstancingHints?: UnrealPropInstancingHint[];
}

export interface ConvertPropsResult {
  manifest: UnrealPropManifest;
  fidelity: FidelityEntry[];
}

export function convertProps(
  project: WorldProject,
  tileSizeCm: number = DEFAULT_TILE_SIZE_CM,
  options?: ConvertPropsOptions,
): ConvertPropsResult {
  const fidelity: FidelityEntry[] = [];
  const defs = new Map((project.props ?? []).map((p) => [p.id, p]));
  const zoneById = new Map((project.zones ?? []).map((z) => [z.id, z]));
  const rawThreshold = options?.hismThreshold;
  const propThreshold =
    typeof rawThreshold === 'number' && Number.isFinite(rawThreshold) && rawThreshold >= 1
      ? Math.floor(rawThreshold)
      : DEFAULT_PROP_HISM_THRESHOLD;
  const emitInstancingHints = options?.emitInstancingHints !== false;

  const actors: UnrealPropActor[] = [];
  const collision: UnrealCollisionBox[] = [];
  const droppedIds: string[] = [];

  for (const pl of project.propPlacements ?? []) {
    const def = defs.get(pl.propId);
    if (!def) {
      droppedIds.push(`placement "${pl.id}" (propId "${pl.propId}")`);
      continue;
    }
    const zone = pl.zoneId ? zoneById.get(pl.zoneId) : undefined;
    const location = gridToUnrealAxis(pl.gridX, pl.gridY, tileSizeCm, zone?.elevation ?? 0);
    const actor: UnrealPropActor = {
      Id: pl.id,
      PropId: pl.propId,
      DisplayName: def.name,
      LocationCm: location,
      WidthTiles: def.width,
      HeightTiles: def.height,
      Walkable: def.walkable,
      Interactable: def.interactable,
      ImagePath: def.imagePath,
      ZoneId: pl.zoneId,
      Tags: Array.isArray(def.tags) ? def.tags.slice() : [],
    };
    if (!def.walkable) {
      const box: UnrealCollisionBox = {
        OriginCm: location,
        ExtentCm: {
          WidthCm: Math.max(1, def.width) * tileSizeCm,
          DepthCm: Math.max(1, def.height) * tileSizeCm,
          HeightCm: tileSizeCm,
        },
        Source: 'prop',
        PropId: def.id,
        ZoneId: pl.zoneId,
      };
      actor.CollisionBox = box;
      collision.push(box);
    }
    actors.push(actor);
  }

  const instancingHints: UnrealPropInstancingHint[] = [];
  if (emitInstancingHints) {
    const groups = new Map<string, UnrealPropActor[]>();
    for (const actor of actors) {
      const zoneKey = actor.ZoneId ?? '';
      const key = `${zoneKey}\0${actor.PropId}`;
      const bucket = groups.get(key) ?? [];
      bucket.push(actor);
      groups.set(key, bucket);
    }
    for (const group of groups.values()) {
      if (group.length < propThreshold) continue;
      const first = group[0];
      const zoneId = first.ZoneId ?? '';
      instancingHints.push({
        BatchKey: `${zoneId || '_unzoned'}:prop:${first.PropId}`,
        ZoneId: zoneId,
        AssetId: first.PropId,
        AssetKind: 'prop',
        ...(first.ImagePath ? { ImagePath: first.ImagePath } : {}),
        Walkable: first.Walkable,
        InstanceCount: group.length,
        InstanceTransforms: group.map((a) => ({ ...a.LocationCm })),
      });
    }
  }

  if (droppedIds.length > 0) {
    const listed = formatDroppedIdentities(droppedIds);
    const message = droppedIds.length === 1
      ? `Prop ${droppedIds[0]} dropped — no PropDefinition.`
      : `${droppedIds.length} prop placement(s) dropped — no PropDefinition: ${listed}.`;
    fidelity.push({
      level: 'dropped',
      domain: 'props',
      severity: 'warning',
      fieldPath: 'propPlacements',
      message,
      reason: 'A PropPlacement.propId did not resolve to a PropDefinition; the actor cannot be emitted.',
    });
  }
  if (actors.length > 0) {
    fidelity.push({
      level: 'approximated',
      domain: 'props',
      severity: 'info',
      fieldPath: 'propPlacements',
      message: `${actors.length} prop(s) exported with LocationCm + walkable collision; the UE5 loader binds meshes from ImagePath / Blueprint catalogs.`,
      reason: 'Props ship as placed actors with footprint + Walkable; mesh binding is a runtime step.',
    });
  }
  if (instancingHints.length > 0) {
    const totalInstances = instancingHints.reduce((sum, h) => sum + h.InstanceCount, 0);
    fidelity.push({
      level: 'approximated',
      domain: 'props',
      severity: 'info',
      fieldPath: 'props.hism',
      message: `${instancingHints.length} prop HISM instancing hint(s) covering ${totalInstances} repeated placement(s) (≥ ${propThreshold} per zone, UE-FT-006).`,
      reason: 'Grouped repeated prop placements per zone so UE5 loaders can batch static meshes into UHierarchicalInstancedStaticMeshComponent.',
    });
  }

  return {
    manifest: {
      Actors: actors,
      CollisionBoxes: collision,
      ...(emitInstancingHints ? { InstancingHints: instancingHints } : {}),
    },
    fidelity,
  };
}
