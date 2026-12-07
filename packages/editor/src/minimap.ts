// minimap.ts — pure minimap layout, hit-testing, and keyboard zone cycling helpers

import type { Zone } from '@world-forge/schema';
import type { SelectionSet } from './store/editor-store.js';

export interface MinimapLayout {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  scale: number;
  width: number;
  height: number;
}

/**
 * Compute world-grid bounds and uniform scale for the minimap viewport box.
 * Returns null when there are no zones or the container dimensions are non-positive.
 */
export function computeMinimapLayout(
  zones: readonly Zone[],
  width: number,
  height: number,
  pad: number = 2,
): MinimapLayout | null {
  if (!Array.isArray(zones) || zones.length === 0) return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const z of zones) {
    minX = Math.min(minX, z.gridX);
    minY = Math.min(minY, z.gridY);
    maxX = Math.max(maxX, z.gridX + z.gridWidth);
    maxY = Math.max(maxY, z.gridY + z.gridHeight);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }

  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const bw = maxX - minX;
  const bh = maxY - minY;
  if (!Number.isFinite(bw) || !Number.isFinite(bh) || bw <= 0 || bh <= 0) return null;

  const scale = Math.min(width / bw, height / bh);
  if (!Number.isFinite(scale) || scale <= 0) return null;

  return { minX, minY, maxX, maxY, scale, width, height };
}

/**
 * Hit-test local minimap coordinates `(mx, my)` against visible zones.
 * Maps to `(gridX, gridY)` and scans in reverse render order so topmost visible zones win.
 */
export function hitTestMinimapZone(
  mx: number,
  my: number,
  zones: readonly Zone[],
  layout: MinimapLayout | null | undefined,
  hiddenIds?: ReadonlySet<string>,
): Zone | null {
  if (!layout || !Number.isFinite(mx) || !Number.isFinite(my) || layout.scale <= 0) {
    return null;
  }
  if (mx < 0 || my < 0 || mx > layout.width || my > layout.height) {
    return null;
  }

  const gridX = mx / layout.scale + layout.minX;
  const gridY = my / layout.scale + layout.minY;

  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (hiddenIds?.has(z.id)) continue;
    if (
      gridX >= z.gridX &&
      gridX < z.gridX + z.gridWidth &&
      gridY >= z.gridY &&
      gridY < z.gridY + z.gridHeight
    ) {
      return z;
    }
  }
  return null;
}

/**
 * Sort visible zones deterministically (top-to-bottom, left-to-right, id tie-break)
 * and select the next (`direction = 1`) or previous (`direction = -1`) zone with wrap-around.
 */
export function resolveCycleZone(
  zones: readonly Zone[],
  selection: Pick<SelectionSet, 'zones'> | undefined,
  direction: 1 | -1,
  hiddenIds?: ReadonlySet<string>,
): Zone | null {
  const visible = zones
    .filter((z) => !hiddenIds?.has(z.id))
    .sort((a, b) => (a.gridY - b.gridY) || (a.gridX - b.gridX) || a.id.localeCompare(b.id));
  if (visible.length === 0) return null;

  const selectedZones = selection?.zones ?? [];
  const anchorId = selectedZones.length > 0 ? selectedZones[selectedZones.length - 1] : null;
  const currentIdx = anchorId ? visible.findIndex((z) => z.id === anchorId) : -1;

  if (currentIdx === -1) {
    return direction === 1 ? visible[0] : visible[visible.length - 1];
  }
  const nextIdx = (currentIdx + direction + visible.length) % visible.length;
  return visible[nextIdx];
}
