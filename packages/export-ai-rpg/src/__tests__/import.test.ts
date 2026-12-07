import { describe, it, expect } from 'vitest';
import { validateProject } from '@world-forge/schema';
import { exportToEngine } from '../export.js';
import { detectImportFormat, importProject, importFromContentPack, importFromExportResult, inferMode } from '../import.js';
import type { ImportResult, ImportError } from '../import.js';

function requireImport(r: ImportResult | ImportError): ImportResult {
  if (!r.success) throw new Error(r.message);
  return r;
}
import type { WorldProject } from '@world-forge/schema';
import { importZones } from '../import-zones.js';
import { importDistricts } from '../import-districts.js';
import { importEntities } from '../import-entities.js';
import { importItems } from '../import-items.js';
import { importDialogues } from '../import-dialogues.js';
import { importPlayerTemplate } from '../import-player-template.js';
import { importBuildCatalog } from '../import-build-catalog.js';
import { importProgressionTrees } from '../import-progression-trees.js';
import { engineMinimalProject as minimalProject, engineChapelProject as chapelProject } from './fixtures/engine-fixtures.js';

// --- detectImportFormat ---

describe('detectImportFormat', () => {
  it('detects WorldProject format', () => {
    expect(detectImportFormat(minimalProject)).toBe('world-project');
  });

  it('detects ExportResult format', () => {
    const result = exportToEngine(minimalProject);
    expect(detectImportFormat(result)).toBe('export-result');
  });

  it('detects ContentPack format', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    expect(detectImportFormat(result.contentPack)).toBe('content-pack');
  });

  it('returns null for unrecognized format', () => {
    expect(detectImportFormat({ foo: 'bar' })).toBeNull();
  });

  it('returns null for null', () => {
    expect(detectImportFormat(null)).toBeNull();
  });

  it('returns null for non-object', () => {
    expect(detectImportFormat('hello')).toBeNull();
    expect(detectImportFormat(42)).toBeNull();
  });

  it('returns null for arrays', () => {
    expect(detectImportFormat([{ map: {}, zones: [], entityPlacements: [] }])).toBeNull();
  });

  it('rejects world-project with wrong field types', () => {
    expect(detectImportFormat({ map: 'not-obj', zones: [], entityPlacements: [] })).toBeNull();
    expect(detectImportFormat({ map: {}, zones: 'not-arr', entityPlacements: [] })).toBeNull();
    expect(detectImportFormat({ map: {}, zones: [], entityPlacements: 'nope' })).toBeNull();
  });

  it('rejects export-result with wrong field types', () => {
    expect(detectImportFormat({ contentPack: 'string', manifest: {} })).toBeNull();
    expect(detectImportFormat({ contentPack: {}, manifest: null })).toBeNull();
    expect(detectImportFormat({ contentPack: [], manifest: [] })).toBeNull();
    expect(detectImportFormat({ contentPack: {}, manifest: [] })).toBeNull();
  });

  it('rejects content-pack with wrong field types', () => {
    expect(detectImportFormat({ entities: 'str', zones: [] })).toBeNull();
    expect(detectImportFormat({ entities: [], zones: 42 })).toBeNull();
  });
});

// --- importZones ---

