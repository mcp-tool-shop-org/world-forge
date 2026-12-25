// wave9-stage-b-robustness.test.ts — Wave 9 Stage B regression coverage for
// F-08d73c9d, F-69aa8401, F-b75abba7, F-10aef322, F-36fb1605, and F-d557e320.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildReviewSnapshot,
  __classifyValidationDomain,
  __resetClassifyDomainWarnings,
} from '../review.js';
import { advisoryValidation } from '../advisory.js';
import { scanDependencies } from '../dependencies.js';
import { presentationAdvisories } from '../presentation.js';
import { normalizeProjectShape } from '../project-shape.js';
import { validateProject } from '../validate.js';
import {
  parseSpawnCondition,
  formatSpawnCondition,
  validateSpawnCondition,
} from '../spawn-condition.js';
import { minimalProject } from './fixtures/minimal.js';
import type { WorldProject } from '../project.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../../..');
const SYNC_VERSION_SCRIPT = resolve(REPO_ROOT, 'scripts/sync-version.mjs');
const CHECK_PACK_SCRIPT = resolve(REPO_ROOT, 'scripts/check-pack.mjs');

function cloneProject(overrides: Record<string, unknown> = {}): WorldProject {
  return {
    ...(JSON.parse(JSON.stringify(minimalProject)) as WorldProject),
    ...overrides,
  } as WorldProject;
}

// Compile-time exhaustive key map of WorldProject so adding a key to WorldProject
// forces this test to verify its classification prefix.
const ALL_WORLD_PROJECT_KEYS_LOOKUP: Record<keyof WorldProject, true> = {
  id: true,
  name: true,
  description: true,
  version: true,
  genre: true,
  tones: true,
  difficulty: true,
  narratorTone: true,
  schemaVersion: true,
  mode: true,
  author: true,
  license: true,
  category: true,
  projectTags: true,
  map: true,
  zones: true,
  connections: true,
  districts: true,
  landmarks: true,
  factionPresences: true,
  pressureHotspots: true,
  dialogues: true,
  playerTemplate: true,
  buildCatalog: true,
  progressionTrees: true,
  entityPlacements: true,
  itemPlacements: true,
  encounterAnchors: true,
  spawnPoints: true,
  craftingStations: true,
  marketNodes: true,
  buildings: true,
  hubs: true,
  strongholds: true,
  strata: true,
  stratumLinks: true,
  hazardDefinitions: true,
  tilesets: true,
  tileLayers: true,
  props: true,
  propPlacements: true,
  ambientLayers: true,
  assets: true,
  assetPacks: true,
  lootTables: true,
  transitions: true,
  presentation: true,
};

