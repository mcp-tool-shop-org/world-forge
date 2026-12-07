// viewport.test.ts — tests for WorldViewport init error handling (I-005)

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock pixi.js
vi.mock('pixi.js', () => {
  class MockContainer {
    children: unknown[] = [];
    position = { set: vi.fn() };
    scale = { set: vi.fn() };
    addChild(child: unknown) { this.children.push(child); return child; }
    addChildAt(child: unknown, index: number) {
      this.children.splice(index, 0, child);
      return child;
    }
    removeChild(child: unknown) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      return child;
    }
  }
  class MockGraphics {
    strokes: Array<{ width?: number; color?: number; alpha?: number }> = [];
    setStrokeStyle(s?: { width?: number; color?: number; alpha?: number }) {
      if (s) this.strokes.push(s);
      return this;
    }
    moveTo() { return this; }
    lineTo() { return this; }
    stroke(s?: { width?: number; color?: number; alpha?: number }) {
      if (s) this.strokes.push(s);
      return this;
    }
    destroy() {}
  }
  class MockApplication {
    stage = new MockContainer();
    canvas = {} as HTMLCanvasElement;
    screen = { width: 800, height: 600 };
    _initFn: (() => Promise<void>) | null = null;
    async init() {
      if (this._initFn) return this._initFn();
    }
    destroy() {}
  }
  return {
    Application: MockApplication,
    Container: MockContainer,
    Graphics: MockGraphics,
  };
});

import { WorldViewport, DEFAULT_GRID_COLOR, DEFAULT_GRID_ALPHA } from '../viewport.js';

function makeContainer(): HTMLElement {
  return {
    appendChild: vi.fn(),
  } as unknown as HTMLElement;
}