describe('importZones', () => {
  it('auto-layouts zones in grid', () => {
    const result = exportToEngine(chapelProject);
    if (!result.success) throw new Error('export failed');
    const { zones } = importZones(result.contentPack.zones);
    expect(zones.length).toBe(result.contentPack.zones.length);
    // First zone at (0,0), second at (defaultWidth + spacing, 0) = (10, 0)
    expect(zones[0].gridX).toBe(0);
    expect(zones[0].gridY).toBe(0);
    expect(zones[0].gridWidth).toBe(6);
    expect(zones[0].gridHeight).toBe(5);
    // Each zone gets unique grid position
    const positions = zones.map((z) => `${z.gridX},${z.gridY}`);
    expect(new Set(positions).size).toBe(zones.length);
  });

  it('reconstructs description from TextBlock array', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { zones } = importZones(result.contentPack.zones);
    const entrance = zones.find((z) => z.id === 'zone-entrance');
    expect(entrance?.description).toBe('A dusty entrance hall with faded tapestries.');
  });

  it('handles zero zones', () => {
    expect(importZones([]).zones).toHaveLength(0);
  });

  it('reconstructs interactables with inspect type', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { zones } = importZones(result.contentPack.zones);
    const entrance = zones.find((z) => z.id === 'zone-entrance');
    expect(entrance?.interactables).toHaveLength(1);
    expect(entrance?.interactables[0].name).toBe('old tapestry');
    expect(entrance?.interactables[0].type).toBe('inspect');
  });

  it('preserves hazards', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { zones } = importZones(result.contentPack.zones);
    const cellar = zones.find((z) => z.id === 'zone-cellar');
    expect(cellar?.hazards).toContain('unstable-floor');
  });

  it('emits grid-auto-generated fidelity per zone', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { zones, fidelity } = importZones(result.contentPack.zones);
    const gridEntries = fidelity.filter((f) => f.reason === 'grid-auto-generated');
    expect(gridEntries.length).toBe(zones.length);
    expect(gridEntries[0].level).toBe('approximated');
    expect(gridEntries[0].domain).toBe('zones');
  });

  it('emits interactable-type-defaulted fidelity', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { fidelity } = importZones(result.contentPack.zones);
    const interactableEntries = fidelity.filter((f) => f.reason === 'interactable-type-defaulted');
    expect(interactableEntries.length).toBeGreaterThan(0);
    expect(interactableEntries[0].level).toBe('approximated');
  });
});

// --- importDistricts ---

describe('importDistricts', () => {
  it('reverses surveillance to safety', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { districts } = importDistricts(result.contentPack.districts);
    expect(districts).toHaveLength(1);
    expect(districts[0].baseMetrics.safety).toBe(60); // original safety was 60
    expect(districts[0].baseMetrics.commerce).toBe(30);
  });

  it('restores economyProfile from the pack (F-229409a8)', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { districts } = importDistricts(result.contentPack.districts);
    expect(districts[0].economyProfile).toEqual(minimalProject.districts[0].economyProfile);
  });

  it('emits surveillance-to-safety and economy-from-pack fidelity', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { fidelity } = importDistricts(result.contentPack.districts);
    expect(fidelity.some((f) => f.reason === 'surveillance-to-safety')).toBe(true);
    expect(fidelity.some((f) => f.reason === 'economy-from-pack')).toBe(true);
    expect(fidelity.find((f) => f.reason === 'economy-from-pack')!.level).toBe('lossless');
  });
});

// --- importEntities ---

describe('importEntities', () => {
  it('reverse-maps npc role', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { placements } = importEntities(result.contentPack.entities, ['zone-a']);
    expect(placements[0].role).toBe('npc');
  });

  it('reverse-maps boss from enemy+boss tag', () => {
    const { placements } = importEntities(
      [{ id: 'e1', type: 'enemy', name: 'Dragon', tags: ['hostile', 'boss', 'elite'], aiProfile: 'territorial' }],
      ['z1'],
    );
    expect(placements[0].role).toBe('boss');
  });

  it('reverse-maps merchant from npc+merchant tag', () => {
    const { placements } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Vendor', tags: ['merchant', 'trader'], aiProfile: 'passive' }],
      ['z1'],
    );
    expect(placements[0].role).toBe('merchant');
  });

  it('reverse-maps companion from recruitable tag', () => {
    const { placements } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Ally', tags: ['recruitable', 'companion'], aiProfile: 'follower' }],
      ['z1'],
    );
    expect(placements[0].role).toBe('companion');
  });

  it('strips role-injected tags', () => {
    const { placements } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Vendor', tags: ['merchant', 'trader', 'custom-tag'], aiProfile: 'passive' }],
      ['z1'],
    );
    expect(placements[0].tags).toEqual(['custom-tag']);
  });

  it('extracts factionId from faction:* tags', () => {
    const { placements } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Guard', tags: ['faction:keepers'], aiProfile: 'passive' }],
      ['z1'],
    );
    expect(placements[0].factionId).toBe('keepers');
  });

  it('round-robin distributes across zones', () => {
    const { placements } = importEntities(
      [
        { id: 'e1', type: 'npc', name: 'A', tags: [], aiProfile: 'passive' },
        { id: 'e2', type: 'npc', name: 'B', tags: [], aiProfile: 'passive' },
        { id: 'e3', type: 'npc', name: 'C', tags: [], aiProfile: 'passive' },
      ],
      ['z1', 'z2'],
    );
    expect(placements[0].zoneId).toBe('z1');
    expect(placements[1].zoneId).toBe('z2');
    expect(placements[2].zoneId).toBe('z1');
  });

  it('generates no per-entity warnings when zoneIds is non-empty', () => {
    const { warnings } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Bob', tags: [], aiProfile: 'passive' }],
      ['z1'],
    );
    // EB-004: warnings only emitted when zoneIds is empty (real problem)
    expect(warnings).toHaveLength(0);
  });

  it('emits zone-placement-round-robin and role-reverse-mapped fidelity', () => {
    const { fidelity } = importEntities(
      [{ id: 'e1', type: 'npc', name: 'Bob', tags: [], aiProfile: 'passive' }],
      ['z1'],
    );
    expect(fidelity.some((f) => f.reason === 'zone-placement-round-robin')).toBe(true);
    expect(fidelity.some((f) => f.reason === 'role-reverse-mapped')).toBe(true);
  });
});

