// shared-utils.ts — canonical zero-dep browser-safe utilities shared across @world-forge/* packages

/** True when `value` is a non-null, non-array object record. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Strip a single leading UTF-8 BOM (U+FEFF) if present. */
export function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

/**
 * Colored-rect fallback used when a tile's tileset has no loadable image
 * (no `imagePath`, or image failed to decode). Precedence when a tile carries
 * multiple tags: wall > water > door > floor. Returns a CSS hex color string.
 */
export function fallbackTileColor(tags: readonly string[]): string {
  if (!Array.isArray(tags)) return '#333333';
  if (tags.includes('wall')) return '#555555';
  if (tags.includes('water')) return '#2244aa';
  if (tags.includes('door')) return '#886622';
  return '#333333';
}

/** Structural subset of `Zone` needed for grid elevation lookup. */
export interface ElevationZoneLike {
  gridX: number;
  gridY: number;
  gridWidth: number;
  gridHeight: number;
  elevation?: number;
}

/**
 * Return the elevation of the first zone covering `(gx, gy)`, or `0` when no
 * valid zone covers the cell (or when the matching zone has no finite elevation).
 * Preserves exact first-matching-zone precedence across overlapping zones
 * (including `0`/undefined shadowing later zones).
 */
export function zoneElevationAt(
  zones: readonly ElevationZoneLike[] | undefined,
  gx: number,
  gy: number,
): number {
  if (!Array.isArray(zones) || !Number.isFinite(gx) || !Number.isFinite(gy)) return 0;
  for (const z of zones) {
    if (!isPlainObject(z)) continue;
    const { gridX, gridY, gridWidth, gridHeight, elevation } = z;
    if (
      typeof gridX !== 'number' || !Number.isFinite(gridX) ||
      typeof gridY !== 'number' || !Number.isFinite(gridY) ||
      typeof gridWidth !== 'number' || !Number.isFinite(gridWidth) ||
      typeof gridHeight !== 'number' || !Number.isFinite(gridHeight)
    ) {
      continue;
    }
    if (gx >= gridX && gx < gridX + gridWidth && gy >= gridY && gy < gridY + gridHeight) {
      return typeof elevation === 'number' && Number.isFinite(elevation) ? elevation : 0;
    }
  }
  return 0;
}
