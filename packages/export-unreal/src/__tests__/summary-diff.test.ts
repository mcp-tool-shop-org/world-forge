/**
 * summary-diff.test.ts — UE-FT-005 summary + diff helpers.
 *
 * The CLI wrappers are covered by cli.test.ts. These tests exercise the pure
 * functions by writing small pack fixtures to tmp dirs.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { exportToUnreal, UNREAL_PACK_FORMAT_VERSION } from '../export.js';
import { composeSignedMeta, signPackDirectory } from '../signing.js';
import { summarizePack, formatSummary } from '../summary.js';
import { diffPacks, formatDiff } from '../diff.js';
import type { UnrealContentPack } from '../export.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';

interface WrittenPack {
  dir: string;
  pack: UnrealContentPack;
}

async function writePack(root: string, name: string, pack: UnrealContentPack): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await mkdir(join(dir, 'zones'), { recursive: true });
  await mkdir(join(dir, 'districts'), { recursive: true });
  await mkdir(join(dir, 'actors'), { recursive: true });

  await writeFile(join(dir, 'pack.json'), JSON.stringify(pack.Meta, null, 2));
  await writeFile(join(dir, 'connections.json'), JSON.stringify(pack.Connections, null, 2));
  await writeFile(join(dir, 'world-partition.json'), JSON.stringify(pack.WorldPartition, null, 2));
  await writeFile(join(dir, 'actors', 'manifest.json'), JSON.stringify(pack.Actors, null, 2));
  await writeFile(
    join(dir, 'actors', 'parallax-manifest.json'),
    JSON.stringify(pack.Parallax, null, 2),
  );
  await writeFile(join(dir, 'actors', 'transitions.json'), JSON.stringify(pack.Transitions, null, 2));
  await writeFile(join(dir, 'actors', 'tiles.json'), JSON.stringify(pack.Tiles, null, 2));
  await writeFile(join(dir, 'actors', 'props.json'), JSON.stringify(pack.Props, null, 2));
  if (pack.Spawns !== undefined) {
    await writeFile(join(dir, 'actors', 'spawns.json'), JSON.stringify(pack.Spawns, null, 2));
  }
  for (const zone of pack.Zones) {
    await writeFile(join(dir, 'zones', `${zone.Id}.json`), JSON.stringify(zone, null, 2));
  }
  for (const d of pack.Districts) {
    await writeFile(join(dir, 'districts', `${d.Id}.json`), JSON.stringify(d, null, 2));
  }
  return dir;
}

async function buildPack(signing = false): Promise<WrittenPack['pack']> {
  const result = exportToUnreal(minimalProject);
  if (!result.success) throw new Error('export failed');
  if (!signing) return result.contentPack;
  return {
    ...result.contentPack,
    Meta: composeSignedMeta(result.contentPack.Meta),
  };
}

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'wf-ue-summary-diff-'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('summarizePack', () => {
  it('returns counts matching a known minimal pack', async () => {
    const pack = await buildPack();
    const dir = await writePack(root, 'baseline', pack);
    const result = await summarizePack(dir);
    if ('error' in result) throw new Error(result.error);
    expect(result.counts.zones).toBe(pack.Zones.length);
    expect(result.counts.districts).toBe(pack.Districts.length);
    expect(result.counts.actors).toBe(pack.Actors.All.length);
    expect(result.counts.spawns).toBe((pack.Spawns ?? []).length);
    expect(result.counts.connections).toBe(pack.Connections.length);
    expect(result.meta.formatVersion).toBe(UNREAL_PACK_FORMAT_VERSION);
    expect(result.meta.formatStatus).toBe('current');
    expect(result.meta.signed).toBe(false);
    expect(result.sizeBytes).toBeGreaterThan(0);
  });

  it('flags signed packs with signatureAlgorithm', async () => {
    const pack = await buildPack(false);
    const dir = await writePack(root, 'signed', pack);
    const signedMeta = await signPackDirectory(pack.Meta, dir);
    await writeFile(join(dir, 'pack.json'), JSON.stringify(signedMeta, null, 2));
    const result = await summarizePack(dir);
    if ('error' in result) throw new Error(result.error);
    expect(result.meta.signed).toBe(true);
    expect(result.meta.signatureAlgorithm).toBe('sha256');
    expect(result.meta.signatureValid).toBe(true);
  });

  it('F-97058e91: flags Meta-only signed packs on disk as INVALID without payload manifest', async () => {
    const pack = await buildPack(true);
    const dir = await writePack(root, 'signed-meta-only', pack);
    const result = await summarizePack(dir);
    if ('error' in result) throw new Error(result.error);
    expect(result.meta.signed).toBe(true);
    expect(result.meta.signatureValid).toBe(false);
    expect(result.meta.signatureReason).toMatch(/Meta-only|Signature\.files/i);
  });

  it('F-38fa7a71: reports INVALID when a signed pack.json is tampered', async () => {
    const pack = await buildPack(true);
    const tampered: UnrealContentPack = {
      ...pack,
      Meta: { ...pack.Meta, Name: 'TAMPERED NAME' },
    };
    const dir = await writePack(root, 'signed-tampered', tampered);
    const result = await summarizePack(dir);
    if ('error' in result) throw new Error(result.error);
    expect(result.meta.signed).toBe(true);
    expect(result.meta.signatureValid).toBe(false);
    expect(result.meta.signatureReason).toMatch(/mismatch/i);
    const text = formatSummary(result);
    expect(text).toMatch(/INVALID/);
  });

  it('formatSummary produces the expected labeled lines', async () => {
    const pack = await buildPack();
    const dir = await writePack(root, 'fmt', pack);
    const result = await summarizePack(dir);
    if ('error' in result) throw new Error(result.error);
    const text = formatSummary(result);
    expect(text).toContain('Pack:');
    expect(text).toContain(`FormatVersion: ${UNREAL_PACK_FORMAT_VERSION}`);
    expect(text).toContain('Zones:');
    expect(text).toContain('Signed:');
  });

  it('returns an actionable error for a missing pack dir', async () => {
    const result = await summarizePack(join(root, 'does-not-exist'));
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('pack.json');
      expect(result.hint).toBeDefined();
    }
  });

  it('returns an actionable error for a dir missing FormatVersion', async () => {
    const badDir = join(root, 'malformed');
    await mkdir(badDir, { recursive: true });
    await writeFile(join(badDir, 'pack.json'), JSON.stringify({ Id: 'x', Name: 'x' }));
    const result = await summarizePack(badDir);
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('FormatVersion');
    }
  });
});

describe('diffPacks', () => {
  it('reports all zeros for identical packs', async () => {
    const packA = await buildPack();
    const packB = await buildPack();
    const a = await writePack(root, 'diff-a', packA);
    const b = await writePack(root, 'diff-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.zones).toEqual({ added: [], removed: [], changed: [] });
    expect(result.districts).toEqual({ added: [], removed: [], changed: [] });
    expect(result.actors).toEqual({ added: [], removed: [], changed: [] });
    expect(result.parallax).toEqual({ added: [], removed: [], changed: [] });
    expect(result.transitions).toEqual({ added: [], removed: [], changed: [] });
    expect(result.spawns).toEqual({ added: [], removed: [], changed: [] });
    expect(result.formatVersion.changed).toBe(false);
    expect(result.signature.changed).toBe(false);
  });

  it('reports "1 added" when a zone is added', async () => {
    const packA = await buildPack();
    const packB = await buildPack();
    // Add an extra zone to B by copying an existing one with a new id.
    const cloneSource = packB.Zones[0];
    const extra = { ...cloneSource, Id: 'zone-extra-for-diff' };
    const packBPlus: UnrealContentPack = {
      ...packB,
      Zones: [...packB.Zones, extra],
    };
    const a = await writePack(root, 'diff-add-a', packA);
    const b = await writePack(root, 'diff-add-b', packBPlus);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.zones.added).toContain('zone-extra-for-diff');
    expect(result.zones.added.length).toBe(1);
    expect(result.zones.removed.length).toBe(0);
  });

  it('reports "1 removed" when an entity is dropped', async () => {
    const packA = await buildPack();
    if (packA.Actors.All.length === 0) return; // guard: minimal fixture has no entities
    const packB: UnrealContentPack = {
      ...packA,
      Actors: {
        ...packA.Actors,
        All: packA.Actors.All.slice(1),
      },
    };
    const a = await writePack(root, 'diff-rm-a', packA);
    const b = await writePack(root, 'diff-rm-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.actors.removed.length).toBe(1);
    expect(result.actors.added.length).toBe(0);
  });

  it('reports "1 changed" when a zone field is edited', async () => {
    const packA = await buildPack();
    const edited = {
      ...packA.Zones[0],
      Description: 'EDITED FOR DIFF TEST',
    };
    const packB: UnrealContentPack = {
      ...packA,
      Zones: [edited, ...packA.Zones.slice(1)],
    };
    const a = await writePack(root, 'diff-chg-a', packA);
    const b = await writePack(root, 'diff-chg-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.zones.changed).toContain(packA.Zones[0].Id);
  });

  it('calls out FormatVersion change explicitly', async () => {
    const packA = await buildPack();
    const packB: UnrealContentPack = {
      ...packA,
      Meta: { ...packA.Meta, FormatVersion: '1.0.0' },
    };
    const a = await writePack(root, 'diff-fmt-a', packA);
    const b = await writePack(root, 'diff-fmt-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.formatVersion.changed).toBe(true);
    expect(result.formatVersion.prev).toBe(UNREAL_PACK_FORMAT_VERSION);
    expect(result.formatVersion.next).toBe('1.0.0');
    const formatted = formatDiff(result);
    expect(formatted).toContain('FormatVersion');
  });

  it('calls out Signature addition', async () => {
    const packA = await buildPack(false);
    const packB = await buildPack(true);
    const a = await writePack(root, 'diff-sig-a', packA);
    const b = await writePack(root, 'diff-sig-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.signature.changed).toBe(true);
    expect(result.signature.next).toBe(true);
    const formatted = formatDiff(result);
    expect(formatted).toContain('Signature');
  });

  it('--detailed formatting lists ids with +/-/~ markers', async () => {
    const packA = await buildPack();
    const cloneSource = packA.Zones[0];
    const extra = { ...cloneSource, Id: 'zone-detailed-extra' };
    const packB: UnrealContentPack = { ...packA, Zones: [...packA.Zones, extra] };
    const a = await writePack(root, 'diff-detail-a', packA);
    const b = await writePack(root, 'diff-detail-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    const formatted = formatDiff(result, true);
    expect(formatted).toContain('+ zone-detailed-extra');
  });

  it('F-b76b7269: reports a changed parallax layer (ZoneId+LayerId)', async () => {
    const packA = await buildPack();
    const extra = {
      ZoneId: 'zone-entrance',
      LayerId: 'sky-diff',
      Depth: 10,
      AssetRef: 'asset-sky',
      ScrollFactor: 0.1,
      SuggestedScale: { X: 100, Y: 100 },
      ParentZoneOriginCm: { X: 0, Y: 0, Z: 0 },
    };
    const packB: UnrealContentPack = {
      ...packA,
      Parallax: { Actors: [...(packA.Parallax?.Actors ?? []), extra] },
    };
    const a = await writePack(root, 'diff-par-a', packA);
    const b = await writePack(root, 'diff-par-b', packB);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.parallax.added).toContain('zone-entrance+sky-diff');
    expect(result.parallax.added.length).toBe(1);
    const formatted = formatDiff(result);
    expect(formatted).toMatch(/Parallax:/);
    expect(formatted).toMatch(/1 added/);
  });

  it('F-b76b7269: reports a removed/changed transition by Id', async () => {
    const packA = await buildPack();
    const lift = {
      Id: 't-lift-diff',
      ZoneId: 'zone-entrance',
      TargetZoneId: 'zone-cellar',
      Type: 'elevator' as const,
      LocationCm: { X: 0, Y: 0, Z: 0 },
    };
    const packWith: UnrealContentPack = {
      ...packA,
      Transitions: [...(packA.Transitions ?? []), lift],
    };
    const packEdited: UnrealContentPack = {
      ...packA,
      Transitions: [{ ...lift, Label: 'EDITED' }],
    };
    const a = await writePack(root, 'diff-tr-a', packWith);
    const b = await writePack(root, 'diff-tr-b', packEdited);
    const result = await diffPacks(a, b);
    if ('error' in result) throw new Error(result.error);
    expect(result.transitions.changed).toContain('t-lift-diff');
    expect(result.transitions.changed.length).toBe(1);
  });

  it('returns an actionable error for a missing pack dir', async () => {
    const packA = await buildPack();
    const a = await writePack(root, 'diff-missing-a', packA);
    const result = await diffPacks(a, join(root, 'does-not-exist'));
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('pack.json');
      expect(result.hint).toBeDefined();
    }
  });

  it('F-c5cb5ee4: handles 1.2.0 packs without actors/spawns.json and diffs spawns against 1.3.0 packs', async () => {
    const pack13 = await buildPack();
    const pack12: UnrealContentPack = {
      ...pack13,
      Meta: { ...pack13.Meta, FormatVersion: '1.2.0' },
      Spawns: undefined,
    };
    const dir12 = await writePack(root, 'legacy-1-2', pack12);
    const dir13 = await writePack(root, 'current-1-3', pack13);

    const sum12 = await summarizePack(dir12);
    if ('error' in sum12) throw new Error(sum12.error);
    expect(sum12.counts.spawns).toBe(0);
    expect(sum12.meta.formatVersion).toBe('1.2.0');

    const diff = await diffPacks(dir12, dir13);
    if ('error' in diff) throw new Error(diff.error);
    expect(diff.spawns.added).toEqual((pack13.Spawns ?? []).map((s) => s.Id).sort());
    expect(diff.spawns.removed).toEqual([]);
    const formatted = formatDiff(diff, true);
    expect(formatted).toContain('Spawns:');
    expect(formatted).toContain('Transitions:   ');
  });

  it('UE-FT-008: reports FormatStatus (migratable, forward-compat, incompatible, malformed), HISM counts, and cross-major diff warnings', async () => {
    const base = await buildPack();
    const withHism: UnrealContentPack = {
      ...base,
      Props: {
        ...base.Props,
        InstancingHints: [
          {
            BatchKey: 'z1:prop:crate',
            ZoneId: 'z1',
            AssetId: 'crate',
            AssetKind: 'prop',
            InstanceCount: 4,
            InstanceTransforms: [{ X: 0, Y: 0, Z: 0 }],
          },
        ],
      },
    };
    const hDir = await writePack(root, 'hism-counts', withHism);
    const hSum = await summarizePack(hDir);
    if ('error' in hSum) throw new Error(hSum.error);
    expect(hSum.counts.hismPropHints).toBe(1);
    expect(hSum.counts.hismTotalInstances).toBe(4);
    expect(formatSummary(hSum)).toContain('HISM batches:');

    const migDir = await writePack(root, 'mig-1-1', { ...base, Meta: { ...base.Meta, FormatVersion: '1.1.0' } });
    const migSum = await summarizePack(migDir);
    if ('error' in migSum) throw new Error(migSum.error);
    expect(migSum.meta.formatStatus).toBe('migratable');
    expect(migSum.meta.migrationSteps.length).toBe(3);

    const fwdDir = await writePack(root, 'fwd-1-9', { ...base, Meta: { ...base.Meta, FormatVersion: '1.9.0' } });
    const fwdSum = await summarizePack(fwdDir);
    if ('error' in fwdSum) throw new Error(fwdSum.error);
    expect(fwdSum.meta.formatStatus).toBe('forward-compat');

    const v2Dir = await writePack(root, 'v2-incompat', { ...base, Meta: { ...base.Meta, FormatVersion: '2.0.0' } });
    const v2Sum = await summarizePack(v2Dir);
    if ('error' in v2Sum) throw new Error(v2Sum.error);
    expect(v2Sum.meta.formatStatus).toBe('incompatible');

    const badDir = await writePack(root, 'bad-fmt', { ...base, Meta: { ...base.Meta, FormatVersion: 'oops' } });
    const badSum = await summarizePack(badDir);
    if ('error' in badSum) throw new Error(badSum.error);
    expect(badSum.meta.formatStatus).toBe('malformed');

    const crossDiff = await diffPacks(hDir, v2Dir);
    if ('error' in crossDiff) throw new Error(crossDiff.error);
    expect(crossDiff.formatCompatibility.compatible).toBe(false);
    expect(crossDiff.formatCompatibility.relation).toBe('major-mismatch');
    expect(formatDiff(crossDiff)).toContain('FormatWarning:');
  });
});

describe('in-memory diffPacks(prevPack, nextPack)', () => {
  it('diffs two UnrealContentPack objects without touching disk', async () => {
    const prev = await buildPack();
    const next: UnrealContentPack = structuredClone(prev);
    next.Zones[0].DisplayName = 'Updated Hall';
    next.Zones.push({ ...structuredClone(next.Zones[0]), Id: 'zone-extra', DisplayName: 'Extra' });
    next.Parallax = {
      Actors: [{ ZoneId: 'zone-entrance', LayerId: 'bg-sky' } as UnrealContentPack['Parallax']['Actors'][number]],
    };
    next.Transitions = [{ Id: 'tr-1' } as UnrealContentPack['Transitions'][number]];

    const res = await diffPacks(prev, next, { prevLabel: 'v1', nextLabel: 'v2' });
    if ('error' in res) throw new Error(res.error);
    expect(res.prevDir).toBe('v1');
    expect(res.newDir).toBe('v2');
    expect(res.zones.changed).toEqual(['zone-entrance']);
    expect(res.zones.added).toEqual(['zone-extra']);
    expect(res.parallax.added).toEqual(['zone-entrance+bg-sky']);
    expect(res.transitions.added).toEqual(['tr-1']);
    expect(res.formatVersion.changed).toBe(false);
  });

  it('returns structured DiffError on missing Meta or mixed argument types', async () => {
    const valid = await buildPack();
    const badPrev = await diffPacks({} as UnrealContentPack, valid);
    expect('error' in badPrev).toBe(true);
    const badNext = await diffPacks(valid, {} as UnrealContentPack);
    expect('error' in badNext).toBe(true);
    const badPrevType = await diffPacks(null as unknown as UnrealContentPack, valid);
    expect('error' in badPrevType).toBe(true);
    const badNextType = await diffPacks(valid, [] as unknown as UnrealContentPack);
    expect('error' in badNextType).toBe(true);
    const mixed = await (diffPacks as (a: unknown, b: unknown) => Promise<unknown>)('/tmp/a', valid);
    expect(typeof (mixed as { error?: unknown }).error).toBe('string');
  });
});

describe('F-88fb7bee: v1.2+ diff coverage, null-prototype safety, undefined omission, and corrupt JSON warnings', () => {
  it('diffs connections, strata (strata + links), tiles, props, hazards, and worldPartition in-memory and on disk', async () => {
    const prev = await buildPack();
    const next: UnrealContentPack = structuredClone(prev);

    next.Connections = [
      ...next.Connections,
      {
        FromZoneId: 'zone-entrance',
        ToZoneId: 'zone-cellar',
        Kind: 'stairs',
        Bidirectional: true,
        StreamMode: 'load',
      },
    ];
    next.Strata = {
      Strata: [
        { Id: 'stratum-surface', Name: 'Surface', Order: 0, ZBand: 0, VisibleStrata: [], Tags: [] },
      ],
      Links: [
        {
          Id: 'slink-1',
          FromStratumId: 'stratum-surface',
          ToStratumId: 'stratum-deep',
          Bidirectional: true,
          LinkType: 'stairs',
          LocationCm: { X: 0, Y: 0, Z: 0 },
        },
      ],
    };
    next.Tiles = {
      Layers: [
        { Id: 'layer-ground', Name: 'Ground', ZIndex: 0, Cells: [], CollisionBoxes: [], TileCount: 0, ImageBacked: false },
      ],
      CollisionBoxes: [],
      HismClusters: [],
      InstancingHints: [
        {
          BatchKey: 'z1:tile:stone',
          ZoneId: 'z1',
          AssetId: 'stone',
          AssetKind: 'tile',
          InstanceCount: 5,
          InstanceTransforms: [],
        },
      ],
    };
    next.Props = {
      Actors: [
        {
          Id: 'prop-inst-1',
          PropId: 'crate',
          DisplayName: 'Crate',
          LocationCm: { X: 0, Y: 0, Z: 0 },
          WidthTiles: 1,
          HeightTiles: 1,
          Walkable: false,
          Interactable: false,
          Tags: [],
        },
      ],
      CollisionBoxes: [],
    };
    next.Hazards = {
      Definitions: [
        {
          Id: 'haz-fire',
          Name: 'Fire',
          Effects: [{ Kind: 'instakill' }],
          Trigger: 'on-enter',
          MoveCostDelta: 0,
          Passable: 'passable',
          BlocksVision: false,
          Tags: [],
        },
      ],
      Volumes: [
        {
          Id: 'vol-fire-1',
          HazardId: 'haz-fire',
          ZoneId: 'zone-entrance',
          OriginCm: { X: 0, Y: 0, Z: 0 },
          ExtentCm: { WidthCm: 100, DepthCm: 100, HeightCm: 100 },
          Trigger: 'on-enter',
          MoveCostDelta: 0,
          Passable: 'passable',
          BlocksVision: false,
          Effects: [{ Kind: 'instakill' }],
        },
      ],
    };
    next.WorldPartition = {
      ...next.WorldPartition,
      CellSizeCm: next.WorldPartition.CellSizeCm * 2,
    };

    // In-memory check
    const memDiff = await diffPacks(prev, next);
    if ('error' in memDiff) throw new Error(memDiff.error);
    expect(memDiff.connections.added).toContain('zone-entrance->zone-cellar:stairs');
    expect(memDiff.strata.strata.added).toEqual(['stratum-surface']);
    expect(memDiff.strata.links.added).toEqual(['slink-1']);
    expect(memDiff.tiles.added).toContain('layer-ground');
    expect(memDiff.tiles.added).toContain('hint:z1:tile:stone');
    expect(memDiff.props.added).toEqual(['prop-inst-1']);
    expect(memDiff.hazards.added).toEqual(['def:haz-fire', 'vol:vol-fire-1']);
    expect(memDiff.worldPartition).toEqual({ changed: true, changedFields: ['CellSizeCm'] });

    // On-disk check (including strata.json and hazards.json)
    const dirA = await writePack(root, 'v12-diff-a', prev);
    const dirB = await writePack(root, 'v12-diff-b', next);
    await writeFile(join(dirA, 'actors', 'strata.json'), JSON.stringify(prev.Strata, null, 2));
    await writeFile(join(dirB, 'actors', 'strata.json'), JSON.stringify(next.Strata, null, 2));
    await writeFile(join(dirA, 'actors', 'hazards.json'), JSON.stringify(prev.Hazards, null, 2));
    await writeFile(join(dirB, 'actors', 'hazards.json'), JSON.stringify(next.Hazards, null, 2));

    const diskDiff = await diffPacks(dirA, dirB);
    if ('error' in diskDiff) throw new Error(diskDiff.error);
    expect(diskDiff.warnings).toBeUndefined();
    expect(diskDiff.connections.added).toContain('zone-entrance->zone-cellar:stairs');
    expect(diskDiff.strata.strata.added).toEqual(['stratum-surface']);
    expect(diskDiff.strata.links.added).toEqual(['slink-1']);
    expect(diskDiff.tiles.added).toContain('layer-ground');
    expect(diskDiff.props.added).toEqual(['prop-inst-1']);
    expect(diskDiff.hazards.added).toEqual(['def:haz-fire', 'vol:vol-fire-1']);
    expect(diskDiff.worldPartition).toEqual({ changed: true, changedFields: ['CellSizeCm'] });

    const formatted = formatDiff(diskDiff, true);
    expect(formatted).toContain('Connections:');
    expect(formatted).toContain('Strata:');
    expect(formatted).toContain('StratumLinks:');
    expect(formatted).toContain('Tiles:');
    expect(formatted).toContain('Props:');
    expect(formatted).toContain('Hazards:');
    expect(formatted).toContain('WorldPartition: changed (CellSizeCm)');
    expect(formatted).toContain('  ~ CellSizeCm');
  });

  it('handles __proto__ and constructor IDs safely without polluting Object.prototype', async () => {
    const prev = await buildPack();
    const next = structuredClone(prev);
    const protoZone = { ...structuredClone(prev.Zones[0]), Id: '__proto__', DisplayName: 'Proto Zone' };
    const ctorZone = { ...structuredClone(prev.Zones[0]), Id: 'constructor', DisplayName: 'Ctor Zone' };
    next.Zones = [...next.Zones, protoZone, ctorZone];

    const res = await diffPacks(prev, next);
    if ('error' in res) throw new Error(res.error);
    expect(res.zones.added).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>).DisplayName).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('omits undefined-valued object keys in canonicalStringify to match signing.ts', async () => {
    const prev = await buildPack();
    const next = structuredClone(prev);
    // Attach an explicit undefined property that JSON round-tripping would omit.
    (next.Zones[0] as unknown as Record<string, unknown>).OptionalNote = undefined;

    const res = await diffPacks(prev, next);
    if ('error' in res) throw new Error(res.error);
    expect(res.zones.changed).toEqual([]);
  });

  it('records corrupt JSON read failures in diff.warnings instead of silently dropping files', async () => {
    const prev = await buildPack();
    const dirA = await writePack(root, 'corrupt-diff-a', prev);
    const dirB = await writePack(root, 'corrupt-diff-b', prev);
    await writeFile(join(dirB, 'zones', `${prev.Zones[0].Id}.json`), '{ broken json');
    await writeFile(join(dirB, 'actors', 'hazards.json'), 'not-json');

    const res = await diffPacks(dirA, dirB);
    if ('error' in res) throw new Error(res.error);
    expect(res.warnings).toBeDefined();
    expect(res.warnings!.length).toBeGreaterThanOrEqual(2);
    expect(res.warnings!.some((w) => w.includes(`zones/${prev.Zones[0].Id}.json`))).toBe(true);
    expect(res.warnings!.some((w) => w.includes('actors/hazards.json'))).toBe(true);

    const formatted = formatDiff(res);
    expect(formatted).toContain('Warnings:');
    expect(formatted).toContain('actors/hazards.json');
  });
});
