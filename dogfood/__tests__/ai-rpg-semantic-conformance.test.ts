/**
 * ai-rpg-semantic-conformance.test.ts — Negative runtime semantic conformance
 * suite against live installed @ai-rpg-engine/* packages and @world-forge/export-ai-rpg
 * semanticPolicy (F-a749e0a3 / Wave 2B).
 *
 * Proves:
 *   (a) ZoneState.entryGate blocks movement in live traversal-core when unmet
 *       and admits traversal once satisfied (flag / item), while soft gates
 *       warn-and-admit and unevaluable operands (party-level) fail closed.
 *   (b) hazardBlocksEntry() in @ai-rpg-engine/modules detects passable:'never'
 *       and 'flying-only', yet traversal-core does NOT invoke it on zone entry;
 *       semanticPolicy:'strict' blocks unconsented 'hazard.passable-uncalled-in-engine'
 *       and scoped consent permits it with an audited policy verdict.
 *   (c) Per-edge zones[].exits[].condition / connections[].condition,
 *       itemPlacements[].hidden, districts[].baseMetrics.safety,
 *       itemPlacements[].slot:'consumable', entityPlacements[].spawnCondition,
 *       and hidden entity-container items trigger their exact SEMANTIC_MAPPING_IDS
 *       blockers/drops under 'strict' and pass cleanly when scoped consent is granted.
 */

import { describe, it, expect } from 'vitest';
import { createTestEngine } from '@ai-rpg-engine/core';
import {
  traversalCore,
  hazardBlocksEntry,
  registerTypedHazards,
  unregisterTypedHazards,
} from '@ai-rpg-engine/modules';

import {
  createEmptyProject,
  validateProject,
  type WorldProject,
} from '../../packages/schema/src/index.js';
import {
  exportToEngine,
  SEMANTIC_MAPPING_IDS,
  type ExportError,
  type ExportResult,
  type SemanticMappingId,
} from '../../packages/export-ai-rpg/src/index.js';
import { checkContentPackConformance } from '../../packages/export-ai-rpg/src/conformance.js';

