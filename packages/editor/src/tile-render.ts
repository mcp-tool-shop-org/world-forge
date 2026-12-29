// tile-render.ts — shared helpers for the canvas tile render pass.

/**
 * Colored-rect fallback used when a tile's tileset has no loadable image
 * (no `imagePath`, or the image failed to decode). Mirrors renderer-2d's
 * TileLayerRenderer scheme so the editor and the PixiJS renderer agree on the
 * placeholder palette. Returns a CSS hex color string.
 *
 * Precedence when a tile carries multiple tags: wall > water > door > floor.
 */
export function fallbackTileColor(tags: readonly string[]): string {
  if (tags.includes('wall')) return '#555555';
  if (tags.includes('water')) return '#2244aa';
  if (tags.includes('door')) return '#886622';
  return '#333333'; // default floor
}

/** Matches renderer-2d EntityRenderer / TileLayerRenderer elevation y-offset. */
export function elevationDrawOffset(elevation: number | undefined): number {
  const elev = elevation ?? 0;
  return -Math.min(Math.max(elev, -10), 10) * 0.8;
}

export interface ElevationZoneLike {
  gridX: number;
  gridY: number;
  gridWidth: number;
  gridHeight: number;
  elevation?: number;
}

export function zoneElevationAt(
  zones: readonly ElevationZoneLike[],
  gx: number,
  gy: number,
): number {
  for (const z of zones) {
    if (gx >= z.gridX && gx < z.gridX + z.gridWidth && gy >= z.gridY && gy < z.gridY + z.gridHeight) {
      return z.elevation ?? 0;
    }
  }
  return 0;
}

/** Constant-time spatial lookup for zone elevations matching `zoneElevationAt` precedence. */
export interface ZoneElevationIndex {
  get(gx: number, gy: number): number;
}

const MAX_DENSE_ELEVATION_CELLS = 262_144; // 512x512 (~2 MB Float64Array cap)
const MAX_DENSE_ELEVATION_WRITES = 524_288;
const ELEVATION_BUCKET_SIZE = 16;
const MAX_BUCKETS_PER_ZONE = 256;

const ZERO_ELEVATION_INDEX: ZoneElevationIndex = {
  get: () => 0,
};

/**
 * Build a memoizable spatial index over `zones` for O(1) tile elevation lookup.
 * Preserves exact first-matching-zone precedence from `zoneElevationAt` across
 * overlapping zones (including `0`/undefined shadowing later zones), negative
 * coordinates, and out-of-bounds cells.
 */
