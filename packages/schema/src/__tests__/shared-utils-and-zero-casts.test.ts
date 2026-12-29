// shared-utils-and-zero-casts.test.ts — Regression tests for:
//   - [P1] d134ab9a canonical browser-safe shared helpers exported from @world-forge/schema
//   - [P2] 8358254e zero-cast hardening across project-shape.ts, validate.ts, wire-envelope.ts,
//     review.ts, world-operations.ts, world-revision.ts, and world-slice.ts

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isPlainObject,
  stripUtf8Bom,
  fallbackTileColor,
  zoneElevationAt,
  parseSemVer,
  compareSemVer,
  isMigrationError,
  summarizeFidelity,
  buildFidelityReport,
  formatDroppedIdentities,
  normalizeProjectShape,
  validateProject,
  unwrapWorldProjectEnvelope,
  serializeProject,
  applyWorldOperations,
  getWorldSlice,
  diffWorldProjects,
  buildReviewSnapshot,
  type ElevationZoneLike,
  type FidelityEntry,
  type MigrationError,
  type UnnormalizedWorldProject,
  type WorldProject,
} from '../index.js';
import { minimalProject } from './fixtures/minimal.js';
import { chapelProject } from './fixtures/chapel-authored.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_SRC_DIR = join(__dirname, '..');

