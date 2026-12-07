// viewport.ts — pure math utilities for 2D viewport transforms

import type { WorldProject } from '@world-forge/schema';

/** Camera state for the 2D viewport. */
export interface ViewportState {
  /** Pan offset in world pixels (how far the camera has moved). */
  panX: number;
  panY: number;
  /** Zoom level. 1.0 = 100%. Min 0.1, max 5.0. */
  zoom: number;
}

/** Axis-aligned bounding box in world coordinates. */
export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Default zoom bounds and pan magnitude cap. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5.0;
export const MAX_PAN = 1_000_000;
export const DEFAULT_VIEWPORT: ViewportState = { panX: 0, panY: 0, zoom: 1 };

/** F-fccce68a: normalize min/max zoom bounds to finite positive numbers. */
export function sanitizeZoomBounds(
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): { lo: number; hi: number } {
  const lo = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : MIN_ZOOM;
  const hi = Number.isFinite(maxZoom) && maxZoom >= lo ? maxZoom : Math.max(lo, MAX_ZOOM);
  return { lo, hi };
}

/** F-fccce68a: clamp zoom to finite [minZoom, maxZoom], falling back when non-finite. */
export function clampZoom(
  zoom: number,
  fallback: number = DEFAULT_VIEWPORT.zoom,
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): number {
  const { lo, hi } = sanitizeZoomBounds(minZoom, maxZoom);
  const safeFallback = Number.isFinite(fallback) && fallback > 0 ? fallback : DEFAULT_VIEWPORT.zoom;
  const base = Number.isFinite(zoom) ? zoom : safeFallback;
  return Math.max(lo, Math.min(hi, base));
}

/** F-fccce68a: clamp pan coordinate to finite [-maxPan, maxPan]. */
export function clampPan(
  pan: number,
  fallback: number = 0,
  maxPan: number = MAX_PAN,
): number {
  const bound = Number.isFinite(maxPan) && maxPan > 0 ? maxPan : MAX_PAN;
  const safeFallback = Number.isFinite(fallback) ? fallback : 0;
  const base = Number.isFinite(pan) ? pan : safeFallback;
  return Math.max(-bound, Math.min(bound, base));
}

/** F-fccce68a: sanitize a partial or full ViewportState so NaN, Infinity, or zoom <= 0 never enter state. */
export function sanitizeViewport(
  vp: Partial<ViewportState>,
  fallback: ViewportState = DEFAULT_VIEWPORT,
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): ViewportState {
  const safeFallback: ViewportState = {
    panX: clampPan(fallback?.panX ?? DEFAULT_VIEWPORT.panX, DEFAULT_VIEWPORT.panX),
    panY: clampPan(fallback?.panY ?? DEFAULT_VIEWPORT.panY, DEFAULT_VIEWPORT.panY),
    zoom: clampZoom(fallback?.zoom ?? DEFAULT_VIEWPORT.zoom, DEFAULT_VIEWPORT.zoom, minZoom, maxZoom),
  };
  return {
    panX: vp.panX !== undefined ? clampPan(vp.panX, safeFallback.panX) : safeFallback.panX,
    panY: vp.panY !== undefined ? clampPan(vp.panY, safeFallback.panY) : safeFallback.panY,
    zoom: vp.zoom !== undefined ? clampZoom(vp.zoom, safeFallback.zoom, minZoom, maxZoom) : safeFallback.zoom,
  };
}

/**
 * F-fccce68a: compute a proportional, bounded zoom delta from a WheelEvent's
 * deltaY / deltaMode. Returns 0 for pure horizontal scroll (`deltaY === 0`) or
 * non-finite `deltaY` so horizontal trackpad pan never triggers accidental zoom.
 */
export function computeWheelZoomDelta(
  deltaY: number,
  deltaMode: number = 0,
  zoomStep: number = 0.1,
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const step = Number.isFinite(zoomStep) && zoomStep > 0 ? zoomStep : 0.1;
  const modeMultiplier = deltaMode === 1 ? 100 / 3 : deltaMode === 2 ? 100 : 1;
  const pixelDelta = deltaY * modeMultiplier;
  const raw = -(pixelDelta / 100) * step;
  const maxPerEvent = step * 3;
  return Math.max(-maxPerEvent, Math.min(maxPerEvent, raw));
}

/**
 * Convert screen pixel coordinates to world pixel coordinates.
 * Screen (0,0) is the canvas top-left corner.
 *
 * Transform: worldX = screenX / zoom + panX
 */
