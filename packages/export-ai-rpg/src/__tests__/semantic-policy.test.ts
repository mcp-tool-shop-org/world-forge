// semantic-policy.test.ts — Tests for Scoped 4-Tier Semantic Mapping Policy (F-e6269d7d).

import { describe, it, expect } from 'vitest';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import {
  ENGINE_CAPABILITIES,
  LEGACY_ENGINE_CAPABILITIES_4_0,
  SEMANTIC_MAPPING_IDS,
  checkAiRpgExportReadiness,
  evaluateSemanticPolicy,
  exportToEngine,
  splitExportFailureErrors,
} from '../index.js';
import { vocabularyCoverageProject } from './fixtures/vocabulary-coverage.js';

function makeAllEdgesProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'semantic-edges-test',
    name: 'Semantic Edges Test',
    zones: [
      {
        id: 'zone-hub',
        name: 'Hub',
        tags: ['safe'],
        description: 'Starting hub.',
        gridX: 0,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-vault'],
        exits: [{ targetZoneId: 'zone-vault', label: 'Vault Door', condition: 'item:vault-key' }],
        light: 7,
        noise: 1,
        hazards: [],
        hazardRefs: ['haz-chasm'],
        interactables: [],
      },
      {
        id: 'zone-vault',
        name: 'Vault',
        tags: [],
        description: 'Locked vault.',
        gridX: 5,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: ['zone-hub'],
        exits: [{ targetZoneId: 'zone-hub', label: 'Back' }],
        light: 4,
        noise: 0,
        hazards: [],
        interactables: [],
      },
    ],
    connections: [
      {
        fromZoneId: 'zone-hub',
        toZoneId: 'zone-vault',
        kind: 'door',
        bidirectional: false,
        condition: 'flag:vault-open',
      },
    ],
    districts: [
      {
        id: 'dist-harbor',
        name: 'Harbor Ward',
        zoneIds: ['zone-hub', 'zone-vault'],
        tags: ['port'],
        baseMetrics: {
          commerce: 70,
          morale: 60,
          safety: 85,
          stability: 75,
        },
        economyProfile: {
          supplyCategories: ['food'],
          scarcityDefaults: { food: 40 },
        },
      },
    ],
    entityPlacements: [
      {
        entityId: 'npc-quartermaster',
        name: 'Quartermaster',
        zoneId: 'zone-hub',
        role: 'merchant',
        gridX: 1,
        gridY: 1,
      },
      {
        entityId: 'boss-warden',
        name: 'Vault Warden',
        zoneId: 'zone-vault',
        role: 'boss',
        gridX: 6,
        gridY: 1,
        spawnCondition: 'flag:alarm-raised',
      },
    ],
    itemPlacements: [
      {
        itemId: 'item-ration',
        name: 'Hardtack Ration',
        zoneId: 'zone-hub',
        container: 'npc-quartermaster',
        slot: 'consumable',
        rarity: 'common',
        hidden: false,
        gridX: 1,
        gridY: 1,
      },
      {
        itemId: 'item-hidden-lantern',
        name: 'Hidden Lantern',
        zoneId: 'zone-hub',
        container: 'npc-quartermaster',
        slot: 'tool',
        rarity: 'uncommon',
        hidden: true,
        gridX: 1,
        gridY: 1,
      },
    ],
    hazardDefinitions: [
      {
        id: 'haz-chasm',
        name: 'Collapsed Pier',
        trigger: 'on-enter',
        effects: [{ kind: 'damage', amount: 10, tickOn: 'turn-start' }],
        passable: 'never',
        tags: [],
      },
    ],
    spawnPoints: [
      {
        id: 'sp-hub',
        zoneId: 'zone-hub',
        gridX: 1,
        gridY: 1,
        isDefault: true,
      },
    ],
  };
}

