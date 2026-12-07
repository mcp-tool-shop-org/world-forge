// diagnostics.test.ts — INF-B-008
// Verify every renderer exposes a consistent DiagnosticInfo shape, safe before
// and after destroy, and that class names match.

import { describe, it, expect, vi } from 'vitest';

vi.mock('pixi.js', () => {
  class MockContainer {
    children: unknown[] = [];
    x = 0;
    y = 0;
    position = { set: vi.fn() };
    scale = { set: vi.fn() };
    addChild(child: unknown) { this.children.push(child); }
    addChildAt() {}
    removeChild() {}
    removeChildren(): unknown[] {
      const removed = this.children;
      this.children = [];
      return removed;
    }
    destroy() {}
  }
  class MockGraphics {
    setStrokeStyle() { return this; }
    rect() { return this; }
    fill() { return this; }
    stroke() { return this; }
    circle() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    closePath() { return this; }
    destroy() {}
  }
  class MockText {
    text: string;
    style: unknown;
    position = { set: vi.fn() };
    constructor(opts: { text: string; style: unknown }) {
      this.text = opts.text;
      this.style = opts.style;
    }
    destroy() {}
  }
  class MockSprite {
    width = 0;
    height = 0;
    static from() { return new MockSprite(); }
    destroy() {}
  }
  class MockApplication {
    stage = new MockContainer();
    canvas = {} as HTMLCanvasElement;
    screen = { width: 800, height: 600 };
    async init() {}
    destroy() {}
  }
  return {
    Application: MockApplication,
    Assets: { cache: new Map() },
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
    Sprite: MockSprite,
    Texture: { EMPTY: {} },
  };
});

import { TileLayerRenderer } from '../tile-renderer.js';
import { EntityRenderer } from '../entity-renderer.js';
import { ConnectionRenderer } from '../connection-renderer.js';
import { MinimapRenderer } from '../minimap.js';
import { ZoneOverlayRenderer } from '../zone-renderer.js';
import { ParallaxRenderer } from '../parallax-renderer.js';
import { WorldViewport } from '../viewport.js';

describe('DiagnosticInfo shape (INF-B-008)', () => {
  it('TileLayerRenderer.getDiagnostics()', () => {
    const r = new TileLayerRenderer(32);
    const d = r.getDiagnostics();
    expect(d.className).toBe('TileLayerRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    const d2 = r.getDiagnostics();
    expect(d2.destroyed).toBe(true);
    expect(d2.className).toBe('TileLayerRenderer');
  });

  it('EntityRenderer.getDiagnostics()', () => {
    const r = new EntityRenderer(32);
    const d = r.getDiagnostics();
    expect(d.className).toBe('EntityRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    expect(r.getDiagnostics().destroyed).toBe(true);
  });

  it('ConnectionRenderer.getDiagnostics()', () => {
    const r = new ConnectionRenderer(32);
    const d = r.getDiagnostics();
    expect(d.className).toBe('ConnectionRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    expect(r.getDiagnostics().destroyed).toBe(true);
  });

  it('MinimapRenderer.getDiagnostics()', () => {
    const r = new MinimapRenderer({ size: 100, gridWidth: 10, gridHeight: 10 });
    const d = r.getDiagnostics();
    expect(d.className).toBe('MinimapRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    expect(r.getDiagnostics().destroyed).toBe(true);
  });

  it('ZoneOverlayRenderer.getDiagnostics()', () => {
    const r = new ZoneOverlayRenderer({ tileSize: 32 });
    const d = r.getDiagnostics();
    expect(d.className).toBe('ZoneOverlayRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    expect(r.getDiagnostics().destroyed).toBe(true);
  });

  it('ParallaxRenderer.getDiagnostics()', () => {
    const r = new ParallaxRenderer({ tileSize: 32 });
    const d = r.getDiagnostics();
    expect(d.className).toBe('ParallaxRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    r.destroy();
    expect(r.getDiagnostics().destroyed).toBe(true);
  });

  it('childCount reflects current container.children length', () => {
    const r = new EntityRenderer(32);
    r.update(
      [{ entityId: 'e1', zoneId: 'z1', role: 'npc' }],
      new Map([['z1', { x: 0, y: 0 }]]),
    );
    // F-9347649b: rest state is 1 graphic, no id label
    expect(r.getDiagnostics().childCount).toBe(1);
  });

  it('WorldViewport.getDiagnostics() before init, after init, and after destroy (F-0f41f51a)', async () => {
    const vp = new WorldViewport({
      width: 800, height: 600, gridWidth: 10, gridHeight: 10, tileSize: 32,
    });
    const before = vp.getDiagnostics();
    expect(before.className).toBe('WorldViewport');
    expect(before.destroyed).toBe(false);
    expect(before.childCount).toBe(0);

    const el = { appendChild: vi.fn() } as unknown as HTMLElement;
    await vp.init(el);
    const mounted = vp.getDiagnostics();
    expect(mounted.className).toBe('WorldViewport');
    expect(mounted.destroyed).toBe(false);
    expect(mounted.childCount).toBeGreaterThanOrEqual(0);

    vp.destroy();
    const after = vp.getDiagnostics();
    expect(after.destroyed).toBe(true);
    expect(after.className).toBe('WorldViewport');
  });
});