export function screenToWorld(
  screenX: number,
  screenY: number,
  viewport: ViewportState,
): { worldX: number; worldY: number } {
  return {
    worldX: screenX / viewport.zoom + viewport.panX,
    worldY: screenY / viewport.zoom + viewport.panY,
  };
}

/**
 * Convert world pixel coordinates to screen pixel coordinates.
 *
 * Transform: screenX = (worldX - panX) * zoom
 */
export function worldToScreen(
  worldX: number,
  worldY: number,
  viewport: ViewportState,
): { screenX: number; screenY: number } {
  return {
    screenX: (worldX - viewport.panX) * viewport.zoom,
    screenY: (worldY - viewport.panY) * viewport.zoom,
  };
}

/**
 * Convert screen pixel coordinates to grid coordinates.
 * Uses Math.floor for snapping to grid cells.
 */
export function screenToGrid(
  screenX: number,
  screenY: number,
  viewport: ViewportState,
  tileSize: number,
): { gridX: number; gridY: number } {
  const { worldX, worldY } = screenToWorld(screenX, screenY, viewport);
  return {
    gridX: Math.floor(worldX / tileSize),
    gridY: Math.floor(worldY / tileSize),
  };
}

/**
 * Compute the world-pixel bounding box of all authored content.
 * Includes zones, entities (if they have gridX/gridY), landmarks, spawns.
 * Returns null for empty projects.
 * Adds `padding` world pixels around the content (default: 64).
 */
export function computeContentBounds(
  project: WorldProject,
  tileSize: number,
  padding: number = 64,
): WorldBounds | null {
  if (project.zones.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  function includePoint(x: number, y: number) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  // Zone rects
  for (const z of project.zones) {
    const x = z.gridX * tileSize;
    const y = z.gridY * tileSize;
    includePoint(x, y);
    includePoint(x + z.gridWidth * tileSize, y + z.gridHeight * tileSize);
  }

  // Entity positions
  for (const ep of project.entityPlacements) {
    if (ep.gridX != null && ep.gridY != null) {
      includePoint(ep.gridX * tileSize, ep.gridY * tileSize);
    }
  }

  // Landmark positions
  for (const lm of project.landmarks) {
    includePoint(lm.gridX * tileSize, lm.gridY * tileSize);
  }

  // Spawn positions
  for (const sp of project.spawnPoints) {
    includePoint(sp.gridX * tileSize, sp.gridY * tileSize);
  }

  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  };
}

/**
 * Compute viewport state that fits the given bounds into the given
 * canvas dimensions (screen pixels). Centers the content.
 * Clamps zoom to [minZoom, maxZoom] range.
 *
 * If bounds have zero width or height (e.g. a single point), returns
 * a default viewport centered on the bounds midpoint at zoom 1.0.
 * This prevents division-by-zero producing Infinity/NaN.
 */
export function fitBoundsToViewport(
  bounds: WorldBounds,
  canvasWidth: number,
  canvasHeight: number,
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): ViewportState {
  const { lo, hi } = sanitizeZoomBounds(minZoom, maxZoom);
  if (
    !bounds
    || !Number.isFinite(bounds.minX)
    || !Number.isFinite(bounds.minY)
    || !Number.isFinite(bounds.maxX)
    || !Number.isFinite(bounds.maxY)
  ) {
    return sanitizeViewport(DEFAULT_VIEWPORT, DEFAULT_VIEWPORT, lo, hi);
  }
  const cw = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 0;
  const ch = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : 0;
  const boundsWidth = bounds.maxX - bounds.minX;
  const boundsHeight = bounds.maxY - bounds.minY;

  // Guard: zero-dimension bounds or canvas would cause division by zero.
  // Return a safe viewport centered on the bounds midpoint instead.
  if (boundsWidth <= 0 || boundsHeight <= 0 || cw <= 0 || ch <= 0) {
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const safeZoom = clampZoom(1, 1, lo, hi);
    return sanitizeViewport({
      panX: centerX - cw / (2 * safeZoom),
      panY: centerY - ch / (2 * safeZoom),
      zoom: safeZoom,
    }, DEFAULT_VIEWPORT, lo, hi);
  }

  const zoom = clampZoom(Math.min(cw / boundsWidth, ch / boundsHeight), 1, lo, hi);

  // Center the bounds in the canvas:
  // We want the center of the bounds to map to the center of the canvas.
  // screenX = (worldX - panX) * zoom  →  canvasWidth/2 = (centerX - panX) * zoom
  // panX = centerX - canvasWidth / (2 * zoom)
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  return sanitizeViewport({
    panX: centerX - cw / (2 * zoom),
    panY: centerY - ch / (2 * zoom),
    zoom,
  }, DEFAULT_VIEWPORT, lo, hi);
}

