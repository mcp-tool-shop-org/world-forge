// dependencies.ts — project dependency graph scanner

import type { WorldProject } from './project.js';
import { safeDisplay } from './safe-display.js';

/** Status of a dependency edge. */
export type DepStatus = 'ok' | 'broken' | 'mismatched' | 'orphaned' | 'informational';

/** Domain classification for a dependency edge. */
export type DepDomain =
  | 'zone-asset'
  | 'entity-asset'
  | 'item-asset'
  | 'landmark-asset'
  | 'asset-pack'
  | 'zone-ref'
  | 'dialogue-ref'
  | 'orphan-asset'
  | 'orphan-pack'
  | 'kit-provenance';

/** A single edge in the project's dependency graph. */
export interface DependencyEdge {
  domain: DepDomain;
  status: DepStatus;
  sourceType: string;
  sourceId: string;
  sourceLabel?: string;
  fieldName?: string;
  targetType?: string;
  targetId?: string;
  expectedKind?: string;
  actualKind?: string;
  message: string;
}

/** Aggregated counts by status. */
export interface DependencySummary {
  total: number;
  ok: number;
  broken: number;
  mismatched: number;
  orphaned: number;
  informational: number;
}

/** Full dependency scan result. */
export interface DependencyReport {
  edges: DependencyEdge[];
  summary: DependencySummary;
  byDomain: Record<string, DependencySummary>;
}

function emptySummary(): DependencySummary {
  return { total: 0, ok: 0, broken: 0, mismatched: 0, orphaned: 0, informational: 0 };
}

function addToSummary(summary: DependencySummary, status: DepStatus): void {
  summary.total++;
  summary[status]++;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asObjectArray<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value.filter((item): item is T => isPlainObject(item)) : [];
}

/** Return trimmed label/name when non-empty, otherwise fall back to trimmed id so draft records stay identifiable. */
function displayLabel(label: unknown, fallbackId: unknown): string {
  if (typeof label === 'string' && label.trim().length > 0) {
    return label.trim();
  }
  if (typeof fallbackId === 'string' && fallbackId.trim().length > 0) {
    return fallbackId.trim();
  }
  return '(unnamed)';
}

/**
 * Collect all asset IDs referenced by zones, entities, items, and landmarks.
 *
 * MAINTENANCE NOTE: When adding new entity types with asset refs, add extraction
 * here. This is the single source of truth for "which assets are in use" —
 * both orphan detection and future cleanup tools depend on it.
 */
function collectReferencedAssetIds(project: WorldProject): Set<string> {
  const ids = new Set<string>();
  const addRef = (value: unknown) => {
    if (typeof value === 'string' && value.length > 0) ids.add(value);
  };
  for (const z of asObjectArray(project.zones)) {
    addRef(z.backgroundId);
    addRef(z.tilesetId);
    // 2.5D (v4.2.0): skyline + parallax assetRefs also count as valid references.
    // Mirrors the orphan check in validate.ts — without this, authored 2.5D assets
    // get false-flagged as orphans even though parallax/skyline layers use them.
    addRef(z.skylineRef);
    addRef(z.skyAtmosphereRef);
    for (const layer of asObjectArray(z.parallaxLayers)) {
      addRef(layer.assetRef);
    }
  }
  for (const ep of asObjectArray(project.entityPlacements)) {
    addRef(ep.portraitId);
    addRef(ep.spriteId);
  }
  for (const ip of asObjectArray(project.itemPlacements)) {
    addRef(ip.iconId);
  }
  for (const lm of asObjectArray(project.landmarks)) {
    addRef(lm.iconId);
  }
  return ids;
}

/**
 * Pre-built lookup maps that callers can pass to {@link scanDependencies} to
 * skip the per-call rebuild cost. All maps are optional; any omitted ones are
 * rebuilt from the project. Callers that invoke multiple validators against
 * the same project (e.g. buildReviewSnapshot → validate + advisory + scan)
 * can build these once and share.
 *
 * SCH-B-006 (v4.4): Editor live-refresh was rebuilding the same four lookups
 * on every keystroke via buildReviewSnapshot. Sharing pre-built maps cuts
 * allocation churn without invalidating callers that don't opt in.
 */
