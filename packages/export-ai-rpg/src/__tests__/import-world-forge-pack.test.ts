/**
 * import-world-forge-pack.test.ts — Storyboard OS `world-forge-pack` v1.1.0 importer tests (7e9f9c84).
 *
 * Uses realistic `world-forge-pack` v1.1.0 payloads matching the exact output of
 * `compileHandoffToWorldForgePack` in `storyboard-os/packages/rpg-storyboard-domain/src/worldForge.ts`.
 */

import { describe, it, expect } from 'vitest';
import { validateProject, WORLD_PROJECT_REQUIRED_ARRAY_FIELDS } from '@world-forge/schema';
import { detectImportFormat, importProject } from '../import.js';
import { exportToEngine, listAiRpgEncounterBlockers } from '../index.js';
import type { WorldForgePackV1_1 } from '../import-world-forge-pack.js';

/** Matches `compileHandoffToWorldForgePack` quest handoff output from Storyboard OS. */
function makeQuestPack(): WorldForgePackV1_1 {
  return {
    format: 'world-forge-pack',
    version: 1,
    schemaVersion: '1.1.0',
    projectId: 'q-spatial',
    canonicalBoardDigest: '1a2b3c4d5e6f7890',
    source: {
      kind: 'quest',
      schema: 'https://storyboard-os.dev/schemas/quest-handoff.v1.json',
      id: 'q-spatial',
      title: 'Spatial Binding Test',
      formatVersion: 1,
    },
    quest: {
      id: 'q-spatial',
      title: 'Spatial Binding Test',
      description: 'Upper chapel down to flooded crypt vault and wilderness exit.',
      beatOrder: ['hook-chapel', 'parley-enc', 'boss-enc', 'npc-epilogue'],
    },
    nodes: {
      'hook-chapel': {
        id: 'hook-chapel',
        type: 'hook',
        title: 'Chapel Threshold',
        summary: 'Upper balcony overlooking the flooded archive.',
        entry: ['quest_started == true'],
        exit: [],
        state: ['chapel_entered = true'],
        assets: ['zone:chapel-threshold', 'item:iron_seal'],
        tests: [],
        checklist: [],
        branches: [{ type: 'sequence', toId: 'parley-enc', label: 'Present Iron Seal' }],
      },
      'parley-enc': {
        id: 'parley-enc',
        type: 'encounter',
        title: 'Negotiate with Warden',
        summary: 'Parley at the crypt vault gate to avoid bloodshed.',
        entry: ['item:iron_seal', 'chapel_entered == true'],
        exit: [],
        state: ['warden_persuaded = true'],
        assets: [],
        tests: [],
        checklist: [],
        branches: [
          { type: 'fallback', toId: 'boss-enc', label: 'Talks collapse' },
          { type: 'consequence', toId: 'npc-epilogue', label: 'Peaceful exit' },
        ],
      },
    },
    combat: {
      'boss-enc': {
        beatId: 'boss-enc',
        anticipation: 'Raise halberd',
        hit: 'Arcing strike',
        ability: { resourceId: 'res://abilities/judgment.tres', ap: 4 },
      },
    },
    zones: [
      {
        zoneId: 'zone-chapel-threshold',
        label: 'chapel-threshold',
        mode: 'interior',
        sourceFrameIds: ['hook-chapel'],
        gridBounds: { x: 0, y: 0, width: 16, height: 12 },
        spatial25D: { stratumZIndex: 1, elevationMeters: 4, parallaxFactor: 1.12 },
        entityPlacements: [
          {
            placementId: 'spawn-q-spatial',
            entityKind: 'player_spawn',
            templateId: 'tpl-player-default',
            sourceFrameId: 'hook-chapel',
            localTile: { x: 2, y: 2 },
          },
          {
            placementId: 'place-hook-chapel-sister-maren',
            entityKind: 'npc',
            templateId: 'tpl-npc-sister-maren',
            sourceFrameId: 'hook-chapel',
            localTile: { x: 4, y: 4 },
          },
          {
            placementId: 'place-hook-chapel-relic-merchant',
            entityKind: 'merchant',
            templateId: 'tpl-npc-relic-merchant',
            sourceFrameId: 'hook-chapel',
            localTile: { x: 6, y: 4 },
          },
          {
            placementId: 'place-hook-chapel-item-iron-seal',
            entityKind: 'item',
            templateId: 'tpl-item-iron-seal',
            sourceFrameId: 'hook-chapel',
            localTile: { x: 3, y: 7 },
          },
        ],
      },
      {
        zoneId: 'zone-flooded-crypt-vault',
        label: 'Flooded Crypt Vault',
        mode: 'dungeon',
        sourceFrameIds: ['parley-enc', 'boss-enc'],
        gridBounds: { x: 20, y: 0, width: 16, height: 12 },
        spatial25D: { stratumZIndex: -1, elevationMeters: -4, parallaxFactor: 0.88 },
        entityPlacements: [
          {
            placementId: 'place-parley-enc-vault-warden',
            entityKind: 'npc',
            templateId: 'tpl-npc-vault-warden',
            sourceFrameId: 'parley-enc',
            localTile: { x: 4, y: 4 },
          },
          {
            placementId: 'place-enc-boss-enc-1',
            entityKind: 'enemy',
            templateId: 'tpl-enemy-boss-enc',
            sourceFrameId: 'boss-enc',
            localTile: { x: 8, y: 5 },
          },
        ],
      },
      {
        zoneId: 'zone-forest-ridge-trail',
        label: 'Forest Ridge Trail',
        mode: 'wilderness',
        sourceFrameIds: ['npc-epilogue'],
        gridBounds: { x: 40, y: 0, width: 16, height: 12 },
        spatial25D: { stratumZIndex: 0, elevationMeters: 0, parallaxFactor: 1.0 },
        entityPlacements: [
          {
            placementId: 'place-npc-epilogue-sister-maren',
            entityKind: 'npc',
            templateId: 'tpl-npc-sister-maren',
            sourceFrameId: 'npc-epilogue',
            localTile: { x: 4, y: 4 },
          },
        ],
      },
    ],
    triggers: [
      {
        triggerId: 'trg-hook-chapel',
        zoneId: 'zone-chapel-threshold',
        sourceFrameId: 'hook-chapel',
        triggerKind: 'item_pickup',
        conditionExpr: 'quest_started == true',
        requiredFlags: ['quest_started'],
        emitsFlags: ['chapel_entered'],
        activatesQuestStageId: 'parley-enc',
        repeatable: false,
      },
    ],
    encounters: [
      {
        encounterId: 'enc-parley-enc',
        zoneId: 'zone-flooded-crypt-vault',
        sourceFrameId: 'parley-enc',
        encounterType: 'social',
        difficultyTier: 'trivial',
        participantTemplateIds: ['tpl-enemy-vault-warden'],
        victoryEmitsFlags: ['warden_persuaded'],
        defeatFallbackZoneId: 'zone-flooded-crypt-vault',
      },
      {
        encounterId: 'enc-boss-enc',
        zoneId: 'zone-flooded-crypt-vault',
        sourceFrameId: 'boss-enc',
        encounterType: 'boss',
        difficultyTier: 'boss',
        participantTemplateIds: ['tpl-enemy-boss-enc'],
        victoryEmitsFlags: ['archon_defeated'],
      },
    ],
    gates: [
      {
        gateId: 'gate-hook-chapel-parley-enc-1',
        sourceFrameId: 'hook-chapel',
        sourceConnectionId: 'hook-chapel->parley-enc:sequence',
        fromZoneId: 'zone-chapel-threshold',
        toZoneId: 'zone-flooded-crypt-vault',
        gateKind: 'key_item',
        guardExpr: 'item:iron_seal && chapel_entered == true',
        requiredFlags: ['item:iron_seal', 'chapel_entered'],
        requiredItemIds: ['item-iron-seal'],
        unlockHint: 'Present Iron Seal',
        bidirectional: true,
      },
      {
        gateId: 'gate-parley-enc-boss-enc-1',
        sourceFrameId: 'parley-enc',
        sourceConnectionId: 'parley-enc->boss-enc:fallback',
        fromZoneId: 'zone-flooded-crypt-vault',
        toZoneId: 'zone-flooded-crypt-vault',
        gateKind: 'flag_lock',
        guardExpr: 'warden_persuaded == false',
        requiredFlags: ['warden_persuaded'],
        requiredItemIds: [],
        unlockHint: 'Talks collapse',
        bidirectional: false,
      },
      {
        gateId: 'gate-parley-enc-npc-epilogue-2',
        sourceFrameId: 'parley-enc',
        sourceConnectionId: 'parley-enc->npc-epilogue:consequence',
        fromZoneId: 'zone-flooded-crypt-vault',
        toZoneId: 'zone-forest-ridge-trail',
        gateKind: 'stratum_link',
        guardExpr: 'Peaceful exit',
        requiredFlags: [],
        requiredItemIds: [],
        unlockHint: 'Peaceful exit',
        bidirectional: false,
      },
    ],
    playerStart: {
      zoneId: 'zone-chapel-threshold',
      templateId: 'tpl-player-default',
    },
    traceability: {
      'hook-chapel': {
        zoneIds: ['zone-chapel-threshold'],
        triggerIds: ['trg-hook-chapel'],
        encounterIds: [],
        gateIds: ['gate-hook-chapel-parley-enc-1'],
      },
    },
    advisories: [
      {
        code: 'ENCOUNTER_TRANSLATED_FOR_ENGINE',
        frameId: 'parley-enc',
        message: 'Encounter "Negotiate with Warden" (social) translated.',
      },
    ],
  };
}