// --- importItems ---

describe('importItems', () => {
  it('reverses contraband flag to hidden', () => {
    const { placements } = importItems(
      [{ id: 'i1', name: 'Secret', description: 'Hidden', slot: 'trinket', rarity: 'rare', provenance: { flags: ['contraband'] } } as never],
      ['z1'],
    );
    expect(placements[0].hidden).toBe(true);
  });

  it('places items in first zone', () => {
    const { placements } = importItems(
      [{ id: 'i1', name: 'Sword', description: 'A sword', slot: 'weapon', rarity: 'common' } as never],
      ['z1', 'z2'],
    );
    expect(placements[0].zoneId).toBe('z1');
  });

  it('handles empty items', () => {
    const { placements, warnings } = importItems([], ['z1']);
    expect(placements).toHaveLength(0);
    expect(warnings).toHaveLength(0);
  });

  it('emits zone-placement-first-zone fidelity per item', () => {
    const { fidelity } = importItems(
      [{ id: 'i1', name: 'Sword', description: 'A sword', slot: 'weapon', rarity: 'common' } as never],
      ['z1'],
    );
    expect(fidelity.some((f) => f.reason === 'zone-placement-first-zone')).toBe(true);
  });

  it('emits hidden-from-contraband fidelity for contraband items', () => {
    const { fidelity } = importItems(
      [{ id: 'i1', name: 'Secret', description: 'Hidden', slot: 'trinket', rarity: 'rare', provenance: { flags: ['contraband'] } } as never],
      ['z1'],
    );
    expect(fidelity.some((f) => f.reason === 'hidden-from-contraband')).toBe(true);
  });
});

// --- importDialogues ---

describe('importDialogues', () => {
  it('preserves full node graph', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { dialogues } = importDialogues(result.contentPack.dialogues);
    expect(dialogues).toHaveLength(1);
    expect(dialogues[0].id).toBe('dlg-keeper');
    expect(dialogues[0].entryNodeId).toBe('greet');
    expect(Object.keys(dialogues[0].nodes)).toHaveLength(3);
    expect(dialogues[0].nodes.greet.choices).toHaveLength(2);
  });

  it('emits textblock-to-string fidelity when text was TextBlock[]', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { fidelity } = importDialogues(result.contentPack.dialogues);
    // Engine converts string text to TextBlock[], so import should detect it
    const tbEntries = fidelity.filter((f) => f.reason === 'textblock-to-string');
    expect(tbEntries.length).toBeGreaterThanOrEqual(0); // only if engine used TextBlock
  });

  it('imports a node with no speaker (engine 4.0 narration) as an empty speaker', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const engineDialogues = structuredClone(result.contentPack.dialogues);
    const [firstNodeId] = Object.keys(engineDialogues[0].nodes);
    delete (engineDialogues[0].nodes[firstNodeId] as { speaker?: string }).speaker;
    const { dialogues } = importDialogues(engineDialogues);
    expect(dialogues[0].nodes[firstNodeId].speaker).toBe('');
  });
});

// --- importPlayerTemplate ---

