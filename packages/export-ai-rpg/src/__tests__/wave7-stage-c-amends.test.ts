// wave7-stage-c-amends.test.ts — Wave 7 Stage C (health-amend-b) regression tests
// Covers: F-8518b24b, F-2cfe57f4, F-50f1b074, F-727557a0.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { writeFile, readFile, rm, mkdtemp, access } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { WorldProject } from '@world-forge/schema';
import { convertZones } from '../convert-zones.js';
import { importBuildCatalog } from '../import-build-catalog.js';
import { importEntities } from '../import-entities.js';
import { importItems } from '../import-items.js';
import { importFromContentPack, importFromExportResult, exportToEngine, type ContentPack, type FidelityEntry } from '../index.js';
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

describe('F-8518b24b: compileEntryGate handles undefined/non-array gate.conditions without TypeError', () => {
  it('emits dropped fidelity entry and warning when entryGate.conditions is undefined', () => {
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const proj: WorldProject = {
      ...minimalProject,
      zones: [
        {
          ...minimalProject.zones[0],
          entryGate: { mode: 'hard' } as unknown as NonNullable<WorldProject['zones'][0]['entryGate']>,
        },
      ],
    };

    const zones = convertZones(proj, warnings, fidelity);
    expect(zones[0].entryGate).toBeUndefined();
    expect(warnings.some((w) => w.includes('could not be compiled'))).toBe(true);
    expect(fidelity.some((f) => f.reason === 'entry-gate-dropped-unparseable')).toBe(true);
  });

  it('emits dropped fidelity entry when entryGate.conditions is non-array', () => {
    const warnings: string[] = [];
    const fidelity: FidelityEntry[] = [];
    const proj: WorldProject = {
      ...minimalProject,
      zones: [
        {
          ...minimalProject.zones[0],
          entryGate: { conditions: 'flag:open', mode: 'soft' } as unknown as NonNullable<WorldProject['zones'][0]['entryGate']>,
        },
      ],
    };

    const zones = convertZones(proj, warnings, fidelity);
    expect(zones[0].entryGate).toBeUndefined();
    expect(fidelity.some((f) => f.reason === 'entry-gate-dropped-unparseable')).toBe(true);
  });
});

describe('F-2cfe57f4: importBuildCatalog finite numeric guards, string array validation, and discipline placeholder fidelity', () => {
  it('defaults non-finite numeric fields, validates numeric maps/string arrays, and records fidelity for placeholder discipline effects', () => {
    const { catalog, fidelity } = importBuildCatalog({
      packId: 'test-pack',
      statBudget: Number.NaN,
      maxTraits: Number.POSITIVE_INFINITY,
      requiredFlaws: '2' as unknown as number,
      archetypes: [
        {
          id: 'arch-1',
          name: 'Arch',
          description: 'Desc',
          statPriorities: { vigor: 2, broken: Number.NaN, inf: Number.POSITIVE_INFINITY },
          resourceOverrides: { hp: 20, bad: '10' as unknown as number },
          startingTags: ['ok', 42 as unknown as string],
          startingInventory: ['item-a', null as unknown as string],
          grantedVerbs: 'not-an-array' as unknown as string[],
          progressionTreeId: 'tree-1',
        },
      ],
      backgrounds: [
        {
          id: 'bg-1',
          name: 'Bg',
          description: 'Desc',
          statModifiers: { will: 1, bad: Number.NEGATIVE_INFINITY },
          startingTags: 'bad' as unknown as string[],
          factionModifiers: { guild: 5, bad: Number.NaN },
        },
      ],
      traits: [
        {
          id: 'tr-1',
          name: 'Trait',
          description: 'Desc',
          category: 'perk',
          effects: [{ type: 'stat-modifier', stat: 'vigor', amount: Number.NaN }],
          incompatibleWith: ['tr-2', 99 as unknown as string],
        },
      ],
      disciplines: [
        {
          id: 'disc-1',
          name: 'Disc',
          description: 'Desc',
          grantedVerb: 'strike',
          passive: null as never,
          drawback: 'invalid' as never,
          requiredTags: ['req', undefined as unknown as string],
        },
      ],
      crossTitles: [
        { archetypeId: 'arch-1', disciplineId: 'disc-1', title: 'Knight', tags: ['noble', 7 as unknown as string] },
      ],
      entanglements: [
        {
          id: 'ent-1',
          archetypeId: 'arch-1',
          disciplineId: 'disc-1',
          description: 'Desc',
          effects: [{ type: 'stat-modifier', stat: 'will', amount: Number.POSITIVE_INFINITY }],
        },
      ],
    });

    expect(catalog).toBeDefined();
    expect(catalog!.statBudget).toBe(0);
    expect(catalog!.maxTraits).toBe(0);
    expect(catalog!.requiredFlaws).toBe(0);

    expect(catalog!.archetypes[0].statPriorities).toEqual({ vigor: 2 });
    expect(catalog!.archetypes[0].resourceOverrides).toEqual({ hp: 20 });
    expect(catalog!.archetypes[0].startingTags).toEqual(['ok']);
    expect(catalog!.archetypes[0].startingInventory).toEqual(['item-a']);
    expect(catalog!.archetypes[0].grantedVerbs).toEqual([]);

    expect(catalog!.backgrounds[0].statModifiers).toEqual({ will: 1 });
    expect(catalog!.backgrounds[0].startingTags).toEqual([]);
    expect(catalog!.backgrounds[0].factionModifiers).toEqual({ guild: 5 });

    expect(catalog!.traits[0].incompatibleWith).toEqual(['tr-2']);
    expect(catalog!.traits[0].effects[0].amount).toBeUndefined();

    expect(catalog!.disciplines[0].passive).toEqual({ type: 'grant-tag', tag: '' });
    expect(catalog!.disciplines[0].drawback).toEqual({ type: 'grant-tag', tag: '' });
    expect(catalog!.disciplines[0].requiredTags).toEqual(['req']);

    expect(catalog!.crossTitles[0].tags).toEqual(['noble']);
    expect(catalog!.entanglements[0].effects[0].amount).toBeUndefined();

    const reasons = fidelity.map((f) => f.reason);
    expect(reasons.filter((r) => r === 'malformed-number-defaulted')).toHaveLength(3);
    expect(reasons.filter((r) => r === 'malformed-discipline-effect-defaulted')).toHaveLength(2);
    expect(reasons).toContain('malformed-number-dropped');
    expect(reasons).toContain('malformed-string-array-dropped');
    expect(reasons).toContain('malformed-string-array-entry-dropped');
  });
});

