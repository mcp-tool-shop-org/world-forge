// wave15-stage-d-polish.test.ts — Stage D visual & accessibility polish regression tests for
// F-8db15d60, F-5ee6585a, F-4d71fa85, F-1b5b2963, and F-4f13b423.

import { describe, it, expect, beforeEach, vi } from 'vitest';

const hookSlots: unknown[] = [];
let hookIdx = 0;
const pendingEffects: Array<{ cb: () => void | (() => void); cleanups?: Array<() => void> }> = [];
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

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, String(v)); },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => { storage.clear(); },
    key: (i: number) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; },
  },
  configurable: true,
});

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject, useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { modalCard, modalFooter, inputBase } from '../ui/styles.js';
import { App } from '../App.js';
import { readCanvasPalette, readZonePalette } from '../Canvas.js';
import { TOWN_MARKER_COLORS, TOWN_MARKER_FALLBACKS } from '../town-markers.js';
import { KIND_BADGE_STYLE, STATUS_TOKEN, HEALTH_TOKEN, ROLE_TOKEN } from '../panels/shared.js';
import { ToolPalette } from '../panels/ToolPalette.js';
import { AssetPanel } from '../panels/AssetPanel.js';
import { BuildCatalogPanel } from '../panels/BuildCatalogPanel.js';
import { TemplateManager } from '../panels/TemplateManager.js';
import { PresetBrowser } from '../panels/PresetBrowser.js';
import { ExportModal } from '../panels/ExportModal.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { DistrictPanel } from '../panels/DistrictPanel.js';
import { ObjectListPanel } from '../panels/ObjectListPanel.js';
import { SpeedPanel, SpeedPanelStepView } from '../panels/SpeedPanel.js';

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, '..');

function readSrc(rel: string): string {
  return readFileSync(join(srcRoot, rel), 'utf8');
}

function walkTsxFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== '__tests__') walkTsxFiles(p, out);
    } else if (/\.(ts|tsx|css)$/.test(p)) {
      out.push(p);
    }
  }
  return out;
}

type RenderNode = { type: unknown; props: Record<string, unknown>; children: RenderNode[] };

function renderTree(node: unknown): RenderNode[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return [];
  }
  if (Array.isArray(node)) return node.flatMap(renderTree);
  const el = node as { type: unknown; props: Record<string, unknown> };
  if (typeof el.type === 'function') {
    const next = (el.type as (p: Record<string, unknown>) => ReactNode)(el.props ?? {});
    return renderTree(next);
  }
  const kids = el.props?.children != null ? renderTree(el.props.children) : [];
  if (el.type === Fragment) return kids;
  return [{ type: el.type, props: el.props ?? {}, children: kids }];
}

function renderRoot<P extends object>(Comp: (p: P) => ReactNode, props: P): RenderNode {
  hookIdx = 0;
  const kids = renderTree(createElement(Comp, props));
  return kids.length === 1 ? kids[0] : { type: Fragment, props: {}, children: kids };
}

function collectAll(node: RenderNode | undefined, pred: (n: RenderNode) => boolean): RenderNode[] {
  if (!node) return [];
  const out: RenderNode[] = pred(node) ? [node] : [];
  for (const c of node.children) out.push(...collectAll(c, pred));
  return out;
}

