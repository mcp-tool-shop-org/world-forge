// wire-envelope.ts — Unified zero-dep World Forge wire envelope classifier & unwrapper
//
// Consolidates the envelope heuristics previously split between Studio
// (`packages/editor/src/file-load.ts`) and `world-forge-mcp`
// (`packages/mcp/src/server.ts`) into one canonical zero-dependency module.

import type { WorldProject } from './project.js';
import { hasWorldProjectEvidence, normalizeProjectShape } from './project-shape.js';
import { PROJECT_BUNDLE_VERSION, type ProjectBundle } from './project-bundle.js';
import type { KitBundleEnvelope } from './kit-bundle.js';
import { isPlainObject } from './shared-utils.js';

/** Canonical optional wire `format` tags across all 7 World Forge JSON formats. */
export const WORLD_FORGE_WIRE_FORMATS = {
  worldProject: 'world-forge/world-project',
  projectBundle: 'world-forge/project-bundle',
  starterKit: 'world-forge/starter-kit',
  aiRpgPack: 'world-forge/ai-rpg-pack',
  godotExportPack: 'world-forge/godot-export-pack',
  unrealExportPack: 'world-forge/unreal-export-pack',
  worldForgePack: 'world-forge-pack',
} as const;

/** Alias for `WORLD_FORGE_WIRE_FORMATS`. */
export const WORLD_FORGE_ENVELOPE_FORMATS = WORLD_FORGE_WIRE_FORMATS;

export type WorldForgeEnvelopeFormat =
  (typeof WORLD_FORGE_WIRE_FORMATS)[keyof typeof WORLD_FORGE_WIRE_FORMATS];

/** Authoritative classification of any parsed JSON value at a World Forge boundary. */
export type WorldForgeEnvelopeKind =
  | 'not-an-object'
  | 'unknown'
  | 'world-project'
  | 'project-bundle'
  | 'starter-kit'
  | 'ai-rpg-pack'
  | 'godot-export-pack'
  | 'unreal-export-pack'
  | 'world-forge-pack';

/** Detailed classification result emitted by `classifyWorldForgeEnvelope`. */
export interface EnvelopeClassification {
  kind: WorldForgeEnvelopeKind;
  matchedBy: 'format-tag' | 'structure' | 'filename-hint' | 'none';
  declaredFormat?: string;
  bundleVersion?: number;
  warnings: string[];
}

export interface ClassifyEnvelopeOptions {
  /** Optional filename used ONLY as a non-authoritative tie-breaker hint (never content identity). */
  fileName?: string;
}

export interface UnwrapWorldProjectOptions {
  /**
   * When true (default), run the unwrapped project through `normalizeProjectShape`.
   * Set to `false` when callers (such as strict schema validators) need raw, un-coerced fields.
   */
  normalize?: boolean;
  /** Maximum supported `ProjectBundle.bundleVersion`. Defaults to `PROJECT_BUNDLE_VERSION` (1). */
  maxBundleVersion?: number;
  /** Optional filename tie-breaker hint passed through to classification. */
  fileName?: string;
}

export type UnwrapWorldProjectErrorCode =
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_ENVELOPE'
  | 'UNSUPPORTED_BUNDLE_VERSION'
  | 'INVALID_PROJECT';

/**
 * Validated plain-object project payload returned when `unwrapWorldProjectEnvelope`
 * is invoked with `{ normalize: false }`.
 *
 * Combines `WorldProject` with `Record<string, unknown>` so strict downstream
 * validators and CLIs can pass the un-coerced object directly into `validateProject`
 * or inspect raw wire properties without double casts.
 */
export type UnnormalizedWorldProject = WorldProject & Record<string, unknown>;

export type UnwrapWorldProjectSuccess<TProject = WorldProject> = {
  ok: true;
  envelope: 'world-project' | 'project-bundle';
  project: TProject;
  bundleVersion?: number;
  warnings: string[];
};

export type UnwrapWorldProjectFailure = {
  ok: false;
  code: UnwrapWorldProjectErrorCode;
  envelope: WorldForgeEnvelopeKind;
  message: string;
  hint: string;
};

export type UnwrapWorldProjectResult<TProject = WorldProject> =
  | UnwrapWorldProjectSuccess<TProject>
  | UnwrapWorldProjectFailure;

