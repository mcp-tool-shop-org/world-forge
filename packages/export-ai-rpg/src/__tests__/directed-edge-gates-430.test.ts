// directed-edge-gates-430.test.ts — End-to-end hydration + traversal proof for
// ad7d3059 (dual-gate dedup & reverse-exit isolation) against live
// @ai-rpg-engine/content-schema@4.3.0 & @ai-rpg-engine/modules@4.3.0.

import { describe, it, expect } from 'vitest';
import {
  applyContentPack,
  type ContentPack as EngineContentPack,
} from '@ai-rpg-engine/content-schema';
import { createStandardChannels } from '@ai-rpg-engine/modules';
import { bootContentPack } from '@ai-rpg-engine/modules/host';
import { createGame } from '@ai-rpg-engine/starter-fantasy';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { exportToEngine } from '../export.js';
import { importFromContentPack } from '../import.js';
import { vocabularyCoverageProject } from './fixtures/vocabulary-coverage.js';

function makeDualGateProject(reverseExitKind: 'always' | 'omitted' | 'none'): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: `dual-gate-${reverseExitKind}`,
    name: `Dual Gate (${reverseExitKind})`,
    zones: [
      {
        id: 'zone-yard',
        name: 'Surface Yard',
        tags: ['safe'],
        description: 'Starting yard.',
        gridX: 0,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-vault'],
        exits: [
          { targetZoneId: 'zone-vault', label: 'Vault stair', condition: 'item:rope' },
        ],
        light: 7,
        noise: 1,
        hazards: [],
        interactables: [],
      },
      {
        id: 'zone-vault',
        name: 'Undervault',
        tags: [],
        description: 'Lower vault.',
        gridX: 5,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-yard'],
        exits:
          reverseExitKind === 'always'
            ? [{ targetZoneId: 'zone-yard', label: 'Stair up', condition: 'always' }]
            : reverseExitKind === 'omitted'
              ? [{ targetZoneId: 'zone-yard', label: 'Stair up' }]
              : [],
        light: 3,
        noise: 1,
        hazards: [],
        interactables: [],
      },
    ],
    connections: [
      {
        fromZoneId: 'zone-yard',
        toZoneId: 'zone-vault',
        kind: 'stairs',
        bidirectional: true,
        label: 'Vault stair',
        condition: 'item:rope',
      },
    ],
    spawnPoints: [
      { id: 'sp-yard', zoneId: 'zone-yard', gridX: 1, gridY: 1, isDefault: true },
    ],
    playerTemplate: {
      name: 'Delver',
      baseStats: { vigor: 4, instinct: 4, will: 4 },
      baseResources: { hp: 20 },
      startingInventory: [],
      startingEquipment: {},
      spawnPointId: 'sp-yard',
      tags: ['player'],
      custom: {},
    },
    entityPlacements: [
      {
        entityId: 'npc-guide',
        name: 'Guide',
        zoneId: 'zone-yard',
        role: 'npc',
        gridX: 2,
        gridY: 2,
      },
    ],
    itemPlacements: [
      {
        itemId: 'rope',
        name: 'Climbing Rope',
        zoneId: 'zone-yard',
        container: 'npc-guide',
        hidden: false,
        slot: 'tool',
        rarity: 'common',
      },
    ],
  };
}

