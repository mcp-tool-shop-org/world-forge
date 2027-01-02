// wire-envelope.test.ts — F-5f35706c: Unified wire envelope classifier & unwrapper
import { describe, it, expect } from 'vitest';
import {
  WORLD_FORGE_WIRE_FORMATS,
  classifyWorldForgeEnvelope,
  isWorldProjectEnvelope,
  isProjectBundleEnvelope,
  isKitBundleEnvelope,
  getEnvelopeLoadGuidanceError,
  unwrapWorldProjectEnvelope,
  serializeProject,
  serializeKitCore,
} from '../index.js';
import { minimalProject } from './fixtures/minimal.js';

describe('F-5f35706c: classifyWorldForgeEnvelope & unwrapWorldProjectEnvelope', () => {
  it('classifies all 8 WorldForgeEnvelopeKind variants accurately', () => {
    expect(classifyWorldForgeEnvelope(null).kind).toBe('not-an-object');
    expect(classifyWorldForgeEnvelope([1, 2]).kind).toBe('not-an-object');
    expect(classifyWorldForgeEnvelope('hello').kind).toBe('not-an-object');

    expect(classifyWorldForgeEnvelope({}).kind).toBe('unknown');
    expect(classifyWorldForgeEnvelope({ name: 'app', scripts: {}, dependencies: {} }).kind).toBe('unknown');
    expect(classifyWorldForgeEnvelope({ compilerOptions: { strict: true } }).kind).toBe('unknown');

    expect(classifyWorldForgeEnvelope(minimalProject).kind).toBe('world-project');
    expect(isWorldProjectEnvelope(minimalProject)).toBe(true);

    const projBundle = serializeProject(minimalProject);
    expect(classifyWorldForgeEnvelope(projBundle).kind).toBe('project-bundle');
    expect(isProjectBundleEnvelope(projBundle)).toBe(true);

    const kitBundle = serializeKitCore({
      name: 'Kit',
      description: '',
      icon: '',
      modes: ['dungeon'],
      tags: [],
      project: minimalProject,
      presetRefs: { region: [], encounter: [] },
      guideHints: {},
    });
    expect(classifyWorldForgeEnvelope(kitBundle).kind).toBe('starter-kit');
    expect(isKitBundleEnvelope(kitBundle)).toBe(true);
    expect(classifyWorldForgeEnvelope({ bundleVersion: 1, kit: { name: 'X' } }).kind).toBe('starter-kit');
    expect(classifyWorldForgeEnvelope({ project: minimalProject }, { fileName: 'my.wfkit.json' })).toMatchObject({
      kind: 'starter-kit',
      matchedBy: 'filename-hint',
    });

    // UE5 wrapped & raw
    expect(
      classifyWorldForgeEnvelope({ exportSettings: { tileSizeCm: 100 }, contentPack: {} }).kind,
    ).toBe('unreal-export-pack');
    expect(classifyWorldForgeEnvelope({ Meta: { Name: 'X' }, Zones: [] }).kind).toBe('unreal-export-pack');

    // Godot wrapped & raw
    expect(
      classifyWorldForgeEnvelope({ exportSettings: { includeWorldTscn: true }, contentPack: {} }).kind,
    ).toBe('godot-export-pack');
    expect(classifyWorldForgeEnvelope({ worldSceneTscn: '[gd_scene]' }).kind).toBe('godot-export-pack');
    expect(classifyWorldForgeEnvelope({ zones: [], entities: { byZone: {} } }).kind).toBe('godot-export-pack');

    // AI RPG pack
    expect(classifyWorldForgeEnvelope({ packMeta: {}, manifest: {} }).kind).toBe('ai-rpg-pack');
    expect(classifyWorldForgeEnvelope({ contentPack: { zones: [] } }).kind).toBe('ai-rpg-pack');
    expect(classifyWorldForgeEnvelope({ zones: [], entities: [] }).kind).toBe('ai-rpg-pack');

    // Storyboard OS world-forge-pack (ce7a0bf6)
    const storyboardPack = {
      format: 'world-forge-pack',
      version: 1,
      schemaVersion: '1.1.0',
      projectId: 'sb-quest-1',
      source: { kind: 'storyboard', id: 'sb-1' },
      zones: [{ zoneId: 'z-start', gridBounds: { x: 0, y: 0, width: 8, height: 8 } }],
      encounters: [],
      gates: [],
      playerStart: { zoneId: 'z-start' },
    };
    expect(classifyWorldForgeEnvelope(storyboardPack)).toMatchObject({
      kind: 'world-forge-pack',
      matchedBy: 'format-tag',
      declaredFormat: 'world-forge-pack',
      warnings: [],
    });
    // Partial/truncated world-forge-pack with zones must NOT fall back to world-project
    expect(classifyWorldForgeEnvelope({ format: 'world-forge-pack', zones: [{ zoneId: 'z1' }] })).toMatchObject({
      kind: 'world-forge-pack',
      matchedBy: 'format-tag',
    });
    // Forged format tag claiming a Storyboard OS pack is a world-project is overridden by structure
    const forgedStoryboard = { ...storyboardPack, format: WORLD_FORGE_WIRE_FORMATS.worldProject };
    const forgedSbCls = classifyWorldForgeEnvelope(forgedStoryboard);
    expect(forgedSbCls.kind).toBe('world-forge-pack');
    expect(forgedSbCls.matchedBy).toBe('structure');
    expect(forgedSbCls.warnings.length).toBeGreaterThan(0);
  });

  it('honors valid explicit format tags and refuses forged format tags that disagree with structure', () => {
    const taggedBundle = serializeProject(minimalProject, null, { includeFormatTag: true });
    const cls = classifyWorldForgeEnvelope(taggedBundle);
    expect(cls.kind).toBe('project-bundle');
    expect(cls.matchedBy).toBe('format-tag');
    expect(cls.warnings).toEqual([]);

    // Forged tag claiming a UE5 pack is a world-project must be overridden by structure with warning
    const forged = {
      format: WORLD_FORGE_WIRE_FORMATS.worldProject,
      Meta: { Name: 'UE5' },
      Zones: [],
    };
    const forgedCls = classifyWorldForgeEnvelope(forged);
    expect(forgedCls.kind).toBe('unreal-export-pack');
    expect(forgedCls.matchedBy).toBe('structure');
    expect(forgedCls.warnings.length).toBeGreaterThan(0);

    // Unwrapped forged UE5 pack is still refused
    const unwrapped = unwrapWorldProjectEnvelope(forged);
    expect(unwrapped.ok).toBe(false);
    if (unwrapped.ok) return;
    expect(unwrapped.code).toBe('UNSUPPORTED_ENVELOPE');
    expect(unwrapped.envelope).toBe('unreal-export-pack');
  });

  it('unwraps WorldProject and v1 ProjectBundle while refusing kits, export packs, foreign manifests, and unsupported versions', () => {
    const rawRes = unwrapWorldProjectEnvelope(minimalProject);
    expect(rawRes.ok).toBe(true);
    if (rawRes.ok) {
      expect(rawRes.envelope).toBe('world-project');
      expect(rawRes.project.id).toBe(minimalProject.id);
    }

    const bundle = serializeProject(minimalProject);
    const bundleRes = unwrapWorldProjectEnvelope(bundle);
    expect(bundleRes.ok).toBe(true);
    if (bundleRes.ok) {
      expect(bundleRes.envelope).toBe('project-bundle');
      expect(bundleRes.bundleVersion).toBe(1);
      expect(bundleRes.project.zones).toHaveLength(2);
    }

    // normalize: false preserves corrupted raw fields for strict validateProject callers
    const rawCorrupt = { ...minimalProject, craftingStations: 'not-an-array' };
    const noNorm = unwrapWorldProjectEnvelope(rawCorrupt, { normalize: false });
    expect(noNorm.ok).toBe(true);
    if (noNorm.ok) {
      expect(noNorm.project.craftingStations).toBe('not-an-array' as unknown);
    }

    // Reject unsupported bundleVersion
    const futureBundle = { ...bundle, bundleVersion: 99 };
    const futureRes = unwrapWorldProjectEnvelope(futureBundle);
    expect(futureRes.ok).toBe(false);
    if (!futureRes.ok) {
      expect(futureRes.code).toBe('UNSUPPORTED_BUNDLE_VERSION');
    }

    // Reject {}, package.json, unrecognized bundleVersion, kits, and Storyboard OS packs
    expect(unwrapWorldProjectEnvelope({}).ok).toBe(false);
    expect(unwrapWorldProjectEnvelope({ id: 'pkg', name: 'pkg', dependencies: {} }).ok).toBe(false);
    expect(unwrapWorldProjectEnvelope({ bundleVersion: 1, id: 'x', name: 'y' }).ok).toBe(false);
    expect(unwrapWorldProjectEnvelope({ bundleVersion: 1, modes: ['dungeon'], project: minimalProject }).ok).toBe(false);
    const sbUnwrap = unwrapWorldProjectEnvelope({
      format: 'world-forge-pack',
      version: 1,
      schemaVersion: '1.1.0',
      projectId: 'sb-1',
      source: { kind: 'storyboard' },
      zones: [{ zoneId: 'z1', gridBounds: { x: 0, y: 0, width: 6, height: 6 } }],
      encounters: [],
      gates: [],
      playerStart: { zoneId: 'z1' },
    });
    expect(sbUnwrap.ok).toBe(false);
    if (!sbUnwrap.ok) {
      expect(sbUnwrap.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(sbUnwrap.envelope).toBe('world-forge-pack');
      expect(sbUnwrap.message).toContain('world-forge-pack');
    }
  });

  it('provides actionable guidance messages for non-loadable envelopes and null for loadable ones', () => {
    expect(getEnvelopeLoadGuidanceError('world-project')).toBeNull();
    expect(getEnvelopeLoadGuidanceError('project-bundle')).toBeNull();
    expect(getEnvelopeLoadGuidanceError('starter-kit')).toContain('.wfkit.json');
    expect(getEnvelopeLoadGuidanceError('unreal-export-pack')).toContain('Unreal Engine 5');
    expect(getEnvelopeLoadGuidanceError('godot-export-pack')).toContain('Godot 4');
    expect(getEnvelopeLoadGuidanceError('ai-rpg-pack')).toContain('AI RPG Engine');
    expect(getEnvelopeLoadGuidanceError('world-forge-pack')).toContain('Storyboard OS pack');
    expect(getEnvelopeLoadGuidanceError('world-forge-pack')).toContain('Click Import');
    expect(getEnvelopeLoadGuidanceError('unknown')).toContain('World Forge');
    expect(getEnvelopeLoadGuidanceError('not-an-object')).toContain('JSON object');
  });
});
