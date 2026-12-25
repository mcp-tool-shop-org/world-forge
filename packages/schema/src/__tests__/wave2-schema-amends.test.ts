// wave2-schema-amends.test.ts — Regression tests for Wave 2 Stage A schema findings:
//   F-204e96bc, F-3eaec86e, F-a824d524, F-b0e17f73, F-54cc965b, F-d03d8132

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  advisoryValidation,
  buildReviewSnapshot,
  createEmptyProject,
  isValidDifficulty,
  isValidGenre,
  isValidTone,
  presentationAdvisories,
  safeDisplay,
  scanDependencies,
  validateProject,
  validateSpawnCondition,
  type WorldProject,
} from '../index.js';
import { __resetClassifyDomainWarnings } from '../review.js';
import { minimalProject } from './fixtures/minimal.js';

function clone(overrides: Record<string, unknown> = {}): WorldProject {
  return {
    ...(JSON.parse(JSON.stringify(minimalProject)) as WorldProject),
    ...overrides,
  } as WorldProject;
}

/** Valid JSON.parse payload whose non-callable `toString` triggers TypeError on template interpolation. */
function hostileJsonObj(): unknown {
  return JSON.parse('{"toString":1}');
}

describe('safeDisplay: crash-free formatting for hostile and exotic values', () => {
  it('formats primitives, null-prototype objects, non-callable toString, circular refs, and throwing traps', () => {
    expect(safeDisplay('hello')).toBe('hello');
    expect(safeDisplay(42)).toBe('42');
    expect(safeDisplay(false)).toBe('false');
    expect(safeDisplay(null)).toBe('null');
    expect(safeDisplay(undefined)).toBe('undefined');
    expect(safeDisplay(BigInt(7))).toBe('7');
    expect(safeDisplay(Symbol('s'))).toBe('Symbol(s)');
    expect(safeDisplay(hostileJsonObj())).toBe('{"toString":1}');

    const nullProto = Object.create(null) as Record<string, unknown>;
    nullProto.a = 1;
    expect(safeDisplay(nullProto)).toBe('{"a":1}');

    const circular: Record<string, unknown> = { toString: 1 };
    circular.self = circular;
    expect(safeDisplay(circular)).toBe('[object Object]');

    const throwingTraps = {
      [Symbol.toPrimitive]() {
        throw new Error('boom');
      },
      toJSON() {
        throw new Error('boom-json');
      },
      get [Symbol.toStringTag]() {
        throw new Error('boom-tag');
      },
    };
    expect(safeDisplay(throwingTraps)).toBe('[object]');
  });
});

describe('F-204e96bc: validateProject never throws on JSON.parse(\'{"toString":1}\') objects', () => {
  it('returns ValidationResult for hostile objects in mode, zone id, parentDistrictId, entryNodeId, connections, map, and collections', () => {
    const hostile = hostileJsonObj();
    const bad = clone({
      mode: hostile,
      map: { ...minimalProject.map, gridWidth: hostile },
      zones: [
        { ...minimalProject.zones[0], id: hostile, parentDistrictId: hostile },
        minimalProject.zones[1],
      ],
      connections: [
        { fromZoneId: hostile, toZoneId: hostile, kind: hostile, bidirectional: true },
      ],
      dialogues: [
        { ...minimalProject.dialogues[0], id: hostile, entryNodeId: hostile },
      ],
      playerTemplate: {
        ...minimalProject.playerTemplate!,
        startingEquipment: { weapon: hostile },
      },
      hazardDefinitions: [
        {
          id: hostile,
          name: 'Bad',
          trigger: hostile,
          tags: [],
          effects: [{ kind: hostile }],
        },
      ],
      strongholds: [
        {
          id: hostile,
          name: 'Keep',
          zoneId: hostile,
          defenseLevel: hostile,
          garrisonEntityIds: [hostile],
          tags: [],
        },
      ],
    });

    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.path === 'mode')).toBe(true);
    expect(result.errors.some((e) => e.path === 'zones[0].id')).toBe(true);
    expect(result.errors.some((e) => e.path.endsWith('.parentDistrictId'))).toBe(true);
    expect(result.errors.some((e) => e.path.endsWith('.entryNodeId'))).toBe(true);
    expect(result.errors.some((e) => e.path === 'connections[0]')).toBe(true);
    expect(result.errors.some((e) => e.path === 'map.gridWidth')).toBe(true);
    expect(result.errors.some((e) => e.path === 'playerTemplate.startingEquipment.weapon')).toBe(true);
    expect(result.errors.some((e) => e.path.includes('hazardDefinitions'))).toBe(true);
    expect(result.errors.some((e) => e.path.includes('strongholds'))).toBe(true);

    expect(() => buildReviewSnapshot(bad, { suppressUnknownPrefixWarnings: true })).not.toThrow();
  });

  it('flavor guards return false without throwing on hostile objects', () => {
    const hostile = hostileJsonObj() as unknown as string;
    expect(isValidGenre(hostile)).toBe(false);
    expect(isValidTone(hostile)).toBe(false);
    expect(isValidDifficulty(hostile)).toBe(false);
  });
});

