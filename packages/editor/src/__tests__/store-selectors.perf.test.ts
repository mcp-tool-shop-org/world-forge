// store-selectors.perf.test.ts — regression and performance proof suite for
// Stitch Loop insight 5ae43db5 (equality guards, scoped Zustand selectors,
// and mount-only Canvas DOM observers / wheel listener).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Dependency-aware React hook harness so we can mount real components (Canvas,
// App, ObjectListPanel, ValidationPanel, ZoneProperties, ToolPalette), track
// exact Zustand selector subscriptions, and verify mount-only useEffect lifecycles.
type EffectRecord = {
  deps: unknown[] | undefined;
  cleanup?: () => void;
};

type ComponentInstance = {
  slots: unknown[];
  effects: Map<number, EffectRecord>;
  pendingEffects: Array<{ slotIdx: number; cb: () => void | (() => void); deps: unknown[] | undefined }>;
  editorSelectors: Array<{ selector: (s: unknown) => unknown; lastValue: unknown }>;
  projectSelectors: Array<{ selector: (s: unknown) => unknown; lastValue: unknown }>;
  hookIdx: number;
};

let activeInstance: ComponentInstance | null = null;

function createInstance(): ComponentInstance {
  return {
    slots: [],
    effects: new Map(),
    pendingEffects: [],
    editorSelectors: [],
    projectSelectors: [],
    hookIdx: 0,
  };
}

function depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

function flushInstanceEffects(inst: ComponentInstance): void {
  const queue = inst.pendingEffects.splice(0);
  for (const item of queue) {
    const prev = inst.effects.get(item.slotIdx);
    if (prev && depsEqual(prev.deps, item.deps)) continue;
    if (prev?.cleanup) {
      try { prev.cleanup(); } catch { /* ignore */ }
    }
    const ret = item.cb();
    inst.effects.set(item.slotIdx, {
      deps: item.deps,
      cleanup: typeof ret === 'function' ? ret : undefined,
    });
  }
}

function unmountInstance(inst: ComponentInstance): void {
  for (const eff of inst.effects.values()) {
    if (eff.cleanup) {
      try { eff.cleanup(); } catch { /* ignore */ }
    }
  }
  inst.effects.clear();
  inst.pendingEffects.length = 0;
}

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const inst = activeInstance;
      if (!inst) return [typeof initial === 'function' ? (initial as () => T)() : initial, () => {}] as const;
      const i = inst.hookIdx++;
      if (!(i in inst.slots)) {
        inst.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        inst.slots[i] = typeof next === 'function' ? (next as (prev: T) => T)(inst.slots[i] as T) : next;
      };
      return [inst.slots[i] as T, setState] as const;
    },
    useRef: <T,>(initial: T) => {
      const inst = activeInstance;
      if (!inst) return { current: initial };
      const i = inst.hookIdx++;
      if (!(i in inst.slots)) {
        inst.slots[i] = { current: initial };
      }
      return inst.slots[i] as { current: T };
    },
    useMemo: <T,>(factory: () => T, deps?: unknown[]) => {
      const inst = activeInstance;
      if (!inst) return factory();
      const i = inst.hookIdx++;
      const prev = inst.slots[i] as { value: T; deps: unknown[] | undefined } | undefined;
      if (prev && depsEqual(prev.deps, deps)) {
        return prev.value;
      }
      const value = factory();
      inst.slots[i] = { value, deps };
      return value;
    },
    useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps?: unknown[]) => {
      const inst = activeInstance;
      if (!inst) return fn;
      const i = inst.hookIdx++;
      const prev = inst.slots[i] as { fn: T; deps: unknown[] | undefined } | undefined;
      if (prev && depsEqual(prev.deps, deps)) {
        return prev.fn;
      }
      inst.slots[i] = { fn, deps };
      return fn;
    },
    useEffect: (cb: () => void | (() => void), deps?: unknown[]) => {
      const inst = activeInstance;
      if (!inst) return;
      const slotIdx = inst.hookIdx++;
      inst.pendingEffects.push({ slotIdx, cb, deps });
    },
  };
});

