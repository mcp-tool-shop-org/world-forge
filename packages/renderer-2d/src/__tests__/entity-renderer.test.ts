// entity-renderer.test.ts — tests for EntityRenderer fallback behavior (I-004)

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Track destroy calls across all mock children so tests can assert leak-free cleanup (INF-A-002).
const destroyCalls: Array<{ kind: string; opts: unknown }> = [];

// Mock pixi.js before importing the module under test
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
    calls: string[] = [];
    fillArgs: unknown[] = [];
    circle() { this.calls.push('circle'); return this; }
    rect() { this.calls.push('rect'); return this; }
    moveTo() { this.calls.push('moveTo'); return this; }
    lineTo() { this.calls.push('lineTo'); return this; }
    closePath() { this.calls.push('closePath'); return this; }
    fill(arg?: unknown) { this.calls.push('fill'); this.fillArgs.push(arg); return this; }
    stroke() { this.calls.push('stroke'); return this; }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Graphics', opts }); }
  }
  class MockText {
    text: string;
    style: unknown;
    position = { set: vi.fn() };
    constructor(opts: { text: string; style: unknown }) {
      this.text = opts.text;
      this.style = opts.style;
    }
    destroy(opts?: unknown) { destroyCalls.push({ kind: 'Text', opts }); }
  }
  return { Container: MockContainer, Graphics: MockGraphics, Text: MockText };
});

import { EntityRenderer } from '../entity-renderer.js';
import type { EntityPlacement } from '@world-forge/schema';