const FORMAT_TAG_TO_KIND: Readonly<Record<string, WorldForgeEnvelopeKind>> = {
  [WORLD_FORGE_WIRE_FORMATS.worldProject]: 'world-project',
  [WORLD_FORGE_WIRE_FORMATS.projectBundle]: 'project-bundle',
  [WORLD_FORGE_WIRE_FORMATS.starterKit]: 'starter-kit',
  [WORLD_FORGE_WIRE_FORMATS.aiRpgPack]: 'ai-rpg-pack',
  [WORLD_FORGE_WIRE_FORMATS.godotExportPack]: 'godot-export-pack',
  [WORLD_FORGE_WIRE_FORMATS.unrealExportPack]: 'unreal-export-pack',
  [WORLD_FORGE_WIRE_FORMATS.worldForgePack]: 'world-forge-pack',
};

const isPlainObj = isPlainObject;

function toUnnormalizedWorldProject(raw: Record<string, unknown>): UnnormalizedWorldProject {
  return raw as UnnormalizedWorldProject;
}

function classifyByStructure(
  data: Record<string, unknown>,
  fileName?: string,
): { kind: WorldForgeEnvelopeKind; matchedBy: 'structure' | 'filename-hint' | 'none' } {
  const hasOwn = (k: string) => Object.hasOwn(data, k);
  const lowerName = (fileName ?? '').trim().toLowerCase();

  // 1. Starter Kit (.wfkit.json): carries bundleVersion + kit-specific fields (or { bundleVersion, kit })
  if (
    hasOwn('bundleVersion') &&
    (Array.isArray(data.modes) ||
      hasOwn('presetRefs') ||
      hasOwn('guideHints') ||
      hasOwn('speedPanelPresets') ||
      hasOwn('kit'))
  ) {
    return { kind: 'starter-kit', matchedBy: 'structure' };
  }
  if (lowerName.endsWith('.wfkit.json') && hasOwn('project')) {
    return { kind: 'starter-kit', matchedBy: 'filename-hint' };
  }

  // 2. Unreal Engine 5 export pack (*-unreal-pack.json or raw PascalCase UE5 ContentPack)
  const settings = isPlainObj(data.exportSettings) ? data.exportSettings : null;
  const innerPack = isPlainObj(data.contentPack) ? data.contentPack : null;
  if (
    (settings && (Object.hasOwn(settings, 'tileSizeCm') || Object.hasOwn(settings, 'blueprintPathPrefix'))) ||
    (innerPack && isPlainObj(innerPack.Meta) && Array.isArray(innerPack.Zones)) ||
    (isPlainObj(data.Meta) && Array.isArray(data.Zones) && !hasOwn('zones'))
  ) {
    return { kind: 'unreal-export-pack', matchedBy: 'structure' };
  }

  // 3. Godot 4 export pack (*-godot-pack.json or raw Godot ContentPack)
  if (
    (settings &&
      (Object.hasOwn(settings, 'entityScenePrefix') ||
        Object.hasOwn(settings, 'transitionScenePrefix') ||
        Object.hasOwn(settings, 'includeWorldTscn'))) ||
    (innerPack &&
      (Object.hasOwn(innerPack, 'worldSceneTscn') ||
        Object.hasOwn(innerPack, 'assetBindingMode') ||
        (isPlainObj(innerPack.entities) && Object.hasOwn(innerPack.entities, 'byZone')))) ||
    hasOwn('worldSceneTscn') ||
    (isPlainObj(data.entities) && Object.hasOwn(data.entities, 'byZone') && Array.isArray(data.zones))
  ) {
    return { kind: 'godot-export-pack', matchedBy: 'structure' };
  }

  // 4. ProjectBundle (.wfproject.json): bundleVersion + project (kit already ruled out)
  if (hasOwn('bundleVersion') && hasOwn('project')) {
    return { kind: 'project-bundle', matchedBy: 'structure' };
  }

  // 5. AI RPG Engine export pack / standalone ContentPack
  if (
    hasOwn('contentPack') ||
    (hasOwn('packMeta') && hasOwn('manifest')) ||
    (Array.isArray(data.entities) && Array.isArray(data.zones) && !hasOwn('entityPlacements'))
  ) {
    return { kind: 'ai-rpg-pack', matchedBy: 'structure' };
  }

  // 5b. Storyboard OS pack (world-forge-pack): carries zones + playerStart + pack bindings without WorldProject map/entityPlacements
  if (
    Array.isArray(data.zones) &&
    isPlainObj(data.playerStart) &&
    !hasOwn('map') &&
    !hasOwn('entityPlacements') &&
    (Array.isArray(data.gates) ||
      Array.isArray(data.encounters) ||
      (typeof data.projectId === 'string' && isPlainObj(data.source)))
  ) {
    return { kind: 'world-forge-pack', matchedBy: 'structure' };
  }

  // Never let an explicit format="world-forge-pack" payload fall through to weak WorldProject zones matching
  if (typeof data.format === 'string' && data.format.trim() === WORLD_FORGE_WIRE_FORMATS.worldForgePack) {
    return { kind: 'unknown', matchedBy: 'none' };
  }

  // 6. Unrecognized bundleVersion envelope without project/kit markers must NOT be misclassified as WorldProject
  if (hasOwn('bundleVersion')) {
    return { kind: 'unknown', matchedBy: 'none' };
  }

  // 7. Require positive WorldProject evidence rather than blindly accepting {} or package.json/tsconfig.json
  if (hasWorldProjectEvidence(data)) {
    return { kind: 'world-project', matchedBy: 'structure' };
  }

  return { kind: 'unknown', matchedBy: 'none' };
}

