// wave-w11-editor-stage-d.test.ts — Wave 11 Stage D (Visual & Bundle Polish) regression suite
// Covers: F-6ebabb6c, F-868cadf7, F-87c905e1, F-94bf2343, F-3e8c1dba, F-7e48d9af, F-bfc6908b.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const hookSlots: unknown[] = [];
let hookIdx = 0;
const pendingEffects: Array<{ cb: () => void | (() => void) }> = [];
const cleanups: Array<() => void> = [];

function resetHooks() {
  while (cleanups.length > 0) {
    try { cleanups.pop()!(); } catch { /* ignore */ }
  }
  hookSlots.length = 0;
  hookIdx = 0;
  pendingEffects.length = 0;
}

function flushEffects() {
  while (pendingEffects.length > 0) {
    const eff = pendingEffects.shift()!;
    const ret = eff.cb();
    if (typeof ret === 'function') cleanups.push(ret);
  }
}

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const i = hookIdx++;
      if (!(i in hookSlots)) {
        hookSlots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        hookSlots[i] = typeof next === 'function' ? (next as (prev: T) => T)(hookSlots[i] as T) : next;
      };
      return [hookSlots[i] as T, setState] as const;
    },
    useRef: <T,>(initial: T) => {
      const i = hookIdx++;
      if (!(i in hookSlots)) {
        hookSlots[i] = { current: initial };
      }
      return hookSlots[i] as { current: T };
    },
    useMemo: <T,>(factory: () => T) => {
      hookIdx++;
      return factory();
    },
    useCallback: <T extends (...args: never[]) => unknown>(fn: T) => {
      hookIdx++;
      return fn;
    },
    useEffect: (cb: () => void | (() => void)) => {
      hookIdx++;
      pendingEffects.push({ cb });
    },
  };
});

vi.mock('zustand', async () => {
  const { createStore } = await import('zustand/vanilla');
  type AnyStateCreator = import('zustand/vanilla').StateCreator<unknown>;
  const identity = <T,>(x: T) => x;
  const createImpl = (createState: AnyStateCreator) => {
    const api = createStore<unknown>(createState);
    const useBoundStore = (selector: (s: unknown) => unknown = identity) => selector(api.getState());
    return Object.assign(useBoundStore, api);
  };
  const create = (createState?: AnyStateCreator) =>
    createState ? createImpl(createState) : createImpl;
  return { create };
});

const storageMap = new Map<string, string>();
function installMockStorage() {
  storageMap.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storageMap.set(k, String(v)); },
      removeItem: (k: string) => { storageMap.delete(k); },
      clear: () => { storageMap.clear(); },
      key: (i: number) => [...storageMap.keys()][i] ?? null,
      get length() { return storageMap.size; },
    },
    writable: true,
    configurable: true,
  });
}
installMockStorage();

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fragment, Suspense, type ReactNode } from 'react';
import {
  AI_RPG_ENCOUNTER_ANCHOR_TYPES as EXPORT_ANCHOR_TYPES,
  AI_RPG_ENCOUNTER_TYPE_MAP as EXPORT_TYPE_MAP,
  AI_RPG_DROPPED_ENCOUNTER_TYPES as EXPORT_DROPPED_TYPES,
  isAiRpgEncounterAnchorType as exportIsAnchorType,
} from '@world-forge/export-ai-rpg';
import {
  AI_RPG_ENCOUNTER_ANCHOR_TYPES,
  AI_RPG_ENCOUNTER_TYPE_MAP,
  AI_RPG_DROPPED_ENCOUNTER_TYPES,
  isAiRpgEncounterAnchorType,
} from '../ai-rpg-encounter-compat.js';
import {
  requestTemplateManagerTab,
  consumePendingTemplateManagerTab,
} from '../panels/template-manager-tab.js';
import { ModalLayer } from '../panels/ModalLayer.js';
import { Canvas, MAX_CANVAS_DPR, computeCanvasBackingSize } from '../Canvas.js';
import { ToolPalette } from '../panels/ToolPalette.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { ScenePreview } from '../panels/ScenePreview.js';
import { EntityProperties } from '../panels/EntityProperties.js';
import { ItemProperties } from '../panels/ItemProperties.js';
import { LandmarkProperties } from '../LandmarkProperties.js';
import { MissingAssetNotice, prefersReducedMotion, useFocusHighlight } from '../panels/shared.js';
import { parseNamedNumbers } from '../panels/entity-properties-helpers.js';
import { parseRecordNumbers } from '../panels/BuildCatalogPanel.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';
import { useModalStore } from '../store/modal-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const editorRoot = join(__dirname, '..', '..');
const srcRoot = join(__dirname, '..');

