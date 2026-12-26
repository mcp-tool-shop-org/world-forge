// tile-renderer.ts — tile layer rendering

import { Container, Graphics } from 'pixi.js';
import type { TileLayer, TileDefinition, Tileset } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';

export class TileLayerRenderer {
  container: Container;
  private tileSize: number;
  private destroyed = false;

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

  update(
    layers: TileLayer[],
    tilesets: Tileset[],
    zones?: Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number; elevation?: number }>,
  ): void {
    if (this.destroyed) {
      console.warn('TileLayerRenderer.update: renderer has been destroyed — skipping. Create a new TileLayerRenderer instance to continue rendering.');
      return;
    }
    // INF-B-001: destroy removed children so Graphics + Container objects don't leak.
    // removeChildren() detaches but does not destroy — we must destroy each child recursively.
    const removed = this.container.removeChildren();
    for (const child of removed) (child as { destroy: (opts: { children: boolean }) => void }).destroy({ children: true });
    if (!Number.isFinite(this.tileSize) || this.tileSize <= 0) return;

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

    for (const layer of sorted) {
      const layerId = typeof layer.id === 'string' ? layer.id : String(layer.id ?? '(unknown)');
      if (!Array.isArray(layer.tiles)) {
        malformedLayers.push({ id: layerId, type: describeNonArray(layer.tiles) });
        continue;
      }

      const layerContainer = new Container();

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
        const elev = zoneElevationAt(zones, placement.gridX, placement.gridY);
        const y = placement.gridY * this.tileSize - Math.min(Math.max(elev, -10), 10) * 0.8;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const g = new Graphics();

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
        g.rect(x, y, this.tileSize, this.tileSize).fill({ color, alpha });
        layerContainer.addChild(g);
      }

      this.container.addChild(layerContainer);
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

function zoneElevationAt(
  zones: Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number; elevation?: number }> | undefined,
  gx: number,
  gy: number,
): number {
  if (!Array.isArray(zones)) return 0;
  for (const z of zones) {
    if (!isObjectRecord(z)) continue;
    if (
      !Number.isFinite(z.gridX) || !Number.isFinite(z.gridY)
      || !Number.isFinite(z.gridWidth) || !Number.isFinite(z.gridHeight)
    ) {
      continue;
    }
    if (gx >= z.gridX && gx < z.gridX + z.gridWidth && gy >= z.gridY && gy < z.gridY + z.gridHeight) {
      return typeof z.elevation === 'number' && Number.isFinite(z.elevation) ? z.elevation : 0;
    }
  }
  return 0;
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
