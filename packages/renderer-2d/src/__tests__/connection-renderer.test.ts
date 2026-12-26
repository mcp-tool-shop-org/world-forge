// connection-renderer.test.ts — tests for ConnectionRenderer leak-free cleanup (INF-A-003)

import { describe, it, expect, vi, beforeEach } from 'vitest';

const destroyCalls: Array<{ kind: string; opts: unknown }> = [];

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
    commands: Array<{ op: string; x?: number; y?: number }> = [];
    setStrokeStyle() { return this; }
    moveTo(x?: number, y?: number) { this.commands.push({ op: 'moveTo', x, y }); return this; }
    lineTo(x?: number, y?: number) { this.commands.push({ op: 'lineTo', x, y }); return this; }
    lastStroke: { width?: number; color?: number; alpha?: number } | undefined;
    stroke(style?: { width?: number; color?: number; alpha?: number }) {
      this.lastStroke = style;
      this.commands.push({ op: 'stroke' });
      return this;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Graphics', opts }); }
  }
  return { Container: MockContainer, Graphics: MockGraphics };
});

import { ConnectionRenderer } from '../connection-renderer.js';
import type { Zone, ZoneConnection } from '@world-forge/schema';

function zone(id: string, gridX: number, gridY: number): Zone {
  return {
    id,
    name: `Zone ${id}`,
    gridX,
    gridY,
    gridWidth: 4,
    gridHeight: 4,
    biome: 'forest',
    mood: 'calm',
    lightingPreset: 'daylight',
  } as unknown as Zone;
}