/** Matches `compileHandoffToWorldForgePack` project handoff output from Storyboard OS. */
function makeProjectPack(): WorldForgePackV1_1 {
  return {
    format: 'world-forge-pack',
    version: 1,
    schemaVersion: '1.1.0',
    projectId: 'proj-saltglass',
    canonicalBoardDigest: 'abcdef0123456789',
    source: {
      kind: 'project',
      schema: 'https://storyboard-os.dev/schemas/project-handoff.v1.json',
      id: 'proj-saltglass',
      title: 'Saltglass Docks',
      formatVersion: 1,
      projectId: 'proj-saltglass',
      storyboardId: 'sb-act1',
    },
    quest: {
      id: 'sb-act1',
      title: 'Saltglass Docks',
      beatOrder: ['b1'],
    },
    nodes: {
      b1: { id: 'b1', type: 'scene', title: 'Dockside', summary: 'Harbor market' },
    },
    combat: {},
    zones: [
      {
        zoneId: 'zone-dockside',
        label: 'Dockside',
        mode: 'district',
        sourceFrameIds: ['b1'],
        gridBounds: { x: 0, y: 0, width: 16, height: 12 },
        spatial25D: { stratumZIndex: 0, elevationMeters: 0, parallaxFactor: 1.0 },
        entityPlacements: [],
      },
    ],
    triggers: [],
    encounters: [],
    gates: [],
    playerStart: {
      zoneId: 'zone-dockside',
      templateId: 'tpl-dockhand',
    },
    traceability: {},
    advisories: [],
  };
}

