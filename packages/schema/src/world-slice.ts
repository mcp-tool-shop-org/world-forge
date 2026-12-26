// world-slice.ts — Pure, bounded selective query projection (`getWorldSlice`)
//
// Extracts deterministic, paginated slices of a WorldProject (by district, zone,
// 1-hop zone neighborhood, collections, tags, entity roles, or substring search)
// stamped with `computeWorldRevision(project)` for follow-up optimistic-concurrency edits.

import type { WorldProject } from './project.js';
import type { WorldMap, Zone, ZoneConnection, Landmark } from './spatial.js';
import type { District } from './districts.js';
import type { EntityPlacement, EntityRole, ItemPlacement, SpawnPoint, EncounterAnchor } from './entities.js';
import type { DialogueDefinition } from './dialogue.js';
import type { AssetEntry } from './assets.js';
import { SCHEMA_VERSION } from './validate.js';
import { computeWorldRevision } from './world-revision.js';

/** Collection names supported by `getWorldSlice`. */
export type WorldSliceCollection =
  | 'zones'
  | 'districts'
  | 'connections'
  | 'entityPlacements'
  | 'itemPlacements'
  | 'spawnPoints'
  | 'landmarks'
  | 'dialogues'
  | 'encounterAnchors'
  | 'assets';

/** Default 9 core collections included when `query.collections` is omitted. */
export const WORLD_SLICE_CORE_COLLECTIONS: readonly WorldSliceCollection[] = [
  'zones',
  'districts',
  'connections',
  'entityPlacements',
  'itemPlacements',
  'spawnPoints',
  'landmarks',
  'dialogues',
  'encounterAnchors',
] as const;

export interface WorldSliceMeta {
  id: string;
  name: string;
  description: string;
  version: string;
  genre: string;
  tones: string[];
  difficulty: string;
  narratorTone: string;
  schemaVersion?: string;
  mode?: WorldProject['mode'];
  author?: string;
  license?: string;
  category?: string;
  projectTags?: string[];
}

/** Query filter and pagination parameters for `getWorldSlice`. */
export interface WorldSliceQuery {
  /** Which collections to include. Defaults to all 9 core collections. */
  collections?: readonly WorldSliceCollection[];
  /** Include project metadata summary (`slice.meta`). Defaults to `true`. */
  includeMeta?: boolean;
  /** Include map geometry (`slice.map`). Defaults to `true`. */
  includeMap?: boolean;
  /** Filter spatial scope to these district IDs (resolves member zones automatically). */
  districtIds?: readonly string[];
  /** Filter spatial scope to these zone IDs. */
  zoneIds?: readonly string[];
  /** Expand spatial zone scope by 0 or 1 connection/neighbor hops. Defaults to `0`. */
  includeNeighborHops?: 0 | 1;
  /** Convenience alias for `includeNeighborHops: 1`. */
  includeConnectedZones?: boolean;
  /** Filter entityPlacements to specific entity IDs. */
  entityIds?: readonly string[];
  /** Filter dialogues to specific dialogue IDs. */
  dialogueIds?: readonly string[];
  /** Filter records carrying at least one matching tag. */
  tags?: readonly string[];
  /** Filter entityPlacements by role. */
  entityRoles?: readonly EntityRole[];
  /** Case-insensitive substring search across IDs, names, descriptions, and text. */
  search?: string;
  /** Sort each included collection lexicographically by canonical ID before pagination. */
  sortById?: boolean;
  /** Maximum items returned per included collection. Omit for unbounded slice. */
  limit?: number;
  /** Zero-based pagination offset applied per included collection. Defaults to `0`. */
  offset?: number;
}

export interface WorldSliceData {
  meta?: WorldSliceMeta;
  map?: WorldMap;
  zones?: Zone[];
  districts?: District[];
  connections?: ZoneConnection[];
  entityPlacements?: EntityPlacement[];
  itemPlacements?: ItemPlacement[];
  spawnPoints?: SpawnPoint[];
  landmarks?: Landmark[];
  dialogues?: DialogueDefinition[];
  encounterAnchors?: EncounterAnchor[];
  assets?: AssetEntry[];
}

export interface WorldSliceResult {
  revision: string;
  schemaVersion: string;
  projectId: string;
  totalCounts: Partial<Record<WorldSliceCollection, number>>;
  totalMatches: number;
  truncated: boolean;
  nextOffset?: number;
  slice: WorldSliceData;
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function safeArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v.filter(isPlainObj) as unknown as T[]) : [];
}