export interface ScanDependenciesLookups {
  /** id → { kind, label } for each asset in project.assets. */
  assetMap?: Map<string, { kind: string; label: string }>;
  /** Set of asset-pack ids. */
  packIds?: Set<string>;
  /** Set of zone ids. */
  zoneIds?: Set<string>;
  /** Set of dialogue ids. */
  dialogueIds?: Set<string>;
}

/**
 * Scan the full reference graph of a WorldProject and classify every edge.
 *
 * Asset refs are checked for existence and kind match.
 * Structural refs (zones, dialogues, packs) are checked for existence.
 * Orphan detection finds assets/packs not referenced by anything.
 *
 * NOTE: For verbose/debug output, callers can inspect the returned edges array
 * directly — each edge includes domain, status, and a human-readable message.
 * A future enhancement could add an optional `verbose` flag to emit additional
 * diagnostic detail (e.g. timing, ref counts per domain).
 *
 * @param prebuilt optional pre-built lookup maps to reuse. When omitted they
 *                 are rebuilt from project — matches the legacy behaviour.
 */
export function scanDependencies(
  project: WorldProject,
  prebuilt?: ScanDependenciesLookups,
): DependencyReport {
  if (!isPlainObject(project)) {
    return { edges: [], summary: emptySummary(), byDomain: {} };
  }
  const edges: DependencyEdge[] = [];

  const zones = asObjectArray(project.zones);
  const assets = asObjectArray(project.assets);
  const assetPacks = asObjectArray(project.assetPacks);
  const dialogues = asObjectArray(project.dialogues);
  const entityPlacements = asObjectArray(project.entityPlacements);
  const itemPlacements = asObjectArray(project.itemPlacements);
  const landmarks = asObjectArray(project.landmarks);
  const connections = asObjectArray(project.connections);
  const districts = asObjectArray(project.districts);
  const spawnPoints = asObjectArray(project.spawnPoints);
  const encounterAnchors = asObjectArray(project.encounterAnchors);
  const craftingStations = asObjectArray(project.craftingStations);
  const marketNodes = asObjectArray(project.marketNodes);
  const buildings = asObjectArray(project.buildings);
  const hubs = asObjectArray(project.hubs);
  const strongholds = asObjectArray(project.strongholds);
  const transitions = asObjectArray(project.transitions);
  const propPlacements = asObjectArray(project.propPlacements);
  const pressureHotspots = asObjectArray(project.pressureHotspots);
  const factionPresences = asObjectArray(project.factionPresences);
  const ambientLayers = asObjectArray(project.ambientLayers);
  const stratumLinks = asObjectArray(project.stratumLinks);

  // Build lookup maps (or reuse prebuilt ones from the caller).
  // SCH-B-006: callers like buildReviewSnapshot that also run validateProject
  // and advisoryValidation against the same project can share these to avoid
  // rebuilding four maps per validator pass.
  // F-8a5928ce: preserve the first declaration on duplicate asset IDs so
  // scanDependencies() agrees with validateProject().
  let assetMap: Map<string, { kind: string; label: string }>;
  if (prebuilt?.assetMap) {
    assetMap = prebuilt.assetMap;
  } else {
    assetMap = new Map();
    for (const a of assets) {
      if (typeof a.id === 'string' && !assetMap.has(a.id)) {
        assetMap.set(a.id, { kind: a.kind, label: a.label });
      }
    }
  }

  const packIds = prebuilt?.packIds ?? new Set(assetPacks.filter((p) => typeof p.id === 'string').map((p) => p.id));
  const zoneIds = prebuilt?.zoneIds ?? new Set(zones.filter((z) => typeof z.id === 'string').map((z) => z.id));
  const dialogueIds = prebuilt?.dialogueIds ?? new Set(dialogues.filter((d) => typeof d.id === 'string').map((d) => d.id));

  // Helper: check an asset ref field.
  // When refId is null/undefined, the ref is optional and unset — this is not an error.
  // Optional asset refs include: zone.backgroundId, zone.tilesetId, entity.portraitId,
  // entity.spriteId, item.iconId, landmark.iconId. They become required only when
  // the project is ready for visual export.
  function checkAssetRef(
    domain: DepDomain,
    sourceType: string,
    sourceId: unknown,
    sourceLabel: unknown,
    fieldName: string,
    refId: unknown,
    expectedKind: string,
  ) {
    // Optional ref — null/undefined/non-string means "not yet assigned" or malformed (validated in validateProject)
    if (typeof refId !== 'string' || !refId) return;
    const safeSourceId = safeDisplay(sourceId);
    const safeSourceLabel = typeof sourceLabel === 'string' ? sourceLabel : undefined;
    const src = displayLabel(sourceLabel, sourceId);
    const asset = assetMap.get(refId);
    if (!asset) {
      edges.push({
        domain, status: 'broken', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind,
        message: `${sourceType} "${src}" ${fieldName} references nonexistent asset "${refId}" (expected a "${expectedKind}" asset in assets[])`,
      });
    } else if (asset.kind !== expectedKind) {
      const actualKind = safeDisplay(asset.kind);
      edges.push({
        domain, status: 'mismatched', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind, actualKind,
        message: `${sourceType} "${src}" ${fieldName} references asset "${refId}" of kind "${actualKind}", expected "${expectedKind}"`,
      });
    } else {
      edges.push({
        domain, status: 'ok', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind, actualKind: asset.kind,
        message: `${sourceType} "${src}" ${fieldName} → asset "${displayLabel(asset.label, refId)}"`,
      });
    }
  }

  function checkAssetRefAnyKind(
    domain: DepDomain,
    sourceType: string,
    sourceId: unknown,
    sourceLabel: unknown,
    fieldName: string,
    refId: unknown,
    expectedKinds: readonly string[],
  ) {
    if (typeof refId !== 'string' || !refId) return;
    const safeSourceId = safeDisplay(sourceId);
    const safeSourceLabel = typeof sourceLabel === 'string' ? sourceLabel : undefined;
    const src = displayLabel(sourceLabel, sourceId);
    const expectedKind = expectedKinds.join('|');
    const asset = assetMap.get(refId);
    if (!asset) {
      edges.push({
        domain, status: 'broken', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind,
        message: `${sourceType} "${src}" ${fieldName} references nonexistent asset "${refId}" (expected a "${expectedKind}" asset in assets[])`,
      });
    } else if (!expectedKinds.includes(asset.kind)) {
      const actualKind = safeDisplay(asset.kind);
      edges.push({
        domain, status: 'mismatched', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind, actualKind,
        message: `${sourceType} "${src}" ${fieldName} references asset "${refId}" of kind "${actualKind}", expected ${expectedKind}`,
      });
    } else {
      edges.push({
        domain, status: 'ok', sourceType, sourceId: safeSourceId, sourceLabel: safeSourceLabel, fieldName,
        targetType: 'asset', targetId: refId, expectedKind, actualKind: asset.kind,
        message: `${sourceType} "${src}" ${fieldName} → asset "${displayLabel(asset.label, refId)}"`,
      });
    }
  }

  function emitZoneRef(
    sourceType: string,
    sourceId: unknown,
    sourceLabel: unknown,
    fieldName: string,
    zoneId: unknown,
  ) {
    if (!zoneId || typeof zoneId !== 'string') return;
    if (zoneIds.has(zoneId)) return;
    edges.push({
      domain: 'zone-ref', status: 'broken',
      sourceType,
      sourceId: safeDisplay(sourceId),
      sourceLabel: typeof sourceLabel === 'string' ? sourceLabel : undefined,
      fieldName,
      targetType: 'zone', targetId: zoneId,
      message: `${sourceType} "${displayLabel(sourceLabel, sourceId)}" ${fieldName} references nonexistent zone "${zoneId}"`,
    });
  }

  // --- Zone asset refs ---
  for (const z of zones) {
    checkAssetRef('zone-asset', 'zone', z.id, z.name, 'backgroundId', z.backgroundId, 'background');
    checkAssetRef('zone-asset', 'zone', z.id, z.name, 'tilesetId', z.tilesetId, 'tileset');
    checkAssetRef('zone-asset', 'zone', z.id, z.name, 'skylineRef', z.skylineRef, 'background');
    checkAssetRef('zone-asset', 'zone', z.id, z.name, 'skyAtmosphereRef', z.skyAtmosphereRef, 'background');
    for (const layer of asObjectArray(z.parallaxLayers)) {
      checkAssetRefAnyKind(
        'zone-asset', 'zone', z.id, z.name,
        'parallaxLayers.assetRef', layer.assetRef, ['background', 'sprite'],
      );
    }
  }

  // --- Entity asset refs ---
  for (const ep of entityPlacements) {
    checkAssetRef('entity-asset', 'entityPlacement', ep.entityId, ep.name, 'portraitId', ep.portraitId, 'portrait');
    checkAssetRef('entity-asset', 'entityPlacement', ep.entityId, ep.name, 'spriteId', ep.spriteId, 'sprite');
  }

  // --- Item asset refs ---
  for (const ip of itemPlacements) {
    checkAssetRef('item-asset', 'itemPlacement', ip.itemId, ip.name, 'iconId', ip.iconId, 'icon');
  }

  // --- Landmark asset refs ---
  for (const lm of landmarks) {
    checkAssetRef('landmark-asset', 'landmark', lm.id, lm.name, 'iconId', lm.iconId, 'icon');
  }

  // --- Asset → pack refs ---
  for (const a of assets) {
    if (typeof a.packId !== 'string' || !a.packId) continue;
    const assetId = safeDisplay(a.id);
    const assetLabel = typeof a.label === 'string' ? a.label : undefined;
    const assetName = displayLabel(a.label, a.id);
    if (!packIds.has(a.packId)) {
      edges.push({
        domain: 'asset-pack', status: 'broken',
        sourceType: 'asset', sourceId: assetId, sourceLabel: assetLabel,
        fieldName: 'packId', targetType: 'assetPack', targetId: a.packId,
        message: `Asset "${assetName}" packId references nonexistent pack "${a.packId}" (add "${a.packId}" to assetPacks[] or clear assets[].packId)`,
      });
    } else {
      edges.push({
        domain: 'asset-pack', status: 'ok',
        sourceType: 'asset', sourceId: assetId, sourceLabel: assetLabel,
        fieldName: 'packId', targetType: 'assetPack', targetId: a.packId,
        message: `Asset "${assetName}" → pack "${a.packId}"`,
      });
    }
  }

  // --- Connection zone refs ---
  for (const c of connections) {
    const fromStr = safeDisplay(c.fromZoneId);
    const toStr = safeDisplay(c.toZoneId);
    const label = displayLabel(c.label, `${fromStr} → ${toStr}`);
    if (typeof c.fromZoneId === 'string' && !zoneIds.has(c.fromZoneId)) {
      edges.push({
        domain: 'zone-ref', status: 'broken',
        sourceType: 'connection', sourceId: `${fromStr}-${toStr}`, sourceLabel: label,
        fieldName: 'fromZoneId', targetType: 'zone', targetId: c.fromZoneId,
        message: `Connection "${label}" fromZoneId references nonexistent zone "${fromStr}"`,
      });
    }
    if (typeof c.toZoneId === 'string' && !zoneIds.has(c.toZoneId)) {
      edges.push({
        domain: 'zone-ref', status: 'broken',
        sourceType: 'connection', sourceId: `${fromStr}-${toStr}`, sourceLabel: label,
        fieldName: 'toZoneId', targetType: 'zone', targetId: c.toZoneId,
        message: `Connection "${label}" toZoneId references nonexistent zone "${toStr}"`,
      });
    }
  }

  // --- District zone refs ---
  for (const d of districts) {
    const districtName = displayLabel(d.name, d.id);
    const districtId = safeDisplay(d.id);
    const districtLabel = typeof d.name === 'string' ? d.name : undefined;
    for (const zid of Array.isArray(d.zoneIds) ? d.zoneIds : []) {
      if (typeof zid === 'string' && !zoneIds.has(zid)) {
        edges.push({
          domain: 'zone-ref', status: 'broken',
          sourceType: 'district', sourceId: districtId, sourceLabel: districtLabel,
          fieldName: 'zoneIds', targetType: 'zone', targetId: zid,
          message: `District "${districtName}" references nonexistent zone "${zid}"`,
        });
      }
    }
  }

  // --- Spawn zone refs ---
  for (const sp of spawnPoints) {
    if (typeof sp.zoneId === 'string' && !zoneIds.has(sp.zoneId)) {
      const spId = safeDisplay(sp.id);
      edges.push({
        domain: 'zone-ref', status: 'broken',
        sourceType: 'spawnPoint', sourceId: spId,
        fieldName: 'zoneId', targetType: 'zone', targetId: sp.zoneId,
        message: `Spawn point "${spId}" in nonexistent zone "${sp.zoneId}"`,
      });
    }
  }

  // --- Encounter zone + dialogue refs ---
  for (const ea of encounterAnchors) {
    emitZoneRef('encounterAnchor', ea.id, undefined, 'zoneId', ea.zoneId);
  }

  // Zone-id fields validateProject already treats as zone refs (rules 5–12 / 14 / 72 / 79–89; F-08d73c9d).
  for (const z of zones) {
    for (const nid of Array.isArray(z.neighbors) ? z.neighbors : []) {
      if (typeof nid === 'string') {
        emitZoneRef('zone', z.id, z.name, 'neighbors', nid);
      }
    }
    for (const exit of asObjectArray(z.exits)) {
      emitZoneRef('zone', z.id, z.name, 'exits.targetZoneId', exit.targetZoneId);
    }
  }
  for (const ep of entityPlacements) {
    emitZoneRef('entityPlacement', ep.entityId, ep.name, 'zoneId', ep.zoneId);
  }
  for (const ip of itemPlacements) {
    emitZoneRef('itemPlacement', ip.itemId, ip.name, 'zoneId', ip.zoneId);
  }
  for (const lm of landmarks) {
    emitZoneRef('landmark', lm.id, lm.name, 'zoneId', lm.zoneId);
  }
  for (const cs of craftingStations) {
    emitZoneRef('craftingStation', cs.id, undefined, 'zoneId', cs.zoneId);
  }
  for (const mn of marketNodes) {
    emitZoneRef('marketNode', mn.id, undefined, 'zoneId', mn.zoneId);
  }
  for (const b of buildings) {
    emitZoneRef('building', b.id, b.name, 'zoneId', b.zoneId);
    emitZoneRef('building', b.id, b.name, 'interiorZoneId', b.interiorZoneId);
  }
  for (const h of hubs) {
    emitZoneRef('hub', h.id, h.name, 'zoneId', h.zoneId);
    for (const zid of Array.isArray(h.connectedZoneIds) ? h.connectedZoneIds : []) {
      if (typeof zid === 'string') {
        emitZoneRef('hub', h.id, h.name, 'connectedZoneIds', zid);
      }
    }
  }
  for (const s of strongholds) {
    emitZoneRef('stronghold', s.id, s.name, 'zoneId', s.zoneId);
  }
  for (const t of transitions) {
    emitZoneRef('transition', t.id, t.label, 'zoneId', t.zoneId);
    emitZoneRef('transition', t.id, t.label, 'targetZoneId', t.targetZoneId);
  }
  for (const pp of propPlacements) {
    emitZoneRef('propPlacement', pp.id, undefined, 'zoneId', pp.zoneId);
  }
  for (const ph of pressureHotspots) {
    emitZoneRef('pressureHotspot', ph.id, undefined, 'zoneId', ph.zoneId);
  }
  for (const fp of factionPresences) {
    for (const route of asObjectArray(fp.patrolRoutes)) {
      for (const zid of Array.isArray(route.zoneIds) ? route.zoneIds : []) {
        if (typeof zid === 'string') {
          emitZoneRef('factionPresence', fp.factionId, undefined, 'patrolRoutes.zoneIds', zid);
        }
      }
    }
  }
  for (const al of ambientLayers) {
    for (const zid of Array.isArray(al.zoneIds) ? al.zoneIds : []) {
      if (typeof zid === 'string') {
        emitZoneRef('ambientLayer', al.id, al.name, 'zoneIds', zid);
      }
    }
  }
  for (const sl of stratumLinks) {
    emitZoneRef('stratumLink', sl.id, undefined, 'fromZoneId', sl.fromZoneId);
    emitZoneRef('stratumLink', sl.id, undefined, 'toZoneId', sl.toZoneId);
  }

  // --- Entity dialogue refs ---
  for (const ep of entityPlacements) {
    if (typeof ep.dialogueId !== 'string' || !ep.dialogueId) continue;
    if (!dialogueIds.has(ep.dialogueId)) {
      edges.push({
        domain: 'dialogue-ref', status: 'broken',
        sourceType: 'entityPlacement',
        sourceId: safeDisplay(ep.entityId),
        sourceLabel: typeof ep.name === 'string' ? ep.name : undefined,
        fieldName: 'dialogueId', targetType: 'dialogue', targetId: ep.dialogueId,
        message: `Entity "${displayLabel(ep.name, ep.entityId)}" references nonexistent dialogue "${ep.dialogueId}"`,
      });
    }
  }

  // --- Orphan asset detection ---
  // MAINTENANCE NOTE: If a new entity type gains asset refs (e.g. encounterAnchors
  // get a spriteId), add it to collectReferencedAssetIds() below. Otherwise those
  // refs won't prevent orphan false-positives.
  const referencedAssetIds = collectReferencedAssetIds(project);
  for (const a of assets) {
    if (typeof a.id !== 'string' || !referencedAssetIds.has(a.id)) {
      const assetId = safeDisplay(a.id);
      const assetKind = safeDisplay(a.kind);
      edges.push({
        domain: 'orphan-asset', status: 'orphaned',
        sourceType: 'asset',
        sourceId: assetId,
        sourceLabel: typeof a.label === 'string' ? a.label : undefined,
        message: `Asset "${displayLabel(a.label, a.id)}" (${assetKind}) is not referenced by any zone, entity, item, or landmark (including 2.5D zone bindings skylineRef, skyAtmosphereRef, and parallaxLayers[].assetRef) — bind it to a placement or zone field, or remove it from assets[]`,
      });
    }
  }

  // --- Orphan pack detection ---
  const usedPackIds = new Set<string>();
  for (const a of assets) {
    if (typeof a.packId === 'string' && a.packId) usedPackIds.add(a.packId);
  }
  for (const pack of assetPacks) {
    if (typeof pack.id !== 'string' || !usedPackIds.has(pack.id)) {
      const packId = safeDisplay(pack.id);
      edges.push({
        domain: 'orphan-pack', status: 'orphaned',
        sourceType: 'assetPack',
        sourceId: packId,
        sourceLabel: typeof pack.label === 'string' ? pack.label : undefined,
        message: `Asset pack "${displayLabel(pack.label, pack.id)}" has no assets assigned to it — set packId: "${packId}" on at least one entry in assets[], or remove the pack from assetPacks[]`,
      });
    }
  }

  // Build summary + byDomain (F-69aa8401: Map prevents prototype-key collision)
  const summary = emptySummary();
  const byDomainMap = new Map<string, DependencySummary>();

  for (const edge of edges) {
    addToSummary(summary, edge.status);
    let bucket = byDomainMap.get(edge.domain);
    if (!bucket) {
      bucket = emptySummary();
      byDomainMap.set(edge.domain, bucket);
    }
    addToSummary(bucket, edge.status);
  }
  const byDomain: Record<string, DependencySummary> = Object.fromEntries(byDomainMap);

  return { edges, summary, byDomain };
}
