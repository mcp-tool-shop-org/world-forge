// wave2-stage-a-amends.test.ts — Regression tests for Stage A (health-amend-a) findings:
// F-27106773, F-ca1f24b2, F-bc0dbcc8, F-49e8f281, F-74e56eb7.

import { describe, it, expect, vi } from 'vitest';
import type { WorldProject } from '@world-forge/schema';
import { engineMinimalProject as minimalProject } from './fixtures/engine-fixtures.js';
import { convertZones } from '../convert-zones.js';
import { convertItemPlacements } from '../convert-item-placements.js';
import { importItems } from '../import-items.js';
import { convertEntities, UNRESOLVED_FACTION_TAG_PREFIX } from '../convert-entities.js';
import { importEntities } from '../import-entities.js';
import { importFromContentPack } from '../import.js';
import { cloneAndSortJson } from '../json-clone.js';
import { collectAssetBindings, exportToEngine } from '../export.js';
import type { FidelityEntry } from '../fidelity.js';

describe('F-27106773: convertZones records structured fidelity entries for gate/exit losses', () => {
  it('records dropped/warning fidelity when all entryGate conditions are unparseable', () => {
    const project: WorldProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) =>
        i === 0
          ? {
              ...z,
              entryGate: {
                conditions: ['bogus::syntax', 'also invalid'],
                mode: 'hard' as const,
                reason: 'sealed vault',
              },
            }
          : z,
      ),
    };
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const zones = convertZones(project, warnings, fidelity);

    expect(zones[0].entryGate).toBeUndefined();
    expect(warnings.some((w) => w.includes('UNGATED'))).toBe(true);
    const entry = fidelity.find((f) => f.reason === 'entry-gate-dropped-unparseable');
    expect(entry).toBeDefined();
    expect(entry!.domain).toBe('zones');
    expect(entry!.level).toBe('dropped');
    expect(entry!.severity).toBe('warning');
    expect(entry!.entityId).toBe(project.zones[0].id);
    expect(entry!.fieldPath).toBe('entryGate');
  });

  it('records approximated/warning fidelity when partial entryGate conditions fail to parse', () => {
    const project: WorldProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) =>
        i === 0
          ? {
              ...z,
              entryGate: {
                conditions: ['item:key', 'not-a-valid-condition'],
                mode: 'soft' as const,
              },
            }
          : z,
      ),
    };
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const zones = convertZones(project, warnings, fidelity);

    expect(zones[0].entryGate?.conditions).toHaveLength(1);
    expect(warnings.some((w) => w.includes('WEAKER than authored'))).toBe(true);
    const entry = fidelity.find((f) => f.reason === 'entry-gate-partial-conditions-dropped');
    expect(entry).toBeDefined();
    expect(entry!.level).toBe('approximated');
    expect(entry!.severity).toBe('warning');
    expect(entry!.entityId).toBe(project.zones[0].id);
    expect(entry!.fieldPath).toBe('entryGate.conditions');
  });

  it('records dropped/warning fidelity when an exit condition is unparseable', () => {
    const project: WorldProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) =>
        i === 0
          ? {
              ...z,
              exits: [
                {
                  targetZoneId: minimalProject.zones[1].id,
                  label: 'sealed door',
                  condition: 'bad:::expr',
                },
              ],
            }
          : z,
      ),
    };
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const zones = convertZones(project, warnings, fidelity);

    expect(zones[0].exits![0].condition).toBeUndefined();
    expect(warnings.some((w) => w.includes('bad:::expr'))).toBe(true);
    const entry = fidelity.find((f) => f.reason === 'exit-condition-unparseable');
    expect(entry).toBeDefined();
    expect(entry!.level).toBe('dropped');
    expect(entry!.severity).toBe('warning');
    expect(entry!.entityId).toBe(project.zones[0].id);
    expect(entry!.fieldPath).toBe(`exits.${project.zones[1].id}.condition`);
  });

  it('records dropped/error fidelity for broken exit targetZoneId even when warnings is omitted', () => {
    const project: WorldProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) =>
        i === 0
          ? { ...z, exits: [{ targetZoneId: 'zone-missing', label: 'void gate' }] }
          : z,
      ),
    };
    const fidelity: FidelityEntry[] = [];
    convertZones(project, undefined, fidelity);

    const entry = fidelity.find((f) => f.reason === 'exit-target-zone-unresolved');
    expect(entry).toBeDefined();
    expect(entry!.level).toBe('dropped');
    expect(entry!.severity).toBe('error');
    expect(entry!.entityId).toBe(project.zones[0].id);
    expect(entry!.fieldPath).toBe('exits.zone-missing.targetZoneId');
    expect(entry!.message).toContain('zone-missing');
  });
});

