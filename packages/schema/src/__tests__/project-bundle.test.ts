// project-bundle.test.ts — F-05799b5e: Pure ProjectBundle v1 (.wfproject.json) codec
import { describe, it, expect } from 'vitest';
import {
  PROJECT_BUNDLE_VERSION,
  PROJECT_BUNDLE_FORMAT_TAG,
  serializeProject,
  parseProjectBundle,
  migrateBundle,
  prepareProjectImport,
  extractDependencies,
  projectFilename,
  computeWorldRevision,
  type ProjectBundle,
} from '../index.js';
import { minimalProject } from './fixtures/minimal.js';

describe('F-05799b5e: ProjectBundle v1 wire codec', () => {
  it('round-trips a WorldProject with deterministic exportedAt and optional format tag', () => {
    const fixedTime = '2026-12-26T00:00:00.000Z';
    const bundle = serializeProject(
      minimalProject,
      { name: 'Chapel Starter', source: 'built-in' },
      { exportedAt: fixedTime, includeFormatTag: true },
    );

    expect(bundle.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);
    expect(bundle.format).toBe(PROJECT_BUNDLE_FORMAT_TAG);
    expect(bundle.exportedAt).toBe(fixedTime);
    expect(bundle.summary.zones).toBe(2);
    expect(bundle.summary.entities).toBe(1);
    expect(bundle.summary.dialogues).toBe(1);
    expect(bundle.dependencies.kitName).toBe('Chapel Starter');
    expect(bundle.dependencies.kitSource).toBe('built-in');

    // Deep-cloned: mutating bundle.project does not mutate minimalProject
    bundle.project.name = 'Mutated';
    expect(minimalProject.name).toBe('Minimal Test World');

    const parsed = parseProjectBundle(bundle);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.format).toBe(PROJECT_BUNDLE_FORMAT_TAG);
    expect(parsed.bundle.exportedAt).toBe(fixedTime);
    expect(parsed.bundle.project.name).toBe('Mutated');
  });

  it('ignores exportedAt for content identity (computeWorldRevision depends only on project)', () => {
    const b1 = serializeProject(minimalProject, null, { exportedAt: '2026-01-01T00:00:00.000Z' });
    const b2 = serializeProject(minimalProject, null, { exportedAt: '2026-12-31T23:59:59.000Z' });
    expect(computeWorldRevision(b1.project)).toBe(computeWorldRevision(b2.project));
  });

  it('rejects non-objects, missing/out-of-range/non-integer bundleVersion, mismatched format, and missing name/project', () => {
    expect(parseProjectBundle(null).ok).toBe(false);
    expect(parseProjectBundle([]).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 1, name: 'x', project: {}, format: 'world-forge/starter-kit' }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 0, name: 'x', project: {} }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 2, name: 'x', project: {} }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 1.5, name: 'x', project: {} }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: Number.NaN, name: 'x', project: {} }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 1, name: '   ', project: {} }).ok).toBe(false);
    expect(parseProjectBundle({ bundleVersion: 1, name: 'Valid', project: 'bad' }).ok).toBe(false);
  });

  it('sanitizes hostile/malformed summary and dependencies fields safely', () => {
    const raw = {
      bundleVersion: 1,
      name: 'Hostile Bundle',
      project: minimalProject,
      summary: { zones: { evil: true }, entities: -5, items: Number.NaN, dialogues: 3.9 },
      dependencies: {
        kitName: { notAString: true },
        kitSource: '   ',
        assetPackIds: ['pack-a', 42, null, 'pack-b'],
        dependencyHealth: { broken: 'bad', mismatched: 2.7, orphaned: -1 },
      },
    };
    const res = parseProjectBundle(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.bundle.summary.zones).toBe(minimalProject.zones.length);
    expect(res.bundle.summary.entities).toBe(minimalProject.entityPlacements.length);
    expect(res.bundle.summary.items).toBe(minimalProject.itemPlacements.length);
    expect(res.bundle.summary.dialogues).toBe(3);
    expect(res.bundle.dependencies.kitName).toBeUndefined();
    expect(res.bundle.dependencies.kitSource).toBeUndefined();
    expect(res.bundle.dependencies.assetPackIds).toEqual(['pack-a', 'pack-b']);
    expect(res.bundle.dependencies.dependencyHealth).toEqual({ broken: 0, mismatched: 2, orphaned: 0 });
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('prepareProjectImport populates both validationErrors and validationWarnings on invalid projects', () => {
    const validBundle = serializeProject(minimalProject);
    const okImport = prepareProjectImport(validBundle);
    expect(okImport.ok).toBe(true);
    if (!okImport.ok) return;
    expect(okImport.isValid).toBe(true);
    expect(okImport.validationErrors).toEqual([]);
    expect(okImport.validationWarnings).toEqual([]);

    const brokenBundle = serializeProject({ ...minimalProject, spawnPoints: [] });
    const badImport = prepareProjectImport(brokenBundle);
    expect(badImport.ok).toBe(true);
    if (!badImport.ok) return;
    expect(badImport.isValid).toBe(false);
    expect(badImport.validationErrors.length).toBeGreaterThan(0);
    expect(badImport.validationWarnings).toEqual(badImport.validationErrors);
  });

  it('extractDependencies and projectFilename produce clean summaries and slugs', () => {
    const withPack = {
      ...minimalProject,
      assetPacks: [{ id: 'pack-1', label: 'Stone Tiles', version: '1.0.0', tags: [] }],
    };
    const bundle = serializeProject(withPack, { name: 'Dark Keep Kit', source: 'local' });
    const deps = extractDependencies(bundle);
    expect(deps).toEqual({
      kitRef: { name: 'Dark Keep Kit', source: 'local' },
      assetPacks: [{ id: 'pack-1', label: 'Stone Tiles' }],
    });

    expect(projectFilename('My Chapel & Crypt!')).toBe('my-chapel-crypt.wfproject.json');
    expect(projectFilename('!!!')).toBe('project.wfproject.json');

    const migrated = migrateBundle(bundle as ProjectBundle, 1);
    expect(migrated.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);
  });
});