// Track which Zustand stores are created so we can record per-component selector subscriptions
const storeRegistry = new Map<unknown, 'editor' | 'project' | 'other'>();

vi.mock('zustand', async () => {
  const { createStore } = await import('zustand/vanilla');
  type AnyStateCreator = import('zustand/vanilla').StateCreator<unknown>;
  const identity = <T,>(x: T) => x;
  const createImpl = (createState: AnyStateCreator) => {
    const api = createStore<unknown>(createState);
    const useBoundStore = (selector: (s: unknown) => unknown = identity) => {
      const value = selector(api.getState());
      const inst = activeInstance;
      if (inst) {
        const tag = storeRegistry.get(useBoundStore);
        if (tag === 'editor') {
          inst.editorSelectors.push({ selector, lastValue: value });
        } else if (tag === 'project') {
          inst.projectSelectors.push({ selector, lastValue: value });
        }
      }
      return value;
    };
    return Object.assign(useBoundStore, api);
  };
  const create = (createState?: AnyStateCreator) =>
    createState ? createImpl(createState) : createImpl;
  return { create };
});

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { MIN_ZOOM, MAX_ZOOM, DEFAULT_VIEWPORT } from '../viewport.js';
import { clearCssVarCache } from '../ui/css-var.js';
import { App } from '../App.js';
import { Canvas } from '../Canvas.js';
import { ObjectListPanel } from '../panels/ObjectListPanel.js';
import { ValidationPanel } from '../panels/ValidationPanel.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { ToolPalette } from '../panels/ToolPalette.js';

storeRegistry.set(useEditorStore, 'editor');
storeRegistry.set(useProjectStore, 'project');

const here = dirname(fileURLToPath(import.meta.url));
const editorSrcRoot = join(here, '..');

function renderComponent<P extends object>(
  inst: ComponentInstance,
  Comp: (props: P) => unknown,
  props: P,
): unknown {
  inst.hookIdx = 0;
  inst.editorSelectors = [];
  inst.projectSelectors = [];
  activeInstance = inst;
  try {
    return Comp(props);
  } finally {
    activeInstance = null;
  }
}

/**
 * Mount a component and subscribe to real Zustand state changes using the
 * exact Object.is selector-equality semantics of React 19 `useSyncExternalStore`.
 */
function mountReactive<P extends object>(Comp: (props: P) => unknown, props: P) {
  const inst = createInstance();
  let renderCount = 0;

  const rerender = () => {
    renderCount++;
    renderComponent(inst, Comp, props);
    flushInstanceEffects(inst);
  };

  const unsubEditor = useEditorStore.subscribe((nextState) => {
    let changed = false;
    for (const sub of inst.editorSelectors) {
      const nextVal = sub.selector(nextState);
      if (!Object.is(sub.lastValue, nextVal)) {
        changed = true;
        break;
      }
    }
    if (changed) rerender();
  });

  const unsubProject = useProjectStore.subscribe((nextState) => {
    let changed = false;
    for (const sub of inst.projectSelectors) {
      const nextVal = sub.selector(nextState);
      if (!Object.is(sub.lastValue, nextVal)) {
        changed = true;
        break;
      }
    }
    if (changed) rerender();
  });

  rerender();

  return {
    getRenderCount: () => renderCount,
    resetRenderCount: () => { renderCount = 0; },
    unmount: () => {
      unsubEditor();
      unsubProject();
      unmountInstance(inst);
    },
  };
}

function walkEditorSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== '__tests__') walkEditorSourceFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

