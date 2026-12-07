// wave12-stage-c-humanization.test.ts — Stage C Humanization regression tests
// Covers F-2f386b92, F-4dbcbd60, F-70c1c890, F-b20c03d8, F-e9fd8f2b.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  validateProject,
  stampProjectSchemaVersion,
  backfillOmittedRequiredArrays,
  scanDependencies,
  advisoryValidation,
  VALID_ENTITY_ROLES,
} from '../index.js';
import type { WorldProject } from '../project.js';
import { minimalProject } from './fixtures/minimal.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PKG_DIR = resolve(HERE, '../..');
const REPO_ROOT = resolve(SCHEMA_PKG_DIR, '../..');
const RENDERER_PKG_DIR = resolve(REPO_ROOT, 'packages/renderer-2d');
const RUN_PROOFS_SCRIPT = resolve(REPO_ROOT, 'scripts/run-proofs.mjs');
const CHECK_PACK_SCRIPT = resolve(REPO_ROOT, 'scripts/check-pack.mjs');

function cloneProject(overrides: Partial<WorldProject> = {}): WorldProject {
  return { ...structuredClone(minimalProject), ...overrides };
}

describe('F-2f386b92: actionable validateProject() recovery hints', () => {
  it('distinguishes omitted undefined required arrays from non-array values', () => {
    const omitted = structuredClone(minimalProject);
    delete (omitted as { craftingStations?: unknown }).craftingStations;
    const omittedRes = validateProject(omitted);
    const omittedErr = omittedRes.errors.find((e) => e.path === 'craftingStations');
    expect(omittedErr).toBeDefined();
    expect(omittedErr!.message).toContain('to be an array');
    expect(omittedErr!.message).toContain('got undefined');
    expect(omittedErr!.message).toContain('Initialize "craftingStations" to []');
    expect(omittedErr!.message).toContain('stampProjectSchemaVersion()');
    expect(omittedErr!.message).not.toContain('corrupted or truncated');

    const nullArr = { ...structuredClone(minimalProject), craftingStations: null } as unknown as WorldProject;
    const nullRes = validateProject(nullArr);
    const nullErr = nullRes.errors.find((e) => e.path === 'craftingStations');
    expect(nullErr).toBeDefined();
    expect(nullErr!.message).toContain('to be an array');
    expect(nullErr!.message).toContain('got null');
  });

  it('names spawnPoints[] and isDefault: true when spawn points are missing or lack a default', () => {
    const emptySpawns = cloneProject({ spawnPoints: [] });
    const emptyErr = validateProject(emptySpawns).errors.find((e) => e.path === 'spawnPoints');
    expect(emptyErr).toBeDefined();
    expect(emptyErr!.message).toContain('At least one spawn point is required');
    expect(emptyErr!.message).toContain('spawnPoints[]');
    expect(emptyErr!.message).toContain('isDefault: true');

    const noDefault = cloneProject({
      spawnPoints: minimalProject.spawnPoints.map((sp) => ({ ...sp, isDefault: false })),
    });
    const noDefaultErr = validateProject(noDefault).errors.find((e) => e.path === 'spawnPoints');
    expect(noDefaultErr).toBeDefined();
    expect(noDefaultErr!.message).toContain('At least one spawn point must be marked as default');
    expect(noDefaultErr!.message).toContain('spawnPoints[]');
    expect(noDefaultErr!.message).toContain('isDefault: true');
  });

  it('explains assets[].packId on orphaned assetPacks and 2.5D refs + cleanup on orphaned assets', () => {
    const proj = cloneProject({
      assets: [{ id: 'orphan-bg', kind: 'background', label: 'Unused', path: 'bg.png', tags: [] }],
      assetPacks: [{ id: 'pack-unused', label: 'Unused Pack', version: '1.0.0', tags: [] }],
    });
    const res = validateProject(proj);

    const packErr = res.errors.find((e) => e.path === 'assetPacks.pack-unused');
    expect(packErr).toBeDefined();
    expect(packErr!.message).toContain('no assets assigned');
    expect(packErr!.message).toContain('packId: "pack-unused"');
    expect(packErr!.message).toContain('assets[]');
    expect(packErr!.message).toContain('assetPacks[]');

    const assetErr = res.errors.find((e) => e.path === 'assets.orphan-bg');
    expect(assetErr).toBeDefined();
    expect(assetErr!.message).toContain('not referenced');
    expect(assetErr!.message).toContain('skylineRef');
    expect(assetErr!.message).toContain('skyAtmosphereRef');
    expect(assetErr!.message).toContain('parallaxLayers[].assetRef');
    expect(assetErr!.message).toContain('assets[]');
  });

  it('includes concrete fix instructions on asymmetric neighbors and zero-root progression trees', () => {
    const proj = cloneProject({
      zones: [
        minimalProject.zones[0],
        { ...minimalProject.zones[1], neighbors: [] },
      ],
      progressionTrees: [{
        id: 'tree-loop',
        name: 'Loop',
        currency: 'xp',
        nodes: [
          { id: 'n1', name: 'N1', cost: 1, requires: ['n2'], effects: [] },
          { id: 'n2', name: 'N2', cost: 1, requires: ['n1'], effects: [] },
        ],
      }],
    });
    const res = validateProject(proj);

    const neighborErr = res.errors.find((e) => e.path.endsWith('.neighbors'));
    expect(neighborErr).toBeDefined();
    expect(neighborErr!.message).toContain('does not list');
    expect(neighborErr!.message).toContain('.neighbors[]');

    const treeErr = res.errors.find((e) => e.path === 'progressionTrees.tree-loop');
    expect(treeErr).toBeDefined();
    expect(treeErr!.message).toContain('no root nodes');
    expect(treeErr!.message).toContain('requires: []');
  });
});

