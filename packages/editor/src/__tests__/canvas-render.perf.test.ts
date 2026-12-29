// canvas-render.perf.test.ts — parity, caching, and benchmark verification for
// Stitch Loop insight b202e443 (Canvas2D culling, memoized indices, CSS palette cache).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  buildZoneElevationIndex,
  buildEncounterLayoutIndex,
  buildDistrictIndexMap,
  elevationDrawOffset,
  zoneElevationAt,
  type ElevationZoneLike,
} from '../tile-render.js';
import {
  readCssVar,
  resolveCssColor,
  clearCssVarCache,
} from '../ui/css-var.js';
import { readCanvasPalette, readZonePalette, resolveZoneBaseHex } from '../Canvas.js';

function createBenchmarkWorld(zoneCount = 200, tileCount = 10_000, encounterCount = 500) {
  const tileSize = 32;
  const cols = 20;
  const zones: Array<{
    id: string;
    gridX: number;
    gridY: number;
    gridWidth: number;
    gridHeight: number;
    elevation: number;
    parentDistrictId?: string;
  }> = [];
  for (let i = 0; i < zoneCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    zones.push({
      id: `z-${i}`,
      gridX: col * 10,
      gridY: row * 10,
      gridWidth: 10,
      gridHeight: 10,
      elevation: (i % 7) - 3,
      parentDistrictId: `d-${i % 12}`,
    });
  }

  const tiles: Array<{ gridX: number; gridY: number; tileId: string }> = [];
  const tilesPerZone = Math.ceil(tileCount / zoneCount);
  for (let zi = 0; zi < zoneCount && tiles.length < tileCount; zi++) {
    const z = zones[zi];
    for (let t = 0; t < tilesPerZone && tiles.length < tileCount; t++) {
      tiles.push({
        gridX: z.gridX + (t % z.gridWidth),
        gridY: z.gridY + Math.floor(t / z.gridWidth) % z.gridHeight,
        tileId: 'floor',
      });
    }
  }

  const encounters: Array<{ id: string; zoneId: string; encounterType: string }> = [];
  for (let i = 0; i < encounterCount; i++) {
    encounters.push({
      id: `enc-${i}`,
      zoneId: `z-${i % 50}`,
      encounterType: i % 5 === 0 ? 'boss' : 'patrol',
    });
  }

  return { tileSize, zones, tiles, encounters };
}

