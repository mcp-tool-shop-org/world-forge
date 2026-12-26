// semantic-policy.test.ts — Tests for Scoped 4-Tier Semantic Mapping Policy (F-e6269d7d).

import { describe, it, expect } from 'vitest';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import {
  SEMANTIC_MAPPING_IDS,
  checkAiRpgExportReadiness,
  evaluateSemanticPolicy,
  exportToEngine,
  splitExportFailureErrors,
} from '../index.js';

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

  it('legacy default preserves 100% backward-compatible wire output while recording policyVerdicts', () => {
    const project = makeAllEdgesProject();
    const readiness = checkAiRpgExportReadiness(project);
    expect(readiness.ready).toBe(true);
    expect(readiness.semanticBlockers).toEqual([]);
    expect(readiness.policySummary.mode).toBe('legacy');
    expect(readiness.policySummary.blocked).toBe(0);

    const res = exportToEngine(project);
    expect(res.success).toBe(true);
    if (!res.success) throw new Error('expected legacy export to succeed');

    // Exact legacy wire output preserved:
    expect(res.contentPack.districts[0].baseMetrics?.surveillance).toBe(85);
    const lantern = res.contentPack.items.find((i) => i.id === 'item-hidden-lantern')!;
    expect((lantern as { provenance?: { flags?: string[] } }).provenance?.flags).toEqual(['contraband']);
    const ration = res.contentPack.items.find((i) => i.id === 'item-ration')!;
    expect(ration.slot).toBe('trinket');
    const hiddenPlacement = res.contentPack.itemPlacements.find((ip) => ip.itemId === 'item-hidden-lantern')!;
    expect(hiddenPlacement.spawnCondition).toEqual({ type: 'never', params: {} });
    expect(res.contentPack.zones[0].neighbors).toEqual(['zone-vault']);
    expect(res.contentPack.hazardDefinitions[0].passable).toBe('never');
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(true);

    // Structured verdicts recorded for every triggered mapping (including district.safety-to-surveillance):
    const verdictIds = new Set(res.fidelity.policyVerdicts?.map((v) => v.mappingId));
    for (const id of SEMANTIC_MAPPING_IDS) {
      expect(verdictIds.has(id), `missing verdict for ${id}`).toBe(true);
    }
    expect(res.fidelity.policySummary?.mode).toBe('legacy');
    expect(res.fidelity.policySummary?.blocked).toBe(0);
    expect(
      res.fidelity.entries.some(
        (e) => e.mappingId === 'district.safety-to-surveillance' && e.level === 'approximated',
      ),
    ).toBe(true);
  });

  it('strict preset blocks the 5 inversion/bypass mappings and drops the 2 ignored spawn conditions', () => {
    const project = makeAllEdgesProject();
    const evalRes = evaluateSemanticPolicy(project, 'strict');
    expect(evalRes.summary.mode).toBe('strict');

    const blockedIds = new Set(evalRes.blockers.map((b) => b.mappingId));
    expect(blockedIds).toEqual(
      new Set([
        'district.safety-to-surveillance',
        'item.hidden-to-contraband',
        'item.consumable-to-trinket',
        'zone.gated-edge-in-neighbors',
        'hazard.passable-uncalled-in-engine',
      ]),
    );
    const droppedIds = new Set(
      evalRes.verdicts.filter((v) => v.effectiveAction === 'dropped').map((v) => v.mappingId),
    );
    expect(droppedIds).toEqual(
      new Set(['item.hidden-spawn-condition-ignored', 'entity.spawn-condition-ignored']),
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

  it('strict preset with scoped allowApproximations unblocks consented mappings while still dropping ignored spawn conditions', () => {
    const project = makeAllEdgesProject();
    const res = exportToEngine(project, {
      semanticPolicy: {
        preset: 'strict',
        allowApproximations: [
          'district.safety-to-surveillance',
          'item.hidden-to-contraband',
          'item.consumable-to-trinket',
          'zone.gated-edge-in-neighbors',
          'hazard.passable-uncalled-in-engine',
        ],
      },
    });
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(`unexpected failure: ${JSON.stringify(res.errors)}`);

    expect(res.fidelity.policySummary?.blocked).toBe(0);
    // The 2 ignored-at-boot conditions defaulted to drop-with-ledger under strict:
    expect(res.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-hidden-lantern')).toBe(false);
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(false);
    expect(
      res.fidelity.policyVerdicts?.filter((v) => v.consented).map((v) => v.mappingId),
    ).toContain('district.safety-to-surveillance');
  });

  it('drop-with-ledger cleanly drops every lossy mutation and records dropped verdicts/ledger entries', () => {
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

    // 4. item.hidden-spawn-condition-ignored -> hidden entity-container placement omitted
    expect(res.contentPack.itemPlacements.some((ip) => ip.itemId === 'item-hidden-lantern')).toBe(false);

    // 5. zone.gated-edge-in-neighbors -> unguarded gated-only target pruned from neighbors[]
    expect(res.contentPack.zones[0].neighbors).toEqual([]);

    // 6. hazard.passable-uncalled-in-engine -> passable stripped from exported hazardDefinitions[]
    expect(res.contentPack.hazardDefinitions[0].passable).toBeUndefined();

    // 7. entity.spawn-condition-ignored -> conditional placement omitted from placements[]
    expect(res.contentPack.placements.some((p) => p.entityId === 'boss-warden')).toBe(false);
    expect(res.contentPack.placements.some((p) => p.entityId === 'npc-quartermaster')).toBe(true);

    // Every verdict recorded as dropped with zero blockers
    expect(res.fidelity.policySummary?.blocked).toBe(0);
    expect(res.fidelity.policySummary?.approximated).toBe(0);
    expect(res.fidelity.policySummary?.dropped).toBeGreaterThanOrEqual(7);
    expect(res.fidelity.entries.some((e) => e.reason === 'district-safety-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'item-hidden-contraband-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'item-consumable-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'zone-gated-neighbor-pruned-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'hazard-passable-dropped-by-policy')).toBe(true);
    expect(res.fidelity.entries.some((e) => e.reason === 'entity-spawn-condition-dropped-by-policy')).toBe(true);
  });

  it('approximate-with-scoped-consent blocks unconsented mappings and allows consented ones', () => {
    const project = makeAllEdgesProject();
    const unconsented = exportToEngine(project, {
      semanticPolicy: { defaultTier: 'approximate-with-scoped-consent' },
    });
    expect(unconsented.success).toBe(false);
    if (unconsented.success) throw new Error('expected unconsented approximate-with-scoped-consent to block');
    expect(unconsented.semanticBlockers!.length).toBeGreaterThanOrEqual(7);

    const consented = exportToEngine(project, {
      semanticPolicy: {
        defaultTier: 'approximate-with-scoped-consent',
        allowApproximations: SEMANTIC_MAPPING_IDS,
      },
    });
    expect(consented.success).toBe(true);
    if (!consented.success) throw new Error('expected full consent to succeed');
    expect(consented.fidelity.policyVerdicts?.every((v) => v.consented)).toBe(true);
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
});