describe('F-08d73c9d: KNOWN_WORLD_PREFIXES completeness and scanDependencies zone-ref coverage', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    __resetClassifyDomainWarnings();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('classifies every WorldProject key plus "project" root path without console.warn', () => {
    const keys = [...Object.keys(ALL_WORLD_PROJECT_KEYS_LOOKUP), 'project'];
    for (const key of keys) {
      const bucket = __classifyValidationDomain(key, false);
      expect(typeof bucket).toBe('string');
      const nestedBucket = __classifyValidationDomain(`${key}.subField`, false);
      expect(typeof nestedBucket).toBe('string');
    }
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not warn when buildReviewSnapshot classifies presentation or root project errors', () => {
    const withBadPresentation = cloneProject({ presentation: 'not-an-object' });
    const snap1 = buildReviewSnapshot(withBadPresentation);
    expect(snap1.health).toBe('blocked');

    const snap2 = buildReviewSnapshot(null as unknown as WorldProject);
    expect(snap2.health).toBe('blocked');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('emits broken zone-ref edges for neighbors, exits, patrolRoutes, ambientLayers, and stratumLinks', () => {
    const p = cloneProject();
    p.zones[0].neighbors = ['ghost-neighbor'];
    p.zones[0].exits = [{ targetZoneId: 'ghost-exit', label: 'Door' }];
    p.factionPresences = [{
      factionId: 'wardens',
      districtIds: [p.districts[0].id],
      influence: 50,
      alertLevel: 10,
      patrolRoutes: [{ zoneIds: ['ghost-patrol'] }],
    }];
    p.ambientLayers = [{
      id: 'fog-1',
      name: 'Fog',
      type: 'fog',
      intensity: 0.5,
      zoneIds: ['ghost-ambient'],
    }];
    p.strata = [
      { id: 'upper', name: 'Upper', order: 1, tags: [] },
      { id: 'lower', name: 'Lower', order: 0, tags: [] },
    ];
    p.stratumLinks = [{
      id: 'stairs-1',
      fromStratumId: 'upper',
      toStratumId: 'lower',
      fromZoneId: 'ghost-from-anchor',
      toZoneId: 'ghost-to-anchor',
      bidirectional: true,
      linkType: 'stairs',
    }];

    const report = scanDependencies(p);
    const brokenTargets = report.edges
      .filter((e) => e.domain === 'zone-ref' && e.status === 'broken')
      .map((e) => `${e.sourceType}:${e.fieldName}:${e.targetId}`);

    expect(brokenTargets).toEqual(expect.arrayContaining([
      'zone:neighbors:ghost-neighbor',
      'zone:exits.targetZoneId:ghost-exit',
      'factionPresence:patrolRoutes.zoneIds:ghost-patrol',
      'ambientLayer:zoneIds:ghost-ambient',
      'stratumLink:fromZoneId:ghost-from-anchor',
      'stratumLink:toZoneId:ghost-to-anchor',
    ]));
  });
});

describe('F-69aa8401: null/non-object hardening, finite avgProbability, and prototype-key safety', () => {
  it('handles null, primitive, and array project roots without throwing across all review/advisory passes', () => {
    for (const badRoot of [null, undefined, 42, 'corrupt', []] as unknown as WorldProject[]) {
      expect(() => advisoryValidation(badRoot)).not.toThrow();
      expect(advisoryValidation(badRoot).items).toEqual([]);

      expect(() => scanDependencies(badRoot)).not.toThrow();
      expect(scanDependencies(badRoot).edges).toEqual([]);

      expect(() => presentationAdvisories(badRoot)).not.toThrow();
      expect(presentationAdvisories(badRoot)).toEqual([]);

      const snap = buildReviewSnapshot(badRoot);
      expect(snap.health).toBe('blocked');
      expect(snap.validation.valid).toBe(false);
    }
  });

  it('survives null/non-object entries inside collections and malformed presentation tuples', () => {
    const corrupted = cloneProject({
      zones: [null, minimalProject.zones[0], 123],
      assets: [null, 'bad'],
      assetPacks: [null],
      dialogues: [null],
      districts: [null, { ...minimalProject.districts[0], baseMetrics: null }],
      connections: [null],
      encounterAnchors: [
        null,
        { id: 'ea-nan', zoneId: minimalProject.zones[0].id, encounterType: 'combat', enemyIds: [], probability: Number.NaN, cooldownTurns: 0, tags: [] },
        { id: 'ea-ok', zoneId: minimalProject.zones[0].id, encounterType: 'combat', enemyIds: [], probability: 0.4, cooldownTurns: 0, tags: [] },
      ],
      entityPlacements: [
        null,
        { entityId: 'e-proto-1', zoneId: minimalProject.zones[0].id, role: 'toString' },
        { entityId: 'e-proto-2', zoneId: minimalProject.zones[0].id, role: 'constructor' },
      ],
      presentation: {
        view: 'dimetric-2:1',
        tile: [256, 128],
        span: Number.NaN,
        zoneCells: { [minimalProject.zones[0].id]: null },
        floor: null,
        occupancy: [
          null,
          { id: 'player', character: 'hero', zone: minimalProject.zones[0].id, cell: [1], facing: 'front' },
        ],
      },
    });

    expect(() => advisoryValidation(corrupted)).not.toThrow();
    expect(() => scanDependencies(corrupted)).not.toThrow();
    expect(() => presentationAdvisories(corrupted)).not.toThrow();

    const snap = buildReviewSnapshot(corrupted);
    expect(snap.health).toBe('blocked');
    expect(Number.isFinite(snap.encounters.avgProbability)).toBe(true);
    expect(snap.encounters.avgProbability).toBeCloseTo(0.4, 5);
    expect(snap.regions[0].entityRoles['toString']).toBe(1);
    expect(snap.regions[0].entityRoles['constructor']).toBe(1);
  });
});

describe('F-b75abba7: normalizeProjectShape & validateProject sub-object and element guards', () => {
  it('normalizeProjectShape sanitizes invalid mode, map string fields, and non-object optional blocks', () => {
    const normalized = normalizeProjectShape({
      id: 'p1',
      name: 'Sanitized',
      mode: 123,
      map: { id: null, name: 99, description: ['oops'], gridWidth: 20, gridHeight: 15, tileSize: 32 },
      playerTemplate: 'not-an-object',
      buildCatalog: [1, 2, 3],
      presentation: 42,
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.mode).toBe('dungeon');
    expect(normalized!.map.id).toBe('map-1');
    expect(normalized!.map.name).toBe('Map');
    expect(normalized!.map.description).toBe('');
    expect(normalized!.playerTemplate).toBeUndefined();
    expect(normalized!.buildCatalog).toBeUndefined();
    expect(normalized!.presentation).toBeUndefined();
  });

  it('validateProject reports non-plain-object sub-objects and null array elements without throwing', () => {
    const p = cloneProject({
      playerTemplate: 123,
      buildCatalog: 'corrupt',
      zones: [
        null,
        {
          ...minimalProject.zones[0],
          elevationRange: '0..5',
          entryGate: 42,
          interactables: [null],
          parallaxLayers: [null],
        },
        minimalProject.zones[1],
      ],
      lootTables: [
        null,
        {
          id: 'lt-1',
          entries: [
            null,
            { itemId: 'coin', weight: 1, quantity: 'many' },
          ],
        },
      ],
      strata: [
        null,
        { id: 's-1', name: 'Stratum 1', order: 0, tags: [], zRange: [0, 10] },
      ],
    });

    const result = validateProject(p);
    expect(result.valid).toBe(false);
    const paths = result.errors.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining([
      'zones[0]',
      'lootTables[0]',
      'strata[0]',
      'playerTemplate',
      'buildCatalog',
      `zones.${minimalProject.zones[0].id}.elevationRange`,
      `zones.${minimalProject.zones[0].id}.entryGate`,
      `zones.${minimalProject.zones[0].id}.interactables[0]`,
      `zones.${minimalProject.zones[0].id}.parallaxLayers[0]`,
      'lootTables.lt-1.entries[0]',
      'lootTables.lt-1.entries[1].quantity',
      'strata.s-1.zRange',
    ]));

    // Also verify non-plain-object startingEquipment inside a plain-object playerTemplate.
    const badEquip = cloneProject({
      playerTemplate: {
        ...minimalProject.playerTemplate!,
        startingEquipment: ['not-a-record'],
      },
    });
    const equipRes = validateProject(badEquip);
    expect(equipRes.valid).toBe(false);
    expect(equipRes.errors.some((e) => e.path === 'playerTemplate.startingEquipment')).toBe(true);
  });
});

describe('F-10aef322: parseSpawnCondition / formatSpawnCondition round-trip & colon invariants', () => {
  it('trims operand segments and preserves parse(format(parse(s))) === parse(s)', () => {
    const paddedInputs = [
      'item:  rope  ',
      'flag:  opened-door ',
      'member:  mira ',
      'class:  healer ',
      'time:  night ',
      'quest:  salt-debt : stage-2 ',
      'faction:  tidewardens : >= 25 ',
      'level: >= 5 ',
      'party-level: >= 10 ',
      'party-size: > 2 ',
      'random: 0.25 ',
    ];
    for (const src of paddedInputs) {
      const parsed = parseSpawnCondition(src);
      expect(parsed, src).not.toBeNull();
      const formatted = formatSpawnCondition(parsed);
      expect(formatted, src).not.toBeNull();
      expect(parseSpawnCondition(formatted!)).toEqual(parsed);
    }
  });

  it('rejects whitespace-only operands and colon-containing operands in both directions', () => {
    for (const invalid of [
      'quest:   :stage1',
      'quest:act1:   ',
      'quest:act1:intro:done',
      'faction:   :>50',
      'faction:guild:thieves:>=10',
      'item:   ',
      'item:pack:rope',
      'flag:act1:met',
      'member:a:b',
      'class:a:b',
    ]) {
      expect(parseSpawnCondition(invalid), invalid).toBeNull();
      expect(validateSpawnCondition(invalid), invalid).not.toBeNull();
    }

    expect(
      formatSpawnCondition({ type: 'faction-rep', params: { id: 'guild:thieves', op: '>=', value: 10 } }),
    ).toBeNull();
    expect(
      formatSpawnCondition({ type: 'quest-progress', params: { id: 'act1:intro', stage: 'done' } }),
    ).toBeNull();
    expect(
      formatSpawnCondition({ type: 'quest-progress', params: { id: 'act1', stage: 'intro:done' } }),
    ).toBeNull();
    expect(
      formatSpawnCondition({ type: 'has-item', params: { id: 'pack:rope' } }),
    ).toBeNull();
  });
});

describe('F-36fb1605: scripts/sync-version.mjs flag mutual exclusion and failing-Vitest rejection', () => {
  it('rejects --check combined with --sync-tests with exit code 2', () => {
    const env = { ...process.env };
    delete env.CI;
    delete env.GITHUB_ACTIONS;
    try {
      execFileSync(process.execPath, [SYNC_VERSION_SCRIPT, '--check', '--sync-tests'], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
        env,
      });
      expect.unreachable('expected exit code 2');
    } catch (err) {
      const e = err as { status?: number; stderr?: string; stdout?: string };
      expect(e.status).toBe(2);
      expect(`${e.stdout ?? ''}${e.stderr ?? ''}`).toMatch(/cannot be combined/i);
    }
  });

  it('evaluateVitestReport rejects non-zero exit, success===false, failedTests>0, and failedSuites>0', () => {
    const scriptUrl = pathToFileURL(SYNC_VERSION_SCRIPT).href;
    const probe = [
      `import { evaluateVitestReport } from ${JSON.stringify(scriptUrl)};`,
      `console.log(JSON.stringify({`,
      `  ok: evaluateVitestReport({ success: true, numTotalTests: 42, numFailedTests: 0, numFailedTestSuites: 0 }, 0),`,
      `  failedTest: evaluateVitestReport({ success: false, numTotalTests: 42, numFailedTests: 1, numFailedTestSuites: 1 }, 1),`,
      `  compileFail: evaluateVitestReport({ success: false, numTotalTests: 10, numFailedTests: 0, numFailedTestSuites: 1 }, 1),`,
      `  nonZeroExit: evaluateVitestReport({ success: true, numTotalTests: 10 }, 1),`,
      `}));`,
    ].join('\n');
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
      }),
    ) as Record<string, { ok: boolean; exitCode?: number; count?: number }>;

    expect(out.ok).toEqual({ ok: true, count: 42 });
    expect(out.failedTest.ok).toBe(false);
    expect(out.failedTest.exitCode).toBe(1);
    expect(out.compileFail.ok).toBe(false);
    expect(out.compileFail.exitCode).toBe(1);
    expect(out.nonZeroExit.ok).toBe(false);
    expect(out.nonZeroExit.exitCode).toBe(1);
  });

  it('CLI --check and --sync-tests exit non-zero and refuse to stamp README when a real Vitest suite fails', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-version-'));
    try {
      writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'tmp-test', version: '1.2.3', type: 'module' }));
      const originalReadme = '# Temp\n<!-- version:start -->\nv1.2.3 — 1 tests\n<!-- version:end -->\n';
      writeFileSync(join(tmp, 'README.md'), originalReadme);
      writeFileSync(
        join(tmp, 'vitest.config.mjs'),
        `export default { test: { include: ['fail.test.mjs'] } };\n`,
      );
      writeFileSync(
        join(tmp, 'fail.test.mjs'),
        `import { it, expect } from 'vitest';\nit('red test', () => { expect(1).toBe(2); });\n`,
      );

      const env: NodeJS.ProcessEnv = { ...process.env, WORLD_FORGE_SYNC_VERSION_ROOT: tmp };
      delete env.CI;
      delete env.GITHUB_ACTIONS;

      for (const flag of ['--check', '--sync-tests']) {
        let threw = false;
        try {
          execFileSync(process.execPath, [SYNC_VERSION_SCRIPT, flag], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            env,
          });
        } catch (err) {
          threw = true;
          const e = err as { status?: number; stderr?: string };
          expect(e.status).toBe(1);
          expect(e.stderr ?? '').toMatch(/vitest suite failed/i);
        }
        expect(threw, `${flag} should exit non-zero on failing suite`).toBe(true);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    // This invokes the real failing suite twice; coverage instrumentation can
    // push the nested startups beyond Vitest's default 5s test timeout.
  }, 30_000);
});