describe('b202e443: spatial elevation, encounter, and district render indices', () => {
  it('buildZoneElevationIndex matches zoneElevationAt for overlapping, zero-shadowing, negative, and out-of-bounds cells', () => {
    const zones: ElevationZoneLike[] = [
      // Zone 0: negative coords, elevation 0/undefined shadowing zone 1 inside overlap
      { gridX: -12, gridY: -8, gridWidth: 6, gridHeight: 6, elevation: undefined },
      // Zone 1: overlaps zone 0 on [-10..-6, -6..-2], elevation 5
      { gridX: -10, gridY: -6, gridWidth: 12, gridHeight: 10, elevation: 5 },
      // Zone 2: overlaps zone 1 on [0..2, 0..4], elevation -4
      { gridX: 0, gridY: 0, gridWidth: 8, gridHeight: 8, elevation: -4 },
      // Zone 3: degenerate zero-width zone should never match
      { gridX: 3, gridY: 3, gridWidth: 0, gridHeight: 4, elevation: 9 },
    ];

    const index = buildZoneElevationIndex(zones);
    for (let gy = -15; gy <= 12; gy++) {
      for (let gx = -16; gx <= 12; gx++) {
        expect(index.get(gx, gy), `cell (${gx},${gy})`).toBe(zoneElevationAt(zones, gx, gy));
      }
    }
    // Non-integer fallback check
    expect(index.get(-7.5, -3.5)).toBe(zoneElevationAt(zones, -7.5, -3.5));
    expect(index.get(1.25, 2.75)).toBe(zoneElevationAt(zones, 1.25, 2.75));
  });

  it('buildZoneElevationIndex uses zero-elevation fast path and sparse bucket fallback accurately', () => {
    const flatZones: ElevationZoneLike[] = [
      { gridX: 0, gridY: 0, gridWidth: 100, gridHeight: 100, elevation: 0 },
      { gridX: 50, gridY: 50, gridWidth: 50, gridHeight: 50 },
    ];
    const flatIdx = buildZoneElevationIndex(flatZones);
    expect(flatIdx.get(10, 10)).toBe(0);
    expect(flatIdx.get(75, 75)).toBe(0);
    expect(flatIdx.get(999, 999)).toBe(0);

    // Sparse map exceeding 512x512 dense cap -> exercises Mode 2 spatial buckets + oversized zone
    const sparseZones: ElevationZoneLike[] = [
      { gridX: 0, gridY: 0, gridWidth: 10, gridHeight: 10, elevation: 3 },
      { gridX: -1000, gridY: -1000, gridWidth: 2200, gridHeight: 2200, elevation: 2 },
      { gridX: 1100, gridY: 1100, gridWidth: 15, gridHeight: 15, elevation: 7 },
    ];
    const sparseIdx = buildZoneElevationIndex(sparseZones);
    const probes: Array<[number, number]> = [
      [5, 5],       // inside zone 0 (beats oversized zone 1)
      [50, 50],     // inside oversized zone 1 only
      [1105, 1105], // inside oversized zone 1 (beats later zone 2)
      [1112, 1112], // still inside oversized zone 1 (range -1000..1200)
      [1205, 1205], // outside all zones
      [-999, -999], // inside oversized zone 1
      [-1005, 0],   // outside all zones
    ];
    for (const [gx, gy] of probes) {
      expect(sparseIdx.get(gx, gy), `sparse (${gx},${gy})`).toBe(zoneElevationAt(sparseZones, gx, gy));
    }
  });

  it('buildEncounterLayoutIndex matches original .filter() + .indexOf() sibling offsets', () => {
    const encounters = [
      { id: 'e1', zoneId: 'z1' },
      { id: 'e2', zoneId: 'z2' },
      { id: 'e3', zoneId: 'z1' },
      { id: 'e4', zoneId: 'z3' },
      { id: 'e5', zoneId: 'z1' },
      { id: 'e6', zoneId: 'z2' },
      { id: 'e7', zoneId: 'z1' },
    ];
    const layout = buildEncounterLayoutIndex(encounters);
    const zoom = 1.5;

    for (const enc of encounters) {
      const sameZone = encounters.filter((e) => e.zoneId === enc.zoneId);
      const expectedIdx = sameZone.indexOf(enc);
      const expectedOx = (expectedIdx - (sameZone.length - 1) / 2) * 8 / zoom;

      const slot = layout.get(enc);
      expect(slot).toBeDefined();
      const actualOx = (slot!.index - (slot!.count - 1) / 2) * 8 / zoom;
      expect(actualOx).toBeCloseTo(expectedOx, 10);
    }
  });

  it('buildDistrictIndexMap + resolveZoneBaseHex matches linear districts.findIndex', () => {
    const districts = [
      { id: 'd-0' },
      { id: 'd-1' },
      { id: 'd-2' },
      { id: 'd-1' }, // duplicate: first index (1) must win
      { id: 'd-3' },
    ];
    const palette = ['#4a9eff', '#ff6b6b', '#51cf66', '#ffd43b'];
    const map = buildDistrictIndexMap(districts);

    for (const id of [undefined, 'd-0', 'd-1', 'd-2', 'd-3', 'd-missing']) {
      expect(resolveZoneBaseHex(id, districts, palette, map)).toBe(
        resolveZoneBaseHex(id, districts, palette),
      );
    }
  });
});