describe('F-ca1f24b2: omitted item placements warn on export and note lost metadata on import', () => {
  it('emits warnings alongside engine-has-no-zone-items fidelity for zone-loose and non-entity-container items', () => {
    const project: WorldProject = {
      ...minimalProject,
      itemPlacements: [
        {
          itemId: 'item-loose',
          name: 'Loose Coin',
          zoneId: 'zone-cellar',
          hidden: false,
          slot: 'trinket',
          rarity: 'common',
        },
        {
          itemId: 'item-crate',
          name: 'Crate Rope',
          zoneId: 'zone-cellar',
          container: 'crate-prop',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
        },
      ],
    };
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const out = convertItemPlacements(project, warnings, fidelity);

    expect(out).toEqual([]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('item-loose');
    expect(warnings[0]).toContain('gate.ts:91-110');
    expect(warnings[1]).toContain('item-crate');
    expect(warnings[1]).toContain('crate-prop');
    expect(warnings[1]).toContain('gate.ts:91-110');
    expect(fidelity.filter((f) => f.reason === 'engine-has-no-zone-items')).toHaveLength(2);
  });

  it('importItems warns and notes lost metadata on partial fallback (not only all-fallback)', () => {
    const items = [
      { id: 'item-on-npc', name: 'NPC Key', description: 'Key', slot: 'tool' as const, rarity: 'common' as const },
      { id: 'item-loose', name: 'Floor Coin', description: 'Coin', slot: 'trinket' as const, rarity: 'common' as const },
    ];
    const placements = [
      { itemId: 'item-on-npc', entityId: 'npc-keeper', zoneId: 'zone-cellar', container: 'npc-keeper' },
    ];
    const res = importItems(items, ['zone-entrance', 'zone-cellar'], placements);

    expect(res.placements.find((p) => p.itemId === 'item-on-npc')?.zoneId).toBe('zone-cellar');
    expect(res.placements.find((p) => p.itemId === 'item-loose')?.zoneId).toBe('zone-entrance');
    expect(res.warnings.some((w) => w.includes('1 of 2 item(s)') && w.includes('lootTableId'))).toBe(true);
    const fb = res.fidelity.find((f) => f.entityId === 'item-loose' && f.reason === 'zone-placement-first-zone');
    expect(fb).toBeDefined();
    expect(fb!.message).toContain('container, lootTableId, gridX, and gridY');
  });
});

describe('F-bc0dbcc8: unresolved factionId fidelity and non-colliding sentinel round-trip', () => {
  it('records faction-id-unresolved fidelity + warning and uses non-colliding sentinel tag', () => {
    const project: WorldProject = {
      ...minimalProject,
      entityPlacements: [
        {
          entityId: 'npc-stray',
          name: 'Stray',
          zoneId: 'zone-entrance',
          role: 'npc',
          factionId: 'mystery-guild',
        },
      ],
      dialogues: [],
    };
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const entities = convertEntities(project, fidelity, warnings);

    expect(entities[0].tags).toContain(`${UNRESOLVED_FACTION_TAG_PREFIX}mystery-guild`);
    expect(entities[0].tags).not.toContain('faction:UNKNOWN');
    expect(warnings.some((w) => w.includes('mystery-guild'))).toBe(true);
    const entry = fidelity.find((f) => f.reason === 'faction-id-unresolved');
    expect(entry).toBeDefined();
    expect(entry!.level).toBe('approximated');
    expect(entry!.severity).toBe('warning');
    expect(entry!.entityId).toBe('npc-stray');
    expect(entry!.fieldPath).toBe('factionId');
  });

  it('calls console.warn when neither warnings nor fidelity is passed to convertEntities', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const project: WorldProject = {
        ...minimalProject,
        entityPlacements: [
          {
            entityId: 'npc-stray',
            name: 'Stray',
            zoneId: 'zone-entrance',
            role: 'npc',
            factionId: 'ghost-faction',
          },
        ],
        dialogues: [],
      };
      convertEntities(project);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toContain('ghost-faction');
    } finally {
      spy.mockRestore();
    }
  });

  it('round-trips a legitimate faction literally named "UNKNOWN" without colliding with unresolved sentinel', () => {
    const project: WorldProject = {
      ...minimalProject,
      factionPresences: [
        ...minimalProject.factionPresences,
        {
          factionId: 'UNKNOWN',
          districtIds: [],
          influence: 50,
          alertLevel: 0,
        },
      ],
      entityPlacements: [
        {
          entityId: 'npc-real-unknown',
          name: 'Cipher',
          zoneId: 'zone-entrance',
          role: 'npc',
          factionId: 'UNKNOWN',
        },
        {
          entityId: 'npc-dangling',
          name: 'Drifter',
          zoneId: 'zone-entrance',
          role: 'npc',
          factionId: 'UNKNOWN_MISSING',
        },
      ],
      dialogues: [],
    };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');

    const cipherBp = exported.contentPack.entities.find((e) => e.id === 'npc-real-unknown')!;
    const drifterBp = exported.contentPack.entities.find((e) => e.id === 'npc-dangling')!;
    expect(cipherBp.tags).toContain('faction:UNKNOWN');
    expect(drifterBp.tags).toContain(`${UNRESOLVED_FACTION_TAG_PREFIX}UNKNOWN_MISSING`);

    const imported = importFromContentPack(exported.contentPack);
    if (!imported.success) throw new Error(imported.message);
    const restoredCipher = imported.project.entityPlacements.find((e) => e.entityId === 'npc-real-unknown')!;
    const restoredDrifter = imported.project.entityPlacements.find((e) => e.entityId === 'npc-dangling')!;
    expect(restoredCipher.factionId).toBe('UNKNOWN');
    expect(restoredDrifter.factionId).toBeUndefined();
    expect(restoredDrifter.tags).toBeUndefined();
    const dropNote = imported.fidelityReport.entries.find(
      (f) => f.entityId === 'npc-dangling' && f.reason === 'unknown-faction-dropped',
    );
    expect(dropNote?.message).toContain('UNKNOWN_MISSING');
  });

  it('importEntities drops unresolved sentinel tag cleanly even without knownFactionIds', () => {
    const res = importEntities(
      [
        {
          id: 'npc-a',
          type: 'npc',
          name: 'A',
          tags: [`${UNRESOLVED_FACTION_TAG_PREFIX}lost-guild`, 'guard'],
          aiProfile: 'passive',
        },
      ],
      ['zone-entrance'],
    );
    expect(res.placements[0].factionId).toBeUndefined();
    expect(res.placements[0].tags).toEqual(['guard']);
    expect(res.fidelity.some((f) => f.reason === 'unknown-faction-dropped')).toBe(true);
  });
});