describe('F-4dbcbd60: non-plain-object guards on stamp/backfill + schema README accuracy', () => {
  it.each([null, undefined, 42, 'raw-string', [1, 2, 3]])(
    'returns non-plain-object %j untouched from backfillOmittedRequiredArrays and stampProjectSchemaVersion',
    (raw) => {
      const cast = raw as unknown as WorldProject;
      expect(backfillOmittedRequiredArrays(cast)).toBe(raw);
      expect(stampProjectSchemaVersion(cast)).toBe(raw);

      const result = validateProject(stampProjectSchemaVersion(cast));
      expect(result.valid).toBe(false);
      expect(result.errors[0]?.path).toBe('project');
    },
  );

  it('documents strict stamp->validate flow separately from normalizeProjectShape and covers diagnostic/codec exports', () => {
    const readme = readFileSync(resolve(SCHEMA_PKG_DIR, 'README.md'), 'utf8');
    expect(readme).toContain('stampProjectSchemaVersion(parsed as WorldProject)');
    expect(readme).not.toContain('stampProjectSchemaVersion(\n  normalizeProjectShape(parsed)');
    expect(readme).not.toContain('stampProjectSchemaVersion(\r\n  normalizeProjectShape(parsed)');
    expect(readme).toContain('normalizeProjectShape');
    expect(readme).toContain('advisoryValidation');
    expect(readme).toContain('presentationAdvisories');
    expect(readme).toContain('scanDependencies');
    expect(readme).toContain('buildReviewSnapshot');
    expect(readme).toContain('parseSpawnCondition');
    expect(readme).toContain('formatSpawnCondition');
  });
});

describe('F-70c1c890: renderer-2d README quickstart, ParallaxRenderer cache contract, and all EntityRoles', () => {
  it('documents await viewport.init, stage vs world parenting, Assets.load cache prerequisite, destroy, and all 6 roles', () => {
    const readme = readFileSync(resolve(RENDERER_PKG_DIR, 'README.md'), 'utf8');
    expect(readme).not.toContain('imagePath');
    expect(readme).toContain('await viewport.init(');
    expect(readme).toContain('viewport.app.stage');
    expect(readme).toContain('viewport.world');
    expect(readme).toContain('AssetEntry.path');
    expect(readme).toContain('Assets.load(');
    expect(readme).toContain('viewport.destroy()');
    for (const role of VALID_ENTITY_ROLES) {
      expect(readme).toContain(role);
    }
  });
});