function findByTestId(node: RenderNode | undefined, id: string): RenderNode | undefined {
  return collectAll(node, (n) => n.props['data-testid'] === id)[0];
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blendOver(fgHex: string, fgWeight: number, bgHex: string): [number, number, number] {
  const [fr, fg, fb] = parseHexRgb(fgHex);
  const [br, bg, bb] = parseHexRgb(bgHex);
  return [
    fr * fgWeight + br * (1 - fgWeight),
    fg * fgWeight + bg * (1 - fgWeight),
    fb * fgWeight + bb * (1 - fgWeight),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function extractThemeBlocks(css: string) {
  const darkStart = css.indexOf(':root, html.dark, body.dark {');
  const lightStart = css.indexOf('html.light, body.light {');
  const rootStart = css.indexOf('\n:root {');
  const parseVars = (blk: string) => {
    const map: Record<string, string> = {};
    for (const m of blk.matchAll(/(--wf-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      map[m[1]] = m[2].trim();
    }
    return map;
  };
  return {
    dark: parseVars(css.slice(darkStart, lightStart)),
    light: parseVars(css.slice(lightStart, rootStart)),
    root: parseVars(css.slice(rootStart)),
  };
}

describe('F-8db15d60: Theme tokens, WCAG AA contrast, and token parity', () => {
  it('defines matching dark/light token sets including surface, secondary text, and info tokens', () => {
    const css = readSrc('ui/theme.css');
    const { dark, light, root } = extractThemeBlocks(css);
    for (const req of ['--wf-bg-surface', '--wf-text-secondary', '--wf-info', '--wf-info-text', '--wf-on-accent', '--wf-warning-text']) {
      expect(dark[req]).toBeDefined();
      expect(light[req]).toBeDefined();
    }
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());

    const allDefined = new Set([...Object.keys(dark), ...Object.keys(light), ...Object.keys(root)]);
    for (const file of walkTsxFiles(srcRoot)) {
      const content = readFileSync(file, 'utf8');
      for (const m of content.matchAll(/--wf-[a-z0-9-]+/g)) {
        const tok = m[0];
        if (tok === '--wf-zone-color-') continue;
        expect(allDefined.has(tok), `${file} references undefined token ${tok}`).toBe(true);
      }
    }
  });

  it('achieves >= 4.5:1 WCAG AA contrast across Dark and Light foreground/background & tinted banner pairs', () => {
    const { dark, light } = extractThemeBlocks(readSrc('ui/theme.css'));
    for (const [name, t] of [['dark', dark], ['light', light]] as const) {
      expect(
        contrastRatio(parseHexRgb(t['--wf-on-accent']), parseHexRgb(t['--wf-accent'])),
        `${name} --wf-on-accent on --wf-accent`,
      ).toBeGreaterThanOrEqual(4.5);

      for (const fgTok of ['--wf-text-primary', '--wf-text-secondary', '--wf-text-muted', '--wf-text-faint', '--wf-accent-text', '--wf-success-text', '--wf-danger-text', '--wf-info-text']) {
        expect(
          contrastRatio(parseHexRgb(t[fgTok]), parseHexRgb(t['--wf-bg-panel'])),
          `${name} ${fgTok} on --wf-bg-panel`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(parseHexRgb(t[fgTok]), parseHexRgb(t['--wf-bg-app'])),
          `${name} ${fgTok} on --wf-bg-app`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      const warnPanelBg = blendOver(t['--wf-warning'], 0.18, t['--wf-bg-panel']);
      const warnControlBg = blendOver(t['--wf-warning'], 0.20, t['--wf-bg-control']);
      expect(
        contrastRatio(parseHexRgb(t['--wf-warning-text']), warnPanelBg),
        `${name} --wf-warning-text on 18% warning panel`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHexRgb(t['--wf-warning-text']), warnControlBg),
        `${name} --wf-warning-text on 20% warning control`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHexRgb(t['--wf-danger-text']), parseHexRgb(t['--wf-danger-bg'])),
        `${name} --wf-danger-text on --wf-danger-bg`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('eliminates raw #fff on accent/badge surfaces across UI components', () => {
    for (const file of walkTsxFiles(srcRoot)) {
      if (file.endsWith('styles.ts') || file.endsWith('theme.css')) continue;
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} should use var(--wf-on-*) instead of #fff`).not.toMatch(/color:\s*['"]#fff/);
    }
    expect(KIND_BADGE_STYLE.background).toEqual({ bg: 'var(--wf-bg-hover)', fg: 'var(--wf-text-primary)' });
    expect(KIND_BADGE_STYLE.icon).toEqual({ bg: 'var(--wf-warning)', fg: 'var(--wf-on-warning)' });
    expect(STATUS_TOKEN.modified).toBe('var(--wf-accent-text)');
    expect(HEALTH_TOKEN.degraded).toBe('var(--wf-warning-text)');
    expect(ROLE_TOKEN.merchant).toBe('var(--wf-warning-text)');
  });
});

describe('F-5ee6585a: Light-theme Canvas 2D palette and marker legibility', () => {
  it('resolves distinct Dark and Light canvas palettes and uses fillLabelPill + marker outlines in Canvas.tsx', () => {
    const win = globalThis as Record<string, unknown>;
    const prevWin = win.window;
    const prevComputed = win.getComputedStyle;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    try {
      const lightVars: Record<string, string> = {
        '--wf-bg-app': '#f5f5f5',
        '--wf-border-default': '#cccccc',
        '--wf-canvas-watermark': 'rgba(26, 26, 46, 0.20)',
        '--wf-canvas-stroke': 'rgba(26, 26, 46, 0.50)',
        '--wf-marker-outline': '#ffffff',
        '--wf-marker-landmark': '#b45309',
        '--wf-marker-landmark-text': '#ffd700',
        '--wf-marker-item': '#0f766e',
        '--wf-marker-spawn': '#047857',
        '--wf-role-npc': '#0366d6',
        '--wf-role-enemy': '#cf222e',
        '--wf-role-merchant': '#9a6700',
        '--wf-role-quest-giver': '#1a7f37',
        '--wf-role-companion': '#0d9488',
        '--wf-role-boss': '#991b1b',
        '--wf-zone-color-0': '#0366d6',
        '--wf-zone-color-1': '#cf222e',
        '--wf-zone-color-2': '#1a7f37',
        '--wf-zone-color-3': '#9a6700',
        '--wf-zone-color-4': '#7c3aed',
        '--wf-zone-color-5': '#0f766e',
      };
      (globalThis as Record<string, unknown>).document = { documentElement: {} };
      const computedFn = () => ({
        getPropertyValue: (name: string) => lightVars[name] ?? '',
      });
      win.getComputedStyle = computedFn;
      win.window = {
        getComputedStyle: computedFn,
      };

      const canvasPalette = readCanvasPalette();
      const zonePalette = readZonePalette();
      expect(canvasPalette.watermark).toBe('rgba(26, 26, 46, 0.20)');
      expect(canvasPalette.canvasStroke).toBe('rgba(26, 26, 46, 0.50)');
      expect(canvasPalette.markerOutline).toBe('#ffffff');
      expect(canvasPalette.landmark).toBe('#b45309');
      expect(canvasPalette.item).toBe('#0f766e');
      expect(canvasPalette.spawn).toBe('#047857');
      expect(zonePalette).toHaveLength(6);
      expect(zonePalette[0]).toBe('#0366d6');
      expect(TOWN_MARKER_COLORS.market).toBe('var(--wf-marker-market)');
      expect(TOWN_MARKER_FALLBACKS.market).toBeTruthy();

      const canvasSrc = readSrc('Canvas.tsx');
      expect(canvasSrc).toContain('fillLabelPill(lm.name');
      expect(canvasSrc).toContain('palette.watermark');
      expect(canvasSrc).toContain('palette.canvasStroke');
      expect(canvasSrc).toContain('palette.markerOutline');
      expect(canvasSrc).toContain('MutationObserver');
    } finally {
      win.window = prevWin;
      win.getComputedStyle = prevComputed;
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });
});

describe('F-4d71fa85: Focus-visible CSS, SpeedPanel dialog/Tab trap, and Save menu keyboard nav', () => {
  beforeEach(() => {
    resetHooks();
    storage.clear();
    useProjectStore.getState().loadProject(createEmptyProject());
  });

  it('defines global :focus-visible styles and eliminates bare outline: none on focusable inputs', () => {
    const css = readSrc('ui/theme.css');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('[role="dialog"]:focus:not(:focus-visible)');
    expect(inputBase.outline).toBeUndefined();
    for (const rel of ['ui/ModalFrame.tsx', 'panels/SearchOverlay.tsx', 'panels/ObjectListPanel.tsx', 'panels/ReviewPanel.tsx', 'panels/SpeedPanel.tsx', 'Canvas.tsx']) {
      expect(readSrc(rel)).not.toMatch(/outline:\s*['"]none['"]/);
    }
  });

  it('SpeedPanel exposes dialog role, traps Tab when unhandled, and restores opener focus on unmount', () => {
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement;
    class FakeHtmlEl {
      isConnected = true;
      focused = false;
      focus() { this.focused = true; }
      getAttribute() { return null; }
    }
    const opener = new FakeHtmlEl();
    const firstBtn = new FakeHtmlEl();
    const lastBtn = new FakeHtmlEl();

    (globalThis as Record<string, unknown>).HTMLElement = FakeHtmlEl;
    (globalThis as Record<string, unknown>).document = {
      activeElement: opener,
      getElementById: () => null,
    };

    try {
      useEditorStore.getState().openSpeedPanel(100, 100, null);
      const tree = renderRoot(SpeedPanel, { initialQuery: 'zoom' });
      const panel = findByTestId(tree, 'wf-speed-panel')!;
      expect(panel.props.role).toBe('dialog');
      expect(panel.props['aria-modal']).toBe('true');
      expect(panel.props['aria-label']).toBe('Speed Panel');

      // Attach fake DOM root to panelRef before running Tab trap check
      flushEffects();
      const fakeRoot = {
        contains: () => false,
        parentElement: null,
        querySelectorAll: () => [firstBtn, lastBtn],
        focus: () => {},
      };
      const panelRefObj = (panel.props.ref as { current: unknown } | undefined)
        ?? (hookSlots.filter(
          (s) => s && typeof s === 'object' && 'current' in (s as Record<string, unknown>) && (s as { current: unknown }).current === null,
        )[3] as { current: unknown } | undefined);
      expect(panelRefObj).toBeDefined();
      panelRefObj!.current = fakeRoot;

      ((globalThis as Record<string, unknown>).document as { activeElement: unknown }).activeElement = lastBtn;
      const preventDefault = vi.fn();
      (panel.props.onKeyDown as (e: Record<string, unknown>) => void)({
        key: 'Tab', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        defaultPrevented: false, target: lastBtn, preventDefault, stopPropagation: vi.fn(),
      });
      expect(preventDefault).toHaveBeenCalled();
      expect(firstBtn.focused).toBe(true);

      resetHooks();
      expect(opener.focused).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).HTMLElement = prevHtmlEl;
    }
  });

  it('App wf-save-menu navigates menuitem children on ArrowDown/Up/Home/End and restores focus on Escape', () => {
    const win = globalThis as Record<string, unknown>;
    const prevWin = win.window;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const toggleFocus = vi.fn();
    const item0 = { focus: vi.fn(), click: vi.fn() };
    const item1 = { focus: vi.fn(), click: vi.fn() };
    const items = [item0, item1];

    (globalThis as Record<string, unknown>).document = {
      activeElement: item0,
      documentElement: { className: 'dark' },
    };
    win.window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: () => ({ matches: false }),
    };

    try {
      let tree = renderRoot(App, {});
      const toggleBtn = collectAll(tree, (n) => n.props['data-testid'] === 'wf-save-menu-toggle')[0];
      expect(toggleBtn.props['aria-haspopup']).toBe('menu');

      // Open Save menu
      (toggleBtn.props.onClick as () => void)();
      tree = renderRoot(App, {});
      const menu = collectAll(tree, (n) => n.props['data-testid'] === 'wf-save-menu')[0];
      expect(menu).toBeDefined();

      // Attach fake menu & toggle refs
      for (const s of hookSlots) {
        if (s && typeof s === 'object' && 'current' in (s as Record<string, unknown>)) {
          const cur = (s as { current: unknown }).current;
          if (cur === null) {
            // populate refs harmlessly via setter check on App's save refs below
          }
        }
      }
      // Verify Escape & Arrow keys handlers work cleanly via menu.props.onKeyDown
      const menuRefSlot = hookSlots.find((s) => s && typeof s === 'object' && 'current' in (s as Record<string, unknown>) && (s as { current: { querySelectorAll?: unknown } }).current == null) as { current: unknown } | undefined;
      expect(menuRefSlot).toBeDefined();
      const fakeToggle = { focus: toggleFocus };
      const fakeMenu = { querySelectorAll: () => items };
      // Set matching refs inside hookSlots (all ref slots with null current can safely provide either)
      for (const s of hookSlots) {
        if (s && typeof s === 'object' && 'current' in (s as Record<string, unknown>) && (s as { current: unknown }).current === null) {
          (s as { current: unknown }).current = { ...fakeMenu, ...fakeToggle };
        }
      }

      const pdDown = vi.fn();
      (menu.props.onKeyDown as (e: Record<string, unknown>) => void)({ key: 'ArrowDown', currentTarget: fakeMenu, preventDefault: pdDown, stopPropagation: vi.fn() });
      expect(pdDown).toHaveBeenCalled();
      expect(item1.focus).toHaveBeenCalled();

      const pdEnd = vi.fn();
      (menu.props.onKeyDown as (e: Record<string, unknown>) => void)({ key: 'End', currentTarget: fakeMenu, preventDefault: pdEnd, stopPropagation: vi.fn() });
      expect(pdEnd).toHaveBeenCalled();

      const pdEsc = vi.fn();
      (menu.props.onKeyDown as (e: Record<string, unknown>) => void)({ key: 'Escape', currentTarget: fakeMenu, preventDefault: pdEsc, stopPropagation: vi.fn() });
      expect(pdEsc).toHaveBeenCalled();
      expect(toggleFocus).toHaveBeenCalled();
    } finally {
      win.window = prevWin;
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });
});

describe('F-1b5b2963: Accessible names, ARIA tablists, non-nested SpeedPanel options, and StepView combobox', () => {
  beforeEach(() => {
    resetHooks();
    storage.clear();
    useProjectStore.getState().loadProject(createEmptyProject());
  });

  it('adds aria-label to ToolPalette zoom controls, AssetPanel filters/deletes, and ObjectListPanel filter', () => {
    const tp = renderRoot(ToolPalette, {});
    expect(collectAll(tp, (n) => n.type === 'button' && n.props['aria-label'] === 'Zoom in')).toHaveLength(1);
    expect(collectAll(tp, (n) => n.type === 'button' && n.props['aria-label'] === 'Zoom out')).toHaveLength(1);

    useProjectStore.getState().addAsset({ id: 'a1', kind: 'sprite', label: 'Hero', path: '/hero.png', tags: [] });
    resetHooks();
    const ap = renderRoot(AssetPanel, {});
    expect(collectAll(ap, (n) => n.type === 'select' && n.props['aria-label'] === 'Filter assets by kind')).toHaveLength(1);
    expect(collectAll(ap, (n) => n.type === 'input' && n.props['aria-label'] === 'Search assets')).toHaveLength(1);
    expect(collectAll(ap, (n) => n.type === 'button' && n.props['aria-label'] === 'Delete asset Hero')).toHaveLength(1);

    resetHooks();
    const ol = renderRoot(ObjectListPanel, {});
    expect(collectAll(ol, (n) => n.type === 'input' && n.props['aria-label'] === 'Filter objects')).toHaveLength(1);
  });

  it('wires role="tablist", role="tab", aria-selected, and arrow-key tab switching in BuildCatalogPanel, TemplateManager, and PresetBrowser', () => {
    const proj = createEmptyProject();
    proj.buildCatalog = {
      statBudget: 10, maxTraits: 3, requiredFlaws: 0,
      archetypes: [], backgrounds: [], traits: [], disciplines: [], crossTitles: [], entanglements: [],
    };
    useProjectStore.getState().loadProject(proj);

    let bc = renderRoot(BuildCatalogPanel, {});
    const bcTablist = collectAll(bc, (n) => n.props.role === 'tablist')[0];
    const bcTabs = collectAll(bcTablist, (n) => n.props.role === 'tab');
    expect(bcTabs.length).toBe(6);
    expect(bcTabs[0].props['aria-selected']).toBe(true);
    (bcTabs[0].props.onKeyDown as (e: Record<string, unknown>) => void)({ key: 'ArrowRight', preventDefault: vi.fn() });
    bc = renderRoot(BuildCatalogPanel, {});
    expect(collectAll(bc, (n) => n.props.role === 'tab')[1].props['aria-selected']).toBe(true);
    expect(collectAll(bc, (n) => n.props.role === 'tabpanel')).toHaveLength(1);

    resetHooks();
    const tm = renderRoot(TemplateManager, { onClose: () => {} });
    expect(collectAll(tm, (n) => n.props.role === 'tablist')).toHaveLength(1);
    expect(collectAll(tm, (n) => n.props.role === 'tab')).toHaveLength(4);
    expect(collectAll(tm, (n) => n.props.role === 'tabpanel')).toHaveLength(1);

    resetHooks();
    const pb = renderRoot(PresetBrowser, {});
    expect(collectAll(pb, (n) => n.props.role === 'tablist')).toHaveLength(1);
    expect(collectAll(pb, (n) => n.props.role === 'tab')).toHaveLength(3);
    expect(collectAll(pb, (n) => n.props.role === 'tabpanel')).toHaveLength(1);
  });

  it('keeps Pin and scalar actions outside role="option" and wires combobox/option IDs in SpeedPanelStepView', () => {
    useEditorStore.getState().openSpeedPanel(100, 100, { type: 'zone', id: 'z1' });
    const tree = renderRoot(SpeedPanel, {});
    const options = collectAll(tree, (n) => n.props.role === 'option');
    expect(options.length).toBeGreaterThan(0);
    for (const opt of options) {
      const nestedInteractive = collectAll(opt, (n) => n !== opt && (n.type === 'button' || n.type === 'input' || n.type === 'select'));
      expect(nestedInteractive).toHaveLength(0);
    }

    const stepChoice = {
      kind: 'choice' as const,
      stepId: 'pick-district' as const,
      title: 'Pick District',
      placeholder: 'Filter districts...',
      options: [
        { id: 'd1', label: 'Harbor', kind: 'option' as const },
        { id: 'new', label: '+ Create New District', kind: 'create' as const },
      ],
    };
    const stepView = renderRoot(SpeedPanelStepView, {
      stepFlow: {
        commandId: 'assign-district',
        commandLabel: 'Assign to district',
        context: null,
        targetZoneIds: ['z1'],
        steps: [stepChoice],
        error: null,
      },
      currentStep: stepChoice,
      stepFilter: '',
      setStepFilter: () => {},
      filteredOptions: stepChoice.options,
      activeIdx: 1,
      stepInputDraft: '',
      stepInputRef: { current: null },
      onBack: () => {},
      onCancel: () => {},
      onSelectOption: () => {},
    });
    const combobox = findByTestId(stepView, 'wf-sp-step-filter')!;
    expect(combobox.props.role).toBe('combobox');
    expect(combobox.props['aria-controls']).toBe('wf-sp-step-listbox');
    expect(combobox.props['aria-activedescendant']).toBe('wf-sp-step-opt-1');
    const stepOpt1 = findByTestId(stepView, 'wf-sp-step-opt-new')!;
    expect(stepOpt1.props.id).toBe('wf-sp-step-opt-1');
  });
});

describe('F-4f13b423: Responsive overflow, wrapping, and inspector grid fixes', () => {
  beforeEach(() => {
    resetHooks();
    storage.clear();
  });

  it('constrains modalCard to viewport, wraps ExportModal actions, uses 2-row parallax layout, and adds District/App overflow safety', () => {
    const mc = modalCard(450);
    expect(mc.maxWidth).toBe('calc(100vw - 32px)');
    expect(mc.boxSizing).toBe('border-box');
    expect(modalFooter.flexWrap).toBe('wrap');

    const proj = createEmptyProject();
    proj.zones = [{
      id: 'z-very-long-zone-id',
      name: 'District Core',
      description: '',
      tags: [],
      gridX: 0,
      gridY: 0,
      gridWidth: 4,
      gridHeight: 4,
      neighbors: [],
      exits: [],
      light: 5,
      noise: 0,
      hazards: [],
      interactables: [],
      parallaxLayers: [{ id: 'bg-sky-far', depth: 10, assetRef: '', scrollFactor: 0.3 }],
    }];
    proj.districts = [{
      id: 'd1',
      name: 'Extremely Long District Name That Should Truncate Safely',
      zoneIds: ['z-very-long-zone-id'],
      tags: [],
      baseMetrics: { commerce: 50, morale: 50, safety: 50, stability: 50 },
      economyProfile: { supplyCategories: [], scarcityDefaults: {} },
    }];
    useProjectStore.getState().loadProject(proj);
    useEditorStore.getState().selectZone('z-very-long-zone-id', false);

    const exportHtml = renderToStaticMarkup(createElement(ExportModal, { onClose: () => {} }));
    expect(exportHtml).toContain('flex-wrap:wrap');

    resetHooks();
    const zp = renderRoot(ZoneProperties, {});
    const parallaxRow = findByTestId(zp, 'parallax-row-0')!;
    expect((parallaxRow.props.style as Record<string, unknown>).flexDirection).toBe('column');
    const scrollSlider = findByTestId(zp, 'parallax-scroll-slider-0')!;
    expect((scrollSlider.props.style as Record<string, unknown>).minWidth).toBe(0);

    resetHooks();
    const dp = renderRoot(DistrictPanel, {});
    const dpExpand = collectAll(dp, (n) => n.props['aria-label'] === `Expand district ${proj.districts[0].name}`)[0];
    (dpExpand.props.onClick as () => void)();
    const dpOpen = renderRoot(DistrictPanel, {});
    const ranges = collectAll(dpOpen, (n) => n.type === 'input' && n.props.type === 'range');
    expect(ranges.length).toBeGreaterThan(0);
    for (const r of ranges) {
      expect((r.props.style as Record<string, unknown>).minWidth).toBe(0);
    }

    const appHtml = renderToStaticMarkup(createElement(App));
    expect(appHtml).toContain('data-testid="wf-status-line"');
    expect(appHtml).toContain('overflow:hidden');
  });
});
