// viewport.ts — PixiJS viewport wrapper with camera controls

import { Application, Container, Graphics } from 'pixi.js';
import type { DiagnosticInfo } from './diagnostics.js';

/** Default grid stroke — ≥3:1 on navy 0x1a1a2e at this alpha (F-87de2dd9). */
export const DEFAULT_GRID_COLOR = 0x6e7681;
export const DEFAULT_GRID_ALPHA = 0.9;
/** Major grid line every N cells. */
export const GRID_MAJOR_EVERY = 8;
/** F-52c90207: cap rendered grid lines per axis so extreme dimensions stay bounded. */
const MAX_GRID_LINES = 4096;

export interface ViewportOptions {
  width: number;
  height: number;
  gridWidth: number;
  gridHeight: number;
  tileSize: number;
  backgroundColor?: number;
  /** Grid overlay stroke color. Default 0x6e7681. */
  gridColor?: number;
  /** Grid overlay stroke alpha. Default 0.9. Major lines use min(1, alpha + 0.1). */
  gridAlpha?: number;
  /** Device pixel ratio / render resolution. Defaults to window.devicePixelRatio (or 1). */
  resolution?: number;
  /** Accessible label applied to the canvas element when unset. */
  ariaLabel?: string;
}

export class WorldViewport {
  app: Application;
  world: Container;
  private gridOverlay: Graphics | null = null;
  private _showGrid = true;
  private _zoom = 1;
  private _panX = 0;
  private _panY = 0;
  private opts: ViewportOptions;
  private _initialized = false;
  private _initializing = false;
  private _destroyed = false;
  private _destroyedWarned = false;
  private _worldDestroyed = false;

  constructor(opts: ViewportOptions) {
    this.opts = opts;
    this.app = new Application();
    this.world = new Container();
  }

  /**
   * INF-B-003: Guard used by every public method. Returns true if the viewport
   * has been destroyed, and emits a single console.warn the first time it fires
   * so log floods don't drown out the signal.
   */
  private warnIfDestroyed(method: string): boolean {
    if (!this._destroyed) return false;
    if (!this._destroyedWarned) {
      this._destroyedWarned = true;
      console.warn(
        `WorldViewport.${method}: viewport has been destroyed — subsequent calls will be ignored. Create a new WorldViewport instance to continue.`,
      );
    }
    return true;
  }

  async init(container: HTMLElement): Promise<void> {
    // F-03dd3ea3: destroy() is terminal — the Pixi Application is already torn
    // down. Re-init must not call app.init() on it, and must not tell the
    // caller to "call destroy() first" after they already did.
    if (this._destroyed) {
      throw new Error(
        'WorldViewport has been destroyed — construct a new WorldViewport to continue.',
      );
    }
    // INF-B-002: init() is one-shot — double-init leaks the PixiJS Application
    // and re-parents the world container, producing subtle, hard-to-debug bugs.
    if (this._initialized || this._initializing) {
      throw new Error(
        'WorldViewport already initialized — call destroy() first or instantiate a new viewport.',
      );
    }
    this._initializing = true;
    try {
      if (
        !Number.isFinite(this.opts.width) || this.opts.width <= 0
        || !Number.isFinite(this.opts.height) || this.opts.height <= 0
      ) {
        throw new Error(
          `WorldViewport.init: width (${this.opts.width}) and height (${this.opts.height}) must be finite numbers > 0.`,
        );
      }
      const rawResolution = this.opts.resolution;
      const defaultResolution =
        typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
          ? window.devicePixelRatio
          : 1;
      const resolution = typeof rawResolution === 'number' && Number.isFinite(rawResolution) && rawResolution > 0
        ? rawResolution
        : defaultResolution;
      try {
        await this.app.init({
          width: this.opts.width,
          height: this.opts.height,
          backgroundColor: this.opts.backgroundColor ?? 0x1a1a2e,
          antialias: true,
          resolution,
          autoDensity: true,
          resizeTo: container,
        });
      } catch (err) {
        // F-fd76f08c: callers that print err.message never saw the WebGL/GPU
        // reason when it lived only on Error.cause.
        const causeMessage = err instanceof Error ? err.message : String(err);
        throw new Error(
          `WorldViewport failed to initialize PixiJS Application (${this.opts.width}x${this.opts.height}): ${causeMessage}. Check WebGL/GPU availability and that the container is in the document.`,
          { cause: err },
        );
      }
      if (this._destroyed) {
        this.app.destroy(true, { children: true, texture: true, textureSource: true });
        this.destroyUnparentedWorld();
        throw new Error(
          'WorldViewport has been destroyed — construct a new WorldViewport to continue.',
        );
      }
      const canvasEl = this.app.canvas as HTMLCanvasElement | undefined;
      if (canvasEl) {
        if (canvasEl.style) {
          canvasEl.style.display = 'block';
        }
        const ariaLabel = this.opts.ariaLabel ?? 'World Forge 2D map viewport';
        if (typeof canvasEl.getAttribute === 'function' && typeof canvasEl.setAttribute === 'function') {
          if (!canvasEl.getAttribute('role')) {
            canvasEl.setAttribute('role', 'img');
          }
          if (!canvasEl.getAttribute('aria-label')) {
            canvasEl.setAttribute('aria-label', ariaLabel);
          }
        } else {
          const fallbackCanvas = canvasEl as unknown as { role?: string; ariaLabel?: string };
          if (!fallbackCanvas.role) {
            fallbackCanvas.role = 'img';
          }
          if (!fallbackCanvas.ariaLabel) {
            fallbackCanvas.ariaLabel = ariaLabel;
          }
        }
      }
      try {
        container.appendChild(this.app.canvas as HTMLCanvasElement);
      } catch (err) {
        // F-99bd3aa5: app.init() succeeded but mount failed. Tear down the live
        // Application so a retry of init() does not call app.init() twice (the
        // INF-B-002 one-shot guard only looks at _initialized, which is still
        // false here) and so GPU/canvas resources are not leaked until destroy().
        this.app.destroy(true, { children: true, texture: true, textureSource: true });
        this.app = new Application();
        throw new Error(
          'Failed to mount World Forge viewport — check that the container element is attached to the DOM.',
          { cause: err },
        );
      }
      if (this._destroyed) {
        const canvasEl = this.app.canvas as HTMLCanvasElement | undefined;
        if (canvasEl?.parentNode === container) {
          container.removeChild(canvasEl);
        }
        this.app.destroy(true, { children: true, texture: true, textureSource: true });
        this.destroyUnparentedWorld();
        throw new Error(
          'WorldViewport has been destroyed — construct a new WorldViewport to continue.',
        );
      }
      this.app.stage.addChild(this.world);
      this.drawGrid();
      this._initialized = true;
    } finally {
      this._initializing = false;
    }
  }