describe('F-3eaec86e: scanDependencies never throws on JSON.parse(\'{"toString":1}\') objects', () => {
  it('handles hostile objects in connections, spawnPoints, assets, assetPacks, and entityPlacements', () => {
    const hostile = hostileJsonObj();
    const bad = clone({
      connections: [
        { fromZoneId: hostile, toZoneId: 'zone-missing', bidirectional: true },
        { fromZoneId: 'zone-missing', toZoneId: hostile, bidirectional: true },
      ],
      spawnPoints: [
        { id: hostile, zoneId: 'zone-missing', gridX: 0, gridY: 0, isDefault: true },
      ],
      assets: [
        { id: hostile, kind: hostile, label: 'Hostile Asset', path: 'x.png', tags: [], packId: hostile },
      ],
      assetPacks: [
        { id: hostile, label: 'Hostile Pack', version: '1.0.0', tags: [] },
      ],
      entityPlacements: [
        { entityId: hostile, zoneId: 'zone-entrance', role: 'npc', dialogueId: hostile },
      ],
    });

    const report = scanDependencies(bad);
    expect(Array.isArray(report.edges)).toBe(true);
    expect(report.edges.some((e) => e.sourceType === 'spawnPoint' && e.status === 'broken')).toBe(true);
    expect(report.edges.some((e) => e.domain === 'orphan-asset')).toBe(true);
    expect(report.edges.some((e) => e.domain === 'orphan-pack')).toBe(true);
  });
});

describe('F-a824d524: presentationAdvisories never throws on hostile actor.id or actor.zone', () => {
  it('safely formats advisories when actor.id and actor.zone are {"toString":1}', () => {
    const hostile = hostileJsonObj() as unknown as string;
    const advisories = presentationAdvisories({
      zones: [{ id: 'zone-a' }],
      entityPlacements: [{ entityId: 'npc-1', zoneId: 'zone-a' }],
      presentation: {
        view: 'dimetric-2:1',
        tile: [256, 128],
        span: 3,
        zoneCells: { 'zone-a': [2, 2] },
        occupancy: [
          { id: hostile, character: 'guard', zone: hostile, cell: [99, 99], facing: 'front' },
          { id: hostile, character: 'guard', zone: 'zone-a', cell: [99, 99], facing: 'front' },
          { id: 'npc-1', character: 'guard', zone: hostile, cell: [2, 2], facing: 'front' },
        ],
      },
    });
    expect(advisories.length).toBeGreaterThan(0);
    expect(advisories.some((m) => m.includes('{"toString":1}'))).toBe(true);
  });
});

describe('F-b0e17f73: advisoryValidation never throws on hostile asset.id, encounter.id, or zone.id', () => {
  it('safely formats advisories for generic asset names, non-engine encounterType, and space station zones', () => {
    const hostile = hostileJsonObj();
    const bad = clone({
      mode: 'space',
      zones: [
        { ...minimalProject.zones[0], id: hostile, tags: ['station'] },
      ],
      assets: [
        { id: hostile, kind: 'icon', label: 'untitled', path: 'x.png', tags: [] },
      ],
      encounterAnchors: [
        { id: hostile, zoneId: 'zone-entrance', encounterType: 'pirate', enemyIds: [], probability: 0.5, cooldownTurns: 1, tags: [] },
      ],
    });

    const result = advisoryValidation(bad);
    expect(result.items.some((i) => i.path.includes('assets[{"toString":1}].label'))).toBe(true);
    expect(result.items.some((i) => i.path.includes('encounterAnchors.{"toString":1}.encounterType'))).toBe(true);
    expect(result.items.some((i) => i.path.includes('zones.{"toString":1}.physicsMode'))).toBe(true);
  });
});

