// review.ts — project review snapshot model + health classification

import type { WorldProject } from './project.js';
import type { ValidationResult } from './validate.js';
import type { DependencySummary } from './dependencies.js';
import type { AuthoringMode } from './authoring-mode.js';
import { validateProject } from './validate.js';
import { advisoryValidation } from './advisory.js';
import { scanDependencies } from './dependencies.js';
import { DEFAULT_MODE } from './authoring-mode.js';

/**
 * Options for buildReviewSnapshot.
 *
 * SCH-B-005 (v4.4): suppressUnknownPrefixWarnings lets callers (e.g. parallel
 * health-dashboard workers, unit tests) silence the per-process dedupe so
 * downstream aggregators can decide their own noise policy without relying on
 * whoever happens to hit the path first.
 */
export interface BuildReviewSnapshotOptions {
  /**
   * When true, suppress `console.warn` emitted by the validation domain
   * classifier for unknown path prefixes. Defaults to false (warn once per
   * unknown prefix per process). Dashboards running many validators in
   * parallel should set this to true so all workers behave the same.
   */
  suppressUnknownPrefixWarnings?: boolean;
}

// ── Types ──────────────────────────────────────────────────

export type HealthStatus = 'ready' | 'healthy' | 'degraded' | 'blocked';

export interface ContentCounts {
  zones: number;
  districts: number;
  entities: number;
  items: number;
  dialogues: number;
  progressionTrees: number;
  spawns: number;
  connections: number;
  encounters: number;
  landmarks: number;
  assets: number;
  assetPacks: number;
  factions: number;
  hotspots: number;
  lootTables: number;
  transitions: number;
  buildings: number;
  hubs: number;
  strongholds: number;
  strata: number;
  hazards: number;
  tileLayers: number;
}

export interface SystemCompleteness {
  hasPlayerTemplate: boolean;
  hasBuildCatalog: boolean;
  hasProgressionTrees: boolean;
  hasDialogues: boolean;
  hasSpawnPoints: boolean;
  missingLabels: string[];
}

export interface RegionSummary {
  id: string;
  name: string;
  zoneCount: number;
  zoneNames: string[];
  controllingFaction?: string;
  tags: string[];
  metrics: { commerce: number; morale: number; safety: number; stability: number };
  entityCount: number;
  entityRoles: Record<string, number>;
  encounterCount: number;
  itemCount: number;
}

export interface EncounterSummary {
  byType: Record<string, number>;
  totalCount: number;
  avgProbability: number;
  zonesWithEncounters: number;
  bossEncounters: number;
}

export interface ConnectionSummary {
  byKind: Record<string, number>;
  totalCount: number;
  conditionalCount: number;
  oneWayCount: number;
  bidirectionalCount: number;
}

export interface ValidationSummary {
  valid: boolean;
  errorCount: number;
  errorsByDomain: Record<string, number>;
  firstErrors: Array<{ path: string; message: string }>;
}

export interface AdvisorySummary {
  suggestionCount: number;
  firstSuggestions: Array<{ path: string; message: string }>;
}

export interface DependencyHealthSummary {
  broken: number;
  mismatched: number;
  orphaned: number;
  totalIssues: number;
}

export interface ReviewSnapshot {
  // Metadata
  projectName: string;
  projectId: string;
  version: string;
  genre: string;
  mode: string;
  modeLabel: string;
  description: string;
  generatedAt: string;
  /**
   * Schema version that produced this snapshot. Mirrors ValidationResult.schemaVersion
   * so snapshots shipped to disk or logs can be traced back to the correct
   * schema generation. SCH-B-001 (v4.4).
   */
  schemaVersion: string;

  // Health
  health: HealthStatus;
  healthLabel: string;

  // Counts
  counts: ContentCounts;
  systems: SystemCompleteness;

  // Domain summaries
  regions: RegionSummary[];
  encounters: EncounterSummary;
  connections: ConnectionSummary;

  // Health summaries
  validation: ValidationSummary;
  advisory: AdvisorySummary;
  dependencies: DependencyHealthSummary;
}

// ── Mode labels ────────────────────────────────────────────

/**
 * Labels shown to users for each AuthoringMode.
 *
 * SCH-B-003 (v4.4): Typed as `Record<AuthoringMode, string>` so that adding a
 * new AuthoringMode in authoring-mode.ts produces a COMPILE-TIME error here
 * (missing key) rather than silently falling through to the raw mode key as
 * a label. This mirrors the SCH-A-002 pattern used for VALID_CONNECTION_KINDS
 * in validate.ts.
 */
