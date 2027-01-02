import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { writeFile, readFile, rm, mkdtemp, access, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { invalidOrphanProject } from '../../../schema/src/__tests__/fixtures/invalid-orphan.js';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { assignUniqueFilenames, runUnrealCli } from '../cli.js';
import {
  convertSpawnPoints,
  importFromUnreal,
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealContentPack,
  type UnrealPlayerStart,
  type ConvertSpawnPointsResult,
} from '../index.js';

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

function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    execFile('node', [CLI_PATH, ...args], { timeout: 15_000 }, (error, stdout, stderr) => {
      resolvePromise({
        code: error?.code !== undefined ? (error.code as unknown as number) : error ? 1 : 0,
        stdout,
        stderr,
      });
    });
  });
}

let tmpDir: string;
let validJsonPath: string;
let invalidJsonPath: string;
let badJsonPath: string;

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-ue-cli-'));
  validJsonPath = join(tmpDir, 'valid.json');
  invalidJsonPath = join(tmpDir, 'invalid.json');
  badJsonPath = join(tmpDir, 'bad.json');
  await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
  await writeFile(invalidJsonPath, JSON.stringify(invalidOrphanProject, null, 2));
  await writeFile(badJsonPath, 'not json at all {{{');
});

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe('CLI: world-forge-export-unreal', () => {
  it('shows help with --help and exits 0', async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('Usage: world-forge-export-unreal');
    expect(stdout).toContain('--validate-only');
    expect(stdout).toContain('--tile-size-cm');
  });

  it('shows help with no args and exits 0', async () => {
    const { code, stdout } = await runCli([]);
    expect(code).toBe(0);
    expect(stdout).toContain('Usage: world-forge-export-unreal');
  });

  it('rejects a missing input file with exit code 1', async () => {
    const { code, stderr } = await runCli([join(tmpDir, 'missing.json')]);
    expect(code).toBe(1);
    expect(stderr).toContain('cannot read');
  });

  it('rejects invalid JSON with exit code 1', async () => {
    const { code, stderr } = await runCli([badJsonPath]);
    expect(code).toBe(1);
    expect(stderr).toContain('not valid JSON');
    // F-487b492e: SyntaxError.message (token and/or position) must survive.
    expect(stderr).toMatch(/Unexpected token|position/i);
  });

  it('errors with exit code 2 when --out is passed with no value', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--out']);
    expect(code).toBe(2);
    expect(stderr).toContain('--out requires a path value');
  });

  it('F-42820520: --out followed by another flag is a swallowed flag, not a directory (exit 2)', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--out', '--sign']);
    expect(code).toBe(2);
    expect(stderr).toContain("does not start with '-'");
    expect(stderr).toContain('--sign');
    expect(stderr).toMatch(/swallowed flag/);
  });

  it('F-42820520: --summary followed by another flag is a swallowed flag, not a pack dir (exit 2)', async () => {
    const { code, stderr } = await runCli(['--summary', '--verbose']);
    expect(code).toBe(2);
    expect(stderr).toContain('--summary');
    expect(stderr).toContain('--verbose');
    expect(stderr).toMatch(/swallowed flag/);
  });

  it("F-42820520: --help documents that --out/--summary/--verify paths must not start with '-'", async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/must not start with '-'/);
    expect(stdout).toContain('--out');
    expect(stdout).toContain('--summary');
    expect(stdout).toContain('--verify');
  });

  it("F-c0271959: unknown flag --sgin is rejected with exit 2 and a --sign suggestion", async () => {
    const { code, stderr } = await runCli([validJsonPath, '--sgin']);
    expect(code).toBe(2);
    expect(stderr).toContain("unknown option '--sgin'");
    expect(stderr).toContain('Did you mean --sign?');
  });

  it("F-c0271959 & F-1b7897a7: leading typo --verfiy suggests --verify without misleading project.json hint, while export typo --sgin includes it (exit 2)", async () => {
    const { code, stderr } = await runCli(['--verfiy', './UnrealPack']);
    expect(code).toBe(2);
    expect(stderr).toContain("unknown option '--verfiy'");
    expect(stderr).toContain('Did you mean --verify?');
    expect(stderr).not.toContain('project.json must be the first argument');

    const exportTypo = await runCli(['--sgin', validJsonPath]);
    expect(exportTypo.code).toBe(2);
    expect(exportTypo.stderr).toContain("unknown option '--sgin'");
    expect(exportTypo.stderr).toContain('Did you mean --sign?');
    expect(exportTypo.stderr).toContain('project.json must be the first argument; flags follow.');
  });

  it('F-c0271959: flags-first --out <dir> project.json is rejected with exit 2', async () => {
    const { code, stderr } = await runCli(['--out', join(tmpDir, 'flags-first-out'), validJsonPath]);
    expect(code).toBe(2);
    expect(stderr).toContain('project.json must be the first argument; flags follow.');
  });

  it('errors with exit 2 when --tile-size-cm is non-numeric', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--tile-size-cm', 'abc']);
    expect(code).toBe(2);
    expect(stderr).toContain('positive finite number');
  });

  it('errors with exit 2 when --tile-size-cm is negative', async () => {
    const { code, stderr } = await runCli([validJsonPath, '--tile-size-cm', '-5']);
    expect(code).toBe(2);
    expect(stderr).toContain('positive finite number');
  });

  it('rejects an invalid project with exit code 1', async () => {
    const { code, stderr } = await runCli([invalidJsonPath]);
    expect(code).toBe(1);
    expect(stderr).toContain('Validation failed');
  });

  it('--validate-only on a valid project exits 0 and does not write files', async () => {
    const outDir = join(tmpDir, 'validate-only-out');
    const { code, stdout } = await runCli([validJsonPath, '--validate-only', '--out', outDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Validation passed');

    // Output dir should not exist (no files written).
    let exists = true;
    try {
      await access(outDir);
    } catch {
      exists = false;
    }
    expect(exists).toBe(false);
  });

  it('--help lists the Produces: block (UE-B-007)', async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('Produces');
    expect(stdout).toContain('pack.json');
    expect(stdout).toContain('zones/<id>.json');
    expect(stdout).toContain('districts/<id>.json');
    expect(stdout).toContain('actors/manifest.json');
    expect(stdout).toContain('parallax-manifest.json');
    expect(stdout).toContain('transitions.json');
    expect(stdout).toContain('actors/strata.json');
    expect(stdout).toContain('actors/tiles.json');
    expect(stdout).toContain('actors/props.json');
    expect(stdout).toContain('actors/hazards.json');
    expect(stdout).toContain('actors/spawns.json');
    expect(stdout).toContain('connections.json');
    expect(stdout).toContain('world-partition.json');
    expect(stdout).toContain('fidelity.json');
  });

  it('--help advertises the pack format version and that Meta fields may grow (UE-A-003)', async () => {
    // UE-A-003: help text must tell users the pack format is versioned and that
    // Meta may gain fields in minor versions (e.g. UE-FT-007 integrity hash,
    // UE-FT-008 schema version). Asserts the guidance exists without pinning
    // exact wording so UE-FT-007/008 can edit it without breaking this test.
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(0);
    expect(stdout.toLowerCase()).toContain('pack format version');
    expect(stdout.toLowerCase()).toMatch(/minor version/);
  });

  it('pack.json is a shape-checked manifest, not a frozen field list (UE-A-003)', async () => {
    // UE-A-003: previously tests asserted a frozen set of pack.json fields.
    // UE-FT-007 (signing) and UE-FT-008 (versioning) will ADD fields — this
    // test validates only the contract-stable shape so those additions don't
    // break this assertion when they land.
    const outDir = join(tmpDir, 'shape-out');
    const { code } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const pack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));

    // Required stable fields — these are part of the v1.x contract.
    const REQUIRED_FIELDS = [
      'Id', 'Name', 'Description', 'Version',
      'SourceProjectId', 'TileSizeCm', 'SourceTileSizePx', 'FormatVersion',
    ];
    for (const field of REQUIRED_FIELDS) {
      expect(pack).toHaveProperty(field);
    }

    // FormatVersion is a semver string — loaders range-match against it.
    expect(typeof pack.FormatVersion).toBe('string');
    expect(pack.FormatVersion).toMatch(/^\d+\.\d+\.\d+$/);

    // Additional fields are allowed (UE-FT-007/008 will add them). We do NOT
    // assert the field list is exactly REQUIRED_FIELDS.
  });

  it('--verbose --warnings-only filters out lossless/info entries (UE-B-008)', async () => {
    const outDir = join(tmpDir, 'warnings-only-out');
    const { code, stdout } = await runCli([
      validJsonPath, '--out', outDir, '--verbose', '--warnings-only',
    ]);
    expect(code).toBe(0);
    // Header indicates the filter is active.
    expect(stdout).toContain('warnings only');
    // No lossless/info line should appear in the warnings-only block.
    const lines = stdout.split(/\r?\n/);
    const fidelityStart = lines.findIndex((l) => l.includes('Fidelity entries'));
    expect(fidelityStart).toBeGreaterThan(-1);
    for (const l of lines.slice(fidelityStart + 1)) {
      expect(l.includes('[lossless/info]')).toBe(false);
    }
  });

  it('UE-B-002: emits a progress status to stderr before writing the pack', async () => {
    // UE-B-002: on large projects the CLI goes silent for seconds while it
    // writes zones/districts. A single-line progress status on stderr tells
    // users the CLI is alive and which workload is pending. Doesn't need to
    // be fancy — just must mention "zones" and "districts" and NOT arrive
    // after the "Exported to" stdout line.
    const outDir = join(tmpDir, 'progress-out');
    const { code, stderr } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    expect(stderr.toLowerCase()).toContain('zones');
    expect(stderr.toLowerCase()).toContain('districts');
  });

  it('UE-B-001: exits non-zero with per-file diagnostic when a zone write fails', async () => {
    // UE-B-001: previously Promise.all rejected with only the first failure's
    // message and left the pack corrupted without a useful diagnostic. The
    // fix uses Promise.allSettled and aggregates per-file failures into
    // stderr. We simulate a write failure by pointing --out at a file path
    // instead of a directory — mkdir('zones') inside that path will fail.
    //
    // On Windows/POSIX the first mkdir on the pre-existing file will fail,
    // so we assert the process exits non-zero and stderr names the failure
    // (either the mkdir or the write path). This is the defensive envelope
    // we need for the allSettled path.
    const blockerPath = join(tmpDir, 'blocker-file-not-dir');
    await writeFile(blockerPath, 'not a dir');
    const { code, stderr } = await runCli([validJsonPath, '--out', blockerPath]);
    expect(code).not.toBe(0);
    expect(stderr.length).toBeGreaterThan(0);
  });

  it('UE-B-001 + UE-B-003: pack manifest + fidelity carry Dropped/Incomplete fields on export', async () => {
    // Shape check: the happy-path manifest must always include the new
    // Dropped array + Incomplete flag so UE5 loaders can rely on them being
    // present regardless of whether anything was dropped.
    const outDir = join(tmpDir, 'dropped-shape-out');
    const { code } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const actors = JSON.parse(
      await readFile(join(outDir, 'actors', 'manifest.json'), 'utf-8'),
    );
    expect(actors).toHaveProperty('Dropped');
    expect(Array.isArray(actors.Dropped)).toBe(true);
    expect(actors).toHaveProperty('Incomplete');
    expect(typeof actors.Incomplete).toBe('boolean');

    const fidelity = JSON.parse(await readFile(join(outDir, 'fidelity.json'), 'utf-8'));
    expect(fidelity.summary).toHaveProperty('incomplete');
    expect(fidelity.summary).toHaveProperty('droppedEntityCount');
    expect(fidelity.summary.incomplete).toBe(false);
    expect(fidelity.summary.droppedEntityCount).toBe(0);
  });

  it('happy-path export writes the full Unreal pack layout under --out', async () => {
    const outDir = join(tmpDir, 'export-out');
    const { code, stdout } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Exported to');

    const pack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
    expect(pack.Id).toBe(minimalProject.id);
    expect(pack.SourceTileSizePx).toBe(minimalProject.map.tileSize);

    const wp = JSON.parse(await readFile(join(outDir, 'world-partition.json'), 'utf-8'));
    expect(wp.CellsX).toBeGreaterThanOrEqual(1);

    const connections = JSON.parse(await readFile(join(outDir, 'connections.json'), 'utf-8'));
    expect(Array.isArray(connections)).toBe(true);

    const fidelity = JSON.parse(await readFile(join(outDir, 'fidelity.json'), 'utf-8'));
    expect(fidelity.entries).toBeDefined();
    expect(fidelity.summary).toBeDefined();

    const actorsManifest = JSON.parse(await readFile(join(outDir, 'actors', 'manifest.json'), 'utf-8'));
    expect(actorsManifest.All).toBeDefined();

    // UE-FT-004: parallax manifest + transitions file are always written, even
    // if empty, so the UE5 loader can blindly read them.
    const parallax = JSON.parse(
      await readFile(join(outDir, 'actors', 'parallax-manifest.json'), 'utf-8'),
    );
    expect(Array.isArray(parallax.Actors)).toBe(true);

    const transitions = JSON.parse(
      await readFile(join(outDir, 'actors', 'transitions.json'), 'utf-8'),
    );
    expect(Array.isArray(transitions)).toBe(true);

    const spawns = JSON.parse(
      await readFile(join(outDir, 'actors', 'spawns.json'), 'utf-8'),
    );
    expect(Array.isArray(spawns)).toBe(true);
    expect(spawns).toHaveLength(minimalProject.spawnPoints.length);

    // At least one zone file was written.
    const firstZoneId = minimalProject.zones[0].id.replace(/[^a-zA-Z0-9._-]/g, '_');
    const zone = JSON.parse(await readFile(join(outDir, 'zones', `${firstZoneId}.json`), 'utf-8'));
    expect(zone.Id).toBe(minimalProject.zones[0].id);

    // At least one district file was written.
    const firstDistrictId = minimalProject.districts[0].id.replace(/[^a-zA-Z0-9._-]/g, '_');
    const district = JSON.parse(await readFile(join(outDir, 'districts', `${firstDistrictId}.json`), 'utf-8'));
    expect(district.Id).toBe(minimalProject.districts[0].id);
  });

  // UE-FT-007: --sign attaches an integrity hash to pack.json.
  it('UE-FT-007: --sign attaches a sha256 Signature to pack.json', async () => {
    const outDir = join(tmpDir, 'signed-out');
    const { code } = await runCli([validJsonPath, '--out', outDir, '--sign']);
    expect(code).toBe(0);
    const pack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
    expect(pack.Signature).toBeDefined();
    expect(pack.Signature.algorithm).toBe('sha256');
    expect(typeof pack.Signature.value).toBe('string');
    expect(pack.Signature.value).toMatch(/^[0-9a-f]{64}$/);
    expect(Array.isArray(pack.Signature.signedFields)).toBe(true);
  });

  it('F-38fa7a71: --summary/--verify report INVALID after tampering a signed pack.json', async () => {
    const outDir = join(tmpDir, 'signed-tamper-out');
    const signed = await runCli([validJsonPath, '--out', outDir, '--sign']);
    expect(signed.code).toBe(0);
    const packPath = join(outDir, 'pack.json');
    const pack = JSON.parse(await readFile(packPath, 'utf-8'));
    pack.Name = 'TAMPERED';
    await writeFile(packPath, JSON.stringify(pack, null, 2));

    const summary = await runCli(['--summary', outDir]);
    expect(summary.code).toBe(0);
    expect(summary.stdout).toMatch(/INVALID/);

    const verify = await runCli(['--verify', outDir]);
    expect(verify.code).not.toBe(0);
    expect(verify.stderr).toMatch(/INVALID|mismatch/i);
  });

  it('F-38fa7a71: --verify exits non-zero on an unsigned pack', async () => {
    const outDir = join(tmpDir, 'unsigned-verify-out');
    await runCli([validJsonPath, '--out', outDir]);
    const verify = await runCli(['--verify', outDir]);
    expect(verify.code).not.toBe(0);
    expect(verify.stderr).toMatch(/not signed/i);
  });

  it('UE-FT-007: export without --sign has no Signature (backward compat)', async () => {
    const outDir = join(tmpDir, 'unsigned-out');
    const { code } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    const pack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
    expect(pack.Signature).toBeUndefined();
  });

  // UE-FT-005: --summary prints a human-readable overview of a pack dir.
  it('UE-FT-005: --summary prints a human-readable summary', async () => {
    const outDir = join(tmpDir, 'summary-src-out');
    await runCli([validJsonPath, '--out', outDir]);
    const { code, stdout } = await runCli(['--summary', outDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Pack:');
    expect(stdout).toContain('FormatVersion:');
    expect(stdout).toContain('Zones:');
    expect(stdout).toContain('Signed:');
  });

  it('UE-FT-005: --summary on a missing directory exits non-zero with a hint', async () => {
    const { code, stderr } = await runCli(['--summary', join(tmpDir, 'no-such-dir')]);
    expect(code).not.toBe(0);
    expect(stderr).toContain('pack.json');
  });

  it('UE-FT-005: --diff on identical packs reports all zeros', async () => {
    const aDir = join(tmpDir, 'diff-id-a');
    const bDir = join(tmpDir, 'diff-id-b');
    await runCli([validJsonPath, '--out', aDir]);
    await runCli([validJsonPath, '--out', bDir]);
    const { code, stdout } = await runCli(['--diff', aDir, bDir]);
    expect(code).toBe(0);
    expect(stdout).toContain('Zones:');
    expect(stdout).toContain('0 added, 0 removed, 0 changed');
  });

  it('UE-FT-005: --diff with only one path exits 2', async () => {
    const { code, stderr } = await runCli(['--diff', tmpDir]);
    expect(code).toBe(2);
    expect(stderr).toContain('--diff requires two');
  });

  it('F-5aa31629: Fidelity stdout names dropped and approximated counts', async () => {
    const outDir = join(tmpDir, 'fidelity-counts-out');
    const { code, stdout } = await runCli([validJsonPath, '--out', outDir]);
    expect(code).toBe(0);
    expect(stdout).toMatch(/Fidelity:.*dropped/);
    expect(stdout).toMatch(/approximated/);
  });

  it('F-5aa31629: ghost-target transition is named on stderr without --verbose', async () => {
    const ghostPath = join(tmpDir, 'ghost-target.json');
    const ghostProject = {
      ...minimalProject,
      transitions: [
        {
          id: 't-ghost-target',
          zoneId: 'zone-entrance',
          targetZoneId: 'zone-does-not-exist',
          type: 'elevator',
        },
      ],
    };
    await writeFile(ghostPath, JSON.stringify(ghostProject, null, 2));
    const outDir = join(tmpDir, 'ghost-target-out');
    const { stderr } = await runCli([ghostPath, '--out', outDir]);
    expect(stderr).toContain('t-ghost-target');
  });

  it('F-9fa6a7e5: deduplicates colliding sanitized zone/district filenames and rejects single-dash --diff args', async () => {
    expect(assignUniqueFilenames(['zone/1', 'zone:1', 'zone_1'])).toEqual(['zone_1', 'zone_1_2', 'zone_1_3']);

    const project = {
      ...minimalProject,
      zones: [
        {
          ...minimalProject.zones[0],
          id: 'zone/1',
          neighbors: [],
          exits: [],
          parentDistrictId: 'dist/1',
        },
        {
          ...minimalProject.zones[1],
          id: 'zone:1',
          name: 'Zone Colon',
          neighbors: [],
          exits: [],
          parentDistrictId: 'dist:1',
        },
      ],
      connections: [],
      entityPlacements: [],
      itemPlacements: [],
      spawnPoints: [{ ...minimalProject.spawnPoints[0], zoneId: 'zone/1' }],
      landmarks: [],
      dialogues: [],
      playerTemplate: undefined,
      districts: [
        { ...minimalProject.districts[0], id: 'dist/1', zoneIds: ['zone/1'] },
        { ...minimalProject.districts[0], id: 'dist:1', zoneIds: ['zone:1'] },
      ],
      factionPresences: [],
      pressureHotspots: [],
      encounterAnchors: [],
      transitions: [],
    };
    const colPath = join(tmpDir, 'collide.json');
    const outDir = join(tmpDir, 'collide-out');
    await writeFile(colPath, JSON.stringify(project, null, 2));
    const { code } = await runCli([colPath, '--out', outDir]);
    expect(code).toBe(0);
    const zoneFiles = await readdir(join(outDir, 'zones'));
    const districtFiles = await readdir(join(outDir, 'districts'));
    expect(zoneFiles).toHaveLength(2);
    expect(districtFiles).toHaveLength(2);

    const diffRes = await runCli(['--diff', '-a', '-b']);
    expect(diffRes.code).toBe(2);
    expect(diffRes.stderr).toContain('--diff requires two');
  });

  it('F-c5cb5ee4: writes actors/spawns.json matching barrel convertSpawnPoints and round-trips through importFromUnreal', async () => {
    const outDir = join(tmpDir, 'spawns-cli-out');
    const { code } = await runCli([validJsonPath, '--out', outDir, '--sign']);
    expect(code).toBe(0);

    const verifyRes = await runCli(['--verify', outDir]);
    expect(verifyRes.code).toBe(0);

    const summaryRes = await runCli(['--summary', outDir]);
    expect(summaryRes.code).toBe(0);
    expect(summaryRes.stdout).toContain(`Spawns:        ${minimalProject.spawnPoints.length}`);

    const direct: ConvertSpawnPointsResult = convertSpawnPoints(minimalProject);
    const onDiskSpawns = JSON.parse(
      await readFile(join(outDir, 'actors', 'spawns.json'), 'utf-8'),
    ) as UnrealPlayerStart[];
    expect(onDiskSpawns).toEqual(direct.spawns);
    expect(onDiskSpawns.length).toBeGreaterThan(0);

    // Reconstruct pack from CLI files on disk and round-trip via importFromUnreal.
    const meta = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
    const wp = JSON.parse(await readFile(join(outDir, 'world-partition.json'), 'utf-8'));
    const connections = JSON.parse(await readFile(join(outDir, 'connections.json'), 'utf-8'));
    const actors = JSON.parse(await readFile(join(outDir, 'actors', 'manifest.json'), 'utf-8'));
    const parallax = JSON.parse(await readFile(join(outDir, 'actors', 'parallax-manifest.json'), 'utf-8'));
    const transitions = JSON.parse(await readFile(join(outDir, 'actors', 'transitions.json'), 'utf-8'));
    const strata = JSON.parse(await readFile(join(outDir, 'actors', 'strata.json'), 'utf-8'));
    const tiles = JSON.parse(await readFile(join(outDir, 'actors', 'tiles.json'), 'utf-8'));
    const props = JSON.parse(await readFile(join(outDir, 'actors', 'props.json'), 'utf-8'));
    const hazards = JSON.parse(await readFile(join(outDir, 'actors', 'hazards.json'), 'utf-8'));
    const zoneFiles = await readdir(join(outDir, 'zones'));
    const zones = await Promise.all(
      zoneFiles.map(async (f) => JSON.parse(await readFile(join(outDir, 'zones', f), 'utf-8'))),
    );
    const districtFiles = await readdir(join(outDir, 'districts'));
    const districts = await Promise.all(
      districtFiles.map(async (f) => JSON.parse(await readFile(join(outDir, 'districts', f), 'utf-8'))),
    );

    const diskPack: UnrealContentPack = {
      Meta: meta,
      Zones: zones,
      Districts: districts,
      Actors: actors,
      Connections: connections,
      WorldPartition: wp,
      Parallax: parallax,
      Transitions: transitions,
      Strata: strata,
      Tiles: tiles,
      Props: props,
      Hazards: hazards,
      Spawns: onDiskSpawns,
    };
    const imported = importFromUnreal(diskPack);
    expect(imported.success).toBe(true);
    if (imported.success) {
      expect(imported.project.spawnPoints).toEqual(minimalProject.spawnPoints);
    }
  });

  it('F-9a40d48a: rejects unknown/incompatible flags across --summary/--verify/--diff, duplicate options, orphan --detailed, and extra positional args, while standalone --warnings-only surfaces warnings', async () => {
    const packA = join(tmpDir, 'strict-args-a');
    const packB = join(tmpDir, 'strict-args-b');
    await runCli([validJsonPath, '--out', packA, '--sign']);
    await runCli([validJsonPath, '--out', packB]);

    // Typoed flag after --diff
    const diffTypo = await runCli(['--diff', packA, packB, '--detialed']);
    expect(diffTypo.code).toBe(2);
    expect(diffTypo.stderr).toContain("unknown option '--detialed'");
    expect(diffTypo.stderr).toContain('Did you mean --detailed?');
    expect(diffTypo.stderr).not.toContain('project.json must be the first argument');

    // Unknown flag after --summary
    const sumBogus = await runCli(['--summary', packA, '--bogus']);
    expect(sumBogus.code).toBe(2);
    expect(sumBogus.stderr).toContain("unknown option '--bogus'");
    expect(sumBogus.stderr).not.toContain('Did you mean');

    // Incompatible export flag with --summary / --verify
    const sumIncompat = await runCli(['--summary', packA, '--verbose']);
    expect(sumIncompat.code).toBe(2);
    expect(sumIncompat.stderr).toContain("cannot be used with --summary");

    const verIncompat = await runCli(['--verify', packA, '--sign']);
    expect(verIncompat.code).toBe(2);
    expect(verIncompat.stderr).toContain("cannot be used with --verify");

    // Extra positional argument in export mode
    const extraPos = await runCli([validJsonPath, join(tmpDir, 'ignored-positional')]);
    expect(extraPos.code).toBe(2);
    expect(extraPos.stderr).toContain('unexpected argument');
    expect(extraPos.stderr).toContain('--out');

    // Duplicate --out and --tile-size-cm
    const dupOut = await runCli([validJsonPath, '--out', packA, '--out', packB]);
    expect(dupOut.code).toBe(2);
    expect(dupOut.stderr).toContain('duplicate --out');

    const dupTile = await runCli([validJsonPath, '--tile-size-cm', '100', '--tile-size-cm', '200']);
    expect(dupTile.code).toBe(2);
    expect(dupTile.stderr).toContain('duplicate --tile-size-cm');

    // Orphan --detailed in export mode
    const orphanDetailed = await runCli([validJsonPath, '--validate-only', '--detailed']);
    expect(orphanDetailed.code).toBe(2);
    expect(orphanDetailed.stderr).toContain('--detailed is only valid with --diff');

    // Standalone --warnings-only (without --verbose) prints filtered fidelity warnings
    const warnOnly = await runCli([validJsonPath, '--validate-only', '--warnings-only']);
    expect(warnOnly.code).toBe(0);
    expect(warnOnly.stdout).toContain('Fidelity entries (warnings only:');
    expect(warnOnly.stdout).not.toContain('[lossless/info]');
  });

  it('F-1b7897a7: supports -h, --version/-v/-V, --flag=value forms, and caps suggestFlag() edit distance', async () => {
    const helpRes = await runCli(['-h']);
    expect(helpRes.code).toBe(0);
    expect(helpRes.stdout).toContain('Usage: world-forge-export-unreal');
    expect(helpRes.stdout).toContain('Exit codes:');
    expect(helpRes.stdout).toContain('See also: world-forge-export-godot');

    for (const vFlag of ['--version', '-v', '-V']) {
      const verRes = await runCli([vFlag]);
      expect(verRes.code).toBe(0);
      expect(verRes.stdout).toMatch(/world-forge-export-unreal v\d+\.\d+\.\d+/);
      expect(verRes.stdout).toContain(UNREAL_PACK_FORMAT_VERSION);
    }

    const eqDir = join(tmpDir, 'eq-export-out');
    const eqExport = await runCli([validJsonPath, `--out=${eqDir}`, '--tile-size-cm=200', '--sign']);
    expect(eqExport.code).toBe(0);
    const eqPack = JSON.parse(await readFile(join(eqDir, 'pack.json'), 'utf-8'));
    expect(eqPack.TileSizeCm).toBe(200);

    const eqSummary = await runCli([`--summary=${eqDir}`]);
    expect(eqSummary.code).toBe(0);
    expect(eqSummary.stdout).toContain('Pack:');

    const eqVerify = await runCli([`--verify=${eqDir}`]);
    expect(eqVerify.code).toBe(0);

    for (const distant of ['-x', '--bogus']) {
      const bad = await runCli([distant]);
      expect(bad.code).toBe(2);
      expect(bad.stderr).toContain(`unknown option '${distant}'`);
      expect(bad.stderr).not.toContain('Did you mean');
      expect(bad.stderr).not.toContain('project.json must be the first argument');
    }
  });

  it('F-3f844d8f: strips UTF-8 BOM (CLI + summary + diff), includes Hint lines on errors, and detects directory or exported pack.json inputs', async () => {
    const bomProjectPath = join(tmpDir, 'bom-project.json');
    await writeFile(bomProjectPath, '\uFEFF' + JSON.stringify(minimalProject, null, 2), 'utf-8');
    const bomOutDir = join(tmpDir, 'bom-pack-out');
    const bomExport = await runCli([bomProjectPath, '--out', bomOutDir]);
    expect(bomExport.code).toBe(0);

    // Prepend UTF-8 BOM onto pack.json and a zone file to exercise summary.ts + diff.ts BOM tolerance
    const packJsonPath = join(bomOutDir, 'pack.json');
    await writeFile(packJsonPath, '\uFEFF' + (await readFile(packJsonPath, 'utf-8')), 'utf-8');
    const zonePath = join(bomOutDir, 'zones', 'zone-entrance.json');
    await writeFile(zonePath, '\uFEFF' + (await readFile(zonePath, 'utf-8')), 'utf-8');

    const bomSummary = await runCli(['--summary', bomOutDir]);
    expect(bomSummary.code).toBe(0);
    expect(bomSummary.stdout).toContain('Pack:');

    const bomDiff = await runCli(['--diff', bomOutDir, bomOutDir]);
    expect(bomDiff.code).toBe(0);
    expect(bomDiff.stdout).toContain('0 added, 0 removed, 0 changed');

    // Hint lines on missing read, malformed JSON, and validation failure
    const missingRes = await runCli([join(tmpDir, 'does-not-exist.json')]);
    expect(missingRes.stderr).toContain('Hint:');
    const badJsonRes = await runCli([badJsonPath]);
    expect(badJsonRes.stderr).toContain('Hint:');
    const invalidProjRes = await runCli([invalidJsonPath]);
    expect(invalidProjRes.stderr).toContain('Hint:');

    // Directory passed as <project.json> suggests --summary / --verify instead of raw EISDIR
    const dirAsProject = await runCli([bomOutDir]);
    expect(dirAsProject.code).not.toBe(0);
    expect(dirAsProject.stderr).not.toContain('EISDIR');
    expect(dirAsProject.stderr).toContain('--summary');
    expect(dirAsProject.stderr).toContain('--verify');

    // Exported pack.json passed as <project.json> is identified cleanly
    const packAsProject = await runCli([packJsonPath]);
    expect(packAsProject.code).not.toBe(0);
    expect(packAsProject.stderr).toContain('exported Unreal pack.json');
    expect(packAsProject.stderr).toContain('Hint:');
  });

  it('F-b5c693a7: prints Fidelity summary under --validate-only and enforces --strict', async () => {
    const valRes = await runCli([validJsonPath, '--validate-only']);
    expect(valRes.code).toBe(0);
    expect(valRes.stdout).toContain('Validation passed.');
    expect(valRes.stdout).toMatch(/Fidelity:.*entries, \d+ dropped, \d+ approximated\); incomplete=/);

    // --strict exits 1 when dropped > 0
    const strictFail = await runCli([validJsonPath, '--validate-only', '--strict']);
    expect(strictFail.code).toBe(1);
    expect(strictFail.stderr).toContain('--strict failed');

    // Clean UE5-only project with 0 dropped entries exits 0 under --strict
    const cleanUeProject = {
      ...minimalProject,
      genre: '',
      tones: [],
      difficulty: '',
      narratorTone: '',
      zones: minimalProject.zones.map((z) => ({ ...z, interactables: [], hazards: [] })),
      entityPlacements: [
        { entityId: 'npc-keeper', zoneId: 'zone-entrance', role: 'npc' },
      ],
      landmarks: [],
      factionPresences: [],
      pressureHotspots: [],
      playerTemplate: undefined,
      progressionTrees: [],
      dialogues: [],
      itemPlacements: [],
      encounterAnchors: [],
      craftingStations: [],
      marketNodes: [],
      ambientLayers: [],
      assets: [],
      assetPacks: [],
    };
    const cleanUePath = join(tmpDir, 'clean-ue-strict.json');
    await writeFile(cleanUePath, JSON.stringify(cleanUeProject, null, 2));
    const strictOk = await runCli([cleanUePath, '--validate-only', '--strict', '--warnings-only']);
    if (strictOk.code !== 0) {
      throw new Error(`Expected clean UE project to pass --strict, got stdout:\n${strictOk.stdout}\nstderr:\n${strictOk.stderr}`);
    }
    expect(strictOk.code).toBe(0);
  });

  it('UE-FT-008: --verify exits 1 on unsupported major (2.0.0) or malformed FormatVersion even if signed', async () => {
    const outDir = join(tmpDir, 'verify-major-out');
    const exp = await runCli([validJsonPath, '--out', outDir, '--sign']);
    expect(exp.code).toBe(0);

    const { composeSignedMeta } = await import('../signing.js');
    const packPath = join(outDir, 'pack.json');
    const origMeta = JSON.parse(await readFile(packPath, 'utf-8'));

    // Re-sign a 2.0.0 pack with valid payload hashes — --verify must STILL fail on major 2.0.0.
    const v2Unsigned = { ...origMeta, FormatVersion: '2.0.0' };
    delete v2Unsigned.Signature;
    const v2Signed = composeSignedMeta(v2Unsigned, { files: origMeta.Signature.files });
    await writeFile(packPath, JSON.stringify(v2Signed, null, 2));
    const v2Verify = await runCli(['--verify', outDir]);
    expect(v2Verify.code).toBe(1);
    expect(v2Verify.stderr).toContain('2.0.0');
    expect(v2Verify.stderr).toContain('incompatible');
    expect(v2Verify.stderr).toContain('Hint:');

    // Malformed FormatVersion
    const badUnsigned = { ...origMeta, FormatVersion: 'not-semver' };
    delete badUnsigned.Signature;
    const badSigned = composeSignedMeta(badUnsigned, { files: origMeta.Signature.files });
    await writeFile(packPath, JSON.stringify(badSigned, null, 2));
    const badVerify = await runCli(['--verify', outDir]);
    expect(badVerify.code).toBe(1);
    expect(badVerify.stderr).toContain('malformed');
    expect(badVerify.stderr).toContain('Hint:');
  });

  it('F-97058e91: --verify exits 1 on a Meta-only signed pack without Signature.files', async () => {
    const outDir = join(tmpDir, 'verify-meta-only-out');
    const exp = await runCli([validJsonPath, '--out', outDir]);
    expect(exp.code).toBe(0);

    const { composeSignedMeta } = await import('../signing.js');
    const packPath = join(outDir, 'pack.json');
    const meta = JSON.parse(await readFile(packPath, 'utf-8'));
    await writeFile(packPath, JSON.stringify(composeSignedMeta(meta), null, 2));

    const verifyRes = await runCli(['--verify', outDir]);
    expect(verifyRes.code).toBe(1);
    expect(verifyRes.stderr).toMatch(/Meta-only|Signature\.files/i);
  });

  it('F-28eba4bf: refuses symlinked zones/ or districts/ directories without deleting or writing outside --out', async () => {
    const { mkdir, readdir, symlink } = await import('node:fs/promises');
    const outDir = join(tmpDir, 'ue-symlink-out');
    const outsideDir = join(tmpDir, 'ue-outside-zones');
    const sentinelFile = join(outsideDir, 'keep-me.json');
    await mkdir(outDir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(sentinelFile, '{"safe":true}');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    try {
      await symlink(outsideDir, join(outDir, 'zones'), linkType);
    } catch {
      return;
    }

    const res = await runCli([validJsonPath, '--out', outDir]);
    expect(res.code).toBe(1);
    expect(res.stderr).toMatch(/symlink/i);
    expect(await readFile(sentinelFile, 'utf-8')).toBe('{"safe":true}');
    // Must not have written any exported zone json files into outsideDir.
    expect(await readdir(outsideDir)).toEqual(['keep-me.json']);
  });

  it('F-0167c1f5: rejects whitespace-only --out/--summary/--verify/--diff and refuses --out matching or containing project.json', async () => {
    for (const args of [
      [validJsonPath, '--out', '   '],
      [validJsonPath, '--out=   '],
      ['--summary', '   '],
      ['--verify', '   '],
      ['--diff', '   ', tmpDir],
    ]) {
      const res = await runCli(args);
      expect(res.code).toBe(2);
    }

    const { mkdir } = await import('node:fs/promises');
    const sameDir = join(tmpDir, 'ue-same-dir');
    await mkdir(sameDir, { recursive: true });
    const sameProj = join(sameDir, 'project.json');
    await writeFile(sameProj, JSON.stringify(minimalProject, null, 2));
    const sameRes = await runCli([sameProj, '--out', sameDir]);
    expect(sameRes.code).toBe(1);
    expect(sameRes.stderr).toMatch(/cannot match or contain/i);
    expect(await readFile(sameProj, 'utf-8')).toContain(minimalProject.id);

    const ancestorDir = join(tmpDir, 'ue-ancestor-out');
    const nestedZonesDir = join(ancestorDir, 'zones');
    await mkdir(nestedZonesDir, { recursive: true });
    const nestedProj = join(nestedZonesDir, 'project.json');
    await writeFile(nestedProj, JSON.stringify(minimalProject, null, 2));
    const nestedRes = await runCli([nestedProj, '--out', ancestorDir]);
    expect(nestedRes.code).toBe(1);
    expect(nestedRes.stderr).toMatch(/cannot match or contain/i);
    expect(await readFile(nestedProj, 'utf-8')).toContain(minimalProject.id);
  });

  it('F-86befc72: assignUniqueFilenames and signed CLI export handle case-colliding zone IDs without overwriting', async () => {
    expect(assignUniqueFilenames(['Cave', 'cave', 'CAVE_2'])).toEqual(['Cave', 'cave_2', 'CAVE_2_2']);

    const caseProject = {
      ...minimalProject,
      zones: [
        ...minimalProject.zones,
        {
          ...minimalProject.zones[0],
          id: 'Cave',
          name: 'Upper Cave',
          gridX: 10,
          gridY: 0,
          neighbors: ['cave'],
          exits: [{ targetZoneId: 'cave', label: 'down' }],
          parentDistrictId: undefined,
        },
        {
          ...minimalProject.zones[1],
          id: 'cave',
          name: 'Lower Cave',
          gridX: 10,
          gridY: 10,
          neighbors: ['Cave'],
          exits: [{ targetZoneId: 'Cave', label: 'up' }],
          parentDistrictId: undefined,
        },
      ],
    };
    const caseProjPath = join(tmpDir, 'ue-case-zones.json');
    await writeFile(caseProjPath, JSON.stringify(caseProject, null, 2));
    const outDir = join(tmpDir, 'ue-case-zones-out');

    const expRes = await runCli([caseProjPath, '--out', outDir, '--sign']);
    expect(expRes.code).toBe(0);
    const zoneFiles = (await readdir(join(outDir, 'zones'))).map((f) => f.toLowerCase());
    expect(zoneFiles).toContain('cave.json');
    expect(zoneFiles).toContain('cave_2.json');

    const verifyRes = await runCli(['--verify', outDir]);
    expect(verifyRes.code).toBe(0);
  });

  it('F-58f8c7a5: unwraps v1 ProjectBundle (.wfproject.json) and refuses .wfkit.json, bad bundleVersion, export packs, and foreign JSON', async () => {
    const bundlePath = join(tmpDir, 'valid.wfproject.json');
    await writeFile(bundlePath, JSON.stringify({ bundleVersion: 1, project: minimalProject }, null, 2));

    // 1. One-shot export of .wfproject.json succeeds via shipped dist/cli.js
    const bundleOut = join(tmpDir, 'ue-bundle-out');
    const expRes = await runCli([bundlePath, '--out', bundleOut]);
    expect(expRes.code).toBe(0);
    const meta = JSON.parse(await readFile(join(bundleOut, 'pack.json'), 'utf-8'));
    expect(meta.Name).toBe(minimalProject.name);

    // 2. --validate-only on .wfproject.json succeeds
    const valRes = await runCli([bundlePath, '--validate-only']);
    expect(valRes.code).toBe(0);
    expect(valRes.stdout).toContain('Validation passed.');

    // 3. --watch preflight accepts .wfproject.json and builds initial pack
    const watchOut = join(tmpDir, 'ue-bundle-watch-out');
    const stdout: string[] = [];
    const stderr: string[] = [];
    const ac = new AbortController();
    const watchPromise = runUnrealCli(
      [bundlePath, '--out', watchOut, '--watch'],
      {
        log: (l) => stdout.push(l),
        error: (l) => stderr.push(l),
        stderrWrite: (l) => stderr.push(l),
      },
      { signal: ac.signal, debounceMs: 50 },
    );
    const deadline = Date.now() + 5000;
    while (!stdout.some((l) => l.includes('Watching ')) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    ac.abort();
    expect(await watchPromise).toBe(0);
    const watchedMeta = JSON.parse(await readFile(join(watchOut, 'pack.json'), 'utf-8'));
    expect(watchedMeta.Name).toBe(minimalProject.name);

    // 4. Reject .wfkit.json Starter Kit in one-shot and --watch preflight
    const kitPath = join(tmpDir, 'starter.wfkit.json');
    await writeFile(
      kitPath,
      JSON.stringify({ bundleVersion: 1, modes: ['dungeon'], kit: { id: 'k1' }, project: minimalProject }, null, 2),
    );
    const kitRes = await runCli([kitPath, '--validate-only']);
    expect(kitRes.code).toBe(1);
    expect(kitRes.stderr).toContain('.wfkit.json');
    expect(kitRes.stderr).toContain('Hint:');

    const kitWatchRes = await runCli([kitPath, '--out', join(tmpDir, 'ue-kit-watch-out'), '--watch']);
    expect(kitWatchRes.code).toBe(1);
    expect(kitWatchRes.stderr).toContain('.wfkit.json');

    // 5. Reject unsupported bundleVersion values (2, 0, 1.5, '1')
    for (const badVersion of [2, 0, 1.5, '1']) {
      const p = join(tmpDir, `ue-bad-ver-${String(badVersion)}.wfproject.json`);
      await writeFile(p, JSON.stringify({ bundleVersion: badVersion, project: minimalProject }, null, 2));
      const badVerRes = await runCli([p, '--validate-only']);
      expect(badVerRes.code).toBe(1);
      expect(badVerRes.stderr).toMatch(/Unsupported ProjectBundle version/i);
      expect(badVerRes.stderr).toContain('Hint:');
    }

    // 6. Reject non-object inner project & schema-invalid inner project
    const nullProjPath = join(tmpDir, 'ue-null-proj.wfproject.json');
    await writeFile(nullProjPath, JSON.stringify({ bundleVersion: 1, project: null }, null, 2));
    const nullProjRes = await runCli([nullProjPath, '--validate-only']);
    expect(nullProjRes.code).toBe(1);
    expect(nullProjRes.stderr).toMatch(/plain-object "project"|missing/i);

    const invalidInnerPath = join(tmpDir, 'ue-invalid-inner.wfproject.json');
    await writeFile(invalidInnerPath, JSON.stringify({ bundleVersion: 1, project: invalidOrphanProject }, null, 2));
    const invalidInnerRes = await runCli([invalidInnerPath, '--validate-only']);
    expect(invalidInnerRes.code).toBe(1);
    expect(invalidInnerRes.stderr).toContain('Validation failed');

    // 7. Reject wrapped foreign JSON ({} / package.json)
    const emptyObjPath = join(tmpDir, 'ue-empty-obj.json');
    await writeFile(emptyObjPath, '{}');
    const emptyRes = await runCli([emptyObjPath, '--validate-only']);
    expect(emptyRes.code).toBe(1);
    expect(emptyRes.stderr).toContain('Hint:');
  });

  it('7bba357d: documents exit code 2 in --help and returns exit 2 for bad CLI args vs exit 1 for runtime errors', async () => {
    const helpRes = await runCli(['--help']);
    expect(helpRes.code).toBe(0);
    expect(helpRes.stdout).toMatch(/\n\s+2\s+invalid CLI usage/);

    const usageCases: Array<{ args: string[]; pattern: RegExp }> = [
      { args: ['--unknown-flag'], pattern: /unknown option/i },
      { args: [validJsonPath, '--tile-size-cm'], pattern: /requires a numeric value/i },
      { args: [validJsonPath, '--tile-size-cm=0'], pattern: /positive finite number/i },
      { args: [validJsonPath, '--sign=true'], pattern: /does not take a value/i },
      { args: ['--validate-only'], pattern: /expected a project\.json path/i },
      { args: ['--summary', tmpDir, '--verify', tmpDir], pattern: /cannot be combined/i },
      { args: [validJsonPath, '--version'], pattern: /cannot be combined/i },
      { args: ['--diff=a'], pattern: /--diff requires two/i },
    ];
    for (const { args, pattern } of usageCases) {
      const res = await runCli(args);
      expect(res.code, `expected exit 2 for ${args.join(' ')}`).toBe(2);
      expect(res.stderr).toMatch(pattern);
    }

    // Runtime/IO/verify errors stay exit 1
    const missingSummary = await runCli(['--summary', join(tmpDir, 'missing-pack-dir')]);
    expect(missingSummary.code).toBe(1);
    expect(missingSummary.stderr).toContain('pack.json');
  });

  it('4c492560: bounded parallel Unreal --sign export stages, commits, prunes stale files, and verifies cleanly across many zones', async () => {
    const capture = () => {
      const stdout: string[] = [];
      const stderr: string[] = [];
      return {
        stdout,
        stderr,
        io: {
          log: (line: string) => stdout.push(line),
          error: (line: string) => stderr.push(line),
          stderrWrite: (line: string) => stderr.push(line),
        },
      };
    };

    const makeMultiZoneProject = (zoneCount: number, districtCount: number) => {
      const zones = Array.from({ length: zoneCount }, (_, i) => ({
        ...minimalProject.zones[0],
        id: `zone-${String(i).padStart(2, '0')}`,
        name: `Zone ${i}`,
        gridX: (i % 6) * 12,
        gridY: Math.floor(i / 6) * 12,
        neighbors: [],
        exits: [],
        parentDistrictId: `district-${String(i % districtCount).padStart(2, '0')}`,
      }));
      const districts = Array.from({ length: districtCount }, (_, d) => ({
        ...minimalProject.districts[0],
        id: `district-${String(d).padStart(2, '0')}`,
        name: `District ${d}`,
        zoneIds: zones.filter((_, idx) => idx % districtCount === d).map((z) => z.id),
      }));
      return {
        ...minimalProject,
        id: `ue-parallel-${zoneCount}`,
        map: { ...minimalProject.map, gridWidth: 100, gridHeight: 100 },
        zones,
        districts,
        connections: [],
        spawnPoints: [{ ...minimalProject.spawnPoints[0], zoneId: 'zone-00', gridX: 2, gridY: 2, isDefault: true }],
        playerTemplate: { ...minimalProject.playerTemplate!, startingInventory: [] },
        entityPlacements: [],
        itemPlacements: [],
        encounterAnchors: [],
        landmarks: [],
        factionPresences: [],
        pressureHotspots: [],
        dialogues: [],
      };
    };

    const outDir = join(tmpDir, 'ue-parallel-signed-out');
    const proj24Path = join(tmpDir, 'ue-parallel-24.json');
    await writeFile(proj24Path, JSON.stringify(makeMultiZoneProject(24, 6), null, 2));

    const capExport1 = capture();
    expect(await runUnrealCli([proj24Path, '--out', outDir, '--sign'], capExport1.io), capExport1.stderr.join('\n')).toBe(0);

    const zones24 = (await readdir(join(outDir, 'zones'))).filter((f) => f.endsWith('.json'));
    const districts6 = (await readdir(join(outDir, 'districts'))).filter((f) => f.endsWith('.json'));
    expect(zones24).toHaveLength(24);
    expect(districts6).toHaveLength(6);
    expect((await readdir(join(outDir, 'zones'))).some((f) => f.endsWith('.tmp'))).toBe(false);

    const capVerify1 = capture();
    expect(await runUnrealCli(['--verify', outDir], capVerify1.io), capVerify1.stderr.join('\n')).toBe(0);
    expect(capVerify1.stdout.join('\n')).toContain('Signature valid');

    // Re-export with 8 zones and 2 districts to exercise parallel stale pruning + re-signing
    const proj8Path = join(tmpDir, 'ue-parallel-8.json');
    await writeFile(proj8Path, JSON.stringify(makeMultiZoneProject(8, 2), null, 2));
    const capExport2 = capture();
    expect(await runUnrealCli([proj8Path, '--out', outDir, '--sign'], capExport2.io), capExport2.stderr.join('\n')).toBe(0);

    expect((await readdir(join(outDir, 'zones'))).filter((f) => f.endsWith('.json'))).toHaveLength(8);
    expect((await readdir(join(outDir, 'districts'))).filter((f) => f.endsWith('.json'))).toHaveLength(2);

    const capVerify2 = capture();
    expect(await runUnrealCli(['--verify', outDir], capVerify2.io), capVerify2.stderr.join('\n')).toBe(0);
    expect(capVerify2.stdout.join('\n')).toContain('Signature valid');
  });
});
