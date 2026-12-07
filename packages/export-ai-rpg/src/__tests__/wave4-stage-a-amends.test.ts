// wave4-stage-a-amends.test.ts — Regression tests for F-0a33c82b and F-fed6e79f

import { describe, it, expect } from 'vitest';
import {
  exportToEngine,
  checkAiRpgExportReadiness,
  listAiRpgEncounterBlockers,
  listAiRpgEncounterAdjustments,
  listAiRpgDialogueSpeakerBlockers,
  importProject,
  importFromContentPack,
  importFromExportResult,
  type ContentPack,
  type ExportResult,
} from '../index.js';
import { importConnections } from '../import-connections.js';
import { importSpawnPoints } from '../import-spawn-points.js';
import type { PackMetadata } from '@ai-rpg-engine/pack-registry';
import { engineMinimalProject as minimalProject } from './fixtures/engine-fixtures.js';

function baseExport(): ExportResult {
  const res = exportToEngine(minimalProject);
  if (!res.success) throw new Error('expected minimalProject export to succeed');
  return res;
}

describe('F-0a33c82b: non-object project guard in checkAiRpgExportReadiness and exportToEngine', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['array', []],
    ['number', 42],
    ['string', 'not-a-project'],
    ['boolean', false],
  ])('checkAiRpgExportReadiness(%s) returns ready:false with validationErrors without throwing', (_label, input) => {
    const readiness = checkAiRpgExportReadiness(input as never);
    expect(readiness.ready).toBe(false);
    expect(readiness.validationErrors.length).toBeGreaterThan(0);
    expect(readiness.validationErrors[0].path).toBe('project');
    expect(readiness.encounterBlockers).toEqual([]);
    expect(readiness.speakerBlockers).toEqual([]);
    expect(readiness.blockerErrors).toEqual([]);
    expect(readiness.encounterAdjustments).toEqual([]);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['array', []],
    ['number', 42],
    ['string', 'not-a-project'],
  ])('exportToEngine(%s) returns structured ExportError without throwing TypeError', (_label, input) => {
    const result = exportToEngine(input as never);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('expected failure');
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0].path).toBe('project');
    expect(result.errors[0].message).toContain('Expected project to be an object');
  });

  it('readiness helper functions return [] on null/non-object inputs', () => {
    for (const bad of [null, undefined, [], 42, 'bad']) {
      expect(listAiRpgEncounterBlockers(bad as never)).toEqual([]);
      expect(listAiRpgEncounterAdjustments(bad as never)).toEqual([]);
      expect(listAiRpgDialogueSpeakerBlockers(bad as never)).toEqual([]);
    }
  });
});

