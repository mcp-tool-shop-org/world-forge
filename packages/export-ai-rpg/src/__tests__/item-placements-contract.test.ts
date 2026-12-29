// item-placements-contract.test.ts — item placement export & engine intake tests.
//
// Proves:
//   - A placement whose `container` names an exported entity writes to
//     `ContentPack.itemPlacements` with `entityId` set to that entity's id,
//     and the engine's intake counts `applied.itemPlacements` + equips it.
//   - A hidden entity placement emits an `approximated` fidelity entry noting
//     that the engine gives the item at boot and does not read `spawnCondition`.
//   - A zone-loose placement (or container naming no exported entity) is omitted
//     from `ContentPack.itemPlacements` and reported in `fidelity` as dropped
//     with reason `engine-has-no-zone-items`, citing `gate.ts:91-110`.

import { describe, it, expect } from 'vitest';
import {
  applyContentPack,
  type ContentPack as EngineContentPack,
} from '@ai-rpg-engine/content-schema';
import {
  createStandardChannels,
  getWorldSpawnsState,
  runWorldSpawnStep,
} from '@ai-rpg-engine/modules';
import { bootContentPack } from '@ai-rpg-engine/modules/host';
import { createGame } from '@ai-rpg-engine/starter-fantasy';
import type { WorldProject } from '@world-forge/schema';
import { chapelExportableProject } from '../../../schema/src/__tests__/fixtures/chapel-exportable.js';
import { engineMinimalProject } from './fixtures/engine-fixtures.js';
import { exportToEngine } from '../export.js';

