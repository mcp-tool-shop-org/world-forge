// kit-bundle.test.ts — F-1056b42c: Pure UI-independent KitBundle (.wfkit.json) core parser
import { describe, it, expect } from 'vitest';
import {
  KIT_BUNDLE_VERSION,
  MIN_SUPPORTED_KIT_BUNDLE_VERSION,
  KIT_BUNDLE_FORMAT_TAG,
  isKitBundleCandidate,
  migrateKitBundleCore,
  parseKitBundleCore,
  serializeKitCore,
  kitFilename,
  type StarterKitCore,
} from '../index.js';
import { minimalProject } from './fixtures/minimal.js';

function makeSampleKit(): StarterKitCore<{ pins: string[] }> {
  return {
    id: 'kit-chapel',
    name: 'Chapel Starter',
    description: 'Two-room chapel kit',
    icon: 'chapel',
    modes: ['dungeon'],
    tags: ['fantasy', 'starter'],
    builtIn: false,
    project: minimalProject,
    presetRefs: { region: ['chapel'], encounter: ['undead'] },
    guideHints: { step1: { label: 'Add Room', description: 'Place a third zone.' } },
    speedPanelPresets: { pins: ['zone', 'npc'] },
    version: '1.0.0',
    source: 'local',
  };
}

describe('F-1056b42c: KitBundle core envelope codec', () => {
  it('serializes and parses a kit bundle with opaque speedPanelPresets by default', () => {
    const kit = makeSampleKit();
    const wire = serializeKitCore(kit, {
      exportedAt: '2026-12-26T00:00:00.000Z',
      includeFormatTag: true,
    });

    expect(wire.bundleVersion).toBe(KIT_BUNDLE_VERSION);
    expect(wire.format).toBe(KIT_BUNDLE_FORMAT_TAG);
    expect('id' in wire).toBe(false);
    expect('builtIn' in wire).toBe(false);
    expect(isKitBundleCandidate(wire)).toBe(true);

    const parsed = parseKitBundleCore<{ pins: string[] }>(wire);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.name).toBe('Chapel Starter');
    expect(parsed.bundle.modes).toEqual(['dungeon']);
    expect(parsed.bundle.speedPanelPresets).toEqual({ pins: ['zone', 'npc'] });
  });

  it('validates modes against isValidMode, warns on dropped invalid modes, and fails if none remain', () => {
    const wire = serializeKitCore(makeSampleKit());
    const mixed = { ...wire, modes: ['dungeon', 'not-a-mode', 123, 'dungeon'] };
    const okRes = parseKitBundleCore(mixed);
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.bundle.modes).toEqual(['dungeon']);
    expect(okRes.warnings.some((w) => w.includes('not-a-mode'))).toBe(true);

    const allBad = { ...wire, modes: ['bogus-mode'] };
    const failRes = parseKitBundleCore(allBad);
    expect(failRes.ok).toBe(false);
  });

  it('filters tags & presetRefs to strings and blocks prototype pollution in guideHints', () => {
    const wireJson = JSON.stringify({
      bundleVersion: 1,
      name: 'Safe Kit',
      modes: ['ocean'],
      tags: ['sea', 42, null],
      project: minimalProject,
      presetRefs: { region: ['reef', 99], encounter: [null, 'kraken'] },
      guideHints: {
        __proto__: { label: 'Evil', description: 'Pollute' },
        constructor: { label: 'Evil', description: 'Pollute' },
        validHint: { label: 'Sailing', description: 'Chart routes.' },
        badEntry: 'not-an-object',
      },
    });
    const parsed = parseKitBundleCore(JSON.parse(wireJson));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.bundle.tags).toEqual(['sea']);
    expect(parsed.bundle.presetRefs).toEqual({ region: ['reef'], encounter: ['kraken'] });
    expect(Object.hasOwn(parsed.bundle.guideHints, '__proto__')).toBe(false);
    expect(Object.hasOwn(parsed.bundle.guideHints, 'constructor')).toBe(false);
    expect(parsed.bundle.guideHints.validHint).toEqual({ label: 'Sailing', description: 'Chart routes.' });
    expect(({} as { label?: string }).label).toBeUndefined();
    expect(parsed.warnings.some((w) => w.includes('guideHints'))).toBe(true);
  });

  it('invokes caller-provided sanitizeSpeedPanelPresets in both structured and direct forms', () => {
    const wire = serializeKitCore(makeSampleKit());

    const resStructured = parseKitBundleCore<{ pins: string[] }>(wire, {
      sanitizeSpeedPanelPresets: () => ({
        value: { pins: ['sanitized'] },
        warnings: ['Normalized custom pin'],
      }),
    });
    expect(resStructured.ok).toBe(true);
    if (!resStructured.ok) return;
    expect(resStructured.bundle.speedPanelPresets).toEqual({ pins: ['sanitized'] });
    expect(resStructured.warnings).toContain('Normalized custom pin');

    const resDirect = parseKitBundleCore<string[]>(wire, {
      sanitizeSpeedPanelPresets: () => ['direct-pin'],
    });
    expect(resDirect.ok).toBe(true);
    if (!resDirect.ok) return;
    expect(resDirect.bundle.speedPanelPresets).toEqual(['direct-pin']);
  });

  it('supports version migration and enforces version bounds & format tag', () => {
    const wire = serializeKitCore(makeSampleKit());
    const migrated = parseKitBundleCore(wire, { currentVersion: 2 });
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.bundle.bundleVersion).toBe(2);
    expect(migrated.warnings.some((w) => w.includes('v1'))).toBe(true);

    expect(parseKitBundleCore({ ...wire, bundleVersion: 99 }).ok).toBe(false);
    expect(parseKitBundleCore({ ...wire, bundleVersion: MIN_SUPPORTED_KIT_BUNDLE_VERSION - 1 }).ok).toBe(false);
    expect(parseKitBundleCore({ ...wire, format: 'world-forge/project-bundle' }).ok).toBe(false);

    const step = migrateKitBundleCore({ bundleVersion: 1 }, 1, 2);
    expect(step.warnings).toHaveLength(1);
    expect(kitFilename('Starport & Docks')).toBe('starport-docks.wfkit.json');
  });
});
