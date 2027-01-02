// tile-renderer.ts — tile layer rendering

import { Container, Graphics } from 'pixi.js';
import type { TileLayer, TileDefinition, Tileset } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';

interface IndexedZone {
  index: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  elevation: number;
}

interface ZoneElevationIndex {
  hasNonZero: boolean;
  bucketSize: number;
  buckets: Map<string, IndexedZone[]>;
  overflow: IndexedZone[];
}

interface CachedLayer {
  container: Container;
  graphics: Graphics;
}

const ZONE_BUCKET_SIZE = 16;
const MAX_ZONE_BUCKETS = 256;

export class TileLayerRenderer {
  container: Container;
  private tileSize: number;
  private destroyed = false;
  private layerCache = new Map<string, CachedLayer>();

  constructor(tileSize: number) {
    this.tileSize = tileSize;
    this.container = new Container();
  }

  /**
   * INF-A-012: Tear down the renderer and release all PixiJS resources.
   * Destroys the container and every Graphics/Container child recursively.
   * After calling destroy(), subsequent update() calls are no-ops (with a warning).
   * Idempotent — safe to call multiple times.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.layerCache.clear();
    this.container.destroy({ children: true });
  }

  /**
   * INF-B-008: Lifecycle observability. Safe to call at any time, including
   * after destroy(). Never mutates state.
   */
  getDiagnostics(): DiagnosticInfo {
    return {
      className: 'TileLayerRenderer',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  private clearAllCachedLayers(): void {
    this.container.removeChildren();
    for (const entry of this.layerCache.values()) {
      (entry.container as { destroy: (opts: { children: boolean }) => void }).destroy({ children: true });
    }
    this.layerCache.clear();
  }

  update(
    layers: TileLayer[],
    tilesets: Tileset[],
    zones?: Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number; elevation?: number }>,
  ): void {
    if (this.destroyed) {
      console.warn('TileLayerRenderer.update: renderer has been destroyed — skipping. Create a new TileLayerRenderer instance to continue rendering.');
      return;
    }
    if (!Number.isFinite(this.tileSize) || this.tileSize <= 0) {
      this.clearAllCachedLayers();
      return;
    }

    // Build tile lookup
    const tileDefs = new Map<string, TileDefinition>();
    // F-4cfcd60a / F-d7e0f28a: a truncated/hand-edited tileset or inner tile
    // entry may be null/non-object or set `tiles` to a non-array. Skip bad
    // entries without aborting sibling tilesets.
    const malformedTilesets: Array<{ id: string; type: string }> = [];
    for (const ts of Array.isArray(tilesets) ? tilesets : []) {
      if (!isObjectRecord(ts)) continue;
      if (!Array.isArray(ts.tiles)) {
        malformedTilesets.push({ id: String(ts.id ?? '(unknown)'), type: describeNonArray(ts.tiles) });
        continue;
      }
      for (const t of ts.tiles) {
        if (!isObjectRecord(t) || typeof t.id !== 'string') continue;
        tileDefs.set(t.id, t as unknown as TileDefinition);
      }
    }

    // Build spatial index once per update so tile elevation lookups are O(1)
    // instead of scanning all zones linearly per tile placement.
    const zoneIndex = buildZoneElevationIndex(zones);

    // Sort valid object layers by zIndex
    const validLayers = (Array.isArray(layers) ? layers : []).filter(
      (l): l is TileLayer => isObjectRecord(l),
    );
    const sorted = [...validLayers].sort((a, b) => {
      const az = Number.isFinite(a.zIndex) ? a.zIndex : 0;
      const bz = Number.isFinite(b.zIndex) ? b.zIndex : 0;
      return az - bz;
    });

    // R2D-B-003 / F-d7e0f28a: Aggregate missing-tile references by structured
    // { layerId, tileId, count } records keyed injectively so `layer.id` values
    // containing `'::'` never corrupt attribution.
    const missingCounts = new Map<string, { layerId: string; tileId: string; count: number }>();
    // F-c95fe6c0: sibling of F-4cfcd60a. tileset.tiles is skip+warn; a
    // layer whose tiles is omitted or {} used to TypeError and abort every
    // remaining layer. Skip the bad layer and keep walking siblings.
    const malformedLayers: Array<{ id: string; type: string }> = [];

    const activeKeys = new Set<string>();
    const orderedEntries: CachedLayer[] = [];
    const seenLayerCounts = new Map<string, number>();

    for (const layer of sorted) {
      const layerId = typeof layer.id === 'string' ? layer.id : String(layer.id ?? '(unknown)');
      if (!Array.isArray(layer.tiles)) {
        malformedLayers.push({ id: layerId, type: describeNonArray(layer.tiles) });
        continue;
      }

      const occurrence = seenLayerCounts.get(layerId) ?? 0;
      seenLayerCounts.set(layerId, occurrence + 1);
      const cacheKey = occurrence === 0 ? layerId : `${layerId}#${occurrence}`;
      activeKeys.add(cacheKey);

      let entry = this.layerCache.get(cacheKey);
      if (!entry) {
        const layerContainer = new Container();
        const graphics = new Graphics();
        layerContainer.addChild(graphics);
        entry = { container: layerContainer, graphics };
        this.layerCache.set(cacheKey, entry);
      } else if (typeof (entry.graphics as { clear?: () => void }).clear === 'function') {
        entry.graphics.clear();
      }

      // Batch all tiles in this layer into a single Graphics object grouped by
      // (color, alpha) instead of allocating one Graphics node per tile.
      const batches = new Map<string, { color: number; alpha: number; coords: number[] }>();

      for (const placement of layer.tiles) {
        if (!isObjectRecord(placement) || typeof placement.tileId !== 'string') continue;
        const def = tileDefs.get(placement.tileId);
        if (!def) {
          const key = JSON.stringify([layerId, placement.tileId]);
          const existing = missingCounts.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            missingCounts.set(key, { layerId, tileId: placement.tileId, count: 1 });
          }
          continue;
        }
        if (!Number.isFinite(placement.gridX) || !Number.isFinite(placement.gridY)) continue;

        // Without actual tileset images, render colored rectangles based on tags
        const x = placement.gridX * this.tileSize;
        const elev = zoneIndex.hasNonZero
          ? lookupZoneElevation(zoneIndex, placement.gridX, placement.gridY)
          : 0;
        const y = placement.gridY * this.tileSize - Math.min(Math.max(elev, -10), 10) * 0.8;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

        let color = 0x333333; // default floor
        // F-4cfcd60a: omitted/non-array tags must not throw; treat as [].
        const tags = Array.isArray(def.tags) ? def.tags : [];
        if (tags.includes('wall')) color = 0x555555;
        else if (tags.includes('water')) color = 0x2244aa;
        else if (tags.includes('door')) color = 0x886622;

        // F-d7e0f28a: clamp opacity to [0, 1] and fall back to 1 when omitted/non-finite.
        const alpha = typeof def.opacity === 'number' && Number.isFinite(def.opacity)
          ? Math.min(1, Math.max(0, def.opacity))
          : 1;

        const batchKey = `${color}:${alpha}`;
        let batch = batches.get(batchKey);
        if (!batch) {
          batch = { color, alpha, coords: [] };
          batches.set(batchKey, batch);
        }
        batch.coords.push(x, y);
      }

      for (const batch of batches.values()) {
        for (let i = 0; i < batch.coords.length; i += 2) {
          entry.graphics.rect(batch.coords[i], batch.coords[i + 1], this.tileSize, this.tileSize);
        }
        entry.graphics.fill({ color: batch.color, alpha: batch.alpha });
      }

      orderedEntries.push(entry);
    }

    // INF-B-001: detach root children, destroy any removed layers recursively,
    // then re-attach surviving/new layers in sorted zIndex order.
    this.container.removeChildren();
    for (const [key, entry] of this.layerCache) {
      if (!activeKeys.has(key)) {
        (entry.container as { destroy: (opts: { children: boolean }) => void }).destroy({ children: true });
        this.layerCache.delete(key);
      }
    }
    for (const entry of orderedEntries) {
      this.container.addChild(entry.container);
    }

    if (malformedTilesets.length > 0) {
      console.warn(formatNotArrayTilesWarn('tilesets', malformedTilesets));
    }

    if (malformedLayers.length > 0) {
      console.warn(formatNotArrayTilesWarn('layers', malformedLayers));
    }

    // R2D-B-003: emit a single consolidated warning covering every missing
    // tileId × layer pairing, so heavy layers don't flood the console.
    if (missingCounts.size > 0) {
      const records = Array.from(missingCounts.values());
      const totalSkipped = records.reduce((n, r) => n + r.count, 0);
      const entries = records
        .sort((a, b) => a.layerId.localeCompare(b.layerId) || a.tileId.localeCompare(b.tileId))
        .map(({ layerId, tileId, count }) => (
          `  - layer "${layerId}" tileId "${tileId}" (${count} placement${count === 1 ? '' : 's'})`
        ))
        .join('\n');
      console.warn(
        `TileLayerRenderer.update: ${totalSkipped} tile placement${totalSkipped === 1 ? '' : 's'} across ${missingCounts.size} missing tile id${missingCounts.size === 1 ? '' : 's'} — not defined in any loaded tileset, skipping:\n${entries}\nEnsure the tilesets containing these tiles are included.`,
      );
    }
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildZoneElevationIndex(
  zones: Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number; elevation?: number }> | undefined,
): ZoneElevationIndex {
  const buckets = new Map<string, IndexedZone[]>();
  const overflow: IndexedZone[] = [];
  let hasNonZero = false;

  if (!Array.isArray(zones)) {
    return { hasNonZero, bucketSize: ZONE_BUCKET_SIZE, buckets, overflow };
  }

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (!isObjectRecord(z)) continue;
    if (
      !Number.isFinite(z.gridX) || !Number.isFinite(z.gridY)
      || !Number.isFinite(z.gridWidth) || !Number.isFinite(z.gridHeight)
      || z.gridWidth <= 0 || z.gridHeight <= 0
    ) {
      continue;
    }
    const elevation = typeof z.elevation === 'number' && Number.isFinite(z.elevation) ? z.elevation : 0;
    if (elevation !== 0) hasNonZero = true;

    const entry: IndexedZone = {
      index: i,
      x1: z.gridX,
      y1: z.gridY,
      x2: z.gridX + z.gridWidth,
      y2: z.gridY + z.gridHeight,
      elevation,
    };

    const bx1 = Math.floor(entry.x1 / ZONE_BUCKET_SIZE);
    const by1 = Math.floor(entry.y1 / ZONE_BUCKET_SIZE);
    const bx2 = Math.floor((entry.x2 - 1e-9) / ZONE_BUCKET_SIZE);
    const by2 = Math.floor((entry.y2 - 1e-9) / ZONE_BUCKET_SIZE);
    const bucketCount = (bx2 - bx1 + 1) * (by2 - by1 + 1);

    if (!Number.isFinite(bucketCount) || bucketCount > MAX_ZONE_BUCKETS) {
      overflow.push(entry);
    } else {
      for (let bx = bx1; bx <= bx2; bx++) {
        for (let by = by1; by <= by2; by++) {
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
  }

  return { hasNonZero, bucketSize: ZONE_BUCKET_SIZE, buckets, overflow };
}

function lookupZoneElevation(index: ZoneElevationIndex, gx: number, gy: number): number {
  let best: IndexedZone | null = null;
  const bx = Math.floor(gx / index.bucketSize);
  const by = Math.floor(gy / index.bucketSize);
  const bucket = index.buckets.get(`${bx},${by}`);
  if (bucket) {
    for (const z of bucket) {
      if (gx >= z.x1 && gx < z.x2 && gy >= z.y1 && gy < z.y2) {
        best = z;
        break;
      }
    }
  }
  for (const z of index.overflow) {
    if (best && z.index > best.index) break;
    if (gx >= z.x1 && gx < z.x2 && gy >= z.y1 && gy < z.y2) {
      best = z;
      break;
    }
  }
  return best ? best.elevation : 0;
}

/** F-4daec731: name the runtime type — the field is often present as `{}`, not omitted. */
function describeNonArray(value: unknown): string {
  if (value === null) return 'null';
  return typeof value;
}

function formatNotArrayTilesWarn(
  sibling: 'tilesets' | 'layers',
  items: Array<{ id: string; type: string }>,
): string {
  if (items.length === 1) {
    return `TileLayerRenderer.update: tiles is not an array (got ${items[0].type}) — skipping "${items[0].id}". Sibling ${sibling} still render.`;
  }
  const details = items.map((m) => `"${m.id}" (got ${m.type})`).join(', ');
  return `TileLayerRenderer.update: tiles is not an array — skipping ${details}. Sibling ${sibling} still render.`;
}