describe('shared browser-safe utilities (d134ab9a)', () => {
  describe('isPlainObject', () => {
    it('accepts plain objects and null-prototype records, rejects primitives, null, arrays, and functions', () => {
      expect(isPlainObject({})).toBe(true);
      expect(isPlainObject({ a: 1 })).toBe(true);
      expect(isPlainObject(Object.create(null))).toBe(true);

      expect(isPlainObject(null)).toBe(false);
      expect(isPlainObject(undefined)).toBe(false);
      expect(isPlainObject([])).toBe(false);
      expect(isPlainObject([1, 2])).toBe(false);
      expect(isPlainObject('str')).toBe(false);
      expect(isPlainObject(42)).toBe(false);
      expect(isPlainObject(true)).toBe(false);
      expect(isPlainObject(() => {})).toBe(false);
    });
  });

  describe('stripUtf8Bom', () => {
    it('strips a single leading UTF-8 BOM and leaves non-BOM or interior BOM intact', () => {
      expect(stripUtf8Bom('\uFEFF{"id":"w1"}')).toBe('{"id":"w1"}');
      expect(stripUtf8Bom('{"id":"w1"}')).toBe('{"id":"w1"}');
      expect(stripUtf8Bom('')).toBe('');
      expect(stripUtf8Bom('a\uFEFFb')).toBe('a\uFEFFb');
      expect(stripUtf8Bom('\uFEFF\uFEFFx')).toBe('\uFEFFx');
    });
  });

  describe('fallbackTileColor', () => {
    it('maps tile tags with wall > water > door > floor precedence and guards non-array runtime inputs', () => {
      expect(fallbackTileColor(['wall'])).toBe('#555555');
      expect(fallbackTileColor(['water'])).toBe('#2244aa');
      expect(fallbackTileColor(['door'])).toBe('#886622');
      expect(fallbackTileColor([])).toBe('#333333');
      expect(fallbackTileColor(['grass', 'decor'])).toBe('#333333');

      expect(fallbackTileColor(['water', 'wall'])).toBe('#555555');
      expect(fallbackTileColor(['door', 'water'])).toBe('#2244aa');
      expect(fallbackTileColor(['floor', 'door'])).toBe('#886622');
      expect(fallbackTileColor(null as unknown as readonly string[])).toBe('#333333');
    });
  });

  describe('zoneElevationAt', () => {
    it('returns first matching zone elevation including 0/undefined shadowing later zones', () => {
      const zones: ElevationZoneLike[] = [
        { gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4, elevation: 0 },
        { gridX: 2, gridY: 2, gridWidth: 4, gridHeight: 4, elevation: 5 },
        { gridX: -5, gridY: -5, gridWidth: 3, gridHeight: 3, elevation: -2 },
      ];

      // Overlap at (2, 2): first zone has elevation 0, shadowing second zone's 5
      expect(zoneElevationAt(zones, 2, 2)).toBe(0);
      // Outside first zone, inside second
      expect(zoneElevationAt(zones, 4, 4)).toBe(5);
      // Half-open bounds: right/bottom edges excluded
      expect(zoneElevationAt(zones, 6, 4)).toBe(0);
      expect(zoneElevationAt(zones, 4, 6)).toBe(0);
      // Negative and fractional coordinates
      expect(zoneElevationAt(zones, -3.5, -2.5)).toBe(-2);
      expect(zoneElevationAt(zones, 4.75, 4.25)).toBe(5);
    });

    it('handles undefined, empty, malformed zones, and non-finite coordinates safely', () => {
      expect(zoneElevationAt(undefined, 0, 0)).toBe(0);
      expect(zoneElevationAt([], 0, 0)).toBe(0);
      expect(zoneElevationAt([{ gridX: 0, gridY: 0, gridWidth: 5, gridHeight: 5, elevation: 3 }], Number.NaN, 1)).toBe(0);

      const corrupted = [
        null,
        { gridX: Number.NaN, gridY: 0, gridWidth: 10, gridHeight: 10, elevation: 9 },
        { gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4, elevation: Number.POSITIVE_INFINITY },
        { gridX: 5, gridY: 5, gridWidth: 4, gridHeight: 4, elevation: 4 },
      ] as unknown as ElevationZoneLike[];
      expect(zoneElevationAt(corrupted, 1, 1)).toBe(0);
      expect(zoneElevationAt(corrupted, 6, 6)).toBe(4);
    });
  });

  describe('parseSemVer / compareSemVer / isMigrationError', () => {
    it('parses strict N.N.N semver triples and rejects malformed or unsafe values', () => {
      expect(parseSemVer('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
      expect(parseSemVer(' 0.0.0 ')).toEqual({ major: 0, minor: 0, patch: 0 });
      expect(parseSemVer('12.34.56')).toEqual({ major: 12, minor: 34, patch: 56 });

      expect(parseSemVer(undefined)).toBeUndefined();
      expect(parseSemVer(null)).toBeUndefined();
      expect(parseSemVer(123)).toBeUndefined();
      expect(parseSemVer('1.2')).toBeUndefined();
      expect(parseSemVer('v1.2.3')).toBeUndefined();
      expect(parseSemVer('1.2.3-beta.1')).toBeUndefined();
      expect(parseSemVer('1.2.3+build')).toBeUndefined();
      expect(parseSemVer('999999999999999999999.0.0')).toBeUndefined();
    });

    it('compares semver tuples accurately across major, minor, and patch boundaries', () => {
      expect(compareSemVer({ major: 1, minor: 0, patch: 0 }, { major: 1, minor: 0, patch: 0 })).toEqual({
        cmp: 0,
        sameMajor: true,
      });
      const olderMinor = compareSemVer({ major: 1, minor: 0, patch: 9 }, { major: 1, minor: 1, patch: 0 });
      expect(olderMinor.cmp).toBeLessThan(0);
      expect(olderMinor.sameMajor).toBe(true);

      const newerPatch = compareSemVer({ major: 1, minor: 2, patch: 4 }, { major: 1, minor: 2, patch: 3 });
      expect(newerPatch.cmp).toBeGreaterThan(0);
      expect(newerPatch.sameMajor).toBe(true);

      const diffMajor = compareSemVer({ major: 2, minor: 0, patch: 0 }, { major: 1, minor: 9, patch: 9 });
      expect(diffMajor.cmp).toBeGreaterThan(0);
      expect(diffMajor.sameMajor).toBe(false);
    });

    it('guards MigrationError values cleanly without false positives on success objects or primitives', () => {
      const err: MigrationError = {
        code: 'UNKNOWN_MAJOR',
        fromVersion: '2.0.0',
        toVersion: '1.4.0',
        message: 'incompatible major',
      };
      expect(isMigrationError(err)).toBe(true);
      expect(isMigrationError({ code: 'MALFORMED_VERSION', fromVersion: 'x', toVersion: '1.0.0', message: 'bad' })).toBe(true);
      expect(isMigrationError({ code: 'NO_PATH', fromVersion: '1.0.0', toVersion: '1.5.0', message: 'no path' })).toBe(true);

      expect(isMigrationError({ pack: {}, appliedSteps: [], warnings: [] })).toBe(false);
      expect(isMigrationError({ code: 'UNRELATED_CODE' })).toBe(false);
      expect(isMigrationError(null)).toBe(false);
      expect(isMigrationError(undefined)).toBe(false);
      expect(isMigrationError('UNKNOWN_MAJOR')).toBe(false);
      expect(isMigrationError([])).toBe(false);
    });
  });

  describe('summarizeFidelity / buildFidelityReport / formatDroppedIdentities (UE-B-003 semantics)', () => {
    it('returns 100% lossless and incomplete=false on empty entries', () => {
      const summary = summarizeFidelity([]);
      expect(summary).toEqual({
        total: 0,
        lossless: 0,
        approximated: 0,
        dropped: 0,
        losslessPercent: 100,
        byDomain: {},
        incomplete: false,
        droppedEntityCount: 0,
      });
    });

    it('UE-B-003: expected lossy-projection drops (level="dropped") do NOT falsely mark a pack incomplete', () => {
      const entries: FidelityEntry<'dialogues' | 'zones' | 'entities'>[] = [
        { level: 'lossless', domain: 'zones', severity: 'info', message: 'zone ok', reason: 'lossless' },
        { level: 'approximated', domain: 'entities', severity: 'warning', message: 'bp approximated', reason: 'role-bp' },
        { level: 'dropped', domain: 'dialogues', severity: 'info', message: 'dialogues omitted', reason: 'unsupported-in-ue5' },
      ];

      const summary = summarizeFidelity(entries);
      expect(summary.total).toBe(3);
      expect(summary.lossless).toBe(1);
      expect(summary.approximated).toBe(1);
      expect(summary.dropped).toBe(1);
      expect(summary.losslessPercent).toBe(33);
      expect(summary.incomplete).toBe(false);
      expect(summary.droppedEntityCount).toBe(0);
      expect(summary.byDomain.dialogues).toEqual({ total: 1, lossless: 0, approximated: 0, dropped: 1 });
    });

    it('UE-B-003: marks incomplete=true when droppedEntityCount > 0 or options.incomplete === true', () => {
      const entries: FidelityEntry[] = [
        { level: 'lossless', domain: 'zones', severity: 'info', message: 'ok', reason: 'ok' },
      ];

      const withDroppedEntities = buildFidelityReport(entries, { droppedEntityCount: 2 });
      expect(withDroppedEntities.summary.incomplete).toBe(true);
      expect(withDroppedEntities.summary.droppedEntityCount).toBe(2);
      expect(withDroppedEntities.entries).toEqual(entries);
      expect(withDroppedEntities.entries).not.toBe(entries);

      const withExplicitIncomplete = summarizeFidelity(entries, { incomplete: true });
      expect(withExplicitIncomplete.incomplete).toBe(true);
      expect(withExplicitIncomplete.droppedEntityCount).toBe(0);

      // Negative/NaN droppedEntityCount clamps safely to 0
      const clamped = summarizeFidelity(entries, { droppedEntityCount: -5 });
      expect(clamped.droppedEntityCount).toBe(0);
      expect(clamped.incomplete).toBe(false);
    });

    it('handles prototype-like domain keys safely in byDomain', () => {
      const entries: FidelityEntry[] = [
        { level: 'dropped', domain: 'constructor', severity: 'warning', message: 'm', reason: 'r' },
        { level: 'lossless', domain: 'toString', severity: 'info', message: 'm', reason: 'r' },
      ];
      const summary = summarizeFidelity(entries);
      expect(summary.byDomain['constructor']).toEqual({ total: 1, lossless: 0, approximated: 0, dropped: 1 });
      expect(summary.byDomain['toString']).toEqual({ total: 1, lossless: 1, approximated: 0, dropped: 0 });
    });

    it('formatDroppedIdentities joins under/at cap and truncates with …and N more over cap', () => {
      expect(formatDroppedIdentities([])).toBe('');
      expect(formatDroppedIdentities(['a', 'b', 'c'])).toBe('a, b, c');
      const exact8 = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'];
      expect(formatDroppedIdentities(exact8)).toBe(exact8.join(', '));
      expect(formatDroppedIdentities([...exact8, 'e9', 'e10'])).toBe(
        'e1, e2, e3, e4, e5, e6, e7, e8, …and 2 more',
      );
      expect(formatDroppedIdentities(['x1', 'x2', 'x3', 'x4'], 2)).toBe('x1, x2, …and 2 more');
      expect(formatDroppedIdentities(['x1', 'x2'], 0)).toBe('x1, x2');
    });
  });
});

describe('zero-cast hardening regression tests (8358254e)', () => {
  it('normalizeProjectShape preserves full Chapel Threshold fixture and produces a valid project', () => {
    const normalized = normalizeProjectShape(chapelProject);
    expect(normalized).not.toBeNull();
    if (!normalized) return;

    const validation = validateProject(normalized);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(normalized.zones).toHaveLength(chapelProject.zones.length);
    expect(normalized.dialogues[0].nodes.greeting.choices).toHaveLength(3);
    expect(normalized.buildCatalog?.disciplines[0].passive).toEqual({ type: 'grant-tag', tag: 'shadow-attuned' });
    expect(normalized.buildCatalog?.disciplines[0].drawback).toEqual({ type: 'resource-modifier', resource: 'hp', amount: -2 });
    expect(normalized.entityPlacements[3].ai).toEqual({
      profileId: 'aggressive',
      goals: ['guard-crypt'],
      fears: ['fire', 'sacred'],
    });
    expect(normalized.ambientLayers[0]).toEqual(chapelProject.ambientLayers[0]);
  });

  it('normalizeProjectShape sanitizes malformed nested collections, optional structures, and presentation safely', () => {
    const raw = {
      id: 'ext-world',
      name: 'External World',
      schemaVersion: '5.5.0',
      author: 'Tester',
      license: 'MIT',
      category: 'sci-fi',
      zones: [
        {
          id: 'z1',
          name: 'Deck 1',
          gridX: 0,
          gridY: 0,
          gridWidth: 8,
          gridHeight: 8,
          elevation: 2,
          elevationRange: { floor: 0, ceiling: 4 },
          entryGate: { conditions: ['flag:airlock', 99], mode: 'soft', reason: 'Seal first' },
          exits: [null, { targetZoneId: 'z2', label: 'Hatch', condition: 'always' }],
          interactables: [null, { name: 'Console', type: 'invalid-type', description: 'Blinking' }],
          parallaxLayers: [null, { id: 'bg-1', depth: 2, assetRef: 'sky', scrollFactor: 0.5 }],
          gravityDirection: 'up',
          physicsMode: 'zero-g',
          collisionType: 'walkable',
        },
      ],
      connections: [
        { fromZoneId: 'z1', toZoneId: 'z2', kind: 'warp', bidirectional: 1, label: 'Airlock' },
      ],
      landmarks: [
        { id: 'lm-1', name: 'Beacon', zoneId: 'z1', gridX: 2, gridY: 3, interactionType: 'invalid-action', tags: ['nav'] },
      ],
      factionPresences: [
        { factionId: 'guild', districtIds: ['d1'], influence: 50, alertLevel: 10, patrolRoutes: [null, { zoneIds: ['z1', 7] }] },
      ],
      entityPlacements: [
        { entityId: 'npc-1', zoneId: 'z1', role: 'not-a-role', ai: { profileId: 'calm', goals: ['patrol', 1], fears: 'none' } },
      ],
      itemPlacements: [
        { itemId: 'it-1', zoneId: 'z1', hidden: 1, slot: 'weapon', rarity: 'rare', lootTableId: 'lt-1' },
      ],
      tilesets: [
        { id: 'ts-1', name: 'Metal', tileWidth: -4, tileHeight: 16, tiles: [{ id: 't1', row: 0, col: 1, walkable: true, opacity: 0.8 }] },
      ],
      tileLayers: [
        { id: 'tl-1', name: 'Floor', zIndex: 0, tiles: [{ id: 'tp-1', tileId: 't1', gridX: 1, gridY: 2 }] },
      ],
      props: [{ id: 'p1', name: 'Crate', width: 0, height: 2, walkable: false, interactable: true }],
      propPlacements: [{ id: 'pp-1', propId: 'p1', gridX: 1, gridY: 1 }],
      ambientLayers: [{ id: 'al-1', name: 'Mist', zoneIds: ['z1'], type: 'bogus', intensity: Number.NaN }],
      assets: [{ id: 'a1', kind: 'invalid', label: 'Hero', path: 'hero.png', provenance: { source: 'hand-drawn', author: 'A' } }],
      assetPacks: [{ id: 'ap1', label: 'Pack', compatibility: { minSchemaVersion: '5.0.0' } }],
      buildings: [{ id: 'b1', name: 'Inn', buildingType: 'tavern', gridX: 1, gridY: 1, width: 3, height: 3, tags: ['safe'] }],
      hubs: [{ id: 'h1', name: 'Square', zoneId: 'z1', hubType: 'market', serviceTypes: ['inn', 42], connectedZoneIds: ['z1'] }],
      strongholds: [{ id: 'sh1', name: 'Keep', zoneId: 'z1', defenseLevel: 5, garrisonEntityIds: ['npc-1', null] }],
      strata: [{ id: 's0', name: 'Surface', order: 0, zRange: { floor: 0, ceiling: 10 }, visibleStrata: ['s1'] }],
      stratumLinks: [{ id: 'sl1', fromStratumId: 's0', toStratumId: 's1', bidirectional: true, linkType: 'stairs' }],
      hazardDefinitions: [
        {
          id: 'hz1',
          name: 'Acid',
          trigger: 'per-turn',
          passable: 'flying-only',
          blocksVision: true,
          effects: [
            { kind: 'damage', amount: 5, tickOn: 'turn-start', durationTicks: 2 },
            { kind: 'status', statusId: 'burn', chance: 0.5, stacking: 'stack' },
            { kind: 'instakill' },
            { kind: 'ignite', igniteChance: 0.25 },
            { kind: 'unknown-effect' },
          ],
        },
      ],
      lootTables: [
        { id: 'lt-1', rolls: 2, entries: [{ itemId: 'it-1', weight: 3, quantity: { min: 1, max: 3 }, rarity: 'common' }] },
      ],
      transitions: [
        { id: 'tr-1', zoneId: 'z1', targetZoneId: 'z2', type: 'elevator', durationSeconds: 2.5, label: 'Lift' },
      ],
      presentation: JSON.parse(
        '{"view":"dimetric-2:1","tile":[256,128],"span":3,"zoneCells":{"__proto__":[9,9],"z1":[1,2],"bad":[1]},"floor":{"z1":"metal"},"occupancy":[{"id":"player","character":"hero","zone":"z1","cell":[1,2],"facing":"front","y_sort_proof":"front"}]}',
      ),
    };

    const normalized = normalizeProjectShape(raw);
    expect(normalized).not.toBeNull();
    if (!normalized) return;

    expect(normalized.zones[0].interactables).toEqual([{ name: 'Console', type: 'none', description: 'Blinking' }]);
    expect(normalized.zones[0].entryGate).toEqual({ conditions: ['flag:airlock'], mode: 'soft', reason: 'Seal first' });
    expect(normalized.zones[0].gravityDirection).toBe('up');
    expect(normalized.zones[0].physicsMode).toBe('zero-g');
    expect(normalized.connections[0]).toMatchObject({ kind: 'warp', bidirectional: true, label: 'Airlock' });
    expect(normalized.landmarks[0].interactionType).toBe('none');
    expect(normalized.factionPresences[0].patrolRoutes).toEqual([{ zoneIds: ['z1'] }]);
    expect(normalized.entityPlacements[0].role).toBe('npc');
    expect(normalized.entityPlacements[0].ai).toEqual({ profileId: 'calm', goals: ['patrol'], fears: [] });
    expect(normalized.tilesets[0].tileWidth).toBe(32);
    expect(normalized.tilesets[0].tiles[0].tilesetId).toBe('ts-1');
    expect(normalized.propPlacements[0].zoneId).toBeUndefined();
    expect(normalized.buildings?.[0].zoneId).toBeUndefined();
    expect(normalized.ambientLayers[0]).toMatchObject({ type: 'fog', intensity: 0.5 });
    expect(normalized.assets[0].kind).toBe('sprite');
    expect(normalized.assets[0].provenance).toEqual({ source: 'hand-drawn', author: 'A' });
    expect(normalized.assetPacks[0].compatibility).toEqual({ minSchemaVersion: '5.0.0' });
    expect(normalized.hubs?.[0].serviceTypes).toEqual(['inn']);
    expect(normalized.strongholds?.[0].garrisonEntityIds).toEqual(['npc-1']);
    expect(normalized.hazardDefinitions?.[0].effects).toHaveLength(4);
    expect(normalized.lootTables?.[0].entries[0].quantity).toEqual({ min: 1, max: 3 });
    expect(normalized.transitions?.[0]).toMatchObject({ type: 'elevator', durationSeconds: 2.5 });
    expect(Object.hasOwn(normalized.presentation!.zoneCells, '__proto__')).toBe(false);
    expect(normalized.presentation!.zoneCells.z1).toEqual([1, 2]);
    expect(normalized.presentation!.zoneCells.bad).toBeUndefined();
    expect(normalized.presentation!.occupancy[0].y_sort_proof).toBe('front');
  });

  it('validateProject reports malformed required and optional metadata fields without explicit any', () => {
    const corrupt = {
      ...minimalProject,
      id: 123,
      name: '   ',
      version: null,
      description: 42,
      genre: false,
      difficulty: {},
      narratorTone: [],
      tones: ['dark', 99, '   '],
      projectTags: ['ok', 123],
      author: 42,
      license: true,
      category: ['fantasy'],
      schemaVersion: 5,
    } as unknown as WorldProject;

    const result = validateProject(corrupt);
    expect(result.valid).toBe(false);
    const paths = new Set(result.errors.map((e) => e.path));
    for (const expectedPath of [
      'id',
      'name',
      'version',
      'description',
      'genre',
      'difficulty',
      'narratorTone',
      'tones[1]',
      'tones[2]',
      'projectTags[1]',
      'author',
      'license',
      'category',
      'schemaVersion',
    ]) {
      expect(paths.has(expectedPath), expectedPath).toBe(true);
    }
  });

  it('unwrapWorldProjectEnvelope handles normalized and unnormalized modes cleanly without double casts', () => {
    const rawWithExtra = {
      ...minimalProject,
      craftingStations: 'corrupted-not-array',
      customWireNote: 'preserved-when-unnormalized',
    };

    const unnormalized = unwrapWorldProjectEnvelope(rawWithExtra, { normalize: false });
    expect(unnormalized.ok).toBe(true);
    if (unnormalized.ok) {
      const typedRaw: UnnormalizedWorldProject = unnormalized.project;
      const asRecord: Record<string, unknown> = typedRaw;
      const asProject: WorldProject = typedRaw;
      expect(asRecord.craftingStations).toBe('corrupted-not-array');
      expect(asRecord.customWireNote).toBe('preserved-when-unnormalized');
      expect(validateProject(asProject).valid).toBe(false);
    }

    const bundle = serializeProject(minimalProject);
    const rawBundle = {
      ...bundle,
      project: { ...bundle.project, marketNodes: 404 },
    };
    const bundleUnnormalized = unwrapWorldProjectEnvelope(rawBundle, { normalize: false });
    expect(bundleUnnormalized.ok).toBe(true);
    if (bundleUnnormalized.ok) {
      expect(bundleUnnormalized.envelope).toBe('project-bundle');
      expect(bundleUnnormalized.project.marketNodes).toBe(404);
    }

    const normalized = unwrapWorldProjectEnvelope(rawBundle, { normalize: true });
    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(Array.isArray(normalized.project.marketNodes)).toBe(true);
      expect(normalized.project.marketNodes).toEqual([]);
    }

    const dynamicFlag: boolean = false;
    const dynamicRes = unwrapWorldProjectEnvelope(minimalProject, { normalize: dynamicFlag });
    expect(dynamicRes.ok).toBe(true);
    if (dynamicRes.ok) {
      const p: WorldProject = dynamicRes.project;
      expect(p.id).toBe(minimalProject.id);
    }
  });

  it('applyWorldOperations, getWorldSlice, diffWorldProjects, and buildReviewSnapshot remain sound after cast removal', () => {
    const updated = applyWorldOperations(minimalProject, [
      { type: 'update_project_meta', patch: { author: 'Alice', license: 'MIT' } },
      { type: 'update_project_meta', patch: { license: undefined } },
    ]);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.project.author).toBe('Alice');
    expect('license' in updated.project).toBe(false);

    const diff = diffWorldProjects(minimalProject, updated.project);
    expect(diff.identical).toBe(false);
    expect(diff.metadataChangedFields).toContain('author');

    const slice = getWorldSlice({
      ...minimalProject,
      zones: [null as unknown as WorldProject['zones'][number], ...minimalProject.zones],
    });
    expect(slice.slice.zones).toHaveLength(minimalProject.zones.length);

    const snap = buildReviewSnapshot({
      ...minimalProject,
      districts: [{ ...minimalProject.districts[0], baseMetrics: null as unknown as WorldProject['districts'][number]['baseMetrics'] }],
    });
    expect(snap.regions[0].metrics).toEqual({ commerce: 0, morale: 0, safety: 0, stability: 0 });
  });
});