describe('5ae43db5: editor-store setter equality guards', () => {
  beforeEach(() => {
    useEditorStore.setState({
      hoveredZoneId: null,
      viewport: { ...DEFAULT_VIEWPORT },
    });
  });

  it('setHoveredZone emits zero notifications when hoveredZoneId is unchanged', () => {
    const listener = vi.fn();
    const unsub = useEditorStore.subscribe(listener);
    try {
      // Already null -> repeated empty-canvas mousemove emits 0 notifications
      useEditorStore.getState().setHoveredZone(null);
      useEditorStore.getState().setHoveredZone(null);
      expect(listener).toHaveBeenCalledTimes(0);

      // Entering zone z1 -> 1 notification; moving inside z1 -> 0 notifications
      useEditorStore.getState().setHoveredZone('z1');
      expect(listener).toHaveBeenCalledTimes(1);
      useEditorStore.getState().setHoveredZone('z1');
      useEditorStore.getState().setHoveredZone('z1');
      expect(listener).toHaveBeenCalledTimes(1);

      // Crossing into z2 -> 1 notification; leaving to null -> 1 notification
      useEditorStore.getState().setHoveredZone('z2');
      expect(listener).toHaveBeenCalledTimes(2);
      useEditorStore.getState().setHoveredZone(null);
      expect(listener).toHaveBeenCalledTimes(3);
      useEditorStore.getState().setHoveredZone(null);
      expect(listener).toHaveBeenCalledTimes(3);
    } finally {
      unsub();
    }
  });

  it('setViewport and resetViewport emit zero notifications when sanitized viewport is unchanged', () => {
    const listener = vi.fn();
    const unsub = useEditorStore.subscribe(listener);
    try {
      // Unchanged values
      useEditorStore.getState().setViewport({ panX: DEFAULT_VIEWPORT.panX, panY: DEFAULT_VIEWPORT.panY, zoom: DEFAULT_VIEWPORT.zoom });
      expect(listener).toHaveBeenCalledTimes(0);

      // Non-finite values sanitize back to current viewport -> 0 notifications
      useEditorStore.getState().setViewport({ panX: Number.NaN, panY: Number.POSITIVE_INFINITY, zoom: Number.NaN });
      expect(listener).toHaveBeenCalledTimes(0);

      // resetViewport when already at default -> 0 notifications
      useEditorStore.getState().resetViewport();
      expect(listener).toHaveBeenCalledTimes(0);

      // Real change -> 1 notification
      useEditorStore.getState().setViewport({ panX: 120, panY: -40 });
      expect(listener).toHaveBeenCalledTimes(1);
      useEditorStore.getState().setViewport({ panX: 120, panY: -40 });
      expect(listener).toHaveBeenCalledTimes(1);

      // Zoom clamping at MIN_ZOOM / MAX_ZOOM emits once, then 0 on repeated overshoots
      useEditorStore.getState().setViewport({ zoom: MIN_ZOOM / 10 });
      expect(listener).toHaveBeenCalledTimes(2);
      useEditorStore.getState().setViewport({ zoom: MIN_ZOOM / 100 });
      expect(listener).toHaveBeenCalledTimes(2);

      useEditorStore.getState().setViewport({ zoom: MAX_ZOOM * 10 });
      expect(listener).toHaveBeenCalledTimes(3);
      useEditorStore.getState().setViewport({ zoom: MAX_ZOOM * 50 });
      expect(listener).toHaveBeenCalledTimes(3);

      // resetViewport from non-default -> 1 notification, second reset -> 0
      useEditorStore.getState().resetViewport();
      expect(listener).toHaveBeenCalledTimes(4);
      useEditorStore.getState().resetViewport();
      expect(listener).toHaveBeenCalledTimes(4);
    } finally {
      unsub();
    }
  });
});

