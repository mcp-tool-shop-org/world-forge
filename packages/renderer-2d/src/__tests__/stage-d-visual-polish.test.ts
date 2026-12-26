// stage-d-visual-polish.test.ts — Wave 15 Stage D regression tests
// Covers: F-33d7fd17, F-a44c3ee3, F-35ff5171, F-96ea65a1, F-aa244e3b, F-77f54440, F-c32b8141

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Op =
  | { kind: 'circle'; x: number; y: number; r: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'moveTo'; x: number; y: number }
  | { kind: 'lineTo'; x: number; y: number }
  | { kind: 'closePath' }
  | { kind: 'fill'; arg: unknown }
  | { kind: 'stroke'; arg: unknown };

const recordedAppInitOpts: Array<Record<string, unknown>> = [];

vi.mock('pixi.js', () => {
  class MockContainer {
    children: unknown[] = [];
    parent: unknown = null;
    position = { set: vi.fn() };
    scale = { set: vi.fn() };
    addChild(child: unknown) {
      if (child && typeof child === 'object') (child as { parent?: unknown }).parent = this;
      this.children.push(child);
      return child;
    }
    addChildAt(child: unknown, index: number) {
      if (child && typeof child === 'object') (child as { parent?: unknown }).parent = this;
      this.children.splice(index, 0, child);
      return child;
    }
    removeChild(child: unknown) {
      const i = this.children.indexOf(child);
      if (i >= 0) {
        if (child && typeof child === 'object') (child as { parent?: unknown }).parent = null;
        this.children.splice(i, 1);
      }
      return child;
    }
    removeChildren(): unknown[] {
      const removed = this.children;
      this.children = [];
      return removed;
    }
    destroy() {}
  }

  class MockGraphics {
    label = '';
    ops: Op[] = [];
    circle(x: number, y: number, r: number) {
      this.ops.push({ kind: 'circle', x, y, r });
      return this;
    }
    rect(x: number, y: number, w: number, h: number) {
      this.ops.push({ kind: 'rect', x, y, w, h });
      return this;
    }
    moveTo(x: number, y: number) {
      this.ops.push({ kind: 'moveTo', x, y });
      return this;
    }
    lineTo(x: number, y: number) {
      this.ops.push({ kind: 'lineTo', x, y });
      return this;
    }
    closePath() {
      this.ops.push({ kind: 'closePath' });
      return this;
    }
    fill(arg: unknown) {
      this.ops.push({ kind: 'fill', arg });
      return this;
    }
    stroke(arg: unknown) {
      this.ops.push({ kind: 'stroke', arg });
      return this;
    }
    destroy() {}
  }

  class MockText {
    text: string;
    style: {
      fontSize?: number;
      fill?: number;
      fontFamily?: string;
      wordWrap?: boolean;
      wordWrapWidth?: number;
    };
    pos = { x: 0, y: 0 };
    position = {
      set: (x: number, y: number) => {
        this.pos = { x, y };
      },
    };
    constructor(opts: {
      text: string;
      style: {
        fontSize?: number;
        fill?: number;
        fontFamily?: string;
        wordWrap?: boolean;
        wordWrapWidth?: number;
      };
    }) {
      this.text = opts.text;
      this.style = opts.style;
    }
    get width(): number {
      const raw = this.text.length * 10; // wide monospace advance > 6.6px
      if (this.style.wordWrap && typeof this.style.wordWrapWidth === 'number') {
        return Math.min(raw, this.style.wordWrapWidth);
      }
      return raw;
    }
    get height(): number {
      const raw = this.text.length * 10;
      if (
        this.style.wordWrap
        && typeof this.style.wordWrapWidth === 'number'
        && this.style.wordWrapWidth > 0
      ) {
        return Math.max(1, Math.ceil(raw / this.style.wordWrapWidth)) * 14;
      }
      return 14;
    }
    destroy() {}
  }

  class MockApplication {
    stage = new MockContainer();
    screen = { width: 800, height: 600 };
    canvas: {
      style: Record<string, string>;
      attrs: Map<string, string>;
      getAttribute: (name: string) => string | null;
      setAttribute: (name: string, val: string) => void;
    };
    constructor() {
      const attrs = new Map<string, string>();
      this.canvas = {
        style: {},
        attrs,
        getAttribute: (name: string) => attrs.get(name) ?? null,
        setAttribute: (name: string, val: string) => { attrs.set(name, val); },
      };
    }
    async init(opts: Record<string, unknown>) {
      recordedAppInitOpts.push(opts);
    }
    destroy() {}
  }

  return {
    Application: MockApplication,
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
  };
});

