// bundle.ts — Project bundle serialization for portable export/import

import type { WorldProject } from '@world-forge/schema';
import { validateProject, scanDependencies } from '@world-forge/schema';
import { normalizeProjectShape } from '../store/project-store.js';

/** Current project bundle format version. Increment on breaking changes. */
export const PROJECT_BUNDLE_VERSION = 1;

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

/** Portable on-disk format for a World Forge project. */
export interface ProjectBundle {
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

/** Kit provenance + asset pack listing for display. */
export interface DependencyReport {
  kitRef?: { name: string; source?: string };
  assetPacks: Array<{ id: string; label: string }>;
}

/**
 * Serialize a WorldProject into a portable ProjectBundle.
 * Deep-clones the project. Computes summary and dependencies.
 */
export function serializeProject(
  project: WorldProject,
  activeKit?: { name: string; source?: string } | null,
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

  return {
    bundleVersion: PROJECT_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    name: project.name,
    description: project.description,
    version: project.version,
    genre: project.genre,
    mode: project.mode,
    project: JSON.parse(JSON.stringify(project)),
    summary,
    dependencies,
  };
}

/**
 * Parse raw JSON data into a validated ProjectBundle.
 * Returns errors for structural problems, warnings for missing optional fields.
 */
export function parseProjectBundle(data: unknown): ParseProjectResult | ParseProjectError {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Invalid project bundle: not an object' };
  }
  const obj = data as Record<string, unknown>;

  if (typeof obj.bundleVersion !== 'number' || !Number.isFinite(obj.bundleVersion)) {
    return { ok: false, error: 'Invalid project bundle: missing bundleVersion' };
  }
  // F-c138d326: accept older versions (migrate), reject newer than this editor knows.
  if (obj.bundleVersion > PROJECT_BUNDLE_VERSION || obj.bundleVersion < 1) {
    return { ok: false, error: `Unsupported bundle version: ${obj.bundleVersion} (expected <= ${PROJECT_BUNDLE_VERSION})` };
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return { ok: false, error: 'Invalid project bundle: name is required' };
  }
  if (!obj.project || typeof obj.project !== 'object') {
    return { ok: false, error: 'Invalid project bundle: project is required' };
  }

  const warnings: string[] = [];
  if (typeof obj.description !== 'string') warnings.push('Missing description');
  if (typeof obj.mode !== 'string') warnings.push('Missing mode');
  if (typeof obj.version !== 'string') warnings.push('Missing version');
  if (typeof obj.genre !== 'string') warnings.push('Missing genre');

  // F-08fe80b7 / F-c138d326: never return a nested project that omitted arrays.
  const normalized = normalizeProjectShape(obj.project, { allowBareObject: true });
  if (!normalized) {
    return { ok: false, error: 'Invalid project bundle: project is not a loadable WorldProject' };
  }

  // F-dfc0fcf0: sanitize nested summary counts and dependencies strings/arrays
  // so arbitrary objects/arrays (e.g. summary: { zones: {} } or dependencies: { kitName: {} })
  // cannot crash React rendering ("Objects are not valid as a React child").
  const isPlainObj = (v: unknown): v is Record<string, unknown> =>
    Boolean(v && typeof v === 'object' && !Array.isArray(v));
  const countOr = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;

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

  const bundle: ProjectBundle = migrateBundle({
    bundleVersion: obj.bundleVersion,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    name: obj.name as string,
    description: typeof obj.description === 'string' ? obj.description : '',
    version: typeof obj.version === 'string' ? obj.version : '',
    genre: typeof obj.genre === 'string' ? obj.genre : '',
    mode: typeof obj.mode === 'string' ? obj.mode : undefined,
    project: normalized,
    summary,
    dependencies,
  }, obj.bundleVersion);

  return { ok: true, bundle, warnings };
}

/**
 * F-c138d326: versioned bundle migration. v1 is identity today (plus
 * normalizeProjectShape, applied by the caller). Chain future vN→vN+1
 * steps here; always rewrite bundleVersion to PROJECT_BUNDLE_VERSION.
 */
export function migrateBundle(bundle: ProjectBundle, fromVersion: number): ProjectBundle {
  let current = bundle;
  let v = fromVersion;
  while (v < PROJECT_BUNDLE_VERSION) {
    // No breaking migrations yet — v1 identity.
    v += 1;
  }
  return { ...current, bundleVersion: PROJECT_BUNDLE_VERSION };
}

/** Generate a sanitized filename from a project name. */
export function projectFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'project'}.wfproject.json`;
}

/**
 * Full import pipeline: parse JSON → validate project.
 * Returns a ready-to-load project or a parse error.
 */
export function prepareProjectImport(data: unknown): ImportProjectResult | ParseProjectError {
  const parsed = parseProjectBundle(data);
  if (!parsed.ok) return parsed;

  const { bundle, warnings: parseWarnings } = parsed;
  const validation = validateProject(bundle.project);
  // F-6ecd4138: validationErrors was previously hardcoded to `[]` regardless
  // of what validateProject found — real schema-validation failures were
  // silently downgraded into validationWarnings (a cosmetic, non-blocking
  // list shown in ImportModal's preview) with nothing in the return shape
  // signaling a hard failure. Populate it from the SAME validation.errors
  // validationWarnings already derives from, so a caller that (correctly)
  // branches on validationErrors/isValid instead of the warnings list sees
  // the real result. NOTE (cross-domain, out of scope for this fix):
  // ImportModal.tsx (panels/**) only branches on `!res.ok` — which this
  // function always returns `true` for once the bundle envelope itself
  // parses — and never checks `isValid`/`validationErrors` before calling
  // loadProject. Making that a hard block (disable Import, or require an
  // explicit override) requires editing ImportModal.tsx, which is owned by
  // another domain in this wave.
  const validationMessages = validation.valid ? [] : validation.errors.map((e) => `${e.path}: ${e.message}`);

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

/** Extract dependency info from a parsed bundle for display. */
export function extractDependencies(bundle: ProjectBundle): DependencyReport {
  const kitName = typeof bundle.dependencies?.kitName === 'string' && bundle.dependencies.kitName
    ? bundle.dependencies.kitName
    : undefined;
  const kitSource = typeof bundle.dependencies?.kitSource === 'string' && bundle.dependencies.kitSource
    ? bundle.dependencies.kitSource
    : undefined;
  return {
    kitRef: kitName
      ? { name: kitName, source: kitSource }
      : undefined,
    assetPacks: Array.isArray(bundle.project?.assetPacks)
      ? bundle.project.assetPacks
          .filter((p): p is { id: string; label: string; version: string; tags: string[] } =>
            Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.label === 'string'))
          .map((p) => ({ id: p.id, label: p.label }))
      : [],
  };
}