describe('static zero-cast and browser-safety gate across packages/schema/src/*.ts', () => {
  const productionFiles = readdirSync(SCHEMA_SRC_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))
    .map((entry) => entry.name)
    .sort();

  it('discovers production source files in packages/schema/src', () => {
    expect(productionFiles.length).toBeGreaterThanOrEqual(20);
    expect(productionFiles).toContain('project-shape.ts');
    expect(productionFiles).toContain('validate.ts');
    expect(productionFiles).toContain('wire-envelope.ts');
    expect(productionFiles).toContain('shared-utils.ts');
    expect(productionFiles).toContain('semver.ts');
    expect(productionFiles).toContain('fidelity.ts');
  });

  it('has 0 occurrences of `as unknown as` in non-test packages/schema/src/*.ts', () => {
    const violations: string[] = [];
    for (const file of productionFiles) {
      const content = readFileSync(join(SCHEMA_SRC_DIR, file), 'utf-8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\bas\s+unknown\s+as\b/.test(line)) {
          violations.push(`${file}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('has 0 occurrences of explicit `: any` / `as any` or no-explicit-any disables in non-test packages/schema/src/*.ts', () => {
    const violations: string[] = [];
    for (const file of productionFiles) {
      const content = readFileSync(join(SCHEMA_SRC_DIR, file), 'utf-8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/(?::\s*any\b|\bas\s+any\b|no-explicit-any)/.test(line)) {
          violations.push(`${file}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('has 0 `node:` imports across non-test packages/schema/src/*.ts (browser-safe guarantee)', () => {
    const violations: string[] = [];
    for (const file of productionFiles) {
      const content = readFileSync(join(SCHEMA_SRC_DIR, file), 'utf-8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*import\b.*from\s+['"]node:/.test(line)) {
          violations.push(`${file}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