describe('ConnectionRenderer', () => {
  let renderer: ConnectionRenderer;
  const zones: Zone[] = [zone('a', 0, 0), zone('b', 10, 10), zone('c', 20, 0)];

  beforeEach(() => {
    destroyCalls.length = 0;
    renderer = new ConnectionRenderer(32);
  });

  it('renders connections without error', () => {
    const conns: ZoneConnection[] = [
      { fromZoneId: 'a', toZoneId: 'b', bidirectional: true } as unknown as ZoneConnection,
      { fromZoneId: 'b', toZoneId: 'c', bidirectional: false } as unknown as ZoneConnection,
    ];
    renderer.update(zones, conns);
    // 1 Graphics per connection
    expect(renderer.container.children.length).toBe(2);
    const solid = renderer.container.children[0] as unknown as {
      lastStroke?: { color?: number; alpha?: number };
    };
    expect(solid.lastStroke?.color).toBe(0xb0b0b0);
    expect(solid.lastStroke?.alpha).toBe(0.9);
  });

  it('skips connections when from or to zone is missing', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const conns: ZoneConnection[] = [
      { fromZoneId: 'ghost', toZoneId: 'a', bidirectional: true } as unknown as ZoneConnection,
      { fromZoneId: 'a', toZoneId: 'ghost', bidirectional: true } as unknown as ZoneConnection,
    ];
    renderer.update(zones, conns);
    expect(renderer.container.children.length).toBe(0);
    expect(warnSpy).toHaveBeenCalledOnce();
    const msg = String(warnSpy.mock.calls[0][0]);
    expect(msg).toMatch(/ghost/);
    expect(msg).toMatch(/missing zone/);
    warnSpy.mockRestore();
  });

  it('draws a dashed segment (multiple moveTo/lineTo) when condition is set (F-7f5f8d32)', () => {
    const conns: ZoneConnection[] = [
      { fromZoneId: 'a', toZoneId: 'b', bidirectional: true, condition: 'flag:open' } as unknown as ZoneConnection,
    ];
    renderer.update(zones, conns);
    expect(renderer.container.children.length).toBe(1);
    const g = renderer.container.children[0] as unknown as { commands: Array<{ op: string }> };
    const moveToCount = g.commands.filter((c) => c.op === 'moveTo').length;
    const lineToCount = g.commands.filter((c) => c.op === 'lineTo').length;
    const strokeCount = g.commands.filter((c) => c.op === 'stroke').length;
    // A solid line would be 1 moveTo + 1 lineTo + 1 stroke. Dashed path
    // accumulates multiple moveTo/lineTo segments and issues 1 batched stroke (F-52c90207).
    expect(moveToCount).toBeGreaterThan(1);
    expect(lineToCount).toBeGreaterThan(1);
    expect(strokeCount).toBe(1);
    expect(moveToCount).toBe(lineToCount);
  });

  it('F-52c90207: bounds dashed connection segments on extreme/non-finite endpoints without hanging', () => {
    const extremeZones: Zone[] = [
      zone('origin', 0, 0),
      zone('far', 1_000_000, 1_000_000),
      zone('inf', Number.POSITIVE_INFINITY, 0),
    ];
    const conns: ZoneConnection[] = [
      { fromZoneId: 'origin', toZoneId: 'far', bidirectional: true, condition: 'flag:open' } as unknown as ZoneConnection,
      { fromZoneId: 'origin', toZoneId: 'inf', bidirectional: true, condition: 'flag:open' } as unknown as ZoneConnection,
    ];
    renderer.update(extremeZones, conns);
    const farG = renderer.container.children[0] as unknown as { commands: Array<{ op: string }> };
    const farMoves = farG.commands.filter((c) => c.op === 'moveTo').length;
    expect(farMoves).toBeGreaterThan(0);
    expect(farMoves).toBeLessThanOrEqual(4096);
    expect(farG.commands.filter((c) => c.op === 'stroke').length).toBe(1);

    // F-1efcad96: non-finite endpoint is skipped before allocating a Graphics child.
    expect(renderer.container.children).toHaveLength(1);
  });

  it('destroys previous Graphics on re-update to prevent leaks (INF-A-003)', () => {
    const conns: ZoneConnection[] = [
      { fromZoneId: 'a', toZoneId: 'b', bidirectional: true } as unknown as ZoneConnection,
      { fromZoneId: 'b', toZoneId: 'c', bidirectional: false } as unknown as ZoneConnection,
    ];
    renderer.update(zones, conns);
    expect(destroyCalls.length).toBe(0);
    expect(renderer.container.children.length).toBe(2);

    renderer.update(zones, [conns[0]]);
    const graphicsDestroyed = destroyCalls.filter((c) => c.kind === 'Graphics').length;
    expect(graphicsDestroyed).toBe(2);
    for (const call of destroyCalls) {
      expect(call.opts).toEqual({ children: true });
    }
    expect(renderer.container.children.length).toBe(1);
  });

  it('keeps container child count bounded across many updates (INF-A-003)', () => {
    const conns: ZoneConnection[] = [
      { fromZoneId: 'a', toZoneId: 'b', bidirectional: true } as unknown as ZoneConnection,
      { fromZoneId: 'b', toZoneId: 'c', bidirectional: false } as unknown as ZoneConnection,
    ];
    for (let i = 0; i < 10; i++) {
      renderer.update(zones, conns);
    }
    expect(renderer.container.children.length).toBe(2);
  });

  it('destroy() clears the container and prevents subsequent render leaks (INF-A-010)', () => {
    const conns: ZoneConnection[] = [
      { fromZoneId: 'a', toZoneId: 'b', bidirectional: true } as unknown as ZoneConnection,
      { fromZoneId: 'b', toZoneId: 'c', bidirectional: false } as unknown as ZoneConnection,
    ];
    renderer.update(zones, conns);
    expect(renderer.container.children.length).toBe(2);

    renderer.destroy();
    const containerDestroyed = destroyCalls.filter((c) => c.kind === 'Container');
    expect(containerDestroyed.length).toBe(1);
    expect(containerDestroyed[0].opts).toEqual({ children: true });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = renderer.container.children.length;
    renderer.update(zones, conns);
    expect(renderer.container.children.length).toBe(before);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/destroyed/);
    warnSpy.mockRestore();

    renderer.destroy();
    expect(destroyCalls.filter((c) => c.kind === 'Container').length).toBe(1);
  });
});
