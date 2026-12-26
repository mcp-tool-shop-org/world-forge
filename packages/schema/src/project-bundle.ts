// project-bundle.ts — Pure ProjectBundle v1 (.wfproject.json) wire codec
//
// Zero runtime dependencies, zero DOM/React/Zustand imports. Shared across
// Studio, world-forge-mcp, headless CLIs, and external consumers.

import type { WorldProject } from './project.js';
import { validateProject } from './validate.js';
import { scanDependencies } from './dependencies.js';
import { normalizeProjectShape } from './project-shape.js';

/** Current project bundle format version. Increment on breaking changes. */
export const PROJECT_BUNDLE_VERSION = 1;

/** Explicit wire format discriminant tag for `.wfproject.json` bundles. */
export const PROJECT_BUNDLE_FORMAT_TAG = 'world-forge/project-bundle' as const;

/** Content counts for quick preview before import. */
export interface ProjectBundleSummary {
  zones: number;
  entities: number;
  items: number;
  dialogues: number;
  districts: number;
  spawns: number;
  connections: number;
  encounters: number;
  assets: number;
  assetPacks: number;
}

/** External references this project expects. */
export interface ProjectBundleDependencies {
  kitName?: string;        // active kit name at export time (display-only)
  kitSource?: string;      // 'local' | 'imported' | 'built-in'
  assetPackIds: string[];  // IDs of embedded asset packs (always present)
  dependencyHealth?: { broken: number; mismatched: number; orphaned: number };
}

/** Portable on-disk format for a World Forge project (`.wfproject.json`). */
export interface ProjectBundle {
  /** Optional explicit wire format discriminant tag. */
  format?: typeof PROJECT_BUNDLE_FORMAT_TAG;
  bundleVersion: number;
  exportedAt: string;
  name: string;
  description: string;
  version: string;
  genre: string;
  mode?: string;
  project: WorldProject;
  summary: ProjectBundleSummary;
  dependencies: ProjectBundleDependencies;
}

/** Options for deterministic or tagged `.wfproject.json` serialization. */
export interface SerializeProjectOptions {
  /** Explicit ISO-8601 timestamp override for deterministic tests/CLIs. */
  exportedAt?: string;
  /** When true, emit explicit `format: 'world-forge/project-bundle'` wire tag. */
  includeFormatTag?: boolean;
}

export interface ParseProjectResult {
  ok: true;
  bundle: ProjectBundle;
  warnings: string[];
}

export interface ParseProjectError {
  ok: false;
  error: string;
}

/** Result of the full import validation pipeline. */
export interface ImportProjectResult {
  ok: true;
  project: WorldProject;
  bundle: ProjectBundle;
  parseWarnings: string[];
  validationWarnings: string[];
  validationErrors: string[];
  isValid: boolean;
}

/** Kit provenance + asset pack listing for display (named to avoid colliding with dependencies.ts DependencyReport). */
export interface ProjectBundleDependencyReport {
  kitRef?: { name: string; source?: string };
  assetPacks: Array<{ id: string; label: string }>;
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function countOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
}

/**
 * Serialize a WorldProject into a portable ProjectBundle.
 * Deep-clones the project. Computes summary and dependency health.
 * Never treats `exportedAt` or filenames as content identity.
 */