describe('F-b20c03d8: scanDependencies() and advisoryValidation() ID fallbacks and context', () => {
  it('falls back to record IDs when label/name is blank or omitted and includes expectedKind + packId/2.5D guidance', () => {
    const proj = cloneProject({
      assets: [
        { id: 'asset-no-label', kind: 'portrait', label: '', path: '/p.png', tags: [], packId: 'missing-pack' },
        { id: 'asset-undef-label', kind: 'background', label: undefined as unknown as string, path: '/b.png', tags: [] },
      ],
      assetPacks: [
        { id: 'pack-blank-label', label: '   ', version: '1.0.0', tags: [] },
      ],
      districts: [
        { ...minimalProject.districts[0], id: 'dist-blank', name: '', zoneIds: ['zone-missing'] },
      ],
      zones: [
        {
          ...minimalProject.zones[0],
          id: 'zone-blank',
          name: '',
          backgroundId: 'ghost-bg',
          parallaxLayers: [{ id: 'pl-1', depth: 10, assetRef: 'ghost-parallax', scrollFactor: 0.5 }],
        },
        minimalProject.zones[1],
      ],
    });

    const report = scanDependencies(proj);
    for (const edge of report.edges) {
      expect(edge.message).not.toContain('""');
      expect(edge.message).not.toContain('"undefined"');
    }

    const brokenBg = report.edges.find((e) => e.targetId === 'ghost-bg');
    expect(brokenBg?.message).toContain('zone-blank');
    expect(brokenBg?.message).toContain('expected a "background" asset in assets[]');

    const brokenParallax = report.edges.find((e) => e.targetId === 'ghost-parallax');
    expect(brokenParallax?.message).toContain('expected a "background|sprite" asset in assets[]');

    const brokenPack = report.edges.find((e) => e.domain === 'asset-pack' && e.status === 'broken');
    expect(brokenPack?.message).toContain('asset-no-label');
    expect(brokenPack?.message).toContain('assets[].packId');

    const brokenDistrict = report.edges.find((e) => e.sourceType === 'district' && e.status === 'broken');
    expect(brokenDistrict?.message).toContain('District "dist-blank"');

    const orphanAsset = report.edges.find((e) => e.domain === 'orphan-asset' && e.sourceId === 'asset-undef-label');
    expect(orphanAsset?.message).toContain('Asset "asset-undef-label"');
    expect(orphanAsset?.message).toContain('parallaxLayers[].assetRef');

    const orphanPack = report.edges.find((e) => e.domain === 'orphan-pack' && e.sourceId === 'pack-blank-label');
    expect(orphanPack?.message).toContain('Asset pack "pack-blank-label"');
    expect(orphanPack?.message).toContain('packId: "pack-blank-label"');
  });

  it('includes asset.id in generic-name advisory so blank-label assets are identifiable', () => {
    const proj = cloneProject({
      assets: [
        { id: 'portrait-raw-1', kind: 'portrait', label: '', path: '/p.png', tags: [] },
        { id: 'portrait-untitled', kind: 'portrait', label: 'Untitled', path: '/u.png', tags: [] },
      ],
    });
    const adv = advisoryValidation(proj);
    const blankHit = adv.items.find((i) => i.path === 'assets[portrait-raw-1].label');
    expect(blankHit).toBeDefined();
    expect(blankHit!.message).toContain('portrait-raw-1');

    const untitledHit = adv.items.find((i) => i.path === 'assets[portrait-untitled].label');
    expect(untitledHit).toBeDefined();
    expect(untitledHit!.message).toContain("Asset 'Untitled' has a generic name");
    expect(untitledHit!.message).toContain('portrait-untitled');
  });
});

describe('F-e9fd8f2b: scripts/run-proofs.mjs and scripts/check-pack.mjs CLI help, flag checks, and hints', () => {
  it.each([
    ['run-proofs.mjs', RUN_PROOFS_SCRIPT],
    ['check-pack.mjs', CHECK_PACK_SCRIPT],
  ])('%s supports --help/-h (exit 0) and rejects unknown flags/args (exit 2)', (_label, scriptPath) => {
    for (const helpFlag of ['--help', '-h']) {
      const helpRes = spawnSync(process.execPath, [scriptPath, helpFlag], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });
      expect(helpRes.status).toBe(0);
      expect(helpRes.stdout).toContain('Usage:');
    }

    const badFlag = spawnSync(process.execPath, [scriptPath, '--no-such-flag'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(badFlag.status).toBe(2);
    expect(badFlag.stderr).toContain('unknown flag: --no-such-flag');
    expect(badFlag.stderr).toContain('Usage:');

    const badArg = spawnSync(process.execPath, [scriptPath, 'unexpected-filter'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(badArg.status).toBe(2);
    expect(badArg.stderr).toContain('unexpected-filter');
    expect(badArg.stderr).toContain('Usage:');
  });

  it('emits GODOT_BIN / PATH guidance on godot-smoke skip and remediation hints on check-pack failures', () => {
    const runProofsUrl = pathToFileURL(RUN_PROOFS_SCRIPT).href;
    const checkPackUrl = pathToFileURL(CHECK_PACK_SCRIPT).href;
    const probe = [
      `import { evaluateProofRunnerResult } from ${JSON.stringify(runProofsUrl)};`,
      `import { formatPackFailures } from ${JSON.stringify(checkPackUrl)};`,
      `const skip = evaluateProofRunnerResult({ id: 'godot-smoke', godotOptional: true }, { status: 2, stdout: 'GODOT_BIN_MISSING', stderr: '' });`,
      `const lines = formatPackFailures('packages/example', {`,
      `  missing: ['dist/index.js (declared in main)'],`,
      `  forbidden: ['dist/__tests__/x.test.js'],`,
      `  sizeErrors: ['tarball size 2000000 exceeds 1150000 bytes'],`,
      `});`,
      `console.log(JSON.stringify({ skip, lines }));`,
    ].join('\n');

    const { skip, lines } = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      }),
    ) as {
      skip: { id: string; verdict: string; detail: string };
      lines: string[];
    };

    expect(skip.verdict).toBe('SKIPPED');
    expect(skip.detail).toContain('Godot binary missing');
    expect(skip.detail).toContain('GODOT_BIN');
    expect(skip.detail).toContain('PATH');

    expect(lines[0]).toContain('FAIL missing:');
    expect(lines[0]).toContain('npm run build');
    expect(lines[1]).toContain('FAIL forbidden tarball files:');
    expect(lines[1]).toContain('packages/example/package.json');
    expect(lines[1]).toContain('!dist/__tests__');
    expect(lines[1]).toContain('!README.*.md');
    expect(lines[2]).toContain('FAIL size guard:');
    expect(lines[2]).toContain('packages/example/package.json');
  });
});
