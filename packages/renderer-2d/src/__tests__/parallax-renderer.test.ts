// parallax-renderer.test.ts — INF-FT-005 ParallaxRenderer

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  destroyCalls,
  fillCalls,
  mockCache,
  MOCK_TEXTURE_EMPTY,
  MOCK_TEXTURE_LOADED,
} = vi.hoisted(() => ({
  destroyCalls: [] as Array<{ kind: string; opts: unknown }>,
  fillCalls: [] as Array<{ color?: number; alpha?: number }>,
  mockCache: new Map<string, unknown>(),
  MOCK_TEXTURE_EMPTY: { label: 'EMPTY' },
  MOCK_TEXTURE_LOADED: { label: 'LOADED' },
}));

vi.mock('pixi.js', () => {
  class MockContainer {
    children: unknown[] = [];
    layerId?: string;
    scrollFactor?: number;
    x = 0;
    y = 0;
    position = {
      set: (x: number, y: number) => {
        (this as unknown as MockContainer).x = x;
        (this as unknown as MockContainer).y = y;
      },
    };
    addChild(child: unknown) { this.children.push(child); return child; }
    removeChildren(): unknown[] {
      const removed = this.children;
      this.children = [];
      return removed;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Container', opts }); }
  }
  class MockGraphics {
    isPlaceholder = true;
    rect() { return this; }
    fill(opts?: { color?: number; alpha?: number }) {
      fillCalls.push(opts ?? {});
      return this;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Graphics', opts }); }
  }
  class MockSprite {
    width = 0;
    height = 0;
    src?: string;
    texture: unknown = MOCK_TEXTURE_LOADED;
    static from(src: string) {
      const s = new MockSprite();
      s.src = src;
      s.texture = mockCache.get(src) ?? MOCK_TEXTURE_EMPTY;
      return s;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Sprite', opts }); }
  }
  const MockAssets = { cache: mockCache };
  const MockTexture = { EMPTY: MOCK_TEXTURE_EMPTY };
  return {
    Assets: MockAssets,
    Container: MockContainer,
    Graphics: MockGraphics,
    Sprite: MockSprite,
    Texture: MockTexture,
  };
});

import { ParallaxRenderer } from '../parallax-renderer.js';
import type { AssetEntry, Zone } from '@world-forge/schema';

function zoneWithLayers(id: string, layers: Zone['parallaxLayers'], gridX = 0, gridY = 0): Zone {
  return {
    id,
    name: id,
    gridX,
    gridY,
    gridWidth: 4,
    gridHeight: 3,
    parallaxLayers: layers,
  } as unknown as Zone;
}

describe('ParallaxRenderer', () => {
  let renderer: ParallaxRenderer;

  beforeEach(() => {
    destroyCalls.length = 0;
    fillCalls.length = 0;
    mockCache.clear();
    renderer = new ParallaxRenderer({ tileSize: 32 });
  });

  it('getDiagnostics reports className and tracks destroy', () => {
    const d = renderer.getDiagnostics();
    expect(d.className).toBe('ParallaxRenderer');
    expect(d.destroyed).toBe(false);
    expect(d.childCount).toBe(0);
    renderer.destroy();
    expect(renderer.getDiagnostics().destroyed).toBe(true);
  });

  it('draws two layers far-first (higher depth first in children)', () => {
    const zones = [zoneWithLayers('z1', [
      { id: 'near', depth: 10, assetRef: 'missing', scrollFactor: 0.8 },
      { id: 'far', depth: 100, assetRef: 'missing', scrollFactor: 0.2 },
    ])];
    renderer.update(zones, []);
    expect(renderer.container.children).toHaveLength(2);
    const ids = renderer.container.children.map((c) => (c as { layerId?: string }).layerId);
    expect(ids).toEqual(['far', 'near']);
  });

  it('far layer moves less than near layer under the same pan (F-bf006015)', () => {
    const zones = [zoneWithLayers('z1', [
      { id: 'near', depth: 10, assetRef: 'missing', scrollFactor: 0.8 },
      { id: 'far', depth: 100, assetRef: 'missing', scrollFactor: 0.2 },
    ])];
    renderer.update(zones, []);
    renderer.applyPan(100, 50);
    const byId = new Map(
      renderer.container.children.map((c) => {
        const n = c as unknown as { layerId: string; x: number; y: number };
        return [n.layerId, n];
      }),
    );
    const far = byId.get('far')!;
    const near = byId.get('near')!;
    // zone origin is (0,0); pan 100/50 × scrollFactor
    expect(far.x).toBe(20);
    expect(far.y).toBe(10);
    expect(near.x).toBe(80);
    expect(near.y).toBe(40);
    expect(Math.abs(far.x)).toBeLessThan(Math.abs(near.x));
  });

  it('uses a Sprite when the asset texture is cached and non-EMPTY, else a tinted placeholder rect (F-0916e79f)', () => {
    mockCache.set('bg/sky.png', MOCK_TEXTURE_LOADED);
    mockCache.set('bg/empty.png', MOCK_TEXTURE_EMPTY);
    const assets: AssetEntry[] = [
      { id: 'bg-sky', kind: 'background', label: 'Sky', path: '  bg/sky.png  ', tags: [] },
      { id: 'bg-uncached', kind: 'background', label: 'Uncached', path: 'bg/uncached.png', tags: [] },
      { id: 'bg-empty', kind: 'background', label: 'Empty', path: 'bg/empty.png', tags: [] },
    ];
    const zones = [zoneWithLayers('z1', [
      { id: 'sky', depth: 80, assetRef: 'bg-sky', scrollFactor: 0.1 },
      { id: 'uncached', depth: 50, assetRef: 'bg-uncached', scrollFactor: 0.2 },
      { id: 'empty', depth: 30, assetRef: 'bg-empty', scrollFactor: 0.3 },
      { id: 'fog', depth: 20, assetRef: 'no-such', scrollFactor: 0.4 },
    ])];
    renderer.update(zones, assets);
    const sky = renderer.container.children.find((c) => (c as { layerId?: string }).layerId === 'sky') as { children: Array<{ src?: string; isPlaceholder?: boolean }> };
    const uncached = renderer.container.children.find((c) => (c as { layerId?: string }).layerId === 'uncached') as { children: Array<{ src?: string; isPlaceholder?: boolean }> };
    const empty = renderer.container.children.find((c) => (c as { layerId?: string }).layerId === 'empty') as { children: Array<{ src?: string; isPlaceholder?: boolean }> };
    const fog = renderer.container.children.find((c) => (c as { layerId?: string }).layerId === 'fog') as { children: Array<{ src?: string; isPlaceholder?: boolean }> };
    expect(sky.children[0].src).toBe('bg/sky.png');
    expect(uncached.children[0].src).toBeUndefined();
    expect(uncached.children[0].isPlaceholder).toBe(true);
    expect(empty.children[0].src).toBeUndefined();
    expect(empty.children[0].isPlaceholder).toBe(true);
    expect(fog.children[0].src).toBeUndefined();
    expect(fog.children[0].isPlaceholder).toBe(true);
  });

  it('F-0916e79f: guards non-finite depth, scrollFactor, and pan coordinates', () => {
    const zones = [zoneWithLayers('z1', [
      { id: 'bad-depth', depth: Number.NaN, assetRef: 'missing', scrollFactor: Number.NaN },
    ])];
    renderer.update(zones, [], { x: Number.NaN, y: Number.POSITIVE_INFINITY });
    expect(fillCalls).toHaveLength(1);
    expect(typeof fillCalls[0].color).toBe('number');
    expect(Number.isFinite(fillCalls[0].color)).toBe(true);

    renderer.applyPan(100, 50);
    renderer.applyPan(Number.NaN, Number.NEGATIVE_INFINITY);
    const child = renderer.container.children[0] as unknown as { x: number; y: number };
    expect(Number.isFinite(child.x)).toBe(true);
    expect(Number.isFinite(child.y)).toBe(true);
  });

  it('setShowParallax(false) draws nothing after update', () => {
    const zones = [zoneWithLayers('z1', [
      { id: 'far', depth: 100, assetRef: 'missing', scrollFactor: 0.2 },
    ])];
    renderer.setShowParallax(false);
    renderer.update(zones, []);
    expect(renderer.container.children).toHaveLength(0);
  });

  it('destroys previous children on re-update', () => {
    const zones = [zoneWithLayers('z1', [
      { id: 'far', depth: 100, assetRef: 'missing', scrollFactor: 0.2 },
    ])];
    renderer.update(zones, []);
    expect(destroyCalls.length).toBe(0);
    renderer.update(zones, []);
    expect(destroyCalls.length).toBeGreaterThan(0);
  });
});