  /**
   * INF-B-002: Returns true once init() has completed successfully. Consumers
   * use this to decide whether it's safe to hand the viewport off to renderers.
   */
  isMounted(): boolean {
    return this._initialized && !this._destroyed;
  }

  /**
   * INF-B-008: Lifecycle observability. Safe to call at any time, including
   * before init() and after destroy(). Never mutates state.
   */
  getDiagnostics(): DiagnosticInfo {
    return {
      className: 'WorldViewport',
      destroyed: this._destroyed,
      childCount: Array.isArray(this.world.children) ? this.world.children.length : 0,
    };
  }

  private drawGrid(): void {
    if (this.gridOverlay) {
      this.world.removeChild(this.gridOverlay);
      this.gridOverlay.destroy();
      this.gridOverlay = null;
    }
    if (!this._showGrid) return;

    const { gridWidth, gridHeight, tileSize } = this.opts;
    // F-52c90207: skip grid rendering on non-finite or non-positive dimensions.
    if (
      !Number.isFinite(gridWidth) || gridWidth <= 0
      || !Number.isFinite(gridHeight) || gridHeight <= 0
      || !Number.isFinite(tileSize) || tileSize <= 0
    ) {
      return;
    }

    const g = new Graphics();
    const color = this.opts.gridColor ?? DEFAULT_GRID_COLOR;
    const rawAlpha = this.opts.gridAlpha;
    const alpha = typeof rawAlpha === 'number' && Number.isFinite(rawAlpha)
      ? Math.max(0, Math.min(1, rawAlpha))
      : DEFAULT_GRID_ALPHA;
    // F-87de2dd9: screen-space hairline so zoom does not hide or fatten lines.
    const hairline = 1 / this._zoom;
    const majorAlpha = Math.min(1, alpha + 0.1);

    const stepX = Math.max(1, Math.ceil(gridWidth / MAX_GRID_LINES));
    const stepY = Math.max(1, Math.ceil(gridHeight / MAX_GRID_LINES));
    const maxW = gridWidth * tileSize;
    const maxH = gridHeight * tileSize;
    if (!Number.isFinite(maxW) || !Number.isFinite(maxH)) {
      return;
    }

    const isMajor = (i: number, max: number): boolean =>
      i === 0 || i === max || i % GRID_MAJOR_EVERY === 0;

    let drewMinor = false;
    for (let x = 0; x <= gridWidth; x += stepX) {
      if (isMajor(x, gridWidth)) continue;
      g.moveTo(x * tileSize, 0);
      g.lineTo(x * tileSize, maxH);
      drewMinor = true;
    }
    for (let y = 0; y <= gridHeight; y += stepY) {
      if (isMajor(y, gridHeight)) continue;
      g.moveTo(0, y * tileSize);
      g.lineTo(maxW, y * tileSize);
      drewMinor = true;
    }
    if (drewMinor) {
      g.stroke({ width: hairline, color, alpha });
    }

    let drewMajor = false;
    for (let x = 0; x <= gridWidth; x += stepX) {
      if (!isMajor(x, gridWidth)) continue;
      g.moveTo(x * tileSize, 0);
      g.lineTo(x * tileSize, maxH);
      drewMajor = true;
    }
    if ((gridWidth % stepX) !== 0) {
      g.moveTo(maxW, 0);
      g.lineTo(maxW, maxH);
      drewMajor = true;
    }
    for (let y = 0; y <= gridHeight; y += stepY) {
      if (!isMajor(y, gridHeight)) continue;
      g.moveTo(0, y * tileSize);
      g.lineTo(maxW, y * tileSize);
      drewMajor = true;
    }
    if ((gridHeight % stepY) !== 0) {
      g.moveTo(0, maxH);
      g.lineTo(maxW, maxH);
      drewMajor = true;
    }
    if (drewMajor) {
      g.stroke({ width: hairline, color, alpha: majorAlpha });
    }

    this.gridOverlay = g;
    this.world.addChildAt(g, 0);
  }