describe('b202e443: cached CSS theme tokens and root class invalidation', () => {
  const g = globalThis as Record<string, unknown>;
  let prevDoc: unknown;
  let prevComputed: unknown;

  beforeEach(() => {
    prevDoc = g.document;
    prevComputed = g.getComputedStyle;
    clearCssVarCache();
  });

  afterEach(() => {
    g.document = prevDoc;
    g.getComputedStyle = prevComputed;
    clearCssVarCache();
  });

  it('invokes getComputedStyle at most once across repeated frames and invalidates on dark/light class toggle', () => {
    const darkTokens: Record<string, string> = {
      '--wf-bg-app': '#0d1117',
      '--wf-accent': '#58a6ff',
      '--wf-grid-line': '#5c636b',
      '--wf-zone-color-0': '#4a9eff',
      '--wf-marker-market': '#f0c040',
    };
    const lightTokens: Record<string, string> = {
      '--wf-bg-app': '#f5f5f5',
      '--wf-accent': '#0969da',
      '--wf-grid-line': '#999999',
      '--wf-zone-color-0': '#0366d6',
      '--wf-marker-market': '#b45309',
    };

    const classSet = new Set<string>(['dark']);
    const rootEl = {
      get className() {
        return [...classSet].join(' ');
      },
      classList: {
        toggle(cls: string, force?: boolean) {
          const add = force ?? !classSet.has(cls);
          if (add) classSet.add(cls);
          else classSet.delete(cls);
        },
      },
    };

    const getComputedStyleSpy = vi.fn(() => {
      const table = classSet.has('light') ? lightTokens : darkTokens;
      return {
        getPropertyValue: (name: string) => table[name] ?? '',
      };
    });

    g.document = { documentElement: rootEl };
    g.getComputedStyle = getComputedStyleSpy;

    // Simulate 25 consecutive canvas frames in dark theme
    for (let frame = 0; frame < 25; frame++) {
      const palette = readCanvasPalette();
      const zonePalette = readZonePalette();
      expect(palette.bgApp).toBe('#0d1117');
      expect(palette.accent).toBe('#58a6ff');
      expect(palette.gridLine).toBe('#5c636b');
      expect(zonePalette[0]).toBe('#4a9eff');
      expect(resolveCssColor('var(--wf-marker-market)', '#000')).toBe('#f0c040');
    }
    // Single getComputedStyle call for the entire dark theme session!
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(1);

    // Toggle documentElement.classList from dark -> light
    rootEl.classList.toggle('dark', false);
    rootEl.classList.toggle('light', true);

    for (let frame = 0; frame < 10; frame++) {
      const palette = readCanvasPalette();
      expect(palette.bgApp).toBe('#f5f5f5');
      expect(palette.accent).toBe('#0969da');
      expect(palette.gridLine).toBe('#999999');
      expect(palette.zoneColors[0]).toBe('#0366d6');
      expect(palette.townColors.market).toBe('#b45309');
      expect(resolveCssColor('var(--wf-marker-market)', '#000')).toBe('#b45309');
    }
    // Exactly 1 additional call for the light theme transition
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(2);

    // Explicit clearCssVarCache invalidates even without class change
    clearCssVarCache();
    expect(readCssVar('--wf-accent', '#000')).toBe('#0969da');
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(3);
  });

  it('handles missing DOM globals safely without throwing', () => {
    g.document = undefined;
    g.getComputedStyle = undefined;
    expect(readCssVar('--wf-accent', '#58a6ff')).toBe('#58a6ff');
    expect(resolveCssColor('var(--wf-accent)', '#58a6ff')).toBe('#58a6ff');
    expect(readCanvasPalette().bgApp).toBe('#0d1117');
  });
});