describe('F-e6269d7d: Scoped 4-Tier Semantic Mapping Policy', () => {
  it('covers all 7 audited semantic edges in SEMANTIC_MAPPING_IDS', () => {
    expect(SEMANTIC_MAPPING_IDS).toEqual([
      'district.safety-to-surveillance',
      'item.hidden-to-contraband',
      'item.hidden-spawn-condition-ignored',
      'item.consumable-to-trinket',
      'zone.gated-edge-in-neighbors',
      'hazard.passable-uncalled-in-engine',
      'entity.spawn-condition-ignored',
    ]);
  });

  it('default 4.3.0 capabilities preserve directed gates, hazard passability, conditional spawns, and hidden items (omitting synthetic never)', () => {
    const project = makeAllEdgesProject();
    const readiness = checkAiRpgExportReadiness(project);
    expect(readiness.ready).toBe(true);
    expect(readiness.semanticBlockers).toEqual([]);
    expect(readiness.policySummary.mode).toBe('legacy');
    expect(readiness.policySummary.blocked).toBe(0);
    expect(readiness.policySummary.preserved).toBeGreaterThanOrEqual(4);

    const res = exportToEngine(project);
    expect(res.success).toBe(true);
    if (!res.success) throw new Error('expected legacy export to succeed');

    // Active 3 lossy mappings stay backward-compatible under legacy preset:
    expect(res.contentPack.districts[0].baseMetrics?.surveillance).toBe(85);
    const lantern = res.contentPack.items.find((i) => i.id === 'item-hidden-lantern')!;
    expect((lantern as { provenance?: { flags?: string[] } }).provenance?.flags).toEqual(['contraband']);
    const ration = res.contentPack.items.find((i) => i.id === 'item-ration')!;
    expect(ration.slot).toBe('trinket');

    // 6015fe44: hidden entity-container item omits synthetic 'never' on 4.3.0, and
    // directed gates / hazards / conditional spawns stay intact on the wire:
    const hiddenPlacement = res.contentPack.itemPlacements.find((ip) => ip.itemId === 'item-hidden-lantern')!;
    expect(hiddenPlacement.hidden).toBe(true);
    expect(hiddenPlacement.spawnCondition).toBeUndefined();
    expect(res.contentPack.zones[0].neighbors).toEqual(['zone-vault']);
    expect(res.contentPack.hazardDefinitions[0].passable).toBe('never');
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(true);

    // Structured verdicts recorded for every triggered mapping:
    const verdictById = new Map(res.fidelity.policyVerdicts?.map((v) => [v.mappingId, v]));
    for (const id of SEMANTIC_MAPPING_IDS) {
      expect(verdictById.has(id), `missing verdict for ${id}`).toBe(true);
    }
    for (const preservedId of [
      'zone.gated-edge-in-neighbors',
      'hazard.passable-uncalled-in-engine',
      'entity.spawn-condition-ignored',
      'item.hidden-spawn-condition-ignored',
    ] as const) {
      expect(verdictById.get(preservedId)?.effectiveAction).toBe('preserved');
    }
    expect(res.fidelity.policySummary?.mode).toBe('legacy');
    expect(res.fidelity.policySummary?.blocked).toBe(0);
    expect(
      res.fidelity.entries.some(
        (e) => e.mappingId === 'district.safety-to-surveillance' && e.level === 'approximated',
      ),
    ).toBe(true);
  });

  it('strict preset blocks ONLY the 3 active lossy mappings and preserves the 4 engine-4.3.0-supported capabilities', () => {
    const project = makeAllEdgesProject();
    const evalRes = evaluateSemanticPolicy(project, 'strict');
    expect(evalRes.summary.mode).toBe('strict');

    const blockedIds = new Set(evalRes.blockers.map((b) => b.mappingId));
    expect(blockedIds).toEqual(
      new Set([
        'district.safety-to-surveillance',
        'item.hidden-to-contraband',
        'item.consumable-to-trinket',
      ]),
    );
    const preservedIds = new Set(
      evalRes.verdicts.filter((v) => v.effectiveAction === 'preserved').map((v) => v.mappingId),
    );
    expect(preservedIds).toEqual(
      new Set([
        'zone.gated-edge-in-neighbors',
        'hazard.passable-uncalled-in-engine',
        'entity.spawn-condition-ignored',
        'item.hidden-spawn-condition-ignored',
      ]),
    );

    const readiness = checkAiRpgExportReadiness(project, { semanticPolicy: 'strict' });
    expect(readiness.ready).toBe(false);
    expect(readiness.semanticBlockers.length).toBe(evalRes.blockers.length);

    const res = exportToEngine(project, { semanticPolicy: 'strict' });
    expect(res.success).toBe(false);
    if (res.success) throw new Error('expected strict export to fail');
    expect(res.semanticBlockers?.length).toBe(evalRes.blockers.length);
    for (const b of res.semanticBlockers!) {
      expect(b.message).toContain(`--allow-approximation ${b.mappingId}`);
    }

    const split = splitExportFailureErrors(res);
    expect(split.semanticBlockers.length).toBe(evalRes.blockers.length);
    expect(split.schemaOrConverterErrors).toEqual([]);
  });

  it('6015fe44: strict export of vocabulary-coverage has zero blockers on hazard-black-water and hazard-void-drop', () => {
    const evalRes = evaluateSemanticPolicy(vocabularyCoverageProject, 'strict');
    expect(
      evalRes.blockers.filter((b) => b.mappingId === 'hazard.passable-uncalled-in-engine'),
    ).toEqual([]);
    expect(
      evalRes.blockers.filter((b) => b.entityId === 'hazard-black-water' || b.entityId === 'hazard-void-drop'),
    ).toEqual([]);

    const res = exportToEngine(vocabularyCoverageProject, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: [
          'district.safety-to-surveillance',
          'item.hidden-to-contraband',
          'item.consumable-to-trinket',
        ],
      },
    });
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(`unexpected failure: ${JSON.stringify(res.errors)}`);
    expect(res.contentPack.hazardDefinitions.find((h) => h.id === 'hazard-black-water')?.passable).toBe('flying-only');
    expect(res.contentPack.hazardDefinitions.find((h) => h.id === 'hazard-void-drop')?.passable).toBe('never');
    expect(res.contentPack.placements.every((p) => p.spawnCondition !== undefined)).toBe(true);
  });

  it('strict preset with scoped allowApproximations for the 3 active lossy mappings preserves hidden items and conditional spawns on 4.3.0', () => {
    const project = makeAllEdgesProject();
    const res = exportToEngine(project, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: [
          'district.safety-to-surveillance',
          'item.hidden-to-contraband',
          'item.consumable-to-trinket',
        ],
      },
    });
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(`unexpected failure: ${JSON.stringify(res.errors)}`);

    expect(res.fidelity.policySummary?.blocked).toBe(0);
    // On 4.3.0, conditional entity spawns & hidden item placements are natively preserved (NOT dropped):
    const hiddenPlacement = res.contentPack.itemPlacements.find((ip) => ip.itemId === 'item-hidden-lantern');
    expect(hiddenPlacement).toBeDefined();
    expect(hiddenPlacement?.hidden).toBe(true);
    expect(hiddenPlacement?.spawnCondition).toBeUndefined();
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(true);
    expect(
      res.fidelity.policyVerdicts?.filter((v) => v.consented).map((v) => v.mappingId),
    ).toContain('district.safety-to-surveillance');
  });

  it('drop-with-ledger drops the 3 active lossy mappings while preserving the 4 engine-4.3.0-supported capabilities', () => {
    const project = makeAllEdgesProject();
    const res = exportToEngine(project, {
      semanticPolicy: { defaultTier: 'drop-with-ledger' },
    });
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(`unexpected failure: ${JSON.stringify(res.errors)}`);

    // 1. district.safety-to-surveillance -> surveillance omitted
    expect(res.contentPack.districts[0].baseMetrics).toEqual({
      commerce: 70,
      morale: 60,
      stability: 75,
    });
    expect('surveillance' in (res.contentPack.districts[0].baseMetrics ?? {})).toBe(false);

    // 2. item.consumable-to-trinket -> consumable item omitted from items[] and itemPlacements[]
    expect(res.contentPack.items.some((i) => i.id === 'item-ration')).toBe(false);
    expect(res.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-ration')).toBe(false);

    // 3. item.hidden-to-contraband -> catalog item kept WITHOUT contraband provenance
    const lantern = res.contentPack.items.find((i) => i.id === 'item-hidden-lantern')!;
    expect(lantern).toBeDefined();
    expect((lantern as { provenance?: unknown }).provenance).toBeUndefined();

    // 4-7. Engine-4.3.0-supported capabilities stay preserved on wire:
    expect(res.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-hidden-lantern')).toBe(true);
    expect(res.contentPack.zones[0].neighbors).toEqual(['zone-vault']);
    expect(res.contentPack.hazardDefinitions[0].passable).toBe('never');
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(true);

    expect(res.fidelity.policySummary?.blocked).toBe(0);
    expect(res.fidelity.policySummary?.approximated).toBe(0);
    expect(res.fidelity.policySummary?.dropped).toBe(3);
    expect(res.fidelity.policySummary?.preserved).toBeGreaterThanOrEqual(4);
    expect(res.fidelity.entries.some((e) => e.reason === 'district-safety-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'item-hidden-contraband-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'item-consumable-dropped-by-policy')).toBe(true);
  });

  it('legacy 4.0.0 capabilities opt-in retains all 7 rules including blocking/dropping the 4 pre-4.3.0 gaps', () => {
    const project = makeAllEdgesProject();
    expect(ENGINE_CAPABILITIES.directedEdgeGates).toBe(true);
    expect(LEGACY_ENGINE_CAPABILITIES_4_0.directedEdgeGates).toBe(false);

    const legacyStrict = evaluateSemanticPolicy(project, {
      preset: 'strict',
      capabilities: LEGACY_ENGINE_CAPABILITIES_4_0,
    });
    expect(new Set(legacyStrict.blockers.map((b) => b.mappingId))).toEqual(
      new Set([
        'district.safety-to-surveillance',
        'item.hidden-to-contraband',
        'item.consumable-to-trinket',
        'zone.gated-edge-in-neighbors',
        'hazard.passable-uncalled-in-engine',
      ]),
    );
    expect(
      new Set(legacyStrict.verdicts.filter((v) => v.effectiveAction === 'dropped').map((v) => v.mappingId)),
    ).toEqual(new Set(['item.hidden-spawn-condition-ignored', 'entity.spawn-condition-ignored']));

    const legacyDrop = exportToEngine(project, {
      semanticPolicy: {
        defaultTier: 'drop-with-ledger',
        capabilities: LEGACY_ENGINE_CAPABILITIES_4_0,
      },
    });
    expect(legacyDrop.success).toBe(true);
    if (!legacyDrop.success) throw new Error('expected legacy drop-with-ledger to succeed');
    expect(legacyDrop.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-hidden-lantern')).toBe(false);
    expect(legacyDrop.contentPack.zones[0].neighbors).toEqual([]);
    expect(legacyDrop.contentPack.hazardDefinitions[0].passable).toBeUndefined();
    expect(legacyDrop.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(false);
  });

  it('approximate-with-scoped-consent blocks unconsented active lossy mappings and allows consented ones', () => {
    const project = makeAllEdgesProject();
    const unconsented = exportToEngine(project, {
      semanticPolicy: { defaultTier: 'approximate-with-scoped-consent' },
    });
    expect(unconsented.success).toBe(false);
    if (unconsented.success) throw new Error('expected unconsented approximate-with-scoped-consent to block');
    expect(unconsented.semanticBlockers!.length).toBe(3);

    const consented = exportToEngine(project, {
      semanticPolicy: {
        defaultTier: 'approximate-with-scoped-consent',
        allowApproximations: SEMANTIC_MAPPING_IDS,
      },
    });
    expect(consented.success).toBe(true);
    if (!consented.success) throw new Error('expected full consent to succeed');
    const approxVerdicts = consented.fidelity.policyVerdicts?.filter((v) => v.effectiveAction === 'approximated') ?? [];
    expect(approxVerdicts.length).toBe(3);
    expect(approxVerdicts.every((v) => v.consented)).toBe(true);
  });

  it('zone with compensating target entryGate does NOT trigger zone.gated-edge-in-neighbors', () => {
    const project = makeAllEdgesProject();
    project.zones[1].entryGate = {
      conditions: ['item:vault-key'],
      mode: 'hard',
      reason: 'Requires the vault key.',
    };
    const evalRes = evaluateSemanticPolicy(project, 'strict');
    expect(evalRes.verdicts.some((v) => v.mappingId === 'zone.gated-edge-in-neighbors')).toBe(false);
  });

  it('ad7d3059: bidirectional connection with forward condition does not leak a reverse finding onto an explicit open reverse exit', () => {
    const project = makeAllEdgesProject();
    project.zones[0].exits = [{ targetZoneId: 'zone-vault', label: 'Vault Door', condition: 'item:vault-key' }];
    project.zones[1].exits = [{ targetZoneId: 'zone-hub', label: 'Open Return', condition: 'always' }];
    project.connections = [
      {
        fromZoneId: 'zone-hub',
        toZoneId: 'zone-vault',
        kind: 'door',
        bidirectional: true,
        condition: 'item:vault-key',
      },
    ];
    // Even under legacy 4.0.0 capabilities, zone-vault -> zone-hub has an explicit open reverse exit
    // and must never get a reverse finding from the bidirectional connection.
    const evalRes = evaluateSemanticPolicy(project, {
      preset: 'strict',
      capabilities: LEGACY_ENGINE_CAPABILITIES_4_0,
    });
    const gatedFindings = evalRes.verdicts.filter((v) => v.mappingId === 'zone.gated-edge-in-neighbors');
    expect(gatedFindings.some((v) => v.entityId === 'zone-vault')).toBe(false);
    expect(gatedFindings.some((v) => v.entityId === 'zone-hub')).toBe(true);
  });
});
