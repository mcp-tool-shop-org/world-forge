// wave12-stage-c-amends.test.ts — Wave 12 Stage C (Humanization) regression tests
// Covers: F-4b060808, F-5a7fa7b7, F-a280bbc0, F-a6024b45, F-e5124a7e.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { writeFile, readFile, rm, mkdtemp, access } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { WorldProject } from '@world-forge/schema';
import {
  exportToEngine,
  importProject,
  importFromExportResult,
  listAiRpgEncounterBlockers,
  listAiRpgEncounterAdjustments,
  listAiRpgDialogueSpeakerBlockers,
  AI_RPG_ENCOUNTER_ANCHOR_TYPES,
  AI_RPG_ENCOUNTER_TYPE_MAP,
  AI_RPG_DROPPED_ENCOUNTER_TYPES,
} from '../index.js';
import { engineMinimalProject as minimalProject } from './fixtures/engine-fixtures.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');
const PKG_JSON_PATH = resolve(__dirname, '../../package.json');
const README_PATH = resolve(__dirname, '../../README.md');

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
let pkgVersion: string;

beforeAll(async () => {
  await access(CLI_PATH);
  const pkg = JSON.parse(await readFile(PKG_JSON_PATH, 'utf-8')) as { version: string };
  pkgVersion = pkg.version;
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-w12-sc-'));
  validProjectPath = join(tmpDir, 'valid-project.json');
  await writeFile(validProjectPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

// ── F-4b060808 ────────────────────────────────────────────────────────────────

describe('F-4b060808: CLI --version/-V/-v, -h, --flag=value, flag guards, USAGE, and import --verbose', () => {
  it.each(['--version', '-V', '-v'])('prints package version on %s and exits 0', async (flag) => {
    const { code, stdout, stderr } = await runCli([flag]);
    expect(code).toBe(0);
    expect(stdout.trim()).toBe(pkgVersion);
    expect(stderr).toBe('');
  });

  it('supports -h alias and documents ProjectBundle, [options], readiness/--strict exit codes, and world-forge-export-godot', async () => {
    const { code, stdout } = await runCli(['-h']);
    expect(code).toBe(0);
    expect(stdout).toContain('Usage: world-forge-export');
    expect(stdout).toContain('world-forge-export --import <file-or-pack-dir> [options]');
    expect(stdout).toContain('world-forge-export --from-pack <pack-dir> [options]');
    expect(stdout).toContain('ProjectBundle');
    expect(stdout).toContain('--version, -V, -v');
    expect(stdout).toContain('--help, -h');
    expect(stdout).toContain('readiness blocker');
    expect(stdout).toContain('--strict');
    expect(stdout).toContain('world-forge-export-godot');
    expect(stdout).toContain('world-forge-export-unreal');
  });

  it('parses --flag=value tokens across --out, --profile, --import, and --from-pack while rejecting empty/swallowed values', async () => {
    const outDir = join(tmpDir, 'eq-export-dir');
    const exp = await runCli([validProjectPath, `--out=${outDir}`, '--profile=debug']);
    expect(exp.code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect('_debug' in contentPack).toBe(false);
    const debugMeta = JSON.parse(await readFile(join(outDir, 'debug.json'), 'utf-8'));
    expect(debugMeta.fidelityVerbose).toBe(true);

    const impOutDir = join(tmpDir, 'eq-import-dir');
    const impPack = await runCli([`--from-pack=${outDir}`, `--out=${impOutDir}`]);
    expect(impPack.code).toBe(0);
    const restored = JSON.parse(await readFile(join(impOutDir, 'world-project.json'), 'utf-8')) as WorldProject;
    expect(restored.zones).toHaveLength(minimalProject.zones.length);

    const impFile = await runCli([`--import=${join(outDir, 'content-pack.json')}`, '--validate-only']);
    expect(impFile.code).toBe(0);
    expect(impFile.stdout).toContain('Validation passed.');

    const emptyOut = await runCli([validProjectPath, '--out=']);
    expect(emptyOut.code).toBe(1);
    expect(emptyOut.stderr).toContain('--out requires a path value');

    const swallowedOut = await runCli([validProjectPath, '--out=--dry-run']);
    expect(swallowedOut.code).toBe(1);
    expect(swallowedOut.stderr).toContain('swallowed flag');
  });

  it('gives an accurate missing-input message without falsely requiring <project.json> to come first', async () => {
    const { code, stderr } = await runCli(['--validate-only']);
    expect(code).toBe(1);
    expect(stderr).toContain('project.json');
    expect(stderr).toContain('--import');
    expect(stderr).toContain('--from-pack');
    expect(stderr).not.toContain('put the project path first');
  });

  it('rejects mutually exclusive --validate-only --dry-run and export-only flags on --import / --from-pack', async () => {
    const bothExport = await runCli([validProjectPath, '--validate-only', '--dry-run']);
    expect(bothExport.code).toBe(1);
    expect(bothExport.stderr).toContain('--validate-only and --dry-run are mutually exclusive');

    const bothImport = await runCli(['--import', validProjectPath, '--validate-only', '--dry-run']);
    expect(bothImport.code).toBe(1);
    expect(bothImport.stderr).toContain('--validate-only and --dry-run are mutually exclusive');

    for (const exportFlag of [['--profile', 'debug'], ['--no-emit-schema-version'], ['--emit-schema-version']]) {
      const badCombo = await runCli(['--import', validProjectPath, '--validate-only', ...exportFlag]);
      expect(badCombo.code).toBe(1);
      expect(badCombo.stderr).toContain('export-only');
    }
  });

  it('honors --verbose on import --dry-run and on import failure (including parse stack)', async () => {
    const dryVerbose = await runCli(['--import', validProjectPath, '--dry-run', '--verbose']);
    expect(dryVerbose.code).toBe(0);
    expect(dryVerbose.stdout).toContain('Dry run');
    expect(dryVerbose.stdout).toContain('Verbose Diagnostics');
    expect(dryVerbose.stdout).toContain('Format: world-project');

    const badJsonPath = join(tmpDir, 'bad-import-syntax.json');
    await writeFile(badJsonPath, '{broken');
    const badJsonVerbose = await runCli(['--import', badJsonPath, '--verbose']);
    expect(badJsonVerbose.code).toBe(1);
    expect(badJsonVerbose.stderr).toContain('SyntaxError');

    const unknownJsonPath = join(tmpDir, 'unknown-import-verbose.json');
    await writeFile(unknownJsonPath, '{"foo":"bar"}');
    const failedImportVerbose = await runCli(['--import', unknownJsonPath, '--verbose']);
    expect(failedImportVerbose.code).toBe(1);
    expect(failedImportVerbose.stderr).toContain('Verbose Diagnostics');
  });
});

// ── F-a280bbc0 ────────────────────────────────────────────────────────────────

describe('F-a280bbc0: import diagnostics, companion file hints, non-duplicate stderr, and --from-pack object checks', () => {
  it('diagnoses companion pack files and near-miss shapes in importProject while preserving required substrings', async () => {
    const packDir = join(tmpDir, 'companion-diag-pack');
    const withAssets: WorldProject = {
      ...minimalProject,
      assets: [{ id: 'bg-1', kind: 'background', label: 'BG', path: 'bg.png', tags: [], packId: 'pk-1' }],
      assetPacks: [{ id: 'pk-1', label: 'Pack 1', version: '1.0.0', tags: [] }],
      zones: minimalProject.zones.map((z, i) => (i === 0 ? { ...z, backgroundId: 'bg-1' } : z)),
    };
    const withAssetsPath = join(tmpDir, 'with-assets-diag.json');
    await writeFile(withAssetsPath, JSON.stringify(withAssets, null, 2));
    const exp = await runCli([withAssetsPath, '--out', packDir]);
    expect(exp.code).toBe(0);

    const companionCases: Array<{ file: string; expectedHint: RegExp }> = [
      { file: 'manifest.json', expectedHint: /GameManifest.*--from-pack/ },
      { file: 'pack-meta.json', expectedHint: /PackMetadata.*--from-pack/ },
      { file: 'fidelity.json', expectedHint: /FidelityReport.*--from-pack/ },
      { file: 'asset-bindings.json', expectedHint: /AssetBindingMap.*--from-pack/ },
      { file: 'assets.json', expectedHint: /assets\.json.*--from-pack/ },
      { file: 'asset-packs.json', expectedHint: /asset-packs\.json.*--from-pack/ },
    ];

    for (const { file, expectedHint } of companionCases) {
      const parsed = JSON.parse(await readFile(join(packDir, file), 'utf-8')) as unknown;
      const res = importProject(parsed);
      expect(res.success).toBe(false);
      if (res.success) continue;
      expect(res.message).toContain('Unrecognized file format');
      expect(res.message).toContain('WorldProject');
      expect(res.message).toContain('ContentPack');
      expect(res.message).toContain('ExportResult');
      expect(res.message).toContain('ProjectBundle');
      expect(res.message).toMatch(expectedHint);
    }

    // Near-miss WorldProject
    const partialWp = importProject({ map: { id: 'm1' }, zones: 'not-an-array' });
    expect(partialWp.success).toBe(false);
    if (!partialWp.success) {
      expect(partialWp.message).toContain('Near-miss WorldProject');
      expect(partialWp.message).toContain('.zones must be an array');
      expect(partialWp.message).toContain('missing .entityPlacements');
    }

    // Near-miss ContentPack
    const partialCp = importProject({ entities: [] });
    expect(partialCp.success).toBe(false);
    if (!partialCp.success) {
      expect(partialCp.message).toContain('Near-miss ContentPack');
      expect(partialCp.message).toContain('missing .zones');
    }
  });

  it('surfaces companion hints on CLI --import without duplicating single-error messages, while keeping multi-field validation lines', async () => {
    const manifestOnlyPath = join(tmpDir, 'standalone-manifest.json');
    await writeFile(
      manifestOnlyPath,
      JSON.stringify({ id: 'g1', ruleset: 'standard', modules: ['traversal-core'], contentPacks: ['g1'] }),
    );
    const res = await runCli(['--import', manifestOnlyPath]);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('GameManifest');
    expect(res.stderr).toContain('--from-pack');
    const nonEmptyLines = res.stderr.trim().split(/\r?\n/).filter(Boolean);
    expect(nonEmptyLines).toHaveLength(1);

    // Schema validation failure still prints individual field error lines
    const invalidWpPath = join(tmpDir, 'invalid-wp-import.json');
    await writeFile(
      invalidWpPath,
      JSON.stringify({ map: { id: '', name: '', gridWidth: 0, gridHeight: 0, tileSize: 0 }, zones: [], entityPlacements: [] }),
    );
    const schemaRes = await runCli(['--import', invalidWpPath]);
    expect(schemaRes.code).toBe(1);
    expect(schemaRes.stderr).toContain('Import failed: WorldProject failed schema validation');
    expect(schemaRes.stderr.trim().split(/\r?\n/).length).toBeGreaterThan(2);
  });

  it('rejects non-object manifest.json and pack-meta.json in --from-pack and programmatic importFromExportResult', async () => {
    const packDir = join(tmpDir, 'bad-meta-manifest-pack');
    await runCli([validProjectPath, '--out', packDir]);
    const validManifestRaw = await readFile(join(packDir, 'manifest.json'), 'utf-8');

    await writeFile(join(packDir, 'manifest.json'), 'null');
    const nullManifest = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(nullManifest.code).toBe(1);
    expect(nullManifest.stderr).toContain('Import failed:');
    expect(nullManifest.stderr).toContain('invalid manifest.json');
    expect(nullManifest.stderr).toContain('got null');

    await writeFile(join(packDir, 'manifest.json'), validManifestRaw);
    await writeFile(join(packDir, 'pack-meta.json'), '[]');
    const arrayPackMeta = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(arrayPackMeta.code).toBe(1);
    expect(arrayPackMeta.stderr).toContain('Import failed:');
    expect(arrayPackMeta.stderr).toContain('invalid pack-meta.json');
    expect(arrayPackMeta.stderr).toContain('got array');

    const exported = exportToEngine(minimalProject);
    if (!exported.success) throw new Error('export failed');
    const progBadManifest = importFromExportResult({ ...exported, manifest: [] as never });
    expect(progBadManifest.success).toBe(false);
    const progBadMeta = importFromExportResult({ ...exported, packMeta: null as never });
    expect(progBadMeta.success).toBe(false);
  });
});

// ── F-a6024b45 ────────────────────────────────────────────────────────────────

describe('F-a6024b45: encounter readiness blocker and drop messages include zoneId, accepted World Forge types, and remediation', () => {
  it('includes zoneId, all 4 native + 7 translated + 2 omitted types in blocker message while keeping validTypes pinned', () => {
    const blockers = listAiRpgEncounterBlockers({
      encounterAnchors: [
        {
          id: 'enc-crypt',
          zoneId: 'zone-cellar',
          encounterType: 'undead-wave',
          enemyIds: [],
          probability: 0.5,
          cooldownTurns: 2,
          tags: [],
        },
        {
          id: 'enc-zoneless',
          zoneId: '',
          encounterType: 'mystery',
          enemyIds: [],
          probability: 0.5,
          cooldownTurns: 2,
          tags: [],
        },
      ],
    });

    expect(blockers).toHaveLength(2);
    expect(blockers[0].validTypes).toBe(AI_RPG_ENCOUNTER_ANCHOR_TYPES);
    expect(blockers[0].message).toContain('in zone "zone-cellar"');
    expect(blockers[0].message).toContain('ambush, patrol, horde, duel');
    for (const wfType of Object.keys(AI_RPG_ENCOUNTER_TYPE_MAP)) {
      expect(blockers[0].message).toContain(wfType);
    }
    for (const droppedType of AI_RPG_DROPPED_ENCOUNTER_TYPES) {
      expect(blockers[0].message).toContain(droppedType);
    }
    expect(blockers[0].message).toContain('zones[].hazardRefs');
    expect(blockers[0].message).toContain('landmarks[]');

    // Empty zoneId does not emit an awkward `in zone ""`
    expect(blockers[1].message).not.toContain('in zone ""');
  });

  it('includes zoneId on translated and dropped encounter adjustments and points dropped types to hazardRefs / landmarks', () => {
    const adjustments = listAiRpgEncounterAdjustments({
      encounterAnchors: [
        {
          id: 'enc-boss-1',
          zoneId: 'zone-throne',
          encounterType: 'boss',
          enemyIds: [],
          probability: 1,
          cooldownTurns: 0,
          tags: [],
        },
        {
          id: 'enc-trap-1',
          zoneId: 'zone-corridor',
          encounterType: 'hazard',
          enemyIds: [],
          probability: 0.5,
          cooldownTurns: 2,
          tags: [],
        },
      ],
    });

    expect(adjustments).toHaveLength(2);
    expect(adjustments[0].message).toContain('in zone "zone-throne"');
    expect(adjustments[0].message).toContain('worldforge-type:boss');
    expect(adjustments[1].message).toContain('in zone "zone-corridor"');
    expect(adjustments[1].message).toContain('left out');
    expect(adjustments[1].message).toContain('zones[].hazardRefs');
    expect(adjustments[1].message).toContain('landmarks[]');
  });
});

// ── F-e5124a7e ────────────────────────────────────────────────────────────────

describe('F-e5124a7e: dialogue speaker readiness blockers suggest entityId matches, explain narrator, bound ID previews, and guide empty node speakers', () => {
  it('suggests matching entityId by display name / suffix, explains narrator on dialogues[].speakers, and handles empty or large entityPlacements', () => {
    // 1. Display name / suffix match + narrator hint
    const nameMatchBlockers = listAiRpgDialogueSpeakerBlockers({
      entityPlacements: [
        { entityId: 'npc-keeper', zoneId: 'zone-entrance', role: 'npc', name: 'The Keeper' },
      ],
      dialogues: [
        {
          id: 'dlg-1',
          speakers: ['Keeper', 'narrator'],
          entryNodeId: 'n1',
          nodes: { n1: { id: 'n1', speaker: 'npc-keeper', text: 'Hi.' } },
        },
      ],
    });
    expect(nameMatchBlockers).toHaveLength(2);
    expect(nameMatchBlockers[0].message).toContain('entityPlacements[].entityId');
    expect(nameMatchBlockers[0].message).toContain('Did you mean entityId "npc-keeper" (name "The Keeper")?');
    expect(nameMatchBlockers[1].message).toContain('nodes.<nodeId>.speaker = "narrator"');

    // 2. Empty entityPlacements[]
    const emptyPlacementsBlockers = listAiRpgDialogueSpeakerBlockers({
      entityPlacements: [],
      dialogues: [
        {
          id: 'dlg-empty-world',
          speakers: ['village-elder'],
          entryNodeId: 'n1',
          nodes: { n1: { id: 'n1', speaker: 'village-elder', text: 'Hi.' } },
        },
      ],
    });
    expect(emptyPlacementsBlockers).toHaveLength(1);
    expect(emptyPlacementsBlockers[0].message).toContain('entityPlacements[] is currently empty');

    // 3. Bounded available entityId preview (>5 entities)
    const manyPlacementsBlockers = listAiRpgDialogueSpeakerBlockers({
      entityPlacements: Array.from({ length: 7 }, (_, i) => ({
        entityId: `npc-${i + 1}`,
        zoneId: 'zone-entrance',
        role: 'npc' as const,
      })),
      dialogues: [
        {
          id: 'dlg-many',
          speakers: ['totally-unknown'],
          entryNodeId: 'n1',
          nodes: { n1: { id: 'n1', speaker: 'npc-1', text: 'Hi.' } },
        },
      ],
    });
    expect(manyPlacementsBlockers).toHaveLength(1);
    expect(manyPlacementsBlockers[0].message).toContain('"npc-1"');
    expect(manyPlacementsBlockers[0].message).toContain('"npc-5"');
    expect(manyPlacementsBlockers[0].message).toContain('(+2 more)');
    expect(manyPlacementsBlockers[0].message).not.toContain('"npc-7"');
  });

  it('provides actionable fix guidance across all empty nodes.<nodeId>.speaker refusal branches', () => {
    const blockers = listAiRpgDialogueSpeakerBlockers({
      entityPlacements: [
        { entityId: 'npc-a', zoneId: 'zone-entrance', role: 'npc' },
        { entityId: 'npc-b', zoneId: 'zone-entrance', role: 'npc', dialogueId: 'dlg-carrier-mismatch' },
      ],
      dialogues: [
        {
          id: 'dlg-zero-speakers',
          speakers: [],
          entryNodeId: 'intro',
          nodes: { intro: { id: 'intro', speaker: '', text: 'Silence.' } },
        },
        {
          id: 'dlg-multi-speakers',
          speakers: ['npc-a', 'npc-b'],
          entryNodeId: 'banter',
          nodes: { banter: { id: 'banter', speaker: '', text: 'Narration line.' } },
        },
        {
          id: 'dlg-carrier-mismatch',
          speakers: ['npc-a'],
          entryNodeId: 'hello',
          nodes: { hello: { id: 'hello', speaker: '', text: 'Wait.' } },
        },
      ],
    });

    expect(blockers).toHaveLength(3);
    expect(blockers[0].message).toContain('dialogues["dlg-zero-speakers"].nodes["intro"].speaker');
    expect(blockers[0].message).toContain('"narrator"');
    expect(blockers[1].message).toContain('dialogues["dlg-multi-speakers"].nodes["banter"].speaker');
    expect(blockers[1].message).toContain('"npc-a", "npc-b"');
    expect(blockers[1].message).toContain('"narrator"');
    expect(blockers[2].carrierEntityId).toBe('npc-b');
    expect(blockers[2].message).toContain('dialogues["dlg-carrier-mismatch"].nodes["hello"].speaker');
    expect(blockers[2].message).toContain('entityPlacements[].dialogueId');
  });
});

// ── F-5a7fa7b7 ────────────────────────────────────────────────────────────────

describe('F-5a7fa7b7: README documents full v5.0.0 programmatic API, CLI flags/semantics, and conversion channels', () => {
  it('covers readiness, export options/fidelity/contentHash, programmatic import, CLI --version/--strict/--from-pack, and v5.0.0 channels', async () => {
    const readme = await readFile(README_PATH, 'utf-8');
    for (const token of [
      'checkAiRpgExportReadiness',
      'exportToEngine',
      'splitExportFailureErrors',
      'importProject',
      'importFromExportResult',
      'importFromContentPack',
      'detectImportFormat',
      'contentHash',
      'losslessPercent',
      '--version, -V, -v',
      '--help, -h',
      '--from-pack',
      '--strict',
      'placements[]',
      'itemPlacements[]',
      'encounterAnchors[]',
      'worldforge-type:',
      'craftingStations[]',
      'strongholds[]',
      'strata[]',
    ]) {
      expect(readme, `README missing ${token}`).toContain(token);
    }
  });
});
