// world-operations.ts — Pure, transactional, revisioned domain operations algebra
//
// Zero I/O, zero UI/Zustand dependencies. Executes batches against a deep-cloned
// snapshot with optimistic-concurrency `expectedRevision` checks, referential-integrity
// cascades, prototype-key defense, and a post-batch `validateProject` gate that rolls
// back invalid batches unless `{ allowInvalid: true }` is explicitly supplied.

import type { WorldProject } from './project.js';
import type { WorldMap, Zone, ZoneConnection, Landmark } from './spatial.js';
import type { District } from './districts.js';
import type { EntityPlacement, ItemPlacement, SpawnPoint, EncounterAnchor } from './entities.js';
import type { DialogueDefinition, DialogueNode } from './dialogue.js';
import type { AssetEntry } from './assets.js';
import { isValidMode } from './authoring-mode.js';
import { isDangerousObjectKey } from './project-shape.js';
import { validateProject, stampProjectSchemaVersion, type ValidationResult } from './validate.js';
import { computeWorldRevision, diffWorldProjects, type WorldProjectDiff } from './world-revision.js';

export type ProjectMetaPatch = Partial<
  Pick<
    WorldProject,
    | 'id'
    | 'name'
    | 'description'
    | 'version'
    | 'genre'
    | 'tones'
    | 'difficulty'
    | 'narratorTone'
    | 'schemaVersion'
    | 'mode'
    | 'author'
    | 'license'
    | 'category'
    | 'projectTags'
  >
>;

/** Discriminated union of pure authoring operations across WorldProject core domains. */
export type WorldOperation =
  // Project metadata & map
  | { type: 'update_project_meta'; patch: ProjectMetaPatch }
  | { type: 'update_map'; patch: Partial<WorldMap> }
  // Zones
  | { type: 'add_zone'; zone: Zone }
  | { type: 'update_zone'; zoneId: string; patch: Partial<Omit<Zone, 'id'>> }
  | {
      type: 'remove_zone';
      zoneId: string;
      /**
       * When true (default), also remove zone-attached placements (entities, items, spawns,
       * landmarks, encounters, hotspots, stations, markets, buildings, hubs, strongholds,
       * props, transitions) so referential integrity remains valid. Pass false to leave
       * attached placements untouched (useful for GUI diagnostics with `allowInvalid: true`).
       */
      cascadeAttached?: boolean;
    }
  | { type: 'assign_zones_to_district'; zoneIds: readonly string[]; districtId?: string }
  // Districts
  | { type: 'add_district'; district: District }
  | { type: 'update_district'; districtId: string; patch: Partial<Omit<District, 'id'>> }
  | { type: 'remove_district'; districtId: string }
  // Connections (maintain zone.neighbors symmetry)
  | { type: 'add_connection'; connection: ZoneConnection }
  | {
      type: 'update_connection';
      fromZoneId: string;
      toZoneId: string;
      patch: Partial<Omit<ZoneConnection, 'fromZoneId' | 'toZoneId'>>;
    }
  | { type: 'remove_connection'; fromZoneId: string; toZoneId: string }
  | { type: 'swap_connection'; fromZoneId: string; toZoneId: string }
  // Entity placements
  | { type: 'add_entity'; entity: EntityPlacement }
  | { type: 'update_entity'; entityId: string; patch: Partial<Omit<EntityPlacement, 'entityId'>> }
  | { type: 'remove_entity'; entityId: string }
  // Item placements
  | { type: 'add_item'; item: ItemPlacement }
  | { type: 'update_item'; itemId: string; patch: Partial<Omit<ItemPlacement, 'itemId'>> }
  | {
      type: 'remove_item';
      itemId: string;
      /** When true (default), scrub removed itemId from `playerTemplate.startingInventory` and `startingEquipment`. */
      clearPlayerRefs?: boolean;
    }
  // Spawn points
  | { type: 'add_spawn_point'; spawnPoint: SpawnPoint }
  | { type: 'update_spawn_point'; spawnPointId: string; patch: Partial<Omit<SpawnPoint, 'id'>> }
  | { type: 'remove_spawn_point'; spawnPointId: string }
  | { type: 'set_default_spawn_point'; spawnPointId: string }
  // Landmarks
  | { type: 'add_landmark'; landmark: Landmark }
  | { type: 'update_landmark'; landmarkId: string; patch: Partial<Omit<Landmark, 'id'>> }
  | { type: 'remove_landmark'; landmarkId: string }
  // Dialogues & dialogue nodes
  | { type: 'add_dialogue'; dialogue: DialogueDefinition }
  | { type: 'update_dialogue'; dialogueId: string; patch: Partial<Omit<DialogueDefinition, 'id'>> }
  | {
      type: 'remove_dialogue';
      dialogueId: string;
      /** When true (default), clear `entityPlacement.dialogueId` references to this dialogue. */
      clearEntityRefs?: boolean;
    }
  | { type: 'add_dialogue_node'; dialogueId: string; node: DialogueNode }
  | { type: 'update_dialogue_node'; dialogueId: string; nodeId: string; patch: Partial<Omit<DialogueNode, 'id'>> }
  | { type: 'remove_dialogue_node'; dialogueId: string; nodeId: string }
  // Encounter anchors
  | { type: 'add_encounter'; encounter: EncounterAnchor }
  | { type: 'update_encounter'; encounterId: string; patch: Partial<Omit<EncounterAnchor, 'id'>> }
  | { type: 'remove_encounter'; encounterId: string }
  // Assets
  | { type: 'add_asset'; asset: AssetEntry }
  | { type: 'update_asset'; assetId: string; patch: Partial<Omit<AssetEntry, 'id'>> }
  | {
      type: 'remove_asset';
      assetId: string;
      /** When true (default), clear references to this asset across zones, entities, items, and landmarks. */
      clearAssetRefs?: boolean;
    };

