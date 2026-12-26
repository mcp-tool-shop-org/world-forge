// canvas-asset-drop.ts — pure testable AssetPanel -> Canvas drag-and-drop resolver

import type { AssetEntry, WorldProject } from '@world-forge/schema';
import type { ViewportState } from './viewport.js';
import { findAllHitsAt, type VisibilityFlags } from './hit-testing.js';
import type { SelectionKind } from './store/editor-store.js';

export const WF_ASSET_MIME = 'application/x-wf-asset' as const;

export type AssetDropPayload =
  | string
  | { id: string; kind?: string }
  | null
  | undefined;

export interface ParsedAssetDropPayload {
  id: string;
  kind?: string;
}

export type CanvasAssetDropTarget =
  | {
      targetType: 'zone';
      targetId: string;
      targetLabel: string;
      field: 'backgroundId' | 'tilesetId';
      highlight: { shape: 'rect'; x: number; y: number; w: number; h: number };
    }
  | {
      targetType: 'entity';
      targetId: string;
      targetLabel: string;
      field: 'portraitId' | 'spriteId';
      highlight: { shape: 'point'; x: number; y: number };
    }
  | {
      targetType: 'item';
      targetId: string;
      targetLabel: string;
      field: 'iconId';
      highlight: { shape: 'point'; x: number; y: number };
    }
  | {
      targetType: 'landmark';
      targetId: string;
      targetLabel: string;
      field: 'iconId';
      highlight: { shape: 'point'; x: number; y: number };
    };

export type CanvasAssetDropResolution =
  | ({
      ok: true;
      asset: AssetEntry;
      summary: string;
    } & CanvasAssetDropTarget)
  | {
      ok: false;
      reason: 'invalid-payload' | 'asset-not-found' | 'no-compatible-target';
      asset?: AssetEntry;
      message: string;
    };

export interface ResolveCanvasAssetDropOptions {
  hiddenIds?: ReadonlySet<string>;
  visibility?: VisibilityFlags;
  selectedEntityId?: string | null;
}

const DEFAULT_VISIBILITY: VisibilityFlags = {
  showEntities: true,
  showLandmarks: true,
  showSpawns: true,
  showConnections: true,
  showTown: true,
  showItems: true,
  showProps: true,
  showTiles: true,
};

/**
 * Parse an `application/x-wf-asset` payload carrying either JSON `{ id, kind }`
 * or a plain string `assetId`.
 */
export function parseAssetDropPayload(raw: AssetDropPayload): ParsedAssetDropPayload | null {
  if (!raw) return null;
  if (typeof raw === 'object') {
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) return null;
    const kind = typeof raw.kind === 'string' && raw.kind.trim() ? raw.kind.trim() : undefined;
    return { id, kind };
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        const id = typeof rec.id === 'string' ? rec.id.trim() : '';
        if (!id) return null;
        const kind = typeof rec.kind === 'string' && rec.kind.trim() ? rec.kind.trim() : undefined;
        return { id, kind };
      }
    } catch {
      return null;
    }
    return null;
  }
  return { id: trimmed };
}

/**
 * Pure hit-test + compatibility resolver for dropping an asset at logical world
 * coordinates `(worldX, worldY)` on the canvas.
 *
 * Looks up the authoritative `AssetEntry` in `project.assets` by `id`:
 * - `'portrait'` -> hit entity (or selected entity inside hit zone) -> `portraitId`
 * - `'sprite'` -> hit entity (or selected entity inside hit zone) -> `spriteId`
 * - `'background'` -> hit zone -> `backgroundId`
 * - `'tileset'` -> hit zone -> `tilesetId`
 * - `'icon'` -> hit item (`iconId`) or hit landmark (`iconId`)
 */
