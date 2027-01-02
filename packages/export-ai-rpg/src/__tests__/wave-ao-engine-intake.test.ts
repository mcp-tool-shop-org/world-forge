// wave-ao-engine-intake.test.ts — Real engine gate + bootContentPack regression tests
// for Wave AO Stitch insights:
//   - b94d0f2a: World Forge contentHash stamps 18-key sha256-v2:... so tampering with
//               connections, items, itemPlacements, or factions fails runLoadGate.
//   - f999d464: World exports populate pack.factions from factionPresences so
//               applyContentPack hydrates WorldState.factions with zero unresolved
//               district controllingFaction drops.
//   - f642928c: Unvalidated AI profile names (skirmisher, stationary, patrol, wander)
//               fall back to the entity role's built-in profile with warning + fidelity
//               entry so strict bootContentPack({ unresolvedAiProfile: 'error' }) succeeds.

import { describe, it, expect, vi } from 'vitest';
import * as path from 'node:path';
import {
  runLoadGate,
  type ContentPack as EngineContentPack,
} from '@ai-rpg-engine/content-schema';
import { bootContentPack } from '@ai-rpg-engine/modules';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { exportToEngine } from '../export.js';
import { computeContentHash, computeContentHashV2 } from '../content-hash.js';
import { convertEntities, ENGINE_AI_PROFILES } from '../convert-entities.js';
import { convertFactions } from '../convert-factions.js';
import { checkContentPackConformance } from '../conformance.js';
import { importFromExportResult } from '../import.js';
import type { FidelityEntry } from '../fidelity.js';
import { vocabularyCoverageProject } from './fixtures/vocabulary-coverage.js';
import {
  engineMinimalProject as minimalProject,
  engineChapelProject as chapelProject,
} from './fixtures/engine-fixtures.js';

async function loadDogfoodProject(relFromRepoRoot: string, exportName: string): Promise<WorldProject> {
  const abs = path.resolve(import.meta.dirname, '../../../..', relFromRepoRoot);
  const mod = await vi.importActual<Record<string, unknown>>(abs);
  return mod[exportName] as WorldProject;
}

describe('b94d0f2a: manifest.contentHash stamps 18-key sha256-v2 and catches post-export tampering', () => {
  it('tampering with connections, items, itemPlacements, or factions fails @ai-rpg-engine/content-schema runLoadGate', () => {
    const exported = exportToEngine(vocabularyCoverageProject);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    expect(exported.manifest.contentHash).toMatch(/^sha256-v2:[0-9a-f]{64}$/);
    expect(exported.manifest.contentHash).toBe(computeContentHashV2(exported.contentPack));

    const gateCtx = { engineVersion: '4.3.0', manifest: exported.manifest };
    const cleanGate = runLoadGate(exported.contentPack as unknown as EngineContentPack, gateCtx);
    expect(cleanGate.ok).toBe(true);

    // 1. Tamper connections
    const tamperedConn = structuredClone(exported.contentPack);
    tamperedConn.connections.push({
      fromZoneId: 'zone-surface-yard',
      toZoneId: 'zone-under-vault',
      kind: 'secret',
      bidirectional: false,
    });
    expect(runLoadGate(tamperedConn as unknown as EngineContentPack, gateCtx).ok).toBe(false);

    // 2. Tamper item stats/name
    const tamperedItem = structuredClone(exported.contentPack);
    tamperedItem.items[0].name = 'Tampered Rope';
    expect(runLoadGate(tamperedItem as unknown as EngineContentPack, gateCtx).ok).toBe(false);

    // 3. Tamper itemPlacements
    const tamperedPlacement = structuredClone(exported.contentPack);
    tamperedPlacement.itemPlacements.push({
      itemId: tamperedPlacement.items[0].id,
      zoneId: tamperedPlacement.zones[0].id,
      entityId: tamperedPlacement.entities[0].id,
      hidden: true,
    });
    expect(runLoadGate(tamperedPlacement as unknown as EngineContentPack, gateCtx).ok).toBe(false);

    // 4. Tamper factions
    const tamperedFaction = structuredClone(exported.contentPack);
    tamperedFaction.factions!.tidewardens.reputation = 99;
    expect(runLoadGate(tamperedFaction as unknown as EngineContentPack, gateCtx).ok).toBe(false);
  });

  it('legacy sha256:... v1 manifests still verify cleanly in importFromExportResult and checkContentPackConformance', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');

    const legacyV1 = {
      ...exported,
      manifest: {
        ...exported.manifest,
        contentHash: computeContentHash(exported.contentPack),
      },
    };
    const imported = importFromExportResult(legacyV1);
    expect(imported.success).toBe(true);
    if (!imported.success) throw new Error(imported.message);
    expect(imported.warnings.some((w) => w.includes('contentHash mismatch'))).toBe(false);

    const report = checkContentPackConformance(legacyV1);
    expect(report.hash.ok).toBe(true);
    expect(report.hash.worldForgeHash).toBe(report.hash.engineHash);
    expect(report.hash.manifestMatches).toBe(true);
  });
});