import { EntityRenderer } from '../entity-renderer.js';
import { WorldViewport } from '../viewport.js';
import { ZoneOverlayRenderer } from '../zone-renderer.js';
import { ConnectionRenderer } from '../connection-renderer.js';
import { TileLayerRenderer } from '../tile-renderer.js';
import { MinimapRenderer } from '../minimap.js';
import { DiagnosticsOverlay } from '../diagnostics-overlay.js';
import type { EntityPlacement, EntityRole, Zone, ZoneConnection, TileLayer, Tileset } from '@world-forge/schema';

describe('Wave 15 Stage D visual & accessibility polish', () => {
  beforeEach(() => {
    recordedAppInitOpts.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('F-33d7fd17 & F-a44c3ee3: EntityRenderer contrast, z-order, fallback, and 6 distinct role shapes', () => {
    const zonePositions = new Map([['z1', { x: 0, y: 0 }]]);

    it('renders all 6 EntityRole variants with distinct silhouettes and 1.5px dark edge strokes', () => {
      const roles: EntityRole[] = ['npc', 'companion', 'merchant', 'quest-giver', 'enemy', 'boss'];
      const signatures = new Set<string>();
      const renderer = new EntityRenderer(32);

      for (const role of roles) {
        renderer.update([{ entityId: `e-${role}`, zoneId: 'z1', role }], zonePositions);
        expect(renderer.container.children).toHaveLength(1);
        const g = renderer.container.children[0] as unknown as { ops: Op[] };
        const strokes = g.ops.filter((o) => o.kind === 'stroke');
        expect(strokes.length).toBeGreaterThanOrEqual(1);
        expect(strokes[0]).toEqual({
          kind: 'stroke',
          arg: { width: 1.5, color: 0x0d1117, alpha: 0.9 },
        });
        const sig = g.ops
          .map((o) => o.kind)
          .join(',');
        signatures.add(sig);
      }

      // All 6 roles must have distinct drawing op sequences (companion != npc, boss != enemy).
      expect(signatures.size).toBe(6);
    });

    it('renders hovered/selected ring, top-pass pill chip >=11px with 0xf0f6fc text, and falls back to entityId on blank names', () => {
      const renderer = new EntityRenderer(32);
      const entities: EntityPlacement[] = [
        { entityId: 'selected-blank', zoneId: 'z1', role: 'npc', name: '   ' },
        { entityId: 'sibling-after', zoneId: 'z1', role: 'merchant', name: 'Sibling' },
        { entityId: 'hovered-empty', zoneId: 'z1', role: 'companion', name: '' },
      ];
      renderer.update(entities, zonePositions, {
        selectedEntityId: 'selected-blank',
        hoveredEntityId: 'hovered-empty',
      });

      const children = renderer.container.children;
      // 3 markers first, then 2*(chipBg + label) in top foreground pass = 7 children.
      expect(children).toHaveLength(7);

      const selectedMarker = children[0] as unknown as { ops: Op[] };
      const ringCircles = selectedMarker.ops.filter((o) => o.kind === 'circle');
      // Selection ring + marker circle
      expect(ringCircles.length).toBeGreaterThanOrEqual(2);

      // Sibling marker sits at index 1; all labels & label chips sit at indices 3..6 (never occluded).
      const firstLabelIdx = children.findIndex((c) => 'text' in (c as object));
      expect(firstLabelIdx).toBeGreaterThan(2);

      const labels = children.filter((c) => 'text' in (c as object)) as unknown as Array<{
        text: string;
        style: { fontSize: number; fill: number };
      }>;
      expect(labels.map((l) => l.text)).toEqual(['selected-blank', 'hovered-empty']);
      for (const label of labels) {
        expect(label.style.fontSize).toBeGreaterThanOrEqual(11);
        expect(label.style.fill).toBe(0xf0f6fc);
      }

      const chipBgs = children.slice(3).filter((c) => !('text' in (c as object))) as unknown as Array<{
        ops: Op[];
      }>;
      expect(chipBgs).toHaveLength(2);
      expect(chipBgs[0].ops.some((o) =>
        o.kind === 'fill'
        && (o.arg as { color?: number; alpha?: number }).color === 0x000000
        && (o.arg as { alpha?: number }).alpha === 0.8,
      )).toBe(true);
    });
  });

  describe('F-35ff5171: WorldViewport HiDPI resolution, autoDensity, block display, and canvas aria attributes', () => {
    it('passes devicePixelRatio (or explicit resolution) and autoDensity: true, and sets display + role/aria-label', async () => {
      vi.stubGlobal('window', { devicePixelRatio: 2 });
      const el = { appendChild: vi.fn() } as unknown as HTMLElement;

      const vpDefault = new WorldViewport({
        width: 800,
        height: 600,
        gridWidth: 10,
        gridHeight: 10,
        tileSize: 32,
      });
      await vpDefault.init(el);
      expect(recordedAppInitOpts[0].resolution).toBe(2);
      expect(recordedAppInitOpts[0].autoDensity).toBe(true);

      const canvas = vpDefault.app.canvas as unknown as {
        style: Record<string, string>;
        getAttribute: (k: string) => string | null;
      };
      expect(canvas.style.display).toBe('block');
      expect(canvas.getAttribute('role')).toBe('img');
      expect(canvas.getAttribute('aria-label')).toBeTruthy();

      const vpExplicit = new WorldViewport({
        width: 800,
        height: 600,
        gridWidth: 10,
        gridHeight: 10,
        tileSize: 32,
        resolution: 1.5,
        ariaLabel: 'Custom Map Canvas',
      });
      await vpExplicit.init(el);
      expect(recordedAppInitOpts[1].resolution).toBe(1.5);
      expect(recordedAppInitOpts[1].autoDensity).toBe(true);
      const customCanvas = vpExplicit.app.canvas as unknown as {
        getAttribute: (k: string) => string | null;
      };
      expect(customCanvas.getAttribute('aria-label')).toBe('Custom Map Canvas');
    });

    it('falls back to resolution 1 when window is undefined', async () => {
      vi.stubGlobal('window', undefined);
      const el = { appendChild: vi.fn() } as unknown as HTMLElement;
      const vp = new WorldViewport({
        width: 400,
        height: 300,
        gridWidth: 5,
        gridHeight: 5,
        tileSize: 32,
      });
      await vp.init(el);
      expect(recordedAppInitOpts[0].resolution).toBe(1);
      expect(recordedAppInitOpts[0].autoDensity).toBe(true);
    });
  });

  describe('F-96ea65a1 & F-aa244e3b: ZoneOverlayRenderer foreground focus pass, unassigned halo, and real-width label chips', () => {
    function makeZone(id: string, gridX = 0, name = `Zone ${id}`, elevation = 0): Zone {
      return {
        id,
        name,
        gridX,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 3,
        elevation,
        biome: 'forest',
        mood: 'calm',
        lightingPreset: 'daylight',
      } as unknown as Zone;
    }

    it('renders hovered and selected zones after normal zones so neighbor drop shadows never occlude them', () => {
      const renderer = new ZoneOverlayRenderer({ tileSize: 32 });
      const zones = [
        makeZone('z-selected', 0, 'Selected', 0),
        makeZone('z-hovered', 2, 'Hovered', 0),
        makeZone('z-elevated-later', 1, 'Normal', 8),
      ];
      renderer.update(zones, [], { selectedZoneId: 'z-selected', hoveredZoneId: 'z-hovered' });

      const textLabels = renderer.container.children
        .filter((c) => 'text' in (c as object))
        .map((c) => (c as unknown as { text: string }).text);
      expect(textLabels).toEqual(['Normal', 'Hovered', 'Selected']);

      // Selected unassigned zone includes a bright highlight tint and outer halo.
      const selectedBgGraphic = renderer.container.children[renderer.container.children.length - 2] as unknown as {
        ops: Op[];
      };
      expect(selectedBgGraphic.ops.some((o) =>
        o.kind === 'fill' && (o.arg as { color?: number }).color === 0xf0f6fc,
      )).toBe(true);
      expect(selectedBgGraphic.ops.some((o) =>
        o.kind === 'stroke' && (o.arg as { color?: number; width?: number }).color === 0xf0f6fc && (o.arg as { width?: number }).width === 4,
      )).toBe(true);
    });

    it('trims wide-glyph zone labels using real Text.width with wordWrap: false and 0.8 backdrop / 0xf0f6fc fill', () => {
      const renderer = new ZoneOverlayRenderer({ tileSize: 32 });
      const z = makeZone('z-wide', 0, 'WWWWWWWWWWWWWWWWWWWW', 0);
      z.gridWidth = 3; // w = 96, maxTextW = 88 -> with 10px/char MockText, only 8 chars fit!
      renderer.update([z], []);

      const label = renderer.container.children.find((c) => 'text' in (c as object)) as unknown as {
        text: string;
        width: number;
        style: { wordWrap?: boolean; fill?: number };
      };
      expect(label).toBeTruthy();
      expect(label.style.wordWrap).toBe(false);
      expect(label.style.fill).toBe(0xf0f6fc);
      expect(label.width).toBeLessThanOrEqual(3 * 32 - 8);

      const g = renderer.container.children[0] as unknown as { ops: Op[] };
      const chipFill = g.ops.find(
        (o): o is Extract<Op, { kind: 'fill' }> =>
          o.kind === 'fill' && (o.arg as { color?: number }).color === 0x000000,
      );
      expect((chipFill?.arg as { alpha?: number }).alpha).toBe(0.8);
    });
  });

  describe('F-77f54440: ConnectionRenderer contrast, arrowhead pullback, and self-connection guard', () => {
    function makeZone(id: string, gridX: number, gridY: number): Zone {
      return {
        id,
        name: id,
        gridX,
        gridY,
        gridWidth: 4,
        gridHeight: 4,
        biome: 'forest',
        mood: 'calm',
        lightingPreset: 'daylight',
      } as unknown as Zone;
    }

    it('raises conditional dashed stroke width to 2 and alpha to 0.9, pulls one-way arrowheads back, and skips self-connection arrows', () => {
      const renderer = new ConnectionRenderer(32);
      const zones = [makeZone('a', 0, 0), makeZone('b', 10, 0)];
      const conns: ZoneConnection[] = [
        { fromZoneId: 'a', toZoneId: 'b', bidirectional: false, condition: 'flag:ok' } as unknown as ZoneConnection,
        { fromZoneId: 'a', toZoneId: 'a', bidirectional: false } as unknown as ZoneConnection,
      ];
      renderer.update(zones, conns);

      const condG = renderer.container.children[0] as unknown as { ops: Op[] };
      const strokes = condG.ops.filter((o) => o.kind === 'stroke');
      expect(strokes).toHaveLength(2); // 1 batched dashed line + 1 arrowhead
      expect((strokes[0] as { kind: 'stroke'; arg: { width: number; alpha: number; color: number } }).arg).toEqual({
        width: 2,
        color: 0xffcc33,
        alpha: 0.9,
      });

      // Target center for 'b' is (10 + 2) * 32 = 384, y = 64.
      // Arrowhead moveTo ops must NOT sit directly at x = 384.
      const moveTos = condG.ops.filter((o) => o.kind === 'moveTo') as Array<{ kind: 'moveTo'; x: number; y: number }>;
      const arrowMoves = moveTos.slice(-2);
      expect(arrowMoves[0].x).toBeLessThan(384);
      expect(arrowMoves[1].x).toBeLessThan(384);

      // Self-connection (a -> a, fx === tx && fy === ty) emits no stray arrowhead.
      const selfG = renderer.container.children[1] as unknown as { ops: Op[] };
      expect(selfG.ops.filter((o) => o.kind === 'stroke')).toHaveLength(1);
    });
  });

  describe('F-c32b8141: DiagnosticsOverlay measures unwrapped width before enabling wrap and accumulates row heights', () => {
    it('grows box width for wide-advance glyphs (10px/char) and never overlaps rows', () => {
      const overlay = new DiagnosticsOverlay({ width: 280 });
      overlay.setDiagnostics([
        { className: 'VeryLongRendererClassAlpha', destroyed: false, childCount: 3 },
        { className: 'VeryLongRendererClassBeta', destroyed: true, childCount: 12 },
      ]);

      const bg = overlay.container.children[0] as unknown as { ops: Op[] };
      const bgRect = bg.ops.find((o) => o.kind === 'rect') as { kind: 'rect'; w: number; h: number };
      const texts = overlay.container.children.filter((c) => 'pos' in (c as object)) as unknown as Array<{
        text: string;
        pos: { x: number; y: number };
      }>;
      const row1 = texts[1];
      const row2 = texts[2];

      // 41 chars * 10px = 410px + 16px padding = 426px (must grow past 280 AND past 6px*41=246).
      expect(bgRect.w).toBeGreaterThanOrEqual(row1.text.length * 10 + 16);
      expect(row2.pos.y - row1.pos.y).toBeGreaterThanOrEqual(18);
      expect(bgRect.h).toBeGreaterThanOrEqual(20 + 8 + (row2.pos.y - row1.pos.y) + 18);
    });
  });

  describe('Wave 11 Stage D finiteness, blank-label, and malformed-entry guards', () => {
    it('F-1efcad96: ZoneOverlayRenderer, EntityRenderer, ConnectionRenderer, and TileLayerRenderer guard non-finite/non-positive tileSize, coords, elevationRange, and non-string zone.name', () => {
      // ZoneOverlayRenderer: bad tileSize skips all draws
      const badZoneRenderer = new ZoneOverlayRenderer({ tileSize: Number.NaN });
      const validZone = {
        id: 'z1', name: 'Valid', gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4,
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      badZoneRenderer.update([validZone], []);
      expect(badZoneRenderer.container.children).toHaveLength(0);

      // ZoneOverlayRenderer: NaN elevationRange does NOT trigger dashed outline; null name does not throw
      const zoneRenderer = new ZoneOverlayRenderer({ tileSize: 32 });
      const nanRangeZone = {
        id: 'z-nan-range', name: null, gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4,
        elevationRange: { floor: Number.NaN, ceiling: Number.NaN },
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      const nanCoordZone = {
        id: 'z-nan-coord', name: 'Bad', gridX: Number.NaN, gridY: 0, gridWidth: 4, gridHeight: 4,
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      const zeroSizeZone = {
        id: 'z-zero', name: 'Zero', gridX: 0, gridY: 0, gridWidth: 0, gridHeight: 4,
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      expect(() => zoneRenderer.update([nanRangeZone, nanCoordZone, zeroSizeZone], [])).not.toThrow();
      // Only nanRangeZone renders, as a single Graphics (no label chip for null name, no dashed segments)
      expect(zoneRenderer.container.children).toHaveLength(1);
      const zg = zoneRenderer.container.children[0] as unknown as { ops: Op[] };
      expect(zg.ops.filter((o) => o.kind === 'moveTo')).toHaveLength(0);
      expect(zg.ops.filter((o) => o.kind === 'stroke')).toHaveLength(1);

      // EntityRenderer: bad tileSize and non-finite coords skipped
      const badEntityRenderer = new EntityRenderer(0);
      badEntityRenderer.update([{ entityId: 'e1', zoneId: 'z1', role: 'npc' }], new Map([['z1', { x: 0, y: 0 }]]));
      expect(badEntityRenderer.container.children).toHaveLength(0);

      const entityRenderer = new EntityRenderer(32);
      entityRenderer.update(
        [
          { entityId: 'e-nan', zoneId: 'z1', role: 'npc', gridX: Number.NaN, gridY: 1 },
          { entityId: 'e-ok', zoneId: 'z1', role: 'npc', gridX: 1, gridY: 1 },
        ],
        new Map([['z1', { x: 0, y: 0 }]]),
      );
      expect(entityRenderer.container.children).toHaveLength(1);

      // ConnectionRenderer: bad tileSize and non-finite endpoints skipped (no NaN lineTo)
      const badConnRenderer = new ConnectionRenderer(Number.NaN);
      badConnRenderer.update([validZone], [{ fromZoneId: 'z1', toZoneId: 'z1', bidirectional: true } as unknown as ZoneConnection]);
      expect(badConnRenderer.container.children).toHaveLength(0);

      const connRenderer = new ConnectionRenderer(32);
      connRenderer.update(
        [validZone, nanCoordZone],
        [
          { fromZoneId: 'z1', toZoneId: 'z-nan-coord', bidirectional: true } as unknown as ZoneConnection,
          { fromZoneId: 'z1', toZoneId: 'z-nan-coord', bidirectional: true, condition: 'flag:x' } as unknown as ZoneConnection,
        ],
      );
      expect(connRenderer.container.children).toHaveLength(0);

      // TileLayerRenderer: bad tileSize skips all draws; non-finite zone bounds in elevation lookup don't throw
      const ts: Tileset = {
        id: 'ts1', name: 'TS', tileWidth: 32, tileHeight: 32,
        tiles: [{ id: 't1', tilesetId: 'ts1', row: 0, col: 0, tags: [], walkable: true, opacity: 1 }],
      };
      const layers: TileLayer[] = [{ id: 'l1', name: 'L', zIndex: 0, tiles: [{ tileId: 't1', gridX: 1, gridY: 1 }] }];
      const badTileRenderer = new TileLayerRenderer(-16);
      badTileRenderer.update(layers, [ts]);
      expect(badTileRenderer.container.children).toHaveLength(0);

      const tileRenderer = new TileLayerRenderer(32);
      tileRenderer.update(layers, [ts], [{ gridX: Number.NaN, gridY: 0, gridWidth: 10, gridHeight: 10, elevation: 5 }]);
      expect(tileRenderer.container.children).toHaveLength(1);
    });

    it('F-3892c291: ZoneOverlayRenderer trims zone.name and omits blank dark label chip for whitespace-only names', () => {
      const renderer = new ZoneOverlayRenderer({ tileSize: 32 });
      const wsZone = {
        id: 'z-ws', name: '   \t  ', gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4,
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      const paddedZone = {
        id: 'z-pad', name: '  Courtyard  ', gridX: 5, gridY: 0, gridWidth: 4, gridHeight: 4,
        biome: 'forest', mood: 'calm', lightingPreset: 'daylight',
      } as unknown as Zone;
      renderer.update([wsZone, paddedZone], []);

      const labels = renderer.container.children.filter((c) => 'text' in (c as object)) as unknown as Array<{ text: string }>;
      expect(labels.map((l) => l.text)).toEqual(['Courtyard']);

      // First zone (whitespace-only) must NOT draw a dark 0x000000 chip fill.
      const wsGraphics = renderer.container.children[0] as unknown as { ops: Op[] };
      expect(wsGraphics.ops.some((o) =>
        o.kind === 'fill' && (o.arg as { color?: number }).color === 0x000000,
      )).toBe(false);
    });

    it('F-bbbd0c3d: DiagnosticsOverlay sanitizes opts, handles malformed entries, and computes max width without spreading', () => {
      const overlay = new DiagnosticsOverlay({
        x: Number.NaN,
        y: Number.POSITIVE_INFINITY,
        width: -50,
      });
      overlay.setDiagnostics([
        null as unknown as { className: string; destroyed: boolean; childCount: number },
        { className: undefined as unknown as string, destroyed: false, childCount: Number.NaN },
        { className: 'ValidRenderer', destroyed: true, childCount: 4 },
      ]);

      const bg = overlay.container.children[0] as unknown as { ops: Op[] };
      const bgRect = bg.ops.find((o) => o.kind === 'rect') as { kind: 'rect'; x: number; y: number; w: number; h: number };
      expect(bgRect.x).toBe(8);
      expect(bgRect.y).toBe(8);
      expect(bgRect.w).toBeGreaterThanOrEqual(280);
      expect(Number.isFinite(bgRect.h)).toBe(true);

      const texts = overlay.container.children.filter((c) => 'text' in (c as object)) as unknown as Array<{ text: string }>;
      expect(texts.some((t) => t.text.includes('(unknown)'))).toBe(true);
      expect(texts.some((t) => t.text.includes('ValidRenderer'))).toBe(true);
    });

    it('F-f6c98716: WorldViewport validates init dimensions, guards extreme drawGrid overflow, clamps gridAlpha getter; MinimapRenderer skips non-finite zones and viewportRect', async () => {
      const el = { appendChild: vi.fn() } as unknown as HTMLElement;

      // Invalid init width/height
      const badVp = new WorldViewport({
        width: Number.NaN,
        height: 600,
        gridWidth: 10,
        gridHeight: 10,
        tileSize: 32,
      });
      await expect(badVp.init(el)).rejects.toThrow(/finite numbers > 0/);
      expect(recordedAppInitOpts).toHaveLength(0);

      // Unclamped constructor gridAlpha is clamped in getter
      const highAlphaVp = new WorldViewport({
        width: 800,
        height: 600,
        gridWidth: 10,
        gridHeight: 10,
        tileSize: 32,
        gridAlpha: 2.5,
      });
      expect(highAlphaVp.gridAlpha).toBe(1);

      const negAlphaVp = new WorldViewport({
        width: 800,
        height: 600,
        gridWidth: 10,
        gridHeight: 10,
        tileSize: 32,
        gridAlpha: -0.5,
      });
      expect(negAlphaVp.gridAlpha).toBe(0);

      // Overflowing maxW/maxH skipped cleanly in drawGrid
      const overflowVp = new WorldViewport({
        width: 800,
        height: 600,
        gridWidth: 1e308,
        gridHeight: 10,
        tileSize: 32,
      });
      await expect(overflowVp.init(el)).resolves.toBeUndefined();
      expect(overflowVp.world.children).toHaveLength(0);

      // MinimapRenderer skips non-finite zone and non-finite viewportRect
      const minimap = new MinimapRenderer({ size: 100, gridWidth: 20, gridHeight: 20 });
      minimap.update(
        [
          { id: 'bad', name: 'Bad', gridX: Number.NaN, gridY: 0, gridWidth: 4, gridHeight: 4 } as unknown as Zone,
          { id: 'ok', name: 'Ok', gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4 } as unknown as Zone,
        ],
        [],
        { x: Number.POSITIVE_INFINITY, y: 0, w: 5, h: 5 },
      );
      // background + 1 valid zone (bad zone and bad viewportRect skipped)
      expect(minimap.container.children).toHaveLength(2);
    });
  });
});
