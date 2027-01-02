// wave9-stage-b-amends.test.ts — Wave 9 Stage B (Proactive Robustness) regression tests
// Covers: F-06e3c29b, F-1ccde3cd, F-36ef8817, F-4fb6c531, F-56ad2937, F-7b6d5f1f, F-7c0e49af, F-9bcffb2c, F-cdc8dd23.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { execFile, spawn } from 'node:child_process';
import { writeFile, readFile, rm, mkdtemp, access, readdir } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { applyContentPack, type ContentPack as EngineContentPack } from '@ai-rpg-engine/content-schema';
import { createStandardChannels } from '@ai-rpg-engine/modules';
import { createGame } from '@ai-rpg-engine/starter-fantasy';
import type { WorldProject } from '@world-forge/schema';
import {
  exportToEngine,
  convertPackMeta,
  convertEntities,
  convertItems,
  detectImportFormat,
  importProject,
  importFromContentPack,
  importFromExportResult,
  type ContentPack,
  type FidelityEntry,
} from '../index.js';
import { computeContentHashV2 } from '../content-hash.js';
import { importEntities } from '../import-entities.js';
import { importItems } from '../import-items.js';
import { engineMinimalProject as minimalProject, engineChapelProject as chapelProject } from './fixtures/engine-fixtures.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');

function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((res) => {
    execFile('node', [CLI_PATH, ...args], { timeout: 15_000 }, (error, stdout, stderr) => {
      res({
        code: error?.code !== undefined ? (error.code as unknown as number) : error ? 1 : 0,
        stdout,
        stderr,
      });
    });
  });
}

let tmpDir: string;
let validProjectPath: string;