describe('F-50f1b074: finite numeric guards and item slot/rarity validation on import', () => {
  it('validates lootTables quantity.min/max, rolls, weight, and rarity with fidelity entries', () => {
    const pack = {
      entities: [],
      zones: [{ id: 'z1', name: 'Z1', neighbors: [], tags: [], light: 5, noise: 1, hazards: [] }],
      lootTables: [
        {
          id: 'lt-1',
          rolls: Number.POSITIVE_INFINITY,
          entries: [
            {
              itemId: 'item-a',
              weight: Number.NaN,
              quantity: { min: 1, max: Number.POSITIVE_INFINITY },
              rarity: 'mythic-bogus',
            },
            {
              itemId: 'item-b',
              weight: 3,
              quantity: { min: 1, max: 4 },
              rarity: 'rare',
            },
          ],
        },
      ],
    } as unknown as ContentPack;

    const res = importFromContentPack(pack);
    expect(res.success).toBe(true);
    if (!res.success) throw new Error(res.message);

    const lt = res.project.lootTables![0];
    expect(lt.rolls).toBeUndefined();
    expect(lt.entries[0].weight).toBe(1);
    expect(lt.entries[0].quantity).toBeUndefined();
    expect(lt.entries[0].rarity).toBeUndefined();
    expect(lt.entries[1]).toMatchObject({ itemId: 'item-b', weight: 3, quantity: { min: 1, max: 4 }, rarity: 'rare' });

    const reasons = new Set(res.fidelityReport.entries.map((f) => f.reason));
    expect(reasons.has('loot-table-rolls-dropped')).toBe(true);
    expect(reasons.has('loot-entry-weight-defaulted')).toBe(true);
    expect(reasons.has('loot-entry-quantity-dropped')).toBe(true);
    expect(reasons.has('invalid-item-rarity-dropped')).toBe(true);
  });

  it('drops non-finite baseStats/baseResources in importEntities with fidelity entries', () => {
    const res = importEntities(
      [
        {
          id: 'npc-1',
          type: 'npc',
          name: 'NPC',
          tags: [],
          baseStats: { vigor: 5, broken: Number.NaN, inf: Number.POSITIVE_INFINITY },
          baseResources: { hp: 20, bad: 'nope' as unknown as number },
        },
      ],
      ['z1'],
    );

    expect(res.placements[0].stats).toEqual({ vigor: 5 });
    expect(res.placements[0].resources).toEqual({ hp: 20 });
    const reasons = res.fidelity.map((f) => f.reason);
    expect(reasons.filter((r) => r === 'malformed-stat-dropped')).toHaveLength(2);
    expect(reasons.filter((r) => r === 'malformed-resource-dropped')).toHaveLength(1);
  });

  it('validates slot/rarity and drops non-finite statModifiers/resourceModifiers in importItems', () => {
    const res = importItems(
      [
        {
          id: 'item-bad',
          name: 'Glitch Blade',
          description: 'Test item.',
          slot: 'invalid-slot' as never,
          rarity: 'not-a-rarity' as never,
          statModifiers: { vigor: 2, bad: Number.NaN },
          resourceModifiers: { hp: Number.NEGATIVE_INFINITY },
        },
      ],
      ['z1'],
    );

    expect(res.placements[0].slot).toBeUndefined();
    expect(res.placements[0].rarity).toBeUndefined();
    expect(res.placements[0].statModifiers).toEqual({ vigor: 2 });
    expect(res.placements[0].resourceModifiers).toBeUndefined();

    const reasons = new Set(res.fidelity.map((f) => f.reason));
    expect(reasons.has('invalid-item-slot-dropped')).toBe(true);
    expect(reasons.has('invalid-item-rarity-dropped')).toBe(true);
    expect(reasons.has('malformed-stat-modifier-dropped')).toBe(true);
    expect(reasons.has('malformed-resource-modifier-dropped')).toBe(true);
  });
});

