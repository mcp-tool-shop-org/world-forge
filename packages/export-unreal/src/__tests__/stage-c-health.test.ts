/**
 * stage-c-health.test.ts — Wave 7 Stage C regression tests for @world-forge/export-unreal.
 *
 * Covers: F-05eb709e, F-9f9c32b7, F-b7a1f260, F-bb78b067, F-ea77ed36.
 */

import { describe, it, expect } from 'vitest';
import type { WorldProject, Zone } from '@world-forge/schema';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { convertEntities } from '../convert-entities.js';
import { convertStrata, STRATUM_Z_BAND } from '../convert-strata.js';
import { convertConnections } from '../convert-connections.js';
import { convertWorldPartition } from '../convert-world-partition.js';
import { canonicalize, signMeta, verifyPackSignature } from '../signing.js';
import type { UnrealPackMeta } from '../export.js';

describe('F-05eb709e & F-ea77ed36: null-prototype byZone and zoneStrata maps', () => {
  const protoZoneIds = ['__proto__', 'constructor', 'toString'];

  it('groups entities with prototype-key zoneIds without throwing', () => {
    const zones = protoZoneIds.map((id, i) => ({
      ...minimalProject.zones[0],
      id,
      name: `Z${i}`,
      neighbors: [],
      exits: [],
    })) as Zone[];
    const { manifest } = convertEntities({
      ...minimalProject,
      zones,
      connections: [],
      entityPlacements: protoZoneIds.map((zoneId, i) => ({
        entityId: `e-${i}`,
        name: `Actor ${i}`,
        zoneId,
        gridX: 0,
        gridY: 0,
        role: 'npc',
      })),
    });
    expect(Object.getPrototypeOf(manifest.ByZone)).toBeNull();
    for (const zoneId of protoZoneIds) {
      expect(manifest.ByZone[zoneId]).toHaveLength(1);
    }
    expect(manifest.ByZone.valueOf).toBeUndefined();
  });

  it('stores prototype-key zoneIds in a null-prototype zoneStrata map', () => {
    const zones = protoZoneIds.map((id, i) => ({
      ...minimalProject.zones[0],
      id,
      name: `Z${i}`,
      neighbors: [],
      exits: [],
      stratumId: 'surface',
    })) as Zone[];
    const { zoneStrata } = convertStrata({
      ...minimalProject,
      zones,
      strata: [{ id: 'surface', name: 'Surface', order: 2, tags: [] }],
      stratumLinks: [],
    } as unknown as WorldProject);
    expect(Object.getPrototypeOf(zoneStrata)).toBeNull();
    for (const zoneId of protoZoneIds) {
      expect(zoneStrata[zoneId]).toEqual({ stratumId: 'surface', zBand: 2 * STRATUM_Z_BAND });
    }
  });
});

describe('F-b7a1f260: guarded own-property lookups for role and connection kind', () => {
  it('falls back safely on prototype keys in convertEntities and convertConnections', () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
      const entities = convertEntities({
        ...minimalProject,
        entityPlacements: [{
          entityId: 'e1',
          zoneId: minimalProject.zones[0].id,
          gridX: 0,
          gridY: 0,
          role: key as never,
        }],
      });
      expect(entities.manifest.All[0].BlueprintTag).toBe('BP_NPC_Generic');
      expect(entities.fidelity.some((f) => f.fieldPath === 'entityPlacements.e1.role')).toBe(true);

      const conns = convertConnections({
        ...minimalProject,
        connections: [{
          fromZoneId: minimalProject.zones[0].id,
          toZoneId: minimalProject.zones[1].id,
          bidirectional: true,
          kind: key as never,
        }],
      });
      expect(conns.connections[0].StreamMode).toBe('stream');
    }
  });
});

describe('F-9f9c32b7: finite gridWidth/gridHeight validation in convertWorldPartition', () => {
  it('clamps NaN and undefined dimensions to 1 and emits a warning instead of NaN ExtentCm', () => {
    for (const bad of [Number.NaN, undefined as unknown as number, Number.POSITIVE_INFINITY, 0, -5]) {
      const { hint, fidelity } = convertWorldPartition({
        ...minimalProject,
        map: { ...minimalProject.map, gridWidth: bad, gridHeight: bad },
      });
      expect(Number.isFinite(hint.ExtentCm.WidthCm)).toBe(true);
      expect(Number.isFinite(hint.ExtentCm.DepthCm)).toBe(true);
      expect(hint.ExtentCm.WidthCm).toBe(100);
      expect(hint.ExtentCm.DepthCm).toBe(100);
      expect(hint.CellsX).toBe(1);
      expect(hint.CellsY).toBe(1);
      expect(fidelity.some((f) => f.fieldPath === 'map.gridWidth/gridHeight' && f.severity === 'warning')).toBe(true);
    }
  });
});

describe('F-bb78b067: canonicalize own-property guard and null-prototype validatedFiles', () => {
  const baseMeta = {
    Id: 'p',
    Name: 'P',
    Description: 'd',
    Version: '1.0.0',
    SourceProjectId: 'p',
    TileSizeCm: 100,
    SourceTileSizePx: 32,
    FormatVersion: '1.3.0',
  } as UnrealPackMeta;

  it('canonicalize treats prototype keys in signedFields as null rather than Object.prototype functions', () => {
    expect(canonicalize(baseMeta, ['Id', 'toString', 'constructor'])).toBe(
      '{"Id":"p","toString":null,"constructor":null}',
    );
  });

  it('verifyPackSignature preserves a crafted __proto__ entry as an own property without mutating prototype', () => {
    const digest = 'a'.repeat(64);
    const files: Record<string, string> = Object.create(null);
    files['__proto__'] = digest;
    const signed: UnrealPackMeta = {
      ...baseMeta,
      Signature: signMeta(baseMeta, { files }),
    };
    const res = verifyPackSignature(signed);
    expect(res.valid).toBe(true);
    expect(({} as Record<string, unknown>)['__proto__']).toBe(Object.prototype);
  });
});