describe('F-54cc965b: falsy non-string values (false, 0, null) are rejected instead of silently skipped', () => {
  it.each([false, 0, null])('rejects falsy non-string (%s) across all optional ref and condition fields', (falsyVal) => {
    const bad = clone({
      zones: [
        { ...minimalProject.zones[0], backgroundId: falsyVal, skylineRef: falsyVal },
        minimalProject.zones[1],
      ],
      dialogues: [
        {
          id: 'dlg-falsy',
          speakers: ['npc'],
          entryNodeId: 'start',
          nodes: {
            start: { id: 'start', speaker: 'NPC', text: 'Hi', nextNodeId: falsyVal },
          },
        },
      ],
      entityPlacements: [
        { entityId: 'npc-keeper', zoneId: 'zone-entrance', role: 'npc', dialogueId: falsyVal, spawnCondition: falsyVal },
      ],
      assets: [
        { id: 'bg-1', kind: 'background', label: 'Hall BG', path: 'bg.png', tags: [], packId: falsyVal },
      ],
      lootTables: [
        { id: 'lt-1', entries: [{ itemId: 'item-torch', weight: 1, condition: falsyVal }] },
      ],
      itemPlacements: [
        { itemId: 'item-torch', zoneId: 'zone-cellar', hidden: false, lootTableId: falsyVal },
      ],
      marketNodes: [
        { id: 'mn-1', zoneId: 'zone-entrance', merchantEntityId: falsyVal, supplyCategories: [], priceModifier: 1, contrabandAvailable: false },
      ],
      playerTemplate: {
        ...minimalProject.playerTemplate!,
        defaultArchetypeId: falsyVal,
        defaultBackgroundId: falsyVal,
      },
    });

    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    const paths = result.errors.map((e) => e.path);
    expect(paths).toContain('lootTables.lt-1.entries[0].condition');
    expect(paths).toContain('dialogues.dlg-falsy.nodes.start.nextNodeId');
    expect(paths).toContain('entityPlacements.npc-keeper.dialogueId');
    expect(paths).toContain('entityPlacements.npc-keeper.spawnCondition');
    expect(paths).toContain('assets.bg-1.packId');
    expect(paths).toContain('itemPlacements.item-torch.lootTableId');
    expect(paths).toContain('marketNodes.mn-1.merchantEntityId');
    expect(paths).toContain('playerTemplate.defaultArchetypeId');
    expect(paths).toContain('playerTemplate.defaultBackgroundId');
    expect(paths).toContain('zones.zone-entrance.backgroundId');
    expect(paths).toContain('zones.zone-entrance.skylineRef');

    expect(validateSpawnCondition(falsyVal)).toContain('must be a string');
  });
});

