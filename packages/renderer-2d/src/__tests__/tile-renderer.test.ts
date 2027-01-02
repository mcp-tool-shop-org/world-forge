// tile-renderer.test.ts — tests for TileLayerRenderer missing-tile warning (IB-003, IB-017)

import { describe, it, expect, vi } from 'vitest';

const destroyCalls: Array<{ kind: string; opts: unknown }> = [];
let graphicsAllocations = 0;

interface MockDrawRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color?: number;
  alpha?: number;
}

vi.mock('pixi.js', () => {
  class MockContainer {
    children: unknown[] = [];
    addChild(child: unknown) { this.children.push(child); }
    removeChildren(): unknown[] {
      const removed = this.children;
      this.children = [];
      return removed;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Container', opts }); }
  }
  class MockGraphics {
    x = 0;
    y = 0;
    alpha?: number;
    clearCount = 0;
    draws: MockDrawRect[] = [];
    private pendingRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    constructor() { graphicsAllocations += 1; }
    clear() {
      this.clearCount += 1;
      this.draws = [];
      this.pendingRects = [];
      return this;
    }
    rect(x?: number, y?: number, w = 0, h = 0) {
      if (x !== undefined) this.x = x;
      if (y !== undefined) this.y = y;
      this.pendingRects.push({ x: x ?? 0, y: y ?? 0, w, h });
      return this;
    }
    fill(arg?: { color?: number; alpha?: number }) {
      this.alpha = arg?.alpha;
      for (const r of this.pendingRects) {
        this.draws.push({ ...r, color: arg?.color, alpha: arg?.alpha });
      }
      this.pendingRects = [];
      return this;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Graphics', opts }); }
  }
  return { Container: MockContainer, Graphics: MockGraphics };
});

import { TileLayerRenderer } from '../tile-renderer.js';
import type { TileLayer, Tileset } from '@world-forge/schema';

function makeTileset(tiles: { id: string; tags: string[] }[]): Tileset {
  return {
    id: 'ts-1',
    name: 'Test Tileset',
    tileWidth: 32,
    tileHeight: 32,
    tiles: tiles.map((t) => ({
      id: t.id,
      tilesetId: 'ts-1',
      row: 0,
      col: 0,
      tags: t.tags,
      walkable: true,
      opacity: 1,
    })),
  };
}

describe('TileLayerRenderer', () => {
  it('renders tiles that exist in the tileset', () => {
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];
    renderer.update(layers, tilesets);
    // layerContainer is the only child of root container
    expect(renderer.container.children.length).toBe(1);
  });

  it('F-e3645c5a: offsets tile y by zone elevation', () => {
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 1, gridY: 2 }],
    }];
    renderer.update(layers, tilesets, [
      { gridX: 0, gridY: 0, gridWidth: 8, gridHeight: 8, elevation: 10 },
    ]);
    const layer = renderer.container.children[0] as { children: Array<{ y: number }> };
    expect(layer.children[0].y).toBe(2 * 32 - 8);
  });

  it('warns and skips when tileId is missing from all tilesets (IB-003)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'nonexistent-tile', gridX: 0, gridY: 0 }],
    }];
    renderer.update(layers, tilesets);

    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/nonexistent-tile/);
    warnSpy.mockRestore();
  });

  it('renders valid tiles and warns only for missing ones (IB-017)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'wall-1', tags: ['wall'] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Walls', zIndex: 1,
      tiles: [
        { tileId: 'wall-1', gridX: 0, gridY: 0 },
        { tileId: 'ghost-tile', gridX: 1, gridY: 0 },
        { tileId: 'wall-1', gridX: 2, gridY: 0 },
      ],
    }];
    renderer.update(layers, tilesets);

    // Only one warning for the ghost tile
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/ghost-tile/);
    warnSpy.mockRestore();
  });

  it('deduplicates repeated missing-tile warnings into a single aggregated message (R2D-B-003)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'wall-1', tags: ['wall'] }])];
    // 20 placements of ghost-a, 5 of ghost-b, 3 of ghost-c, sprinkled with 4 valid.
    const tiles: TileLayer['tiles'] = [];
    for (let i = 0; i < 20; i++) tiles.push({ tileId: 'ghost-a', gridX: i, gridY: 0 });
    for (let i = 0; i < 5; i++) tiles.push({ tileId: 'ghost-b', gridX: i, gridY: 1 });
    for (let i = 0; i < 3; i++) tiles.push({ tileId: 'ghost-c', gridX: i, gridY: 2 });
    for (let i = 0; i < 4; i++) tiles.push({ tileId: 'wall-1', gridX: i, gridY: 3 });
    const layers: TileLayer[] = [{ id: 'layer-flood', name: 'Flood', zIndex: 0, tiles }];
    renderer.update(layers, tilesets);

    expect(warnSpy).toHaveBeenCalledOnce();
    const msg = String(warnSpy.mock.calls[0][0]);
    // Each distinct tileId shows up once (deduped), with its count.
    expect(msg).toMatch(/ghost-a.*20 placement/);
    expect(msg).toMatch(/ghost-b.*5 placement/);
    expect(msg).toMatch(/ghost-c.*3 placement/);
    // Layer id should be attributed in the summary.
    expect(msg).toMatch(/layer-flood/);
    // Total = 28 missing.
    expect(msg).toMatch(/28 tile placement/);
    warnSpy.mockRestore();
  });

  it('skips tilesets whose tiles is not an array and still renders sibling tilesets (F-4cfcd60a)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const good = makeTileset([{ id: 'floor-1', tags: [] }]);
    const bad = {
      id: 'ts-truncated',
      name: 'Truncated',
      tileWidth: 32,
      tileHeight: 32,
      tiles: {} as unknown as Tileset['tiles'],
    };
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];
    expect(() => renderer.update(layers, [bad, good])).not.toThrow();
    expect(renderer.container.children.length).toBe(1);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/ts-truncated/);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/not an array/);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/got object/);
    warnSpy.mockRestore();
  });

  it('skips layers whose tiles is not an array and still renders sibling layers (F-c95fe6c0)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [
      {
        id: 'layer-truncated',
        name: 'Truncated',
        zIndex: 0,
        tiles: {} as unknown as TileLayer['tiles'],
      },
      {
        id: 'layer-good',
        name: 'Ground',
        zIndex: 1,
        tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
      },
    ];
    expect(() => renderer.update(layers, tilesets)).not.toThrow();
    expect(renderer.container.children.length).toBe(1);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/layer-truncated/);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/not an array/);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/got object/);
    warnSpy.mockRestore();
  });

  it('treats omitted/non-array tags as empty so a truncated tile still renders (F-4cfcd60a)', () => {
    const renderer = new TileLayerRenderer(32);
    const tilesets: Tileset[] = [{
      id: 'ts-1',
      name: 'No Tags',
      tileWidth: 32,
      tileHeight: 32,
      tiles: [{
        id: 'floor-1',
        tilesetId: 'ts-1',
        row: 0,
        col: 0,
        walkable: true,
        opacity: 1,
      } as Tileset['tiles'][number]],
    }];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];
    expect(() => renderer.update(layers, tilesets)).not.toThrow();
    expect(renderer.container.children.length).toBe(1);
  });

  it('handles empty layers without errors', () => {
    const renderer = new TileLayerRenderer(32);
    expect(() => renderer.update([], [])).not.toThrow();
    expect(renderer.container.children.length).toBe(0);
  });

  it('destroys removed layers on re-update so Graphics + Container objects do not leak (INF-B-001)', () => {
    destroyCalls.length = 0;
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [
        { tileId: 'floor-1', gridX: 0, gridY: 0 },
        { tileId: 'floor-1', gridX: 1, gridY: 0 },
      ],
    }];
    renderer.update(layers, tilesets);
    // First update: root container has 1 layerContainer, nothing destroyed yet.
    expect(destroyCalls.length).toBe(0);
    expect(renderer.container.children.length).toBe(1);

    // Removing layer-1 destroys its Container recursively so removed layers never leak.
    renderer.update([], tilesets);
    const containerDestroyed = destroyCalls.filter((c) => c.kind === 'Container');
    expect(containerDestroyed.length).toBe(1);
    expect(containerDestroyed[0].opts).toEqual({ children: true });
    expect(renderer.container.children.length).toBe(0);
  });

  it('keeps container child count bounded across many updates (INF-B-001)', () => {
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];
    for (let i = 0; i < 10; i++) {
      renderer.update(layers, tilesets);
    }
    expect(renderer.container.children.length).toBe(1);
  });

  it('destroy() clears the container and prevents subsequent render leaks (INF-A-012)', () => {
    destroyCalls.length = 0;
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];
    renderer.update(layers, tilesets);
    expect(renderer.container.children.length).toBe(1);

    renderer.destroy();
    const containerDestroyed = destroyCalls.filter((c) => c.kind === 'Container');
    expect(containerDestroyed.length).toBe(1);
    expect(containerDestroyed[0].opts).toEqual({ children: true });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = renderer.container.children.length;
    renderer.update(layers, tilesets);
    expect(renderer.container.children.length).toBe(before);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/destroyed/);
    warnSpy.mockRestore();

    renderer.destroy();
    expect(destroyCalls.filter((c) => c.kind === 'Container').length).toBe(1);
  });

  it('F-d7e0f28a: skips null/non-object entries, clamps opacity, guards NaN elevation, and attributes layer ids containing "::"', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new TileLayerRenderer(32);
    const tilesets = [
      null as unknown as Tileset,
      {
        id: 'ts-1',
        name: 'Mixed',
        tileWidth: 32,
        tileHeight: 32,
        tiles: [
          null as unknown as Tileset['tiles'][number],
          { id: 'no-opacity', tilesetId: 'ts-1', row: 0, col: 0, tags: [], walkable: true } as unknown as Tileset['tiles'][number],
          { id: 'over-opacity', tilesetId: 'ts-1', row: 0, col: 1, tags: [], walkable: true, opacity: 3.5 },
        ],
      },
    ];
    const layers = [
      null as unknown as TileLayer,
      {
        id: 'floor::upper',
        name: 'Upper',
        zIndex: 0,
        tiles: [
          null as unknown as TileLayer['tiles'][number],
          { tileId: 'no-opacity', gridX: 1, gridY: 2 },
          { tileId: 'over-opacity', gridX: 2, gridY: 2 },
          { tileId: 'stone::missing', gridX: 3, gridY: 2 },
        ],
      },
    ];
    renderer.update(layers, tilesets, [
      { gridX: 0, gridY: 0, gridWidth: 8, gridHeight: 8, elevation: Number.NaN },
    ]);

    const layerContainer = renderer.container.children[0] as unknown as { children: Array<{ draws: MockDrawRect[] }> };
    expect(layerContainer.children).toHaveLength(1);
    expect(layerContainer.children[0].draws).toHaveLength(2);
    expect(layerContainer.children[0].draws[0].y).toBe(64);
    expect(layerContainer.children[0].draws[0].alpha).toBe(1);
    expect(layerContainer.children[0].draws[1].alpha).toBe(1);

    expect(warnSpy).toHaveBeenCalledOnce();
    const msg = String(warnSpy.mock.calls[0][0]);
    expect(msg).toContain('layer "floor::upper" tileId "stone::missing" (1 placement)');
    warnSpy.mockRestore();
  });

  it('batches hundreds of tiles per layer into a single Graphics object', () => {
    graphicsAllocations = 0;
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([
      { id: 'floor-1', tags: [] },
      { id: 'wall-1', tags: ['wall'] },
      { id: 'water-1', tags: ['water'] },
    ])];
    const tiles: TileLayer['tiles'] = [];
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 15; y++) {
        const tileId = (x + y) % 3 === 0 ? 'wall-1' : (x + y) % 3 === 1 ? 'water-1' : 'floor-1';
        tiles.push({ tileId, gridX: x, gridY: y });
      }
    }
    const layers: TileLayer[] = [{ id: 'ground', name: 'Ground', zIndex: 0, tiles }];
    renderer.update(layers, tilesets);

    expect(graphicsAllocations).toBe(1);
    const layerContainer = renderer.container.children[0] as unknown as { children: Array<{ draws: MockDrawRect[] }> };
    expect(layerContainer.children).toHaveLength(1);
    expect(layerContainer.children[0].draws).toHaveLength(300);
  });

  it('reuses cached layer Container and Graphics via clear() across repeated updates without destroying', () => {
    destroyCalls.length = 0;
    graphicsAllocations = 0;
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [{ tileId: 'floor-1', gridX: 0, gridY: 0 }],
    }];

    renderer.update(layers, tilesets);
    const firstLayer = renderer.container.children[0] as unknown as { children: Array<{ clearCount: number }> };
    expect(graphicsAllocations).toBe(1);
    expect(firstLayer.children[0].clearCount).toBe(0);

    renderer.update(layers, tilesets);
    expect(graphicsAllocations).toBe(1);
    expect(destroyCalls).toHaveLength(0);
    expect(renderer.container.children[0]).toBe(firstLayer);
    expect(firstLayer.children[0].clearCount).toBe(1);
  });

  it('resolves zone elevation via spatial index with first-zone precedence and huge-zone overflow', () => {
    const renderer = new TileLayerRenderer(32);
    const tilesets = [makeTileset([{ id: 'floor-1', tags: [] }])];
    const layers: TileLayer[] = [{
      id: 'layer-1', name: 'Ground', zIndex: 0,
      tiles: [
        { tileId: 'floor-1', gridX: 2, gridY: 2 },
        { tileId: 'floor-1', gridX: 500, gridY: 500 },
      ],
    }];
    renderer.update(layers, tilesets, [
      { gridX: 0, gridY: 0, gridWidth: 5, gridHeight: 5, elevation: 10 },
      { gridX: 0, gridY: 0, gridWidth: 1000, gridHeight: 1000, elevation: 5 },
    ]);

    const layerContainer = renderer.container.children[0] as unknown as { children: Array<{ draws: MockDrawRect[] }> };
    const draws = layerContainer.children[0].draws;
    expect(draws).toHaveLength(2);
    // (2,2) hits zone[0] first -> elevation 10 -> offset -8
    expect(draws[0].y).toBe(2 * 32 - 8);
    // (500,500) hits huge overflow zone[1] -> elevation 5 -> offset -4
    expect(draws[1].y).toBe(500 * 32 - 4);
  });
});