/**
 * Classify any parsed JSON value across all 6 World Forge wire formats plus
 * `'not-an-object'` and `'unknown'`.
 *
 * Honors explicit `format` tags when present, while cross-checking against
 * structural discriminants so a forged `format` tag cannot bypass kit or
 * one-way export-pack refusal (emitting a non-fatal warning on disagreement).
 */
export function classifyWorldForgeEnvelope(
  data: unknown,
  options?: ClassifyEnvelopeOptions,
): EnvelopeClassification {
  if (!isPlainObj(data)) {
    return { kind: 'not-an-object', matchedBy: 'none', warnings: [] };
  }

  const bundleVersion =
    Object.hasOwn(data, 'bundleVersion') &&
    typeof data.bundleVersion === 'number' &&
    Number.isFinite(data.bundleVersion)
      ? data.bundleVersion
      : undefined;

  const warnings: string[] = [];
  const structural = classifyByStructure(data, options?.fileName);

  const hasDeclaredFormat =
    Object.hasOwn(data, 'format') && typeof data.format === 'string' && data.format.trim().length > 0;
  const declaredFormat = hasDeclaredFormat ? (data.format as string).trim() : undefined;

  if (declaredFormat !== undefined) {
    const taggedKind = Object.hasOwn(FORMAT_TAG_TO_KIND, declaredFormat)
      ? FORMAT_TAG_TO_KIND[declaredFormat]
      : undefined;

    if (!taggedKind) {
      warnings.push(`Unrecognized wire format tag "${declaredFormat}"; falling back to structural classification.`);
      return {
        kind: structural.kind,
        matchedBy: structural.matchedBy,
        declaredFormat,
        ...(bundleVersion !== undefined ? { bundleVersion } : {}),
        warnings,
      };
    }

    if (structural.kind !== 'unknown' && structural.kind !== taggedKind) {
      warnings.push(
        `Declared wire format "${declaredFormat}" disagrees with structural evidence ("${structural.kind}"); trusting structural classification.`,
      );
      return {
        kind: structural.kind,
        matchedBy: structural.matchedBy,
        declaredFormat,
        ...(bundleVersion !== undefined ? { bundleVersion } : {}),
        warnings,
      };
    }

    return {
      kind: taggedKind,
      matchedBy: 'format-tag',
      declaredFormat,
      ...(bundleVersion !== undefined ? { bundleVersion } : {}),
      warnings,
    };
  }

  return {
    kind: structural.kind,
    matchedBy: structural.matchedBy,
    ...(bundleVersion !== undefined ? { bundleVersion } : {}),
    warnings,
  };
}

/** Runtime type guard for raw `WorldProject` wire envelopes. */
export function isWorldProjectEnvelope(data: unknown): data is WorldProject {
  return classifyWorldForgeEnvelope(data).kind === 'world-project';
}