function hasAnyTag(candidate: readonly string[] | undefined, required: ReadonlySet<string>): boolean {
  if (required.size === 0) return true;
  if (!Array.isArray(candidate)) return false;
  return candidate.some((t) => typeof t === 'string' && required.has(t));
}

function matchesSearch(needle: string, fields: readonly (string | undefined | readonly string[])[]): boolean {
  if (!needle) return true;
  for (const field of fields) {
    if (typeof field === 'string') {
      if (field.toLowerCase().includes(needle)) return true;
    } else if (Array.isArray(field)) {
      for (const item of field) {
        if (typeof item === 'string' && item.toLowerCase().includes(needle)) return true;
      }
    }
  }
  return false;
}

function lexCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Extract a bounded, deterministic slice of a `WorldProject` paired with its
 * current `computeWorldRevision(project)` SHA-256 token and pagination metadata.
 */
export function getWorldSlice(project: WorldProject, query: WorldSliceQuery = {}): WorldSliceResult {
  const revision = computeWorldRevision(project);
  const schemaVersion =
    typeof project?.schemaVersion === 'string' && project.schemaVersion.trim().length > 0
      ? project.schemaVersion.trim()
      : SCHEMA_VERSION;
  const projectId = typeof project?.id === 'string' ? project.id : '';

  const requestedCollections =
    query.collections !== undefined
      ? [...new Set(query.collections)]
      : [...WORLD_SLICE_CORE_COLLECTIONS];
  const includeSet = new Set<WorldSliceCollection>(requestedCollections);

  const zones = safeArray<Zone>(project?.zones);
  const districts = safeArray<District>(project?.districts);
  const connections = safeArray<ZoneConnection>(project?.connections);
  const entityPlacements = safeArray<EntityPlacement>(project?.entityPlacements);
  const itemPlacements = safeArray<ItemPlacement>(project?.itemPlacements);
  const spawnPoints = safeArray<SpawnPoint>(project?.spawnPoints);
  const landmarks = safeArray<Landmark>(project?.landmarks);
  const dialogues = safeArray<DialogueDefinition>(project?.dialogues);
  const encounterAnchors = safeArray<EncounterAnchor>(project?.encounterAnchors);
  const assets = safeArray<AssetEntry>(project?.assets);

  const districtFilter = new Set(query.districtIds ?? []);
  const explicitZoneFilter = new Set(query.zoneIds ?? []);
  const hasSpatialFilter = districtFilter.size > 0 || explicitZoneFilter.size > 0;

  // Resolve spatial zone set: explicit zoneIds + member zones of requested districts.
  const scopedZoneIds = new Set<string>(explicitZoneFilter);
  if (districtFilter.size > 0) {
    for (const d of districts) {
      if (typeof d.id === 'string' && districtFilter.has(d.id) && Array.isArray(d.zoneIds)) {
        for (const zid of d.zoneIds) {
          if (typeof zid === 'string') scopedZoneIds.add(zid);
        }
      }
    }
    for (const z of zones) {
      if (typeof z.parentDistrictId === 'string' && districtFilter.has(z.parentDistrictId) && typeof z.id === 'string') {
        scopedZoneIds.add(z.id);
      }
    }
  }

  // Optional 1-hop neighborhood expansion via connections + zone.neighbors.
  const hops = query.includeNeighborHops === 1 || query.includeConnectedZones === true ? 1 : 0;
  if (hasSpatialFilter && hops === 1) {
    const seed = new Set(scopedZoneIds);
    for (const c of connections) {
      if (typeof c.fromZoneId !== 'string' || typeof c.toZoneId !== 'string') continue;
      if (seed.has(c.fromZoneId)) scopedZoneIds.add(c.toZoneId);
      if (seed.has(c.toZoneId)) scopedZoneIds.add(c.fromZoneId);
    }
    for (const z of zones) {
      if (typeof z.id === 'string' && seed.has(z.id) && Array.isArray(z.neighbors)) {
        for (const nid of z.neighbors) {
          if (typeof nid === 'string') scopedZoneIds.add(nid);
        }
      }
    }
  }

  const tagFilter = new Set(query.tags ?? []);
  const entityIdFilter = new Set(query.entityIds ?? []);
  const roleFilter = new Set(query.entityRoles ?? []);
  const dialogueIdFilter = new Set(query.dialogueIds ?? []);
  const searchNeedle = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';

  const sortById = query.sortById === true;
  const offset =
    typeof query.offset === 'number' && Number.isFinite(query.offset) && query.offset > 0
      ? Math.floor(query.offset)
      : 0;
  const limit =
    typeof query.limit === 'number' && Number.isFinite(query.limit) && query.limit >= 0
      ? Math.floor(query.limit)
      : undefined;

  const totalCounts: Partial<Record<WorldSliceCollection, number>> = {};
  let totalMatches = 0;
  let truncated = false;
  const slice: WorldSliceData = {};

  if (query.includeMeta !== false) {
    slice.meta = {
      id: projectId,
      name: typeof project?.name === 'string' ? project.name : '',
      description: typeof project?.description === 'string' ? project.description : '',
      version: typeof project?.version === 'string' ? project.version : '',
      genre: typeof project?.genre === 'string' ? project.genre : '',
      tones: Array.isArray(project?.tones) ? [...project.tones] : [],
      difficulty: typeof project?.difficulty === 'string' ? project.difficulty : '',
      narratorTone: typeof project?.narratorTone === 'string' ? project.narratorTone : '',
      ...(project?.schemaVersion !== undefined ? { schemaVersion: project.schemaVersion } : {}),
      ...(project?.mode !== undefined ? { mode: project.mode } : {}),
      ...(project?.author !== undefined ? { author: project.author } : {}),
      ...(project?.license !== undefined ? { license: project.license } : {}),
      ...(project?.category !== undefined ? { category: project.category } : {}),
      ...(project?.projectTags !== undefined ? { projectTags: [...project.projectTags] } : {}),
    };
  }

  if (query.includeMap !== false && isPlainObj(project?.map)) {
    slice.map = { ...project.map };
  }

  function paginate<T>(
    collection: WorldSliceCollection,
    items: T[],
    getKey: (item: T) => string,
  ): T[] {
    const ordered = sortById ? [...items].sort((a, b) => lexCompare(getKey(a), getKey(b))) : items;
    totalCounts[collection] = ordered.length;
    totalMatches += ordered.length;
    const end = limit !== undefined ? offset + limit : undefined;
    const page = ordered.slice(offset, end);
    if (limit !== undefined && offset + page.length < ordered.length) {
      truncated = true;
    }
    return page;
  }

  // Filter entities up front so dialogue cross-referencing works even if entityPlacements wasn't requested.
  const filteredEntities = entityPlacements.filter((e) => {
    if (hasSpatialFilter && !scopedZoneIds.has(e.zoneId)) return false;
    if (entityIdFilter.size > 0 && !entityIdFilter.has(e.entityId)) return false;
    if (roleFilter.size > 0 && !roleFilter.has(e.role)) return false;
    if (!hasAnyTag(e.tags, tagFilter)) return false;
    if (!matchesSearch(searchNeedle, [e.entityId, e.name, e.role, e.factionId, e.dialogueId, e.tags])) return false;
    return true;
  });

  if (includeSet.has('zones')) {
    const filtered = zones.filter((z) => {
      if (hasSpatialFilter && !scopedZoneIds.has(z.id)) return false;
      if (!hasAnyTag(z.tags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [z.id, z.name, z.description, z.tags])) return false;
      return true;
    });
    slice.zones = paginate('zones', filtered, (z) => z.id);
  }

  if (includeSet.has('districts')) {
    const scopedParentDistrictIds = new Set<string>();
    if (hasSpatialFilter) {
      for (const z of zones) {
        if (scopedZoneIds.has(z.id) && typeof z.parentDistrictId === 'string') {
          scopedParentDistrictIds.add(z.parentDistrictId);
        }
      }
    }
    const filtered = districts.filter((d) => {
      if (districtFilter.size > 0) {
        if (!districtFilter.has(d.id)) return false;
      } else if (hasSpatialFilter) {
        const touchesScopedZone =
          scopedParentDistrictIds.has(d.id) ||
          (Array.isArray(d.zoneIds) && d.zoneIds.some((zid) => scopedZoneIds.has(zid)));
        if (!touchesScopedZone) return false;
      }
      if (!hasAnyTag(d.tags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [d.id, d.name, d.controllingFaction, d.tags])) return false;
      return true;
    });
    slice.districts = paginate('districts', filtered, (d) => d.id);
  }

  if (includeSet.has('connections')) {
    const filtered = connections.filter((c) => {
      if (hasSpatialFilter && !scopedZoneIds.has(c.fromZoneId) && !scopedZoneIds.has(c.toZoneId)) {
        return false;
      }
      if (!matchesSearch(searchNeedle, [c.fromZoneId, c.toZoneId, c.label, c.kind])) return false;
      return true;
    });
    slice.connections = paginate('connections', filtered, (c) => `${c.fromZoneId}->${c.toZoneId}`);
  }

  if (includeSet.has('entityPlacements')) {
    slice.entityPlacements = paginate('entityPlacements', filteredEntities, (e) => e.entityId);
  }

  if (includeSet.has('itemPlacements')) {
    const filtered = itemPlacements.filter((it) => {
      if (hasSpatialFilter && !scopedZoneIds.has(it.zoneId)) return false;
      if (!hasAnyTag(it.grantedTags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [it.itemId, it.name, it.description, it.slot, it.rarity, it.container, it.grantedTags])) {
        return false;
      }
      return true;
    });
    slice.itemPlacements = paginate('itemPlacements', filtered, (it) => it.itemId);
  }

  if (includeSet.has('spawnPoints')) {
    const filtered = spawnPoints.filter((sp) => {
      if (hasSpatialFilter && !scopedZoneIds.has(sp.zoneId)) return false;
      if (!matchesSearch(searchNeedle, [sp.id, sp.zoneId])) return false;
      return true;
    });
    slice.spawnPoints = paginate('spawnPoints', filtered, (sp) => sp.id);
  }

  if (includeSet.has('landmarks')) {
    const filtered = landmarks.filter((lm) => {
      if (hasSpatialFilter && !scopedZoneIds.has(lm.zoneId)) return false;
      if (!hasAnyTag(lm.tags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [lm.id, lm.name, lm.description, lm.zoneId, lm.tags])) return false;
      return true;
    });
    slice.landmarks = paginate('landmarks', filtered, (lm) => lm.id);
  }

  if (includeSet.has('dialogues')) {
    const entityScopedDialogueIds = new Set<string>();
    const hasEntityOrSpatialConstraint = hasSpatialFilter || entityIdFilter.size > 0 || roleFilter.size > 0;
    if (hasEntityOrSpatialConstraint && dialogueIdFilter.size === 0) {
      for (const e of filteredEntities) {
        if (typeof e.dialogueId === 'string' && e.dialogueId.length > 0) {
          entityScopedDialogueIds.add(e.dialogueId);
        }
      }
    }

    const filtered = dialogues.filter((d) => {
      if (dialogueIdFilter.size > 0) {
        if (!dialogueIdFilter.has(d.id)) return false;
      } else if (hasEntityOrSpatialConstraint) {
        if (!entityScopedDialogueIds.has(d.id)) return false;
      }
      if (searchNeedle) {
        const nodeTexts: string[] = [];
        if (isPlainObj(d.nodes)) {
          for (const node of Object.values(d.nodes)) {
            if (isPlainObj(node)) {
              if (typeof node.speaker === 'string') nodeTexts.push(node.speaker);
              if (typeof node.text === 'string') nodeTexts.push(node.text);
            }
          }
        }
        if (!matchesSearch(searchNeedle, [d.id, d.speakers, nodeTexts])) return false;
      }
      return true;
    });
    slice.dialogues = paginate('dialogues', filtered, (d) => d.id);
  }

  if (includeSet.has('encounterAnchors')) {
    const filtered = encounterAnchors.filter((enc) => {
      if (hasSpatialFilter && !scopedZoneIds.has(enc.zoneId)) return false;
      if (!hasAnyTag(enc.tags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [enc.id, enc.encounterType, enc.zoneId, enc.enemyIds, enc.tags])) return false;
      return true;
    });
    slice.encounterAnchors = paginate('encounterAnchors', filtered, (enc) => enc.id);
  }

  if (includeSet.has('assets')) {
    const filtered = assets.filter((a) => {
      if (!hasAnyTag(a.tags, tagFilter)) return false;
      if (!matchesSearch(searchNeedle, [a.id, a.label, a.path, a.kind, a.tags])) return false;
      return true;
    });
    slice.assets = paginate('assets', filtered, (a) => a.id);
  }

  return {
    revision,
    schemaVersion,
    projectId,
    totalCounts,
    totalMatches,
    truncated,
    ...(truncated && limit !== undefined ? { nextOffset: offset + limit } : {}),
    slice,
  };
}