describe('F-49e8f281: cycle detection & toJSON guard in cloneAndSortJson and exportToEngine try/catch', () => {
  it('allows shared non-circular references (DAG) as independent clones', () => {
    const shared = { b: 2, a: 1 };
    const input = { left: shared, right: shared };
    const cloned = cloneAndSortJson(input);
    expect(cloned).toEqual({ left: { a: 1, b: 2 }, right: { a: 1, b: 2 } });
    expect(cloned.left).not.toBe(cloned.right);
    expect(cloned.left).not.toBe(shared);
  });

  it('throws TypeError on circular object references', () => {
    const node: Record<string, unknown> = { id: 'a' };
    node.self = node;
    expect(() => cloneAndSortJson(node)).toThrow(TypeError);
  });

  it('throws TypeError on self-returning toJSON()', () => {
    const selfJson: Record<string, unknown> = {};
    selfJson.toJSON = () => selfJson;
    expect(() => cloneAndSortJson(selfJson)).toThrow(TypeError);
  });

  it('throws RangeError on infinite newly-allocated toJSON() recursion', () => {
    const infinite = (): Record<string, unknown> => ({ toJSON: infinite });
    expect(() => cloneAndSortJson(infinite())).toThrow(RangeError);
  });

  it('exportToEngine catches circular refs in raw pass-through arrays and returns ExportError', () => {
    const cyclicHotspot: Record<string, unknown> = {
      id: 'ph-1',
      zoneId: 'zone-entrance',
      pressureType: 'danger',
      baseProbability: 0.5,
      tags: [],
    };
    cyclicHotspot.self = cyclicHotspot;
    const project = {
      ...minimalProject,
      pressureHotspots: [cyclicHotspot],
    } as unknown as WorldProject;

    const result = exportToEngine(project);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('expected ExportError');
    expect(result.errors[0].path).toBe('converter');
    expect(result.errors[0].message).toMatch(/circular/i);
  });

  it('exportToEngine catches throwing toJSON() in assets and returns ExportError', () => {
    const badAsset = {
      id: 'bg-1',
      kind: 'background' as const,
      label: 'BG',
      path: 'bg.png',
      tags: [],
      toJSON() {
        throw new Error('boom-in-toJSON');
      },
    };
    const project = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) => (i === 0 ? { ...z, backgroundId: 'bg-1' } : z)),
      assets: [badAsset],
    } as unknown as WorldProject;

    const result = exportToEngine(project);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('expected ExportError');
    expect(result.errors[0].path).toBe('converter');
    expect(result.errors[0].message).toContain('boom-in-toJSON');
  });
});

