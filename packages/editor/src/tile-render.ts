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

export function zoneElevationAt(
  zones: Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number; elevation?: number }>,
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