export type WorldOperationErrorCode =
  | 'REVISION_MISMATCH'
  | 'DUPLICATE_ID'
  | 'NOT_FOUND'
  | 'INVALID_OPERATION'
  | 'VALIDATION_FAILED';

export interface ApplyWorldOperationsOptions {
  /** Optimistic concurrency guard: must match `computeWorldRevision(project)` before applying. */
  expectedRevision?: string;
  /**
   * When false (default), runs `validateProject` on the resulting snapshot and rolls back
   * (returning `code: 'VALIDATION_FAILED'`) if any schema validation errors exist.
   * Pass `true` to permit saving draft/in-progress states with open validation errors.
   */
  allowInvalid?: boolean;
  /** When true, stamp `SCHEMA_VERSION` onto the resulting project before hashing/returning. */
  stampSchemaVersion?: boolean;
}

export type ApplyWorldOperationsResult =
  | {
      ok: true;
      project: WorldProject;
      beforeRevision: string;
      afterRevision: string;
      appliedCount: number;
      diff: WorldProjectDiff;
      validation: ValidationResult;
    }
  | {
      ok: false;
      code: WorldOperationErrorCode;
      opIndex?: number;
      opType?: string;
      message: string;
      path?: string;
      expectedRevision?: string;
      actualRevision?: string;
      validation?: ValidationResult;
    };

type StepFailure = {
  code: Exclude<WorldOperationErrorCode, 'REVISION_MISMATCH' | 'VALIDATION_FAILED'>;
  message: string;
  path?: string;
};