describe('F-727557a0: manifest.contentHash and pack metadata cross-checks', () => {
  let tmpDir: string;
  let projectPath: string;

  beforeAll(async () => {
    await access(CLI_PATH);
    tmpDir = await mkdtemp(join(tmpdir(), 'wf-w7-sc-'));
    projectPath = join(tmpDir, 'project.json');
    await writeFile(projectPath, JSON.stringify(chapelProject, null, 2));
  });

  afterAll(async () => {
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
  });

  it('importFromExportResult warns and records content-hash-mismatch when manifest.contentHash does not match contentPack', () => {
    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');

    const tampered = {
      ...exported,
      manifest: {
        ...exported.manifest,
        contentHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
      },
    };
    const imported = importFromExportResult(tampered);
    expect(imported.success).toBe(true);
    if (!imported.success) throw new Error(imported.message);

    expect(imported.lossless).toBe(false);
    expect(imported.warnings.some((w) => w.includes('contentHash mismatch'))).toBe(true);
    expect(imported.fidelityReport.entries.some((e) => e.reason === 'content-hash-mismatch')).toBe(true);
  });

  it('CLI --from-pack detects tampered contentHash and mismatched manifest/pack-meta/buildCatalog IDs with remediation hints', async () => {
    const packDir = join(tmpDir, 'tampered-pack');
    const exp = await runCli([projectPath, '--out', packDir]);
    expect(exp.code).toBe(0);

    // Clean pack has zero hash/id mismatch warnings
    const cleanRes = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(cleanRes.code).toBe(0);
    expect(cleanRes.stdout + cleanRes.stderr).not.toContain('contentHash mismatch');
    expect(cleanRes.stdout + cleanRes.stderr).not.toContain('ID mismatch');

    // Tamper content-pack.json zone name + manifest/pack-meta IDs
    const contentPack = JSON.parse(await readFile(join(packDir, 'content-pack.json'), 'utf-8'));
    contentPack.zones[0].name = 'Tampered Zone Name';
    if (contentPack.buildCatalog) contentPack.buildCatalog.packId = 'wrong-catalog-id';
    await writeFile(join(packDir, 'content-pack.json'), JSON.stringify(contentPack, null, 2));

    const packMeta = JSON.parse(await readFile(join(packDir, 'pack-meta.json'), 'utf-8'));
    packMeta.id = 'mismatched-meta-id';
    await writeFile(join(packDir, 'pack-meta.json'), JSON.stringify(packMeta, null, 2));

    const tamperedRes = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(tamperedRes.code).toBe(0);
    const combined = `${tamperedRes.stdout}\n${tamperedRes.stderr}`;
    expect(combined).toContain('contentHash mismatch');
    expect(combined).toContain('re-export');
    expect(combined).toContain('does not match pack-meta.json id');
    expect(combined).toContain('buildCatalog.packId');
    // Verify exactly one contentHash mismatch warning line (not duplicated between loadPackDirectory and importFromExportResult)
    const warningSection = tamperedRes.stdout.split('Fidelity:')[0] ?? tamperedRes.stdout;
    const warningLines = warningSection.split(/\r?\n/).filter((l) => l.includes('contentHash mismatch'));
    expect(warningLines).toHaveLength(1);

    // Under --strict, mismatch fails with exit 1
    const strictRes = await runCli(['--from-pack', packDir, '--validate-only', '--strict']);
    expect(strictRes.code).toBe(1);
    expect(strictRes.stderr).toContain('--strict:');
  });
});