describe('ad7d3059 — dual-gate export dedup and reverse-exit isolation on live @ai-rpg-engine@4.3.0', () => {
  it('vocabulary-coverage hydrates forward edgeGates once and never leaks has-item:rope onto the open reverse exit', () => {
    const exported = exportToEngine(vocabularyCoverageProject);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    // Connections still carry compiled condition for lossless round-trip import
    expect(exported.contentPack.connections[0].condition).toEqual({
      type: 'has-item',
      params: { id: 'rope' },
    });
    const roundTripped = importFromContentPack(exported.contentPack);
    expect(roundTripped.success).toBe(true);
    if (roundTripped.success) {
      expect(roundTripped.project.connections[0].condition).toBe('item:rope');
    }

    // Boot via live bootContentPack
    const booted = bootContentPack(
      exported.contentPack as unknown as EngineContentPack,
      { manifest: exported.manifest, seed: 42 },
    );
    try {
      expect(booted.ok, JSON.stringify(booted.errors)).toBe(true);

      const yard = booted.engine.store.state.zones['zone-surface-yard'];
      const vault = booted.engine.store.state.zones['zone-under-vault'];

      // Forward edge: deduplicated to exactly 1 has-item:rope condition (no duplicate!)
      expect(yard.edgeGates?.['zone-under-vault']?.conditions).toEqual([
        { type: 'has-item', params: { id: 'rope' } },
      ]);

      // Forward vault -> sky gantry: deduplicated to exactly 1 party-level condition
      expect(vault.edgeGates?.['zone-sky-gantry']?.conditions).toEqual([
        { type: 'party-level', params: { op: '>=', value: 10 } },
      ]);

      // Reverse exit vault -> yard: keeps only 'always', NEVER leaks has-item:rope
      const reverseConditions = vault.edgeGates?.['zone-surface-yard']?.conditions ?? [];
      expect(reverseConditions.some((c) => c.type === 'has-item')).toBe(false);
      expect(reverseConditions).toEqual([{ type: 'always', params: {} }]);
    } finally {
      booted.dispose();
    }
  });

  it.each(['always', 'omitted'] as const)(
    'live traversal with explicit %s reverse exit: refuses unmet forward move, admits with rope, and allows free return without rope',
    (reverseExitKind) => {
      const project = makeDualGateProject(reverseExitKind);
      const exported = exportToEngine(project);
      expect(exported.success).toBe(true);
      if (!exported.success) throw new Error('export failed');

      // 1. Verify applyContentPack directly
      const rawEngine = createGame(71);
      const intake = applyContentPack(
        rawEngine,
        exported.contentPack as unknown as EngineContentPack,
        { channels: createStandardChannels() },
      );
      expect(intake.ok, JSON.stringify(intake.errors)).toBe(true);
      expect(rawEngine.store.state.zones['zone-yard'].edgeGates?.['zone-vault']?.conditions).toEqual([
        { type: 'has-item', params: { id: 'rope' } },
      ]);
      const rawReverseConds =
        rawEngine.store.state.zones['zone-vault'].edgeGates?.['zone-yard']?.conditions ?? [];
      expect(rawReverseConds.some((c) => c.type === 'has-item')).toBe(false);

      // 2. Verify bootContentPack + live move verb traversal
      const booted = bootContentPack(
        exported.contentPack as unknown as EngineContentPack,
        { manifest: exported.manifest, seed: 42 },
      );
      try {
        expect(booted.ok, JSON.stringify(booted.errors)).toBe(true);
        const engine = booted.engine;
        const player = engine.store.state.entities[booted.playerId];
        expect(engine.world.locationId).toBe('zone-yard');

        // Forward without rope -> refused
        const blocked = engine.submitAction('move', { targetIds: ['zone-vault'] });
        expect(blocked.some((e) => e.type === 'world.zone.gate.refused')).toBe(true);
        expect(engine.world.locationId).toBe('zone-yard');

        // Grant rope -> forward succeeds
        player.inventory = ['rope'];
        const entered = engine.submitAction('move', { targetIds: ['zone-vault'] });
        expect(entered.some((e) => e.type === 'world.zone.entered')).toBe(true);
        expect(engine.world.locationId).toBe('zone-vault');

        // Strip rope -> reverse exit is STILL freely traversable (not a two-way trap!)
        player.inventory = [];
        const returned = engine.submitAction('move', { targetIds: ['zone-yard'] });
        expect(returned.some((e) => e.type === 'world.zone.gate.refused')).toBe(false);
        expect(returned.some((e) => e.type === 'world.zone.entered')).toBe(true);
        expect(engine.world.locationId).toBe('zone-yard');
      } finally {
        booted.dispose();
      }
    },
  );

  it('control: bidirectional connection WITHOUT an explicit reverse exit still gates both directions', () => {
    const project = makeDualGateProject('none');
    const exported = exportToEngine(project);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    const booted = bootContentPack(
      exported.contentPack as unknown as EngineContentPack,
      { manifest: exported.manifest, seed: 42 },
    );
    try {
      expect(booted.ok, JSON.stringify(booted.errors)).toBe(true);
      const yard = booted.engine.store.state.zones['zone-yard'];
      const vault = booted.engine.store.state.zones['zone-vault'];
      expect(yard.edgeGates?.['zone-vault']?.conditions).toEqual([
        { type: 'has-item', params: { id: 'rope' } },
      ]);
      expect(vault.edgeGates?.['zone-yard']?.conditions).toEqual([
        { type: 'has-item', params: { id: 'rope' } },
      ]);
    } finally {
      booted.dispose();
    }
  });
});