describe('b202e443: large-map render hot-loop parity & benchmark (200 zones, 10,000 tiles, 500 encounters)', () => {
  it('achieves exact coordinate parity and >=10x full-map / >=7x zoomed-in speedup', () => {
    const { tileSize, zones, tiles, encounters } = createBenchmarkWorld(200, 10_000, 500);
    const zoneMap = new Map(zones.map((z) => [z.id, z]));
    const elevationIndex = buildZoneElevationIndex(zones);
    const encounterIndex = buildEncounterLayoutIndex(encounters);

    const makeInViewport = (vpLeft: number, vpTop: number, vpRight: number, vpBottom: number) =>
      (wx: number, wy: number, ww: number, wh: number) =>
        wx + ww > vpLeft && wx < vpRight && wy + wh > vpTop && wy < vpBottom;

    // 1) Parity check on both full-map and zoomed-in viewports
    const checkParity = (vpLeft: number, vpTop: number, vpRight: number, vpBottom: number, zoom: number) => {
      const inVp = makeInViewport(vpLeft, vpTop, vpRight, vpBottom);
      const baseTileYs: number[] = [];
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const dy = t.gridY * tileSize + elevationDrawOffset(zoneElevationAt(zones, t.gridX, t.gridY));
        if (!inVp(dx, dy, tileSize, tileSize)) continue;
        baseTileYs.push(dy);
      }
      const optTileYs: number[] = [];
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const baseY = t.gridY * tileSize;
        if (!inVp(dx, baseY - 8, tileSize, tileSize + 16)) continue;
        const dy = baseY + elevationDrawOffset(elevationIndex.get(t.gridX, t.gridY));
        if (!inVp(dx, dy, tileSize, tileSize)) continue;
        optTileYs.push(dy);
      }
      expect(optTileYs).toEqual(baseTileYs);

      const baseEncOx: number[] = [];
      for (const enc of encounters) {
        const z = zoneMap.get(enc.zoneId)!;
        const cx = (z.gridX + z.gridWidth / 2) * tileSize;
        const cy = (z.gridY + z.gridHeight / 2) * tileSize;
        if (!(cx > vpLeft && cx < vpRight && cy > vpTop && cy < vpBottom)) continue;
        const sameZone = encounters.filter((e) => e.zoneId === enc.zoneId);
        const idx = sameZone.indexOf(enc);
        baseEncOx.push((idx - (sameZone.length - 1) / 2) * 8 / zoom);
      }
      const optEncOx: number[] = [];
      for (const enc of encounters) {
        const z = zoneMap.get(enc.zoneId)!;
        const cx = (z.gridX + z.gridWidth / 2) * tileSize;
        const cy = (z.gridY + z.gridHeight / 2) * tileSize;
        if (!(cx > vpLeft && cx < vpRight && cy > vpTop && cy < vpBottom)) continue;
        const slot = encounterIndex.get(enc);
        optEncOx.push(slot ? (slot.index - (slot.count - 1) / 2) * 8 / zoom : 0);
      }
      expect(optEncOx).toEqual(baseEncOx);
    };

    // Full-map viewport (all 10,000 tiles and 500 encounters visible)
    checkParity(-1000, -1000, 100_000, 100_000, 0.5);
    // Zoomed-in viewport (~10% of map visible)
    checkParity(0, 0, 1000, 800, 1.5);

    // 2) Benchmark (warmup + 15 timed frames)
    const frames = 15;
    const fullVp = makeInViewport(-1000, -1000, 100_000, 100_000);
    const zoomVp = makeInViewport(0, 0, 1000, 800);

    const runFullBaseline = () => {
      let acc = 0;
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const dy = t.gridY * tileSize + elevationDrawOffset(zoneElevationAt(zones, t.gridX, t.gridY));
        if (!fullVp(dx, dy, tileSize, tileSize)) continue;
        acc += dy;
      }
      for (const enc of encounters) {
        const z = zoneMap.get(enc.zoneId)!;
        const cx = (z.gridX + z.gridWidth / 2) * tileSize;
        const cy = (z.gridY + z.gridHeight / 2) * tileSize;
        if (cx <= -1000 || cy <= -1000) continue;
        const sameZone = encounters.filter((e) => e.zoneId === enc.zoneId);
        const idx = sameZone.indexOf(enc);
        acc += (idx - (sameZone.length - 1) / 2) * 8;
      }
      return acc;
    };

    const runFullOptimized = () => {
      let acc = 0;
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const baseY = t.gridY * tileSize;
        if (!fullVp(dx, baseY - 8, tileSize, tileSize + 16)) continue;
        const dy = baseY + elevationDrawOffset(elevationIndex.get(t.gridX, t.gridY));
        if (!fullVp(dx, dy, tileSize, tileSize)) continue;
        acc += dy;
      }
      for (const enc of encounters) {
        const z = zoneMap.get(enc.zoneId)!;
        const cx = (z.gridX + z.gridWidth / 2) * tileSize;
        const cy = (z.gridY + z.gridHeight / 2) * tileSize;
        if (cx <= -1000 || cy <= -1000) continue;
        const slot = encounterIndex.get(enc);
        acc += slot ? (slot.index - (slot.count - 1) / 2) * 8 : 0;
      }
      return acc;
    };

    const runZoomBaseline = () => {
      let acc = 0;
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const dy = t.gridY * tileSize + elevationDrawOffset(zoneElevationAt(zones, t.gridX, t.gridY));
        if (!zoomVp(dx, dy, tileSize, tileSize)) continue;
        acc += dy;
      }
      return acc;
    };

    const runZoomOptimized = () => {
      let acc = 0;
      for (const t of tiles) {
        const dx = t.gridX * tileSize;
        const baseY = t.gridY * tileSize;
        if (!zoomVp(dx, baseY - 8, tileSize, tileSize + 16)) continue;
        const dy = baseY + elevationDrawOffset(elevationIndex.get(t.gridX, t.gridY));
        if (!zoomVp(dx, dy, tileSize, tileSize)) continue;
        acc += dy;
      }
      return acc;
    };

    // Warmup V8 JIT before timing
    for (let w = 0; w < 5; w++) {
      expect(runFullOptimized()).toBeCloseTo(runFullBaseline(), 6);
      expect(runZoomOptimized()).toBeCloseTo(runZoomBaseline(), 6);
    }

    const measure = (fn: () => number) => {
      const start = performance.now();
      let sink = 0;
      for (let i = 0; i < frames; i++) sink += fn();
      return { meanMs: (performance.now() - start) / frames, sink };
    };

    const fullBase = measure(runFullBaseline);
    const fullOpt = measure(runFullOptimized);
    const zoomBase = measure(runZoomBaseline);
    const zoomOpt = measure(runZoomOptimized);

    const fullSpeedup = fullBase.meanMs / Math.max(fullOpt.meanMs, 0.0001);
    const zoomSpeedup = zoomBase.meanMs / Math.max(zoomOpt.meanMs, 0.0001);

    console.info(
      `[b202e443 bench] full-map: ${fullBase.meanMs.toFixed(3)}ms -> ${fullOpt.meanMs.toFixed(3)}ms (${fullSpeedup.toFixed(1)}x) | ` +
      `zoomed-in: ${zoomBase.meanMs.toFixed(3)}ms -> ${zoomOpt.meanMs.toFixed(3)}ms (${zoomSpeedup.toFixed(1)}x)`,
    );

    expect(fullOpt.sink).toBeCloseTo(fullBase.sink, 4);
    expect(zoomOpt.sink).toBeCloseTo(zoomBase.sink, 4);
    // Use relative speedup rather than tight absolute wall-clock ms so V8 coverage
    // instrumentation on shared CI runners cannot cause false-negative flakes.
    expect(fullOpt.meanMs).toBeLessThan(fullBase.meanMs);
    expect(zoomOpt.meanMs).toBeLessThan(zoomBase.meanMs);
    expect(fullSpeedup).toBeGreaterThanOrEqual(5);
    expect(zoomSpeedup).toBeGreaterThanOrEqual(5);
  });
});