describe('F-d03d8132: top-level metadata strings and primary IDs across all collections', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    __resetClassifyDomainWarnings();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('rejects empty/non-string top-level project metadata while preserving empty description/narratorTone/genre/difficulty compatibility', () => {
    const emptyMeta = clone({ id: '', name: '', version: '   ' });
    const emptyRes = validateProject(emptyMeta);
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.errors.map((e) => e.path)).toEqual(expect.arrayContaining(['id', 'name', 'version']));

    const wrongTypes = clone({
      id: 123,
      name: null,
      version: {},
      genre: 42,
      difficulty: false,
      description: [],
      narratorTone: 99,
      tones: [123, null, ''],
      projectTags: [42],
    });
    const wrongRes = validateProject(wrongTypes);
    expect(wrongRes.valid).toBe(false);
    expect(wrongRes.errors.map((e) => e.path)).toEqual(expect.arrayContaining([
      'id', 'name', 'version', 'genre', 'difficulty', 'description', 'narratorTone',
      'tones[0]', 'tones[1]', 'tones[2]', 'projectTags[0]',
    ]));

    // Control: createEmptyProject() + minimal valid zone/spawn + empty flavor strings remains valid
    const starter = createEmptyProject();
    starter.zones = [minimalProject.zones[0]];
    starter.zones[0] = { ...minimalProject.zones[0], neighbors: [], exits: [], parentDistrictId: undefined };
    starter.spawnPoints = [{ id: 'sp-1', zoneId: starter.zones[0].id, gridX: 0, gridY: 0, isDefault: true }];
    starter.genre = '';
    starter.difficulty = '';
    starter.narratorTone = '';
    starter.description = '';
    starter.tones = [];
    expect(validateProject(starter)).toMatchObject({ valid: true, errors: [] });
  });

  it('rejects empty string primary IDs across every collection and emits zero unknown-prefix warnings in review', () => {
    const bad = clone({
      zones: [{ ...minimalProject.zones[0], id: '', neighbors: [], exits: [], parentDistrictId: undefined }],
      districts: [{ ...minimalProject.districts[0], id: '', zoneIds: [] }],
      entityPlacements: [{ entityId: '', zoneId: '', role: 'npc' }],
      itemPlacements: [{ itemId: '', zoneId: '', hidden: false }],
      spawnPoints: [{ id: '', zoneId: '', gridX: 0, gridY: 0, isDefault: true }],
      landmarks: [{ ...minimalProject.landmarks[0], id: '', zoneId: '' }],
      encounterAnchors: [{ ...minimalProject.encounterAnchors[0], id: '', zoneId: '' }],
      factionPresences: [{ factionId: '', districtIds: [], influence: 50, alertLevel: 10 }],
      pressureHotspots: [{ ...minimalProject.pressureHotspots[0], id: '', zoneId: '' }],
      dialogues: [{ id: '', speakers: [], entryNodeId: 'n1', nodes: { n1: { id: 'n1', speaker: 'A', text: 'Hi' } } }],
      playerTemplate: undefined,
      buildCatalog: {
        statBudget: 10,
        maxTraits: 1,
        requiredFlaws: 0,
        archetypes: [{ id: '', name: 'A', description: '', statPriorities: {}, startingTags: [], progressionTreeId: '' }],
        backgrounds: [{ id: '', name: 'B', description: '', statModifiers: {}, startingTags: [] }],
        traits: [{ id: '', name: 'T', description: '', category: 'perk', effects: [] }],
        disciplines: [{ id: '', name: 'D', description: '', grantedVerb: 'v', passive: { type: 'stat-bonus', params: {} }, drawback: { type: 'stat-bonus', params: {} } }],
        crossTitles: [],
        entanglements: [{ id: '', archetypeId: '', disciplineId: '', description: '', effects: [] }],
      },
      progressionTrees: [{ id: '', name: 'Tree', currency: 'xp', nodes: [{ id: '', name: 'N', cost: 1, effects: [] }] }],
      assets: [{ id: '', kind: 'background', label: 'BG', path: 'bg.png', tags: [] }],
      assetPacks: [{ id: '', label: 'Pack', version: '1.0.0', tags: [] }],
      lootTables: [{ id: '', entries: [{ itemId: 'coin', weight: 1 }] }],
      transitions: [{ id: '', zoneId: '', targetZoneId: '', type: 'elevator' }],
      strata: [{ id: '', name: 'S', order: 0, tags: [] }],
      stratumLinks: [{ id: '', fromStratumId: '', toStratumId: '', bidirectional: true, linkType: 'stairs' }],
      hazardDefinitions: [{ id: '', name: 'H', trigger: 'on-enter', tags: [], effects: [{ kind: 'instakill' }] }],
      craftingStations: [{ id: '', zoneId: '', stationType: 'forge', availableRecipes: [] }],
      marketNodes: [{ id: '', zoneId: '', supplyCategories: [], priceModifier: 1, contrabandAvailable: false }],
      tilesets: [{ id: '', name: 'TS', tileWidth: 32, tileHeight: 32, tiles: [{ id: '', tilesetId: '', row: 0, col: 0, tags: [], walkable: true, opacity: 1 }] }],
      tileLayers: [{ id: '', name: 'TL', zIndex: 0, tiles: [] }],
      props: [{ id: '', name: 'P', width: 1, height: 1, tags: [], walkable: false, interactable: false }],
      propPlacements: [{ id: '', propId: '', gridX: 0, gridY: 0 }],
      ambientLayers: [{ id: '', name: 'AL', zoneIds: [], type: 'fog', intensity: 0.5 }],
      buildings: [{ id: '', name: 'B', buildingType: 'house', gridX: 0, gridY: 0, width: 2, height: 2, tags: [] }],
      hubs: [{ id: '', name: 'H', zoneId: '', hubType: 'market-square', serviceTypes: [], connectedZoneIds: [], tags: [] }],
      strongholds: [{ id: '', name: 'SH', zoneId: '', defenseLevel: 1, garrisonEntityIds: [], tags: [] }],
    });

    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    const paths = new Set(result.errors.map((e) => e.path));

    for (const expectedPath of [
      'zones[0].id',
      'districts[0].id',
      'entityPlacements[0].entityId',
      'itemPlacements[0].itemId',
      'spawnPoints[0].id',
      'landmarks[0].id',
      'encounterAnchors[0].id',
      'factionPresences[0].factionId',
      'pressureHotspots[0].id',
      'dialogues[0].id',
      'buildCatalog.archetypes[0].id',
      'buildCatalog.backgrounds[0].id',
      'buildCatalog.traits[0].id',
      'buildCatalog.disciplines[0].id',
      'buildCatalog.entanglements[0].id',
      'progressionTrees[0].id',
      'progressionTrees..nodes[0].id',
      'assets[0].id',
      'assetPacks[0].id',
      'lootTables[0].id',
      'transitions[0].id',
      'strata[0].id',
      'stratumLinks[0].id',
      'hazardDefinitions[0].id',
      'craftingStations[0].id',
      'marketNodes[0].id',
      'tilesets[0].id',
      'tilesets..tiles[0].id',
      'tileLayers[0].id',
      'props[0].id',
      'propPlacements[0].id',
      'ambientLayers[0].id',
      'buildings[0].id',
      'hubs[0].id',
      'strongholds[0].id',
    ]) {
      expect(paths.has(expectedPath), `expected error at ${expectedPath}`).toBe(true);
    }

    // Also verify buildReviewSnapshot classifies every emitted path without unknown-prefix warnings
    const snap = buildReviewSnapshot(bad);
    expect(snap.health).toBe('blocked');
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