describe('EntityRenderer', () => {
  let renderer: EntityRenderer;
  const zonePositions = new Map([['zone-1', { x: 0, y: 0 }]]);

  beforeEach(() => {
    destroyCalls.length = 0;
    renderer = new EntityRenderer(32);
  });

  it('renders known roles without error', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
      { entityId: 'enemy-1', zoneId: 'zone-1', role: 'enemy' },
      { entityId: 'merchant-1', zoneId: 'zone-1', role: 'merchant' },
    ];
    expect(() => renderer.update(entities, zonePositions)).not.toThrow();
    // F-9347649b: rest state is 1 child per entity (role mark only).
    expect(renderer.container.children.length).toBe(3);
  });

  it('uses fallback color/shape for unknown roles (I-004)', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'mystery-1', zoneId: 'zone-1', role: 'unknown-role' as EntityPlacement['role'] },
    ];
    // Should not throw even with an unrecognized role
    expect(() => renderer.update(entities, zonePositions)).not.toThrow();
    // Rest state: role mark only (no id label).
    expect(renderer.container.children.length).toBe(1);
  });

  it('uses fallback color/shape for prototype-key roles (F-b7a1f260)', () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
      expect(() =>
        renderer.update(
          [{ entityId: 'proto-1', zoneId: 'zone-1', role: key as EntityPlacement['role'] }],
          zonePositions,
        ),
      ).not.toThrow();
      const g = renderer.container.children[0] as unknown as { calls: string[]; fillArgs: unknown[] };
      expect(g.calls).toContain('circle');
      expect(g.fillArgs[0]).toBe(0xcccccc);
    }
  });

  it('warns and skips entities whose zoneId has no position (IB-002)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entities: EntityPlacement[] = [
      { entityId: 'lost-1', zoneId: 'zone-missing', role: 'npc' },
    ];
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(0);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/lost-1/);
    expect(warnSpy.mock.calls[0][0]).toMatch(/zone-missing/);
    warnSpy.mockRestore();
  });

  it('aggregates missing-zone warnings into one call (IB-017 / R2D-B-002)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entities: EntityPlacement[] = [
      { entityId: 'ghost-a', zoneId: 'bad-zone-1', role: 'npc' },
      { entityId: 'ghost-b', zoneId: 'bad-zone-2', role: 'enemy' },
    ];
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(0);
    // R2D-B-002: single aggregated warning, not one per entity.
    expect(warnSpy).toHaveBeenCalledOnce();
    const msg = String(warnSpy.mock.calls[0][0]);
    expect(msg).toMatch(/ghost-a/);
    expect(msg).toMatch(/ghost-b/);
    expect(msg).toMatch(/bad-zone-1/);
    expect(msg).toMatch(/bad-zone-2/);
    warnSpy.mockRestore();
  });

  it('clears previous children on each update', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
    ];
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(1);
    renderer.update([], zonePositions);
    expect(renderer.container.children.length).toBe(0);
  });

  it('destroys previous children on re-update to prevent leaks (INF-A-002)', () => {
    const first: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
      { entityId: 'enemy-1', zoneId: 'zone-1', role: 'enemy' },
    ];
    renderer.update(first, zonePositions);
    // First update: nothing to destroy (container was empty).
    expect(destroyCalls.length).toBe(0);
    expect(renderer.container.children.length).toBe(2); // 2 entities × role mark

    const second: EntityPlacement[] = [
      { entityId: 'npc-2', zoneId: 'zone-1', role: 'merchant' },
    ];
    renderer.update(second, zonePositions);
    // Second update should destroy the 2 previous Graphics (no rest-state Text)
    // and pass { children: true } to destroy recursively.
    const graphicsDestroyed = destroyCalls.filter((c) => c.kind === 'Graphics').length;
    const textDestroyed = destroyCalls.filter((c) => c.kind === 'Text').length;
    expect(graphicsDestroyed).toBe(2);
    expect(textDestroyed).toBe(0);
    for (const call of destroyCalls) {
      expect(call.opts).toEqual({ children: true });
    }
    expect(renderer.container.children.length).toBe(1);
  });

  it('keeps container child count bounded across many updates (INF-A-002)', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
      { entityId: 'enemy-1', zoneId: 'zone-1', role: 'enemy' },
      { entityId: 'merchant-1', zoneId: 'zone-1', role: 'merchant' },
    ];
    for (let i = 0; i < 10; i++) {
      renderer.update(entities, zonePositions);
    }
    // 3 entities × 1 role mark regardless of update count
    expect(renderer.container.children.length).toBe(3);
  });

  it('destroy() clears the container and prevents subsequent render leaks (INF-A-009)', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
      { entityId: 'enemy-1', zoneId: 'zone-1', role: 'enemy' },
    ];
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(2);

    renderer.destroy();
    const containerDestroyed = destroyCalls.filter((c) => c.kind === 'Container');
    expect(containerDestroyed.length).toBe(1);
    expect(containerDestroyed[0].opts).toEqual({ children: true });

    // update() after destroy is a no-op that warns.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = renderer.container.children.length;
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(before);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toMatch(/destroyed/);
    warnSpy.mockRestore();

    // Idempotent.
    renderer.destroy();
    expect(destroyCalls.filter((c) => c.kind === 'Container').length).toBe(1);
  });

  it('F-9347649b / F-33d7fd17: hover/selected adds chip bg + Text in top pass; rest stays mark-only', () => {
    const entities: EntityPlacement[] = [
      { entityId: 'npc-1', zoneId: 'zone-1', role: 'npc' },
      { entityId: 'enemy-1', zoneId: 'zone-1', role: 'enemy' },
    ];
    renderer.update(entities, zonePositions);
    expect(renderer.container.children.length).toBe(2);
    expect(renderer.container.children.every((c) => !('text' in (c as object)))).toBe(true);

    renderer.update(entities, zonePositions, { hoveredEntityId: 'npc-1' });
    // 2 entity markers + 1 label backdrop Graphics + 1 label Text = 4
    expect(renderer.container.children.length).toBe(4);
    const hoverLabelIdx = renderer.container.children.findIndex(
      (c) => typeof (c as { text?: unknown }).text === 'string',
    );
    expect(hoverLabelIdx).toBe(3);
    const hoverLabel = renderer.container.children[hoverLabelIdx] as unknown as { text: string };
    expect(hoverLabel.text).toBe('npc-1');

    renderer.update(entities, zonePositions, { hoveredEntityId: undefined, selectedEntityId: 'enemy-1' });
    const selectedLabel = renderer.container.children.find(
      (c) => typeof (c as { text?: unknown }).text === 'string',
    ) as unknown as { text: string } | undefined;
    expect(selectedLabel?.text).toBe('enemy-1');
  });

  it('F-9347649b / F-a44c3ee3: quest-giver is a triangle, companion is a distinct hexagon (not a circle)', () => {
    renderer.update(
      [{ entityId: 'qg-1', zoneId: 'zone-1', role: 'quest-giver' }],
      zonePositions,
    );
    const qg = renderer.container.children[0] as unknown as { calls: string[] };
    expect(qg.calls).toContain('moveTo');
    expect(qg.calls).toContain('closePath');
    expect(qg.calls).not.toContain('circle');

    renderer.update(
      [{ entityId: 'comp-1', zoneId: 'zone-1', role: 'companion' }],
      zonePositions,
    );
    const companion = renderer.container.children[0] as unknown as { calls: string[] };
    expect(companion.calls).not.toContain('circle');
    expect(companion.calls.filter((c) => c === 'lineTo').length).toBe(5);
  });
});
