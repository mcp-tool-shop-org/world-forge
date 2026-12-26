// kit-bundle.ts — Pure UI-independent KitBundle (.wfkit.json) core envelope types & parser
//
// Zero runtime dependencies and zero SpeedPanel/UI coupling. SpeedPanel presets
// remain opaque generic `TSpeedPanelPresets` unless the caller supplies an
// explicit `sanitizeSpeedPanelPresets` callback (e.g. from `@world-forge/editor`).

import type { AuthoringMode } from './authoring-mode.js';
import { isValidMode } from './authoring-mode.js';
import type { WorldProject } from './project.js';
import { isDangerousObjectKey, normalizeProjectShape } from './project-shape.js';

/** Current starter-kit bundle format version. Increment on breaking changes. */
export const KIT_BUNDLE_VERSION = 1;

/** Oldest starter-kit bundle version accepted for best-effort migration. */
export const MIN_SUPPORTED_KIT_BUNDLE_VERSION = 1;

/** Explicit wire format discriminant tag for `.wfkit.json` bundles. */
export const KIT_BUNDLE_FORMAT_TAG = 'world-forge/starter-kit' as const;

/** Preset reference IDs bundled with a starter kit. */
export interface KitPresetRefs {
  region: string[];
  encounter: string[];
}

/** Single guided-authoring hint attached to a starter kit. */
export interface KitGuideHint {
  label: string;
  description: string;
}

/** Map of guide step keys to human-readable hint copy. */
export type KitGuideHints = Partial<Record<string, KitGuideHint>>;

/** UI-independent core StarterKit metadata + embedded WorldProject. */
export interface StarterKitCore<TPresets = unknown> {
  id: string;
  name: string;
  description: string;
  icon: string;
  modes: AuthoringMode[];
  tags: string[];
  builtIn: boolean;
  project: WorldProject;
  presetRefs: KitPresetRefs;
  guideHints: KitGuideHints;
  speedPanelPresets?: TPresets;
  createdAt?: string;
  updatedAt?: string;
  version?: string;
  source?: 'local' | 'imported';
}

/** Portable on-disk `.wfkit.json` envelope (no runtime ID or `builtIn` flag). */
export interface KitBundleEnvelope<TSpeedPanelPresets = unknown> {
  /** Optional explicit wire format discriminant tag. */
  format?: typeof KIT_BUNDLE_FORMAT_TAG;
  bundleVersion: number;
  name: string;
  description: string;
  icon: string;
  modes: AuthoringMode[];
  tags: string[];
  project: WorldProject;
  presetRefs: KitPresetRefs;
  guideHints: KitGuideHints;
  speedPanelPresets?: TSpeedPanelPresets;
  version?: string;
  exportedAt: string;
}

/** Alias for portable `.wfkit.json` envelope. */
export type KitBundleCore<TPresets = unknown> = KitBundleEnvelope<TPresets>;

/** Structured return shape for caller-supplied SpeedPanel preset sanitizers. */
export interface SpeedPanelPresetsSanitizerResult<TPresets> {
  value?: TPresets;
  warnings: string[];
}

/** Options for `parseKitBundleCore`. */
export interface ParseKitBundleOptions<TSpeedPanelPresets = unknown> {
  /** Override target version (defaults to `KIT_BUNDLE_VERSION`) to test forward/backward migrations. */
  currentVersion?: number;
  /**
   * Optional caller-injected sanitizer for UI-only `speedPanelPresets`.
   * Accepts either `{ value?, warnings }` (for reporting warnings) or a direct sanitized value / `undefined`.
   * When omitted, `speedPanelPresets` is preserved opaquely if defined.
   */
  sanitizeSpeedPanelPresets?: (
    raw: unknown,
  ) => SpeedPanelPresetsSanitizerResult<TSpeedPanelPresets> | TSpeedPanelPresets | undefined;
}