export function serializeProject(
  project: WorldProject,
  activeKit?: { name: string; source?: string } | null,
  options?: SerializeProjectOptions,
): ProjectBundle {
  const summary: ProjectBundleSummary = {
    zones: project.zones.length,
    entities: project.entityPlacements.length,
    items: project.itemPlacements.length,
    dialogues: project.dialogues.length,
    districts: project.districts.length,
    spawns: project.spawnPoints.length,
    connections: project.connections.length,
    encounters: project.encounterAnchors.length,
    assets: project.assets.length,
    assetPacks: (project.assetPacks ?? []).length,
  };

  const depReport = scanDependencies(project);
  const dependencies: ProjectBundleDependencies = {
    kitName: activeKit?.name,
    kitSource: activeKit?.source,
    assetPackIds: (project.assetPacks ?? []).map((p) => p.id),
    dependencyHealth: {
      broken: depReport.summary.broken,
      mismatched: depReport.summary.mismatched,
      orphaned: depReport.summary.orphaned,
    },
  };

  const bundle: ProjectBundle = {
    ...(options?.includeFormatTag ? { format: PROJECT_BUNDLE_FORMAT_TAG } : {}),
    bundleVersion: PROJECT_BUNDLE_VERSION,
    exportedAt: options?.exportedAt ?? new Date().toISOString(),
    name: project.name,
    description: project.description,
    version: project.version,
    genre: project.genre,
    mode: project.mode,
    project: JSON.parse(JSON.stringify(project)) as WorldProject,
    summary,
    dependencies,
  };

  return bundle;
}

/**
 * Parse raw JSON data into a validated, sanitized ProjectBundle.
 * Returns errors for structural problems, warnings for missing optional fields.
 */
export function parseProjectBundle(data: unknown): ParseProjectResult | ParseProjectError {
  if (!isPlainObj(data)) {
    return { ok: false, error: 'Invalid project bundle: not an object' };
  }
  const obj = data;

  if (Object.hasOwn(obj, 'format') && obj.format !== undefined) {
    if (obj.format !== PROJECT_BUNDLE_FORMAT_TAG) {
      return {
        ok: false,
        error: `Invalid project bundle: unexpected format "${String(obj.format)}" (expected "${PROJECT_BUNDLE_FORMAT_TAG}")`,
      };
    }
  }

  if (
    typeof obj.bundleVersion !== 'number' ||
    !Number.isFinite(obj.bundleVersion) ||
    !Number.isInteger(obj.bundleVersion)
  ) {
    return { ok: false, error: 'Invalid project bundle: missing bundleVersion' };
  }
  if (obj.bundleVersion > PROJECT_BUNDLE_VERSION || obj.bundleVersion < 1) {
    return {
      ok: false,
      error: `Unsupported bundle version: ${obj.bundleVersion} (expected <= ${PROJECT_BUNDLE_VERSION})`,
    };
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return { ok: false, error: 'Invalid project bundle: name is required' };
  }
  if (!isPlainObj(obj.project)) {
    return { ok: false, error: 'Invalid project bundle: project is required' };
  }

  const warnings: string[] = [];
  if (typeof obj.description !== 'string') warnings.push('Missing description');
  if (typeof obj.mode !== 'string') warnings.push('Missing mode');
  if (typeof obj.version !== 'string') warnings.push('Missing version');
  if (typeof obj.genre !== 'string') warnings.push('Missing genre');

  const normalized = normalizeProjectShape(obj.project, { allowBareObject: true });
  if (!normalized) {
    return { ok: false, error: 'Invalid project bundle: project is not a loadable WorldProject' };
  }

  const rawSummary = isPlainObj(obj.summary) ? obj.summary : null;
  const summary: ProjectBundleSummary = {
    zones: countOr(rawSummary?.zones, normalized.zones.length),
    entities: countOr(rawSummary?.entities, normalized.entityPlacements.length),
    items: countOr(rawSummary?.items, normalized.itemPlacements.length),
    dialogues: countOr(rawSummary?.dialogues, normalized.dialogues.length),
    districts: countOr(rawSummary?.districts, normalized.districts.length),
    spawns: countOr(rawSummary?.spawns, normalized.spawnPoints.length),
    connections: countOr(rawSummary?.connections, normalized.connections.length),
    encounters: countOr(rawSummary?.encounters, normalized.encounterAnchors.length),
    assets: countOr(rawSummary?.assets, normalized.assets.length),
    assetPacks: countOr(rawSummary?.assetPacks, (normalized.assetPacks ?? []).length),
  };

  const rawDeps = isPlainObj(obj.dependencies) ? obj.dependencies : null;
  const rawHealth = isPlainObj(rawDeps?.dependencyHealth) ? rawDeps.dependencyHealth : null;
  const dependencies: ProjectBundleDependencies = {
    kitName: typeof rawDeps?.kitName === 'string' && rawDeps.kitName.trim() ? rawDeps.kitName : undefined,
    kitSource: typeof rawDeps?.kitSource === 'string' && rawDeps.kitSource.trim() ? rawDeps.kitSource : undefined,
    assetPackIds: Array.isArray(rawDeps?.assetPackIds)
      ? rawDeps.assetPackIds.filter((x): x is string => typeof x === 'string')
      : (normalized.assetPacks ?? []).map((p) => p.id),
    ...(rawHealth
      ? {
          dependencyHealth: {
            broken: countOr(rawHealth.broken, 0),
            mismatched: countOr(rawHealth.mismatched, 0),
            orphaned: countOr(rawHealth.orphaned, 0),
          },
        }
      : {}),
  };

  const bundle: ProjectBundle = migrateBundle(
    {
      ...(obj.format === PROJECT_BUNDLE_FORMAT_TAG ? { format: PROJECT_BUNDLE_FORMAT_TAG } : {}),
      bundleVersion: obj.bundleVersion,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      name: obj.name,
      description: typeof obj.description === 'string' ? obj.description : '',
      version: typeof obj.version === 'string' ? obj.version : '',
      genre: typeof obj.genre === 'string' ? obj.genre : '',
      mode: typeof obj.mode === 'string' ? obj.mode : undefined,
      project: normalized,
      summary,
      dependencies,
    },
    obj.bundleVersion,
  );

  return { ok: true, bundle, warnings };
}