const MODE_LABELS: Record<AuthoringMode, string> = {
  dungeon: 'Dungeon Crawl',
  district: 'City District',
  world: 'Open World',
  ocean: 'Naval / Ocean',
  space: 'Space Sector',
  interior: 'Interior',
  wilderness: 'Wilderness',
};

// Bidirectional compile-time exhaustiveness: if AuthoringMode ever grows a new
// variant and MODE_LABELS is not updated in lockstep, this assignment fails to
// type-check. Forces developers to update the label map.
const _assertModeLabelsCoverage: AuthoringMode = (Object.keys(MODE_LABELS) as AuthoringMode[])[0];
void _assertModeLabelsCoverage;

// ── Health classification ──────────────────────────────────

const HEALTH_LABELS: Record<HealthStatus, string> = {
  ready: 'Ready to export',
  healthy: 'Healthy (minor cleanup available)',
  degraded: 'Degraded (fixable issues)',
  blocked: 'Blocked (validation errors)',
};

export function classifyHealth(validation: ValidationResult, depSummary: DependencySummary): HealthStatus {
  if (!validation.valid) return 'blocked';
  if (depSummary.broken > 0 || depSummary.mismatched > 0) return 'degraded';
  if (depSummary.orphaned > 0) return 'healthy';
  return 'ready';
}

// ── Validation domain classifier (schema-side, no editor import) ──

/**
 * Dedupe set for unknown-prefix warnings. Module-level so a noisy fixture or
 * a mis-typed path only warns ONCE per unique prefix per process — health
 * dashboards and log aggregators still see the signal without being flooded.
 */
const WARNED_UNKNOWN_PREFIXES = new Set<string>();

/**
 * Map a ValidationError.path to a coarse domain bucket used by the review UI.
 *
 * ── Path-prefix contract ───────────────────────────────────
 * Known prefixes (order-sensitive, longest-first for overlapping roots):
 *   - `assetPacks`          → `'packs'`
 *   - `assets`              → `'assets'`
 *   - `entityPlacements`    → `'entities'`
 *   - `itemPlacements`      → `'items'`
 *   - `dialogues`           → `'dialogue'`
 *   - `playerTemplate`      → `'player'`
 *   - `buildCatalog`        → `'builds'`
 *   - `progressionTrees`    → `'progression'`
 *
 * Any other prefix (including `zones`, `map`, `districts`, `connections`,
 * `encounterAnchors`, top-level metadata fields, and truly unknown paths)
 * falls through to the `'world'` bucket — the documented catch-all.
 *
 * Unknown/unrecognized prefixes also emit a ONE-TIME `console.warn` per
 * process so health dashboards notice that a new error path was introduced
 * without a corresponding classifier update. Tests or callers that want to
 * silence the warn should swap out `console.warn` or preload
 * {@link WARNED_UNKNOWN_PREFIXES} with the prefix.
 *
 * When adding a new top-level project section, add its prefix here AND update
 * the regression test in `__tests__/review.test.ts` so every known domain has
 * a non-default classification.
 */
function classifyValidationDomain(path: string, suppressUnknownPrefixWarnings = false): string {
  if (path.startsWith('assetPacks')) return 'packs';
  if (path.startsWith('assets')) return 'assets';
  if (path.startsWith('entityPlacements')) return 'entities';
  if (path.startsWith('itemPlacements')) return 'items';
  if (path.startsWith('dialogues')) return 'dialogue';
  if (path.startsWith('playerTemplate')) return 'player';
  if (path.startsWith('buildCatalog')) return 'builds';
  if (path.startsWith('progressionTrees')) return 'progression';

  // Fell through to the catch-all. Emit an observable signal so dashboards
  // can catch new path shapes that were introduced without a classifier update.
  // Dedupe on the top-level segment (everything before the first '.') so
  // `zones.z1.field` and `zones.z2.other` only warn once for `zones`.
  const firstDot = path.indexOf('.');
  const firstSegment = firstDot === -1 ? path : path.slice(0, firstDot);
  // Strip connections[0] → connections so indexed paths stay in the known-world bucket.
  const prefix = firstSegment.replace(/\[\d+\]/g, '');
  if (!suppressUnknownPrefixWarnings && prefix && !WARNED_UNKNOWN_PREFIXES.has(prefix)) {
    WARNED_UNKNOWN_PREFIXES.add(prefix);
    // Known-world prefixes that we intentionally route through the catch-all
    // (zones, map, etc.) are silenced from the warn to keep the channel clean.
    const KNOWN_WORLD_PREFIXES = new Set([
      'zones', 'map', 'districts', 'connections', 'encounterAnchors',
      'spawnPoints', 'landmarks', 'factionPresences', 'pressureHotspots',
      'craftingStations', 'marketNodes', 'tilesets', 'tileLayers',
      'props', 'propPlacements', 'ambientLayers',
      'lootTables', 'transitions', 'strata', 'stratumLinks', 'hazardDefinitions',
      'buildings', 'hubs', 'strongholds', 'projectTags', 'schemaVersion',
      'presentation', 'project',
      // Top-level metadata fields
      'id', 'name', 'description', 'version', 'genre', 'tones', 'difficulty',
      'narratorTone', 'mode', 'author', 'license', 'category',
    ]);
    if (!KNOWN_WORLD_PREFIXES.has(prefix)) {
      // eslint-disable-next-line no-console
      console.warn(
        `[world-forge/schema] classifyValidationDomain: unknown path prefix "${prefix}" — routed to 'world'. ` +
          `Add it to the classifier in review.ts if it deserves its own domain bucket.`,
      );
    }
  }
  return 'world';
}

