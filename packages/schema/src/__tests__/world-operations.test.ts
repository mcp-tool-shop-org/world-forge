// world-operations.test.ts — F-d6ee5781: Pure transactional revisioned domain operations algebra
import { describe, it, expect } from 'vitest';
import {
  applyWorldOperations,
  computeWorldRevision,
  SCHEMA_VERSION,
} from '../index.js';
import { minimalProject } from './fixtures/minimal.js';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('F-d6ee5781: applyWorldOperations transactional invariants', () => {
  it('enforces expectedRevision and returns REVISION_MISMATCH without mutating input', () => {
    const snapshot = clone(minimalProject);
    const rev = computeWorldRevision(snapshot);

    const mismatch = applyWorldOperations(
      snapshot,
      [{ type: 'update_project_meta', patch: { name: 'Should Not Apply' } }],
      { expectedRevision: 'sha256:' + '0'.repeat(64) },
    );
    expect(mismatch.ok).toBe(false);
    if (mismatch.ok) return;
    expect(mismatch.code).toBe('REVISION_MISMATCH');
    expect(mismatch.actualRevision).toBe(rev);
    expect(snapshot.name).toBe('Minimal Test World');

    const ok = applyWorldOperations(
      snapshot,
      [{ type: 'update_project_meta', patch: { name: 'Updated Chapel' } }],
      { expectedRevision: rev, stampSchemaVersion: true },
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.beforeRevision).toBe(rev);
    expect(ok.afterRevision).not.toBe(rev);
    expect(ok.project.name).toBe('Updated Chapel');
    expect(ok.project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(ok.appliedCount).toBe(1);
    expect(ok.diff.metadataChangedFields).toContain('name');
    expect(snapshot.name).toBe('Minimal Test World');
  });

  it('rolls back entire batch on mid-batch error and on post-batch validation failure unless allowInvalid: true', () => {
    const snapshot = clone(minimalProject);

    // Mid-batch NOT_FOUND rolls back earlier rename
    const midFail = applyWorldOperations(snapshot, [
      { type: 'update_project_meta', patch: { name: 'Mid Edit' } },
      { type: 'remove_zone', zoneId: 'zone-does-not-exist' },
    ]);
    expect(midFail.ok).toBe(false);
    if (!midFail.ok) {
      expect(midFail.code).toBe('NOT_FOUND');
      expect(midFail.opIndex).toBe(1);
    }
    expect(snapshot.name).toBe('Minimal Test World');

    // Removing the only spawn point fails validateProject -> rolled back by default
    const invalidRes = applyWorldOperations(snapshot, [
      { type: 'remove_spawn_point', spawnPointId: 'sp-default' },
    ]);
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.code).toBe('VALIDATION_FAILED');
      expect(invalidRes.validation?.valid).toBe(false);
    }

    // With allowInvalid: true, succeeds and reports validation errors honestly
    const allowedRes = applyWorldOperations(
      snapshot,
      [{ type: 'remove_spawn_point', spawnPointId: 'sp-default' }],
      { allowInvalid: true },
    );
    expect(allowedRes.ok).toBe(true);
    if (allowedRes.ok) {
      expect(allowedRes.project.spawnPoints).toEqual([]);
      expect(allowedRes.validation.valid).toBe(false);
    }
  });

  it('cascades remove_zone across neighbors, exits, connections, districts, and attached records', () => {
    const res = applyWorldOperations(minimalProject, [
      { type: 'remove_zone', zoneId: 'zone-cellar' },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.project.zones.map((z) => z.id)).toEqual(['zone-entrance']);
    expect(res.project.zones[0].neighbors).toEqual([]);
    expect(res.project.zones[0].exits).toEqual([]);
    expect(res.project.connections).toEqual([]);
    expect(res.project.districts[0].zoneIds).toEqual(['zone-entrance']);
    expect(res.project.itemPlacements).toEqual([]);
    expect(res.project.encounterAnchors).toEqual([]);
    expect(res.project.pressureHotspots).toEqual([]);
    expect(res.validation.valid).toBe(true);

    // cascadeAttached: false keeps attached placements (requires allowInvalid: true because dangling refs)
    const noCascade = applyWorldOperations(
      minimalProject,
      [{ type: 'remove_zone', zoneId: 'zone-cellar', cascadeAttached: false }],
      { allowInvalid: true },
    );
    expect(noCascade.ok).toBe(true);
    if (noCascade.ok) {
      expect(noCascade.project.itemPlacements).toHaveLength(1);
      expect(noCascade.validation.valid).toBe(false);
    }
  });

  it('keeps zone.neighbors symmetric across add/update/swap/remove connection operations', () => {
    const res = applyWorldOperations(minimalProject, [
      {
        type: 'add_zone',
        zone: {
          id: 'zone-tower',
          name: 'Bell Tower',
          tags: ['high'],
          description: 'A windy belfry.',
          gridX: 10,
          gridY: 0,
          gridWidth: 6,
          gridHeight: 6,
          neighbors: [],
          exits: [],
          light: 8,
          noise: 3,
          hazards: [],
          interactables: [],
          parentDistrictId: 'district-chapel',
        },
      },
      {
        type: 'add_connection',
        connection: { fromZoneId: 'zone-entrance', toZoneId: 'zone-tower', bidirectional: false, label: 'stairs' },
      },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const entrance = res.project.zones.find((z) => z.id === 'zone-entrance')!;
    const tower = res.project.zones.find((z) => z.id === 'zone-tower')!;
    // One-way connection keeps zone.neighbors symmetric (valid under validateProject)
    expect(entrance.neighbors).not.toContain('zone-tower');
    expect(tower.neighbors).not.toContain('zone-entrance');
    expect(res.project.districts[0].zoneIds).toContain('zone-tower');
    expect(res.validation.valid).toBe(true);

    // Swap one-way connection reverses connection direction while staying valid
    const swapped = applyWorldOperations(res.project, [
      { type: 'swap_connection', fromZoneId: 'zone-entrance', toZoneId: 'zone-tower' },
    ]);
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(
      swapped.project.connections.some((c) => c.fromZoneId === 'zone-tower' && c.toZoneId === 'zone-entrance'),
    ).toBe(true);

    // Upgrade to bidirectional adds both sides symmetrically; remove cleans both sides
    const biAndRemove = applyWorldOperations(swapped.project, [
      { type: 'update_connection', fromZoneId: 'zone-tower', toZoneId: 'zone-entrance', patch: { bidirectional: true } },
    ]);
    expect(biAndRemove.ok).toBe(true);
    if (!biAndRemove.ok) return;
    expect(biAndRemove.project.zones.find((z) => z.id === 'zone-entrance')!.neighbors).toContain('zone-tower');
    expect(biAndRemove.project.zones.find((z) => z.id === 'zone-tower')!.neighbors).toContain('zone-entrance');

    const removed = applyWorldOperations(biAndRemove.project, [
      { type: 'remove_connection', fromZoneId: 'zone-tower', toZoneId: 'zone-entrance' },
    ]);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.project.zones.find((z) => z.id === 'zone-entrance')!.neighbors).not.toContain('zone-tower');
    expect(removed.project.zones.find((z) => z.id === 'zone-tower')!.neighbors).not.toContain('zone-entrance');
  });

  it('supports spawn defaults, district assignment, dialogue node ops + proto defense, and asset cleanup', () => {
    const res = applyWorldOperations(minimalProject, [
      {
        type: 'add_district',
        district: {
          id: 'district-under',
          name: 'Undercroft',
          zoneIds: [],
          tags: ['dark'],
          baseMetrics: { commerce: 10, morale: 20, safety: 20, stability: 30 },
          economyProfile: { supplyCategories: [], scarcityDefaults: {} },
        },
      },
      { type: 'assign_zones_to_district', zoneIds: ['zone-cellar'], districtId: 'district-under' },
      {
        type: 'add_spawn_point',
        spawnPoint: { id: 'sp-cellar', zoneId: 'zone-cellar', gridX: 2, gridY: 12, isDefault: false },
      },
      { type: 'set_default_spawn_point', spawnPointId: 'sp-cellar' },
      {
        type: 'add_dialogue_node',
        dialogueId: 'dlg-keeper',
        node: { id: 'hint', speaker: 'Keeper', text: 'Check the cellar.', nextNodeId: 'end' },
      },
      {
        type: 'update_dialogue_node',
        dialogueId: 'dlg-keeper',
        nodeId: 'explain',
        patch: { nextNodeId: 'hint' },
      },
      {
        type: 'update_dialogue_node',
        dialogueId: 'dlg-keeper',
        nodeId: 'hint',
        patch: { text: 'Beware the cellar.' },
      },
      {
        type: 'add_asset',
        asset: { id: 'bg-hall', kind: 'background', label: 'Hall BG', path: 'art/hall.png', tags: ['chapel'] },
      },
      { type: 'update_zone', zoneId: 'zone-entrance', patch: { backgroundId: 'bg-hall' } },
      { type: 'remove_asset', assetId: 'bg-hall' },
    ]);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.project.zones.find((z) => z.id === 'zone-cellar')!.parentDistrictId).toBe('district-under');
    expect(res.project.districts.find((d) => d.id === 'district-chapel')!.zoneIds).toEqual(['zone-entrance']);
    expect(res.project.districts.find((d) => d.id === 'district-under')!.zoneIds).toEqual(['zone-cellar']);
    expect(res.project.spawnPoints.find((s) => s.id === 'sp-default')!.isDefault).toBe(false);
    expect(res.project.spawnPoints.find((s) => s.id === 'sp-cellar')!.isDefault).toBe(true);
    expect(res.project.dialogues[0].nodes.hint.text).toBe('Beware the cellar.');
    expect(res.project.assets).toEqual([]);
    expect(res.project.zones.find((z) => z.id === 'zone-entrance')!.backgroundId).toBeUndefined();

    // Prototype key rejected on dialogue node ops
    const protoReject = applyWorldOperations(res.project, [
      {
        type: 'add_dialogue_node',
        dialogueId: 'dlg-keeper',
        node: { id: '__proto__', speaker: 'Evil', text: 'Nope' },
      },
    ]);
    expect(protoReject.ok).toBe(false);
    if (!protoReject.ok) {
      expect(protoReject.code).toBe('INVALID_OPERATION');
    }

    // Removing dialogue clears entity reference cleanly
    const delDlg = applyWorldOperations(res.project, [
      { type: 'remove_dialogue', dialogueId: 'dlg-keeper' },
    ]);
    expect(delDlg.ok).toBe(true);
    if (delDlg.ok) {
      expect(delDlg.project.dialogues).toEqual([]);
      expect(delDlg.project.entityPlacements[0].dialogueId).toBeUndefined();
    }
  });
});