type StepResult = { ok: true; project: WorldProject } | { ok: false; failure: StepFailure };

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function sanitizeDialogueNodes(
  nodes: Record<string, DialogueNode>,
): { ok: true; nodes: Record<string, DialogueNode> } | { ok: false; key: string } {
  const out: Record<string, DialogueNode> = {};
  for (const [k, v] of Object.entries(nodes)) {
    if (isDangerousObjectKey(k)) {
      return { ok: false, key: k };
    }
    Object.defineProperty(out, k, {
      value: deepClone(v),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { ok: true, nodes: out };
}

function hasDirectedEdge(connections: readonly ZoneConnection[], fromId: string, toId: string): boolean {
  return connections.some(
    (c) =>
      (c.fromZoneId === fromId && c.toZoneId === toId) ||
      (c.bidirectional && c.fromZoneId === toId && c.toZoneId === fromId),
  );
}

function hasBidirectionalOrPairedEdge(
  connections: readonly ZoneConnection[],
  a: string,
  b: string,
): boolean {
  return hasDirectedEdge(connections, a, b) && hasDirectedEdge(connections, b, a);
}

function scrubPlayerItemRefs(project: WorldProject, removedItemIds: ReadonlySet<string>): WorldProject['playerTemplate'] {
  if (!project.playerTemplate || removedItemIds.size === 0) return project.playerTemplate;
  const pt = project.playerTemplate;
  const startingInventory = Array.isArray(pt.startingInventory)
    ? pt.startingInventory.filter((id) => !removedItemIds.has(id))
    : pt.startingInventory;
  const startingEquipment = pt.startingEquipment
    ? Object.fromEntries(Object.entries(pt.startingEquipment).filter(([, itemId]) => !removedItemIds.has(itemId)))
    : pt.startingEquipment;
  return { ...pt, startingInventory, startingEquipment };
}

function syncEndpointNeighbors(
  zones: readonly Zone[],
  connections: readonly ZoneConnection[],
  affectedPairs: readonly [string, string][],
): Zone[] {
  const affectedZoneIds = new Set<string>();
  for (const [a, b] of affectedPairs) {
    affectedZoneIds.add(a);
    affectedZoneIds.add(b);
  }
  return zones.map((z) => {
    if (!affectedZoneIds.has(z.id)) return z;
    let neighbors = [...(z.neighbors ?? [])];
    for (const [a, b] of affectedPairs) {
      const symmetric = hasBidirectionalOrPairedEdge(connections, a, b);
      if (z.id === a) {
        if (symmetric && !neighbors.includes(b)) neighbors.push(b);
        else if (!symmetric) neighbors = neighbors.filter((n) => n !== b);
      }
      if (z.id === b) {
        if (symmetric && !neighbors.includes(a)) neighbors.push(a);
        else if (!symmetric) neighbors = neighbors.filter((n) => n !== a);
      }
    }
    return { ...z, neighbors };
  });
}

const REQUIRED_META_PATCH_KEYS = [
  'id', 'name', 'description', 'version', 'genre', 'tones', 'difficulty', 'narratorTone',
] as const;

const OPTIONAL_META_PATCH_KEYS = [
  'schemaVersion', 'mode', 'author', 'license', 'category', 'projectTags',
] as const;

function applyMetaPatchField<K extends keyof ProjectMetaPatch>(
  target: WorldProject,
  patch: ProjectMetaPatch,
  key: K,
): void {
  if (!Object.hasOwn(patch, key)) return;
  const val = patch[key];
  if (val === undefined) {
    Reflect.deleteProperty(target, key);
  } else {
    const cloned: WorldProject[K] = deepClone(val);
    target[key] = cloned;
  }
}

function applySingleOperation(p: WorldProject, op: WorldOperation): StepResult {
  if (!isPlainObj(op) || typeof op.type !== 'string') {
    return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'Operation must be an object with a string "type".' } };
  }

  switch (op.type) {
    case 'update_project_meta': {
      if (!isPlainObj(op.patch)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'update_project_meta requires a plain-object patch.', path: 'patch' } };
      }
      if (op.patch.mode !== undefined && !isValidMode(op.patch.mode)) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: `Invalid authoring mode "${String(op.patch.mode)}".`, path: 'mode' },
        };
      }
      const next: WorldProject = { ...p };
      for (const key of REQUIRED_META_PATCH_KEYS) {
        applyMetaPatchField(next, op.patch, key);
      }
      for (const key of OPTIONAL_META_PATCH_KEYS) {
        applyMetaPatchField(next, op.patch, key);
      }
      return { ok: true, project: next };
    }

    case 'update_map': {
      if (!isPlainObj(op.patch)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'update_map requires a plain-object patch.', path: 'map' } };
      }
      for (const dim of ['gridWidth', 'gridHeight', 'tileSize'] as const) {
        const v = op.patch[dim];
        if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)) {
          return {
            ok: false,
            failure: { code: 'INVALID_OPERATION', message: `map.${dim} must be a finite positive number.`, path: `map.${dim}` },
          };
        }
      }
      return { ok: true, project: { ...p, map: { ...p.map, ...deepClone(op.patch) } } };
    }

    case 'add_zone': {
      if (!isPlainObj(op.zone) || !isNonEmptyString(op.zone.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_zone requires a zone with a non-empty id.', path: 'zones' } };
      }
      if (p.zones.some((z) => z.id === op.zone.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Zone "${op.zone.id}" already exists.`, path: 'zones' } };
      }
      const cloned = deepClone(op.zone);
      let districts = p.districts;
      if (cloned.parentDistrictId) {
        if (!p.districts.some((d) => d.id === cloned.parentDistrictId)) {
          return {
            ok: false,
            failure: {
              code: 'NOT_FOUND',
              message: `Parent district "${cloned.parentDistrictId}" does not exist.`,
              path: 'zones',
            },
          };
        }
        districts = p.districts.map((d) =>
          d.id === cloned.parentDistrictId && !d.zoneIds.includes(cloned.id)
            ? { ...d, zoneIds: [...d.zoneIds, cloned.id] }
            : d,
        );
      }
      return { ok: true, project: { ...p, zones: [...p.zones, cloned], districts } };
    }

    case 'update_zone': {
      const idx = p.zones.findIndex((z) => z.id === op.zoneId);
      if (idx === -1) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Zone "${op.zoneId}" not found.`, path: 'zones' } };
      }
      if (!isPlainObj(op.patch)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'update_zone requires a plain-object patch.', path: 'zones' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      const updatedZones = p.zones.map((z) => (z.id === op.zoneId ? { ...z, ...patch } : z));
      let districts = p.districts;
      if (Object.hasOwn(op.patch, 'parentDistrictId')) {
        const nextDistrictId = op.patch.parentDistrictId;
        if (nextDistrictId !== undefined && !p.districts.some((d) => d.id === nextDistrictId)) {
          return {
            ok: false,
            failure: { code: 'NOT_FOUND', message: `District "${nextDistrictId}" not found.`, path: 'districts' },
          };
        }
        districts = p.districts.map((d) => {
          if (nextDistrictId !== undefined && d.id === nextDistrictId) {
            return d.zoneIds.includes(op.zoneId) ? d : { ...d, zoneIds: [...d.zoneIds, op.zoneId] };
          }
          return d.zoneIds.includes(op.zoneId)
            ? { ...d, zoneIds: d.zoneIds.filter((zid) => zid !== op.zoneId) }
            : d;
        });
      }
      return { ok: true, project: { ...p, zones: updatedZones, districts } };
    }

    case 'remove_zone': {
      if (!p.zones.some((z) => z.id === op.zoneId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Zone "${op.zoneId}" not found.`, path: 'zones' } };
      }
      const id = op.zoneId;
      const cascade = op.cascadeAttached ?? true;
      const next: WorldProject = {
        ...p,
        zones: p.zones
          .filter((z) => z.id !== id)
          .map((z) => ({
            ...z,
            neighbors: (z.neighbors ?? []).filter((n) => n !== id),
            exits: (z.exits ?? []).filter((e) => e.targetZoneId !== id),
          })),
        connections: p.connections.filter((c) => c.fromZoneId !== id && c.toZoneId !== id),
        districts: p.districts.map((d) => ({ ...d, zoneIds: d.zoneIds.filter((zid) => zid !== id) })),
        ambientLayers: p.ambientLayers.map((al) => ({ ...al, zoneIds: al.zoneIds.filter((zid) => zid !== id) })),
        ...(p.stratumLinks !== undefined
          ? {
              stratumLinks: p.stratumLinks.map((sl) => {
                const copy = { ...sl };
                if (copy.fromZoneId === id) delete copy.fromZoneId;
                if (copy.toZoneId === id) delete copy.toZoneId;
                return copy;
              }),
            }
          : {}),
      };
      if (cascade) {
        const removedItemIds = new Set(p.itemPlacements.filter((it) => it.zoneId === id).map((it) => it.itemId));
        next.entityPlacements = p.entityPlacements.filter((e) => e.zoneId !== id);
        next.itemPlacements = p.itemPlacements.filter((it) => it.zoneId !== id);
        if (removedItemIds.size > 0 && next.playerTemplate) {
          next.playerTemplate = scrubPlayerItemRefs(next, removedItemIds);
        }
        next.spawnPoints = p.spawnPoints.filter((sp) => sp.zoneId !== id);
        next.landmarks = p.landmarks.filter((lm) => lm.zoneId !== id);
        next.encounterAnchors = p.encounterAnchors.filter((enc) => enc.zoneId !== id);
        next.pressureHotspots = p.pressureHotspots.filter((ph) => ph.zoneId !== id);
        next.craftingStations = p.craftingStations.filter((cs) => cs.zoneId !== id);
        next.marketNodes = p.marketNodes.filter((mn) => mn.zoneId !== id);
        next.propPlacements = p.propPlacements.filter((pp) => pp.zoneId !== id);
        if (p.buildings !== undefined) next.buildings = p.buildings.filter((b) => b.zoneId !== id);
        if (p.hubs !== undefined) next.hubs = p.hubs.filter((h) => h.zoneId !== id);
        if (p.strongholds !== undefined) next.strongholds = p.strongholds.filter((s) => s.zoneId !== id);
        if (p.transitions !== undefined) {
          next.transitions = p.transitions.filter((t) => t.zoneId !== id && t.targetZoneId !== id);
        }
      }
      return { ok: true, project: next };
    }

    case 'assign_zones_to_district': {
      if (!Array.isArray(op.zoneIds) || op.zoneIds.length === 0) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: 'assign_zones_to_district requires a non-empty zoneIds array.', path: 'zones' },
        };
      }
      for (const zid of op.zoneIds) {
        if (!p.zones.some((z) => z.id === zid)) {
          return { ok: false, failure: { code: 'NOT_FOUND', message: `Zone "${zid}" not found.`, path: 'zones' } };
        }
      }
      if (op.districtId !== undefined && !p.districts.some((d) => d.id === op.districtId)) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `District "${op.districtId}" not found.`, path: 'districts' },
        };
      }
      const targetSet = new Set(op.zoneIds);
      const zones = p.zones.map((z) =>
        targetSet.has(z.id)
          ? op.districtId !== undefined
            ? { ...z, parentDistrictId: op.districtId }
            : (() => {
                const copy = { ...z };
                delete copy.parentDistrictId;
                return copy;
              })()
          : z,
      );
      const districts = p.districts.map((d) => {
        if (op.districtId !== undefined && d.id === op.districtId) {
          return { ...d, zoneIds: [...new Set([...d.zoneIds, ...op.zoneIds])] };
        }
        const filtered = d.zoneIds.filter((zid) => !targetSet.has(zid));
        return filtered.length !== d.zoneIds.length ? { ...d, zoneIds: filtered } : d;
      });
      return { ok: true, project: { ...p, zones, districts } };
    }

    case 'add_district': {
      if (!isPlainObj(op.district) || !isNonEmptyString(op.district.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_district requires a district with a non-empty id.', path: 'districts' } };
      }
      if (p.districts.some((d) => d.id === op.district.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `District "${op.district.id}" already exists.`, path: 'districts' } };
      }
      const cloned = deepClone(op.district);
      const memberSet = new Set(cloned.zoneIds ?? []);
      const zones =
        memberSet.size > 0
          ? p.zones.map((z) => (memberSet.has(z.id) ? { ...z, parentDistrictId: cloned.id } : z))
          : p.zones;
      const districts = [
        ...p.districts.map((d) =>
          memberSet.size > 0 ? { ...d, zoneIds: d.zoneIds.filter((zid) => !memberSet.has(zid)) } : d,
        ),
        cloned,
      ];
      return { ok: true, project: { ...p, zones, districts } };
    }

    case 'update_district': {
      if (!p.districts.some((d) => d.id === op.districtId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `District "${op.districtId}" not found.`, path: 'districts' } };
      }
      if (!isPlainObj(op.patch)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'update_district requires a plain-object patch.', path: 'districts' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      const districts = p.districts.map((d) => (d.id === op.districtId ? { ...d, ...patch } : d));
      return { ok: true, project: { ...p, districts } };
    }

    case 'remove_district': {
      if (!p.districts.some((d) => d.id === op.districtId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `District "${op.districtId}" not found.`, path: 'districts' } };
      }
      return {
        ok: true,
        project: {
          ...p,
          districts: p.districts.filter((d) => d.id !== op.districtId),
          zones: p.zones.map((z) => {
            if (z.parentDistrictId !== op.districtId) return z;
            const copy = { ...z };
            delete copy.parentDistrictId;
            return copy;
          }),
          factionPresences: p.factionPresences.map((fp) => ({
            ...fp,
            districtIds: fp.districtIds.filter((did) => did !== op.districtId),
          })),
        },
      };
    }

    case 'add_connection': {
      const c = op.connection;
      if (!isPlainObj(c) || !isNonEmptyString(c.fromZoneId) || !isNonEmptyString(c.toZoneId)) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: 'add_connection requires non-empty fromZoneId and toZoneId.', path: 'connections' },
        };
      }
      if (c.fromZoneId === c.toZoneId) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: 'Connection cannot link a zone to itself.', path: 'connections' },
        };
      }
      if (!p.zones.some((z) => z.id === c.fromZoneId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Source zone "${c.fromZoneId}" not found.`, path: 'connections' } };
      }
      if (!p.zones.some((z) => z.id === c.toZoneId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Target zone "${c.toZoneId}" not found.`, path: 'connections' } };
      }
      if (p.connections.some((ex) => ex.fromZoneId === c.fromZoneId && ex.toZoneId === c.toZoneId)) {
        return {
          ok: false,
          failure: { code: 'DUPLICATE_ID', message: `Connection "${c.fromZoneId}->${c.toZoneId}" already exists.`, path: 'connections' },
        };
      }
      const connections = [...p.connections, deepClone(c)];
      const zones = syncEndpointNeighbors(p.zones, connections, [[c.fromZoneId, c.toZoneId]]);
      return { ok: true, project: { ...p, connections, zones } };
    }

    case 'update_connection': {
      const prev = p.connections.find((c) => c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId);
      if (!prev) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `Connection "${op.fromZoneId}->${op.toZoneId}" not found.`, path: 'connections' },
        };
      }
      if (!isPlainObj(op.patch)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'update_connection requires a plain-object patch.', path: 'connections' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).fromZoneId;
      delete (patch as Record<string, unknown>).toZoneId;
      const connections = p.connections.map((c) =>
        c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId ? { ...c, ...patch } : c,
      );
      const zones = syncEndpointNeighbors(p.zones, connections, [[op.fromZoneId, op.toZoneId]]);
      return { ok: true, project: { ...p, connections, zones } };
    }

    case 'remove_connection': {
      const exists = p.connections.some((c) => c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId);
      if (!exists) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `Connection "${op.fromZoneId}->${op.toZoneId}" not found.`, path: 'connections' },
        };
      }
      const connections = p.connections.filter(
        (c) => !(c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId),
      );
      const zones = syncEndpointNeighbors(p.zones, connections, [[op.fromZoneId, op.toZoneId]]);
      return { ok: true, project: { ...p, connections, zones } };
    }

    case 'swap_connection': {
      const conn = p.connections.find((c) => c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId);
      if (!conn) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `Connection "${op.fromZoneId}->${op.toZoneId}" not found.`, path: 'connections' },
        };
      }
      if (p.connections.some((c) => c.fromZoneId === op.toZoneId && c.toZoneId === op.fromZoneId)) {
        return {
          ok: false,
          failure: {
            code: 'DUPLICATE_ID',
            message: `Reversed connection "${op.toZoneId}->${op.fromZoneId}" already exists.`,
            path: 'connections',
          },
        };
      }
      const connections = p.connections.map((c) =>
        c.fromZoneId === op.fromZoneId && c.toZoneId === op.toZoneId
          ? { ...c, fromZoneId: op.toZoneId, toZoneId: op.fromZoneId }
          : c,
      );
      const zones = syncEndpointNeighbors(p.zones, connections, [[op.fromZoneId, op.toZoneId]]);
      return { ok: true, project: { ...p, connections, zones } };
    }

    case 'add_entity': {
      if (!isPlainObj(op.entity) || !isNonEmptyString(op.entity.entityId)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_entity requires a non-empty entityId.', path: 'entityPlacements' } };
      }
      if (p.entityPlacements.some((e) => e.entityId === op.entity.entityId)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Entity "${op.entity.entityId}" already exists.`, path: 'entityPlacements' } };
      }
      return { ok: true, project: { ...p, entityPlacements: [...p.entityPlacements, deepClone(op.entity)] } };
    }

    case 'update_entity': {
      if (!p.entityPlacements.some((e) => e.entityId === op.entityId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Entity "${op.entityId}" not found.`, path: 'entityPlacements' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).entityId;
      return {
        ok: true,
        project: {
          ...p,
          entityPlacements: p.entityPlacements.map((e) => (e.entityId === op.entityId ? { ...e, ...patch } : e)),
        },
      };
    }

    case 'remove_entity': {
      if (!p.entityPlacements.some((e) => e.entityId === op.entityId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Entity "${op.entityId}" not found.`, path: 'entityPlacements' } };
      }
      return {
        ok: true,
        project: {
          ...p,
          entityPlacements: p.entityPlacements.filter((e) => e.entityId !== op.entityId),
        },
      };
    }

    case 'add_item': {
      if (!isPlainObj(op.item) || !isNonEmptyString(op.item.itemId)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_item requires a non-empty itemId.', path: 'itemPlacements' } };
      }
      if (p.itemPlacements.some((it) => it.itemId === op.item.itemId)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Item "${op.item.itemId}" already exists.`, path: 'itemPlacements' } };
      }
      return { ok: true, project: { ...p, itemPlacements: [...p.itemPlacements, deepClone(op.item)] } };
    }

    case 'update_item': {
      if (!p.itemPlacements.some((it) => it.itemId === op.itemId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Item "${op.itemId}" not found.`, path: 'itemPlacements' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).itemId;
      return {
        ok: true,
        project: {
          ...p,
          itemPlacements: p.itemPlacements.map((it) => (it.itemId === op.itemId ? { ...it, ...patch } : it)),
        },
      };
    }

    case 'remove_item': {
      if (!p.itemPlacements.some((it) => it.itemId === op.itemId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Item "${op.itemId}" not found.`, path: 'itemPlacements' } };
      }
      const clearRefs = op.clearPlayerRefs ?? true;
      const next: WorldProject = {
        ...p,
        itemPlacements: p.itemPlacements.filter((it) => it.itemId !== op.itemId),
      };
      if (clearRefs && next.playerTemplate) {
        next.playerTemplate = scrubPlayerItemRefs(next, new Set([op.itemId]));
      }
      return { ok: true, project: next };
    }

    case 'add_spawn_point': {
      if (!isPlainObj(op.spawnPoint) || !isNonEmptyString(op.spawnPoint.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_spawn_point requires a non-empty id.', path: 'spawnPoints' } };
      }
      if (p.spawnPoints.some((sp) => sp.id === op.spawnPoint.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Spawn point "${op.spawnPoint.id}" already exists.`, path: 'spawnPoints' } };
      }
      const cloned = deepClone(op.spawnPoint);
      const existing = cloned.isDefault
        ? p.spawnPoints.map((sp) => ({ ...sp, isDefault: false }))
        : p.spawnPoints;
      return { ok: true, project: { ...p, spawnPoints: [...existing, cloned] } };
    }

    case 'update_spawn_point': {
      if (!p.spawnPoints.some((sp) => sp.id === op.spawnPointId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Spawn point "${op.spawnPointId}" not found.`, path: 'spawnPoints' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      return {
        ok: true,
        project: {
          ...p,
          spawnPoints: p.spawnPoints.map((sp) => {
            if (sp.id === op.spawnPointId) return { ...sp, ...patch };
            if (patch.isDefault === true) return { ...sp, isDefault: false };
            return sp;
          }),
        },
      };
    }

    case 'remove_spawn_point': {
      if (!p.spawnPoints.some((sp) => sp.id === op.spawnPointId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Spawn point "${op.spawnPointId}" not found.`, path: 'spawnPoints' } };
      }
      return {
        ok: true,
        project: {
          ...p,
          spawnPoints: p.spawnPoints.filter((sp) => sp.id !== op.spawnPointId),
        },
      };
    }

    case 'set_default_spawn_point': {
      if (!p.spawnPoints.some((sp) => sp.id === op.spawnPointId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Spawn point "${op.spawnPointId}" not found.`, path: 'spawnPoints' } };
      }
      return {
        ok: true,
        project: {
          ...p,
          spawnPoints: p.spawnPoints.map((sp) => ({ ...sp, isDefault: sp.id === op.spawnPointId })),
        },
      };
    }

    case 'add_landmark': {
      if (!isPlainObj(op.landmark) || !isNonEmptyString(op.landmark.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_landmark requires a non-empty id.', path: 'landmarks' } };
      }
      if (p.landmarks.some((lm) => lm.id === op.landmark.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Landmark "${op.landmark.id}" already exists.`, path: 'landmarks' } };
      }
      return { ok: true, project: { ...p, landmarks: [...p.landmarks, deepClone(op.landmark)] } };
    }

    case 'update_landmark': {
      if (!p.landmarks.some((lm) => lm.id === op.landmarkId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Landmark "${op.landmarkId}" not found.`, path: 'landmarks' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      return {
        ok: true,
        project: {
          ...p,
          landmarks: p.landmarks.map((lm) => (lm.id === op.landmarkId ? { ...lm, ...patch } : lm)),
        },
      };
    }

    case 'remove_landmark': {
      if (!p.landmarks.some((lm) => lm.id === op.landmarkId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Landmark "${op.landmarkId}" not found.`, path: 'landmarks' } };
      }
      return {
        ok: true,
        project: { ...p, landmarks: p.landmarks.filter((lm) => lm.id !== op.landmarkId) },
      };
    }

    case 'add_dialogue': {
      if (!isPlainObj(op.dialogue) || !isNonEmptyString(op.dialogue.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_dialogue requires a non-empty id.', path: 'dialogues' } };
      }
      if (p.dialogues.some((d) => d.id === op.dialogue.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Dialogue "${op.dialogue.id}" already exists.`, path: 'dialogues' } };
      }
      const sanitizedNodes = sanitizeDialogueNodes(op.dialogue.nodes ?? {});
      if (!sanitizedNodes.ok) {
        return {
          ok: false,
          failure: {
            code: 'INVALID_OPERATION',
            message: `Disallowed dialogue node key "${sanitizedNodes.key}".`,
            path: `dialogues.${op.dialogue.id}.nodes`,
          },
        };
      }
      const cloned: DialogueDefinition = { ...deepClone(op.dialogue), nodes: sanitizedNodes.nodes };
      return { ok: true, project: { ...p, dialogues: [...p.dialogues, cloned] } };
    }

    case 'update_dialogue': {
      if (!p.dialogues.some((d) => d.id === op.dialogueId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Dialogue "${op.dialogueId}" not found.`, path: 'dialogues' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      if (patch.nodes !== undefined) {
        if (!isPlainObj(patch.nodes)) {
          return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'Dialogue nodes must be a plain object.', path: 'dialogues' } };
        }
        const sanitizedNodes = sanitizeDialogueNodes(patch.nodes);
        if (!sanitizedNodes.ok) {
          return {
            ok: false,
            failure: {
              code: 'INVALID_OPERATION',
              message: `Disallowed dialogue node key "${sanitizedNodes.key}".`,
              path: `dialogues.${op.dialogueId}.nodes`,
            },
          };
        }
        patch.nodes = sanitizedNodes.nodes;
      }
      return {
        ok: true,
        project: {
          ...p,
          dialogues: p.dialogues.map((d) => (d.id === op.dialogueId ? { ...d, ...patch } : d)),
        },
      };
    }

    case 'remove_dialogue': {
      if (!p.dialogues.some((d) => d.id === op.dialogueId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Dialogue "${op.dialogueId}" not found.`, path: 'dialogues' } };
      }
      const clearRefs = op.clearEntityRefs ?? true;
      return {
        ok: true,
        project: {
          ...p,
          dialogues: p.dialogues.filter((d) => d.id !== op.dialogueId),
          entityPlacements: clearRefs
            ? p.entityPlacements.map((e) => {
                if (e.dialogueId !== op.dialogueId) return e;
                const copy = { ...e };
                delete copy.dialogueId;
                return copy;
              })
            : p.entityPlacements,
        },
      };
    }

    case 'add_dialogue_node': {
      const dlg = p.dialogues.find((d) => d.id === op.dialogueId);
      if (!dlg) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Dialogue "${op.dialogueId}" not found.`, path: 'dialogues' } };
      }
      if (!isPlainObj(op.node) || !isNonEmptyString(op.node.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_dialogue_node requires a non-empty node.id.', path: 'dialogues' } };
      }
      if (isDangerousObjectKey(op.node.id)) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: `Disallowed dialogue node id "${op.node.id}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      if (Object.hasOwn(dlg.nodes, op.node.id)) {
        return {
          ok: false,
          failure: { code: 'DUPLICATE_ID', message: `Dialogue node "${op.node.id}" already exists in "${op.dialogueId}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      const nextNodes: Record<string, DialogueNode> = { ...dlg.nodes };
      Object.defineProperty(nextNodes, op.node.id, {
        value: deepClone(op.node),
        enumerable: true,
        writable: true,
        configurable: true,
      });
      return {
        ok: true,
        project: {
          ...p,
          dialogues: p.dialogues.map((d) => (d.id === op.dialogueId ? { ...d, nodes: nextNodes } : d)),
        },
      };
    }

    case 'update_dialogue_node': {
      const dlg = p.dialogues.find((d) => d.id === op.dialogueId);
      if (!dlg) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Dialogue "${op.dialogueId}" not found.`, path: 'dialogues' } };
      }
      if (isDangerousObjectKey(op.nodeId)) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: `Disallowed dialogue node id "${op.nodeId}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      if (!Object.hasOwn(dlg.nodes, op.nodeId)) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `Dialogue node "${op.nodeId}" not found in "${op.dialogueId}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      const nextNodes: Record<string, DialogueNode> = { ...dlg.nodes };
      Object.defineProperty(nextNodes, op.nodeId, {
        value: { ...dlg.nodes[op.nodeId], ...patch },
        enumerable: true,
        writable: true,
        configurable: true,
      });
      return {
        ok: true,
        project: {
          ...p,
          dialogues: p.dialogues.map((d) => (d.id === op.dialogueId ? { ...d, nodes: nextNodes } : d)),
        },
      };
    }

    case 'remove_dialogue_node': {
      const dlg = p.dialogues.find((d) => d.id === op.dialogueId);
      if (!dlg) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Dialogue "${op.dialogueId}" not found.`, path: 'dialogues' } };
      }
      if (isDangerousObjectKey(op.nodeId)) {
        return {
          ok: false,
          failure: { code: 'INVALID_OPERATION', message: `Disallowed dialogue node id "${op.nodeId}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      if (!Object.hasOwn(dlg.nodes, op.nodeId)) {
        return {
          ok: false,
          failure: { code: 'NOT_FOUND', message: `Dialogue node "${op.nodeId}" not found in "${op.dialogueId}".`, path: `dialogues.${op.dialogueId}.nodes` },
        };
      }
      const nextNodes: Record<string, DialogueNode> = {};
      for (const [k, v] of Object.entries(dlg.nodes)) {
        if (k === op.nodeId || isDangerousObjectKey(k)) continue;
        Object.defineProperty(nextNodes, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return {
        ok: true,
        project: {
          ...p,
          dialogues: p.dialogues.map((d) => (d.id === op.dialogueId ? { ...d, nodes: nextNodes } : d)),
        },
      };
    }

    case 'add_encounter': {
      if (!isPlainObj(op.encounter) || !isNonEmptyString(op.encounter.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_encounter requires a non-empty id.', path: 'encounterAnchors' } };
      }
      if (p.encounterAnchors.some((e) => e.id === op.encounter.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Encounter "${op.encounter.id}" already exists.`, path: 'encounterAnchors' } };
      }
      return { ok: true, project: { ...p, encounterAnchors: [...p.encounterAnchors, deepClone(op.encounter)] } };
    }

    case 'update_encounter': {
      if (!p.encounterAnchors.some((e) => e.id === op.encounterId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Encounter "${op.encounterId}" not found.`, path: 'encounterAnchors' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      return {
        ok: true,
        project: {
          ...p,
          encounterAnchors: p.encounterAnchors.map((e) => (e.id === op.encounterId ? { ...e, ...patch } : e)),
        },
      };
    }

    case 'remove_encounter': {
      if (!p.encounterAnchors.some((e) => e.id === op.encounterId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Encounter "${op.encounterId}" not found.`, path: 'encounterAnchors' } };
      }
      return {
        ok: true,
        project: { ...p, encounterAnchors: p.encounterAnchors.filter((e) => e.id !== op.encounterId) },
      };
    }

    case 'add_asset': {
      if (!isPlainObj(op.asset) || !isNonEmptyString(op.asset.id)) {
        return { ok: false, failure: { code: 'INVALID_OPERATION', message: 'add_asset requires a non-empty id.', path: 'assets' } };
      }
      if (p.assets.some((a) => a.id === op.asset.id)) {
        return { ok: false, failure: { code: 'DUPLICATE_ID', message: `Asset "${op.asset.id}" already exists.`, path: 'assets' } };
      }
      return { ok: true, project: { ...p, assets: [...p.assets, deepClone(op.asset)] } };
    }

    case 'update_asset': {
      if (!p.assets.some((a) => a.id === op.assetId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Asset "${op.assetId}" not found.`, path: 'assets' } };
      }
      const patch = deepClone(op.patch);
      delete (patch as Record<string, unknown>).id;
      return {
        ok: true,
        project: {
          ...p,
          assets: p.assets.map((a) => (a.id === op.assetId ? { ...a, ...patch } : a)),
        },
      };
    }

    case 'remove_asset': {
      if (!p.assets.some((a) => a.id === op.assetId)) {
        return { ok: false, failure: { code: 'NOT_FOUND', message: `Asset "${op.assetId}" not found.`, path: 'assets' } };
      }
      const aid = op.assetId;
      const clearRefs = op.clearAssetRefs ?? true;
      const next: WorldProject = {
        ...p,
        assets: p.assets.filter((a) => a.id !== aid),
      };
      if (clearRefs) {
        next.zones = p.zones.map((z) => {
          const copy = { ...z };
          if (copy.backgroundId === aid) delete copy.backgroundId;
          if (copy.skylineRef === aid) delete copy.skylineRef;
          if (copy.skyAtmosphereRef === aid) delete copy.skyAtmosphereRef;
          return copy;
        });
        next.entityPlacements = p.entityPlacements.map((e) => {
          const copy = { ...e };
          if (copy.portraitId === aid) delete copy.portraitId;
          if (copy.spriteId === aid) delete copy.spriteId;
          return copy;
        });
        next.itemPlacements = p.itemPlacements.map((it) => {
          if (it.iconId !== aid) return it;
          const copy = { ...it };
          delete copy.iconId;
          return copy;
        });
        next.landmarks = p.landmarks.map((lm) => {
          if (lm.iconId !== aid) return lm;
          const copy = { ...lm };
          delete copy.iconId;
          return copy;
        });
      }
      return { ok: true, project: next };
    }

    default: {
      const unknownType = String((op as { type?: unknown }).type);
      return {
        ok: false,
        failure: { code: 'INVALID_OPERATION', message: `Unsupported operation type "${unknownType}".` },
      };
    }
  }
}

/**
 * Transactionally apply an ordered batch of domain operations to a `WorldProject`.
 *
 * - Never mutates the input `project` (operates on a deep clone; failed batches discard all changes).
 * - Enforces `options.expectedRevision` against `computeWorldRevision(project)` (`code: 'REVISION_MISMATCH'`).
 * - Runs `validateProject` on the resulting snapshot and rolls back (`code: 'VALIDATION_FAILED'`)
 *   when validation fails unless `options.allowInvalid === true`.
 */
export function applyWorldOperations(
  project: WorldProject,
  operations: readonly WorldOperation[],
  options?: ApplyWorldOperationsOptions,
): ApplyWorldOperationsResult {
  const beforeRevision = computeWorldRevision(project);

  if (options?.expectedRevision !== undefined && options.expectedRevision !== beforeRevision) {
    return {
      ok: false,
      code: 'REVISION_MISMATCH',
      message: `Revision mismatch: expected ${options.expectedRevision}, but project is at ${beforeRevision}.`,
      expectedRevision: options.expectedRevision,
      actualRevision: beforeRevision,
    };
  }

  let working = deepClone(project);

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];
    const step = applySingleOperation(working, op);
    if (!step.ok) {
      return {
        ok: false,
        code: step.failure.code,
        opIndex: i,
        opType: isPlainObj(op) && typeof op.type === 'string' ? op.type : undefined,
        message: step.failure.message,
        ...(step.failure.path ? { path: step.failure.path } : {}),
      };
    }
    working = step.project;
  }

  if (options?.stampSchemaVersion) {
    working = stampProjectSchemaVersion(working);
  }

  const validation = validateProject(working);
  if (!validation.valid && !options?.allowInvalid) {
    const first = validation.errors[0];
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: first
        ? `Operation batch rolled back because resulting project failed validation (${validation.errorCount} error(s); first: ${first.path}: ${first.message}).`
        : 'Operation batch rolled back because resulting project failed validation.',
      ...(first ? { path: first.path } : {}),
      validation,
    };
  }

  const diff = diffWorldProjects(project, working);

  return {
    ok: true,
    project: working,
    beforeRevision,
    afterRevision: diff.afterRevision,
    appliedCount: operations.length,
    diff,
    validation,
  };
}