describe('f999d464: world exports populate pack.factions from factionPresences for engine intake', () => {
  it('convertFactions omits factions when factionPresences is empty and emits sorted PackFactionRecords otherwise', () => {
    const empty = createEmptyProject();
    expect(convertFactions(empty)).toBeUndefined();

    const factions = convertFactions(vocabularyCoverageProject);
    expect(factions).toEqual({
      'gantry-guild': {
        id: 'gantry-guild',
        name: 'gantry-guild',
        reputation: 0,
        disposition: 'neutral',
      },
      tidewardens: {
        id: 'tidewardens',
        name: 'tidewardens',
        reputation: 0,
        disposition: 'neutral',
      },
    });
  });

  it('bootContentPack hydrates WorldState.factions with zero unresolved controllingFaction drops', () => {
    const minExport = exportToEngine(minimalProject);
    expect(minExport.success).toBe(true);
    if (minExport.success) {
      expect(Object.keys(minExport.contentPack.factions!).sort()).toEqual(
        minimalProject.factionPresences.map((fp) => fp.factionId).sort(),
      );
    }

    for (const proj of [chapelProject, vocabularyCoverageProject]) {
      const exported = exportToEngine(proj);
      expect(exported.success).toBe(true);
      if (!exported.success) throw new Error('export failed');

      expect(exported.contentPack.factions).toBeDefined();
      const expectedIds = proj.factionPresences.map((fp) => fp.factionId).sort();
      expect(Object.keys(exported.contentPack.factions!).sort()).toEqual(expectedIds);

      const boot = bootContentPack(exported.contentPack as unknown as EngineContentPack, {
        manifest: exported.manifest,
        unresolvedAiProfile: 'fail',
      });
      try {
        expect(boot.ok, boot.errors.map((e) => e.message).join('\n')).toBe(true);
        const worldFactions = (boot.engine.store.state as unknown as { factions: Record<string, unknown> }).factions;
        for (const id of expectedIds) {
          expect(worldFactions[id]).toBeDefined();
        }
        const factionDrops = boot.intake.dropped.filter((d) => d.path.includes('controllingFaction'));
        expect(factionDrops).toEqual([]);
      } finally {
        boot.dispose();
      }
    }
  });
});

describe('f642928c: unvalidated AI profile names fall back to built-in profiles and boot strictly', () => {
  it('preserves all 6 built-in profiles verbatim without warnings and falls back on custom names with warning + fidelity', () => {
    const base = structuredClone(minimalProject);
    base.entityPlacements = [
      ...ENGINE_AI_PROFILES.map((profileId, idx) => ({
        entityId: `valid-${idx}`,
        name: `Valid ${profileId}`,
        zoneId: base.zones[0].id,
        role: 'npc' as const,
        ai: { profileId },
      })),
      {
        entityId: 'custom-skirmisher',
        name: 'Scout',
        zoneId: base.zones[0].id,
        role: 'companion' as const,
        ai: { profileId: 'skirmisher' },
      },
      {
        entityId: 'custom-stationary',
        name: 'Keeper',
        zoneId: base.zones[0].id,
        role: 'merchant' as const,
        ai: { profileId: 'stationary' },
      },
      {
        entityId: 'custom-patrol',
        name: 'Thief',
        zoneId: base.zones[0].id,
        role: 'npc' as const,
        ai: { profileId: 'patrol' },
      },
      {
        entityId: 'custom-wander',
        name: 'Scavenger',
        zoneId: base.zones[0].id,
        role: 'enemy' as const,
        ai: { profileId: 'wander' },
      },
    ];

    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const entities = convertEntities(base, fidelity, warnings);

    for (const [idx, profileId] of ENGINE_AI_PROFILES.entries()) {
      expect(entities[idx].aiProfile).toBe(profileId);
    }

    expect(entities.find((e) => e.id === 'custom-skirmisher')!.aiProfile).toBe('follower');
    expect(entities.find((e) => e.id === 'custom-stationary')!.aiProfile).toBe('passive');
    expect(entities.find((e) => e.id === 'custom-patrol')!.aiProfile).toBe('passive');
    expect(entities.find((e) => e.id === 'custom-wander')!.aiProfile).toBe('aggressive');

    const profileWarnings = warnings.filter((w) => w.includes('unrecognized ai.profileId'));
    expect(profileWarnings).toHaveLength(4);
    const profileFidelity = fidelity.filter((f) => f.reason === 'unrecognized-ai-profile-fallback');
    expect(profileFidelity).toHaveLength(4);
    expect(profileFidelity.every((f) => f.level === 'approximated' && f.fieldPath === 'ai.profileId')).toBe(true);
  });

  it('canonical dogfood multi-target-proof world boots cleanly under strict unresolvedAiProfile: error', async () => {
    const proofProject = await loadDogfoodProject('dogfood/worlds/multi-target-proof.ts', 'proofProject');
    const exported = exportToEngine(proofProject);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    for (const e of exported.contentPack.entities) {
      expect(ENGINE_AI_PROFILES).toContain(e.aiProfile);
    }

    const boot = bootContentPack(exported.contentPack as unknown as EngineContentPack, {
      manifest: exported.manifest,
      unresolvedAiProfile: 'fail',
    });
    try {
      expect(boot.ok, boot.errors.map((e) => e.message).join('\n')).toBe(true);
      expect(boot.playable).toBe(true);
      expect(boot.intake.dropped.filter((d) => d.path.includes('controllingFaction'))).toEqual([]);
    } finally {
      boot.dispose();
    }
  });
});