describe('itemPlacements container-entity vs zone-loose filtering', () => {
  it('container-entity placement sets entityId, arrives on that entity, and intake.applied.itemPlacements counts it', () => {
    const project: WorldProject = {
      ...engineMinimalProject,
      encounterAnchors: [],
      itemPlacements: [
        {
          itemId: 'item-torch',
          name: 'Keeper Torch',
          zoneId: 'zone-entrance',
          container: 'npc-keeper',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
        },
      ],
    };

    const exported = exportToEngine(project);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    expect(exported.contentPack.itemPlacements).toHaveLength(1);
    expect(exported.contentPack.itemPlacements[0].entityId).toBe('npc-keeper');
    expect(exported.contentPack.itemPlacements[0].itemId).toBe('item-torch');
    expect(
      exported.fidelity.entries.filter((f) => f.reason === 'engine-has-no-zone-items'),
    ).toEqual([]);

    const engine = createGame(71);
    const intake = applyContentPack(
      engine,
      exported.contentPack as unknown as EngineContentPack,
      { channels: createStandardChannels() },
    );

    expect(intake.ok, JSON.stringify(intake.errors, null, 2)).toBe(true);
    expect(intake.applied.itemPlacements).toBe(1);
    expect(engine.store.state.entities['npc-keeper']?.inventory).toContain('item-torch');
  });

  it('zone-loose and non-entity-container placements are absent from pack and listed in fidelity with engine-has-no-zone-items citing gate.ts:91-110', () => {
    const project: WorldProject = {
      ...engineMinimalProject,
      encounterAnchors: [],
      itemPlacements: [
        {
          itemId: 'item-torch',
          name: 'Floor Torch',
          zoneId: 'zone-cellar',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
        },
        {
          itemId: 'item-rope',
          name: 'Crate Rope',
          zoneId: 'zone-cellar',
          container: 'wooden-crate',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
        },
      ],
    };

    const exported = exportToEngine(project);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    expect(exported.contentPack.itemPlacements).toEqual([]);

    const drops = exported.fidelity.entries.filter(
      (f) => f.reason === 'engine-has-no-zone-items',
    );
    expect(drops).toHaveLength(2);
    for (const drop of drops) {
      expect(drop.level).toBe('dropped');
      expect(drop.domain).toBe('items');
      expect(drop.message).toContain('gate.ts:91-110');
    }
    expect(drops.map((d) => d.entityId)).toEqual(['item-torch', 'item-rope']);
  });

  it('6015fe44: hidden placement written onto an entity omits synthetic never, stages once, and grants once on reveal', () => {
    const project: WorldProject = {
      ...engineMinimalProject,
      encounterAnchors: [],
      itemPlacements: [
        {
          itemId: 'item-torch',
          name: 'Secret Torch',
          zoneId: 'zone-cellar',
          container: 'npc-keeper',
          hidden: true,
          slot: 'tool',
          rarity: 'common',
        },
      ],
    };

    const exported = exportToEngine(project);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    expect(exported.contentPack.itemPlacements).toHaveLength(1);
    expect(exported.contentPack.itemPlacements[0].entityId).toBe('npc-keeper');
    expect(exported.contentPack.itemPlacements[0].hidden).toBe(true);
    expect(exported.contentPack.itemPlacements[0].spawnCondition).toBeUndefined();

    const hiddenDeferred = exported.fidelity.entries.find(
      (f) => f.reason === 'hidden-item-placement-deferred-spawn',
    );
    expect(hiddenDeferred).toBeDefined();
    expect(hiddenDeferred!.domain).toBe('items');
    expect(hiddenDeferred!.level).toBe('lossless');
    expect(hiddenDeferred!.entityId).toBe('item-torch');
    expect(hiddenDeferred!.fieldPath).toBe('hidden');

    // applyContentPack-only path stages exactly 1 pending item (not eagerly granted at boot)
    const engine = createGame(71);
    const intake = applyContentPack(
      engine,
      exported.contentPack as unknown as EngineContentPack,
      { channels: createStandardChannels() },
    );
    expect(intake.ok, JSON.stringify(intake.errors, null, 2)).toBe(true);
    expect(intake.applied.itemPlacements).toBe(1);
    const staged = getWorldSpawnsState(engine.store.state);
    expect(staged?.pendingItems).toHaveLength(1);
    expect(staged?.pendingItems[0].itemId).toBe('item-torch');
    expect(staged?.pendingItems[0].revealed).toBe(false);
    expect(engine.store.state.entities['npc-keeper']?.inventory ?? []).not.toContain('item-torch');

    // Entering zone-cellar reveals item-torch and grants it ONCE
    const step = runWorldSpawnStep(engine, { enteredZoneId: 'zone-cellar' });
    expect(step.revealedItems).toHaveLength(1);
    expect(staged?.pendingItems[0].revealed).toBe(true);
    const copies = (engine.store.state.entities['npc-keeper']?.inventory ?? []).filter((id) => id === 'item-torch');
    expect(copies).toEqual(['item-torch']);
  });

  it('6015fe44: chapelExportableProject with hidden item-secret-relic boots via bootContentPack, stages once, and grants once on reveal', () => {
    const targetEntity = chapelExportableProject.entityPlacements[0];
    const hiddenZoneId = chapelExportableProject.zones.find((z) => z.id !== chapelExportableProject.spawnPoints[0]?.zoneId)?.id
      ?? targetEntity.zoneId;
    const projectWithSecret: WorldProject = {
      ...chapelExportableProject,
      itemPlacements: [
        ...chapelExportableProject.itemPlacements,
        {
          itemId: 'item-secret-relic',
          name: 'Secret Relic',
          description: 'A relic concealed in the chapel.',
          zoneId: hiddenZoneId,
          container: targetEntity.entityId,
          hidden: true,
          slot: 'trinket',
          rarity: 'rare',
        },
      ],
    };

    const exported = exportToEngine(projectWithSecret);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    const relicPlacement = exported.contentPack.itemPlacements.find((ip) => ip.itemId === 'item-secret-relic');
    expect(relicPlacement).toBeDefined();
    expect(relicPlacement!.hidden).toBe(true);
    expect(relicPlacement!.spawnCondition).toBeUndefined();

    const booted = bootContentPack(
      exported.contentPack as unknown as EngineContentPack,
      { manifest: exported.manifest, seed: 42 },
    );
    try {
      expect(booted.ok, JSON.stringify(booted.errors)).toBe(true);
      const spawns = getWorldSpawnsState(booted.engine.store.state);
      expect(spawns).toBeDefined();
      const pendingRelics = (spawns?.pendingItems ?? []).filter((r) => r.itemId === 'item-secret-relic');
      expect(pendingRelics).toHaveLength(1);
      expect(pendingRelics[0].revealed).toBe(false);

      // Reveal by running spawn step in the hidden item's zone
      const revealStep = runWorldSpawnStep(booted.engine, {
        enteredZoneId: hiddenZoneId,
        actorId: booted.playerId,
      });
      expect(revealStep.revealedItems.map((r) => r.itemId)).toEqual(['item-secret-relic']);
      expect(pendingRelics[0].revealed).toBe(true);

      // Subsequent spawn step is a no-op (never grants a second copy)
      const secondStep = runWorldSpawnStep(booted.engine, {
        enteredZoneId: hiddenZoneId,
        actorId: booted.playerId,
      });
      expect(secondStep.revealedItems).toEqual([]);

      const targetInv = booted.engine.store.state.entities[targetEntity.entityId]?.inventory ?? [];
      expect(targetInv.filter((id) => id === 'item-secret-relic')).toEqual(['item-secret-relic']);
    } finally {
      booted.dispose();
    }
  });
});