describe('F-fed6e79f: importFromContentPack, importFromExportResult, and importProject malformed-input safety', () => {
  it('importConnections and importSpawnPoints handle [null] without throwing TypeError', () => {
    const connRes = importConnections([null as never]);
    expect(connRes.fromPack).toBe(true);
    expect(connRes.connections).toEqual([]);
    expect(connRes.fidelity.some((f) => f.reason === 'malformed-connection-dropped')).toBe(true);

    const spawnRes = importSpawnPoints([null as never]);
    expect(spawnRes.fromPack).toBe(true);
    expect(spawnRes.spawnPoints).toEqual([]);
    expect(spawnRes.fidelity.some((f) => f.reason === 'malformed-spawn-point-dropped')).toBe(true);

    const exported = baseExport();
    const packRes = importFromContentPack({
      ...exported.contentPack,
      connections: [null as never],
      spawnPoints: [null as never],
    });
    expect(packRes.success).toBe(true);
    if (!packRes.success) throw new Error(packRes.message);
    expect(packRes.project.connections).toEqual([]);
    expect(packRes.project.spawnPoints).toEqual([]);
    expect(packRes.isValid).toBe(false);
    expect(packRes.validationErrors.some((e) => e.path === 'spawnPoints')).toBe(true);
    expect(packRes.warnings.some((w) => w.startsWith('Validation: spawnPoints'))).toBe(true);
  });

  it('non-array packMeta.tones and packMeta.genres do not throw or character-index strings', () => {
    const exported = baseExport();
    const malformedMeta = {
      ...exported.packMeta,
      genres: 'horror' as unknown as PackMetadata['genres'],
      tones: 'dark' as unknown as PackMetadata['tones'],
    };
    const res = importFromContentPack(exported.contentPack, 'Meta Guard Test', malformedMeta);
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(res.message);
    expect(res.project.genre).toBe('fantasy');
    expect(res.project.tones).toEqual(['atmospheric']);
  });

  it('null or numeric schemaVersion and engineVersion do not throw in parseSemverTriple', () => {
    const exported = baseExport();
    for (const badVersion of [null, 5, 3.8, {}, true]) {
      const pack = {
        ...exported.contentPack,
        schemaVersion: badVersion as unknown as string,
      };
      const manifest = {
        ...exported.manifest,
        engineVersion: badVersion as unknown as string,
      };
      const res = importFromContentPack(pack, 'Semver Guard Test', undefined, manifest);
      expect(res.success).toBe(true);
      if (!res.success) throw new Error(res.message);
      expect(res.fidelityReport.entries.some((e) => e.reason === 'schema-version-unknown')).toBe(true);
      expect(res.fidelityReport.entries.some((e) => e.reason === 'engine-version-unknown')).toBe(true);
    }
  });

  it('filters [null] across all 12 pass-through arrays and landmarks without throwing in validateProject', () => {
    const exported = baseExport();
    const passthroughKeys = [
      'factionPresences',
      'pressureHotspots',
      'encounterAnchors',
      'craftingStations',
      'marketNodes',
      'hazardDefinitions',
      'strata',
      'stratumLinks',
      'transitions',
      'buildings',
      'hubs',
      'strongholds',
      'landmarks',
    ] as const;

    const noisyPack: Record<string, unknown> = { ...exported.contentPack };
    for (const key of passthroughKeys) {
      noisyPack[key] = [null, 42, 'bad'];
    }

    const res = importFromContentPack(noisyPack as unknown as ContentPack);
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(res.message);
    for (const key of passthroughKeys) {
      expect(res.project[key]).toEqual([]);
    }
    expect(res.fidelityReport.entries.some((e) => e.reason === 'malformed-entry-dropped')).toBe(true);
    expect(res.lossless).toBe(false);
  });

  it('importProject returns structured ImportError instead of throwing when a world-project has [null] in zones', () => {
    const corruptedWorldProject = {
      map: { id: 'map-1', name: 'Corrupt', description: '', gridWidth: 10, gridHeight: 10, tileSize: 32 },
      zones: [null],
      entityPlacements: [],
    };
    const res = importProject(corruptedWorldProject);
    expect(res.success).toBe(false);
    if (res.success) throw new Error('expected failure');
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('importFromExportResult re-runs validateProject after attaching recovered assets, assetBindings, and assetPacks', () => {
    const exported = baseExport();

    // 1. Dangling assetBindings with recovered assets
    const danglingWithAssets: ExportResult = {
      ...exported,
      assets: [
        { id: 'bg-real', kind: 'background', label: 'Real BG', path: 'assets/real.png', tags: [] },
      ],
      assetBindings: {
        zones: {
          'zone-entrance': { backgroundId: 'bg-missing' },
        },
      },
    };
    const res1 = importFromExportResult(danglingWithAssets);
    expect(res1.success).toBe(true);
    if (!res1.success) throw new Error(res1.message);
    expect(res1.isValid).toBe(false);
    expect(res1.validationErrors.some((e) => e.path === 'zones.zone-entrance.backgroundId')).toBe(true);
    expect(res1.validationErrors.some((e) => e.path === 'assets.bg-real')).toBe(true);
    expect(res1.warnings.some((w) => w.includes('Validation: zones.zone-entrance.backgroundId'))).toBe(true);

    // 2. Dangling assetBindings even when assets array is absent
    const danglingBindingsOnly: ExportResult = {
      ...exported,
      assets: undefined,
      assetBindings: {
        zones: {
          'zone-entrance': { backgroundId: 'bg-ghost' },
        },
      },
    };
    const res2 = importFromExportResult(danglingBindingsOnly);
    expect(res2.success).toBe(true);
    if (!res2.success) throw new Error(res2.message);
    expect(res2.isValid).toBe(false);
    expect(res2.validationErrors.some((e) => e.path === 'zones.zone-entrance.backgroundId')).toBe(true);
    expect(res2.warnings.some((w) => w.includes('bg-ghost'))).toBe(true);

    // 3. Malformed [null] entries in recovered assets and assetPacks + orphaned invalid assetPack
    const malformedRecovered: ExportResult = {
      ...exported,
      assets: [null as never],
      assetPacks: [null as never, { id: 'orphan-pack', label: 'Orphan', version: 'not-semver', tags: [] }],
    };
    const res3 = importFromExportResult(malformedRecovered);
    expect(res3.success).toBe(true);
    if (!res3.success) throw new Error(res3.message);
    expect(res3.isValid).toBe(false);
    expect(res3.validationErrors.some((e) => e.path.startsWith('assetPacks.orphan-pack'))).toBe(true);
    expect(res3.warnings.some((w) => w.includes('Validation: assetPacks.orphan-pack'))).toBe(true);

    // 4. Control: valid recovered assets + bindings + assetPacks remain isValid: true with zero validationErrors
    const validRecovered: ExportResult = {
      ...exported,
      assets: [
        { id: 'bg-ok', kind: 'background', label: 'OK BG', path: 'assets/ok.png', tags: [], packId: 'pack-ok' },
      ],
      assetBindings: {
        zones: {
          'zone-entrance': { backgroundId: 'bg-ok' },
        },
      },
      assetPacks: [
        { id: 'pack-ok', label: 'OK Pack', version: '1.0.0', tags: [] },
      ],
    };
    const res4 = importFromExportResult(validRecovered);
    expect(res4.success).toBe(true);
    if (!res4.success) throw new Error(res4.message);
    expect(res4.isValid).toBe(true);
    expect(res4.validationErrors).toEqual([]);
    expect(res4.warnings.some((w) => w.startsWith('Validation: '))).toBe(false);
  });
});