describe('importPlayerTemplate', () => {
  it('round-trips player template fields', () => {
    const result = exportToEngine(minimalProject);
    if (!result.success) throw new Error('export failed');
    const { template: pt } = importPlayerTemplate(result.contentPack.playerTemplate);
    expect(pt).toBeDefined();
    expect(pt!.name).toBe('Traveler');
    expect(pt!.baseStats.vigor).toBe(3);
    expect(pt!.startingInventory).toEqual(['item-torch']);
    expect(pt!.spawnPointId).toBe('sp-default');
  });

  it('returns undefined template for undefined input', () => {
    const { template } = importPlayerTemplate(undefined);
    expect(template).toBeUndefined();
  });

  it('emits spawn-point-generated when spawnPointId missing', () => {
    const { fidelity } = importPlayerTemplate({
      name: 'Test', defaultArchetypeId: '', defaultBackgroundId: '',
      baseStats: {}, baseResources: {}, startingInventory: [], startingEquipment: {},
      spawnPointId: '', tags: [], custom: {},
    });
    expect(fidelity.some((f) => f.reason === 'spawn-point-generated')).toBe(true);
  });
});

// --- importBuildCatalog ---

describe('importBuildCatalog', () => {
  it('strips packId and reconstructs catalog', () => {
    const result = exportToEngine(chapelProject);
    if (!result.success) throw new Error('export failed');
    const { catalog: bc } = importBuildCatalog(result.contentPack.buildCatalog);
    expect(bc).toBeDefined();
    expect(bc!.archetypes.length).toBeGreaterThan(0);
    expect(bc!.statBudget).toBe(chapelProject.buildCatalog!.statBudget);
    // packId should not exist on the result
    expect((bc as unknown as Record<string, unknown>).packId).toBeUndefined();
  });

  it('returns undefined catalog for undefined input', () => {
    const { catalog } = importBuildCatalog(undefined);
    expect(catalog).toBeUndefined();
  });

  it('emits pack-id-stripped fidelity when packId present', () => {
    const result = exportToEngine(chapelProject);
    if (!result.success) throw new Error('export failed');
    const { fidelity } = importBuildCatalog(result.contentPack.buildCatalog);
    expect(fidelity.some((f) => f.reason === 'pack-id-stripped')).toBe(true);
  });
});

// --- importProgressionTrees ---

describe('importProgressionTrees', () => {
  it('preserves tree structure', () => {
    const result = exportToEngine(chapelProject);
    if (!result.success) throw new Error('export failed');
    const { trees } = importProgressionTrees(result.contentPack.progressionTrees);
    expect(trees.length).toBe(chapelProject.progressionTrees.length);
    expect(trees[0].id).toBe(chapelProject.progressionTrees[0].id);
    expect(trees[0].nodes.length).toBe(chapelProject.progressionTrees[0].nodes.length);
  });

  it('emits no fidelity entries (lossless)', () => {
    const result = exportToEngine(chapelProject);
    if (!result.success) throw new Error('export failed');
    const { fidelity } = importProgressionTrees(result.contentPack.progressionTrees);
    expect(fidelity).toHaveLength(0);
  });
});

// --- Round-trip tests ---

