// bundle.ts — Kit bundle serialization for portable export/import
// Core structural parsing and serialization delegate to @world-forge/schema;
// UI-only SpeedPanel pin/macro sanitization stays strictly in packages/editor.

import type { KitSpeedPanelPresets, StarterKit } from './types.js';
import {
  KIT_BUNDLE_VERSION,
  MIN_SUPPORTED_KIT_BUNDLE_VERSION,
  KIT_BUNDLE_FORMAT_TAG,
  migrateKitBundle,
  parseKitBundleCore,
  serializeKitCore,
  kitFilename,
  type KitBundleCore,
} from '@world-forge/schema';
import { validateKit } from './validate-kit.js';
import { sanitizeMacros, sanitizePins } from '../store/speed-panel-store.js';

/** Current bundle format version. Increment on breaking changes. */
export const BUNDLE_VERSION = KIT_BUNDLE_VERSION;

/** Oldest version we still accept (best-effort migrate). */
export const MIN_SUPPORTED_BUNDLE_VERSION = MIN_SUPPORTED_KIT_BUNDLE_VERSION;

export { KIT_BUNDLE_FORMAT_TAG, migrateKitBundle, kitFilename };

/** Portable on-disk format for a starter kit. No runtime ID, no builtIn flag. */
export type KitBundle = KitBundleCore<KitSpeedPanelPresets>;

export interface ParseBundleResult {
  ok: true;
  bundle: KitBundle;
  warnings: string[];
}

export interface ParseBundleError {
  ok: false;
  error: string;
}

export function sanitizeKitSpeedPanelPresets(raw: unknown): {
  value?: KitSpeedPanelPresets;
  warnings: string[];
} {
  if (raw === undefined) {
    return { warnings: [] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { warnings: ['Ignored malformed speedPanelPresets field'] };
  }
  const obj = raw as Record<string, unknown>;
  const warnings: string[] = [];
  const pins = sanitizePins(obj.pins ?? [], warnings);
  const macros = sanitizeMacros(obj.macros ?? [], warnings);
  return {
    value: { pins, macros },
    warnings,
  };
}

/**
 * Serialize a StarterKit into a portable KitBundle.
 * Strips id, builtIn, createdAt, updatedAt, source. Deep-clones the project.
 */
export function serializeKit(kit: StarterKit): KitBundle {
  return serializeKitCore<KitSpeedPanelPresets>(kit);
}

/**
 * Parse raw JSON data into a validated KitBundle.
 * Delegates core structural parsing to `@world-forge/schema`'s `parseKitBundleCore`
 * while injecting editor-local SpeedPanel preset sanitization.
 */
export function parseKitBundle(
  data: unknown,
  opts?: { currentVersion?: number },
): ParseBundleResult | ParseBundleError {
  return parseKitBundleCore<KitSpeedPanelPresets>(data, {
    currentVersion: opts?.currentVersion,
    sanitizeSpeedPanelPresets: sanitizeKitSpeedPanelPresets,
  });
}

/** Merge current user Speed Panel pins & macros onto a kit copy prior to bundle export. */
export function buildKitWithSpeedPanelPresets(
  kit: StarterKit,
  current?: KitSpeedPanelPresets,
): StarterKit {
  if (!current || (current.pins.length === 0 && current.macros.length === 0)) {
    return kit;
  }
  const existing = kit.speedPanelPresets;
  if (!existing) {
    return {
      ...kit,
      speedPanelPresets: {
        pins: [...current.pins],
        macros: JSON.parse(JSON.stringify(current.macros)),
      },
    };
  }
  const pinSet = new Set([...existing.pins, ...current.pins]);
  const macroIds = new Set(existing.macros.map((m) => m.id));
  const mergedMacros = [
    ...JSON.parse(JSON.stringify(existing.macros)),
    ...JSON.parse(JSON.stringify(current.macros)).filter((m: { id: string }) => !macroIds.has(m.id)),
  ];
  return {
    ...kit,
    speedPanelPresets: {
      pins: [...pinSet],
      macros: mergedMacros,
    },
  };
}

/** Serialize a kit bundle, optionally folding in live user Speed Panel pins & macros. */
export function buildExportBundleForKit(
  kit: StarterKit,
  options: { includeSpeedPanel: boolean; currentPresets?: KitSpeedPanelPresets },
): { filename: string; bundle: KitBundle } {
  const effectiveKit = options.includeSpeedPanel
    ? buildKitWithSpeedPanelPresets(kit, options.currentPresets)
    : kit;
  return {
    filename: kitFilename(effectiveKit.name),
    bundle: serializeKit(effectiveKit),
  };
}

/** Format user-facing status feedback after merging a Starter Kit's Speed Panel presets. */
export function mergeKitSpeedPanelPresetsIfEnabled(
  kit: StarterKit,
  includePresets: boolean,
  mergeFn: (presets: KitSpeedPanelPresets, kitName: string) => {
    addedPins: string[];
    addedMacros: unknown[];
    warnings: string[];
  },
): { message: string; level: 'info' | 'warning' } | null {
  if (!includePresets || !kit.speedPanelPresets) return null;
  const merged = mergeFn(kit.speedPanelPresets, kit.name);
  if (merged.warnings.length > 0) {
    return { message: merged.warnings[0], level: 'warning' };
  }
  if (merged.addedPins.length > 0 || merged.addedMacros.length > 0) {
    return {
      message: `Added ${merged.addedPins.length} Speed Panel pin(s) and ${merged.addedMacros.length} macro(s) from "${kit.name}".`,
      level: 'info',
    };
  }
  return null;
}

/** Result of the full import validation pipeline. */
export interface ImportKitResult {
  ok: true;
  kit: Omit<StarterKit, 'id' | 'builtIn' | 'createdAt' | 'updatedAt'>;
  parseWarnings: string[];
  validationWarnings: string[];
  validationErrors: string[];
  isValid: boolean;
}

/**
 * Full import pipeline: parse JSON → validate bundle → validate as kit.
 * Returns a ready-to-import kit shape (without ID) or a parse error.
 */
export function prepareKitImport(data: unknown): ImportKitResult | ParseBundleError {
  const parsed = parseKitBundle(data);
  if (!parsed.ok) return parsed;

  const { bundle, warnings: parseWarnings } = parsed;

  const tempKit: StarterKit = {
    id: 'temp-import',
    builtIn: false,
    name: bundle.name,
    description: bundle.description,
    icon: bundle.icon,
    modes: bundle.modes,
    tags: bundle.tags,
    project: bundle.project,
    presetRefs: bundle.presetRefs,
    guideHints: bundle.guideHints,
    ...(bundle.speedPanelPresets ? { speedPanelPresets: bundle.speedPanelPresets } : {}),
    version: bundle.version,
    source: 'imported',
  };

  const validation = validateKit(tempKit);

  return {
    ok: true,
    kit: {
      name: bundle.name,
      description: bundle.description,
      icon: bundle.icon,
      modes: bundle.modes,
      tags: bundle.tags,
      project: bundle.project,
      presetRefs: bundle.presetRefs,
      guideHints: bundle.guideHints,
      ...(bundle.speedPanelPresets ? { speedPanelPresets: bundle.speedPanelPresets } : {}),
      version: bundle.version,
      source: 'imported' as const,
    },
    parseWarnings,
    validationWarnings: validation.warnings,
    validationErrors: validation.errors,
    isValid: validation.valid,
  };
}