export function resolveCanvasAssetDrop(
  project: WorldProject,
  viewport: ViewportState,
  tileSize: number,
  worldX: number,
  worldY: number,
  assetPayload: AssetDropPayload,
  options?: ResolveCanvasAssetDropOptions,
): CanvasAssetDropResolution {
  const parsed = parseAssetDropPayload(assetPayload);
  if (!parsed) {
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'Dropped payload is not a valid World Forge asset.',
    };
  }

  const asset = project.assets.find((a) => a.id === parsed.id);
  if (!asset) {
    return {
      ok: false,
      reason: 'asset-not-found',
      message: `Asset "${parsed.id}" was not found in this project.`,
    };
  }

  if (!Number.isFinite(worldX) || !Number.isFinite(worldY) || !Number.isFinite(tileSize) || tileSize <= 0) {
    return {
      ok: false,
      reason: 'no-compatible-target',
      asset,
      message: `Drop "${asset.label}" onto a compatible target on the map.`,
    };
  }

  const hiddenIds = options?.hiddenIds ?? new Set<string>();
  const visibility = options?.visibility ?? DEFAULT_VISIBILITY;

  const screenX = (worldX - viewport.panX) * viewport.zoom;
  const screenY = (worldY - viewport.panY) * viewport.zoom;
  const hits = findAllHitsAt(screenX, screenY, viewport, project, tileSize, visibility)
    .filter((h) => !hiddenIds.has(h.id));

  const gx = Math.floor(worldX / tileSize);
  const gy = Math.floor(worldY / tileSize);
  const containingZone = project.zones.find(
    (z) =>
      !hiddenIds.has(z.id) &&
      gx >= z.gridX &&
      gx < z.gridX + z.gridWidth &&
      gy >= z.gridY &&
      gy < z.gridY + z.gridHeight,
  );
  const hitZoneId = hits.find((h) => h.type === 'zone')?.id ?? containingZone?.id ?? null;
  const hitZone = hitZoneId ? project.zones.find((z) => z.id === hitZoneId && !hiddenIds.has(z.id)) : undefined;

  if (asset.kind === 'background' || asset.kind === 'tileset') {
    if (!hitZone) {
      return {
        ok: false,
        reason: 'no-compatible-target',
        asset,
        message: `Drop ${asset.kind} "${asset.label}" onto a zone to assign it.`,
      };
    }
    const field = asset.kind === 'background' ? 'backgroundId' : 'tilesetId';
    return {
      ok: true,
      asset,
      targetType: 'zone',
      targetId: hitZone.id,
      targetLabel: hitZone.name || hitZone.id,
      field,
      highlight: {
        shape: 'rect',
        x: hitZone.gridX * tileSize,
        y: hitZone.gridY * tileSize,
        w: hitZone.gridWidth * tileSize,
        h: hitZone.gridHeight * tileSize,
      },
      summary: `Assign ${asset.kind} "${asset.label}" to ${hitZone.name || hitZone.id}`,
    };
  }

  if (asset.kind === 'portrait' || asset.kind === 'sprite') {
    const entityHit = hits.find((h) => h.type === 'entity');
    let entity = entityHit
      ? project.entityPlacements.find((ep) => ep.entityId === entityHit.id && !hiddenIds.has(ep.entityId))
      : undefined;

    if (!entity && hitZone && options?.selectedEntityId && !hiddenIds.has(options.selectedEntityId)) {
      const selected = project.entityPlacements.find(
        (ep) => ep.entityId === options.selectedEntityId && ep.zoneId === hitZone.id,
      );
      if (selected) entity = selected;
    }

    if (!entity) {
      return {
        ok: false,
        reason: 'no-compatible-target',
        asset,
        message: `Drop ${asset.kind} "${asset.label}" onto an entity (or its zone while selected) to assign it.`,
      };
    }

    const entityZone = project.zones.find((z) => z.id === entity!.zoneId);
    const wx = (entity.gridX ?? (entityZone ? entityZone.gridX + 2 : 0)) * tileSize;
    const wy = (entity.gridY ?? (entityZone ? entityZone.gridY + 2 : 0)) * tileSize;
    const field = asset.kind === 'portrait' ? 'portraitId' : 'spriteId';
    const label = entity.name ?? entity.entityId;
    return {
      ok: true,
      asset,
      targetType: 'entity',
      targetId: entity.entityId,
      targetLabel: label,
      field,
      highlight: { shape: 'point', x: wx, y: wy },
      summary: `Assign ${asset.kind} "${asset.label}" to ${label}`,
    };
  }

  if (asset.kind === 'icon') {
    const itemHit = hits.find((h) => h.type === 'item');
    if (itemHit) {
      const item = (project.itemPlacements ?? []).find(
        (ip) => ip.itemId === itemHit.id && !hiddenIds.has(ip.itemId),
      );
      if (item) {
        const itemZone = project.zones.find((z) => z.id === item.zoneId);
        const wx = (item.gridX ?? (itemZone ? itemZone.gridX + 2 : 0)) * tileSize;
        const wy = (item.gridY ?? (itemZone ? itemZone.gridY + 2 : 0)) * tileSize;
        const label = item.name ?? item.itemId;
        return {
          ok: true,
          asset,
          targetType: 'item',
          targetId: item.itemId,
          targetLabel: label,
          field: 'iconId',
          highlight: { shape: 'point', x: wx, y: wy },
          summary: `Assign icon "${asset.label}" to ${label}`,
        };
      }
    }

    const landmarkHit = hits.find((h) => h.type === 'landmark');
    if (landmarkHit) {
      const lm = project.landmarks.find((l) => l.id === landmarkHit.id && !hiddenIds.has(l.id));
      if (lm) {
        return {
          ok: true,
          asset,
          targetType: 'landmark',
          targetId: lm.id,
          targetLabel: lm.name || lm.id,
          field: 'iconId',
          highlight: { shape: 'point', x: lm.gridX * tileSize, y: lm.gridY * tileSize },
          summary: `Assign icon "${asset.label}" to ${lm.name || lm.id}`,
        };
      }
    }

    return {
      ok: false,
      reason: 'no-compatible-target',
      asset,
      message: `Drop icon "${asset.label}" onto an item or landmark to assign it.`,
    };
  }

  return {
    ok: false,
    reason: 'no-compatible-target',
    asset,
    message: `No compatible drop target for "${asset.label}".`,
  };
}