export function buildZoneElevationIndex(zones: readonly ElevationZoneLike[]): ZoneElevationIndex {
  if (zones.length === 0) return ZERO_ELEVATION_INDEX;

  // Compute the bounding box of all zones with non-zero elevation. Any cell
  // outside this bounding box can only match elevation-0 zones or no zone at all.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasNonZero = false;
  let allIntegerBounds = true;

  for (const z of zones) {
    if (z.gridWidth <= 0 || z.gridHeight <= 0) continue;
    if (
      !Number.isInteger(z.gridX) ||
      !Number.isInteger(z.gridY) ||
      !Number.isInteger(z.gridWidth) ||
      !Number.isInteger(z.gridHeight)
    ) {
      allIntegerBounds = false;
    }
    if ((z.elevation ?? 0) !== 0) {
      hasNonZero = true;
      if (z.gridX < minX) minX = z.gridX;
      if (z.gridY < minY) minY = z.gridY;
      const x2 = z.gridX + z.gridWidth;
      const y2 = z.gridY + z.gridHeight;
      if (x2 > maxX) maxX = x2;
      if (y2 > maxY) maxY = y2;
    }
  }

  if (!hasNonZero) return ZERO_ELEVATION_INDEX;

  const width = maxX - minX;
  const height = maxY - minY;
  const area = width * height;

  // Mode 1: Dense Float64Array grid (fastest path for typical and large contiguous maps).
  if (allIntegerBounds && width > 0 && height > 0 && area <= MAX_DENSE_ELEVATION_CELLS) {
    let totalWrites = 0;
    for (const z of zones) {
      if (z.gridWidth <= 0 || z.gridHeight <= 0) continue;
      const sx = Math.max(minX, z.gridX);
      const ex = Math.min(maxX, z.gridX + z.gridWidth);
      if (sx >= ex) continue;
      const sy = Math.max(minY, z.gridY);
      const ey = Math.min(maxY, z.gridY + z.gridHeight);
      if (sy >= ey) continue;
      totalWrites += (ex - sx) * (ey - sy);
      if (totalWrites > MAX_DENSE_ELEVATION_WRITES) break;
    }

    if (totalWrites <= MAX_DENSE_ELEVATION_WRITES) {
      const grid = new Float64Array(area);
      // Paint in reverse zone order so earlier zones overwrite later overlapping zones.
      for (let i = zones.length - 1; i >= 0; i--) {
        const z = zones[i];
        if (z.gridWidth <= 0 || z.gridHeight <= 0) continue;
        const sx = Math.max(minX, z.gridX);
        const ex = Math.min(maxX, z.gridX + z.gridWidth);
        if (sx >= ex) continue;
        const sy = Math.max(minY, z.gridY);
        const ey = Math.min(maxY, z.gridY + z.gridHeight);
        if (sy >= ey) continue;
        const elev = z.elevation ?? 0;
        for (let y = sy; y < ey; y++) {
          const rowOffset = (y - minY) * width - minX;
          grid.fill(elev, rowOffset + sx, rowOffset + ex);
        }
      }

      return {
        get(gx: number, gy: number): number {
          if (gx < minX || gx >= maxX || gy < minY || gy >= maxY) return 0;
          if ((gx | 0) !== gx || (gy | 0) !== gy) {
            return zoneElevationAt(zones, gx, gy);
          }
          return grid[(gy - minY) * width + (gx - minX)];
        },
      };
    }
  }

  // Mode 2: Coarse spatial bucket hash for huge sparse maps or non-integer bounds.
  type IndexedZone = { order: number; zone: ElevationZoneLike };
  const buckets = new Map<string, IndexedZone[]>();
  const oversized: IndexedZone[] = [];

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.gridWidth <= 0 || z.gridHeight <= 0) continue;
    const sx = Math.max(minX, z.gridX);
    const ex = Math.min(maxX, z.gridX + z.gridWidth);
    const sy = Math.max(minY, z.gridY);
    const ey = Math.min(maxY, z.gridY + z.gridHeight);
    if (sx >= ex || sy >= ey) continue;

    const bx0 = Math.floor(sx / ELEVATION_BUCKET_SIZE);
    const bx1 = Math.floor((ex - Number.EPSILON) / ELEVATION_BUCKET_SIZE);
    const by0 = Math.floor(sy / ELEVATION_BUCKET_SIZE);
    const by1 = Math.floor((ey - Number.EPSILON) / ELEVATION_BUCKET_SIZE);
    const bucketCount = (bx1 - bx0 + 1) * (by1 - by0 + 1);
    const entry: IndexedZone = { order: i, zone: z };
    if (bucketCount > MAX_BUCKETS_PER_ZONE) {
      oversized.push(entry);
      continue;
    }
    for (let by = by0; by <= by1; by++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = `${bx},${by}`;
        let list = buckets.get(key);
        if (!list) {
          list = [];
          buckets.set(key, list);
        }
        list.push(entry);
      }
    }
  }

  return {
    get(gx: number, gy: number): number {
      if (gx < minX || gx >= maxX || gy < minY || gy >= maxY) return 0;
      const bx = Math.floor(gx / ELEVATION_BUCKET_SIZE);
      const by = Math.floor(gy / ELEVATION_BUCKET_SIZE);
      const list = buckets.get(`${bx},${by}`);
      let bestOrder = Infinity;
      let bestElev = 0;
      if (list) {
        for (const item of list) {
          const z = item.zone;
          if (gx >= z.gridX && gx < z.gridX + z.gridWidth && gy >= z.gridY && gy < z.gridY + z.gridHeight) {
            bestOrder = item.order;
            bestElev = z.elevation ?? 0;
            break; // list is in ascending zone order
          }
        }
      }
      for (const item of oversized) {
        if (item.order >= bestOrder) break;
        const z = item.zone;
        if (gx >= z.gridX && gx < z.gridX + z.gridWidth && gy >= z.gridY && gy < z.gridY + z.gridHeight) {
          return z.elevation ?? 0;
        }
      }
      return bestOrder < Infinity ? bestElev : 0;
    },
  };
}

export interface EncounterLayoutSlot {
  index: number;
  count: number;
}

/**
 * Pre-group encounter anchors by `zoneId` so per-encounter sibling offset lookup
 * runs in O(1) instead of O(E) `.filter()` + `.indexOf()` per visible encounter.
 */
export function buildEncounterLayoutIndex<T extends { zoneId: string }>(
  encounters: readonly T[],
): Map<T, EncounterLayoutSlot> {
  const byZone = new Map<string, T[]>();
  for (const enc of encounters) {
    let list = byZone.get(enc.zoneId);
    if (!list) {
      list = [];
      byZone.set(enc.zoneId, list);
    }
    list.push(enc);
  }
  const index = new Map<T, EncounterLayoutSlot>();
  for (const list of byZone.values()) {
    const count = list.length;
    for (let i = 0; i < count; i++) {
      if (!index.has(list[i])) {
        index.set(list[i], { index: i, count });
      }
    }
  }
  return index;
}

/** Build a constant-time district-id -> first-index map matching `districts.findIndex`. */
export function buildDistrictIndexMap(districts: readonly { id: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < districts.length; i++) {
    if (!map.has(districts[i].id)) map.set(districts[i].id, i);
  }
  return map;
}

/** F-e88cd381: cached image entry for tile and prop sprite sheets. */
export interface TileImageCacheEntry {
  img: HTMLImageElement;
  loaded: boolean;
  failed?: boolean;
}