describe('5ae43db5: zero unrelated re-renders during pan, zoom, and hover', () => {
  const g = globalThis as Record<string, unknown>;
  let prevWin: unknown;
  let prevDoc: unknown;

  beforeEach(() => {
    prevWin = g.window;
    prevDoc = g.document;
    const dummyClassList = { toggle: vi.fn() };
    g.document = {
      hidden: false,
      body: { classList: dummyClassList },
      documentElement: { className: 'dark', classList: dummyClassList },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    g.window = {
      location: { search: '' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: () => ({ matches: false }),
    };

    const proj = createEmptyProject();
    proj.zones = [{
      id: 'z1',
      name: 'Hall',
      description: '',
      tags: [],
      gridX: 0,
      gridY: 0,
      gridWidth: 6,
      gridHeight: 6,
      neighbors: [],
      exits: [],
      light: 5,
      noise: 0,
      hazards: [],
      interactables: [],
    }];
    useProjectStore.getState().loadProject(proj);
    useEditorStore.setState({
      hoveredZoneId: null,
      viewport: { ...DEFAULT_VIEWPORT },
    });
    useEditorStore.getState().selectZone('z1', false);
  });

  afterEach(() => {
    g.window = prevWin;
    g.document = prevDoc;
  });

  it('triggers zero re-renders of App, ObjectListPanel, ValidationPanel, ZoneProperties, and ToolPalette on pan, zoom, and hover', () => {
    const app = mountReactive(App, {});
    const objectList = mountReactive(ObjectListPanel, {});
    const validation = mountReactive(ValidationPanel, {});
    const zoneProps = mountReactive(ZoneProperties, {});
    const toolPalette = mountReactive(ToolPalette, {});

    // Baseline unscoped subscriber (what all 5 components previously did)
    let unscopedReRenders = 0;
    const unsubBaseline = useEditorStore.subscribe(() => { unscopedReRenders++; });

    try {
      app.resetRenderCount();
      objectList.resetRenderCount();
      validation.resetRenderCount();
      zoneProps.resetRenderCount();
      toolPalette.resetRenderCount();

      // 1) 20 empty-canvas hover updates (previously 20 notifications each -> now 0 notifications!)
      for (let i = 0; i < 20; i++) {
        useEditorStore.getState().setHoveredZone(null);
      }
      expect(unscopedReRenders).toBe(0);

      // 2) Hovering into z1 + moving inside z1 + leaving z1 (2 real transitions)
      useEditorStore.getState().setHoveredZone('z1');
      for (let i = 0; i < 10; i++) useEditorStore.getState().setHoveredZone('z1');
      useEditorStore.getState().setHoveredZone(null);

      // 3) 20 pan frames + 5 zoom frames
      for (let i = 1; i <= 20; i++) {
        useEditorStore.getState().setViewport({ panX: i * 16, panY: i * 8 });
      }
      for (let i = 1; i <= 5; i++) {
        useEditorStore.getState().setViewport({ zoom: 1 + i * 0.1 });
      }

      console.info(
        `[5ae43db5 bench] store notifications=${unscopedReRenders} (2 hover transitions + 20 pans + 5 zooms) | ` +
        `re-renders: App=${app.getRenderCount()}, ObjectList=${objectList.getRenderCount()}, ` +
        `Validation=${validation.getRenderCount()}, ZoneProps=${zoneProps.getRenderCount()}, ` +
        `ToolPalette=${toolPalette.getRenderCount()} (vs ${unscopedReRenders} each unscoped)`,
      );

      expect(unscopedReRenders).toBe(27);
      expect(app.getRenderCount()).toBe(0);
      expect(objectList.getRenderCount()).toBe(0);
      expect(validation.getRenderCount()).toBe(0);
      expect(zoneProps.getRenderCount()).toBe(0);
      expect(toolPalette.getRenderCount()).toBe(0);
    } finally {
      unsubBaseline();
      app.unmount();
      objectList.unmount();
      validation.unmount();
      zoneProps.unmount();
      toolPalette.unmount();
    }
  });
});

describe('5ae43db5: mount-only Canvas observers and wheel listener lifecycle', () => {
  const g = globalThis as Record<string, unknown>;
  let prevWin: unknown;
  let prevDoc: unknown;
  let prevResizeObs: unknown;
  let prevMutationObs: unknown;
  let prevComputed: unknown;

  beforeEach(() => {
    prevWin = g.window;
    prevDoc = g.document;
    prevResizeObs = g.ResizeObserver;
    prevMutationObs = g.MutationObserver;
    prevComputed = g.getComputedStyle;
    clearCssVarCache();
  });

  afterEach(() => {
    g.window = prevWin;
    g.document = prevDoc;
    g.ResizeObserver = prevResizeObs;
    g.MutationObserver = prevMutationObs;
    g.getComputedStyle = prevComputed;
    clearCssVarCache();
  });

  it('attaches ResizeObserver, MutationObserver, window resize, and wheel listeners ONCE across repeated viewport/hover redraws', () => {
    const winListeners = new Map<string, Set<EventListener>>();
    const canvasListeners = new Map<string, Set<EventListener>>();
    let winAddResize = 0;
    let winRemoveResize = 0;
    let canvasAddWheel = 0;
    let canvasRemoveWheel = 0;
    let resizeObsConstructs = 0;
    let resizeObsDisconnects = 0;
    let mutationObsConstructs = 0;
    let mutationObsDisconnects = 0;
    const mutationCallbacks: Array<() => void> = [];
    let drawFillRectCount = 0;

    const fakeCtx = {
      setTransform: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(() => { drawFillRectCount++; }),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      closePath: vi.fn(),
      setLineDash: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      measureText: vi.fn(() => ({ width: 20 })),
      fillText: vi.fn(),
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
      offsetWidth: 800,
      offsetHeight: 600,
      width: 800,
      height: 600,
      getContext: () => fakeCtx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      addEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'wheel') canvasAddWheel++;
        let set = canvasListeners.get(type);
        if (!set) { set = new Set(); canvasListeners.set(type, set); }
        set.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'wheel') canvasRemoveWheel++;
        canvasListeners.get(type)?.delete(fn);
      }),
    };

    const classSet = new Set(['dark']);
    const rootEl = {
      get className() { return [...classSet].join(' '); },
      classList: {
        toggle(cls: string, force?: boolean) {
          if (force ?? !classSet.has(cls)) classSet.add(cls);
          else classSet.delete(cls);
        },
      },
    };
    const getComputedStyleSpy = vi.fn(() => ({
      getPropertyValue: (name: string) =>
        name === '--wf-bg-app' ? (classSet.has('light') ? '#f5f5f5' : '#0d1117') : '',
    }));

    g.document = { documentElement: rootEl, activeElement: null };
    g.getComputedStyle = getComputedStyleSpy;
    g.window = {
      devicePixelRatio: 1,
      addEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'resize') winAddResize++;
        let set = winListeners.get(type);
        if (!set) { set = new Set(); winListeners.set(type, set); }
        set.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'resize') winRemoveResize++;
        winListeners.get(type)?.delete(fn);
      }),
    };
    g.ResizeObserver = class {
      constructor(_cb: () => void) { resizeObsConstructs++; }
      observe() {}
      disconnect() { resizeObsDisconnects++; }
    };
    g.MutationObserver = class {
      constructor(cb: () => void) { mutationObsConstructs++; mutationCallbacks.push(cb); }
      observe() {}
      disconnect() { mutationObsDisconnects++; }
    };

    const proj = createEmptyProject();
    proj.zones = [{
      id: 'z1', name: 'Court', description: '', tags: [],
      gridX: 1, gridY: 1, gridWidth: 6, gridHeight: 6,
      neighbors: [], exits: [], light: 5, noise: 0, hazards: [], interactables: [],
    }];
    useProjectStore.getState().loadProject(proj);
    useEditorStore.setState({ hoveredZoneId: null, viewport: { panX: 0, panY: 0, zoom: 1 } });

    const inst = createInstance();
    // Initial render: populate canvasRef before flushing mount effects (mirrors React commit)
    renderComponent(inst, Canvas, {});
    const canvasRefSlot = inst.slots[0] as { current: unknown };
    canvasRefSlot.current = fakeCanvas;
    flushInstanceEffects(inst);

    expect(resizeObsConstructs).toBe(1);
    expect(mutationObsConstructs).toBe(1);
    expect(winAddResize).toBe(1);
    expect(canvasAddWheel).toBe(1);
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(1);

    // Trigger 5 viewport updates and 3 hover transitions -> re-render Canvas each time
    for (let i = 1; i <= 5; i++) {
      useEditorStore.getState().setViewport({ panX: i * 25, panY: i * 10 });
      renderComponent(inst, Canvas, {});
      flushInstanceEffects(inst);
    }
    for (const zid of ['z1', null, 'z1']) {
      useEditorStore.getState().setHoveredZone(zid);
      renderComponent(inst, Canvas, {});
      flushInstanceEffects(inst);
    }

    // Zero observer / listener churn across all redraws!
    expect(resizeObsConstructs).toBe(1);
    expect(resizeObsDisconnects).toBe(0);
    expect(mutationObsConstructs).toBe(1);
    expect(mutationObsDisconnects).toBe(0);
    expect(winAddResize).toBe(1);
    expect(winRemoveResize).toBe(0);
    expect(canvasAddWheel).toBe(1);
    expect(canvasRemoveWheel).toBe(0);
    // Steady-state frames incurred ZERO additional getComputedStyle calls!
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(1);

    // Wheel listener bound once on mount still reads live viewport from store!
    const wheelHandlers = [...(canvasListeners.get('wheel') ?? [])];
    expect(wheelHandlers).toHaveLength(1);
    const vpBeforeWheel = useEditorStore.getState().viewport;
    expect(vpBeforeWheel.panX).toBe(125);
    wheelHandlers[0]({
      deltaY: -100,
      deltaMode: 0,
      clientX: 400,
      clientY: 300,
      preventDefault: vi.fn(),
    } as unknown as Event);
    const vpAfterWheel = useEditorStore.getState().viewport;
    expect(vpAfterWheel.zoom).toBeGreaterThan(vpBeforeWheel.zoom);

    // Theme class toggle + MutationObserver invalidates CSS var cache and redraws!
    const fillCountBeforeTheme = drawFillRectCount;
    rootEl.classList.toggle('dark', false);
    rootEl.classList.toggle('light', true);
    for (const cb of mutationCallbacks) cb();
    expect(drawFillRectCount).toBeGreaterThan(fillCountBeforeTheme);
    expect(getComputedStyleSpy).toHaveBeenCalledTimes(2);

    // Unmount cleans up each observer/listener exactly once
    unmountInstance(inst);
    expect(resizeObsDisconnects).toBe(1);
    expect(mutationObsDisconnects).toBe(1);
    expect(winRemoveResize).toBe(1);
    expect(canvasRemoveWheel).toBe(1);
  });
});

describe('5ae43db5: static regression guard against unscoped store subscriptions', () => {
  it('finds zero unscoped useProjectStore() or useEditorStore() calls in owned editor source files', () => {
    // ImportModal.tsx is excluded here because it is owned by a sibling lane.
    const excluded = new Set(['panels/ImportModal.tsx']);
    const pattern = /\buse(?:Project|Editor)Store\(\s*\)/g;
    const violations: string[] = [];

    for (const file of walkEditorSourceFiles(editorSrcRoot)) {
      const rel = relative(editorSrcRoot, file).replace(/\\/g, '/');
      if (excluded.has(rel)) continue;
      const src = readFileSync(file, 'utf8');
      const matches = src.match(pattern);
      if (matches && matches.length > 0) {
        violations.push(`${rel} (${matches.length})`);
      }
    }

    expect(violations).toEqual([]);
  });
});