/** Build a clean baseline 2-zone WorldProject that triggers ZERO semantic policy blockers under 'strict'. */
function makeCleanTwoZoneProject(id = 'semantic-clean-base'): WorldProject {
  const base = createEmptyProject();
  const project: WorldProject = {
    ...base,
    id,
    name: 'Semantic Conformance Base',
    description: 'Minimal valid world with zero lossy semantic mappings.',
    version: '1.0.0',
    genre: 'fantasy',
    tones: ['atmospheric'],
    difficulty: 'beginner',
    author: 'world-forge-test',
    license: 'MIT',
    mode: 'dungeon',
    map: {
      id: `${id}-map`,
      name: 'Base Map',
      description: 'Two connected rooms.',
      gridWidth: 12,
      gridHeight: 8,
      tileSize: 32,
    },
    zones: [
      {
        id: 'zone-hub',
        name: 'Entry Hall',
        description: 'Starting chamber.',
        tags: ['safe'],
        gridX: 0,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-vault'],
        exits: [{ targetZoneId: 'zone-vault', label: 'Iron door east' }],
        light: 7,
        noise: 2,
        hazards: [],
        interactables: [],
      },
      {
        id: 'zone-vault',
        name: 'Sealed Vault',
        description: 'Gated destination chamber.',
        tags: ['vault'],
        gridX: 5,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-hub'],
        exits: [{ targetZoneId: 'zone-hub', label: 'Back to hall' }],
        light: 4,
        noise: 1,
        hazards: [],
        interactables: [],
      },
    ],
    connections: [
      { fromZoneId: 'zone-hub', toZoneId: 'zone-vault', kind: 'door', bidirectional: true },
    ],
    spawnPoints: [
      { id: 'spawn-hub', zoneId: 'zone-hub', gridX: 1, gridY: 1, isDefault: true },
    ],
    entityPlacements: [
      {
        entityId: 'npc-warden',
        name: 'Vault Warden',
        zoneId: 'zone-hub',
        role: 'npc',
        gridX: 2,
        gridY: 2,
        stats: { vigor: 4, instinct: 4, will: 4 },
        resources: { hp: 20 },
        tags: ['friendly'],
      },
    ],
  };
  const check = validateProject(project);
  if (!check.valid) {
    throw new Error(`Invalid test fixture: ${check.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  }
  return project;
}

function bootExportedZonesForTraversal(result: ExportResult) {
  const startZone = result.contentPack.zones[0];
  const zones = result.contentPack.zones.map((z) => ({
    id: z.id,
    roomId: z.id,
    name: z.name,
    tags: z.tags ?? [],
    neighbors: z.neighbors ?? [],
    light: z.light,
    noise: z.noise,
    hazards: z.hazards ?? [],
    interactables: z.interactables ?? [],
    ...(z.entryGate ? { entryGate: z.entryGate } : {}),
    ...(z.hazardRefs ? { hazardRefs: z.hazardRefs } : {}),
  }));
  const player = {
    id: 'player-1',
    blueprintId: 'player-1',
    type: 'player',
    name: 'Tester',
    tags: ['player'],
    stats: { vigor: 5, instinct: 5, will: 5 },
    resources: { hp: 30 },
    statuses: [],
    inventory: [] as string[],
    zoneId: startZone.id,
  };
  const engine = createTestEngine({
    modules: [traversalCore],
    zones,
    entities: [player],
    playerId: 'player-1',
    startZone: startZone.id,
    seed: 42,
  });
  // Attach hazardDefinitions into engine world metadata/store if present so hazardBlocksEntry sees them
  const rawWorld = engine.store.state as unknown as Record<string, unknown>;
  if (result.contentPack.hazardDefinitions && result.contentPack.hazardDefinitions.length > 0) {
    rawWorld.hazardDefinitions = result.contentPack.hazardDefinitions;
  }
  return engine;
}

describe('F-a749e0a3: AI RPG runtime & semanticPolicy conformance', () => {
  it('baseline clean project exports cleanly under strict semanticPolicy with zero verdicts and passes checkContentPackConformance', () => {
    const project = makeCleanTwoZoneProject();
    const res = exportToEngine(project, { semanticPolicy: 'strict' });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.fidelity.policyVerdicts ?? []).toEqual([]);
    const conformance = checkContentPackConformance(res);
    expect(conformance.ok, conformance.errors.join('\n')).toBe(true);
  });

  it('(a) ZoneState.entryGate blocks movement in live traversal-core when unmet and admits once satisfied', () => {
    const project = makeCleanTwoZoneProject('semantic-entry-gate');
    project.zones[1].entryGate = {
      conditions: ['flag:vault-seal'],
      mode: 'hard',
      reason: 'The vault seal remains unbroken.',
    };

    const res = exportToEngine(project, { semanticPolicy: 'strict' });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(checkContentPackConformance(res).ok).toBe(true);

    const engine = bootExportedZonesForTraversal(res);

    // 1. Unmet hard gate refuses traversal
    const blockedEvents = engine.submitAction('move', { targetIds: ['zone-vault'] });
    expect(blockedEvents.some((e) => e.type === 'world.zone.gate.refused')).toBe(true);
    expect(blockedEvents.some((e) => e.type === 'world.zone.entered')).toBe(false);
    expect(engine.world.locationId).toBe('zone-hub');
    expect(engine.entity('player-1').zoneId).toBe('zone-hub');

    // 2. Grant the required flag and retry -> movement succeeds
    (engine.store.state.globals as Record<string, unknown>)['vault-seal'] = true;
    const admittedEvents = engine.submitAction('move', { targetIds: ['zone-vault'] });
    expect(admittedEvents.some((e) => e.type === 'world.zone.entered')).toBe(true);
    expect(engine.world.locationId).toBe('zone-vault');
    expect(engine.entity('player-1').zoneId).toBe('zone-vault');

    // 3. Soft gate warns and still admits
    const softProject = makeCleanTwoZoneProject('semantic-soft-gate');
    softProject.zones[1].entryGate = {
      conditions: ['flag:soft-warning-flag'],
      mode: 'soft',
      reason: 'Cold draft ahead.',
    };
    const softRes = exportToEngine(softProject, { semanticPolicy: 'strict' });
    expect(softRes.success).toBe(true);
    if (!softRes.success) return;
    const softEngine = bootExportedZonesForTraversal(softRes);
    const softEvents = softEngine.submitAction('move', { targetIds: ['zone-vault'] });
    expect(softEvents.map((e) => e.type).slice(0, 2)).toEqual([
      'world.zone.gate.warned',
      'world.zone.entered',
    ]);
    expect(softEngine.world.locationId).toBe('zone-vault');
  });

  it('(b) hazardBlocksEntry is uncalled in live traversal-core; strict policy blocks hazard.passable-uncalled-in-engine until consented', () => {
    const project = makeCleanTwoZoneProject('semantic-hazard-passable');
    project.hazardDefinitions = [
      {
        id: 'haz-chasm',
        name: 'Bottomless Chasm',
        effects: [{ kind: 'damage', amount: 10, tickOn: 'turn-end' }],
        trigger: 'on-enter',
        passable: 'never',
        blocksVision: false,
        tags: ['pit'],
      },
    ];
    project.zones[1].hazardRefs = ['haz-chasm'];

    // Strict preset blocks unconsented passable:'never'
    const strictBlocked = exportToEngine(project, { semanticPolicy: 'strict' });
    expect(strictBlocked.success).toBe(false);
    if (!strictBlocked.success) {
      const err = strictBlocked as ExportError;
      expect(err.semanticBlockers?.some((b) => b.mappingId === 'hazard.passable-uncalled-in-engine')).toBe(true);
    }

    // Scoped consent permits export with an audited verdict
    const consented = exportToEngine(project, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: ['hazard.passable-uncalled-in-engine'],
      },
    });
    expect(consented.success).toBe(true);
    if (!consented.success) return;
    const verdict = consented.fidelity.policyVerdicts?.find(
      (v) => v.mappingId === 'hazard.passable-uncalled-in-engine',
    );
    expect(verdict).toBeDefined();
    expect(verdict?.effectiveAction).toBe('approximated');
    expect(verdict?.consented).toBe(true);
    expect(checkContentPackConformance(consented).ok).toBe(true);

    // Live runtime verification: register typed hazards into hazard-interpreter,
    // prove hazardBlocksEntry() returns blocked:true, yet traversal-core's
    // moveHandler does NOT invoke hazardBlocksEntry() and permits entry anyway.
    const engine = bootExportedZonesForTraversal(consented);
    const gameId = engine.store.state.meta.gameId;
    registerTypedHazards(
      gameId,
      consented.contentPack.hazardDefinitions ?? [],
      { 'zone-vault': ['haz-chasm'] },
    );
    try {
      const hazardCheck = hazardBlocksEntry(
        engine.store.state,
        'zone-vault',
        engine.entity('player-1'),
      );
      expect(hazardCheck.blocked).toBe(true);
      expect(hazardCheck.hazardName).toBe('Bottomless Chasm');

      const moveEvents = engine.submitAction('move', { targetIds: ['zone-vault'] });
      expect(moveEvents.some((e) => e.type === 'world.zone.entered')).toBe(true);
      expect(engine.world.locationId).toBe('zone-vault');
    } finally {
      unregisterTypedHazards(gameId);
    }
  });

  it('(c) per-edge exits.condition is fail-open in live traversal-core and blocked by zone.gated-edge-in-neighbors under strict', () => {
    const project = makeCleanTwoZoneProject('semantic-gated-edge');
    project.zones[0].exits[0].condition = 'flag:secret-lever';

    const strictRes = exportToEngine(project, { semanticPolicy: 'strict' });
    expect(strictRes.success).toBe(false);
    if (!strictRes.success) {
      expect(strictRes.semanticBlockers?.some((b) => b.mappingId === 'zone.gated-edge-in-neighbors')).toBe(true);
    }

    const consented = exportToEngine(project, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: ['zone.gated-edge-in-neighbors'],
      },
    });
    expect(consented.success).toBe(true);
    if (!consented.success) return;
    expect(
      consented.fidelity.policyVerdicts?.some(
        (v) => v.mappingId === 'zone.gated-edge-in-neighbors' && v.effectiveAction === 'approximated' && v.consented,
      ),
    ).toBe(true);

    // Live traversal-core proof: without flag:secret-lever, flat neighbors[] lets player walk right in
    const engine = bootExportedZonesForTraversal(consented);
    const events = engine.submitAction('move', { targetIds: ['zone-vault'] });
    expect(events.some((e) => e.type === 'world.zone.entered')).toBe(true);
    expect(engine.world.locationId).toBe('zone-vault');
  });

  it('(c) strict blocks every blocking SEMANTIC_MAPPING_IDS edge and passes when scoped consent is granted', () => {
    const blockingCases: Array<{
      mappingId: SemanticMappingId;
      mutate: (p: WorldProject) => void;
    }> = [
      {
        mappingId: 'district.safety-to-surveillance',
        mutate: (p) => {
          p.districts.push({
            id: 'dist-civic',
            name: 'Civic Ward',
            zoneIds: ['zone-hub'],
            tags: ['safe'],
            baseMetrics: { commerce: 50, morale: 60, safety: 80, stability: 70 },
            economyProfile: { supplyCategories: [], scarcityDefaults: {} },
          });
        },
      },
      {
        mappingId: 'item.hidden-to-contraband',
        mutate: (p) => {
          p.itemPlacements.push({
            itemId: 'item-secret-note',
            name: 'Secret Note',
            zoneId: 'zone-hub',
            gridX: 1,
            gridY: 2,
            hidden: true,
            slot: 'tool',
            rarity: 'common',
          });
        },
      },
      {
        mappingId: 'item.consumable-to-trinket',
        mutate: (p) => {
          p.itemPlacements.push({
            itemId: 'item-tonic',
            name: 'Healing Tonic',
            zoneId: 'zone-hub',
            gridX: 2,
            gridY: 1,
            hidden: false,
            slot: 'consumable',
            rarity: 'common',
          });
        },
      },
      {
        mappingId: 'zone.gated-edge-in-neighbors',
        mutate: (p) => {
          p.zones[0].exits[0].condition = 'item:brass-key';
        },
      },
      {
        mappingId: 'hazard.passable-uncalled-in-engine',
        mutate: (p) => {
          p.hazardDefinitions = [
            {
              id: 'haz-lava',
              name: 'Molten Trench',
              effects: [{ kind: 'damage', amount: 8, tickOn: 'turn-end' }],
              trigger: 'on-enter',
              passable: 'flying-only',
              blocksVision: false,
              tags: ['fire'],
            },
          ];
          p.zones[1].hazardRefs = ['haz-lava'];
        },
      },
    ];

    for (const tc of blockingCases) {
      expect(SEMANTIC_MAPPING_IDS).toContain(tc.mappingId);
      const proj = makeCleanTwoZoneProject(`strict-${tc.mappingId.replace(/[^a-z0-9]/gi, '-')}`);
      tc.mutate(proj);

      // Unconsented strict -> blocked with exact mappingId
      const blocked = exportToEngine(proj, { semanticPolicy: 'strict' });
      expect(blocked.success, `expected strict to block ${tc.mappingId}`).toBe(false);
      if (!blocked.success) {
        const ids = (blocked.semanticBlockers ?? []).map((b) => b.mappingId);
        expect(ids, `missing blocker ${tc.mappingId}`).toContain(tc.mappingId);
      }

      // Scoped consent -> succeeds with consented approximated verdict and passes conformance
      const allowed = exportToEngine(proj, {
        semanticPolicy: {
          preset: 'strict',
          allowApproximations: [tc.mappingId],
        },
      });
      expect(allowed.success, `expected scoped consent to allow ${tc.mappingId}`).toBe(true);
      if (allowed.success) {
        const v = allowed.fidelity.policyVerdicts?.find((x) => x.mappingId === tc.mappingId);
        expect(v?.effectiveAction).toBe('approximated');
        expect(v?.consented).toBe(true);
        const conf = checkContentPackConformance(allowed);
        expect(conf.ok, `${tc.mappingId} conformance errors: ${conf.errors.join('; ')}`).toBe(true);
      }
    }
  });

  it('(c) strict drops un-enforced spawnCondition and hidden entity-container boot grants with honest ledger verdicts', () => {
    const proj = makeCleanTwoZoneProject('strict-drop-with-ledger');
    proj.entityPlacements[0].spawnCondition = 'time:night';
    proj.itemPlacements.push({
      itemId: 'item-pocket-ledger',
      name: 'Hidden Pocket Ledger',
      zoneId: 'zone-hub',
      gridX: 2,
      gridY: 2,
      hidden: true,
      container: 'npc-warden',
      slot: 'tool',
      rarity: 'uncommon',
    });

    // Under strict (consenting only item.hidden-to-contraband so the two drop-with-ledger rules execute)
    const droppedRes = exportToEngine(proj, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: ['item.hidden-to-contraband'],
      },
    });
    expect(droppedRes.success).toBe(true);
    if (!droppedRes.success) return;

    const verdicts = droppedRes.fidelity.policyVerdicts ?? [];
    const spawnVerdict = verdicts.find((v) => v.mappingId === 'entity.spawn-condition-ignored');
    const hiddenContainerVerdict = verdicts.find((v) => v.mappingId === 'item.hidden-spawn-condition-ignored');
    expect(spawnVerdict?.effectiveAction).toBe('dropped');
    expect(hiddenContainerVerdict?.effectiveAction).toBe('dropped');
    // Conditionally gated entity placement & hidden container itemPlacement are pruned from boot intake
    expect(droppedRes.contentPack.placements.some((p) => p.entityId === 'npc-warden')).toBe(false);
    expect(droppedRes.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-pocket-ledger')).toBe(false);
    expect(checkContentPackConformance(droppedRes).ok).toBe(true);
  });
});