/** Runtime type guard for `.wfproject.json` `ProjectBundle` wire envelopes. */
export function isProjectBundleEnvelope(data: unknown): data is ProjectBundle {
  return classifyWorldForgeEnvelope(data).kind === 'project-bundle';
}

/** Runtime type guard for `.wfkit.json` starter-kit wire envelopes. */
export function isKitBundleEnvelope(data: unknown): data is KitBundleEnvelope {
  return classifyWorldForgeEnvelope(data).kind === 'starter-kit';
}

/** Actionable user-facing guidance message when a boundary receives a non-loadable envelope. */
export function getEnvelopeLoadGuidanceError(kind: WorldForgeEnvelopeKind): string | null {
  switch (kind) {
    case 'not-an-object':
      return 'Expected a JSON object containing a World Forge project or .wfproject.json bundle.';
    case 'starter-kit':
      return 'This file is a Starter Kit (.wfkit.json). Open New \u2192 Starter Kits \u2192 Import Kit to install it.';
    case 'unreal-export-pack':
      return 'Unreal Engine 5 export packs (*-unreal-pack.json) are one-way engine outputs and cannot be reopened in World Forge. Open your original .json or .wfproject.json project file instead.';
    case 'godot-export-pack':
      return 'Godot 4 export packs (*-godot-pack.json) are one-way engine outputs and cannot be reopened in World Forge. Open your original .json or .wfproject.json project file instead.';
    case 'ai-rpg-pack':
      return 'This file is an exported AI RPG Engine pack, not a raw World Forge project. Click Import in the top bar to reconstruct it with a fidelity report.';
    case 'world-forge-pack':
      return 'This file is a Storyboard OS pack (world-forge-pack), not a raw World Forge project. Click Import in the top bar to convert it with a fidelity report.';
    case 'unknown':
      return 'This JSON file does not look like a World Forge project (missing zones, map, or project identity). Open a .json or .wfproject.json World Forge project file instead.';
    default:
      return null;
  }
}

/**
 * Unwrap a `WorldProject` or v1 `.wfproject.json` `ProjectBundle` envelope,
 * refusing `.wfkit.json`, one-way export packs, unsupported `bundleVersion`s,
 * and `{}` / foreign manifests with structured, actionable remediation.
 */
