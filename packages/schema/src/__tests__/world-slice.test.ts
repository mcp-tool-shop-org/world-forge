// world-slice.test.ts — F-16533f4f: Pure selective world query projection (`getWorldSlice`)
import { describe, it, expect } from 'vitest';
import {
  getWorldSlice,
  computeWorldRevision,
  WORLD_SLICE_CORE_COLLECTIONS,
} from '../index.js';
import type { WorldProject } from '../project.js';
import { minimalProject } from './fixtures/minimal.js';

function makeThreeZoneProject(): WorldProject {
  const base: WorldProject = JSON.parse(JSON.stringify(minimalProject));
  base.zones.push({
    ...JSON.parse(JSON.stringify(base.zones[0])),
    id: 'zone-attic',
    name: 'Dusty Attic',
    tags: ['indoor', 'secret'],
    description: 'High rafters above the entrance.',
    gridX: 10,
    gridY: 0,
    neighbors: [],
    exits: [],
    parentDistrictId: 'district-upper',
  });
  base.districts.push({
    id: 'district-upper',
    name: 'Upper Levels',
    zoneIds: ['zone-attic'],
    tags: ['high'],
    baseMetrics: { commerce: 10, morale: 50, safety: 40, stability: 40 },
    economyProfile: { supplyCategories: [], scarcityDefaults: {} },
  });
  base.entityPlacements.push({
    entityId: 'enemy-bat',
    zoneId: 'zone-attic',
    role: 'enemy',
    tags: ['beast'],
  });
  return base;
}

describe('F-16533f4f: getWorldSlice selective query projection', () => {
  it('stamps revision matching computeWorldRevision and returns all 9 core collections by default', () => {
    const project = makeThreeZoneProject();
    const res = getWorldSlice(project);

    expect(res.revision).toBe(computeWorldRevision(project));
    expect(res.projectId).toBe(project.id);
    expect(res.truncated).toBe(false);
    expect(res.slice.meta?.name).toBe(project.name);
    expect(res.slice.map?.gridWidth).toBe(project.map.gridWidth);
    for (const col of WORLD_SLICE_CORE_COLLECTIONS) {
      expect(Array.isArray(res.slice[col]), col).toBe(true);
      expect(res.totalCounts[col]).toBe(project[col].length);
    }
  });

  it('filters by zoneIds, expands 1-hop neighbors when includeNeighborHops: 1, and cross-references dialogues', () => {
    const project = makeThreeZoneProject();

    // 0 hops on zone-entrance: only entrance + npc-keeper + dlg-keeper
    const hop0 = getWorldSlice(project, {
      zoneIds: ['zone-entrance'],
      includeNeighborHops: 0,
    });
    expect(hop0.slice.zones?.map((z) => z.id)).toEqual(['zone-entrance']);
    expect(hop0.slice.entityPlacements?.map((e) => e.entityId)).toEqual(['npc-keeper']);
    expect(hop0.slice.dialogues?.map((d) => d.id)).toEqual(['dlg-keeper']);
    expect(hop0.slice.itemPlacements).toEqual([]);

    // 1 hop on zone-entrance pulls connected zone-cellar and its torch + encounter, excluding unconnected zone-attic
    const hop1 = getWorldSlice(project, {
      zoneIds: ['zone-entrance'],
      includeNeighborHops: 1,
    });
    expect(hop1.slice.zones?.map((z) => z.id).sort()).toEqual(['zone-cellar', 'zone-entrance']);
    expect(hop1.slice.itemPlacements?.map((i) => i.itemId)).toEqual(['item-torch']);
    expect(hop1.slice.encounterAnchors?.map((e) => e.id)).toEqual(['enc-cellar']);
  });

  it('filters by districtIds, collections, tags, entityRoles, and search', () => {
    const project = makeThreeZoneProject();

    const byDistrict = getWorldSlice(project, {
      districtIds: ['district-upper'],
      collections: ['zones', 'districts', 'entityPlacements'],
      includeMeta: false,
      includeMap: false,
    });
    expect(byDistrict.slice.meta).toBeUndefined();
    expect(byDistrict.slice.map).toBeUndefined();
    expect(byDistrict.slice.zones?.map((z) => z.id)).toEqual(['zone-attic']);
    expect(byDistrict.slice.districts?.map((d) => d.id)).toEqual(['district-upper']);
    expect(byDistrict.slice.entityPlacements?.map((e) => e.entityId)).toEqual(['enemy-bat']);
    expect(byDistrict.slice.dialogues).toBeUndefined();

    const byRole = getWorldSlice(project, {
      collections: ['entityPlacements'],
      entityRoles: ['enemy'],
    });
    expect(byRole.slice.entityPlacements?.map((e) => e.entityId)).toEqual(['enemy-bat']);

    const byTag = getWorldSlice(project, {
      collections: ['zones'],
      tags: ['secret'],
    });
    expect(byTag.slice.zones?.map((z) => z.id)).toEqual(['zone-attic']);

    const bySearch = getWorldSlice(project, {
      collections: ['zones', 'dialogues'],
      search: 'rafters',
    });
    expect(bySearch.slice.zones?.map((z) => z.id)).toEqual(['zone-attic']);
    expect(bySearch.slice.dialogues).toEqual([]);
  });

  it('supports deterministic sortById and bounded limit/offset pagination with totalCounts and truncated flags', () => {
    const project = makeThreeZoneProject();

    const page1 = getWorldSlice(project, {
      collections: ['zones'],
      sortById: true,
      limit: 2,
      offset: 0,
    });
    expect(page1.totalCounts.zones).toBe(3);
    expect(page1.totalMatches).toBe(3);
    expect(page1.truncated).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.slice.zones?.map((z) => z.id)).toEqual(['zone-attic', 'zone-cellar']);

    const page2 = getWorldSlice(project, {
      collections: ['zones'],
      sortById: true,
      limit: 2,
      offset: page1.nextOffset,
    });
    expect(page2.totalCounts.zones).toBe(3);
    expect(page2.truncated).toBe(false);
    expect(page2.nextOffset).toBeUndefined();
    expect(page2.slice.zones?.map((z) => z.id)).toEqual(['zone-entrance']);
  });

  it('guards against malformed array entries without throwing', () => {
    const corrupted = {
      ...minimalProject,
      zones: [null, 'bad', minimalProject.zones[0]],
    } as unknown as WorldProject;

    const res = getWorldSlice(corrupted, { collections: ['zones'] });
    expect(res.slice.zones).toHaveLength(1);
    expect(res.slice.zones?.[0].id).toBe('zone-entrance');
  });
});