describe('world-forge-pack v1.1.0 importer (7e9f9c84)', () => {
  it('detectImportFormat recognizes valid world-forge-pack payloads and rejects malformed ones', () => {
    expect(detectImportFormat(makeQuestPack())).toBe('world-forge-pack');
    expect(detectImportFormat(makeProjectPack())).toBe('world-forge-pack');

    expect(detectImportFormat({ format: 'world-forge-pack' })).toBeNull();
    expect(detectImportFormat({ format: 'world-forge-pack', version: 1, zones: [] })).toBeNull();
    expect(detectImportFormat({ ...makeQuestPack(), zones: 'not-an-array' })).toBeNull();
    expect(detectImportFormat({ ...makeQuestPack(), playerStart: null })).toBeNull();
  });

  it('converts a full quest handoff pack into a schema-valid WorldProject with FidelityReport', () => {
    const res = importProject(makeQuestPack());
    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(res.format).toBe('world-forge-pack');
    expect(res.isValid).toBe(true);
    expect(res.validationErrors).toEqual([]);
    expect(res.lossless).toBe(false);

    const { project } = res;
    expect(validateProject(project).valid).toBe(true);
    for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
      expect(Array.isArray(project[field]), field).toBe(true);
    }

    // Project identity, mode, and map bounding box derived from zones[].gridBounds
    expect(project.id).toBe('q-spatial');
    expect(project.name).toBe('Spatial Binding Test');
    expect(project.map.gridWidth).toBe(56); // 40 + 16
    expect(project.map.gridHeight).toBe(12); // 0 + 12
    expect(project.mode).toBe('interior'); // tied 1-1-1, broken by playerStart zone mode

    // Zones + strata
    expect(project.zones.map((z) => z.id)).toEqual([
      'zone-chapel-threshold',
      'zone-flooded-crypt-vault',
      'zone-forest-ridge-trail',
    ]);
    expect(project.zones[0].elevation).toBe(4);
    expect(project.zones[1].elevation).toBe(-4);
    expect(project.strata?.map((s) => s.order)).toEqual([-1, 0, 1]);
    expect(project.zones[0].stratumId).toBe('stratum-upper-1');
    expect(project.zones[1].stratumId).toBe('stratum-lower-1');
    expect(project.zones[2].stratumId).toBe('stratum-surface');

    // Flattened entityPlacements, itemPlacements, spawnPoints, and playerTemplate
    expect(project.entityPlacements.map((e) => [e.entityId, e.role, e.gridX, e.gridY])).toEqual([
      ['place-hook-chapel-sister-maren', 'npc', 4, 4],
      ['place-hook-chapel-relic-merchant', 'merchant', 6, 4],
      ['place-parley-enc-vault-warden', 'npc', 24, 4],
      ['place-enc-boss-enc-1', 'enemy', 28, 5],
      ['place-npc-epilogue-sister-maren', 'npc', 44, 4],
    ]);
    expect(project.itemPlacements).toHaveLength(1);
    expect(project.itemPlacements[0]).toMatchObject({
      itemId: 'place-hook-chapel-item-iron-seal',
      zoneId: 'zone-chapel-threshold',
      gridX: 3,
      gridY: 7,
      hidden: false,
    });
    expect(project.spawnPoints).toEqual([
      {
        id: 'spawn-q-spatial',
        zoneId: 'zone-chapel-threshold',
        gridX: 2,
        gridY: 2,
        isDefault: true,
      },
    ]);
    expect(project.playerTemplate?.spawnPointId).toBe('spawn-q-spatial');
    expect(project.playerTemplate?.name).toBe('tpl-player-default');

    // Encounters -> encounterAnchors
    expect(project.encounterAnchors.map((e) => [e.id, e.zoneId, e.encounterType])).toEqual([
      ['enc-parley-enc', 'zone-flooded-crypt-vault', 'social'],
      ['enc-boss-enc', 'zone-flooded-crypt-vault', 'boss'],
    ]);

    // Gates -> connections, Zone.entryGate, symmetric neighbors, stratumLinks
    expect(project.connections).toHaveLength(2); // self-zone gate excluded from connections
    expect(project.connections[0]).toMatchObject({
      fromZoneId: 'zone-chapel-threshold',
      toZoneId: 'zone-flooded-crypt-vault',
      kind: 'door',
      bidirectional: true,
      condition: 'item:item-iron-seal',
    });
    expect(project.connections[1]).toMatchObject({
      fromZoneId: 'zone-flooded-crypt-vault',
      toZoneId: 'zone-forest-ridge-trail',
      kind: 'stairs',
      bidirectional: false,
    });
    const crypt = project.zones.find((z) => z.id === 'zone-flooded-crypt-vault')!;
    expect(crypt.entryGate?.mode).toBe('hard');
    expect(crypt.entryGate?.conditions).toEqual(
      expect.arrayContaining(['item:item-iron-seal', 'flag:chapel_entered']),
    );
    expect(crypt.entryGate?.conditions).not.toContain('flag:warden_persuaded');
    expect(
      res.fidelityReport.entries.some(
        (e) =>
          e.level === 'dropped' &&
          e.reason === 'world-forge-pack-self-loop-gate-skipped' &&
          e.entityId === 'gate-parley-enc-boss-enc-1',
      ),
    ).toBe(true);
    expect(project.stratumLinks).toHaveLength(2);
    expect(project.stratumLinks![0]).toMatchObject({
      fromStratumId: 'stratum-upper-1',
      toStratumId: 'stratum-lower-1',
    });

    // Fidelity report records all 6 dropped narrative-only fields
    const droppedPaths = res.fidelityReport.entries
      .filter((e) => e.level === 'dropped')
      .map((e) => e.fieldPath);
    expect(droppedPaths).toEqual(
      expect.arrayContaining(['quest', 'nodes', 'combat', 'triggers', 'traceability', 'advisories']),
    );
  });

  it('converts a project handoff pack and synthesizes default spawn when player_spawn placement is absent', () => {
    const res = importProject(makeProjectPack());
    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(res.format).toBe('world-forge-pack');
    expect(res.isValid).toBe(true);
    expect(res.project.mode).toBe('district');
    expect(res.project.spawnPoints).toHaveLength(1);
    expect(res.project.spawnPoints[0].isDefault).toBe(true);
    expect(res.project.spawnPoints[0].zoneId).toBe('zone-dockside');
    expect(res.project.playerTemplate?.name).toBe('tpl-dockhand');
    expect(res.project.playerTemplate?.spawnPointId).toBe(res.project.spawnPoints[0].id);
  });

  it('accepts newer minor schema versions (1.2.0) with a warning and rejects incompatible major versions (2.0.0)', () => {
    const minorAhead = importProject({ ...makeProjectPack(), schemaVersion: '1.2.0' });
    expect(minorAhead.success).toBe(true);
    if (minorAhead.success) {
      expect(minorAhead.fidelityReport.entries.some((e) => e.reason === 'world-forge-pack-minor-ahead')).toBe(true);
    }

    const majorBump = importProject({ ...makeProjectPack(), schemaVersion: '2.0.0' });
    expect(majorBump.success).toBe(false);
    if (!majorBump.success) {
      expect(majorBump.message).toMatch(/major schemaVersion '2\.0\.0'/i);
      expect(majorBump.message).not.toContain('ContentPack');
    }

    const versionBump = importProject({ ...makeProjectPack(), version: 2 });
    expect(versionBump.success).toBe(false);
    if (!versionBump.success) {
      expect(versionBump.message).toMatch(/Unsupported world-forge-pack version 2/i);
    }

    const truncatedV2 = importProject({ format: 'world-forge-pack', version: 2, schemaVersion: '2.0.0' });
    expect(truncatedV2.success).toBe(false);
    if (!truncatedV2.success) {
      expect(truncatedV2.message).toMatch(/Unsupported world-forge-pack version 2/i);
      expect(truncatedV2.message).not.toContain('ContentPack');
    }
  });

  it('fails closed with structured ImportError on malformed or truncated world-forge-pack inputs', () => {
    const cases: unknown[] = [
      { format: 'world-forge-pack' },
      { ...makeProjectPack(), zones: [] },
      { ...makeProjectPack(), playerStart: { zoneId: 'zone-missing', templateId: 'hero' } },
      {
        ...makeProjectPack(),
        zones: [{ zoneId: 'z1', gridBounds: { x: 0, y: 0, width: -5, height: 10 } }],
        playerStart: { zoneId: 'z1' },
      },
      {
        ...makeProjectPack(),
        zones: [{
          zoneId: 'zone-dockside',
          gridBounds: { x: 0, y: 0, width: 10, height: 10 },
          entityPlacements: [{
            placementId: 'p1',
            entityKind: 'unknown_kind',
            templateId: 'tpl-1',
            localTile: { x: 1, y: 1 },
          }],
        }],
      },
      {
        ...makeProjectPack(),
        encounters: [{ encounterId: 'e1', zoneId: 'zone-missing', encounterType: 'combat' }],
      },
      {
        ...makeProjectPack(),
        gates: [{ gateId: 'g1', fromZoneId: 'zone-dockside', toZoneId: 'zone-missing' }],
      },
    ];

    for (const payload of cases) {
      const res = importProject(payload);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.message.length).toBeGreaterThan(0);
        expect(res.errors.length).toBeGreaterThan(0);
        expect(res.message).not.toContain('Near-miss ContentPack');
      }
    }
  });

  it('imports all six Storyboard OS encounter types without blocking AI RPG export (8dc59cc6)', () => {
    const allTypes = ['combat', 'boss', 'ambush', 'social', 'puzzle', 'hazard'] as const;
    const pack: WorldForgePackV1_1 = {
      ...makeProjectPack(),
      encounters: allTypes.map((encounterType) => ({
        encounterId: `enc-${encounterType}`,
        zoneId: 'zone-dockside',
        encounterType,
        difficultyTier: encounterType === 'boss' ? 'boss' : 'standard',
        participantTemplateIds: [],
        victoryEmitsFlags: [],
      })),
    };

    const imported = importProject(pack);
    expect(imported.success).toBe(true);
    if (!imported.success) return;

    expect(imported.project.encounterAnchors.map((e) => [e.id, e.encounterType])).toEqual([
      ['enc-combat', 'patrol'],
      ['enc-boss', 'boss'],
      ['enc-ambush', 'ambush'],
      ['enc-social', 'social'],
      ['enc-puzzle', 'puzzle'],
      ['enc-hazard', 'hazard'],
    ]);

    const combatAnchor = imported.project.encounterAnchors.find((e) => e.id === 'enc-combat');
    expect(combatAnchor?.tags).toContain('storyboard-type:combat');

    const combatFidelity = imported.fidelityReport.entries.find(
      (e) =>
        e.level === 'approximated' &&
        e.reason === 'world-forge-pack-encounter-type-translated' &&
        e.entityId === 'enc-combat',
    );
    expect(combatFidelity).toBeDefined();
    expect(combatFidelity?.fieldPath).toBe('encounterAnchors.enc-combat.encounterType');
    expect(imported.warnings.some((w) => w.includes('enc-combat') && w.includes('combat') && w.includes('patrol'))).toBe(true);

    const losslessSummary = imported.fidelityReport.entries.find(
      (e) => e.level === 'lossless' && e.reason === 'world-forge-pack-encounters-imported',
    );
    expect(losslessSummary?.message).toContain('5 encounter anchor(s)');

    expect(listAiRpgEncounterBlockers(imported.project)).toEqual([]);

    const exported = exportToEngine(imported.project);
    expect(exported.success).toBe(true);
    if (!exported.success) return;

    expect(exported.contentPack.encounterAnchors.map((e) => [e.id, e.encounterType])).toEqual([
      ['enc-combat', 'patrol'],
      ['enc-boss', 'duel'],
      ['enc-ambush', 'ambush'],
    ]);
    expect(exported.contentPack.encounterAnchors.find((e) => e.id === 'enc-boss')?.tags).toContain(
      'worldforge-type:boss',
    );

    for (const dropped of ['social', 'puzzle', 'hazard'] as const) {
      expect(
        exported.fidelity.entries.some(
          (e) =>
            e.level === 'dropped' &&
            e.reason === 'encounter-type-dropped' &&
            e.entityId === `enc-${dropped}`,
        ),
        dropped,
      ).toBe(true);
    }
  });

  it('skips self-loop beat gates so intra-zone transitions do not lock imported spawn zones (a4db3c52)', () => {
    const pack: WorldForgePackV1_1 = {
      ...makeProjectPack(),
      zones: [
        {
          zoneId: 'zone-dockside',
          label: 'Dockside',
          mode: 'district',
          sourceFrameIds: ['b1', 'b2'],
          gridBounds: { x: 0, y: 0, width: 16, height: 12 },
          spatial25D: { stratumZIndex: 0, elevationMeters: 0, parallaxFactor: 1.0 },
          entityPlacements: [],
        },
        {
          zoneId: 'zone-warehouse',
          label: 'Bonded Warehouse',
          mode: 'interior',
          sourceFrameIds: ['b3', 'b4'],
          gridBounds: { x: 20, y: 0, width: 16, height: 12 },
          spatial25D: { stratumZIndex: 0, elevationMeters: 0, parallaxFactor: 1.0 },
          entityPlacements: [],
        },
      ],
      gates: [
        {
          gateId: 'gate-spawn-intra-beat',
          fromZoneId: 'zone-dockside',
          toZoneId: 'zone-dockside',
          gateKind: 'flag_lock',
          guardExpr: 'flag:harbor_briefing_done',
          requiredFlags: ['harbor_briefing_done'],
          requiredItemIds: ['dock-pass'],
          unlockHint: 'Finish harbor briefing',
          bidirectional: false,
        },
        {
          gateId: 'gate-dockside-to-warehouse',
          fromZoneId: 'zone-dockside',
          toZoneId: 'zone-warehouse',
          gateKind: 'key_item',
          requiredFlags: ['harbor_briefing_done'],
          requiredItemIds: ['warehouse-key'],
          unlockHint: 'Unlock warehouse',
          bidirectional: true,
        },
        {
          gateId: 'gate-warehouse-intra-beat',
          fromZoneId: 'zone-warehouse',
          toZoneId: 'zone-warehouse',
          gateKind: 'flag_lock',
          requiredFlags: ['manifest_inspected'],
          requiredItemIds: [],
          unlockHint: 'Inspect manifest',
          bidirectional: false,
        },
      ],
      playerStart: {
        zoneId: 'zone-dockside',
        templateId: 'tpl-dockhand',
      },
    };

    const res = importProject(pack);
    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(validateProject(res.project).valid).toBe(true);

    const spawnZone = res.project.zones.find((z) => z.id === 'zone-dockside')!;
    expect(spawnZone.entryGate).toBeUndefined();

    const warehouseZone = res.project.zones.find((z) => z.id === 'zone-warehouse')!;
    expect(warehouseZone.entryGate).toEqual({
      conditions: ['item:warehouse-key', 'flag:harbor_briefing_done'],
      mode: 'hard',
      reason: 'Unlock warehouse',
    });

    expect(res.project.connections).toHaveLength(1);
    expect(res.project.connections[0]).toMatchObject({
      fromZoneId: 'zone-dockside',
      toZoneId: 'zone-warehouse',
    });

    const skippedSelfLoops = res.fidelityReport.entries
      .filter((e) => e.level === 'dropped' && e.reason === 'world-forge-pack-self-loop-gate-skipped')
      .map((e) => e.entityId);
    expect(skippedSelfLoops).toEqual(['gate-spawn-intra-beat', 'gate-warehouse-intra-beat']);
  });
});