/**
 * F-e88cd381: clear or prune the tile/prop image cache, detaching `onload` /
 * `onerror` handlers so abandoned Image decodes cannot mutate stale refs.
 * When `activePaths` is provided, only entries absent from `activePaths` are pruned.
 */
export function clearTileImageCache(
  cache: Map<string, TileImageCacheEntry>,
  activePaths?: ReadonlySet<string>,
): void {
  for (const [key, entry] of cache.entries()) {
    if (activePaths && activePaths.has(key)) continue;
    entry.img.onload = null;
    entry.img.onerror = null;
    cache.delete(key);
  }
}

export interface VisibleGridRange {
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  minWorldX: number;
  maxWorldX: number;
  minWorldY: number;
  maxWorldY: number;
  step: number;
}

/**
 * F-e88cd381: clamp map grid line loops (`0..gridWidth`, `0..gridHeight`) to
 * the visible viewport bounds so large imported maps never freeze the UI thread.
 */
export function computeVisibleGridRange(
  gridWidth: number,
  gridHeight: number,
  tileSize: number,
  vpLeft: number,
  vpTop: number,
  vpRight: number,
  vpBottom: number,
  zoom: number = 1,
): VisibleGridRange | null {
  if (
    !Number.isFinite(gridWidth) || gridWidth <= 0
    || !Number.isFinite(gridHeight) || gridHeight <= 0
    || !Number.isFinite(tileSize) || tileSize <= 0
    || !Number.isFinite(vpLeft) || !Number.isFinite(vpTop)
    || !Number.isFinite(vpRight) || !Number.isFinite(vpBottom)
  ) {
    return null;
  }
  const startX = Math.max(0, Math.floor(vpLeft / tileSize));
  const endX = Math.min(gridWidth, Math.ceil(vpRight / tileSize));
  const startY = Math.max(0, Math.floor(vpTop / tileSize));
  const endY = Math.min(gridHeight, Math.ceil(vpBottom / tileSize));
  if (startX > endX || startY > endY) return null;

  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const screenCellPx = tileSize * safeZoom;
  const step = screenCellPx < 2 ? Math.max(1, Math.ceil(2 / screenCellPx)) : 1;

  return {
    startX,
    endX,
    startY,
    endY,
    minWorldX: startX * tileSize,
    maxWorldX: endX * tileSize,
    minWorldY: startY * tileSize,
    maxWorldY: endY * tileSize,
    step,
  };
}

export interface TileCellDrawContext {
  globalAlpha: number;
  fillStyle: string | CanvasGradient | CanvasPattern;
  drawImage: (
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ) => void;
  fillRect: (x: number, y: number, w: number, h: number) => void;
}

/** F-e88cd381: check positive natural dimensions and positive finite source/dest rects before drawImage. */
export function canDrawTileImage(
  img: { naturalWidth?: number; naturalHeight?: number } | null | undefined,
  tileset: { tileWidth: number; tileHeight: number },
  def: { col: number; row: number },
  tileSize: number,
): boolean {
  if (!img) return false;
  const nw = img.naturalWidth ?? 0;
  const nh = img.naturalHeight ?? 0;
  if (!Number.isFinite(nw) || nw <= 0 || !Number.isFinite(nh) || nh <= 0) return false;
  if (!Number.isFinite(tileset.tileWidth) || tileset.tileWidth <= 0) return false;
  if (!Number.isFinite(tileset.tileHeight) || tileset.tileHeight <= 0) return false;
  if (!Number.isFinite(def.col) || def.col < 0 || !Number.isFinite(def.row) || def.row < 0) return false;
  if (!Number.isFinite(tileSize) || tileSize <= 0) return false;
  return true;
}

/**
 * F-e88cd381: draw one tile cell safely. Guards `ctx.drawImage` with dimension
 * checks and `try/catch`, degrading cleanly to `fallbackTileColor(def.tags)` on
 * broken/0-dimension images instead of crashing the canvas redraw loop.
 */
export function renderTileCellToContext(
  ctx: TileCellDrawContext,
  def: { col: number; row: number; opacity?: number; tags?: readonly string[] },
  tileset: { tileWidth: number; tileHeight: number },
  img: (CanvasImageSource & { naturalWidth?: number; naturalHeight?: number }) | null,
  dx: number,
  dy: number,
  tileSize: number,
  onImageError?: () => void,
): void {
  const alpha = typeof def.opacity === 'number' && Number.isFinite(def.opacity)
    ? Math.min(1, Math.max(0, def.opacity))
    : 1;
  ctx.globalAlpha = alpha;
  let drew = false;
  if (img && canDrawTileImage(img, tileset, def, tileSize)) {
    try {
      ctx.drawImage(
        img,
        def.col * tileset.tileWidth,
        def.row * tileset.tileHeight,
        tileset.tileWidth,
        tileset.tileHeight,
        dx,
        dy,
        tileSize,
        tileSize,
      );
      drew = true;
    } catch {
      onImageError?.();
    }
  }
  if (!drew) {
    ctx.fillStyle = fallbackTileColor(def.tags ?? []);
    ctx.fillRect(dx, dy, tileSize, tileSize);
  }
  ctx.globalAlpha = 1;
}