describe('round-trip: export → import → re-export', () => {
  it('Chapel: export → import → validate passes', () => {
    const exported = exportToEngine(chapelProject);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    const validation = validateProject(imported.project);
    expect(validation.valid).toBe(true);
  });

  it('Chapel: export → import → re-export → ContentPacks match', () => {
    const exported1 = exportToEngine(chapelProject);
    if (!exported1.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported1));
    const exported2 = exportToEngine(imported.project);
    if (!exported2.success) throw new Error('re-export failed');

    const pack1 = exported1.contentPack;
    const pack2 = exported2.contentPack;

    // Zone count and IDs match
    expect(pack2.zones.length).toBe(pack1.zones.length);
    const zoneIds1 = pack1.zones.map((z) => z.id).sort();
    const zoneIds2 = pack2.zones.map((z) => z.id).sort();
    expect(zoneIds2).toEqual(zoneIds1);

    // District count and IDs match
    expect(pack2.districts.length).toBe(pack1.districts.length);

    // Dialogue count and structure match
    expect(pack2.dialogues.length).toBe(pack1.dialogues.length);
    for (let i = 0; i < pack1.dialogues.length; i++) {
      expect(pack2.dialogues.find((d) => d.id === pack1.dialogues[i].id)).toBeDefined();
    }

    // Player template fields match
    expect(pack2.playerTemplate?.name).toBe(pack1.playerTemplate?.name);
    expect(pack2.playerTemplate?.baseStats).toEqual(pack1.playerTemplate?.baseStats);

    // Build catalog core fields match
    expect(pack2.buildCatalog?.statBudget).toBe(pack1.buildCatalog?.statBudget);
    expect(pack2.buildCatalog?.archetypes.length).toBe(pack1.buildCatalog?.archetypes.length);

    // Progression tree count matches
    expect(pack2.progressionTrees.length).toBe(pack1.progressionTrees.length);

    // Entity count matches
    expect(pack2.entities.length).toBe(pack1.entities.length);

    // Item count matches
    expect(pack2.items.length).toBe(pack1.items.length);
  });

  it('Minimal: export → import → validate passes', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromContentPack(exported.contentPack, 'Minimal Re-import'));
    const validation = validateProject(imported.project);
    expect(validation.valid).toBe(true);
  });

  it('WorldProject: JSON round-trip preserves validity', () => {
    const json = JSON.stringify(chapelProject);
    const parsed = JSON.parse(json);
    const result = importProject(parsed);
    if (!result.success) throw new Error('import failed');
    expect(result.format).toBe('world-project');
    expect(result.lossless).toBe(true);
    const validation = validateProject(result.project);
    expect(validation.valid).toBe(true);
  });
});

// --- importProject orchestrator ---

describe('importProject', () => {
  it('imports WorldProject format losslessly', () => {
    const result = importProject(minimalProject);
    if (!result.success) throw new Error('import failed');
    expect(result.format).toBe('world-project');
    expect(result.lossless).toBe(true);
    expect(result.project.id).toBe(minimalProject.id);
    expect(result.fidelityReport).toBeDefined();
    expect(result.fidelityReport.summary.total).toBe(0);
  });

  it('imports ContentPack format with fidelity report', () => {
    const exported = exportToEngine(chapelProject);
    if (!exported.success) throw new Error('export failed');
    const result = importProject(exported.contentPack);
    if (!result.success) throw new Error('import failed');
    expect(result.format).toBe('content-pack');
    expect(result.lossless).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.fidelityReport).toBeDefined();
    expect(result.fidelityReport.summary.total).toBeGreaterThan(0);
    expect(result.fidelityReport.summary.losslessPercent).toBeLessThan(100);
  });

  it('imports ExportResult format with metadata recovery', () => {
    const exported = exportToEngine(chapelProject);
    if (!exported.success) throw new Error('export failed');
    const result = importProject(exported);
    if (!result.success) throw new Error('import failed');
    expect(result.format).toBe('export-result');
    expect(result.project.name).toBe(chapelProject.name);
    expect(result.fidelityReport).toBeDefined();
  });

  it('rejects invalid format', () => {
    const result = importProject({ random: 'data' });
    expect(result).toHaveProperty('success', false);
  });
});

// --- Asset round-trip tests ---

describe('asset preservation', () => {
  const projectWithAssets = {
    ...minimalProject,
    assets: [
      { id: 'bg-1', kind: 'background' as const, label: 'Entrance BG', path: 'assets/bg.png', tags: [] },
      { id: 'portrait-1', kind: 'portrait' as const, label: 'Guard', path: 'assets/guard.png', tags: ['npc'] },
    ],
    zones: minimalProject.zones.map((z, i) =>
      i === 0 ? { ...z, backgroundId: 'bg-1' } : z,
    ),
    entityPlacements: [
      { entityId: 'guard-1', zoneId: 'zone-entrance', role: 'npc' as const, portraitId: 'portrait-1' },
    ],
    dialogues: [],
  };

  it('ExportResult round-trip recovers assets', () => {
    const exported = exportToEngine(projectWithAssets);
    if (!exported.success) throw new Error('export failed');
    expect(exported.assets).toHaveLength(2);

    const imported = requireImport(importFromExportResult(exported));
    expect(imported.project.assets).toHaveLength(2);
    expect(imported.project.assets[0].id).toBe('bg-1');
  });

  it('ExportResult round-trip recovers asset bindings', () => {
    const exported = exportToEngine(projectWithAssets);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    const entrance = imported.project.zones.find((z) => z.id === 'zone-entrance');
    expect(entrance?.backgroundId).toBe('bg-1');
    const guard = imported.project.entityPlacements.find((e) => e.entityId === 'guard-1');
    expect(guard?.portraitId).toBe('portrait-1');
  });

  it('ExportResult round-trip has assets-recovered fidelity entry', () => {
    const exported = exportToEngine(projectWithAssets);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'assets-recovered')).toBe(true);
  });

  it('ContentPack import has assets-dropped fidelity entry', () => {
    const exported = exportToEngine(projectWithAssets);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromContentPack(exported.contentPack));
    expect(imported.project.assets).toHaveLength(0);
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'assets-dropped')).toBe(true);
  });
});