  pan(dx: number, dy: number): void {
    if (this.warnIfDestroyed('pan')) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this._panX += dx;
    this._panY += dy;
    this.world.position.set(this._panX, this._panY);
  }

  /** Current pan X in screen pixels. Drive ParallaxRenderer.applyPan from this. */
  get panX(): number {
    return this._panX;
  }

  /** Current pan Y in screen pixels. Drive ParallaxRenderer.applyPan from this. */
  get panY(): number {
    return this._panY;
  }

  zoom(factor: number): void {
    if (this.warnIfDestroyed('zoom')) return;
    if (!Number.isFinite(factor) || factor <= 0) return;
    this._zoom = Math.max(0.1, Math.min(5, this._zoom * factor));
    this.world.scale.set(this._zoom);
    // Hairline width is 1/zoom — redraw so the overlay stays 1px on screen.
    this.drawGrid();
  }

  centerOnTile(gridX: number, gridY: number): void {
    if (this.warnIfDestroyed('centerOnTile')) return;
    if (!Number.isFinite(gridX) || !Number.isFinite(gridY)) return;
    const { tileSize } = this.opts;
    if (!Number.isFinite(tileSize) || tileSize <= 0) return;
    const screenW = this._initialized ? this.app.screen.width : this.opts.width;
    const screenH = this._initialized ? this.app.screen.height : this.opts.height;
    if (!Number.isFinite(screenW) || !Number.isFinite(screenH)) return;
    const cx = screenW / 2;
    const cy = screenH / 2;
    this._panX = cx - gridX * tileSize * this._zoom;
    this._panY = cy - gridY * tileSize * this._zoom;
    this.world.position.set(this._panX, this._panY);
  }

  set showGrid(v: boolean) {
    if (this.warnIfDestroyed('showGrid')) return;
    this._showGrid = v;
    this.drawGrid();
  }

  get showGrid(): boolean {
    if (this.warnIfDestroyed('showGrid')) return this._showGrid;
    return this._showGrid;
  }

  set gridColor(v: number) {
    if (this.warnIfDestroyed('gridColor')) return;
    this.opts.gridColor = v;
    this.drawGrid();
  }

  get gridColor(): number {
    return this.opts.gridColor ?? DEFAULT_GRID_COLOR;
  }

  set gridAlpha(v: number) {
    if (this.warnIfDestroyed('gridAlpha')) return;
    if (!Number.isFinite(v)) return;
    this.opts.gridAlpha = Math.max(0, Math.min(1, v));
    this.drawGrid();
  }

  get gridAlpha(): number {
    const raw = this.opts.gridAlpha;
    return typeof raw === 'number' && Number.isFinite(raw)
      ? Math.max(0, Math.min(1, raw))
      : DEFAULT_GRID_ALPHA;
  }

  get zoomLevel(): number {
    if (this.warnIfDestroyed('zoomLevel')) return this._zoom;
    return this._zoom;
  }

  /**
   * F-6e1b2c4d: PixiJS v8's `Application.destroy(rendererDestroyOptions, options)`
   * takes two independent parameters — the first tears down the
   * renderer/canvas, the second controls whether the stage's children are
   * recursively destroyed. Passing only `true` left `options` at its default
   * `false`, so `this.world` (where every sibling renderer's container is
   * mounted — see the `world` field) and `gridOverlay` never had their
   * GPU-side resources released. Every sibling renderer in this package
   * (TileLayerRenderer, ZoneOverlayRenderer, EntityRenderer,
   * ConnectionRenderer, MinimapRenderer, DiagnosticsOverlay) already calls
   * `this.container.destroy({ children: true })` — this is the equivalent
   * for the Application-level destroy.
   */
  private destroyUnparentedWorld(): void {
    if (this._worldDestroyed) return;
    if (!this.world.parent) {
      this._worldDestroyed = true;
      this.world.destroy({ children: true });
    }
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    // F-41e182c6: PixiJS v8 Application.destroy() throws TypeError (_cancelResize)
    // when called before app.init() completes. Only destroy `this.app` once
    // initialized (in-flight init() tears down `this.app` in its post-await
    // `if (this._destroyed)` guard), and always release `this.world` when it
    // was never parented onto `this.app.stage`.
    if (this._initialized) {
      const worldDetached = this.world.parent === null;
      this._worldDestroyed = true;
      this.app.destroy(true, { children: true, texture: true, textureSource: true });
      if (worldDetached) {
        this.world.destroy({ children: true });
      }
    } else {
      this.destroyUnparentedWorld();
    }
  }
}
