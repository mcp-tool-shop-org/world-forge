/**
 * stage-b-robustness.test.ts — Wave 9 Stage B regression suite for @world-forge/export-unreal.
 *
 * Covers: F-049b231c, F-3cfb49da, F-556da0cc, F-b015df2a, F-c05ddc11, F-cbd58933, F-f1015640.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile, spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldProject } from '@world-forge/schema';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import {
  exportToUnreal,
  importFromUnreal,
  isMigrationError,
  migratePack,
  pixelsToUnrealCm,
  type UnrealContentPack,
  type UnrealPackMeta,
} from '../index.js';
import { canonicalize, signMeta, verifyPackSignature } from '../signing.js';
import { summarizePack } from '../summary.js';
import { diffPacks } from '../diff.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');

function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    execFile(
      process.execPath,
      [CLI_PATH, ...args],
      { shell: false, windowsHide: true, timeout: 15_000 },
      (error, stdout, stderr) => {
        const code = error
          ? typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
            ? (error as unknown as { code: number }).code
            : 1
          : 0;
        resolvePromise({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

let tmpDir: string;
let validJsonPath: string;

beforeAll(async () => {
  await access(CLI_PATH);
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-ue-stage-b-'));
  validJsonPath = join(tmpDir, 'valid.json');
  await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
  if (tmpDir) {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

describe('F-049b231c: migratePack and verifyPackSignature guard null/partial metadata', () => {
  it('migratePack returns MALFORMED_VERSION without throwing on null or non-object meta', () => {
    for (const bad of [null, undefined, 'str', 42, []]) {
      const res = migratePack(bad as unknown as UnrealPackMeta, '1.3.0');
      expect(isMigrationError(res)).toBe(true);
      if (isMigrationError(res)) {
        expect(res.code).toBe('MALFORMED_VERSION');
      }
    }
  });

  it('verifyPackSignature returns { valid: false } without throwing on malformed meta or Signature', () => {
    for (const bad of [
      null,
      undefined,
      'str',
      [],
      { Signature: 'bad' },
      { Signature: [] },
      { Signature: { algorithm: 'sha256', value: 'aa', signedFields: [123] } },
      {
        Signature: {
          algorithm: 'sha256',
          value: 'a'.repeat(64),
          signedFields: ['Id'],
          files: 'not-an-object',
        },
      },
      {
        Signature: {
          algorithm: 'sha256',
          value: 'a'.repeat(64),
          signedFields: ['Id'],
          files: { '../escape.json': 'a'.repeat(64) },
        },
      },
    ]) {
      const res = verifyPackSignature(bad as unknown as UnrealPackMeta);
      expect(res.valid).toBe(false);
      expect(typeof res.reason).toBe('string');
    }
  });
});

describe('F-f1015640: pixelsToUnrealCm rejects non-finite tileSize', () => {
  it('throws RangeError when tileSize is NaN or Infinity', () => {
    expect(() => pixelsToUnrealCm(32, Number.NaN, 100)).toThrow(RangeError);
    expect(() => pixelsToUnrealCm(32, Number.POSITIVE_INFINITY, 100)).toThrow(RangeError);
    expect(() => pixelsToUnrealCm(32, Number.NEGATIVE_INFINITY, 100)).toThrow(RangeError);
  });
});

describe('F-b015df2a: deterministic sorted-key serialization and cloned entity arrays', () => {
  it('produces identical JSON for reordered district scarcityDefaults and entity custom/stats/resources, and clones arrays', () => {
    const tags = ['guard', 'elite'];
    const goals = ['patrol'];
    const fears = ['fire'];
    const customA: Record<string, string> = { zeta: '1', alpha: '2' };
    const customB: Record<string, string> = { alpha: '2', zeta: '1' };

    const makeProj = (
      scarcity: Record<string, number>,
      custom: Record<string, string>,
      stats: Record<string, number>,
      resources: Record<string, number>,
    ): WorldProject => ({
      ...minimalProject,
      districts: minimalProject.districts.map((d) => ({
        ...d,
        economyProfile: { ...d.economyProfile, scarcityDefaults: scarcity },
      })),
      entityPlacements: [
        {
          entityId: 'ent-guard',
          name: 'Guard',
          zoneId: minimalProject.zones[0].id,
          gridX: 1,
          gridY: 1,
          role: 'npc',
          tags,
          custom,
          stats,
          resources,
          ai: { profileId: 'p1', goals, fears },
        },
      ],
    });

    const outA = exportToUnreal(makeProj({ grain: 2, iron: 5 }, customA, { str: 5, agi: 3 }, { mp: 4, hp: 10 }));
    const outB = exportToUnreal(makeProj({ iron: 5, grain: 2 }, customB, { agi: 3, str: 5 }, { hp: 10, mp: 4 }));
    expect(outA.success && outB.success).toBe(true);
    if (!outA.success || !outB.success) return;

    expect(JSON.stringify(outA.contentPack.Districts)).toBe(JSON.stringify(outB.contentPack.Districts));
    expect(JSON.stringify(outA.contentPack.Actors)).toBe(JSON.stringify(outB.contentPack.Actors));

    // Mutating exported actor arrays/objects must not mutate caller input arrays/objects.
    outA.contentPack.Actors.All[0].Tags?.push('mutated');
    outA.contentPack.Actors.All[0].AI?.Goals?.push('mutated');
    outA.contentPack.Actors.All[0].AI?.Fears?.push('mutated');
    if (outA.contentPack.Actors.All[0].Custom) {
      outA.contentPack.Actors.All[0].Custom.alpha = 'mutated';
    }
    expect(tags).toEqual(['guard', 'elite']);
    expect(goals).toEqual(['patrol']);
    expect(fears).toEqual(['fire']);
    expect(customA.alpha).toBe('2');
  });
});

describe('F-3cfb49da: importFromUnreal finite guards, prop readCmVec, and dropped-actor fidelity', () => {
  it('never injects NaN on missing/non-finite ElevationCm, ElevationRangeCm, GravityCmPerSec2, LocationCm, or WorldPartition.ExtentCm, and surfaces Actors.Dropped', () => {
    const exp = exportToUnreal(minimalProject);
    if (!exp.success) throw new Error('export failed');
    const base = exp.contentPack;

    const handEdited: UnrealContentPack = {
      ...base,
      Zones: base.Zones.map((z, idx) =>
        idx === 0
          ? {
              ...z,
              ElevationCm: undefined as unknown as number,
              ElevationRangeCm: { FloorCm: undefined as unknown as number, CeilingCm: Number.NaN },
              GravityCmPerSec2: Number.POSITIVE_INFINITY,
            }
          : z,
      ),
      Actors: {
        ...base.Actors,
        Incomplete: true,
        Dropped: [{ ActorId: 'orphan-npc', ZoneId: 'ghost-zone', Reason: 'Zone "ghost-zone" not found.' }],
      },
      Props: {
        Actors: [
          {
            Id: 'prop-missing-loc',
            PropId: 'crate',
            DisplayName: 'Crate',
            LocationCm: undefined as unknown as { X: number; Y: number; Z: number },
            WidthTiles: 1,
            HeightTiles: 1,
            Walkable: false,
            Interactable: false,
            Tags: [],
          },
          {
            Id: 'prop-nan-loc',
            PropId: 'crate',
            DisplayName: 'Crate',
            LocationCm: { X: Number.NaN, Y: -200, Z: 0 },
            WidthTiles: 1,
            HeightTiles: 1,
            Walkable: false,
            Interactable: false,
            Tags: [],
          },
        ],
        CollisionBoxes: [],
      },
      WorldPartition: {
        ...base.WorldPartition,
        ExtentCm: { WidthCm: Number.NaN, DepthCm: Number.POSITIVE_INFINITY },
      },
    };

    const imported = importFromUnreal(handEdited);
    expect(imported.success).toBe(true);
    if (!imported.success) return;

    const z0 = imported.project.zones[0];
    expect(z0.elevation).toBeUndefined();
    expect(z0.elevationRange).toBeUndefined();
    expect(z0.gravityOverride).toBeUndefined();

    expect(Number.isFinite(imported.project.map.gridWidth)).toBe(true);
    expect(Number.isFinite(imported.project.map.gridHeight)).toBe(true);
    expect(imported.project.map.gridWidth).toBe(1);
    expect(imported.project.map.gridHeight).toBe(1);

    expect(imported.project.propPlacements).toHaveLength(2);
    expect(imported.project.propPlacements[0]).toMatchObject({ id: 'prop-missing-loc', gridX: 0, gridY: 0 });
    expect(imported.project.propPlacements[1]).toMatchObject({ id: 'prop-nan-loc', gridX: 0, gridY: 2 });
    expect(
      imported.fidelity.entries.some((e) => e.fieldPath === 'propPlacements.prop-missing-loc.LocationCm'),
    ).toBe(true);
    expect(
      imported.fidelity.entries.some((e) => e.fieldPath === 'propPlacements.prop-nan-loc.LocationCm'),
    ).toBe(true);

    expect(imported.fidelity.summary.incomplete).toBe(true);
    expect(imported.fidelity.summary.droppedEntityCount).toBe(1);
    expect(imported.fidelity.entries.some((e) => e.fieldPath === 'Actors.Dropped.orphan-npc')).toBe(true);
  });
});

describe('F-cbd58933: summarizePack and diffPacks handle null pack.json and null array elements', () => {
  it('returns clean SummaryError / DiffError when pack.json contains JSON null or array', async () => {
    const nullDir = join(tmpDir, 'null-pack');
    const arrDir = join(tmpDir, 'array-pack');
    await mkdir(nullDir, { recursive: true });
    await mkdir(arrDir, { recursive: true });
    await writeFile(join(nullDir, 'pack.json'), 'null');
    await writeFile(join(arrDir, 'pack.json'), '[]');

    const sumNull = await summarizePack(nullDir);
    expect('error' in sumNull).toBe(true);
    const sumArr = await summarizePack(arrDir);
    expect('error' in sumArr).toBe(true);

    const diffNull = await diffPacks(nullDir, arrDir);
    expect('error' in diffNull).toBe(true);
  });

  it('skips null/primitive elements in manifest arrays without discarding surviving diff entries', async () => {
    const dirA = join(tmpDir, 'diff-null-elem-a');
    const dirB = join(tmpDir, 'diff-null-elem-b');
    await runCli([validJsonPath, '--out', dirA]);
    await runCli([validJsonPath, '--out', dirB]);

    await writeFile(
      join(dirB, 'actors', 'manifest.json'),
      JSON.stringify({
        ByZone: {},
        All: [null, 42, { ActorId: 'new-actor-after-null', ZoneId: 'zone-entrance', Role: 'npc' }],
        Dropped: [],
        Incomplete: false,
      }),
    );
    await writeFile(
      join(dirB, 'actors', 'transitions.json'),
      JSON.stringify([null, 'bad', { Id: 'tr-after-null', ZoneId: 'zone-entrance', TargetZoneId: 'zone-cellar' }]),
    );
    await writeFile(
      join(dirB, 'actors', 'spawns.json'),
      JSON.stringify([null, { Id: 'sp-after-null', ZoneId: 'zone-entrance', IsDefault: false }]),
    );
    await writeFile(
      join(dirB, 'actors', 'parallax-manifest.json'),
      JSON.stringify({ Actors: [null, { ZoneId: 'zone-entrance', LayerId: 'bg-after-null' }] }),
    );

    const diff = await diffPacks(dirA, dirB);
    expect('error' in diff).toBe(false);
    if ('error' in diff) return;
    expect(diff.actors.added).toContain('new-actor-after-null');
    expect(diff.transitions.added).toContain('tr-after-null');
    expect(diff.spawns.added).toContain('sp-after-null');
    expect(diff.parallax.added).toContain('zone-entrance+bg-after-null');
  });
});

describe('F-c05ddc11 & F-556da0cc: CLI stale pruning, full-pack payload signing/verification, structured write errors, and EPIPE', () => {
  it('canonicalize sorts nested object keys recursively', () => {
    const metaA = {
      Id: 'p',
      Name: 'P',
      Description: 'd',
      Version: '1.0.0',
      SourceProjectId: 'p',
      TileSizeCm: 100,
      SourceTileSizePx: 32,
      FormatVersion: '1.3.0',
      Extra: { z: 1, a: { d: 4, c: 3 } },
    } as unknown as UnrealPackMeta;
    const metaB = {
      Id: 'p',
      Name: 'P',
      Description: 'd',
      Version: '1.0.0',
      SourceProjectId: 'p',
      TileSizeCm: 100,
      SourceTileSizePx: 32,
      FormatVersion: '1.3.0',
      Extra: { a: { c: 3, d: 4 }, z: 1 },
    } as unknown as UnrealPackMeta;
    expect(canonicalize(metaA, ['Id', 'Extra'])).toBe(canonicalize(metaB, ['Id', 'Extra']));
    // Meta-only backward compatibility
    const metaSigned = { ...metaA, Signature: signMeta(metaA) };
    expect(verifyPackSignature(metaSigned).valid).toBe(true);
  });

  it('prunes stale zones/*.json and districts/*.json when re-exporting a smaller project into --out', async () => {
    const outDir = join(tmpDir, 'reexport-prune');
    const first = await runCli([validJsonPath, '--out', outDir]);
    expect(first.code).toBe(0);
    expect(await readdir(join(outDir, 'zones'))).toHaveLength(2);
    expect(await readdir(join(outDir, 'districts'))).toHaveLength(1);

    const shrunkProject: WorldProject = {
      ...minimalProject,
      zones: [{ ...minimalProject.zones[0], neighbors: [], exits: [], parentDistrictId: undefined }],
      districts: [],
      connections: [],
      factionPresences: [],
      itemPlacements: [],
      playerTemplate: minimalProject.playerTemplate
        ? { ...minimalProject.playerTemplate, startingInventory: [] }
        : undefined,
      entityPlacements: minimalProject.entityPlacements.filter((e) => e.zoneId === minimalProject.zones[0].id),
      spawnPoints: minimalProject.spawnPoints.filter((s) => s.zoneId === minimalProject.zones[0].id),
      encounterAnchors: minimalProject.encounterAnchors.filter((a) => a.zoneId === minimalProject.zones[0].id),
      landmarks: minimalProject.landmarks.filter((l) => l.zoneId === minimalProject.zones[0].id),
      pressureHotspots: minimalProject.pressureHotspots.filter((p) => p.zoneId === minimalProject.zones[0].id),
    };
    const shrunkJsonPath = join(tmpDir, 'shrunk.json');
    await writeFile(shrunkJsonPath, JSON.stringify(shrunkProject, null, 2));

    const baselineDir = join(tmpDir, 'reexport-baseline');
    await runCli([validJsonPath, '--out', baselineDir]);
    const second = await runCli([shrunkJsonPath, '--out', outDir]);
    expect(second.code).toBe(0);

    expect(await readdir(join(outDir, 'zones'))).toEqual(['zone-entrance.json']);
    expect(await readdir(join(outDir, 'districts'))).toEqual([]);

    const summary = await summarizePack(outDir);
    expect('error' in summary).toBe(false);
    if (!('error' in summary)) {
      expect(summary.counts.zones).toBe(1);
      expect(summary.counts.districts).toBe(0);
    }

    const diff = await diffPacks(baselineDir, outDir);
    expect('error' in diff).toBe(false);
    if (!('error' in diff)) {
      expect(diff.zones.removed).toEqual(['zone-cellar']);
      expect(diff.districts.removed).toEqual([minimalProject.districts[0].id]);
    }
  });

  it('--sign hashes all payload files and --verify rejects tampered, deleted, or unexpected payload files', async () => {
    const outDir = join(tmpDir, 'signed-payload');
    const res = await runCli([validJsonPath, '--out', outDir, '--sign']);
    expect(res.code).toBe(0);

    const meta = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8')) as UnrealPackMeta;
    expect(meta.Signature?.files).toBeDefined();
    expect(Object.keys(meta.Signature?.files ?? {})).toContain('zones/zone-entrance.json');
    expect(Object.keys(meta.Signature?.files ?? {})).toContain('actors/manifest.json');
    expect(Object.keys(meta.Signature?.files ?? {})).toContain('connections.json');
    expect(Object.keys(meta.Signature?.files ?? {})).toContain('world-partition.json');

    const okVerify = await runCli(['--verify', outDir]);
    expect(okVerify.code).toBe(0);
    expect(okVerify.stdout).toContain('Signature valid (sha256).');

    // 1. Tamper with a zone file
    const zonePath = join(outDir, 'zones', 'zone-entrance.json');
    const originalZone = await readFile(zonePath, 'utf-8');
    await writeFile(zonePath, originalZone.replace('Entrance', 'Tampered Entrance'));
    const tamperVerify = await runCli(['--verify', outDir]);
    expect(tamperVerify.code).not.toBe(0);
    expect(tamperVerify.stderr).toContain('zones/zone-entrance.json');

    // Restore zone file -> valid again
    await writeFile(zonePath, originalZone);
    expect((await runCli(['--verify', outDir])).code).toBe(0);

    // 2. Drop an unexpected stale file into zones/
    const extraPath = join(outDir, 'zones', 'stale-extra.json');
    await writeFile(extraPath, '{"Id":"stale-extra"}');
    const extraVerify = await runCli(['--verify', outDir]);
    expect(extraVerify.code).not.toBe(0);
    expect(extraVerify.stderr).toContain('stale-extra.json');
    await unlink(extraPath);

    // 3. Delete a signed payload file
    await unlink(zonePath);
    const missingVerify = await runCli(['--verify', outDir]);
    expect(missingVerify.code).not.toBe(0);
    expect(missingVerify.stderr).toContain('missing');
  });

  it('reports structured errors for regular-file --out and mid-batch write failures, and guards EPIPE', async () => {
    const fileOut = join(tmpDir, 'regular-file-out.json');
    await writeFile(fileOut, 'plain');
    const fileRes = await runCli([validJsonPath, '--out', fileOut]);
    expect(fileRes.code).toBe(1);
    expect(fileRes.stderr).toContain('not a directory');
    expect(fileRes.stderr).toContain('Hint:');
    expect(fileRes.stderr).not.toContain('Fatal:');

    // Mid-batch failure: pre-create actors/tiles.json as a directory so writeFile fails mid-batch with EISDIR/EPERM.
    const brokenOut = join(tmpDir, 'mid-batch-broken');
    await mkdir(join(brokenOut, 'actors', 'tiles.json'), { recursive: true });
    const midRes = await runCli([validJsonPath, '--out', brokenOut]);
    expect(midRes.code).toBe(1);
    expect(midRes.stderr).toContain('Pack incomplete');
    expect(midRes.stderr).toContain('must not be loaded by UE5');
    expect(midRes.stderr).toContain('actors/tiles.json');

    // EPIPE guard on early stdout close
    const pipeRes = await new Promise<{ code: number | null; stderr: string }>((resolvePromise) => {
      const child = spawn(process.execPath, [CLI_PATH, '--help'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.stdout.once('data', () => {
        child.stdout.destroy();
      });
      child.on('close', (code) => {
        resolvePromise({ code, stderr });
      });
    });
    expect(pipeRes.code).toBe(0);
    expect(pipeRes.stderr).not.toContain('EPIPE');
  });
});