beforeAll(async () => {
  await access(CLI_PATH);
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-w9-sb-'));
  validProjectPath = join(tmpDir, 'valid-project.json');
  await writeFile(validProjectPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── F-06e3c29b ────────────────────────────────────────────────────────────────

describe('F-06e3c29b: per-entry degradation on malformed/partial elements across 9 converted ContentPack arrays', () => {
  it('filters [null] across all 9 converted arrays and lootTables[].entries without converterFailed crash', () => {
    const base = exportToEngine(minimalProject);
    if (!base.success) throw new Error('base export failed');

    const malformedPack = {
      ...base.contentPack,
      zones: [null, base.contentPack.zones[0], 42],
      districts: [null, base.contentPack.districts[0]],
      entities: [null, base.contentPack.entities[0]],
      placements: [null, base.contentPack.placements[0]],
      items: [null, base.contentPack.items[0]],
      itemPlacements: [null],
      dialogues: [null, base.contentPack.dialogues[0]],
      progressionTrees: [null],
      lootTables: [null, { id: 'lt-1', entries: [null, { itemId: 'item-torch', weight: 2 }] }],
    } as unknown as ContentPack;

    const imported = importFromContentPack(malformedPack);
    expect(imported.success).toBe(true);
    if (!imported.success) throw new Error(imported.message);

    expect(imported.project.zones).toHaveLength(1);
    expect(imported.project.districts).toHaveLength(1);
    expect(imported.project.entityPlacements).toHaveLength(1);
    expect(imported.project.itemPlacements).toHaveLength(1);
    expect(imported.project.dialogues).toHaveLength(1);
    expect(imported.project.lootTables).toHaveLength(1);
    expect(imported.project.lootTables![0].entries).toHaveLength(1);

    const dropped = imported.fidelityReport.entries.filter((e) => e.reason === 'malformed-entry-dropped');
    expect(dropped.length).toBeGreaterThanOrEqual(10);
  });

  it('degrades gracefully on partial objects in dialogues, progressionTrees, districts, and zone description blocks', () => {
    const partialPack = {
      entities: [{}],
      zones: [
        {
          id: 'z1',
          name: 'Z1',
          description: [null, { bad: true }, { text: 'Survived' }],
          exits: [null],
          interactables: [null, 'lever'],
        },
      ],
      districts: [{ id: 'd1', name: 'D1' }],
      dialogues: [{ id: 'dlg-empty' }],
      progressionTrees: [{ id: 'tree-partial', name: 'Partial', currency: 'xp', nodes: [null, { id: 'n1', name: 'N1' }] }],
    } as unknown as ContentPack;

    const imported = importFromContentPack(partialPack);
    expect(imported.success).toBe(true);
    if (!imported.success) throw new Error(imported.message);

    expect(imported.project.zones[0].description).toBe('Survived');
    expect(imported.project.districts[0].zoneIds).toEqual([]);
    expect(imported.project.dialogues[0].nodes).toEqual({});
    expect(imported.project.dialogues[0].speakers).toEqual([]);
    expect(imported.project.progressionTrees[0].nodes).toHaveLength(1);
    expect(imported.project.progressionTrees[0].nodes[0].effects).toEqual([]);

    const reasons = new Set(imported.fidelityReport.entries.map((e) => e.reason));
    expect(reasons.has('malformed-description-block-dropped')).toBe(true);
    expect(reasons.has('missing-zone-ids-defaulted')).toBe(true);
    expect(reasons.has('missing-dialogue-nodes-defaulted')).toBe(true);
    expect(reasons.has('missing-dialogue-speakers-defaulted')).toBe(true);
    expect(reasons.has('missing-node-effects-defaulted')).toBe(true);
  });
});

// ── F-1ccde3cd ────────────────────────────────────────────────────────────────

describe('F-1ccde3cd: quiet console.warn when collectors are passed + convertPackMeta fidelity entries', () => {
  it('suppresses console.warn during exportToEngine and collector-supplied converter calls while keeping legacy no-arg console.warn', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const noisyProject: WorldProject = {
      ...minimalProject,
      genre: 'unrecognized-genre',
      tones: ['unrecognized-tone'],
      difficulty: 'impossible-difficulty',
      description: 'X'.repeat(140),
      itemPlacements: [
        ...minimalProject.itemPlacements,
        {
          itemId: 'item-contraband',
          name: 'Contraband Ration',
          description: 'Explicit desc',
          container: 'crate',
          zoneId: 'zone-entrance',
          hidden: true,
          slot: 'consumable',
        },
      ],
    };

    const exported = exportToEngine(noisyProject);
    expect(exported.success).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();

    if (!exported.success) throw new Error('export failed');
    const reasons = new Set(exported.fidelity.entries.map((e) => e.reason));
    expect(reasons.has('genre-unrecognized-fallback')).toBe(true);
    expect(reasons.has('tones-unrecognized-skipped')).toBe(true);
    expect(reasons.has('tones-fallback-default')).toBe(true);
    expect(reasons.has('difficulty-unrecognized-fallback')).toBe(true);
    expect(reasons.has('tagline-truncated')).toBe(true);

    // Direct converter calls with collectors stay silent on console.warn
    convertEntities(
      {
        ...minimalProject,
        entityPlacements: [{ entityId: 'e1', zoneId: 'zone-entrance', role: 'unknown-role' as never }],
      },
      [],
      [],
    );
    expect(warnSpy).not.toHaveBeenCalled();

    // Legacy single-arg converter call still logs to console.warn
    convertPackMeta({ ...minimalProject, genre: 'unknown-genre' });
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});

// ── F-36ef8817 ────────────────────────────────────────────────────────────────

describe('F-36ef8817: CLI EPIPE handling and flushed non-TTY exit', () => {
  it('exits 0 with no EPIPE/EOF crash when downstream reader closes stdout early on large --import output', async () => {
    const bigProject: WorldProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z, i) => (i === 0 ? { ...z, description: 'Z'.repeat(300_000) } : z)),
    };
    const bigPath = join(tmpDir, 'epipe-large.json');
    await writeFile(bigPath, JSON.stringify(bigProject));

    const outcome = await new Promise<{ code: number | null; stderr: string }>((res, rej) => {
      const child = spawn('node', [CLI_PATH, '--import', bigPath], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      let closedPipe = false;
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.stdout.on('data', () => {
        if (!closedPipe) {
          closedPipe = true;
          child.stdout.destroy();
        }
      });
      child.on('error', rej);
      child.on('close', (code) => {
        res({ code, stderr });
      });
    });

    expect(outcome.code).toBe(0);
    expect(outcome.stderr).not.toMatch(/EPIPE|EOF|Unhandled/i);
  });
});

// ── F-4fb6c531 ────────────────────────────────────────────────────────────────

describe('F-4fb6c531: detectImportFormat & importProject format and validation fixes', () => {
  it('preserves format: project-bundle, surfaces bundleVersion skew, and rejects malformed ProjectBundle cleanly', () => {
    const validBundle = { bundleVersion: 1, project: minimalProject };
    expect(detectImportFormat(validBundle)).toBe('project-bundle');
    const res1 = importProject(validBundle);
    expect(res1.success).toBe(true);
    if (res1.success) {
      expect(res1.format).toBe('project-bundle');
      expect(res1.lossless).toBe(true);
    }

    const aheadBundle = { bundleVersion: 2, project: minimalProject };
    const resAhead = importProject(aheadBundle);
    expect(resAhead.success).toBe(true);
    if (resAhead.success) {
      expect(resAhead.format).toBe('project-bundle');
      expect(resAhead.lossless).toBe(false);
      expect(resAhead.fidelityReport.entries.some((e) => e.reason === 'bundle-version-ahead')).toBe(true);
    }

    const badBundle = { bundleVersion: 1, project: { map: 'not-an-object' } };
    expect(detectImportFormat(badBundle)).toBeNull();
    const resBad = importProject(badBundle);
    expect(resBad.success).toBe(false);
    if (!resBad.success) {
      expect(resBad.message).toContain('Invalid ProjectBundle');
      expect(resBad.message).not.toContain('Unrecognized file format');
    }

    // Cyclic bundle cannot cause infinite recursion
    const cyclic: Record<string, unknown> = { bundleVersion: 1 };
    cyclic.project = cyclic;
    const resCyclic = importProject(cyclic);
    expect(resCyclic.success).toBe(false);
  });

  it('rejects empty { contentPack: {}, manifest: {} } and accepts ContentPack with an extension map property', () => {
    expect(detectImportFormat({ contentPack: {}, manifest: {} })).toBeNull();
    const emptyExportRes = importProject({ contentPack: {}, manifest: {} });
    expect(emptyExportRes.success).toBe(false);
    expect(importFromExportResult({ contentPack: {}, manifest: {} } as never).success).toBe(false);

    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');
    const packWithExtMap = { ...exported.contentPack, map: { extensionHint: 'v5' } };
    expect(detectImportFormat(packWithExtMap)).toBe('content-pack');
    const importedExt = importProject(packWithExtMap);
    expect(importedExt.success).toBe(true);
    if (importedExt.success) {
      expect(importedExt.format).toBe('content-pack');
    }
  });

  it('CLI --from-pack rejects empty {} content-pack.json and omits "Validation passed." when imported.isValid is false', async () => {
    const emptyPackDir = join(tmpDir, 'empty-content-pack-dir');
    const exported = await runCli([validProjectPath, '--out', emptyPackDir]);
    expect(exported.code).toBe(0);
    await writeFile(join(emptyPackDir, 'content-pack.json'), '{}');

    const emptyRes = await runCli(['--from-pack', emptyPackDir, '--validate-only']);
    expect(emptyRes.code).toBe(1);
    expect(emptyRes.stdout).not.toContain('Validation passed.');

    // Valid pack with broken asset binding => imported.success: true, imported.isValid: false
    const invalidRecoveredDir = join(tmpDir, 'invalid-recovered-dir');
    await runCli([validProjectPath, '--out', invalidRecoveredDir]);
    await writeFile(
      join(invalidRecoveredDir, 'asset-bindings.json'),
      JSON.stringify({ zones: { 'zone-entrance': { backgroundId: 'bg-nonexistent' } } }),
    );
    const warnRes = await runCli(['--from-pack', invalidRecoveredDir, '--validate-only']);
    expect(warnRes.stdout).not.toContain('Validation passed.');
    expect(warnRes.stdout).toContain('schema validation warning');
  });
});

// ── F-56ad2937 ────────────────────────────────────────────────────────────────

describe('F-56ad2937: multi-placement preservation and item catalog deduplication', () => {
  it('deduplicates ContentPack.items by itemId while preserving all N entity-carried placements across export -> engine intake -> import', () => {
    const project: WorldProject = {
      ...minimalProject,
      encounterAnchors: [],
      entityPlacements: [
        ...minimalProject.entityPlacements,
        { entityId: 'npc-cellar-guard', name: 'Cellar Guard', zoneId: 'zone-cellar', role: 'npc' },
      ],
      itemPlacements: [
        // Keep item-torch for playerTemplate.startingInventory
        { itemId: 'item-torch', name: 'Torch', zoneId: 'zone-entrance', container: 'npc-keeper', hidden: false, slot: 'tool', rarity: 'common' },
        { itemId: 'item-potion', name: 'Healing Draught', zoneId: 'zone-entrance', container: 'npc-keeper', gridX: 1, gridY: 2, hidden: false, slot: 'trinket', rarity: 'common' },
        { itemId: 'item-potion', name: 'Healing Draught', zoneId: 'zone-cellar', container: 'npc-cellar-guard', gridX: 8, gridY: 9, hidden: false, slot: 'trinket', rarity: 'common' },
      ],
    };

    const exported = exportToEngine(project);
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');

    // Catalog deduplicated: item-torch + item-potion = 2 unique catalog definitions
    expect(exported.contentPack.items.map((i) => i.id)).toEqual(['item-torch', 'item-potion']);
    // All 3 placements emitted
    expect(exported.contentPack.itemPlacements).toHaveLength(3);

    // Real engine intake accepts deduplicated items[] + multi-placement itemPlacements[]
    const game = createGame(71);
    const intake = applyContentPack(game, exported.contentPack as unknown as EngineContentPack, {
      channels: createStandardChannels(),
    });
    expect(intake.ok, JSON.stringify(intake.errors)).toBe(true);
    expect(game.store.state.entities['npc-keeper']?.inventory).toContain('item-potion');
    expect(game.store.state.entities['npc-cellar-guard']?.inventory).toContain('item-potion');

    // Import expands both itemPlacements back into 2 distinct ItemPlacements
    const imported = importFromExportResult(exported);
    expect(imported.success).toBe(true);
    if (!imported.success) throw new Error(imported.message);

    const potions = imported.project.itemPlacements.filter((p) => p.itemId === 'item-potion');
    expect(potions).toHaveLength(2);
    expect(potions.map((p) => ({ zoneId: p.zoneId, container: p.container, gridX: p.gridX, gridY: p.gridY }))).toEqual([
      { zoneId: 'zone-entrance', container: 'npc-keeper', gridX: 1, gridY: 2 },
      { zoneId: 'zone-cellar', container: 'npc-cellar-guard', gridX: 8, gridY: 9 },
    ]);
  });

  it('reports duplicate-item-catalog-conflict when duplicate itemIds carry conflicting catalog attributes', () => {
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const items = convertItems(
      {
        ...minimalProject,
        itemPlacements: [
          { itemId: 'item-ring', name: 'Iron Ring', zoneId: 'zone-entrance', hidden: false, slot: 'accessory', rarity: 'common' },
          { itemId: 'item-ring', name: 'Gold Ring', zoneId: 'zone-cellar', hidden: false, slot: 'accessory', rarity: 'rare' },
        ],
      },
      warnings,
      fidelity,
    );
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('Iron Ring');
    expect(items[0].rarity).toBe('common');
    expect(warnings.some((w) => w.includes('item-ring') && w.includes('conflicting catalog metadata'))).toBe(true);
    expect(fidelity.some((f) => f.reason === 'duplicate-item-catalog-conflict')).toBe(true);
  });

  it('expands 1 blueprint -> N placements in importEntities and flags orphan placements in importEntities & importItems', () => {
    const entityRes = importEntities(
      [{ id: 'guard-template', type: 'npc', name: 'Guard', tags: [], aiProfile: 'passive' }],
      ['z1', 'z2'],
      [
        { entityId: 'guard-template', zoneId: 'z1' },
        { entityId: 'guard-template', zoneId: 'z2', spawnCondition: { type: 'has-flag', params: { id: 'night-watch' } } },
        { entityId: 'unknown-blueprint', zoneId: 'z1' },
      ],
    );
    expect(entityRes.placements).toHaveLength(2);
    expect(entityRes.placements.map((p) => p.zoneId)).toEqual(['z1', 'z2']);
    expect(entityRes.placements[1].spawnCondition).toBe('flag:night-watch');
    expect(entityRes.warnings.some((w) => w.includes('unknown-blueprint'))).toBe(true);
    expect(entityRes.fidelity.some((f) => f.reason === 'orphan-entity-placement-dropped')).toBe(true);

    const itemRes = importItems(
      [{ id: 'coin', name: 'Coin', description: 'An item.', slot: 'trinket', rarity: 'common' }],
      ['z1', 'z2'],
      [
        { itemId: 'coin', entityId: 'e1', zoneId: 'z1', container: 'e1' },
        { itemId: 'coin', entityId: 'e2', zoneId: 'z2', container: 'e2' },
        { itemId: 'ghost-item', entityId: 'e1', zoneId: 'z1' },
      ],
    );
    expect(itemRes.placements).toHaveLength(2);
    expect(itemRes.placements.map((p) => p.zoneId)).toEqual(['z1', 'z2']);
    expect(itemRes.warnings.some((w) => w.includes('ghost-item'))).toBe(true);
    expect(itemRes.fidelity.some((f) => f.reason === 'orphan-item-placement-dropped')).toBe(true);
  });
});

// ── F-7b6d5f1f ────────────────────────────────────────────────────────────────

describe('F-7b6d5f1f: CLI --out directory hygiene, file collision guard, and atomic writes', () => {
  it('removes stale asset sidecars when re-exporting a project without assets into an existing --out directory', async () => {
    const sharedOut = join(tmpDir, 'shared-export-dir');
    const withAssets: WorldProject = {
      ...minimalProject,
      assets: [{ id: 'bg-1', kind: 'background', label: 'Hall', path: 'assets/hall.png', tags: [], packId: 'pack-1' }],
      assetPacks: [{ id: 'pack-1', label: 'Pack 1', version: '1.0.0', tags: [] }],
      zones: minimalProject.zones.map((z, i) => (i === 0 ? { ...z, backgroundId: 'bg-1' } : z)),
    };
    const withAssetsPath = join(tmpDir, 'project-with-assets.json');
    await writeFile(withAssetsPath, JSON.stringify(withAssets, null, 2));

    const first = await runCli([withAssetsPath, '--out', sharedOut]);
    expect(first.code).toBe(0);
    expect(await readdir(sharedOut)).toEqual(
      expect.arrayContaining(['assets.json', 'asset-bindings.json', 'asset-packs.json']),
    );

    // Re-export project WITHOUT assets into the exact same directory
    const second = await runCli([validProjectPath, '--out', sharedOut]);
    expect(second.code).toBe(0);
    const remainingFiles = await readdir(sharedOut);
    expect(remainingFiles).not.toContain('assets.json');
    expect(remainingFiles).not.toContain('asset-bindings.json');
    expect(remainingFiles).not.toContain('asset-packs.json');
    expect(remainingFiles.some((f) => f.endsWith('.tmp'))).toBe(false);

    // Re-importing the directory must not resurrect stale assets
    const reimportedDir = join(tmpDir, 'reimported-clean');
    const imp = await runCli(['--from-pack', sharedOut, '--out', reimportedDir]);
    expect(imp.code).toBe(0);
    const restored = JSON.parse(await readFile(join(reimportedDir, 'world-project.json'), 'utf-8')) as WorldProject;
    expect(restored.assets).toEqual([]);
    expect(restored.assetPacks).toEqual([]);
    expect(restored.zones[0].backgroundId).toBeUndefined();
  });

  it('rejects --out when target path is an existing regular file with an actionable error instead of Fatal EEXIST', async () => {
    const existingFile = join(tmpDir, 'already-a-file.json');
    await writeFile(existingFile, '{"keep":true}');

    const expRes = await runCli([validProjectPath, '--out', existingFile]);
    expect(expRes.code).toBe(1);
    expect(expRes.stderr).toContain('is a file, not a directory');
    expect(expRes.stderr).not.toContain('Fatal:');

    const impRes = await runCli(['--import', validProjectPath, '--out', existingFile]);
    expect(impRes.code).toBe(1);
    expect(impRes.stderr).toContain('is a file, not a directory');
    expect(impRes.stderr).not.toContain('Fatal:');

    expect(await readFile(existingFile, 'utf-8')).toBe('{"keep":true}');
  });
});

// ── F-7c0e49af ────────────────────────────────────────────────────────────────

describe('F-7c0e49af: export -> import round-trip semantic preservation', () => {
  it('preserves enemy role with trader tag and drops faction:UNKNOWN sentinel instead of importing literal "UNKNOWN"', () => {
    const project: WorldProject = {
      ...minimalProject,
      encounterAnchors: [],
      entityPlacements: [
        ...minimalProject.entityPlacements,
        {
          entityId: 'smuggler-bandit',
          name: 'Smuggler Bandit',
          zoneId: 'zone-cellar',
          role: 'enemy',
          tags: ['trader', 'smuggler'],
        },
      ],
    };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');

    // Inject an unmapped faction sentinel onto the blueprint as convertEntities emits for unmapped factions
    const pack = structuredClone(exported.contentPack);
    const banditBp = pack.entities.find((e) => e.id === 'smuggler-bandit')!;
    banditBp.tags = [...(banditBp.tags ?? []), 'faction:UNKNOWN'];

    const imported = importFromContentPack(pack);
    if (!imported.success) throw new Error(imported.message);
    const restoredBandit = imported.project.entityPlacements.find((e) => e.entityId === 'smuggler-bandit')!;
    expect(restoredBandit.role).toBe('enemy');
    expect(restoredBandit.tags).toEqual(['trader', 'smuggler']);
    expect(restoredBandit.factionId).toBeUndefined();
    expect(imported.fidelityReport.entries.some((f) => f.reason === 'unknown-faction-dropped')).toBe(true);
  });

  it('restores worldforge-type:<original> encounter types and strips synthetic tag on import', () => {
    const project: WorldProject = {
      ...minimalProject,
      encounterAnchors: [
        {
          id: 'enc-boss-test',
          zoneId: 'zone-cellar',
          encounterType: 'boss',
          enemyIds: [],
          probability: 0.8,
          cooldownTurns: 3,
          tags: ['crypt'],
        },
        {
          id: 'enc-pirate-test',
          zoneId: 'zone-entrance',
          encounterType: 'pirate',
          enemyIds: [],
          probability: 0.4,
          cooldownTurns: 2,
          tags: [],
        },
      ],
    };
    const exported = exportToEngine(project);
    if (!exported.success) throw new Error('export failed');
    expect(exported.contentPack.encounterAnchors[0].encounterType).toBe('duel');
    expect(exported.contentPack.encounterAnchors[0].tags).toContain('worldforge-type:boss');

    const imported = importFromExportResult(exported);
    if (!imported.success) throw new Error(imported.message);
    expect(imported.project.encounterAnchors[0].encounterType).toBe('boss');
    expect(imported.project.encounterAnchors[0].tags).toEqual(['crypt']);
    expect(imported.project.encounterAnchors[1].encounterType).toBe('pirate');
    expect(imported.project.encounterAnchors[1].tags).toEqual([]);
  });

  it('omits synthesized item descriptions ("An item." / "Found in <container>") on import so re-export emits zero container-drop warning', () => {
    const project: WorldProject = {
      ...minimalProject,
      itemPlacements: [
        {
          itemId: 'item-torch',
          name: 'Torch',
          zoneId: 'zone-entrance',
          container: 'npc-keeper',
          hidden: false,
          slot: 'tool',
          rarity: 'common',
        },
      ],
    };
    const exported1 = exportToEngine(project);
    if (!exported1.success) throw new Error('export 1 failed');
    expect(exported1.contentPack.items[0].description).toBe('Found in npc-keeper');

    const imported = importFromExportResult(exported1);
    if (!imported.success) throw new Error(imported.message);
    expect(imported.project.itemPlacements[0].container).toBe('npc-keeper');
    expect(imported.project.itemPlacements[0].description).toBeUndefined();

    const exported2 = exportToEngine(imported.project);
    if (!exported2.success) throw new Error('export 2 failed');
    expect(
      exported2.fidelity.entries.some((f) => f.reason === 'item-container-dropped-when-description-present'),
    ).toBe(false);
    expect(exported2.contentPack.items[0].description).toBe('Found in npc-keeper');
  });

  it('preserves one-way zone.neighbors directionality and avoids "|" zone ID collisions on legacy packs', () => {
    const legacyPack = {
      entities: [],
      zones: [
        { id: 'a|b', name: 'AB', neighbors: ['c'], tags: [], light: 5, noise: 1, hazards: [] },
        { id: 'c', name: 'C', neighbors: [], tags: [], light: 5, noise: 1, hazards: [] },
        { id: 'a', name: 'A', neighbors: ['b|c'], tags: [], light: 5, noise: 1, hazards: [] },
        { id: 'b|c', name: 'BC', neighbors: ['a'], tags: [], light: 5, noise: 1, hazards: [] },
      ],
    } as unknown as ContentPack;

    const imported = importFromContentPack(legacyPack);
    if (!imported.success) throw new Error(imported.message);
    expect(imported.project.connections).toEqual([
      { fromZoneId: 'a|b', toZoneId: 'c', bidirectional: false },
      { fromZoneId: 'a', toZoneId: 'b|c', bidirectional: true },
    ]);
  });
});

// ── F-9bcffb2c ────────────────────────────────────────────────────────────────

describe('F-9bcffb2c: byte-deterministic ContentPack JSON + deep-cloned ExportResult isolation', () => {
  it('produces byte-identical ContentPack JSON across reversed input dictionary key insertion orders', () => {
    const makeProject = (reverseOrder: boolean): WorldProject => {
      const stats = reverseOrder ? { will: 5, instinct: 3, vigor: 4 } : { vigor: 4, instinct: 3, will: 5 };
      const res = reverseOrder ? { stamina: 6, hp: 12 } : { hp: 12, stamina: 6 };
      const custom = reverseOrder ? { zKey: 'z', aKey: 'a' } : { aKey: 'a', zKey: 'z' };
      const dlgNodes = reverseOrder
        ? {
            farewell: { id: 'farewell', speaker: 'Keeper', text: 'Bye.' },
            greet: {
              id: 'greet',
              speaker: 'Keeper',
              text: 'Hello.',
              choices: [
                {
                  id: 'c1',
                  text: 'Ask',
                  nextNodeId: 'farewell',
                  condition: { type: 'check', params: reverseOrder ? { z: 1, a: 2 } : { a: 2, z: 1 } },
                  effects: [{ type: 'fx', target: 'actor' as const, params: reverseOrder ? { y: 'b', x: 'a' } : { x: 'a', y: 'b' } }],
                },
              ],
            },
          }
        : {
            greet: {
              id: 'greet',
              speaker: 'Keeper',
              text: 'Hello.',
              choices: [
                {
                  id: 'c1',
                  text: 'Ask',
                  nextNodeId: 'farewell',
                  condition: { type: 'check', params: { a: 2, z: 1 } },
                  effects: [{ type: 'fx', target: 'actor' as const, params: { x: 'a', y: 'b' } }],
                },
              ],
            },
            farewell: { id: 'farewell', speaker: 'Keeper', text: 'Bye.' },
          };

      return {
        ...minimalProject,
        districts: [
          {
            ...minimalProject.districts[0],
            economyProfile: {
              supplyCategories: ['food', 'medicine'],
              scarcityDefaults: reverseOrder ? { medicine: 0.5, food: 0.3 } : { food: 0.3, medicine: 0.5 },
            },
          },
        ],
        entityPlacements: [
          {
            ...minimalProject.entityPlacements[0],
            stats,
            resources: res,
            custom,
          },
        ],
        itemPlacements: [
          {
            ...minimalProject.itemPlacements[0],
            statModifiers: stats,
            resourceModifiers: res,
          },
        ],
        dialogues: [
          {
            id: 'dlg-keeper',
            speakers: ['npc-keeper'],
            entryNodeId: 'greet',
            nodes: dlgNodes,
          },
        ],
        playerTemplate: {
          ...minimalProject.playerTemplate!,
          baseStats: stats,
          baseResources: res,
          startingEquipment: reverseOrder ? { weapon: 'item-torch', armor: 'item-torch' } : { armor: 'item-torch', weapon: 'item-torch' },
          custom: reverseOrder ? { z: true, a: 1 } : { a: 1, z: true },
        },
      };
    };

    const expA = exportToEngine(makeProject(false));
    const expB = exportToEngine(makeProject(true));
    if (!expA.success || !expB.success) throw new Error('export failed');

    expect(expA.manifest.contentHash).toBe(expB.manifest.contentHash);
    expect(JSON.stringify(expA.contentPack, null, 2)).toBe(JSON.stringify(expB.contentPack, null, 2));
  });

  it('deep-clones arrays/objects so mutating ExportResult never mutates WorldProject, and normalizes toJSON values before hashing', () => {
    const source = structuredClone(chapelProject);
    source.assets = [{ id: 'bg-1', kind: 'background', label: 'BG', path: 'bg.png', tags: ['orig'], packId: 'pk-1' }];
    source.assetPacks = [{ id: 'pk-1', label: 'PK', version: '1.0.0', tags: ['orig'] }];
    source.zones[0].backgroundId = 'bg-1';
    // Attach an extra Date property on a SIM_AFFECTING_KEYS object (encounterAnchors) to verify toJSON normalization before computeContentHash
    (source.encounterAnchors[0] as unknown as Record<string, unknown>).stampedAt = new Date('2026-06-01T00:00:00.000Z');

    const snapshot = JSON.stringify(source);
    const exported = exportToEngine(source);
    if (!exported.success) throw new Error('export failed');

    // Hash on in-memory contentPack must match hash after JSON round-trip
    const roundTrippedPack = JSON.parse(JSON.stringify(exported.contentPack)) as ContentPack;
    expect(exported.manifest.contentHash).toBe(computeContentHashV2(roundTrippedPack));

    // Mutate every surface on ExportResult
    exported.contentPack.zones[0].tags!.push('MUTATED');
    exported.contentPack.zones[0].neighbors!.push('MUTATED');
    exported.contentPack.districts[0].zoneIds.push('MUTATED');
    exported.contentPack.districts[0].tags.push('MUTATED');
    exported.contentPack.dialogues[0].speakers.push('MUTATED');
    exported.contentPack.progressionTrees[0].nodes[0].effects[0].params.mutated = 999;
    exported.contentPack.buildCatalog!.archetypes[0].startingTags.push('MUTATED');
    exported.contentPack.factionPresences.push({ factionId: 'mut', districtIds: [], influence: 0, alertLevel: 0 });
    exported.assets![0].tags.push('MUTATED');
    exported.assetPacks![0].tags.push('MUTATED');

    expect(JSON.stringify(source)).toBe(snapshot);
  });
});

// ── F-cdc8dd23 ────────────────────────────────────────────────────────────────

describe('F-cdc8dd23: CLI positional args, sidecar shape validation, UTF-8 BOM, directory hint, and size guard', () => {
  it('rejects extra positional arguments with a hint toward --out', async () => {
    const unwantedDir = join(tmpDir, 'positional-out');
    const res = await runCli([validProjectPath, unwantedDir]);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('unexpected extra positional argument');
    expect(res.stderr).toContain('--out');
  });

  it('rejects wrong-shaped sidecar files in --from-pack and removes fidelity.json from --from-pack help text', async () => {
    const helpRes = await runCli(['--help']);
    expect(helpRes.code).toBe(0);
    expect(helpRes.stdout).not.toMatch(/Reads sidecar fidelity\.json/);

    const packDir = join(tmpDir, 'bad-sidecar-pack');
    await runCli([validProjectPath, '--out', packDir]);

    await writeFile(join(packDir, 'assets.json'), '{"not":"an-array"}');
    const badAssets = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(badAssets.code).toBe(1);
    expect(badAssets.stderr).toContain('invalid sidecar assets.json');

    await rm(join(packDir, 'assets.json'), { force: true });
    await writeFile(join(packDir, 'asset-bindings.json'), '["not-an-object"]');
    const badBindings = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(badBindings.code).toBe(1);
    expect(badBindings.stderr).toContain('invalid sidecar asset-bindings.json');

    await rm(join(packDir, 'asset-bindings.json'), { force: true });
    await writeFile(join(packDir, 'asset-packs.json'), '123');
    const badPacks = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(badPacks.code).toBe(1);
    expect(badPacks.stderr).toContain('invalid sidecar asset-packs.json');
  });

  it('accepts UTF-8 BOM JSON inputs, hints --import/--from-pack when given a directory, and rejects >50MB inputs', async () => {
    // 1. UTF-8 BOM
    const bomPath = join(tmpDir, 'utf8-bom-project.json');
    await writeFile(bomPath, `\uFEFF${JSON.stringify(minimalProject, null, 2)}`, 'utf-8');
    const bomExport = await runCli([bomPath, '--validate-only']);
    expect(bomExport.code).toBe(0);
    expect(bomExport.stdout).toContain('Validation passed.');

    const bomImport = await runCli(['--import', bomPath, '--validate-only']);
    expect(bomImport.code).toBe(0);
    expect(bomImport.stdout).toContain('Validation passed.');

    // 2. Directory passed as <project.json>
    const packDir = join(tmpDir, 'dir-as-project');
    await runCli([validProjectPath, '--out', packDir]);
    const dirErr = await runCli([packDir]);
    expect(dirErr.code).toBe(1);
    expect(dirErr.stderr).toContain('is a directory');
    expect(dirErr.stderr).toContain('--import');
    expect(dirErr.stderr).toContain('--from-pack');

    // 3. Oversized >50 MiB file rejected cleanly via stat.size before buffering
    const hugePath = join(tmpDir, 'oversized.json');
    await writeFile(hugePath, Buffer.alloc(50 * 1024 * 1024 + 1024, 0x20));
    try {
      const hugeRes = await runCli([hugePath, '--validate-only']);
      expect(hugeRes.code).toBe(1);
      expect(hugeRes.stderr).toContain('exceeds the');
    } finally {
      await rm(hugePath, { force: true });
    }
  });
});