export function unwrapWorldProjectEnvelope(
  data: unknown,
  options?: Omit<UnwrapWorldProjectOptions, 'normalize'> & { normalize?: true },
): UnwrapWorldProjectResult<WorldProject>;
export function unwrapWorldProjectEnvelope(
  data: unknown,
  options: Omit<UnwrapWorldProjectOptions, 'normalize'> & { normalize: false },
): UnwrapWorldProjectResult<UnnormalizedWorldProject>;
export function unwrapWorldProjectEnvelope(
  data: unknown,
  options: UnwrapWorldProjectOptions,
): UnwrapWorldProjectResult<WorldProject | UnnormalizedWorldProject>;
export function unwrapWorldProjectEnvelope(
  data: unknown,
  options?: UnwrapWorldProjectOptions,
): UnwrapWorldProjectResult<WorldProject | UnnormalizedWorldProject> {
  const classification = classifyWorldForgeEnvelope(data, { fileName: options?.fileName });
  const maxVersion = options?.maxBundleVersion ?? PROJECT_BUNDLE_VERSION;
  const shouldNormalize = options?.normalize ?? true;

  if (classification.kind === 'not-an-object' || !isPlainObj(data)) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      envelope: 'not-an-object',
      message: 'Expected a JSON object containing a WorldProject or .wfproject.json ProjectBundle.',
      hint: 'Pass a WorldProject JSON object or a v1 .wfproject.json ProjectBundle.',
    };
  }

  const raw = data;

  if (classification.kind === 'starter-kit') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'starter-kit',
      message: 'Received a Starter Kit (.wfkit.json) bundle envelope instead of a WorldProject.',
      hint: 'Pass the inner ".project" object from the kit, install it via Starter Kits, or provide a WorldProject / v1 .wfproject.json ProjectBundle.',
    };
  }

  if (classification.kind === 'unreal-export-pack') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'unreal-export-pack',
      message: 'Received an Unreal Engine 5 export pack instead of a WorldProject.',
      hint: 'Unreal export packs are one-way outputs; pass your original WorldProject or .wfproject.json file instead.',
    };
  }

  if (classification.kind === 'godot-export-pack') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'godot-export-pack',
      message: 'Received a Godot 4 export pack instead of a WorldProject.',
      hint: 'Godot export packs are one-way outputs; pass your original WorldProject or .wfproject.json file instead.',
    };
  }

  if (classification.kind === 'ai-rpg-pack') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'ai-rpg-pack',
      message: 'Received an AI RPG Engine export pack instead of a WorldProject.',
      hint: 'Pass your original WorldProject or .wfproject.json file, or reconstruct it through the AI RPG importer.',
    };
  }

  if (classification.kind === 'world-forge-pack') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'world-forge-pack',
      message: 'Received a Storyboard OS pack (world-forge-pack) instead of a WorldProject.',
      hint: 'Pass your original WorldProject or .wfproject.json file, or convert the Storyboard OS pack through the World Forge importer.',
    };
  }

  if (classification.kind === 'unknown') {
    if (Object.hasOwn(raw, 'bundleVersion')) {
      return {
        ok: false,
        code: 'UNSUPPORTED_ENVELOPE',
        envelope: 'unknown',
        message: 'Unrecognized World Forge bundle envelope (contains "bundleVersion" without a valid "project" object).',
        hint: `Pass a WorldProject JSON object directly or a valid v1..v${maxVersion} .wfproject.json ProjectBundle ({ bundleVersion: 1, project: { ... } }).`,
      };
    }
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      envelope: 'unknown',
      message: 'JSON object does not match a recognized World Forge project or ProjectBundle format.',
      hint: 'Pass a WorldProject JSON object (with zones, map, or project id+name) or a v1 .wfproject.json ProjectBundle.',
    };
  }

  if (classification.kind === 'project-bundle') {
    const version = raw.bundleVersion;
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > maxVersion
    ) {
      return {
        ok: false,
        code: 'UNSUPPORTED_BUNDLE_VERSION',
        envelope: 'project-bundle',
        message: `Unsupported ProjectBundle version: ${String(version)} (supported: 1..${maxVersion}).`,
        hint: `Pass a v1..v${maxVersion} .wfproject.json ProjectBundle or extract and pass its inner ".project" WorldProject object directly.`,
      };
    }

    if (!isPlainObj(raw.project)) {
      return {
        ok: false,
        code: 'INVALID_PROJECT',
        envelope: 'project-bundle',
        message: 'ProjectBundle envelope is missing a plain-object "project" field.',
        hint: 'Pass a valid .wfproject.json ProjectBundle with an object "project" field, or pass the WorldProject object directly.',
      };
    }

    if (!shouldNormalize) {
      return {
        ok: true,
        envelope: 'project-bundle',
        bundleVersion: version,
        project: toUnnormalizedWorldProject(raw.project),
        warnings: classification.warnings,
      };
    }

    const normalized = normalizeProjectShape(raw.project, { allowBareObject: true });
    if (!normalized) {
      return {
        ok: false,
        code: 'INVALID_PROJECT',
        envelope: 'project-bundle',
        message: 'ProjectBundle inner "project" field is not a loadable WorldProject.',
        hint: 'Ensure the bundle ".project" field is a valid WorldProject object.',
      };
    }

    return {
      ok: true,
      envelope: 'project-bundle',
      bundleVersion: version,
      project: normalized,
      warnings: classification.warnings,
    };
  }

  // classification.kind === 'world-project'
  if (!shouldNormalize) {
    return {
      ok: true,
      envelope: 'world-project',
      project: toUnnormalizedWorldProject(raw),
      warnings: classification.warnings,
    };
  }

  const normalized = normalizeProjectShape(raw, {
    allowBareObject: classification.matchedBy === 'format-tag',
  });
  if (!normalized) {
    return {
      ok: false,
      code: 'INVALID_PROJECT',
      envelope: 'world-project',
      message: 'Input could not be normalized into a valid WorldProject.',
      hint: 'Pass a WorldProject object with zones, map, or id+name identity.',
    };
  }

  return {
    ok: true,
    envelope: 'world-project',
    project: normalized,
    warnings: classification.warnings,
  };
}
