/**
 * convert-districts.test.ts — Direct unit tests for WorldProject districts -> Unreal DistrictDataAsset.
 *
 * Covers convertDistricts and sortNumberRecord (324d3178): empty inputs,
 * deterministic key sorting, faction/metrics/tags/zoneIds preservation,
 * defensive cloning, and numeric edge cases.
 */

import { describe, it, expect } from 'vitest';
import { convertDistricts, sortNumberRecord } from '../convert-districts.js';
import type { WorldProject, District } from '@world-forge/schema';

function makeProject(districts: District[]): WorldProject {
  return { districts } as unknown as WorldProject;
}

function makeDistrict(overrides: Partial<District> = {}): District {
  return {
    id: 'district-market',
    name: 'Market Ward',
    zoneIds: ['zone-square', 'zone-bazaar'],
    tags: ['trade', 'crowded'],
    controllingFaction: 'guild-merchants',
    baseMetrics: {
      commerce: 85,
      morale: 62,
      safety: 48,
      stability: 70,
    },
    economyProfile: {
      supplyCategories: ['grain', 'spice', 'iron'],
      scarcityDefaults: { spice: 0.75, grain: 0.15, iron: 0.4 },
    },
    ...overrides,
  };
}

describe('sortNumberRecord', () => {
  it('returns a new empty object for an empty source record', () => {
    const input: Record<string, number> = {};
    const sorted = sortNumberRecord(input);
    expect(sorted).toEqual({});
    expect(sorted).not.toBe(input);
    expect(Object.keys(sorted)).toEqual([]);
  });

  it('sorts keys deterministically in lexicographical order regardless of insertion order', () => {
    const a = sortNumberRecord({ zeta: 0.9, alpha: 0.1, middle: 0.5, beta: 0.2 });
    const b = sortNumberRecord({ beta: 0.2, middle: 0.5, alpha: 0.1, zeta: 0.9 });

    expect(Object.keys(a)).toEqual(['alpha', 'beta', 'middle', 'zeta']);
    expect(Object.keys(b)).toEqual(['alpha', 'beta', 'middle', 'zeta']);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a).toEqual({ alpha: 0.1, beta: 0.2, middle: 0.5, zeta: 0.9 });
  });

  it('preserves zero, negative, and fractional numeric values and isolates mutations', () => {
    const input: Record<string, number> = {
      'tier-b': 0,
      'tier-a': -1.5,
      'tier-c': 1.25,
    };
    const sorted = sortNumberRecord(input);
    expect(Object.keys(sorted)).toEqual(['tier-a', 'tier-b', 'tier-c']);
    expect(sorted['tier-a']).toBe(-1.5);
    expect(sorted['tier-b']).toBe(0);
    expect(sorted['tier-c']).toBe(1.25);

    sorted['tier-a'] = 999;
    expect(input['tier-a']).toBe(-1.5);
  });
});

describe('convertDistricts', () => {
  it('returns empty districts and empty fidelity for a project with no districts', () => {
    const result = convertDistricts(makeProject([]));
    expect(result.districts).toEqual([]);
    expect(result.fidelity).toEqual([]);
  });

  it('preserves id, displayName, zoneIds, tags, controllingFaction, baseMetrics, and economyProfile', () => {
    const district = makeDistrict();
    const { districts, fidelity } = convertDistricts(makeProject([district]));

    expect(fidelity).toEqual([]);
    expect(districts).toHaveLength(1);
    expect(districts[0]).toEqual({
      Id: 'district-market',
      DisplayName: 'Market Ward',
      ZoneIds: ['zone-square', 'zone-bazaar'],
      Tags: ['trade', 'crowded'],
      ControllingFaction: 'guild-merchants',
      BaseMetrics: {
        Commerce: 85,
        Morale: 62,
        Safety: 48,
        Stability: 70,
      },
      EconomyProfile: {
        SupplyCategories: ['grain', 'spice', 'iron'],
        ScarcityDefaults: { grain: 0.15, iron: 0.4, spice: 0.75 },
      },
    });
    expect(Object.keys(districts[0].EconomyProfile.ScarcityDefaults)).toEqual([
      'grain',
      'iron',
      'spice',
    ]);
  });

  it('preserves undefined controllingFaction and empty arrays/records cleanly', () => {
    const minimal = makeDistrict({
      id: 'district-wilds',
      name: 'Unclaimed Wilds',
      zoneIds: [],
      tags: [],
      controllingFaction: undefined,
      baseMetrics: { commerce: 0, morale: 0, safety: 0, stability: 0 },
      economyProfile: { supplyCategories: [], scarcityDefaults: {} },
    });

    const { districts, fidelity } = convertDistricts(makeProject([minimal]));
    expect(fidelity).toEqual([]);
    expect(districts).toHaveLength(1);
    expect(districts[0].ControllingFaction).toBeUndefined();
    expect(districts[0].ZoneIds).toEqual([]);
    expect(districts[0].Tags).toEqual([]);
    expect(districts[0].BaseMetrics).toEqual({
      Commerce: 0,
      Morale: 0,
      Safety: 0,
      Stability: 0,
    });
    expect(districts[0].EconomyProfile).toEqual({
      SupplyCategories: [],
      ScarcityDefaults: {},
    });
  });

  it('converts multiple districts in input order with deterministic scarcity serialization', () => {
    const first = makeDistrict({
      id: 'd-harbor',
      name: 'Harbor',
      zoneIds: ['z-dock'],
      tags: ['coastal'],
      controllingFaction: 'port-authority',
      economyProfile: {
        supplyCategories: ['fish', 'timber'],
        scarcityDefaults: { timber: 0.6, fish: 0.1 },
      },
    });
    const second = makeDistrict({
      id: 'd-citadel',
      name: 'Citadel',
      zoneIds: ['z-keep', 'z-barracks'],
      tags: ['fortified', 'noble'],
      controllingFaction: 'crown',
      baseMetrics: { commerce: 40, morale: 90, safety: 95, stability: 88 },
      economyProfile: {
        supplyCategories: ['steel'],
        scarcityDefaults: { steel: 0.2, food: 0.3 },
      },
    });

    const reorderedScarcityFirst = makeDistrict({
      ...first,
      economyProfile: {
        supplyCategories: ['fish', 'timber'],
        scarcityDefaults: { fish: 0.1, timber: 0.6 },
      },
    });

    const resA = convertDistricts(makeProject([first, second]));
    const resB = convertDistricts(makeProject([reorderedScarcityFirst, second]));

    expect(resA.districts.map((d) => d.Id)).toEqual(['d-harbor', 'd-citadel']);
    expect(JSON.stringify(resA.districts)).toBe(JSON.stringify(resB.districts));
    expect(Object.keys(resA.districts[1].EconomyProfile.ScarcityDefaults)).toEqual(['food', 'steel']);
  });

  it('defensively clones ZoneIds, Tags, SupplyCategories, and ScarcityDefaults so output mutations do not leak back', () => {
    const source = makeDistrict();
    const { districts } = convertDistricts(makeProject([source]));

    districts[0].ZoneIds.push('zone-mutated');
    districts[0].Tags.push('mutated');
    districts[0].EconomyProfile.SupplyCategories.push('contraband');
    districts[0].EconomyProfile.ScarcityDefaults.grain = 99;

    expect(source.zoneIds).toEqual(['zone-square', 'zone-bazaar']);
    expect(source.tags).toEqual(['trade', 'crowded']);
    expect(source.economyProfile.supplyCategories).toEqual(['grain', 'spice', 'iron']);
    expect(source.economyProfile.scarcityDefaults.grain).toBe(0.15);
  });
});