function readEditorFile(rel: string): string {
  return readFileSync(join(editorRoot, rel), 'utf8');
}

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}

function isVNode(x: unknown): x is VNode {
  return Boolean(x) && typeof x === 'object' && 'type' in (x as Record<string, unknown>) && 'props' in (x as Record<string, unknown>);
}

function renderRoot<P extends Record<string, unknown>>(Component: (props: P) => ReactNode, props: P): ReactNode {
  hookIdx = 0;
  return Component(props);
}

function collectAll(node: ReactNode | VNode, pred: (v: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectAll(child, pred, out);
    return out;
  }
  if (!isVNode(node)) return out;
  if (node.type === Fragment || node.type === Suspense) {
    collectAll(node.props.children as ReactNode, pred, out);
    return out;
  }
  if (typeof node.type === 'function') {
    const rendered = (node.type as (p: Record<string, unknown>) => ReactNode)(node.props);
    collectAll(rendered, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  collectAll(node.props.children as ReactNode, pred, out);
  return out;
}

function textContent(node: ReactNode | VNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (!isVNode(node)) return '';
  if (node.type === Fragment || node.type === Suspense) {
    return textContent(node.props.children as ReactNode);
  }
  if (typeof node.type === 'function') {
    return textContent((node.type as (p: Record<string, unknown>) => ReactNode)(node.props));
  }
  return textContent(node.props.children as ReactNode);
}

const origWindow = globalThis.window;
const origDocument = globalThis.document;
const origResizeObserver = globalThis.ResizeObserver;

function makeTestProject() {
  const p = createEmptyProject();
  p.zones = [{
    id: 'z1',
    name: 'Courtyard',
    tags: [],
    description: '',
    gridX: 0,
    gridY: 0,
    gridWidth: 10,
    gridHeight: 8,
    neighbors: [],
    exits: [],
    light: 6,
    noise: 2,
    hazards: [],
    interactables: [],
    backgroundId: 'missing-bg',
    tilesetId: 'missing-tileset',
    skylineRef: 'missing-skyline',
  }];
  p.entityPlacements = [{
    entityId: 'ent-1',
    zoneId: 'z1',
    name: 'Guard',
    role: 'npc',
    tags: [],
    portraitId: 'missing-portrait',
    spriteId: 'missing-sprite',
  }];
  p.itemPlacements = [{
    itemId: 'item-1',
    zoneId: 'z1',
    name: 'Lantern',
    hidden: false,
    iconId: 'missing-item-icon',
  }];
  p.landmarks = [{
    id: 'lm-1',
    zoneId: 'z1',
    name: 'Obelisk',
    gridX: 3,
    gridY: 3,
    tags: [],
    interactionType: 'inspect',
    iconId: 'missing-lm-icon',
  }];
  p.assets = [];
  return p;
}

beforeEach(() => {
  resetHooks();
  installMockStorage();
  useProjectStore.setState({ project: makeTestProject(), dirty: false, undoStack: [], redoStack: [], revision: 0 });
  useEditorStore.setState({
    selection: emptySelection(),
    selectedConnection: null,
    viewport: { panX: 0, panY: 0, zoom: 1 },
    rightTab: 'map',
    focusTarget: null,
    hiddenIds: new Set<string>(),
    showTown: true,
    showSearch: false,
    showRendererDiagnostics: false,
  });
  useModalStore.setState({ activeModal: null });
});

afterEach(() => {
  resetHooks();
  Object.defineProperty(globalThis, 'window', { value: origWindow, writable: true, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: origDocument, writable: true, configurable: true });
  Object.defineProperty(globalThis, 'ResizeObserver', { value: origResizeObserver, writable: true, configurable: true });
});

// ── F-6ebabb6c: Bundle code-splitting & AI RPG compat parity ─────────────────

describe('F-6ebabb6c: Vite bundle split and encounter-compat parity', () => {
  it('keeps local ai-rpg-encounter-compat tables in 100% parity with @world-forge/export-ai-rpg', () => {
    expect([...AI_RPG_ENCOUNTER_ANCHOR_TYPES]).toEqual([...EXPORT_ANCHOR_TYPES]);
    expect(Object.entries(AI_RPG_ENCOUNTER_TYPE_MAP)).toEqual(Object.entries(EXPORT_TYPE_MAP));
    expect([...AI_RPG_DROPPED_ENCOUNTER_TYPES]).toEqual([...EXPORT_DROPPED_TYPES]);
    for (const candidate of [...EXPORT_ANCHOR_TYPES, ...Object.keys(EXPORT_TYPE_MAP), ...EXPORT_DROPPED_TYPES, 'custom']) {
      expect(isAiRpgEncounterAnchorType(candidate)).toBe(exportIsAnchorType(candidate));
    }
  });

  it('removes static runtime @world-forge/export-ai-rpg imports from App.tsx and speed-panel-steps.ts', () => {
    const appSrc = readEditorFile('src/App.tsx');
    const stepsSrc = readEditorFile('src/speed-panel-steps.ts');
    const staticRuntimeImport = /^\s*import\s+(?!type\b)[^;]*['"]@world-forge\/export-ai-rpg['"]/m;
    expect(staticRuntimeImport.test(appSrc)).toBe(false);
    expect(staticRuntimeImport.test(stepsSrc)).toBe(false);
    expect(appSrc).toContain("import('./panels/ai-rpg-loader.js')");
  });

  it('lazy-loads modals via React.lazy inside Suspense in ModalLayer.tsx and decouples requestTemplateManagerTab', () => {
    const modalLayerSrc = readEditorFile('src/panels/ModalLayer.tsx');
    expect(modalLayerSrc).toContain('lazy(');
    expect(modalLayerSrc).toContain('<Suspense fallback={null}>');
    for (const modal of ['ExportModal', 'ImportModal', 'TemplateManager', 'SaveTemplateModal', 'SaveKitModal', 'SearchOverlay', 'OptionsModal']) {
      expect(modalLayerSrc).toContain(`import('../panels/${modal}.js')`);
    }

    // ModalLayer renders cleanly with no active modal
    const tree = renderRoot(ModalLayer, {});
    expect(isVNode(tree)).toBe(true);
    expect((tree as VNode).type).toBe(Suspense);

    // Tab handoff works via lightweight template-manager-tab module
    requestTemplateManagerTab('starters');
    expect(consumePendingTemplateManagerTab()).toBe('starters');
    expect(consumePendingTemplateManagerTab()).toBeNull();
  });
});

// ── F-868cadf7: HiDPI DPR backing store + ResizeObserver ─────────────────────

describe('F-868cadf7: Canvas HiDPI backing store (capped DPR <= 2) and ResizeObserver', () => {
  it('computes logical CSS and DPR-capped backing dimensions accurately', () => {
    expect(MAX_CANVAS_DPR).toBe(2);
    expect(computeCanvasBackingSize(800, 600, 1)).toEqual({
      cssWidth: 800,
      cssHeight: 600,
      dpr: 1,
      backingWidth: 800,
      backingHeight: 600,
    });
    expect(computeCanvasBackingSize(800, 600, 2)).toEqual({
      cssWidth: 800,
      cssHeight: 600,
      dpr: 2,
      backingWidth: 1600,
      backingHeight: 1200,
    });
    // DPR > 2 is capped at 2
    expect(computeCanvasBackingSize(500, 400, 3)).toEqual({
      cssWidth: 500,
      cssHeight: 400,
      dpr: 2,
      backingWidth: 1000,
      backingHeight: 800,
    });
    // Invalid/non-positive inputs fail safe
    expect(computeCanvasBackingSize(-10, Number.NaN, 0)).toEqual({
      cssWidth: 0,
      cssHeight: 0,
      dpr: 1,
      backingWidth: 0,
      backingHeight: 0,
    });
  });

  it('scales canvas backing store by capped DPR, applies DPR transform, and observes canvas resizes via ResizeObserver', () => {
    const transforms: number[][] = [];
    const fillRects: number[][] = [];
    const mockCtx = {
      setTransform: (...args: number[]) => { transforms.push(args); },
      fillRect: (...args: number[]) => { fillRects.push(args); },
      strokeRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill: () => {},
      arc: () => {},
      rect: () => {},
      setLineDash: () => {},
      save: () => {},
      restore: () => {},
      fillText: () => {},
      measureText: () => ({ width: 20 }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '10px monospace',
      textAlign: 'start',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: true,
    };
    const fakeCanvas = {
      offsetWidth: 500,
      offsetHeight: 400,
      width: 0,
      height: 0,
      getContext: () => mockCtx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 400 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    let observedEl: unknown = null;
    let resizeCb: (() => void) | null = null;
    let disconnected = false;
    class FakeResizeObserver {
      constructor(cb: () => void) { resizeCb = cb; }
      observe(el: unknown) { observedEl = el; }
      disconnect() { disconnected = true; }
    }

    const winListeners = new Map<string, Set<() => void>>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        devicePixelRatio: 3,
        addEventListener: (ev: string, fn: () => void) => {
          if (!winListeners.has(ev)) winListeners.set(ev, new Set());
          winListeners.get(ev)!.add(fn);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          winListeners.get(ev)?.delete(fn);
        },
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        documentElement: {},
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: FakeResizeObserver,
      writable: true,
      configurable: true,
    });

    useEditorStore.setState({ viewport: { panX: 10, panY: 20, zoom: 1.5 } });
    const tree = renderRoot(Canvas, {});
    const canvasNodes = collectAll(tree, (el) => el.type === 'canvas');
    expect(canvasNodes.length).toBeGreaterThan(0);
    const canvasRefObj = canvasNodes[0].props.ref as { current: unknown };
    canvasRefObj.current = fakeCanvas;

    flushEffects();

    // Backing store scaled by capped DPR = 2 (500*2 = 1000, 400*2 = 800)
    expect(fakeCanvas.width).toBe(1000);
    expect(fakeCanvas.height).toBe(800);
    // Clear identity transform, world transform (zoom*dpr = 3, -pan*zoom*dpr), screen overlay transform (dpr = 2)
    expect(transforms[0]).toEqual([1, 0, 0, 1, 0, 0]);
    expect(transforms[1]).toEqual([3, 0, 0, 3, -30, -60]);
    expect(transforms[transforms.length - 1]).toEqual([2, 0, 0, 2, 0, 0]);
    // Full backing store cleared
    expect(fillRects[0]).toEqual([0, 0, 1000, 800]);
    // ResizeObserver attached to canvas and redraws on container resize (e.g. sidebar toggle)
    expect(observedEl).toBe(fakeCanvas);
    fakeCanvas.offsetWidth = 640;
    fakeCanvas.offsetHeight = 480;
    resizeCb!();
    expect(fakeCanvas.width).toBe(1280);
    expect(fakeCanvas.height).toBe(960);

    // Unmount disconnects ResizeObserver cleanly
    resetHooks();
    expect(disconnected).toBe(true);
  });

  it('falls back gracefully when a mock 2D context does not implement setTransform', () => {
    const scaleCalls: number[][] = [];
    const mockCtxNoSetTransform = {
      scale: (x: number, y: number) => { scaleCalls.push([x, y]); },
      fillRect: () => {},
      strokeRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill: () => {},
      arc: () => {},
      rect: () => {},
      setLineDash: () => {},
      save: () => {},
      restore: () => {},
      fillText: () => {},
      measureText: () => ({ width: 10 }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '10px monospace',
      textAlign: 'start',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: true,
    };
    const fakeCanvas = {
      offsetWidth: 300,
      offsetHeight: 200,
      width: 0,
      height: 0,
      getContext: () => mockCtxNoSetTransform,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    Object.defineProperty(globalThis, 'window', {
      value: {
        devicePixelRatio: 2,
        addEventListener: () => {},
        removeEventListener: () => {},
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: { documentElement: {}, addEventListener: () => {}, removeEventListener: () => {} },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', { value: undefined, writable: true, configurable: true });

    const tree = renderRoot(Canvas, {});
    const canvasNodes = collectAll(tree, (el) => el.type === 'canvas');
    (canvasNodes[0].props.ref as { current: unknown }).current = fakeCanvas;
    expect(() => flushEffects()).not.toThrow();
    expect(scaleCalls.length).toBeGreaterThan(0);
  });
});

// ── F-87c905e1: prefers-reduced-motion: reduce ───────────────────────────────

describe('F-87c905e1: prefers-reduced-motion handling', () => {
  it('defines @media (prefers-reduced-motion: reduce) in theme.css and routes inline transitions through CSS tokens', () => {
    const css = readEditorFile('src/ui/theme.css');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('--wf-transition-fast: 0ms;');
    expect(css).toContain('--wf-transition-normal: 0ms;');
    expect(css).toContain('scroll-behavior: auto !important;');

    const appSrc = readEditorFile('src/App.tsx');
    expect(appSrc).not.toContain('width 0.15s ease');
    expect(appSrc).toContain('width var(--wf-transition-fast)');

    const checklistSrc = readEditorFile('src/panels/ChecklistPanel.tsx');
    expect(checklistSrc).not.toContain("'width 0.3s'");
    expect(checklistSrc).toContain('width var(--wf-transition-normal)');

    const validationSrc = readEditorFile('src/panels/ValidationPanel.tsx');
    expect(validationSrc).not.toContain("'background 0.15s'");
    expect(validationSrc).toContain('background var(--wf-transition-fast)');
  });

  it('switches scrollIntoView behavior from smooth to auto when prefers-reduced-motion matches', () => {
    const scrollCalls: Array<ScrollIntoViewOptions> = [];
    const fakeEl = {
      scrollIntoView: (opts: ScrollIntoViewOptions) => { scrollCalls.push(opts); },
      style: { outline: '', outlineOffset: '' },
    };

    // 1. Reduced motion OFF -> smooth
    Object.defineProperty(globalThis, 'window', {
      value: { matchMedia: () => ({ matches: false }) },
      writable: true,
      configurable: true,
    });
    expect(prefersReducedMotion()).toBe(false);

    useEditorStore.setState({ focusTarget: { domain: 'items', timestamp: 1 } });
    function Harness() {
      const ref = useFocusHighlight('items');
      (ref as unknown as { current: typeof fakeEl }).current = fakeEl;
      return null;
    }
    renderRoot(Harness, {});
    flushEffects();
    expect(scrollCalls[0]).toEqual({ behavior: 'smooth', block: 'nearest' });

    // 2. Reduced motion ON -> auto
    resetHooks();
    Object.defineProperty(globalThis, 'window', {
      value: { matchMedia: (q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)' }) },
      writable: true,
      configurable: true,
    });
    expect(prefersReducedMotion()).toBe(true);

    useEditorStore.setState({ focusTarget: { domain: 'items', timestamp: 2 } });
    renderRoot(Harness, {});
    flushEffects();
    expect(scrollCalls[1]).toEqual({ behavior: 'auto', block: 'nearest' });

    // ZoneProperties also routes scrollIntoView through prefersReducedMotion()
    const zonePropsSrc = readEditorFile('src/panels/ZoneProperties.tsx');
    expect(zonePropsSrc).toContain("behavior: prefersReducedMotion() ? 'auto' : 'smooth'");
  });
});

// ── F-94bf2343: ToolPalette Town LayerChip ───────────────────────────────────

describe('F-94bf2343: ToolPalette renders Town LayerChip wired to showTown / toggleTown', () => {
  it('renders Town LayerChip with aria-pressed and toggles store showTown on click', () => {
    useEditorStore.setState({ showTown: true });
    let tree = renderRoot(ToolPalette, {});
    let townBtn = collectAll(tree, (el) => el.type === 'button' && textContent(el).includes('Town'))[0];
    expect(townBtn).toBeDefined();
    expect(townBtn.props['aria-pressed']).toBe(true);

    (townBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().showTown).toBe(false);

    resetHooks();
    tree = renderRoot(ToolPalette, {});
    townBtn = collectAll(tree, (el) => el.type === 'button' && textContent(el).includes('Town'))[0];
    expect(townBtn.props['aria-pressed']).toBe(false);

    (townBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().showTown).toBe(true);
  });
});

// ── F-3e8c1dba: Actionable MissingAssetNotice across all 5 inspectors ────────

describe('F-3e8c1dba: Actionable MissingAssetNotice across Zone, ScenePreview, Entity, Item, and Landmark inspectors', () => {
  const fakeEvent = { preventDefault: () => {}, stopPropagation: () => {} };

  it('ZoneProperties renders MissingAssetNotice for backgroundId, tilesetId, skylineRef with working Clear and Fix in Deps', () => {
    useEditorStore.setState({ selection: { ...emptySelection(), zones: ['z1'] }, rightTab: 'map' });
    const tree = renderRoot(ZoneProperties, {});

    for (const id of ['missing-bg', 'missing-tileset', 'missing-skyline']) {
      const notice = collectAll(tree, (el) => el.props['data-testid'] === `wf-missing-asset-${id}`)[0];
      expect(notice).toBeDefined();
      expect(textContent(notice)).toContain(`Missing asset: ${id}`);
    }

    // Click Clear on each field
    const clearBg = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-bg')[0];
    const clearTs = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-tileset')[0];
    const clearSky = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-skyline')[0];
    (clearBg.props.onClick as (e: unknown) => void)(fakeEvent);
    (clearTs.props.onClick as (e: unknown) => void)(fakeEvent);
    (clearSky.props.onClick as (e: unknown) => void)(fakeEvent);

    const z = useProjectStore.getState().project.zones[0];
    expect(z.backgroundId).toBeUndefined();
    expect(z.tilesetId).toBeUndefined();
    expect(z.skylineRef).toBeUndefined();

    // Fix in Deps switches rightTab to 'deps'
    const fixDeps = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-deps-missing-bg')[0];
    (fixDeps.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useEditorStore.getState().rightTab).toBe('deps');
  });

  it('ScenePreview renders actionable MissingAssetNotice for missing background/tileset/entity/landmark/item assets', () => {
    useEditorStore.setState({ rightTab: 'map' });
    const tree = renderRoot(ScenePreview, { zoneId: 'z1' });
    for (const id of ['missing-bg', 'missing-tileset', 'missing-portrait', 'missing-sprite', 'missing-lm-icon', 'missing-item-icon']) {
      const notice = collectAll(tree, (el) => el.props['data-testid'] === `wf-missing-asset-${id}`)[0];
      expect(notice).toBeDefined();
      expect(textContent(notice)).toContain(`Missing asset: ${id}`);
    }
    const clearPortrait = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-portrait')[0];
    (clearPortrait.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useProjectStore.getState().project.entityPlacements[0].portraitId).toBeUndefined();

    const fixDeps = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-deps-missing-item-icon')[0];
    (fixDeps.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useEditorStore.getState().rightTab).toBe('deps');
  });

  it('EntityProperties renders MissingAssetNotice for portraitId and spriteId with working Clear and Fix in Deps', () => {
    useEditorStore.setState({ selection: { ...emptySelection(), entities: ['ent-1'] }, rightTab: 'map' });
    const tree = renderRoot(EntityProperties, {});

    const clearPortrait = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-portrait')[0];
    const clearSprite = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-sprite')[0];
    expect(clearPortrait).toBeDefined();
    expect(clearSprite).toBeDefined();

    (clearPortrait.props.onClick as (e: unknown) => void)(fakeEvent);
    (clearSprite.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useProjectStore.getState().project.entityPlacements[0].portraitId).toBeUndefined();
    expect(useProjectStore.getState().project.entityPlacements[0].spriteId).toBeUndefined();

    const fixDeps = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-deps-missing-portrait')[0];
    (fixDeps.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useEditorStore.getState().rightTab).toBe('deps');
  });

  it('ItemProperties renders MissingAssetNotice for iconId with working Clear and Fix in Deps', () => {
    useEditorStore.setState({ selection: { ...emptySelection(), items: ['item-1'] }, rightTab: 'map' });
    const tree = renderRoot(ItemProperties, {});

    const clearIcon = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-item-icon')[0];
    expect(clearIcon).toBeDefined();
    (clearIcon.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useProjectStore.getState().project.itemPlacements[0].iconId).toBeUndefined();

    const fixDeps = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-deps-missing-item-icon')[0];
    (fixDeps.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useEditorStore.getState().rightTab).toBe('deps');
  });

  it('LandmarkProperties renders MissingAssetNotice for iconId with working Clear and Fix in Deps', () => {
    useEditorStore.setState({ selection: { ...emptySelection(), landmarks: ['lm-1'] }, rightTab: 'map' });
    const tree = renderRoot(LandmarkProperties, {});

    const clearIcon = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-missing-lm-icon')[0];
    expect(clearIcon).toBeDefined();
    (clearIcon.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useProjectStore.getState().project.landmarks[0].iconId).toBeUndefined();

    const fixDeps = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-deps-missing-lm-icon')[0];
    (fixDeps.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(useEditorStore.getState().rightTab).toBe('deps');
  });

  it('MissingAssetNotice renders cleanly directly', () => {
    let cleared = false;
    const tree = renderRoot(MissingAssetNotice, { assetId: 'orphan-1', onClear: () => { cleared = true; } });
    expect(textContent(tree)).toContain('Missing asset: orphan-1');
    const btn = collectAll(tree, (el) => el.props['data-testid'] === 'wf-missing-asset-clear-orphan-1')[0];
    (btn.props.onClick as (e: unknown) => void)(fakeEvent);
    expect(cleared).toBe(true);
  });
});

// ── F-7e48d9af: isDangerousObjectKey guard ───────────────────────────────────

describe('F-7e48d9af: parseNamedNumbers and parseRecordNumbers reject prototype-pollution keys', () => {
  it('parseNamedNumbers drops __proto__, constructor, prototype and defines safe own properties', () => {
    const res = parseNamedNumbers('__proto__:99, constructor:1, prototype:2, hp:15, vigor:4');
    expect(Object.getOwnPropertyNames(res)).toEqual(['hp', 'vigor']);
    expect(res).toEqual({ hp: 15, vigor: 4 });
    expect(Object.prototype.hasOwnProperty.call(res, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>)['hp']).toBeUndefined();
  });

  it('parseRecordNumbers drops __proto__, constructor, prototype and defines safe own properties', () => {
    const res = parseRecordNumbers('__proto__:42, constructor:7, prototype:8, will:3, instinct:2');
    expect(Object.getOwnPropertyNames(res)).toEqual(['will', 'instinct']);
    expect(res).toEqual({ will: 3, instinct: 2 });
    expect(Object.prototype.hasOwnProperty.call(res, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>)['will']).toBeUndefined();
  });
});

// ── F-bfc6908b: Remove redundant unused packages/editor/public/logo.png ──────

describe('F-bfc6908b: redundant public/logo.png removed while README logo.png preserved', () => {
  it('removes packages/editor/public/logo.png and keeps packages/editor/logo.png intact', () => {
    expect(existsSync(join(editorRoot, 'public', 'logo.png'))).toBe(false);
    expect(existsSync(join(editorRoot, 'logo.png'))).toBe(true);
    // Double-check srcRoot resolves inside worktree
    expect(existsSync(join(srcRoot, 'App.tsx'))).toBe(true);
  });
});