export interface ParseKitBundleResult<TSpeedPanelPresets = unknown> {
  ok: true;
  bundle: KitBundleEnvelope<TSpeedPanelPresets>;
  warnings: string[];
}

export type ParseKitBundleCoreResult<TPresets = unknown> = ParseKitBundleResult<TPresets>;

export interface ParseKitBundleError {
  ok: false;
  error: string;
}

export type ParseKitBundleCoreError = ParseKitBundleError;

/** Options for `serializeKitCore`. */
export interface SerializeKitCoreOptions {
  /** Explicit ISO-8601 timestamp override for deterministic tests/CLIs. */
  exportedAt?: string;
  /** When true, emit explicit `format: 'world-forge/starter-kit'` wire tag. */
  includeFormatTag?: boolean;
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function isSanitizerResultObject<T>(v: unknown): v is SpeedPanelPresetsSanitizerResult<T> {
  if (!isPlainObj(v)) return false;
  if (!Array.isArray(v.warnings)) return false;
  return Object.keys(v).every((k) => k === 'value' || k === 'warnings');
}

/**
 * Per-from-version migrators. Key is the version being migrated *from*.
 * v1 is the original format; no field rewrites yet.
 */
const KIT_BUNDLE_MIGRATORS: Record<number, (obj: Record<string, unknown>) => Record<string, unknown>> = {};

/** Migrate a raw kit bundle dictionary from `fromVersion` up to `toVersion`. */
export function migrateKitBundle(
  obj: Record<string, unknown>,
  fromVersion: number,
  toVersion: number = KIT_BUNDLE_VERSION,
): { data: Record<string, unknown>; warnings: string[] } {
  const warnings: string[] = [];
  let data = obj;
  let version = fromVersion;
  while (version < toVersion) {
    const step = KIT_BUNDLE_MIGRATORS[version];
    if (step) {
      data = step(data);
    } else {
      warnings.push(`No explicit migrator for kit bundle v${version} \u2192 v${version + 1}; reading best-effort.`);
    }
    version += 1;
  }
  return { data, warnings };
}

/** Alias for `migrateKitBundle`. */
export const migrateKitBundleCore = migrateKitBundle;

/** Structural guard checking whether an untrusted JSON value looks like a `.wfkit.json` candidate. */
export function isKitBundleCandidate(data: unknown): data is Record<string, unknown> {
  if (!isPlainObj(data)) return false;
  if (Object.hasOwn(data, 'format') && data.format === KIT_BUNDLE_FORMAT_TAG) {
    return true;
  }
  return (
    Object.hasOwn(data, 'bundleVersion') &&
    (Array.isArray(data.modes) ||
      Object.hasOwn(data, 'presetRefs') ||
      Object.hasOwn(data, 'guideHints') ||
      Object.hasOwn(data, 'speedPanelPresets') ||
      Object.hasOwn(data, 'kit'))
  );
}

/** Sanitize `guideHints` with prototype-key rejection and `Object.defineProperty`. */
function sanitizeGuideHints(raw: unknown, warnings: string[]): KitGuideHints {
  const out: KitGuideHints = {};
  if (!isPlainObj(raw)) return out;
  for (const [k, val] of Object.entries(raw)) {
    if (isDangerousObjectKey(k)) {
      warnings.push(`Dropped disallowed guideHints key "${k}"`);
      continue;
    }
    if (!isPlainObj(val)) {
      warnings.push(`Dropped malformed guideHints entry "${k}"`);
      continue;
    }
    const label = typeof val.label === 'string' ? val.label : '';
    const description = typeof val.description === 'string' ? val.description : '';
    Object.defineProperty(out, k, {
      value: { label, description } satisfies KitGuideHint,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

/**
 * Parse raw JSON data into a validated, sanitized `KitBundleEnvelope`.
 *
 * - Rejects mismatched explicit `format` tags.
 * - Enforces finite integer `bundleVersion` bounds `[MIN_SUPPORTED_KIT_BUNDLE_VERSION, currentVersion]`.
 * - Filters `modes` through `isValidMode` (warning on dropped unknown modes; failing if zero valid modes remain).
 * - Filters `tags`, `presetRefs.region`, and `presetRefs.encounter` to strings.
 * - Sanitizes `guideHints` against prototype pollution via `isDangerousObjectKey` + `Object.defineProperty`.
 * - Keeps `speedPanelPresets` opaque unless `options.sanitizeSpeedPanelPresets` is supplied.
 */
export function parseKitBundleCore<TSpeedPanelPresets = unknown>(
  data: unknown,
  options?: ParseKitBundleOptions<TSpeedPanelPresets>,
): ParseKitBundleResult<TSpeedPanelPresets> | ParseKitBundleError {
  if (!isPlainObj(data)) {
    return { ok: false, error: 'Invalid kit bundle: not an object' };
  }
  const obj = data;
  const currentVersion = options?.currentVersion ?? KIT_BUNDLE_VERSION;

  if (Object.hasOwn(obj, 'format') && obj.format !== undefined) {
    if (obj.format !== KIT_BUNDLE_FORMAT_TAG) {
      return {
        ok: false,
        error: `Invalid kit bundle: unexpected format "${String(obj.format)}" (expected "${KIT_BUNDLE_FORMAT_TAG}")`,
      };
    }
  }

  if (
    typeof obj.bundleVersion !== 'number' ||
    !Number.isFinite(obj.bundleVersion) ||
    !Number.isInteger(obj.bundleVersion)
  ) {
    return { ok: false, error: 'Invalid kit bundle: missing bundleVersion' };
  }
  if (obj.bundleVersion > currentVersion) {
    return {
      ok: false,
      error: `Unsupported bundle version: ${obj.bundleVersion} (expected <= ${currentVersion})`,
    };
  }
  if (obj.bundleVersion < MIN_SUPPORTED_KIT_BUNDLE_VERSION) {
    return {
      ok: false,
      error: `Unsupported bundle version: ${obj.bundleVersion} (expected >= ${MIN_SUPPORTED_KIT_BUNDLE_VERSION})`,
    };
  }

  const migrated = migrateKitBundle(obj, obj.bundleVersion, currentVersion);
  const parsedObj = migrated.data;

  if (typeof parsedObj.name !== 'string' || !parsedObj.name.trim()) {
    return { ok: false, error: 'Invalid kit bundle: name is required' };
  }
  if (!Array.isArray(parsedObj.modes) || parsedObj.modes.length === 0) {
    return { ok: false, error: 'Invalid kit bundle: at least one mode is required' };
  }

  const warnings: string[] = [...migrated.warnings];

  const validModes: AuthoringMode[] = [];
  for (const m of parsedObj.modes) {
    if (typeof m === 'string' && isValidMode(m)) {
      if (!validModes.includes(m)) validModes.push(m);
    } else {
      warnings.push(`Dropped unknown authoring mode "${String(m)}"`);
    }
  }
  if (validModes.length === 0) {
    return { ok: false, error: 'Invalid kit bundle: at least one valid authoring mode is required' };
  }

  if (!isPlainObj(parsedObj.project)) {
    return { ok: false, error: 'Invalid kit bundle: project is required' };
  }
  const normalizedProject = normalizeProjectShape(parsedObj.project, { allowBareObject: true });
  if (!normalizedProject) {
    return { ok: false, error: 'Invalid kit bundle: project is not a loadable WorldProject' };
  }

  if (typeof parsedObj.description !== 'string') warnings.push('Missing description');
  if (typeof parsedObj.icon !== 'string') warnings.push('Missing icon');
  if (!Array.isArray(parsedObj.tags)) warnings.push('Missing tags array');

  const rawRefs = isPlainObj(parsedObj.presetRefs) ? parsedObj.presetRefs : null;
  const presetRefs: KitPresetRefs = {
    region: Array.isArray(rawRefs?.region)
      ? rawRefs.region.filter((x): x is string => typeof x === 'string')
      : [],
    encounter: Array.isArray(rawRefs?.encounter)
      ? rawRefs.encounter.filter((x): x is string => typeof x === 'string')
      : [],
  };

  const guideHints = sanitizeGuideHints(parsedObj.guideHints, warnings);

  let speedPanelPresets: TSpeedPanelPresets | undefined;
  if (options?.sanitizeSpeedPanelPresets) {
    const sanitized = options.sanitizeSpeedPanelPresets(parsedObj.speedPanelPresets);
    if (isSanitizerResultObject<TSpeedPanelPresets>(sanitized)) {
      warnings.push(...sanitized.warnings.filter((w): w is string => typeof w === 'string'));
      speedPanelPresets = sanitized.value;
    } else {
      speedPanelPresets = sanitized;
    }
  } else if (parsedObj.speedPanelPresets !== undefined) {
    speedPanelPresets = JSON.parse(JSON.stringify(parsedObj.speedPanelPresets)) as TSpeedPanelPresets;
  }

  const bundle: KitBundleEnvelope<TSpeedPanelPresets> = {
    ...(parsedObj.format === KIT_BUNDLE_FORMAT_TAG ? { format: KIT_BUNDLE_FORMAT_TAG } : {}),
    bundleVersion: currentVersion,
    name: parsedObj.name,
    description: typeof parsedObj.description === 'string' ? parsedObj.description : '',
    icon: typeof parsedObj.icon === 'string' ? parsedObj.icon : '',
    modes: validModes,
    tags: Array.isArray(parsedObj.tags)
      ? parsedObj.tags.filter((t): t is string => typeof t === 'string')
      : [],
    project: normalizedProject,
    presetRefs,
    guideHints,
    ...(speedPanelPresets !== undefined ? { speedPanelPresets } : {}),
    version: typeof parsedObj.version === 'string' ? parsedObj.version : undefined,
    exportedAt:
      typeof parsedObj.exportedAt === 'string' ? parsedObj.exportedAt : new Date().toISOString(),
  };

  return { ok: true, bundle, warnings };
}

/**
 * Serialize a UI-independent StarterKitCore into a portable `.wfkit.json` envelope.
 * Strips runtime ID, builtIn, createdAt, updatedAt, and source. Deep-clones project & presets.
 */
export function serializeKitCore<TPresets = unknown>(
  kit: Pick<
    StarterKitCore<TPresets>,
    'name' | 'description' | 'icon' | 'modes' | 'tags' | 'project' | 'presetRefs' | 'guideHints' | 'speedPanelPresets' | 'version'
  >,
  options?: SerializeKitCoreOptions,
): KitBundleEnvelope<TPresets> {
  return {
    ...(options?.includeFormatTag ? { format: KIT_BUNDLE_FORMAT_TAG } : {}),
    bundleVersion: KIT_BUNDLE_VERSION,
    name: kit.name,
    description: kit.description,
    icon: kit.icon,
    modes: [...kit.modes],
    tags: [...kit.tags],
    project: JSON.parse(JSON.stringify(kit.project)) as WorldProject,
    presetRefs: {
      region: [...kit.presetRefs.region],
      encounter: [...kit.presetRefs.encounter],
    },
    guideHints: JSON.parse(JSON.stringify(kit.guideHints)) as KitGuideHints,
    ...(kit.speedPanelPresets !== undefined
      ? { speedPanelPresets: JSON.parse(JSON.stringify(kit.speedPanelPresets)) as TPresets }
      : {}),
    version: kit.version,
    exportedAt: options?.exportedAt ?? new Date().toISOString(),
  };
}

/** Generate a sanitized `.wfkit.json` filename from a kit name. */
export function kitFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'kit'}.wfkit.json`;
}