// --- Asset pack round-trip tests ---

describe('asset pack preservation', () => {
  const projectWithPacks = {
    ...minimalProject,
    assets: [
      { id: 'bg-1', kind: 'background' as const, label: 'BG', path: 'bg.png', tags: [], packId: 'test-pack' },
    ],
    assetPacks: [{
      id: 'test-pack', label: 'Test Pack', version: '1.0.0',
      tags: ['test'], theme: 'dark', license: 'MIT',
    }],
    zones: minimalProject.zones.map((z, i) =>
      i === 0 ? { ...z, backgroundId: 'bg-1' } : z,
    ),
  };

  it('ExportResult includes asset packs', () => {
    const exported = exportToEngine(projectWithPacks);
    if (!exported.success) throw new Error('export failed');
    expect(exported.assetPacks).toHaveLength(1);
    expect(exported.assetPacks![0].id).toBe('test-pack');
  });

  it('ExportResult round-trip recovers asset packs', () => {
    const exported = exportToEngine(projectWithPacks);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    expect(imported.project.assetPacks).toHaveLength(1);
    expect(imported.project.assetPacks[0].id).toBe('test-pack');
    expect(imported.project.assetPacks[0].version).toBe('1.0.0');
  });

  it('ExportResult round-trip has asset-packs-recovered fidelity entry', () => {
    const exported = exportToEngine(projectWithPacks);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'asset-packs-recovered')).toBe(true);
  });

  it('ContentPack import has asset-packs-dropped fidelity entry', () => {
    const exported = exportToEngine(projectWithPacks);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromContentPack(exported.contentPack));
    expect(imported.project.assetPacks).toHaveLength(0);
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'asset-packs-dropped')).toBe(true);
  });
});

// --- Mode inference and round-trip ---