/**
 * Versioned bundle migration. v1 is identity today (plus normalizeProjectShape,
 * applied by parseProjectBundle). Chain future vN -> vN+1 steps here; always
 * rewrites `bundleVersion` to `PROJECT_BUNDLE_VERSION`.
 */
export function migrateBundle(bundle: ProjectBundle, fromVersion: number): ProjectBundle {
  const current = bundle;
  let v = fromVersion;
  while (v < PROJECT_BUNDLE_VERSION) {
    v += 1;
  }
  return { ...current, bundleVersion: PROJECT_BUNDLE_VERSION };
}

/** Generate a sanitized `.wfproject.json` filename from a project name. */
export function projectFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'project'}.wfproject.json`;
}

/**
 * Full import pipeline: parse JSON -> validate project.
 * Populates both `validationErrors` and `validationWarnings` from `validateProject`.
 */
export function prepareProjectImport(data: unknown): ImportProjectResult | ParseProjectError {
  const parsed = parseProjectBundle(data);
  if (!parsed.ok) return parsed;

  const { bundle, warnings: parseWarnings } = parsed;
  const validation = validateProject(bundle.project);
  const validationMessages = validation.valid
    ? []
    : validation.errors.map((e) => `${e.path}: ${e.message}`);

  return {
    ok: true,
    project: bundle.project,
    bundle,
    parseWarnings,
    validationWarnings: validationMessages,
    validationErrors: validationMessages,
    isValid: validation.valid,
  };
}

/** Extract kit provenance and embedded asset pack summary from a parsed bundle. */
export function extractDependencies(bundle: ProjectBundle): ProjectBundleDependencyReport {
  const kitName =
    typeof bundle.dependencies?.kitName === 'string' && bundle.dependencies.kitName
      ? bundle.dependencies.kitName
      : undefined;
  const kitSource =
    typeof bundle.dependencies?.kitSource === 'string' && bundle.dependencies.kitSource
      ? bundle.dependencies.kitSource
      : undefined;
  return {
    kitRef: kitName ? { name: kitName, source: kitSource } : undefined,
    assetPacks: Array.isArray(bundle.project?.assetPacks)
      ? bundle.project.assetPacks
          .filter(
            (p): p is { id: string; label: string; version: string; tags: string[] } =>
              Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.label === 'string'),
          )
          .map((p) => ({ id: p.id, label: p.label }))
      : [],
  };
}
