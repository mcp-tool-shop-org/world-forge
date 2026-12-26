// minimap.ts — small overview map

import { Container, Graphics } from 'pixi.js';
import type { Zone, District } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';
import { DISTRICT_COLORS } from './district-colors.js';

export interface MinimapOptions {
  size: number;
  gridWidth: number;
  gridHeight: number;
}

export class MinimapRenderer {
  container: Container;
  private opts: MinimapOptions;
  private destroyed = false;

  constructor(opts: MinimapOptions) {
    this.opts = opts;
    this.container = new Container();
  }

  /**
   * INF-A-011: Tear down the renderer and release all PixiJS resources.
   * Destroys the container and every Graphics child recursively.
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
      className: 'MinimapRenderer',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  update(zones: Zone[], districts: District[], viewportRect?: { x: number; y: number; w: number; h: number }): void {
    if (this.destroyed) {
      console.warn('MinimapRenderer.update: renderer has been destroyed — skipping. Create a new MinimapRenderer instance to continue rendering.');
      return;
    }
    // INF-A-004: destroy removed children so Graphics objects don't leak.
    const removed = this.container.removeChildren();
    for (const child of removed) child.destroy({ children: true });
    const { size, gridWidth, gridHeight } = this.opts;

    if (
      !Number.isFinite(gridWidth)
      || !Number.isFinite(gridHeight)
      || gridWidth <= 0
      || gridHeight <= 0
      || !Number.isFinite(size)
      || size <= 0
    ) {
      console.warn(
        `MinimapRenderer.update: skipping render — gridWidth (${gridWidth}), gridHeight (${gridHeight}), and size (${size}) must be finite numbers > 0.`,
      );
      return;
    }

    // F-6e1482bc: uniform scale + center so a non-square grid is letterboxed,
    // not stretched. scaleX === scaleY keeps zone w/h similar to the map.
    const scale = Math.min(size / gridWidth, size / gridHeight);
    const offsetX = (size - gridWidth * scale) / 2;
    const offsetY = (size - gridHeight * scale) / 2;

    // Background
    const bg = new Graphics();
    bg.rect(0, 0, size, size).fill({ color: 0x111111, alpha: 0.8 });
    bg.rect(0, 0, size, size).stroke({ width: 1, color: 0x444444 });
    this.container.addChild(bg);

    // Zone blocks
    for (const zone of zones) {
      if (
        !zone
        || !Number.isFinite(zone.gridX) || !Number.isFinite(zone.gridY)
        || !Number.isFinite(zone.gridWidth) || !Number.isFinite(zone.gridHeight)
        || zone.gridWidth <= 0 || zone.gridHeight <= 0
      ) {
        continue;
      }
      const x = offsetX + zone.gridX * scale;
      const elev = typeof zone.elevation === 'number' && Number.isFinite(zone.elevation)
        ? zone.elevation
        : 0;
      const y = offsetY + zone.gridY * scale - Math.sign(elev) * Math.min(Math.abs(elev), 8) * 0.4;
      const w = zone.gridWidth * scale;
      const h = zone.gridHeight * scale;
      if (
        !Number.isFinite(x) || !Number.isFinite(y)
        || !Number.isFinite(w) || !Number.isFinite(h)
      ) {
        continue;
      }
      const g = new Graphics();

      let color = 0x888888;
      if (zone.parentDistrictId) {
        const idx = districts.findIndex((d) => d.id === zone.parentDistrictId);
        color = DISTRICT_COLORS[idx % DISTRICT_COLORS.length] ?? 0x888888;
      }

      const alpha = elev > 0 ? 0.7 : elev < 0 ? 0.35 : 0.5;
      g.rect(x, y, w, h).fill({ color, alpha });
      g.rect(x, y, w, h).stroke({ width: 1, color: 0xcccccc, alpha: 0.8 });
      this.container.addChild(g);
    }

    // Viewport indicator — filled hairline so it reads on mid-luminance fills.
    if (
      viewportRect
      && Number.isFinite(viewportRect.x) && Number.isFinite(viewportRect.y)
      && Number.isFinite(viewportRect.w) && Number.isFinite(viewportRect.h)
      && viewportRect.w > 0 && viewportRect.h > 0
    ) {
      const vx = offsetX + viewportRect.x * scale;
      const vy = offsetY + viewportRect.y * scale;
      const vw = viewportRect.w * scale;
      const vh = viewportRect.h * scale;
      if (
        Number.isFinite(vx) && Number.isFinite(vy)
        && Number.isFinite(vw) && Number.isFinite(vh)
      ) {
        const vg = new Graphics();
        vg.label = 'viewportRect';
        vg.rect(vx, vy, vw, vh).fill({ color: 0xffffff, alpha: 0.12 });
        vg.rect(vx, vy, vw, vh).stroke({ width: 1, color: 0x4a9eff, alpha: 1 });
        this.container.addChild(vg);
      }
    }
  }
}