export interface AssetDropCommitActions {
  updateZone: (id: string, updates: { backgroundId?: string; tilesetId?: string }) => void;
  updateEntity: (id: string, updates: { portraitId?: string; spriteId?: string }) => void;
  updateItemPlacement: (id: string, updates: { iconId?: string }) => void;
  updateLandmark: (id: string, updates: { iconId?: string }) => void;
  selectZone: (id: string, additive: boolean) => void;
  selectEntity: (id: string, additive: boolean) => void;
  selectLandmark: (id: string, additive: boolean) => void;
  selectKind: (kind: SelectionKind, id: string, additive: boolean) => void;
}

/** Commit a resolved asset drop as ONE atomic undoable project-store action and select the target. */
export function commitCanvasAssetDrop(
  resolution: Extract<CanvasAssetDropResolution, { ok: true }>,
  actions: AssetDropCommitActions,
): void {
  switch (resolution.targetType) {
    case 'zone':
      actions.updateZone(resolution.targetId, { [resolution.field]: resolution.asset.id });
      actions.selectZone(resolution.targetId, false);
      break;
    case 'entity':
      actions.updateEntity(resolution.targetId, { [resolution.field]: resolution.asset.id });
      actions.selectEntity(resolution.targetId, false);
      break;
    case 'item':
      actions.updateItemPlacement(resolution.targetId, { iconId: resolution.asset.id });
      actions.selectKind('item', resolution.targetId, false);
      break;
    case 'landmark':
      actions.updateLandmark(resolution.targetId, { iconId: resolution.asset.id });
      actions.selectLandmark(resolution.targetId, false);
      break;
  }
}