describe('F-d557e320: scripts/check-pack.mjs entrypoint verification, forbidden test files, and prepack JSON parsing', () => {
  it('parses trailing JSON after prepack stdout lines, checks entrypoints, blocks test artifacts, and dedupes LICENSE', () => {
    const scriptUrl = pathToFileURL(CHECK_PACK_SCRIPT).href;
    const noisyOutput = [
      '> @world-forge/schema@5.0.0 prepack',
      '[build] compiled 14 files',
      JSON.stringify([{ files: [{ path: 'dist/index.js' }], size: 512, unpackedSize: 1024 }]),
    ].join('\n');
    const pkgFixture = {
      name: '@world-forge/example',
      files: ['dist', 'README.md', 'LICENSE'],
      main: './dist/index.js',
      types: './dist/index.d.ts',
      bin: { 'wf-cli': 'dist/cli.js' },
      exports: {
        '.': {
          types: './dist/index.d.ts',
          import: './dist/index.js',
        },
        './sub': './dist/sub.js',
        './internal': null,
      },
    };
    const packFixture = {
      files: [
        'package.json',
        'README.md',
        'dist/index.js',
        'dist/__tests__/leak.js',
        'dist/foo.test.js',
        'dist/foo.test.d.ts.map',
      ],
      size: 1000,
      unpackedSize: 2000,
    };
    const probe = [
      `import { parsePackJson, validatePackManifest } from ${JSON.stringify(scriptUrl)};`,
      `const parsed = parsePackJson(${JSON.stringify(noisyOutput)});`,
      `const verdict = validatePackManifest(${JSON.stringify(pkgFixture)}, ${JSON.stringify(packFixture)});`,
      `console.log(JSON.stringify({ parsed, verdict }));`,
    ].join('\n');
    const { parsed, verdict } = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
      }),
    ) as {
      parsed: Array<{ size: number }>;
      verdict: { missing: string[]; forbidden: string[]; sizeErrors: string[] };
    };

    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].size).toBe(512);

    // LICENSE is reported once (not duplicated), and missing types/bin/exports are caught.
    expect(verdict.missing.filter((m) => m === 'LICENSE')).toHaveLength(1);
    expect(verdict.missing.some((m) => m.includes('dist/index.d.ts'))).toBe(true);
    expect(verdict.missing.some((m) => m.includes('dist/cli.js'))).toBe(true);
    expect(verdict.missing.some((m) => m.includes('dist/sub.js'))).toBe(true);

    // Compiled test files and __tests__ directories are blocked.
    expect(verdict.forbidden).toEqual([
      'dist/__tests__/leak.js',
      'dist/foo.test.js',
      'dist/foo.test.d.ts.map',
    ]);
  });
});