describe('F-74e56eb7: assetBindings collected even when project.assets is empty', () => {
  it('collects zone/entity/item/landmark asset IDs when project.assets is empty and emits warning + fidelity', () => {
    const project: WorldProject = {
      ...minimalProject,
      assets: [],
      zones: minimalProject.zones.map((z, i) =>
        i === 0 ? { ...z, backgroundId: 'bg-orphan', tilesetId: 'ts-orphan' } : z,
      ),
      entityPlacements: [
        {
          ...minimalProject.entityPlacements[0],
          portraitId: 'portrait-orphan',
          spriteId: 'sprite-orphan',
        },
      ],
      itemPlacements: [
        {
          itemId: 'item-1',
          name: 'Key',
          zoneId: 'zone-entrance',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
          iconId: 'icon-item-orphan',
        },
      ],
      landmarks: [
        {
          id: 'lm-1',
          name: 'Obelisk',
          zoneId: 'zone-entrance',
          interactionType: 'inspect',
          tags: [],
          iconId: 'icon-lm-orphan',
          gridX: 1,
          gridY: 1,
        },
      ],
    };

    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const bindings = collectAssetBindings(project, warnings, fidelity);

    expect(bindings).toEqual({
      entities: {
        [minimalProject.entityPlacements[0].entityId]: {
          portraitId: 'portrait-orphan',
          spriteId: 'sprite-orphan',
        },
      },
      items: { 'item-1': { iconId: 'icon-item-orphan' } },
      landmarks: { 'lm-1': { iconId: 'icon-lm-orphan' } },
      zones: {
        [minimalProject.zones[0].id]: {
          backgroundId: 'bg-orphan',
          tilesetId: 'ts-orphan',
        },
      },
    });
    expect(warnings.some((w) => w.includes('project.assets is empty'))).toBe(true);
    const entry = fidelity.find((f) => f.reason === 'asset-bindings-without-assets-manifest');
    expect(entry).toBeDefined();
    expect(entry!.domain).toBe('assets');
    expect(entry!.level).toBe('approximated');
    expect(entry!.severity).toBe('warning');
  });

  it('returns undefined with no warning when project.assets is empty and no asset IDs are referenced', () => {
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const bindings = collectAssetBindings(minimalProject, warnings, fidelity);

    expect(bindings).toBeUndefined();
    expect(warnings).toEqual([]);
    expect(fidelity).toEqual([]);
  });
});
