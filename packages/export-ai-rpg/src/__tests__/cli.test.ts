import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile, spawn } from 'node:child_process';
import { writeFile, readFile, rename, rm, mkdtemp, access } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { splitExportFailureErrors, type ExportError } from '../export.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { invalidOrphanProject } from '../../../schema/src/__tests__/fixtures/invalid-orphan.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');

beforeAll(async () => {
  try {
    await access(CLI_PATH);
  } catch {
    throw new Error(`CLI binary not found at ${CLI_PATH}. Run "npm run build" first.`);
  }
});

function runCli(args: string[], extraEnv?: NodeJS.ProcessEnv): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile('node', [CLI_PATH, ...args], { timeout: 10_000, env: extraEnv ? { ...process.env, ...extraEnv } : process.env }, (error, stdout, stderr) => {
      resolve({ code: error?.code !== undefined ? (error.code as unknown as number) : error ? 1 : 0, stdout, stderr });
    });
  });
}

let tmpDir: string;
let validJsonPath: string;
let aiRpgValidJsonPath: string;
let invalidJsonPath: string;
let badJsonPath: string;

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-cli-'));
  validJsonPath = join(tmpDir, 'valid.json');
  aiRpgValidJsonPath = join(tmpDir, 'ai-rpg-valid.json');
  invalidJsonPath = join(tmpDir, 'invalid.json');
  badJsonPath = join(tmpDir, 'bad.json');
  await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
  await writeFile(
    aiRpgValidJsonPath,
    JSON.stringify(
      {
        ...minimalProject,
        encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({
          ...ea,
          encounterType: 'patrol',
        })),
        dialogues: minimalProject.dialogues.map((d) => ({
          ...d,
          speakers: ['npc-keeper'],
        })),
      },
      null,
      2,
    ),
  );
  await writeFile(invalidJsonPath, JSON.stringify(invalidOrphanProject, null, 2));
  await writeFile(badJsonPath, 'not json at all {{{');
});

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe('CLI: world-forge-export', () => {
  it('shows help with --help', async () => {
    const { stdout } = await runCli(['--help']);
    expect(stdout).toContain('Usage: world-forge-export');
    expect(stdout).toContain('--validate-only');
    expect(stdout).toContain('--dry-run');
    expect(stdout).toContain('--profile');
    expect(stdout).toContain('--verbose');
    expect(stdout).toContain('--import');
    expect(stdout).toContain('--from-pack');
    expect(stdout).toContain('fidelity.json');
    expect(stdout).toContain('Produces (under --out)');
    expect(stdout).toContain('unknown option');
    expect(stdout).toContain('mutually exclusive with --out');
  });

  it('shows help with no args', async () => {
    const { stdout } = await runCli([]);
    expect(stdout).toContain('Usage: world-forge-export');
  });

  it('validates a valid project with --validate-only', async () => {
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--validate-only']);
    expect(code).toBe(0);
    expect(stdout).toContain('Validation passed');
  });

  it('E2: --validate-only reports non-engine encounterType blocker by anchor id and exits non-zero', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--validate-only']);
    expect(code).toBe(1);
    expect(stderr).toContain('enc-cellar');
    expect(stderr).toContain('ambush');
    expect(stderr).toContain('patrol');
    expect(stderr).toContain('horde');
    expect(stderr).toContain('duel');
  });

  it('rejects an invalid project with exit code 1', async () => {
    const { code, stderr } = await runCli([invalidJsonPath]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('Validation failed');
  });

  it('rejects invalid JSON with exit code 1', async () => {
    const { code, stderr } = await runCli([badJsonPath]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('not valid JSON');
    // F-a7f30487: keep the parser's own location text, not just the wrapper.
    expect(stderr).toMatch(/Unexpected token|position/);
  });

  it('rejects missing file with exit code 1', async () => {
    const { code, stderr } = await runCli([join(tmpDir, 'missing.json')]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('cannot read');
  });

  // AIR-A-002: --out requires a path value (cli.ts lines 31-34)
  it('rejects --out with no value with exit code 1', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--out']);
    expect(code).not.toBe(0);
    expect(stderr).toContain('requires a path');
  });

  it('exports output files with --out', async () => {
    const outDir = join(tmpDir, 'export-out');
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Exported to');

    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(contentPack.zones).toBeDefined();
    expect(contentPack.entities).toBeDefined();

    const manifest = JSON.parse(await readFile(join(outDir, 'manifest.json'), 'utf-8'));
    expect(manifest).toBeDefined();

    const packMeta = JSON.parse(await readFile(join(outDir, 'pack-meta.json'), 'utf-8'));
    expect(packMeta).toBeDefined();

    // F-3162133c: --out always writes fidelity.json next to the three pack files.
    const fidelity = JSON.parse(await readFile(join(outDir, 'fidelity.json'), 'utf-8'));
    expect(fidelity.entries).toBeDefined();
    expect(Array.isArray(fidelity.entries)).toBe(true);
  });

  it('AI RPG export with non-engine encounterType blocker prints to stderr, exits 1, and writes no files', async () => {
    const outDir = join(tmpDir, 'export-blocked-out');
    const { code, stderr } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(1);
    expect(stderr).toContain('AI RPG export blocked:');
    expect(stderr).toContain('enc-cellar');
    expect(stderr).toContain('undead');
    expect(stderr).toContain('ambush');
    let existed = true;
    try {
      await access(outDir);
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  it('AI RPG export prints every encounter blocker to stderr across --out and --dry-run', async () => {
    const multiBlockerPath = join(tmpDir, 'multi-blocker.json');
    await writeFile(
      multiBlockerPath,
      JSON.stringify(
        {
          ...minimalProject,
          encounterAnchors: [
            { id: 'enc-one', zoneId: 'zone-cellar', encounterType: 'combat', enemyIds: [], probability: 0.5, cooldownTurns: 2, tags: [] },
            { id: 'enc-two', zoneId: 'zone-cellar', encounterType: 'skirmish', enemyIds: [], probability: 0.5, cooldownTurns: 2, tags: [] },
          ],
        },
        null,
        2,
      ),
    );
    const outDir = join(tmpDir, 'export-multi-blocked-out');
    const outRes = await runCli([multiBlockerPath, '--out', outDir]);
    expect(outRes.code).toBe(1);
    expect(outRes.stderr).toContain('enc-one');
    expect(outRes.stderr).toContain('combat');
    expect(outRes.stderr).toContain('enc-two');
    expect(outRes.stderr).toContain('skirmish');

    const dryRes = await runCli([multiBlockerPath, '--dry-run']);
    expect(dryRes.code).toBe(1);
    expect(dryRes.stderr).toContain('enc-one');
    expect(dryRes.stderr).toContain('enc-two');
  });

  it('F-3162133c: --out writes assets.json / asset-bindings.json when the project has assets', async () => {
    const withAssets = {
      ...minimalProject,
      encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({
        ...ea,
        encounterType: 'patrol',
      })),
      dialogues: minimalProject.dialogues.map((d) => ({
        ...d,
        speakers: ['npc-keeper'],
      })),
      assets: [{ id: 'bg-1', kind: 'background', label: 'Hall', path: 'assets/hall.png', tags: [] }],
      zones: minimalProject.zones.map((z: (typeof minimalProject.zones)[number], i: number) =>
        i === 0 ? { ...z, backgroundId: 'bg-1' } : z,
      ),
    };
    const assetsJsonPath = join(tmpDir, 'with-assets.json');
    await writeFile(assetsJsonPath, JSON.stringify(withAssets, null, 2));
    const outDir = join(tmpDir, 'export-assets-sidecars');
    const { code } = await runCli([assetsJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const assets = JSON.parse(await readFile(join(outDir, 'assets.json'), 'utf-8'));
    expect(assets[0].id).toBe('bg-1');
    const bindings = JSON.parse(await readFile(join(outDir, 'asset-bindings.json'), 'utf-8'));
    expect(bindings.zones['zone-entrance'].backgroundId).toBe('bg-1');
  });

  it('F-c5ed434d: --import of a pack directory writes world-project.json', async () => {
    const packDir = join(tmpDir, 'export-for-import');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', packDir]);
    expect(exportCode).toBe(0);
    const importDir = join(tmpDir, 'imported-project');
    const { code, stdout } = await runCli(['--from-pack', packDir, '--out', importDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Imported to');
    expect(stdout).toContain('world-project.json');
    const project = JSON.parse(await readFile(join(importDir, 'world-project.json'), 'utf-8'));
    expect(Array.isArray(project.zones)).toBe(true);
    expect(project.zones.length).toBeGreaterThan(0);
    expect(Array.isArray(project.spawnPoints)).toBe(true);
    expect(project.spawnPoints.length).toBeGreaterThan(0);
  });

  it('F-c5ed434d: --import of a ContentPack JSON file is accepted', async () => {
    const packDir = join(tmpDir, 'export-for-import-file');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', packDir]);
    expect(exportCode).toBe(0);
    const importDir = join(tmpDir, 'imported-from-file');
    const { code, stdout } = await runCli(['--import', join(packDir, 'content-pack.json'), '--out', importDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Imported to');
    const project = JSON.parse(await readFile(join(importDir, 'world-project.json'), 'utf-8'));
    expect(project.zones.length).toBeGreaterThan(0);
  });

  it('F-c5ed434d: --import without --out writes WorldProject JSON to stdout', async () => {
    const packDir = join(tmpDir, 'export-for-import-stdout');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', packDir]);
    expect(exportCode).toBe(0);
    const { code, stdout } = await runCli(['--import', join(packDir, 'content-pack.json')]);
    expect(code).toBe(0);
    const project = JSON.parse(stdout.split('\nWarnings:')[0] || stdout);
    expect(Array.isArray(project.zones)).toBe(true);
  });

  it('F-c5ed434d: unknown --import is NOT still an unknown-option error', async () => {
    const { code, stderr } = await runCli(['--import']);
    expect(code).not.toBe(0);
    expect(stderr).not.toContain("unknown option '--import'");
    expect(stderr).toContain('--import requires a path');
  });

  // AIR-FT-001: --profile flag
  it('defaults to release profile (no _debug in content-pack.json and no debug.json sidecar)', async () => {
    const outDir = join(tmpDir, 'export-profile-default');
    const { code } = await runCli([aiRpgValidJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect('_debug' in contentPack).toBe(false);
    await expect(access(join(outDir, 'debug.json'))).rejects.toThrow();
  });

  it('--profile debug writes debug.json beside content-pack.json without polluting content-pack.json', async () => {
    const outDir = join(tmpDir, 'export-profile-debug');
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--out', outDir, '--profile', 'debug']);
    expect(code).toBe(0);
    expect(stdout).toContain('debug.json');
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect('_debug' in contentPack).toBe(false);
    const debugMeta = JSON.parse(await readFile(join(outDir, 'debug.json'), 'utf-8'));
    expect(debugMeta.fidelityVerbose).toBe(true);
    expect(debugMeta.sourceProjectId).toBeTruthy();
    expect(debugMeta.schemaVersion).toBeTruthy();
    expect(debugMeta.timestamp).toBeTruthy();

    // Re-exporting with release profile purges stale debug.json sidecar.
    const releaseRes = await runCli([aiRpgValidJsonPath, '--out', outDir, '--profile', 'release']);
    expect(releaseRes.code).toBe(0);
    await expect(access(join(outDir, 'debug.json'))).rejects.toThrow();
  });

  it('rejects --profile with no value', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--profile']);
    expect(code).not.toBe(0);
    expect(stderr).toContain('--profile requires a value');
  });

  it('rejects unknown --profile value', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--profile', 'wobbly']);
    expect(code).not.toBe(0);
    expect(stderr).toContain("--profile must be 'release' or 'debug'");
  });

  // AIR-FT-005: --dry-run
  it('--dry-run does NOT create the output dir', async () => {
    const outDir = join(tmpDir, 'export-dry-run-should-not-exist');
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--dry-run']);
    expect(code).toBe(0);
    expect(stdout).toContain('Dry run');
    expect(stdout).toContain('bytes');

    // The default output dir would be ./export — but we never requested --out,
    // so the behavior we assert is: the explicit outDir wasn't created.
    let existed = true;
    try {
      await access(outDir);
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  it('--dry-run is mutually exclusive with --out', async () => {
    const outDir = join(tmpDir, 'export-dry-run-conflict');
    const { code, stderr } = await runCli([validJsonPath, '--dry-run', '--out', outDir]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('mutually exclusive');
    // Confirm the outDir was never created.
    let existed = true;
    try {
      await access(outDir);
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  // AIR-FT-005: --emit-schema-version (default on) / --no-emit-schema-version
  it('puts schemaVersion in the ContentPack by default', async () => {
    const outDir = join(tmpDir, 'export-schemaver-on');
    const { code } = await runCli([aiRpgValidJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(typeof contentPack.schemaVersion).toBe('string');
    expect(contentPack.schemaVersion.length).toBeGreaterThan(0);
  });

  it('--no-emit-schema-version strips schemaVersion from the ContentPack', async () => {
    const outDir = join(tmpDir, 'export-schemaver-off');
    const { code } = await runCli([aiRpgValidJsonPath, '--out', outDir, '--no-emit-schema-version']);
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(contentPack.schemaVersion).toBeUndefined();
  });

  // F-4ac43db0: --emit-schema-version wins over --no-emit-schema-version and env
  it('--emit-schema-version wins over --no-emit-schema-version when both appear', async () => {
    const outDir = join(tmpDir, 'export-schemaver-force-on');
    const { code } = await runCli([aiRpgValidJsonPath, '--out', outDir, '--no-emit-schema-version', '--emit-schema-version']);
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(typeof contentPack.schemaVersion).toBe('string');
    expect(contentPack.schemaVersion.length).toBeGreaterThan(0);
  });

  it('WORLD_FORGE_EMIT_SCHEMA_VERSION=0 strips schemaVersion unless --emit-schema-version is set', async () => {
    const outDir = join(tmpDir, 'export-schemaver-env-off');
    const { code } = await runCli([aiRpgValidJsonPath, '--out', outDir], { WORLD_FORGE_EMIT_SCHEMA_VERSION: '0' });
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(contentPack.schemaVersion).toBeUndefined();
  });

  it('--emit-schema-version overrides WORLD_FORGE_EMIT_SCHEMA_VERSION=0', async () => {
    const outDir = join(tmpDir, 'export-schemaver-env-override');
    const { code } = await runCli(
      [aiRpgValidJsonPath, '--out', outDir, '--emit-schema-version'],
      { WORLD_FORGE_EMIT_SCHEMA_VERSION: '0' },
    );
    expect(code).toBe(0);
    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf-8'));
    expect(typeof contentPack.schemaVersion).toBe('string');
  });

  // F-82e1add2: --out followed by another flag is a swallowed flag, not a path
  it('rejects --out --profile debug (swallowed flag) with exit code 1', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--out', '--profile', 'debug']);
    expect(code).not.toBe(0);
    expect(stderr).toContain('--profile');
    expect(stderr).toMatch(/swallowed flag/);
    let existed = true;
    try {
      await access(join(tmpDir, '--profile'));
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  // F-08ce4899: unknown flags are errors, not silent no-ops
  it('F-43fdcc72: --strict is a known flag (exits 1 when the fixture has warnings)', async () => {
    const outDir = join(tmpDir, 'export-strict-known');
    const { code, stderr } = await runCli([aiRpgValidJsonPath, '--out', outDir, '--strict']);
    expect(stderr).not.toContain("unknown option '--strict'");
    expect(code).toBe(1);
    expect(stderr).toContain('--strict:');
  });

  it('rejects unknown option --pretty with exit code 1 and does not write a pack', async () => {
    const outDir = join(tmpDir, 'export-pretty-should-not-exist');
    const { code, stderr } = await runCli([validJsonPath, '--out', outDir, '--pretty']);
    expect(code).not.toBe(0);
    expect(stderr).toContain("unknown option '--pretty'");
    let existed = true;
    try {
      await access(outDir);
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  // F-608e5fc5: --validate-only is mutually exclusive with --out (same as --dry-run)
  it('--validate-only is mutually exclusive with --out and does not create the out dir', async () => {
    const outDir = join(tmpDir, 'export-validate-only-conflict');
    const { code, stderr } = await runCli([validJsonPath, '--validate-only', '--out', outDir]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('mutually exclusive');
    expect(stderr).toContain('--validate-only');
    let existed = true;
    try {
      await access(outDir);
    } catch {
      existed = false;
    }
    expect(existed).toBe(false);
  });

  // F-b2103ece: flag-first is not ENOENT on a path named --validate-only
  it('accepts --validate-only before the project path', async () => {
    const { code, stdout, stderr } = await runCli(['--validate-only', aiRpgValidJsonPath]);
    expect(code).toBe(0);
    expect(stdout).toContain('Validation passed');
    expect(stderr).not.toMatch(/ENOENT/);
    expect(stderr).not.toMatch(/cannot read "--validate-only"/);
  });

  it('rejects a leading flag with no project path (does not ENOENT the flag)', async () => {
    const { code, stderr } = await runCli(['--validate-only']);
    expect(code).not.toBe(0);
    expect(stderr).toMatch(/project\.json|first/);
    expect(stderr).not.toMatch(/ENOENT/);
    expect(stderr).not.toMatch(/cannot read "--validate-only"/);
  });

  // F-a7f30487: truncated JSON keeps the parser's position text
  it('rejects truncated JSON naming the parser position', async () => {
    const truncatedPath = join(tmpDir, 'truncated.json');
    await writeFile(truncatedPath, '{');
    const { code, stderr } = await runCli([truncatedPath]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('not valid JSON');
    expect(stderr).toMatch(/position/);
  });

  // F-f54a9f8b: --verbose is live on validate-only / dry-run / failure
  it('--validate-only --verbose prints verbose diagnostics', async () => {
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--validate-only', '--verbose']);
    expect(code).toBe(0);
    expect(stdout).toContain('Validation passed');
    expect(stdout).toContain('Verbose Diagnostics');
    expect(stdout).toContain('Profile:');
  });

  it('--dry-run --verbose prints verbose diagnostics', async () => {
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--dry-run', '--verbose']);
    expect(code).toBe(0);
    expect(stdout).toContain('Dry run');
    expect(stdout).toContain('Verbose Diagnostics');
  });

  it('failed export with --verbose prints errors plus verbose diagnostics', async () => {
    const { code, stdout, stderr } = await runCli([invalidJsonPath, '--verbose']);
    expect(code).not.toBe(0);
    const combined = `${stdout}\n${stderr}`;
    expect(combined).toContain('Validation failed');
    expect(combined).toContain('Verbose Diagnostics');
  });

  // F-cd05e76f: Fidelity entries cannot hide behind a green Exported to.
  // JSON files cannot encode a circular `custom` field (that path is covered
  // by convertEntities unit tests); the CLI print channel is the same for
  // any fidelity entry — landmarks on the minimal fixture is the on-disk case.
  it('prints Fidelity: on a successful export so dropped rows cannot hide behind Exported to', async () => {
    const outDir = join(tmpDir, 'export-fidelity-print');
    const { code, stdout, stderr } = await runCli([aiRpgValidJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Exported to');
    const combined = `${stdout}\n${stderr}`;
    expect(combined).toMatch(/Fidelity:|Warnings:/);
    expect(combined).toMatch(/landmark/i);
  });

  it('splits schema errors from typed encounter and speaker blockers regardless of errors order', () => {
    const encounterBlocker = {
      anchorId: 'enc-first',
      zoneId: 'zone-entrance',
      encounterType: 'combat',
      validTypes: ['ambush', 'patrol', 'horde', 'duel'] as const,
      message: 'Encounter anchor "enc-first" has encounterType "combat" — blocked.',
    };
    const speakerBlocker = {
      dialogueId: 'dlg-first',
      speaker: 'ghost-npc',
      message: 'Dialogue "dlg-first" references unresolved speaker "ghost-npc".',
    };
    const encounterErr = {
      path: 'encounterAnchors.enc-first.encounterType',
      message: encounterBlocker.message,
    };
    const speakerErr = {
      path: 'dialogues.dlg-first.speakers',
      message: speakerBlocker.message,
    };
    const schemaErr1 = {
      path: 'spawnPoints',
      message: 'Project must have at least one spawn point.',
    };
    const schemaErr2 = {
      path: 'zones.zone-missing',
      message: 'Zone "zone-missing" does not exist.',
    };

    const reordered: ExportError = {
      success: false,
      // Blockers placed before and between validation errors rather than at the tail
      errors: [encounterErr, schemaErr1, speakerErr, schemaErr2],
      encounterBlockers: [encounterBlocker],
      speakerBlockers: [speakerBlocker],
    };

    const split = splitExportFailureErrors(reordered);
    expect(split.encounterBlockers).toEqual([encounterBlocker]);
    expect(split.speakerBlockers).toEqual([speakerBlocker]);
    expect(split.schemaOrConverterErrors).toEqual([schemaErr1, schemaErr2]);

    // Contrast: positional tail slicing drops schemaErr2 and leaks encounterErr when blockers are not last
    const blockerCount = reordered.encounterBlockers!.length + reordered.speakerBlockers!.length;
    const naivePositionalSlice = reordered.errors.slice(0, reordered.errors.length - blockerCount);
    expect(naivePositionalSlice).toEqual([encounterErr, schemaErr1]);
    expect(naivePositionalSlice).not.toEqual(split.schemaOrConverterErrors);
  });

  it('F-9200cfbe: --import and --from-pack honor --strict (exit 1 on lossy pack, exit 0 on lossless WorldProject)', async () => {
    const packDir = join(tmpDir, 'export-for-strict-import');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', packDir]);
    expect(exportCode).toBe(0);

    const importStrictPack = await runCli(['--from-pack', packDir, '--validate-only', '--strict']);
    expect(importStrictPack.code).toBe(1);
    expect(importStrictPack.stderr).toContain('--strict:');

    const importStrictFile = await runCli(['--import', join(packDir, 'content-pack.json'), '--dry-run', '--strict']);
    expect(importStrictFile.code).toBe(1);
    expect(importStrictFile.stderr).toContain('--strict:');

    const losslessRes = await runCli(['--import', aiRpgValidJsonPath, '--validate-only', '--strict']);
    expect(losslessRes.code).toBe(0);
  });

  it('F-95f622fc: --import without --out flushes large WorldProject JSON to stdout without truncation', async () => {
    const largeProject = {
      ...minimalProject,
      zones: minimalProject.zones.map((z: (typeof minimalProject.zones)[number], i: number) =>
        i === 0 ? { ...z, description: 'A'.repeat(200_000) } : z,
      ),
    };
    const largePath = join(tmpDir, 'large-world.json');
    await writeFile(largePath, JSON.stringify(largeProject));
    const { code, stdout } = await runCli(['--import', largePath]);
    expect(code).toBe(0);
    expect(stdout.length).toBeGreaterThan(200_000);
    const parsed = JSON.parse(stdout);
    expect(parsed.zones[0].description).toHaveLength(200_000);
  });

  it('F-d470f4c5: --from-pack names the failing JSON file and rejects null content-pack cleanly', async () => {
    const badPackDir = join(tmpDir, 'bad-pack-dir');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', badPackDir]);
    expect(exportCode).toBe(0);

    await writeFile(join(badPackDir, 'manifest.json'), '{not-valid-json');
    const badManifest = await runCli(['--from-pack', badPackDir, '--validate-only']);
    expect(badManifest.code).toBe(1);
    expect(badManifest.stderr).toContain('manifest.json');

    // Restore valid manifest, put null in content-pack.json
    await writeFile(join(badPackDir, 'manifest.json'), JSON.stringify({ id: 'x', modules: [] }));
    await writeFile(join(badPackDir, 'content-pack.json'), 'null');
    const nullPack = await runCli(['--from-pack', badPackDir, '--validate-only']);
    expect(nullPack.code).toBe(1);
    expect(nullPack.stderr).toContain('Import failed:');
    expect(nullPack.stderr).not.toContain('TypeError');
  });

  it('F-0a33c82b: world-forge-export <null.json> --validate-only reports Validation failed instead of Fatal TypeError', async () => {
    const nullJsonPath = join(tmpDir, 'null-project.json');
    await writeFile(nullJsonPath, 'null');
    const res = await runCli([nullJsonPath, '--validate-only']);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('Validation failed:');
    expect(res.stderr).toContain('[project]');
    expect(res.stderr).not.toContain('Fatal:');
    expect(res.stderr).not.toContain('TypeError');
  });

  it('F-fed6e79f: --from-pack --validate-only surfaces post-recovery asset validation warnings and guards malformed pack arrays', async () => {
    const packDir = join(tmpDir, 'dangling-assets-pack');
    const { code: exportCode } = await runCli([aiRpgValidJsonPath, '--out', packDir]);
    expect(exportCode).toBe(0);

    await writeFile(
      join(packDir, 'assets.json'),
      JSON.stringify([null, { id: 'bg-orphan', kind: 'background', label: 'Orphan', path: 'bg.png', tags: [] }]),
    );
    await writeFile(
      join(packDir, 'asset-bindings.json'),
      JSON.stringify({ zones: { 'zone-entrance': { backgroundId: 'bg-missing' } } }),
    );

    const res = await runCli(['--from-pack', packDir, '--validate-only']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Validation: zones.zone-entrance.backgroundId');
    expect(res.stdout).toContain('Validation: assets.bg-orphan');
    expect(res.stderr).not.toContain('Fatal:');
    expect(res.stderr).not.toContain('TypeError');
  });

  it('F-4ed674df: --dry-run aligns the Total byte count to the exact same column as file rows', async () => {
    const { code, stdout } = await runCli([aiRpgValidJsonPath, '--dry-run']);
    expect(code).toBe(0);

    const lines = stdout.split(/\r?\n/);
    const fileRows = lines.filter((line) => /^  \S+\.json\s+\d+ bytes$/.test(line));
    const totalRows = lines.filter((line) => /^  Total:\s+\d+ bytes$/.test(line));

    expect(fileRows.length).toBeGreaterThanOrEqual(4);
    expect(totalRows).toHaveLength(1);

    const byteCol = (line: string) => {
      const match = /^(  .+\s+)(\d+ bytes)$/.exec(line);
      expect(match).not.toBeNull();
      return match![1].length;
    };

    const expectedCol = 25; // 2-space indent + DRY_RUN_NAME_COL (22) + 1 space
    for (const row of fileRows) {
      expect(byteCol(row)).toBe(expectedCol);
    }
    expect(byteCol(totalRows[0])).toBe(expectedCol);

    const sumBytes = fileRows.reduce((acc, row) => acc + Number(/(\d+) bytes$/.exec(row)![1]), 0);
    const totalBytes = Number(/(\d+) bytes$/.exec(totalRows[0])![1]);
    expect(totalBytes).toBe(sumBytes);
  });

  it('F-2ea09141: printWarningsAndFidelityList indents multi-line warning continuations beneath the parent bullet', async () => {
    const baseProject = JSON.parse(await readFile(aiRpgValidJsonPath, 'utf-8')) as typeof minimalProject;
    const multilineProject = {
      ...baseProject,
      entityPlacements: baseProject.entityPlacements.map((ep, idx) =>
        idx === 0
          ? {
              ...ep,
              factionId: 'missing-faction',
              name: 'Keeper\n  - entity detail line\n\nFollow-up guidance',
            }
          : ep,
      ),
    };
    const multilinePath = join(tmpDir, 'multiline-warning.json');
    await writeFile(multilinePath, JSON.stringify(multilineProject, null, 2));

    const { code, stdout } = await runCli([multilinePath, '--dry-run']);
    expect(code).toBe(0);

    const lines = stdout.split(/\r?\n/);
    const warningsIdx = lines.indexOf('Warnings:');
    expect(warningsIdx).toBeGreaterThanOrEqual(0);
    const fidelityIdx = lines.indexOf('Fidelity:', warningsIdx + 1);
    const warningBlock = lines.slice(warningsIdx + 1, fidelityIdx === -1 ? undefined : fidelityIdx);

    const firstBulletIdx = warningBlock.findIndex((line) => line.startsWith('  - Entity "'));
    expect(firstBulletIdx).toBeGreaterThanOrEqual(0);
    expect(warningBlock[firstBulletIdx]).toContain('(Keeper');
    expect(warningBlock[firstBulletIdx + 1]).toBe('    - entity detail line');
    expect(warningBlock[firstBulletIdx + 2]).toMatch(/^    Follow-up guidance\)/);
  });

  // AIR-FT-008: --watch flag validation and subprocess lifecycle
  it('--help documents --watch option', async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('--watch');
  });

  it('rejects --watch with missing --out, missing input, incompatible flags, or non-file inputs', async () => {
    const outDir = join(tmpDir, 'watch-reject-out');

    const missingOut = await runCli([aiRpgValidJsonPath, '--watch']);
    expect(missingOut.code).toBe(1);
    expect(missingOut.stderr).toContain('--out');

    const missingInput = await runCli(['--watch', '--out', outDir]);
    expect(missingInput.code).toBe(1);
    expect(missingInput.stderr).toContain('missing input path');

    const withValidateOnly = await runCli([aiRpgValidJsonPath, '--out', outDir, '--watch', '--validate-only']);
    expect(withValidateOnly.code).toBe(1);
    expect(withValidateOnly.stderr).toContain('mutually exclusive');

    const withDryRun = await runCli([aiRpgValidJsonPath, '--out', outDir, '--watch', '--dry-run']);
    expect(withDryRun.code).toBe(1);
    expect(withDryRun.stderr).toContain('mutually exclusive');

    const withImport = await runCli(['--import', aiRpgValidJsonPath, '--out', outDir, '--watch']);
    expect(withImport.code).toBe(1);
    expect(withImport.stderr).toContain('--watch cannot be used with --import');

    const withFromPack = await runCli(['--from-pack', tmpDir, '--out', outDir, '--watch']);
    expect(withFromPack.code).toBe(1);
    expect(withFromPack.stderr).toContain('--watch cannot be used with --from-pack');

    const withStdin = await runCli([aiRpgValidJsonPath, '--out', outDir, '--watch', '--stdin']);
    expect(withStdin.code).toBe(1);
    expect(withStdin.stderr).toContain('--stdin');

    const fileAsOut = join(tmpDir, 'watch-file-as-out.txt');
    await writeFile(fileAsOut, 'occupied');
    const badOut = await runCli([aiRpgValidJsonPath, '--out', fileAsOut, '--watch']);
    expect(badOut.code).toBe(1);
    expect(badOut.stderr).toContain('already exists and is a file');

    const dirAsInput = await runCli([tmpDir, '--out', outDir, '--watch']);
    expect(dirAsInput.code).toBe(1);
    expect(dirAsInput.stderr).toContain('is a directory');
  });

  it('runs --watch subprocess: initial compile, atomic rename rebuild, --strict/--profile debug, and clean exit 0 on SIGINT/SIGTERM', async () => {
    const watchProjPath = join(tmpDir, 'watch-live.json');
    const watchOutDir = join(tmpDir, 'watch-live-out');
    const baseProj = JSON.parse(await readFile(aiRpgValidJsonPath, 'utf-8')) as typeof minimalProject;
    await writeFile(watchProjPath, JSON.stringify(baseProj, null, 2));

    // Helper script in tmpDir exercises dist/cli.js signal handlers cleanly across both POSIX and Windows
    // (on Windows child.kill('SIGINT'|'SIGTERM') calls TerminateProcess without delivering signals to JS).
    const signalRunnerPath = join(tmpDir, 'watch-signal-runner.mjs');
    await writeFile(
      signalRunnerPath,
      [
        `const cliUrl = ${JSON.stringify(pathToFileURL(CLI_PATH).href)};`,
        `const sig = process.env.TEST_WATCH_SIGNAL || 'SIGINT';`,
        `const triggerOn = process.env.TEST_WATCH_TRIGGER || 'initial';`,
        `const waitStderr = process.env.TEST_WATCH_WAIT_STDERR || '';`,
        `process.argv = ['node', 'world-forge-export', ...process.argv.slice(2)];`,
        `const origOutWrite = process.stdout.write.bind(process.stdout);`,
        `const origErrWrite = process.stderr.write.bind(process.stderr);`,
        `let outBuf = '';`,
        `let errAfterMarker = '';`,
        `let markerSeen = false;`,
        `let sent = false;`,
        `const marker = triggerOn === 'rebuild' ? '[watch:rebuild] Exported to' : '[watch:initial] Exported to';`,
        `const maybeEmitSignal = () => {`,
        `  if (sent || !markerSeen) return;`,
        `  if (waitStderr && !errAfterMarker.includes(waitStderr)) return;`,
        `  sent = true;`,
        `  setImmediate(() => process.emit(sig, sig));`,
        `};`,
        `process.stdout.write = (chunk, ...rest) => {`,
        `  const res = origOutWrite(chunk, ...rest);`,
        `  outBuf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');`,
        `  if (!markerSeen && outBuf.includes(marker)) {`,
        `    markerSeen = true;`,
        `    errAfterMarker = '';`,
        `  }`,
        `  maybeEmitSignal();`,
        `  return res;`,
        `};`,
        `process.stderr.write = (chunk, ...rest) => {`,
        `  const res = origErrWrite(chunk, ...rest);`,
        `  if (markerSeen) {`,
        `    errAfterMarker += typeof chunk === 'string' ? chunk : chunk.toString('utf8');`,
        `  }`,
        `  maybeEmitSignal();`,
        `  return res;`,
        `};`,
        `await import(cliUrl);`,
      ].join('\n'),
    );

    // 1. Live subprocess edit + rebuild + SIGINT clean exit 0
    const child = spawn(
      'node',
      [
        process.platform === 'win32' ? signalRunnerPath : CLI_PATH,
        watchProjPath,
        '--out',
        watchOutDir,
        '--watch',
        '--strict',
        '--profile',
        'debug',
      ],
      {
        env: {
          ...process.env,
          TEST_WATCH_SIGNAL: 'SIGINT',
          TEST_WATCH_TRIGGER: 'rebuild',
          TEST_WATCH_WAIT_STDERR: '[watch:--strict]',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    let edited = false;
    let sigintSent = false;

    const maybeStopAfterRebuild = () => {
      const strictCount = stderr.match(/\[watch:--strict\]/g)?.length ?? 0;
      if (
        !sigintSent &&
        process.platform !== 'win32' &&
        stdout.includes('[watch:rebuild] Exported to') &&
        strictCount >= 2
      ) {
        sigintSent = true;
        child.kill('SIGINT');
      }
    };

    const exitResult = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolveExit, rejectExit) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        rejectExit(new Error(`watch subprocess timed out. stdout:\n${stdout}\nstderr:\n${stderr}`));
      }, 10_000);

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        if (!edited && stdout.includes('[watch:initial] Exported to')) {
          edited = true;
          const updated = {
            ...baseProj,
            zones: baseProj.zones.map((z, idx) => (idx === 0 ? { ...z, name: 'Watch Updated Hall' } : z)),
          };
          const tmpSave = join(tmpDir, '.watch-live.json.tmp');
          void writeFile(tmpSave, JSON.stringify(updated, null, 2)).then(() => rename(tmpSave, watchProjPath));
        }
        maybeStopAfterRebuild();
      });

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
        maybeStopAfterRebuild();
      });

      child.on('exit', (code, signal) => {
        clearTimeout(timer);
        resolveExit({ code, signal });
      });
    });

    expect(exitResult.code).toBe(0);
    expect(stdout).toContain('[watch:initial] Exported to');
    expect(stdout).toContain('[watch:rebuild] Exported to');
    expect(stdout).toContain('Watch stopped.');
    expect(stderr).toContain('[watch:--strict]');

    const rebuiltPack = JSON.parse(await readFile(join(watchOutDir, 'content-pack.json'), 'utf-8'));
    expect('_debug' in rebuiltPack).toBe(false);
    expect(rebuiltPack.zones[0].name).toBe('Watch Updated Hall');
    const rebuiltDebug = JSON.parse(await readFile(join(watchOutDir, 'debug.json'), 'utf-8'));
    expect(rebuiltDebug.fidelityVerbose).toBe(true);

    // 2. SIGTERM clean exit 0
    const sigtermOutDir = join(tmpDir, 'watch-sigterm-out');
    const sigtermChild = spawn(
      'node',
      [
        process.platform === 'win32' ? signalRunnerPath : CLI_PATH,
        watchProjPath,
        '--out',
        sigtermOutDir,
        '--watch',
      ],
      {
        env: {
          ...process.env,
          TEST_WATCH_SIGNAL: 'SIGTERM',
          TEST_WATCH_TRIGGER: 'initial',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let termStdout = '';
    let sigtermSent = false;
    const termExit = await new Promise<{ code: number | null }>((resolveExit, rejectExit) => {
      const timer = setTimeout(() => {
        sigtermChild.kill('SIGKILL');
        rejectExit(new Error(`SIGTERM watch subprocess timed out. stdout:\n${termStdout}`));
      }, 10_000);

      sigtermChild.stdout.on('data', (chunk) => {
        termStdout += chunk.toString('utf8');
        if (
          !sigtermSent &&
          process.platform !== 'win32' &&
          termStdout.includes('[watch:initial] Exported to') &&
          termStdout.includes('Fidelity:')
        ) {
          sigtermSent = true;
          sigtermChild.kill('SIGTERM');
        }
      });
      sigtermChild.on('exit', (code) => {
        clearTimeout(timer);
        resolveExit({ code });
      });
    });

    expect(termExit.code).toBe(0);
    expect(termStdout).toContain('Watch stopped.');
  });

  it('F-e9283019: --dry-run separates domain counts from the planned output table with a blank line and header', async () => {
    const exportDry = await runCli([aiRpgValidJsonPath, '--dry-run']);
    expect(exportDry.code).toBe(0);
    const exportLines = exportDry.stdout.split(/\r?\n/);
    const exportHeaderIdx = exportLines.indexOf('Planned output:');
    expect(exportHeaderIdx).toBeGreaterThan(1);
    expect(exportLines[exportHeaderIdx - 1]).toBe('');
    expect(exportLines[exportHeaderIdx - 2]).toMatch(/^  Spawn Points: \d+$/);
    expect(exportLines[exportHeaderIdx + 1]).toMatch(/^  content-pack\.json\s+\d+ bytes$/);

    const importDry = await runCli(['--import', aiRpgValidJsonPath, '--dry-run']);
    expect(importDry.code).toBe(0);
    const importLines = importDry.stdout.split(/\r?\n/);
    const importHeaderIdx = importLines.indexOf('Planned output:');
    expect(importHeaderIdx).toBeGreaterThan(1);
    expect(importLines[importHeaderIdx - 1]).toBe('');
    expect(importLines[importHeaderIdx + 1]).toMatch(/^  world-project\.json\s+\d+ bytes$/);
  });

  it('F-0b18fb03: --help clarifies --out default scope and cleanly wraps --from-pack', async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('default: ./export\n                            for export; omit with --import/--from-pack to write to stdout');
    expect(stdout).toContain('Also reads optional sidecars: assets.json,\n                            asset-bindings.json, and asset-packs.json when present.');
  });

  it('F-c20f2acc: --verbose failure diagnostics summarize context without duplicating error lines', async () => {
    const expFail = await runCli([invalidJsonPath, '--verbose', '--profile', 'debug']);
    expect(expFail.code).toBe(1);
    const [expBefore, expAfter] = expFail.stderr.split('--- Verbose Diagnostics ---');
    expect(expAfter).toBeDefined();
    const expErrLines = expBefore.split(/\r?\n/).filter((line) => /^  \[.+\]\s+/.test(line));
    expect(expErrLines.length).toBeGreaterThan(0);
    for (const errLine of expErrLines) {
      expect(expAfter).not.toContain(errLine.trim());
    }
    expect(expAfter).toContain(`Input: ${invalidJsonPath}`);
    expect(expAfter).toContain('Profile: debug');
    expect(expAfter).toContain(`Error count: ${expErrLines.length}`);

    const invalidImportPath = join(tmpDir, 'invalid-import-dedup.json');
    await writeFile(
      invalidImportPath,
      JSON.stringify({ map: { id: '', name: '', gridWidth: 0, gridHeight: 0, tileSize: 0 }, zones: [], entityPlacements: [] }),
    );
    const impFail = await runCli(['--import', invalidImportPath, '--verbose']);
    expect(impFail.code).toBe(1);
    const [impBefore, impAfter] = impFail.stderr.split('--- Verbose Diagnostics ---');
    expect(impAfter).toBeDefined();
    const impErrLines = impBefore.split(/\r?\n/).filter((line) => /^  \[.+\]\s+/.test(line));
    expect(impErrLines.length).toBeGreaterThan(0);
    for (const errLine of impErrLines) {
      expect(impAfter).not.toContain(errLine.trim());
    }
    expect(impAfter).toContain(`Input: ${invalidImportPath}`);
    expect(impAfter).toContain('Mode: import');
    expect(impAfter).toContain(`Error count: ${impErrLines.length}`);
  });

  it('F-2e971b53: --semantic-policy strict blocks with actionable override, --allow-approximation consents, and invalid flags exit 2', async () => {
    const { stdout: helpOut } = await runCli(['--help']);
    expect(helpOut).toContain('--semantic-policy');
    expect(helpOut).toContain('--allow-approximation');
    expect(helpOut).toContain('--drop-approximation');
    expect(helpOut).toContain('--conformance');

    // Unknown mappingId exits 2 and lists valid mapping IDs
    const unknownId = await runCli([aiRpgValidJsonPath, '--validate-only', '--allow-approximation', 'not.a.real.mapping']);
    expect(unknownId.code).toBe(2);
    expect(unknownId.stderr).toContain('unknown mapping ID');
    expect(unknownId.stderr).toContain('district.safety-to-surveillance');
    expect(unknownId.stderr).toContain('item.consumable-to-trinket');

    // Combining semantic-policy flags with --import / --from-pack exits 2
    const importConflict = await runCli(['--import', aiRpgValidJsonPath, '--semantic-policy', 'strict']);
    expect(importConflict.code).toBe(2);
    expect(importConflict.stderr).toContain('export-only');

    // Combining --allow-approximation with --semantic-policy block exits 2
    const blockConflict = await runCli([
      aiRpgValidJsonPath,
      '--validate-only',
      '--semantic-policy',
      'block',
      '--allow-approximation',
      'district.safety-to-surveillance',
    ]);
    expect(blockConflict.code).toBe(2);
    expect(blockConflict.stderr).toContain('cannot be combined');

    // Swallowed flag on --allow-approximation exits 2
    const swallowed = await runCli([aiRpgValidJsonPath, '--allow-approximation', '--validate-only']);
    expect(swallowed.code).toBe(2);
    expect(swallowed.stderr).toContain('swallowed flag');

    // Build a project with district safety + consumable item to exercise strict block -> scoped consent
    const strictProjPath = join(tmpDir, 'strict-semantic.json');
    const strictProj = {
      ...minimalProject,
      encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({ ...ea, encounterType: 'patrol' })),
      dialogues: minimalProject.dialogues.map((d) => ({ ...d, speakers: ['npc-keeper'] })),
      itemPlacements: [
        ...minimalProject.itemPlacements,
        {
          itemId: 'item-potion',
          name: 'Healing Tonic',
          zoneId: minimalProject.zones[0].id,
          slot: 'consumable',
          rarity: 'common',
          gridX: 1,
          gridY: 1,
        },
      ],
    };
    await writeFile(strictProjPath, JSON.stringify(strictProj, null, 2));

    // Strict mode blocks (exit 1) and prints exact --allow-approximation escape hatches
    const blocked = await runCli([strictProjPath, '--validate-only', '--semantic-policy', 'strict']);
    expect(blocked.code).toBe(1);
    expect(blocked.stderr).toContain('[district.safety-to-surveillance]');
    expect(blocked.stderr).toContain('[item.consumable-to-trinket]');
    expect(blocked.stderr).toContain('--allow-approximation district.safety-to-surveillance');
    expect(blocked.stderr).toContain('--allow-approximation item.consumable-to-trinket');

    // Repeated --allow-approximation consents to both and succeeds (exit 0)
    const consentedOut = join(tmpDir, 'consented-pack');
    const consented = await runCli([
      strictProjPath,
      '--out',
      consentedOut,
      '--semantic-policy',
      'strict',
      '--allow-approximation',
      'district.safety-to-surveillance',
      '--allow-approximation',
      'item.consumable-to-trinket',
    ]);
    expect(consented.code).toBe(0);
    expect(consented.stdout).toContain('Semantic policy (strict)');

    // Comma-separated --drop-approximation succeeds and omits surveillance + consumable item
    const droppedOut = join(tmpDir, 'dropped-pack');
    const dropped = await runCli([
      strictProjPath,
      '--out',
      droppedOut,
      '--semantic-policy=strict',
      '--drop-approximation=district.safety-to-surveillance,item.consumable-to-trinket',
    ]);
    expect(dropped.code).toBe(0);
    const droppedPack = JSON.parse(await readFile(join(droppedOut, 'content-pack.json'), 'utf-8'));
    expect(droppedPack.districts[0].baseMetrics.surveillance).toBeUndefined();
    expect(droppedPack.items.some((i: { id: string }) => i.id === 'item-potion')).toBe(false);

    // Interaction with --strict: consented approximation still fails --strict (warnings/approximated fidelity)
    const withStrict = await runCli([
      strictProjPath,
      '--validate-only',
      '--strict',
      '--semantic-policy',
      'strict',
      '--allow-approximation',
      'district.safety-to-surveillance,item.consumable-to-trinket',
    ]);
    expect(withStrict.code).toBe(1);
    expect(withStrict.stderr).toContain('--strict:');
  });

  it('F-be4e4ebc: --conformance validates exports on --validate-only, one-shot export, and --from-pack', async () => {
    // 1. Real cross-ref defect detection: aiRpgValidJsonPath references dangling enemyId 'skeleton'
    const badRefConf = await runCli([aiRpgValidJsonPath, '--validate-only', '--conformance']);
    expect(badRefConf.code).toBe(1);
    expect(badRefConf.stdout).toContain('Conformance (FAIL');
    expect(badRefConf.stderr).toContain('skeleton');

    // 2. Clean conformant project (all refs resolved) passes --validate-only, one-shot export, and --from-pack
    const cleanConfPath = join(tmpDir, 'clean-conformance.json');
    const cleanConfProj = {
      ...minimalProject,
      entityPlacements: [
        ...minimalProject.entityPlacements,
        { entityId: 'skeleton', name: 'Cellar Skeleton', zoneId: 'zone-cellar', role: 'enemy' as const },
      ],
      encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({ ...ea, encounterType: 'patrol' })),
      dialogues: minimalProject.dialogues.map((d) => ({ ...d, speakers: ['npc-keeper'] })),
    };
    await writeFile(cleanConfPath, JSON.stringify(cleanConfProj, null, 2));

    const valConf = await runCli([cleanConfPath, '--validate-only', '--conformance']);
    expect(valConf.code).toBe(0);
    expect(valConf.stdout).toContain('Conformance (PASS');
    expect(valConf.stdout).toContain('Hash parity: ok');
    expect(valConf.stdout).toContain('Key routing inventory');

    const confPackDir = join(tmpDir, 'conformance-pack');
    const expConf = await runCli([cleanConfPath, '--out', confPackDir, '--conformance']);
    expect(expConf.code).toBe(0);
    expect(expConf.stdout).toContain('Conformance (PASS');

    // Clean pack directory passes --from-pack --conformance
    const packCheckOk = await runCli(['--from-pack', confPackDir, '--validate-only', '--conformance']);
    expect(packCheckOk.code).toBe(0);
    expect(packCheckOk.stdout).toContain('Conformance (PASS');

    // Tampering content-pack.json with a forbidden key outside ALLOWED_PACK_KEYS fails --from-pack --conformance with exit 1
    const packJsonPath = join(confPackDir, 'content-pack.json');
    const packObj = JSON.parse(await readFile(packJsonPath, 'utf-8')) as Record<string, unknown>;
    packObj._unknownForbiddenKey = { bad: true };
    await writeFile(packJsonPath, JSON.stringify(packObj, null, 2));

    const packCheckFail = await runCli(['--from-pack', confPackDir, '--validate-only', '--conformance']);
    expect(packCheckFail.code).toBe(1);
    expect(packCheckFail.stdout).toContain('Conformance (FAIL');
    expect(packCheckFail.stderr).toContain('_unknownForbiddenKey');
  });
});

