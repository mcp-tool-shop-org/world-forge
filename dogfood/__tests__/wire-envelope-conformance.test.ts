/**
 * wire-envelope-conformance.test.ts — Producer-generated golden wire-envelope
 * conformance suite (F-fbb6a79d / Wave 2A).
 *
 * Tests REAL outputs emitted directly by @world-forge/schema,
 * @world-forge/export-ai-rpg, @world-forge/export-godot, and
 * @world-forge/export-unreal (never hand-crafted positive stubs) across:
 *   1. WorldProject (raw + stamped)
 *   2. v1 ProjectBundle (.wfproject.json via serializeProject)
 *   3. v1 KitBundle (.wfkit.json via serializeKitCore)
 *   4. AI RPG ExportResult + standalone ContentPack (release + debug profiles)
 *   5. Godot 4 export pack (ExportResult wrapper + standalone GodotContentPack)
 *   6. Unreal 5 export pack (ExportResult wrapper + standalone UnrealContentPack)
 *   7. Negative / adversarial refusal envelopes ({}, real package.json,
 *      primitives, unsupported bundleVersion: 99, forged/mismatched format tags,
 *      and forbidden ContentPack keys under checkContentPackConformance)
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WORLD_FORGE_WIRE_FORMATS,
  PROJECT_BUNDLE_VERSION,
  KIT_BUNDLE_VERSION,
  classifyWorldForgeEnvelope,
  unwrapWorldProjectEnvelope,
  getEnvelopeLoadGuidanceError,
  isWorldProjectEnvelope,
  isProjectBundleEnvelope,
  isKitBundleEnvelope,
  serializeProject,
  parseProjectBundle,
  prepareProjectImport,
  serializeKitCore,
  parseKitBundleCore,
  stampProjectSchemaVersion,
  validateProject,
  computeWorldRevision,
  diffWorldProjects,
  applyWorldOperations,
  getWorldSlice,
} from '../../packages/schema/src/index.js';
import { exportToEngine, type ExportResult } from '../../packages/export-ai-rpg/src/index.js';
import { checkContentPackConformance } from '../../packages/export-ai-rpg/src/conformance.js';
import { exportToGodot, type GodotExportResult } from '../../packages/export-godot/src/index.js';
import { exportToUnreal, type UnrealExportResult } from '../../packages/export-unreal/src/index.js';
import { proofProject } from '../worlds/multi-target-proof.js';
import { spacePortProject } from '../worlds/space-port.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const PINNED_EXPORT_TIMESTAMP = '2026-01-01T00:00:00.000Z';

function roundTripJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('F-fbb6a79d: producer-generated golden wire-envelope conformance matrix', () => {
  it('classifies and unwraps real WorldProject outputs with deterministic revision parity', () => {
    const stamped = roundTripJson(stampProjectSchemaVersion(proofProject));
    expect(validateProject(stamped).valid).toBe(true);

    const cls = classifyWorldForgeEnvelope(stamped);
    expect(cls.kind).toBe('world-project');
    expect(cls.matchedBy).toBe('structure');
    expect(cls.warnings).toEqual([]);
    expect(isWorldProjectEnvelope(stamped)).toBe(true);
    expect(isProjectBundleEnvelope(stamped)).toBe(false);
    expect(isKitBundleEnvelope(stamped)).toBe(false);
    expect(getEnvelopeLoadGuidanceError(cls.kind)).toBeNull();

    const unwrapped = unwrapWorldProjectEnvelope(stamped);
    expect(unwrapped.ok).toBe(true);
    if (!unwrapped.ok) return;
    expect(unwrapped.envelope).toBe('world-project');
    expect(validateProject(unwrapped.project).valid).toBe(true);
    expect(computeWorldRevision(unwrapped.project)).toBe(computeWorldRevision(stamped));

    // Verify pure domain operations + world slice + diff work cleanly on unwrapped envelope
    const opResult = applyWorldOperations(unwrapped.project, [
      { type: 'update_zone', zoneId: 'zone-tavern', patch: { light: 9 } },
    ]);
    expect(opResult.ok).toBe(true);
    if (opResult.ok) {
      expect(opResult.afterRevision).not.toBe(opResult.beforeRevision);
      const diff = diffWorldProjects(unwrapped.project, opResult.project);
      expect(diff.identical).toBe(false);
      expect(diff.collections.zones.changed.some((z) => z.id === 'zone-tavern')).toBe(true);
      const sliceResult = getWorldSlice(opResult.project, { zoneIds: ['zone-tavern'] });
      expect(sliceResult.slice.zones?.some((z) => z.id === 'zone-tavern')).toBe(true);
    }
  });

  it('classifies, parses, and unwraps real v1 ProjectBundle (.wfproject.json) from serializeProject', () => {
    const taggedBundle = roundTripJson(
      serializeProject(
        proofProject,
        { name: 'Dustwalk Reference Kit', source: 'built-in' },
        { exportedAt: PINNED_EXPORT_TIMESTAMP, includeFormatTag: true },
      ),
    );
    const untaggedBundle = roundTripJson(
      serializeProject(proofProject, null, {
        exportedAt: PINNED_EXPORT_TIMESTAMP,
        includeFormatTag: false,
      }),
    );

    const taggedCls = classifyWorldForgeEnvelope(taggedBundle, { fileName: 'dustwalk.wfproject.json' });
    expect(taggedCls.kind).toBe('project-bundle');
    expect(taggedCls.matchedBy).toBe('format-tag');
    expect(taggedCls.declaredFormat).toBe(WORLD_FORGE_WIRE_FORMATS.projectBundle);
    expect(taggedCls.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);
    expect(taggedCls.warnings).toEqual([]);
    expect(isProjectBundleEnvelope(taggedBundle)).toBe(true);

    const untaggedCls = classifyWorldForgeEnvelope(untaggedBundle);
    expect(untaggedCls.kind).toBe('project-bundle');
    expect(untaggedCls.matchedBy).toBe('structure');
    expect(untaggedCls.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);

    const parsed = parseProjectBundle(taggedBundle);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);
      expect(parsed.bundle.summary.zones).toBe(proofProject.zones.length);
    }

    const prepared = prepareProjectImport(taggedBundle);
    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      expect(prepared.isValid).toBe(true);
      expect(prepared.validationErrors).toEqual([]);
    }

    const unwrapped = unwrapWorldProjectEnvelope(taggedBundle);
    expect(unwrapped.ok).toBe(true);
    if (!unwrapped.ok) return;
    expect(unwrapped.envelope).toBe('project-bundle');
    expect(unwrapped.bundleVersion).toBe(PROJECT_BUNDLE_VERSION);
    expect(unwrapped.project.zones.length).toBe(proofProject.zones.length);
    expect(computeWorldRevision(unwrapped.project)).toBe(computeWorldRevision(proofProject));
  });

  it('classifies, parses, and refuses project-unwrapping of real v1 KitBundle (.wfkit.json) from serializeKitCore', () => {
    const kit = roundTripJson(
      serializeKitCore(
        {
          name: 'Dustwalk Starter Kit',
          description: 'Golden producer-generated starter kit',
          icon: 'castle',
          modes: ['dungeon'],
          tags: ['fantasy', 'golden'],
          project: proofProject,
          presetRefs: { region: [], encounter: [] },
          guideHints: {},
          version: '1.0.0',
        },
        { exportedAt: PINNED_EXPORT_TIMESTAMP, includeFormatTag: true },
      ),
    );
    const untaggedKit = roundTripJson(
      serializeKitCore(
        {
          name: 'Space Port Starter Kit',
          description: 'Untagged producer-generated starter kit',
          icon: 'rocket',
          modes: ['space'],
          tags: ['sci-fi'],
          project: spacePortProject,
          presetRefs: { region: [], encounter: [] },
          guideHints: {},
        },
        { exportedAt: PINNED_EXPORT_TIMESTAMP, includeFormatTag: false },
      ),
    );

    const taggedCls = classifyWorldForgeEnvelope(kit, { fileName: 'dustwalk.wfkit.json' });
    expect(taggedCls.kind).toBe('starter-kit');
    expect(taggedCls.matchedBy).toBe('format-tag');
    expect(taggedCls.declaredFormat).toBe(WORLD_FORGE_WIRE_FORMATS.starterKit);
    expect(taggedCls.bundleVersion).toBe(KIT_BUNDLE_VERSION);
    expect(isKitBundleEnvelope(kit)).toBe(true);

    const untaggedCls = classifyWorldForgeEnvelope(untaggedKit);
    expect(untaggedCls.kind).toBe('starter-kit');
    expect(untaggedCls.matchedBy).toBe('structure');

    const parsedKit = parseKitBundleCore(kit);
    expect(parsedKit.ok).toBe(true);
    if (parsedKit.ok) {
      expect(parsedKit.bundle.bundleVersion).toBe(KIT_BUNDLE_VERSION);
      expect(parsedKit.bundle.project.id).toBe(proofProject.id);
    }

    const unwrapAttempt = unwrapWorldProjectEnvelope(kit);
    expect(unwrapAttempt.ok).toBe(false);
    if (!unwrapAttempt.ok) {
      expect(unwrapAttempt.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(unwrapAttempt.envelope).toBe('starter-kit');
      expect(unwrapAttempt.hint).toMatch(/Starter Kits|\.project/i);
    }
    expect(getEnvelopeLoadGuidanceError('starter-kit')).toMatch(/\.wfkit\.json/);
  });

  it('classifies real AI RPG ExportResult and ContentPack and verifies checkContentPackConformance', () => {
    const releaseRes = exportToEngine(proofProject, { profile: 'release', emitSchemaVersion: true });
    expect(releaseRes.success).toBe(true);
    if (!releaseRes.success) return;
    const release = roundTripJson(releaseRes as ExportResult);

    const debugRes = exportToEngine(proofProject, {
      profile: 'debug',
      debugTimestamp: PINNED_EXPORT_TIMESTAMP,
      emitSchemaVersion: true,
    });
    expect(debugRes.success).toBe(true);
    if (!debugRes.success) return;
    const debug = roundTripJson(debugRes as ExportResult);
    expect(debug.debug?.timestamp).toBe(PINNED_EXPORT_TIMESTAMP);
    // Debug metadata MUST remain off contentPack so engine ALLOWED_PACK_KEYS never rejects it
    expect('_debug' in (debug.contentPack as unknown as Record<string, unknown>)).toBe(false);

    // Both ExportResult wrapper and standalone ContentPack classify as ai-rpg-pack
    expect(classifyWorldForgeEnvelope(release).kind).toBe('ai-rpg-pack');
    expect(classifyWorldForgeEnvelope(release.contentPack).kind).toBe('ai-rpg-pack');

    const unwrapAttempt = unwrapWorldProjectEnvelope(release);
    expect(unwrapAttempt.ok).toBe(false);
    if (!unwrapAttempt.ok) {
      expect(unwrapAttempt.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(unwrapAttempt.envelope).toBe('ai-rpg-pack');
    }

    // Full @world-forge/export-ai-rpg/conformance gate on both release and debug packs
    for (const candidate of [release, debug]) {
      const report = checkContentPackConformance(candidate);
      expect(report.ok, report.errors.join('\n')).toBe(true);
      expect(report.gate.ok).toBe(true);
      expect(report.load.ok).toBe(true);
      expect(report.refs.ok).toBe(true);
      expect(report.gameContent.ok).toBe(true);
      expect(report.hash.ok).toBe(true);
      expect(report.hash.parityMatches).toBe(true);
      expect(report.hash.manifestMatches).toBe(true);
      expect(report.semantic.ok).toBe(true);
      expect(report.routing.unknownKeys).toEqual([]);
      expect(report.engineSchemaVersion).toMatch(/^\d+\.\d+\.\d+/);
    }

    // Negative checkContentPackConformance: injecting a forbidden top-level key outside ALLOWED_PACK_KEYS fails closed
    const poisonedPack = roundTripJson(release);
    (poisonedPack.contentPack as unknown as Record<string, unknown>)._unknownForbiddenKey = { leaked: true };
    const poisonedReport = checkContentPackConformance(poisonedPack);
    expect(poisonedReport.ok).toBe(false);
    expect(poisonedReport.semantic.ok).toBe(false);
    expect(poisonedReport.semantic.forbiddenKeys).toContain('_unknownForbiddenKey');
    expect(poisonedReport.routing.unknownKeys).toContain('_unknownForbiddenKey');
  });

  it('classifies real Godot 4 and Unreal 5 export packs and refuses WorldProject unwrapping', () => {
    const godotRes = exportToGodot(proofProject);
    expect(godotRes.success).toBe(true);
    if (!godotRes.success) return;
    const godot = roundTripJson(godotRes as GodotExportResult);

    expect(classifyWorldForgeEnvelope(godot).kind).toBe('godot-export-pack');
    expect(classifyWorldForgeEnvelope(godot.contentPack).kind).toBe('godot-export-pack');
    const godotUnwrap = unwrapWorldProjectEnvelope(godot.contentPack, { fileName: 'dustwalk-godot-pack.json' });
    expect(godotUnwrap.ok).toBe(false);
    if (!godotUnwrap.ok) {
      expect(godotUnwrap.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(godotUnwrap.envelope).toBe('godot-export-pack');
    }

    const unrealRes = exportToUnreal(proofProject);
    expect(unrealRes.success).toBe(true);
    if (!unrealRes.success) return;
    const unreal = roundTripJson(unrealRes as UnrealExportResult);

    expect(classifyWorldForgeEnvelope(unreal).kind).toBe('unreal-export-pack');
    expect(classifyWorldForgeEnvelope(unreal.contentPack).kind).toBe('unreal-export-pack');
    const unrealUnwrap = unwrapWorldProjectEnvelope(unreal.contentPack, { fileName: 'dustwalk-unreal-pack.json' });
    expect(unrealUnwrap.ok).toBe(false);
    if (!unrealUnwrap.ok) {
      expect(unrealUnwrap.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(unrealUnwrap.envelope).toBe('unreal-export-pack');
    }
  });

  it('rejects negative and adversarial wire inputs ({}, package.json, bundleVersion: 99, forged format tags)', () => {
    // 1. Empty object {}
    expect(classifyWorldForgeEnvelope({}).kind).toBe('unknown');
    const emptyRes = unwrapWorldProjectEnvelope({});
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(emptyRes.envelope).toBe('unknown');
    }

    // 2. Real workspace root package.json
    const rootPkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf-8')) as unknown;
    expect(classifyWorldForgeEnvelope(rootPkg, { fileName: 'package.json' }).kind).toBe('unknown');
    const pkgRes = unwrapWorldProjectEnvelope(rootPkg, { fileName: 'package.json' });
    expect(pkgRes.ok).toBe(false);
    if (!pkgRes.ok) {
      expect(pkgRes.code).toBe('UNSUPPORTED_ENVELOPE');
    }

    // 3. Non-object primitives
    for (const primitive of [null, undefined, [], 'world', 42, true]) {
      expect(classifyWorldForgeEnvelope(primitive).kind).toBe('not-an-object');
      const primRes = unwrapWorldProjectEnvelope(primitive);
      expect(primRes.ok).toBe(false);
      if (!primRes.ok) {
        expect(primRes.code).toBe('INVALID_INPUT');
        expect(primRes.envelope).toBe('not-an-object');
      }
    }

    // 4. Future / unsupported ProjectBundle version (bundleVersion: 99)
    const futureBundle = {
      ...roundTripJson(serializeProject(proofProject, null, { exportedAt: PINNED_EXPORT_TIMESTAMP })),
      bundleVersion: 99,
    };
    const futureCls = classifyWorldForgeEnvelope(futureBundle);
    expect(futureCls.kind).toBe('project-bundle');
    expect(futureCls.bundleVersion).toBe(99);
    const futureUnwrap = unwrapWorldProjectEnvelope(futureBundle);
    expect(futureUnwrap.ok).toBe(false);
    if (!futureUnwrap.ok) {
      expect(futureUnwrap.code).toBe('UNSUPPORTED_BUNDLE_VERSION');
      expect(futureUnwrap.envelope).toBe('project-bundle');
    }

    // 5. Forged format tags cannot smuggle a starter kit or one-way export pack as a WorldProject
    const forgedKit = {
      ...roundTripJson(
        serializeKitCore(
          {
            name: 'Forged Kit',
            description: 'Spoofed format tag',
            icon: 'skull',
            modes: ['dungeon'],
            tags: [],
            project: proofProject,
            presetRefs: { region: [], encounter: [] },
            guideHints: {},
          },
          { exportedAt: PINNED_EXPORT_TIMESTAMP },
        ),
      ),
      format: WORLD_FORGE_WIRE_FORMATS.worldProject,
    };
    const forgedKitCls = classifyWorldForgeEnvelope(forgedKit);
    expect(forgedKitCls.kind).toBe('starter-kit');
    expect(forgedKitCls.matchedBy).toBe('structure');
    expect(forgedKitCls.warnings.length).toBeGreaterThan(0);
    expect(forgedKitCls.warnings[0]).toMatch(/disagrees with structural evidence/i);
    const forgedKitUnwrap = unwrapWorldProjectEnvelope(forgedKit);
    expect(forgedKitUnwrap.ok).toBe(false);
    if (!forgedKitUnwrap.ok) {
      expect(forgedKitUnwrap.code).toBe('UNSUPPORTED_ENVELOPE');
      expect(forgedKitUnwrap.envelope).toBe('starter-kit');
    }

    const godotRes = exportToGodot(proofProject);
    expect(godotRes.success).toBe(true);
    if (godotRes.success) {
      const forgedGodot = {
        ...roundTripJson((godotRes as GodotExportResult).contentPack),
        format: WORLD_FORGE_WIRE_FORMATS.worldProject,
      };
      const forgedGodotCls = classifyWorldForgeEnvelope(forgedGodot);
      expect(forgedGodotCls.kind).toBe('godot-export-pack');
      expect(forgedGodotCls.warnings.length).toBeGreaterThan(0);
      expect(unwrapWorldProjectEnvelope(forgedGodot).ok).toBe(false);
    }

    const unrealRes = exportToUnreal(proofProject);
    expect(unrealRes.success).toBe(true);
    if (unrealRes.success) {
      const forgedUnreal = {
        ...roundTripJson((unrealRes as UnrealExportResult).contentPack),
        format: WORLD_FORGE_WIRE_FORMATS.projectBundle,
      };
      const forgedUnrealCls = classifyWorldForgeEnvelope(forgedUnreal);
      expect(forgedUnrealCls.kind).toBe('unreal-export-pack');
      expect(forgedUnrealCls.warnings.length).toBeGreaterThan(0);
      expect(unwrapWorldProjectEnvelope(forgedUnreal).ok).toBe(false);
    }

    // 6. Unrecognized wire format tag falls back cleanly with a warning
    const weirdTag = {
      ...roundTripJson(proofProject),
      format: 'vendor/unknown-format-v9',
    };
    const weirdTagCls = classifyWorldForgeEnvelope(weirdTag);
    expect(weirdTagCls.kind).toBe('world-project');
    expect(weirdTagCls.warnings.length).toBeGreaterThan(0);
    expect(weirdTagCls.warnings[0]).toMatch(/Unrecognized wire format tag/i);
  });
});