/**
 * Compute viewport state that centers on a specific world-pixel point
 * at the current zoom level.
 */
export function centerOnPoint(
  worldX: number,
  worldY: number,
  canvasWidth: number,
  canvasHeight: number,
  zoom: number,
): ViewportState {
  const safeZoom = Number.isFinite(zoom) && zoom > 0
    ? clampZoom(zoom, DEFAULT_VIEWPORT.zoom)
    : DEFAULT_VIEWPORT.zoom;
  const wx = Number.isFinite(worldX) ? worldX : 0;
  const wy = Number.isFinite(worldY) ? worldY : 0;
  const cw = Number.isFinite(canvasWidth) ? canvasWidth : 0;
  const ch = Number.isFinite(canvasHeight) ? canvasHeight : 0;
  return sanitizeViewport({
    panX: wx - cw / (2 * safeZoom),
    panY: wy - ch / (2 * safeZoom),
    zoom: safeZoom,
  });
}

/**
 * Compute viewport state that centers on and frames a specific zone.
 * Fits the zone into the canvas with some padding.
 */
export function centerOnZone(
  zone: { gridX: number; gridY: number; gridWidth: number; gridHeight: number },
  tileSize: number,
  canvasWidth: number,
  canvasHeight: number,
  padding: number = 64,
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): ViewportState {
  const bounds: WorldBounds = {
    minX: zone.gridX * tileSize - padding,
    minY: zone.gridY * tileSize - padding,
    maxX: (zone.gridX + zone.gridWidth) * tileSize + padding,
    maxY: (zone.gridY + zone.gridHeight) * tileSize + padding,
  };
  return fitBoundsToViewport(bounds, canvasWidth, canvasHeight, minZoom, maxZoom);
}

/**
 * Apply a zoom delta centered on a screen-space point.
 * Returns new ViewportState. Clamps to [minZoom, maxZoom].
 * Keeps the world point under the cursor stationary.
 */
export function zoomAtPoint(
  current: ViewportState,
  screenX: number,
  screenY: number,
  zoomDelta: number,
  minZoom: number = MIN_ZOOM,
  maxZoom: number = MAX_ZOOM,
): ViewportState {
  const { lo, hi } = sanitizeZoomBounds(minZoom, maxZoom);
  const safeCurrent = sanitizeViewport(current, DEFAULT_VIEWPORT, lo, hi);
  const sx = Number.isFinite(screenX) ? screenX : 0;
  const sy = Number.isFinite(screenY) ? screenY : 0;
  const delta = Number.isFinite(zoomDelta) ? zoomDelta : 0;

  // World point under cursor before zoom
  const { worldX, worldY } = screenToWorld(sx, sy, safeCurrent);

  // New zoom clamped
  const newZoom = clampZoom(safeCurrent.zoom + delta, safeCurrent.zoom, lo, hi);

  // Solve for new pan so worldX/worldY stays at screenX/screenY:
  // screenX = (worldX - newPanX) * newZoom  →  newPanX = worldX - screenX / newZoom
  return sanitizeViewport({
    panX: worldX - sx / newZoom,
    panY: worldY - sy / newZoom,
    zoom: newZoom,
  }, safeCurrent, lo, hi);
}

/**
 * Compute viewport state that frames a set of spatial items.
 * Items with gridWidth/gridHeight are treated as rectangles; others as points.
 */
export function frameBounds(
  items: Array<{ gridX: number; gridY: number; gridWidth?: number; gridHeight?: number }>,
  tileSize: number,
  canvasWidth: number,
  canvasHeight: number,
  padding: number = 64,
): ViewportState | null {
  if (items.length === 0) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const item of items) {
    const x = item.gridX * tileSize;
    const y = item.gridY * tileSize;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + (item.gridWidth ?? 1) * tileSize);
    maxY = Math.max(maxY, y + (item.gridHeight ?? 1) * tileSize);
  }

  return fitBoundsToViewport(
    { minX: minX - padding, minY: minY - padding, maxX: maxX + padding, maxY: maxY + padding },
    canvasWidth,
    canvasHeight,
  );
}