describe('WorldViewport', () => {
  const defaultOpts = {
    width: 800,
    height: 600,
    gridWidth: 30,
    gridHeight: 25,
    tileSize: 32,
  };

  it('initializes successfully with valid options', async () => {
    const vp = new WorldViewport(defaultOpts);
    const el = makeContainer();
    await expect(vp.init(el)).resolves.toBeUndefined();
  });

  it('wraps PixiJS init errors with context (I-005 / F-fd76f08c)', async () => {
    const vp = new WorldViewport(defaultOpts);
    // Force the underlying app.init to reject
    (vp.app as unknown as { _initFn: () => Promise<void> })._initFn = () =>
      Promise.reject(new Error('WebGL not supported'));

    const el = makeContainer();
    await expect(vp.init(el)).rejects.toThrow(
      /WorldViewport failed to initialize PixiJS Application \(800x600\): WebGL not supported\. Check WebGL\/GPU availability/,
    );
  });

  it('preserves original error as cause (I-005)', async () => {
    const vp = new WorldViewport(defaultOpts);
    const original = new Error('GPU context lost');
    (vp.app as unknown as { _initFn: () => Promise<void> })._initFn = () =>
      Promise.reject(original);

    const el = makeContainer();
    try {
      await vp.init(el);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as Error).cause).toBe(original);
      expect((err as Error).message).toContain('GPU context lost');
    }
  });

  it('pan updates world position', () => {
    const vp = new WorldViewport(defaultOpts);
    vp.pan(10, 20);
    expect(vp.world.position.set).toHaveBeenCalledWith(10, 20);
    vp.pan(5, -3);
    expect(vp.world.position.set).toHaveBeenCalledWith(15, 17);
  });

  it('zoom clamps between 0.1 and 5', () => {
    const vp = new WorldViewport(defaultOpts);
    vp.zoom(0.001); // extreme shrink
    expect(vp.zoomLevel).toBeCloseTo(0.1, 1);
    // Reset
    vp.zoom(50); // huge zoom -> clamp at 5
    expect(vp.zoomLevel).toBeLessThanOrEqual(5);
  });

  it('throws helpful error when container.appendChild fails (IB-004)', async () => {
    const vp = new WorldViewport(defaultOpts);
    const badContainer = {
      appendChild: () => { throw new Error('Node is not connected'); },
    } as unknown as HTMLElement;
    await expect(vp.init(badContainer)).rejects.toThrow(
      /Failed to mount World Forge viewport/,
    );
  });

  it('F-99bd3aa5: failed mount destroys the Application and leaves isMounted() false', async () => {
    const vp = new WorldViewport(defaultOpts);
    const spy = vi.spyOn(vp.app, 'destroy');
    const original = new Error('Node is not connected');
    const badContainer = {
      appendChild: () => { throw original; },
    } as unknown as HTMLElement;
    await expect(vp.init(badContainer)).rejects.toThrow(/Failed to mount World Forge viewport/);
    expect(spy).toHaveBeenCalled();
    const [rendererDestroyOptions, stageDestroyOptions] = spy.mock.calls[0];
    expect(rendererDestroyOptions).toBe(true);
    if (typeof stageDestroyOptions === 'object' && stageDestroyOptions !== null) {
      expect((stageDestroyOptions as { children?: boolean }).children).toBe(true);
    } else {
      expect(stageDestroyOptions).toBe(true);
    }
    expect(vp.isMounted()).toBe(false);
  });

  it('F-99bd3aa5: subsequent init() after a failed mount can recover', async () => {
    const vp = new WorldViewport(defaultOpts);
    const badContainer = {
      appendChild: () => { throw new Error('detached node'); },
    } as unknown as HTMLElement;
    await expect(vp.init(badContainer)).rejects.toThrow(/Failed to mount/);
    expect(vp.isMounted()).toBe(false);
    await expect(vp.init(makeContainer())).resolves.toBeUndefined();
    expect(vp.isMounted()).toBe(true);
  });

  it('preserves original DOM error as cause when mount fails (IB-004)', async () => {
    const vp = new WorldViewport(defaultOpts);
    const original = new Error('detached node');
    const badContainer = {
      appendChild: () => { throw original; },
    } as unknown as HTMLElement;
    try {
      await vp.init(badContainer);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as Error).cause).toBe(original);
    }
  });

  it('showGrid getter reflects setter', () => {
    const vp = new WorldViewport(defaultOpts);
    expect(vp.showGrid).toBe(true);
    vp.showGrid = false;
    expect(vp.showGrid).toBe(false);
  });

  it('F-87de2dd9: default grid stroke color/alpha pair is visible on navy', async () => {
    const vp = new WorldViewport(defaultOpts);
    await vp.init(makeContainer());
    const grid = vp.world.children[0] as unknown as { strokes: Array<{ width?: number; color?: number; alpha?: number }> };
    expect(grid.strokes.length).toBeGreaterThan(0);
    expect(grid.strokes.every((s) => s.color === DEFAULT_GRID_COLOR)).toBe(true);
    expect(grid.strokes.every((s) => (s.alpha ?? 0) >= DEFAULT_GRID_ALPHA)).toBe(true);
    expect(grid.strokes[0].width).toBeCloseTo(1, 5);
  });

  it('F-87de2dd9: grid hairline is 1/zoom and gridColor setter redraws', async () => {
    const vp = new WorldViewport(defaultOpts);
    await vp.init(makeContainer());
    vp.zoom(2);
    expect(vp.zoomLevel).toBeCloseTo(2, 5);
    const afterZoom = vp.world.children[0] as unknown as { strokes: Array<{ width?: number; color?: number }> };
    expect(afterZoom.strokes[0].width).toBeCloseTo(0.5, 5);

    vp.gridColor = 0x8b949e;
    expect(vp.gridColor).toBe(0x8b949e);
    const afterSet = vp.world.children[0] as unknown as { strokes: Array<{ color?: number }> };
    expect(afterSet.strokes.every((s) => s.color === 0x8b949e)).toBe(true);
  });

  describe('double-init guard (INF-B-002)', () => {
    it('throws a clear error when init() is called twice', async () => {
      const vp = new WorldViewport(defaultOpts);
      const el = makeContainer();
      await vp.init(el);
      await expect(vp.init(el)).rejects.toThrow(
        /WorldViewport already initialized/,
      );
    });

    it('isMounted() returns false before init and true after', async () => {
      const vp = new WorldViewport(defaultOpts);
      expect(vp.isMounted()).toBe(false);
      await vp.init(makeContainer());
      expect(vp.isMounted()).toBe(true);
    });

    it('isMounted() returns false after destroy', async () => {
      const vp = new WorldViewport(defaultOpts);
      await vp.init(makeContainer());
      vp.destroy();
      expect(vp.isMounted()).toBe(false);
    });

    it('does NOT set initialized flag if init fails', async () => {
      const vp = new WorldViewport(defaultOpts);
      (vp.app as unknown as { _initFn: () => Promise<void> })._initFn = () =>
        Promise.reject(new Error('boom'));
      await expect(vp.init(makeContainer())).rejects.toThrow();
      expect(vp.isMounted()).toBe(false);
    });
  });

  describe('re-init after destroy (F-03dd3ea3)', () => {
    it('init() after destroy() (post-init) throws the construct-new message and does not re-init Pixi', async () => {
      const vp = new WorldViewport(defaultOpts);
      await vp.init(makeContainer());
      vp.destroy();
      const initSpy = vi.spyOn(vp.app, 'init');
      await expect(vp.init(makeContainer())).rejects.toThrow(
        'WorldViewport has been destroyed — construct a new WorldViewport to continue.',
      );
      expect(initSpy).not.toHaveBeenCalled();
    });

    it('init() after destroy() (never inited) throws the construct-new message and does not call Pixi init', async () => {
      const vp = new WorldViewport(defaultOpts);
      vp.destroy();
      const initSpy = vi.spyOn(vp.app, 'init');
      await expect(vp.init(makeContainer())).rejects.toThrow(
        'WorldViewport has been destroyed — construct a new WorldViewport to continue.',
      );
      expect(initSpy).not.toHaveBeenCalled();
    });
  });

  describe('post-destroy guard (INF-B-003)', () => {
    it('pan is a no-op after destroy and warns once', () => {
      const vp = new WorldViewport(defaultOpts);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vp.destroy();
      vp.pan(10, 20);
      vp.pan(5, 5);
      vp.pan(-3, -3);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toMatch(/destroyed/);
      warnSpy.mockRestore();
    });

    it('zoom is a no-op after destroy', () => {
      const vp = new WorldViewport(defaultOpts);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vp.destroy();
      const before = vp.zoomLevel;
      vp.zoom(2);
      expect(vp.zoomLevel).toBe(before);
      warnSpy.mockRestore();
    });

    it('centerOnTile is a no-op after destroy', () => {
      const vp = new WorldViewport(defaultOpts);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vp.destroy();
      expect(() => vp.centerOnTile(5, 5)).not.toThrow();
      warnSpy.mockRestore();
    });

    it('showGrid setter is a no-op after destroy', () => {
      const vp = new WorldViewport(defaultOpts);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vp.destroy();
      const before = vp.showGrid;
      vp.showGrid = !before;
      expect(vp.showGrid).toBe(before);
      warnSpy.mockRestore();
    });

    it('zoomLevel getter warns once after destroy (R2D-A-001)', () => {
      const vp = new WorldViewport(defaultOpts);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vp.destroy();
      // Reading zoomLevel must emit the destroyed warning (asymmetry fix).
      const z1 = vp.zoomLevel;
      const z2 = vp.zoomLevel;
      const z3 = vp.zoomLevel;
      expect(z1).toBe(1);
      expect(z2).toBe(1);
      expect(z3).toBe(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toMatch(/zoomLevel/);
      expect(warnSpy.mock.calls[0][0]).toMatch(/destroyed/);
      warnSpy.mockRestore();
    });

    it('destroy is idempotent', () => {
      const vp = new WorldViewport(defaultOpts);
      const spy = vi.spyOn(vp.app, 'destroy');
      vp.destroy();
      vp.destroy();
      vp.destroy();
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('F-6e1b2c4d: destroy() recursively destroys stage children (this.world, gridOverlay), not just the renderer/canvas', () => {
      // PixiJS v8's Application.destroy(rendererDestroyOptions, options) takes
      // TWO independent params. `this.app.destroy(true)` alone leaves `options`
      // at its default `false`, so `this.stage.destroy(false)` never recurses
      // into children — this.world (where every sibling renderer's container
      // is mounted, per WorldViewport's own field doc) and the gridOverlay
      // Graphics leak their GPU-side resources on every destroy(). Every
      // sibling renderer in this package (TileLayerRenderer, ZoneOverlayRenderer,
      // EntityRenderer, ConnectionRenderer, MinimapRenderer, DiagnosticsOverlay)
      // already calls `this.container.destroy({ children: true })` — this
      // asserts WorldViewport does the equivalent through Application.destroy's
      // second parameter, not just that app.destroy was called at all (a bare
      // call-count spy, which is what this suite had before, cannot catch a
      // wrong-arguments regression — MockApplication.destroy() ignores args).
      const vp = new WorldViewport(defaultOpts);
      const spy = vi.spyOn(vp.app, 'destroy');
      vp.destroy();
      expect(spy).toHaveBeenCalledTimes(1);
      const [rendererDestroyOptions, stageDestroyOptions] = spy.mock.calls[0];
      // First arg: renderer/canvas teardown — unchanged behavior, still true.
      expect(rendererDestroyOptions).toBe(true);
      // Second arg: MUST request recursive children destruction. Accept either
      // `{ children: true, ... }` or a bare `true` (an even more aggressive
      // fix), but reject the bug's `undefined`/`false`/omitted second arg.
      if (typeof stageDestroyOptions === 'object' && stageDestroyOptions !== null) {
        expect((stageDestroyOptions as { children?: boolean }).children).toBe(true);
      } else {
        expect(stageDestroyOptions).toBe(true);
      }
    });
  });

  describe('F-82b1d3b2 & F-f4d26037: zoom validation, pre-init centerOnTile, and async init guards', () => {
    it('zoom ignores NaN, Infinity, 0, and negative factors without corrupting zoomLevel', () => {
      const vp = new WorldViewport(defaultOpts);
      vp.zoom(2);
      expect(vp.zoomLevel).toBeCloseTo(2, 5);
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
        vp.zoom(bad);
        expect(vp.zoomLevel).toBeCloseTo(2, 5);
      }
    });

    it('centerOnTile works safely before init() using opts dimensions', () => {
      const vp = new WorldViewport(defaultOpts);
      // Simulate PixiJS v8 getter throwing before init
      Object.defineProperty(vp.app, 'screen', {
        get() { throw new Error('Renderer not initialized'); },
      });
      expect(() => vp.centerOnTile(5, 5)).not.toThrow();
      expect(vp.panX).toBe(400 - 5 * 32);
      expect(vp.panY).toBe(300 - 5 * 32);
    });

    it('rejects concurrent init() calls while first init() is pending', async () => {
      const vp = new WorldViewport(defaultOpts);
      let resolveInit!: () => void;
      (vp.app as unknown as { _initFn: () => Promise<void> })._initFn = () =>
        new Promise<void>((res) => { resolveInit = res; });

      const el = makeContainer();
      const first = vp.init(el);
      await expect(vp.init(el)).rejects.toThrow(/WorldViewport already initialized/);
      resolveInit();
      await expect(first).resolves.toBeUndefined();
    });

    it('aborts mount and tears down app if destroy() is called during in-flight init()', async () => {
      const vp = new WorldViewport(defaultOpts);
      let resolveInit!: () => void;
      (vp.app as unknown as { _initFn: () => Promise<void> })._initFn = () =>
        new Promise<void>((res) => { resolveInit = res; });

      const el = makeContainer();
      const destroySpy = vi.spyOn(vp.app, 'destroy');
      const pending = vp.init(el);
      vp.destroy();
      resolveInit();

      await expect(pending).rejects.toThrow(/WorldViewport has been destroyed/);
      expect(el.appendChild).not.toHaveBeenCalled();
      expect(vp.app.stage.children).toHaveLength(0);
      expect(vp.isMounted()).toBe(false);
      expect(destroySpy).toHaveBeenCalled();
    });
  });
});