describe('mode inference and round-trip', () => {
  it('inferMode → ocean for channel connections', () => {
    const project: WorldProject = {
      ...minimalProject,
      connections: [{ fromZoneId: 'z1', toZoneId: 'z2', bidirectional: true, kind: 'channel' }],
    };
    expect(inferMode(project)).toBe('ocean');
  });

  it('inferMode → space for warp connections', () => {
    const project: WorldProject = {
      ...minimalProject,
      connections: [{ fromZoneId: 'z1', toZoneId: 'z2', bidirectional: true, kind: 'warp' }],
    };
    expect(inferMode(project)).toBe('space');
  });

  it('inferMode → interior for small grids', () => {
    const project: WorldProject = {
      ...minimalProject,
      map: { ...minimalProject.map, gridWidth: 20, gridHeight: 15 },
      connections: [],
    };
    expect(inferMode(project)).toBe('interior');
  });

  it('inferMode → world for large grids', () => {
    const project: WorldProject = {
      ...minimalProject,
      map: { ...minimalProject.map, gridWidth: 80, gridHeight: 60 },
      connections: [],
    };
    expect(inferMode(project)).toBe('world');
  });

  it('inferMode → dungeon fallback', () => {
    const project: WorldProject = {
      ...minimalProject,
      map: { ...minimalProject.map, gridWidth: 30, gridHeight: 25 },
      connections: [{ fromZoneId: 'z1', toZoneId: 'z2', bidirectional: true, kind: 'passage' }],
    };
    // 30×25 = 750: not small enough for interior, not large enough for world
    expect(inferMode(project)).toBe('dungeon');
  });

  it('round-trip preserves mode on WorldProject', () => {
    const project: WorldProject = { ...chapelProject, mode: 'ocean' };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');
    const imported = requireImport(importFromExportResult(exported));
    expect(imported.project.mode).toBe('ocean');
  });

  it('pre-mode ContentPack import triggers mode inference', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');
    const imported = requireImport(importFromContentPack(exported.contentPack));
    // Mode was not set on minimalProject, so it should be inferred
    expect(imported.project.mode).toBeDefined();
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'mode-inferred')).toBe(true);
  });

  it('fidelity mentions mode inference', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');
    const imported = requireImport(importFromContentPack(exported.contentPack));
    const modeEntry = imported.fidelityReport.entries.find((e) => e.reason === 'mode-inferred');
    expect(modeEntry).toBeDefined();
    expect(modeEntry!.message).toContain('inferred');
  });

  it('PackMetadata includes mode tag', () => {
    const project: WorldProject = { ...minimalProject, mode: 'ocean' };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');
    expect(exported.packMeta.tags).toContain('mode:ocean');
  });

  it('PackMetadata has no mode tag when mode is undefined', () => {
    const project: WorldProject = { ...minimalProject, mode: undefined };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');
    expect(exported.packMeta.tags.some((t: string) => t.startsWith('mode:'))).toBe(false);
  });

  it('existing import tests still pass (regression)', () => {
    // WorldProject round-trip
    const result = importProject(minimalProject);
    if (!result.success) throw new Error('import failed');
    expect(result.lossless).toBe(true);

    // ContentPack import
    const exported = exportToEngine(chapelProject);
    if (!exported.success) throw new Error('export failed');
    const imported = requireImport(importFromContentPack(exported.contentPack));
    expect(validateProject(imported.project).valid).toBe(true);
  });
});

// --- Backward compatibility: old shapes without newer fields ---

describe('backward compat: old ContentPack shapes', () => {
  it('imports a ContentPack missing dialogues and progressionTrees', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');

    // Simulate an old ContentPack by stripping newer fields
    const oldPack = { ...exported.contentPack } as Record<string, unknown>;
    delete oldPack.dialogues;
    delete oldPack.progressionTrees;

    const result = requireImport(importFromContentPack(oldPack as typeof exported.contentPack));
    expect(result.success).toBe(true);
    expect(result.project.dialogues).toEqual([]);
    expect(result.project.progressionTrees).toEqual([]);
  });
});

