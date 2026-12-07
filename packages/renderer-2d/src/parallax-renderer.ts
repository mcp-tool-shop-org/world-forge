/**
 * parallax-renderer.ts — INF-FT-005: Parallax preview sub-renderer.
 *
 * Depth-sorted sprites (or tinted rects when the referenced asset has no path)
 * sit in this container, which consumers parent *behind* the gameplay
 * WorldViewport.world container. Each layer is scrolled by its scrollFactor
 * relative to WorldViewport pan so a far layer (low scrollFactor) moves less.
 */

import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { AssetEntry, ParallaxLayer, Zone } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';

export interface ParallaxRenderOptions {
  tileSize: number;
}

/** Neutral tints for placeholder rects, cycled by depth rank. */
const PLACEHOLDER_TINTS = [0x2a2a44, 0x3a3a5c, 0x4a4a70, 0x5a5a84];

interface LayerHandle {
  layerId: string;
  scrollFactor: number;
  baseX: number;
  baseY: number;
  container: Container;
}

export class ParallaxRenderer {
  container: Container;
  private opts: ParallaxRenderOptions;
  private destroyed = false;
  /** INF-FT-005: toggle for parallax visualization. Default on. */
  private showParallax = true;
  private panX = 0;
  private panY = 0;
  private layers: LayerHandle[] = [];

  constructor(opts: ParallaxRenderOptions) {
    this.opts = opts;
    this.container = new Container();
  }

  /**
   * INF-FT-005: Toggle 2.5D parallax visualization.
   * Default is `true`. When `false`, no backdrop layers are drawn.
   * Call `update()` afterward to re-render with the new flag.
   */
  setShowParallax(enabled: boolean): void {
    this.showParallax = enabled;
  }

  /**
   * Scroll every layer by `scrollFactor` relative to the WorldViewport pan.
   * Does not rebuild sprites — only repositions existing layer containers.
   * Far layers (lower scrollFactor) move less than near layers.
   */
  applyPan(panX: number, panY: number): void {
    if (this.destroyed) return;
    if (Number.isFinite(panX)) this.panX = panX;
    if (Number.isFinite(panY)) this.panY = panY;
    this.reposition();
  }

  update(
    zones: Zone[],
    assets: AssetEntry[],
    pan?: { x: number; y: number },
  ): void {
    if (this.destroyed) {
      console.warn('ParallaxRenderer.update: renderer has been destroyed — skipping. Create a new ParallaxRenderer instance to continue rendering.');
      return;
    }
    if (pan) {
      if (Number.isFinite(pan.x)) this.panX = pan.x;
      if (Number.isFinite(pan.y)) this.panY = pan.y;
    }
    const removed = this.container.removeChildren();
    for (const child of removed) child.destroy({ children: true });
    this.layers = [];

    if (!this.showParallax) return;

    const assetById = new Map<string, AssetEntry>();
    if (Array.isArray(assets)) {
      for (const a of assets) {
        if (a && typeof a === 'object' && typeof a.id === 'string') {
          assetById.set(a.id, a);
        }
      }
    }
    const collected: Array<{ zone: Zone; layer: ParallaxLayer }> = [];
    for (const zone of Array.isArray(zones) ? zones : []) {
      if (!zone || typeof zone !== 'object') continue;
      const list = Array.isArray(zone.parallaxLayers) ? zone.parallaxLayers : [];
      for (const layer of list) {
        if (layer && typeof layer === 'object') {
          collected.push({ zone, layer });
        }
      }
    }
    const safeDepthOf = (d: number): number => (Number.isFinite(d) ? d : 0);
    // Higher depth = further back = drawn first.
    collected.sort((a, b) => safeDepthOf(b.layer.depth) - safeDepthOf(a.layer.depth));

    const tileSize = Number.isFinite(this.opts.tileSize) && this.opts.tileSize > 0
      ? this.opts.tileSize
      : 32;
    for (const { zone, layer } of collected) {
      const layerContainer = new Container();
      const baseX = (Number.isFinite(zone.gridX) ? zone.gridX : 0) * tileSize;
      const baseY = (Number.isFinite(zone.gridY) ? zone.gridY : 0) * tileSize;
      const w = Math.max(1, Number.isFinite(zone.gridWidth) ? zone.gridWidth : 1) * tileSize;
      const h = Math.max(1, Number.isFinite(zone.gridHeight) ? zone.gridHeight : 1) * tileSize;

      const asset = assetById.get(layer.assetRef);
      const trimmedPath = typeof asset?.path === 'string' ? asset.path.trim() : '';
      const safeDepth = safeDepthOf(layer.depth);
      const safeScrollFactor = Number.isFinite(layer.scrollFactor) ? layer.scrollFactor : 0;

      // F-0916e79f: PixiJS v8 Sprite.from(path) only reads synchronous Assets.cache
      // and returns an invisible Texture.EMPTY sprite (with a cache-miss warning)
      // for unpreloaded paths. Only construct a Sprite when a real non-EMPTY
      // texture is already cached; otherwise fall back to the tinted placeholder rect.
      let sprite: Sprite | null = null;
      if (trimmedPath.length > 0 && Assets?.cache?.has(trimmedPath)) {
        const cached = Assets.cache.get(trimmedPath);
        if (cached && cached !== Texture.EMPTY) {
          const candidate = Sprite.from(trimmedPath);
          if (candidate.texture !== Texture.EMPTY) {
            sprite = candidate;
          } else {
            candidate.destroy();
          }
        }
      }

      if (sprite) {
        sprite.width = w;
        sprite.height = h;
        layerContainer.addChild(sprite);
      } else {
        const g = new Graphics();
        const tint = PLACEHOLDER_TINTS[Math.abs(Math.floor(safeDepth)) % PLACEHOLDER_TINTS.length];
        g.rect(0, 0, w, h).fill({ color: tint, alpha: 0.45 });
        layerContainer.addChild(g);
      }

      (layerContainer as Container & { layerId: string; scrollFactor: number }).layerId = layer.id;
      (layerContainer as Container & { layerId: string; scrollFactor: number }).scrollFactor = safeScrollFactor;
      this.layers.push({
        layerId: layer.id,
        scrollFactor: safeScrollFactor,
        baseX,
        baseY,
        container: layerContainer,
      });
      this.container.addChild(layerContainer);
    }
    this.reposition();
  }

  /**
   * INF-A-008: Tear down the renderer and release all PixiJS resources.
   * Idempotent — safe to call multiple times.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.layers = [];
    this.container.destroy({ children: true });
  }

  /**
   * INF-B-008: Lifecycle observability. Safe to call at any time, including
   * after destroy(). Never mutates state.
   */
  getDiagnostics(): DiagnosticInfo {
    return {
      className: 'ParallaxRenderer',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  private reposition(): void {
    const px = Number.isFinite(this.panX) ? this.panX : 0;
    const py = Number.isFinite(this.panY) ? this.panY : 0;
    for (const layer of this.layers) {
      const sf = Number.isFinite(layer.scrollFactor) ? layer.scrollFactor : 0;
      layer.container.position.set(
        layer.baseX + px * sf,
        layer.baseY + py * sf,
      );
    }
  }
}