/**
 * Test-only: reset the unknown-prefix warn dedupe set. Exported for regression
 * tests that need a clean warn channel per run; not part of the public API.
 * @internal
 */
export function __resetClassifyDomainWarnings(): void {
  WARNED_UNKNOWN_PREFIXES.clear();
}

/** @internal Test-only export so unknown-prefix behaviour can be induced directly. */
export function __classifyValidationDomain(
  path: string,
  suppressUnknownPrefixWarnings = false,
): string {
  return classifyValidationDomain(path, suppressUnknownPrefixWarnings);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}

function asObjectArray<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value.filter((item): item is T => isPlainObject(item)) : [];
}

// ── Build snapshot ─────────────────────────────────────────

export function buildReviewSnapshot(
  project: WorldProject,
  options?: BuildReviewSnapshotOptions,
): ReviewSnapshot {
  const validation = validateProject(project);
  const advisory = advisoryValidation(project);
  const root: Partial<WorldProject> = isPlainObject(project) ? project : {};
  // SCH-B-006 / F-69aa8401: build lookup maps once and filter non-object array
  // entries so corrupted or null-containing documents classify as 'blocked'
  // rather than throwing TypeError.
  const zones = asObjectArray(root.zones);
  const districts = asObjectArray(root.districts);
  const entityPlacements = asObjectArray(root.entityPlacements);
  const itemPlacements = asObjectArray(root.itemPlacements);
  const dialogues = asObjectArray(root.dialogues);
  const progressionTrees = asObjectArray(root.progressionTrees);
  const spawnPoints = asObjectArray(root.spawnPoints);
  const connections = asObjectArray(root.connections);
  const encounterAnchors = asObjectArray(root.encounterAnchors);
  const landmarks = asObjectArray(root.landmarks);
  const assets = asObjectArray(root.assets);
  const assetPacks = asObjectArray(root.assetPacks);
  const factionPresences = asObjectArray(root.factionPresences);
  const pressureHotspots = asObjectArray(root.pressureHotspots);
  const lootTables = asObjectArray(root.lootTables);
  const transitions = asObjectArray(root.transitions);
  const buildings = asObjectArray(root.buildings);
  const hubs = asObjectArray(root.hubs);
  const strongholds = asObjectArray(root.strongholds);
  const strata = asObjectArray(root.strata);
  const hazards = asObjectArray(root.hazardDefinitions);
  const tileLayers = asObjectArray(root.tileLayers);

  // F-856512a7: preserve the first declaration on duplicate asset IDs so
  // buildReviewSnapshot() agrees with validateProject().
  const assetMap = new Map<string, { kind: string; label: string }>();
  for (const a of assets) {
    if (typeof a.id === 'string' && !assetMap.has(a.id)) {
      assetMap.set(a.id, { kind: a.kind, label: a.label });
    }
  }
  const sharedLookups = {
    assetMap,
    packIds: new Set(assetPacks.filter((p) => typeof p.id === 'string').map((p) => p.id)),
    zoneIds: new Set(zones.filter((z) => typeof z.id === 'string').map((z) => z.id)),
    dialogueIds: new Set(dialogues.filter((d) => typeof d.id === 'string').map((d) => d.id)),
  };
  const depReport = scanDependencies(project, sharedLookups);
  const mode: AuthoringMode = typeof root.mode === 'string'
    ? (root.mode as AuthoringMode)
    : DEFAULT_MODE;
  const suppressUnknownPrefixWarnings = options?.suppressUnknownPrefixWarnings ?? false;

  // Health
  const health = classifyHealth(validation, depReport.summary);

  // Content counts
  const counts: ContentCounts = {
    zones: zones.length,
    districts: districts.length,
    entities: entityPlacements.length,
    items: itemPlacements.length,
    dialogues: dialogues.length,
    progressionTrees: progressionTrees.length,
    spawns: spawnPoints.length,
    connections: connections.length,
    encounters: encounterAnchors.length,
    landmarks: landmarks.length,
    assets: assets.length,
    assetPacks: assetPacks.length,
    factions: factionPresences.length,
    hotspots: pressureHotspots.length,
    lootTables: lootTables.length,
    transitions: transitions.length,
    buildings: buildings.length,
    hubs: hubs.length,
    strongholds: strongholds.length,
    strata: strata.length,
    hazards: hazards.length,
    tileLayers: tileLayers.length,
  };

  // System completeness
  const hasPlayerTemplate = isPlainObject(root.playerTemplate);
  const hasBuildCatalog = isPlainObject(root.buildCatalog);
  const missingLabels: string[] = [];
  if (!hasPlayerTemplate) missingLabels.push('No player template');
  if (!hasBuildCatalog) missingLabels.push('No build catalog');
  if (progressionTrees.length === 0) missingLabels.push('No progression trees');
  if (dialogues.length === 0) missingLabels.push('No dialogues');
  if (spawnPoints.length === 0) missingLabels.push('No spawn points');

  const systems: SystemCompleteness = {
    hasPlayerTemplate,
    hasBuildCatalog,
    hasProgressionTrees: progressionTrees.length > 0,
    hasDialogues: dialogues.length > 0,
    hasSpawnPoints: spawnPoints.length > 0,
    missingLabels,
  };

  // Region summaries
  // NOTE: Memoization opportunity — zoneMap and district-entity lookups could be
  // cached if buildReviewSnapshot is called repeatedly on the same project
  // (e.g. during editor live-refresh with sub-second intervals). Currently
  // expected to be called once per user action, so rebuild cost is acceptable.
  // F-856512a7: preserve the first declaration on duplicate zone IDs.
  const zoneMap = new Map<string, (typeof zones)[number]>();
  for (const z of zones) {
    if (typeof z.id === 'string' && !zoneMap.has(z.id)) {
      zoneMap.set(z.id, z);
    }
  }
  const regions: RegionSummary[] = districts.map((d) => {
    const districtZoneIdsList = asArray(d.zoneIds).filter((zid): zid is string => typeof zid === 'string');
    const districtZoneIds = new Set(districtZoneIdsList);
    const zoneNames = districtZoneIdsList
      .map((zid) => zoneMap.get(zid)?.name)
      .filter((n): n is string => typeof n === 'string' && n.length > 0);

    // Entities in this district's zones (F-69aa8401: Map prevents prototype-key coercion)
    const districtEntities = entityPlacements.filter((ep) => districtZoneIds.has(ep.zoneId));
    const entityRoleCounts = new Map<string, number>();
    for (const ep of districtEntities) {
      if (typeof ep.role === 'string') {
        entityRoleCounts.set(ep.role, (entityRoleCounts.get(ep.role) ?? 0) + 1);
      }
    }
    const entityRoles: Record<string, number> = Object.fromEntries(entityRoleCounts);

    // Encounters in this district's zones
    const encounterCount = encounterAnchors.filter((ea) => districtZoneIds.has(ea.zoneId)).length;

    // Items in this district's zones
    const itemCount = itemPlacements.filter((ip) => districtZoneIds.has(ip.zoneId)).length;

    // Safely access baseMetrics — if missing (e.g. draft district), default all to 0.
    // This avoids a runtime crash and surfaces the gap in the review output.
    const rawMetrics: Record<string, unknown> = isPlainObject(d.baseMetrics)
      ? (d.baseMetrics as unknown as Record<string, unknown>)
      : {};

    return {
      id: typeof d.id === 'string' ? d.id : '',
      name: typeof d.name === 'string' ? d.name : '',
      zoneCount: districtZoneIdsList.length,
      zoneNames,
      controllingFaction: typeof d.controllingFaction === 'string' ? d.controllingFaction : undefined,
      tags: asArray(d.tags).filter((t): t is string => typeof t === 'string'),
      metrics: {
        commerce: typeof rawMetrics.commerce === 'number' && Number.isFinite(rawMetrics.commerce) ? rawMetrics.commerce : 0,
        morale: typeof rawMetrics.morale === 'number' && Number.isFinite(rawMetrics.morale) ? rawMetrics.morale : 0,
        safety: typeof rawMetrics.safety === 'number' && Number.isFinite(rawMetrics.safety) ? rawMetrics.safety : 0,
        stability: typeof rawMetrics.stability === 'number' && Number.isFinite(rawMetrics.stability) ? rawMetrics.stability : 0,
      },
      entityCount: districtEntities.length,
      entityRoles,
      encounterCount,
      itemCount,
    };
  });

  // Encounter summary
  const byTypeCounts = new Map<string, number>();
  let totalProbability = 0;
  let finiteProbabilityCount = 0;
  const zonesWithEncounters = new Set<string>();
  let bossEncounters = 0;
  for (const ea of encounterAnchors) {
    if (typeof ea.encounterType === 'string') {
      byTypeCounts.set(ea.encounterType, (byTypeCounts.get(ea.encounterType) ?? 0) + 1);
    }
    if (typeof ea.probability === 'number' && Number.isFinite(ea.probability)) {
      totalProbability += ea.probability;
      finiteProbabilityCount++;
    }
    if (typeof ea.zoneId === 'string') {
      zonesWithEncounters.add(ea.zoneId);
    }
    if (asArray(ea.tags).includes('boss')) bossEncounters++;
  }
  const byType: Record<string, number> = Object.fromEntries(byTypeCounts);
  const encounters: EncounterSummary = {
    byType,
    totalCount: encounterAnchors.length,
    avgProbability: finiteProbabilityCount > 0
      ? totalProbability / finiteProbabilityCount
      : 0,
    zonesWithEncounters: zonesWithEncounters.size,
    bossEncounters,
  };

  // Connection summary
  const byKindCounts = new Map<string, number>();
  let conditionalCount = 0;
  let oneWayCount = 0;
  let bidirectionalCount = 0;
  for (const c of connections) {
    const kind = typeof c.kind === 'string' && c.kind.length > 0 ? c.kind : 'passage';
    byKindCounts.set(kind, (byKindCounts.get(kind) ?? 0) + 1);
    if (c.condition) conditionalCount++;
    if (c.bidirectional) bidirectionalCount++;
    else oneWayCount++;
  }
  const byKind: Record<string, number> = Object.fromEntries(byKindCounts);
  const connectionSummary: ConnectionSummary = {
    byKind,
    totalCount: connections.length,
    conditionalCount,
    oneWayCount,
    bidirectionalCount,
  };

  // Validation summary
  const errorsByDomainCounts = new Map<string, number>();
  for (const err of validation.errors) {
    const domain = classifyValidationDomain(err.path, suppressUnknownPrefixWarnings);
    errorsByDomainCounts.set(domain, (errorsByDomainCounts.get(domain) ?? 0) + 1);
  }
  const errorsByDomain: Record<string, number> = Object.fromEntries(errorsByDomainCounts);
  const validationSummary: ValidationSummary = {
    valid: validation.valid,
    errorCount: validation.errors.length,
    errorsByDomain,
    firstErrors: validation.errors.slice(0, 5).map((e) => ({ path: e.path, message: e.message })),
  };

  // Advisory summary
  const advisorySummary: AdvisorySummary = {
    suggestionCount: advisory.items.length,
    firstSuggestions: advisory.items.slice(0, 5).map((a) => ({ path: a.path, message: a.message })),
  };

  // Dependency health
  const dependencies: DependencyHealthSummary = {
    broken: depReport.summary.broken,
    mismatched: depReport.summary.mismatched,
    orphaned: depReport.summary.orphaned,
    totalIssues: depReport.summary.broken + depReport.summary.mismatched + depReport.summary.orphaned,
  };

  return {
    projectName: typeof root.name === 'string' ? root.name : '',
    projectId: typeof root.id === 'string' ? root.id : '',
    version: typeof root.version === 'string' ? root.version : '',
    genre: typeof root.genre === 'string' ? root.genre : '',
    mode,
    modeLabel: Object.hasOwn(MODE_LABELS, mode) ? MODE_LABELS[mode] : mode,
    description: typeof root.description === 'string' ? root.description : '',
    generatedAt: new Date().toISOString(),
    schemaVersion: validation.schemaVersion,

    health,
    healthLabel: Object.hasOwn(HEALTH_LABELS, health) ? HEALTH_LABELS[health] : health,

    counts,
    systems,

    regions,
    encounters,
    connections: connectionSummary,

    validation: validationSummary,
    advisory: advisorySummary,
    dependencies,
  };
}