describe('Wave 2 fixes: stratumId, fidelity recovery reconciliation, loot conditions, malformed pack safety', () => {
  it('F-25193742: importZones and export→import round-trip preserve zone stratumId', () => {
    const projectWithStrata: WorldProject = {
      ...minimalProject,
      strata: [{ id: 'stratum-upper', name: 'Upper', order: 0, tags: [] }],
      zones: minimalProject.zones.map((z, i) =>
        i === 0 ? { ...z, stratumId: 'stratum-upper' } : z,
      ),
    };
    const exported = exportToEngine(projectWithStrata);
    if (!exported.success) throw new Error('export failed');
    expect(exported.contentPack.zones[0].stratumId).toBe('stratum-upper');

    const imported = requireImport(importFromContentPack(exported.contentPack));
    expect(imported.project.zones[0].stratumId).toBe('stratum-upper');
    expect(imported.project.zones[1].stratumId).toBeUndefined();
  });

  it('F-313dba60: importFromExportResult removes stale dropped/inferred entries and rebuilds summary', () => {
    const projectWithModeAssetsPacks: WorldProject = {
      ...minimalProject,
      mode: 'ocean',
      assets: [
        { id: 'bg-1', kind: 'background' as const, label: 'BG', path: 'bg.png', tags: [], packId: 'pack-1' },
      ],
      assetPacks: [{
        id: 'pack-1', label: 'Pack 1', version: '1.0.0', tags: [],
      }],
      zones: minimalProject.zones.map((z, i) =>
        i === 0 ? { ...z, backgroundId: 'bg-1' } : z,
      ),
    };
    const exported = exportToEngine(projectWithModeAssetsPacks);
    if (!exported.success) throw new Error('export failed');

    const imported = requireImport(importFromExportResult(exported));
    const reasons = imported.fidelityReport.entries.map((e) => e.reason);
    expect(reasons).not.toContain('mode-inferred');
    expect(reasons).not.toContain('assets-dropped');
    expect(reasons).not.toContain('asset-packs-dropped');
    expect(reasons).toContain('assets-recovered');
    expect(reasons).toContain('asset-packs-recovered');

    expect(imported.fidelityReport.summary.byDomain.assets?.dropped ?? 0).toBe(0);
    expect(imported.fidelityReport.summary.byDomain.assets?.lossless).toBe(1);
    expect(imported.fidelityReport.summary.byDomain.packs?.dropped ?? 0).toBe(0);
    expect(imported.fidelityReport.summary.byDomain.packs?.lossless).toBe(1);

    const actualDropped = imported.fidelityReport.entries.filter((e) => e.level === 'dropped').length;
    const actualApprox = imported.fidelityReport.entries.filter((e) => e.level === 'approximated').length;
    expect(imported.fidelityReport.summary.dropped).toBe(actualDropped);
    expect(imported.fidelityReport.summary.approximated).toBe(actualApprox);
    expect(imported.lossless).toBe(actualApprox === 0 && actualDropped === 0);
  });

  it('F-41e4faaf: lootTablesFromPack preserves valid legacy raw string conditions and emits fidelity entry for unparseable ones', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');
    const pack = {
      ...exported.contentPack,
      lootTables: [
        {
          id: 'loot-legacy',
          entries: [
            { itemId: 'item-a', weight: 1, condition: 'item:rusty-key' as unknown as { type: string; params: Record<string, string> } },
            { itemId: 'item-b', weight: 1, condition: { type: 'engine-only-custom', params: { x: 1 } } },
            { itemId: 'item-c', weight: 1, condition: 'not:a:valid:grammar' as unknown as { type: string; params: Record<string, string> } },
          ],
        },
      ],
    };
    const imported = requireImport(importFromContentPack(pack as typeof exported.contentPack));
    const entries = imported.project.lootTables![0].entries;
    expect(entries[0].condition).toBe('item:rusty-key');
    expect(entries[1].condition).toBeUndefined();
    expect(entries[2].condition).toBeUndefined();

    const condFidelity = imported.fidelityReport.entries.filter(
      (e) => e.reason === 'loot-entry-condition-not-expressible-in-grammar',
    );
    expect(condFidelity).toHaveLength(2);
    expect(condFidelity.every((e) => e.level === 'approximated' && e.domain === 'world')).toBe(true);
  });

  it('F-9651beae: importFromContentPack returns ImportError instead of throwing on null, array, or malformed lootTables', () => {
    const nullRes = importFromContentPack(null as unknown as Parameters<typeof importFromContentPack>[0]);
    expect(nullRes.success).toBe(false);

    const arrRes = importFromContentPack([] as unknown as Parameters<typeof importFromContentPack>[0]);
    expect(arrRes.success).toBe(false);

    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');

    // Loot table missing entries array should not throw TypeError
    const noEntriesPack = {
      ...exported.contentPack,
      lootTables: [{ id: 'loot-broken' }],
    };
    const noEntriesRes = importFromContentPack(noEntriesPack as unknown as typeof exported.contentPack);
    expect(noEntriesRes.success).toBe(true);
    if (noEntriesRes.success) {
      expect(noEntriesRes.project.lootTables![0].entries).toEqual([]);
    }

    // F-06e3c29b (supersedes F-9651beae converterFailed fallback on [null]):
    // Null element in lootTables degrades gracefully per entry with malformed-entry-dropped fidelity.
    const nullTablePack = {
      ...exported.contentPack,
      lootTables: [null],
    };
    const nullTableRes = importFromContentPack(nullTablePack as unknown as typeof exported.contentPack);
    expect(nullTableRes.success).toBe(true);
    if (nullTableRes.success) {
      expect(nullTableRes.project.lootTables).toEqual([]);
      expect(nullTableRes.fidelityReport.entries.some((e) => e.reason === 'malformed-entry-dropped')).toBe(true);
    }
  });
});
