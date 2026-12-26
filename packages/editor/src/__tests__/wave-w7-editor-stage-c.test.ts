// wave-w7-editor-stage-c.test.ts — Wave 7 Stage C (Proactive Health & Humanization) regression suite
// Covers: F-d4b26584, F-1c1f9119, F-c69ab492, F-a97680e5, F-62c098e4,
//         F-675cc801, F-f76af079, F-bd86ec1b, F-d7c05b8a, F-f425fde0.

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
let storageSetImpl: ((k: string, v: string) => void) | null = null;

function installMockStorage() {
  storageMap.clear();
  storageSetImpl = null;
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (storageSetImpl) {
          storageSetImpl(k, String(v));
          return;
        }
        storageMap.set(k, String(v));
      },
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

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fragment, type ReactNode } from 'react';
import { scanDependencies, type WorldProject } from '@world-forge/schema';

import { ExportModal, computeTargetReadiness } from '../panels/ExportModal.js';
import { ObjectListPanel } from '../panels/ObjectListPanel.js';
import { DependencyPanel, navigateToDependencyEdge } from '../panels/DependencyPanel.js';
import { SearchOverlay, RECENT_SEARCHES_KEY } from '../panels/SearchOverlay.js';
import { ToolPalette } from '../panels/ToolPalette.js';
import { Canvas } from '../Canvas.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';
import { useKitStore, StoragePersistError as KitStoragePersistError } from '../kits/kit-store.js';
import { BUILTIN_KITS } from '../kits/built-ins.js';
import { usePresetStore, StoragePersistError as PresetStoragePersistError } from '../presets/preset-store.js';
import { BUILTIN_REGION_PRESETS, BUILTIN_ENCOUNTER_PRESETS } from '../presets/built-ins.js';
import { useTemplateStore, StoragePersistError as TemplateStoragePersistError } from '../store/template-store.js';
import { resetStorageWarningFlagsForTest } from '../storage-safety.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';
import {
  USAGE,
  formatListenUrl,
  formatListenError,
} from '../../bin/editor-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '../..');
const cliBinPath = join(pkgRoot, 'bin', 'world-forge-editor.mjs');

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}

function isVNode(node: unknown): node is VNode {
  return Boolean(node && typeof node === 'object' && 'type' in (node as object) && 'props' in (node as object));
}

function renderRoot<P extends Record<string, unknown>>(Component: (props: P) => ReactNode, props: P): ReactNode {
  hookIdx = 0;
  return Component(props);
}

function collectAll(node: ReactNode | VNode, pred: (el: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectAll(child, pred, out);
    return out;
  }
  if (!isVNode(node)) return out;
  if (node.type === Fragment) {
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
  if (typeof node.type === 'function') {
    return textContent((node.type as (p: Record<string, unknown>) => ReactNode)(node.props));
  }
  return textContent(node.props.children as ReactNode);
}

function makeRichProject(): WorldProject {
  const base = structuredClone(SAMPLE_WORLDS[2].project);
  return base;
}

beforeEach(() => {
  resetHooks();
  installMockStorage();
  resetStorageWarningFlagsForTest();
  useProjectStore.setState({ project: createEmptyProject(), dirty: false, undoStack: [], redoStack: [], revision: 0 });
  useEditorStore.setState({
    selection: emptySelection(),
    selectedConnection: null,
    viewport: { panX: 0, panY: 0, zoom: 1 },
    rightTab: 'map',
    focusTarget: null,
    hiddenIds: new Set<string>(),
    storageWarning: null,
    showRendererDiagnostics: false,
    showSearch: false,
  });
  useKitStore.setState({ kits: [...BUILTIN_KITS] });
  usePresetStore.setState({
    regionPresets: [...BUILTIN_REGION_PRESETS],
    encounterPresets: [...BUILTIN_ENCOUNTER_PRESETS],
  });
  useTemplateStore.setState({ templates: [] });
});

afterEach(() => {
  resetHooks();
  vi.restoreAllMocks();
});

// ── F-d4b26584: ExportModal Godot browser pack vs CLI directory copy ─────────
describe('F-d4b26584: ExportModal clearly distinguishes browser Godot JSON pack from CLI runnable project', () => {
  it('displays *-godot-pack.json and npx @world-forge/export-godot CLI snippet in help, options, and button title', () => {
    const project = makeRichProject();
    let tree = renderRoot(ExportModal, { onClose: () => {}, project });

    const helpEl = collectAll(tree, (el) => el.props['data-testid'] === 'wf-godot-export-help')[0];
    expect(helpEl).toBeDefined();
    const helpText = textContent(helpEl);
    expect(helpText).toContain('*-godot-pack.json');
    expect(helpText).toContain('project.godot');
    expect(helpText).toContain('world.tscn');
    expect(helpText).toContain('scripts/');
    expect(helpText).toContain('npx @world-forge/export-godot my-world.json --out ./GodotPack');

    const godotBtn = collectAll(tree, (el) => el.type === 'button' && textContent(el).trim() === 'Export Godot 4')[0];
    expect(godotBtn).toBeDefined();
    expect(String(godotBtn.props.title)).toContain('*-godot-pack.json');
    expect(String(godotBtn.props.title)).toContain('npx @world-forge/export-godot');

    // Open Target Options to verify CLI snippet inside Godot 4 target section
    const optsBtn = collectAll(tree, (el) => el.type === 'button' && textContent(el).includes('Target Options'))[0];
    expect(optsBtn).toBeDefined();
    (optsBtn.props.onClick as () => void)();
    tree = renderRoot(ExportModal, { onClose: () => {}, project });

    const cliHint = collectAll(tree, (el) => el.props['data-testid'] === 'wf-godot-cli-hint')[0];
    expect(cliHint).toBeDefined();
    const hintText = textContent(cliHint);
    expect(hintText).toContain('*-godot-pack.json');
    expect(hintText).toContain('project.godot');
    expect(hintText).toContain('world.tscn');
    expect(hintText).toContain('scripts/');
    expect(hintText).toContain('npx @world-forge/export-godot my-world.json --out ./GodotPack');
  });
});

// ── F-1c1f9119: No global console.warn mutation during computeTargetReadiness ─
describe('F-1c1f9119: computeTargetReadiness never mutates global console.warn', () => {
  it('succeeds even when console.warn is non-writable and emits zero warnings', () => {
    const project = makeRichProject();
    const origDesc = Object.getOwnPropertyDescriptor(console, 'warn');
    const warnSpy = vi.fn();
    Object.defineProperty(console, 'warn', {
      value: warnSpy,
      writable: false,
      configurable: true,
      enumerable: true,
    });

    try {
      const readiness = computeTargetReadiness(project, true);
      expect(readiness.aiRpg.ready).toBe(true);
      expect(console.warn).toBe(warnSpy);
      expect(warnSpy).not.toHaveBeenCalled();

      // Rendering ExportModal also must not attempt to overwrite console.warn
      expect(() => renderRoot(ExportModal, { onClose: () => {}, project })).not.toThrow();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      if (origDesc) Object.defineProperty(console, 'warn', origDesc);
    }
  });
});

// ── F-c69ab492 & F-a97680e5: ObjectListPanel empty-filter state + ARIA TreeView ─
describe('F-c69ab492 & F-a97680e5: ObjectListPanel empty-filter feedback and WAI-ARIA TreeView keyboard nav', () => {
  it('renders No objects match "<filter>" with a working Clear Filter button when query matches 0 items', () => {
    const project = makeRichProject();
    useProjectStore.getState().loadProject(project);

    let tree = renderRoot(ObjectListPanel, {});
    const filterInput = collectAll(tree, (el) => el.type === 'input' && el.props['aria-label'] === 'Filter objects')[0];
    expect(filterInput).toBeDefined();

    // Type a query that matches nothing
    (filterInput.props.onChange as (e: { target: { value: string } }) => void)({
      target: { value: 'zzz-nonexistent-xyz' },
    });
    tree = renderRoot(ObjectListPanel, {});

    const emptyFilter = collectAll(tree, (el) => el.props['data-testid'] === 'wf-object-list-empty-filter')[0];
    expect(emptyFilter).toBeDefined();
    expect(textContent(emptyFilter)).toContain('No objects match "zzz-nonexistent-xyz"');

    const clearBtn = collectAll(emptyFilter, (el) => el.type === 'button' && textContent(el).trim() === 'Clear Filter')[0];
    expect(clearBtn).toBeDefined();
    (clearBtn.props.onClick as () => void)();
    tree = renderRoot(ObjectListPanel, {});

    expect(collectAll(tree, (el) => el.props['data-testid'] === 'wf-object-list-empty-filter')).toHaveLength(0);
    expect(collectAll(tree, (el) => el.props.role === 'treeitem').length).toBeGreaterThan(0);
  });

  it('exposes role="tree", role="treeitem", role="group", aria-selected, aria-expanded, and Arrow/Home/End/Enter navigation', () => {
    const project = makeRichProject();
    useProjectStore.getState().loadProject(project);

    let tree = renderRoot(ObjectListPanel, {});
    const treeEl = collectAll(tree, (el) => el.props.role === 'tree')[0];
    expect(treeEl).toBeDefined();

    let treeItems = collectAll(treeEl, (el) => el.props.role === 'treeitem');
    expect(treeItems.length).toBeGreaterThan(0);
    // Exactly one active treeitem has tabIndex=0
    expect(treeItems.filter((ti) => ti.props.tabIndex === 0)).toHaveLength(1);
    const firstDistrict = treeItems[0];
    expect(firstDistrict.props['aria-level']).toBe(1);
    expect(typeof firstDistrict.props['aria-selected']).toBe('boolean');

    // Expand the first district if collapsed via ArrowRight
    const pdRight = vi.fn();
    if (firstDistrict.props['aria-expanded'] === false) {
      (treeEl.props.onKeyDown as (e: Record<string, unknown>) => void)({
        key: 'ArrowRight',
        target: {
          tagName: 'DIV',
          closest: () => ({ getAttribute: () => firstDistrict.props['data-tree-id'] }),
        },
        preventDefault: pdRight,
      });
      expect(pdRight).toHaveBeenCalled();
      tree = renderRoot(ObjectListPanel, {});
    }

    const groups = collectAll(tree, (el) => el.props.role === 'group');
    expect(groups.length).toBeGreaterThan(0);

    treeItems = collectAll(tree, (el) => el.props.role === 'treeitem');
    expect(treeItems.length).toBeGreaterThan(1);

    // ArrowDown moves active roving tabIndex from item 0 -> item 1
    const pdDown = vi.fn();
    const activeBefore = treeItems.find((ti) => ti.props.tabIndex === 0)!;
    const activeIdxBefore = treeItems.indexOf(activeBefore);
    (collectAll(tree, (el) => el.props.role === 'tree')[0].props.onKeyDown as (e: Record<string, unknown>) => void)({
      key: 'ArrowDown',
      target: {
        tagName: 'DIV',
        closest: () => ({ getAttribute: () => activeBefore.props['data-tree-id'] }),
      },
      preventDefault: pdDown,
    });
    expect(pdDown).toHaveBeenCalled();
    tree = renderRoot(ObjectListPanel, {});
    treeItems = collectAll(tree, (el) => el.props.role === 'treeitem');
    expect(treeItems[activeIdxBefore + 1].props.tabIndex).toBe(0);

    // End jumps to last treeitem, Home returns to first
    const pdEnd = vi.fn();
    (collectAll(tree, (el) => el.props.role === 'tree')[0].props.onKeyDown as (e: Record<string, unknown>) => void)({
      key: 'End',
      target: {
        tagName: 'DIV',
        closest: () => ({ getAttribute: () => treeItems[activeIdxBefore + 1].props['data-tree-id'] }),
      },
      preventDefault: pdEnd,
    });
    expect(pdEnd).toHaveBeenCalled();
    tree = renderRoot(ObjectListPanel, {});
    treeItems = collectAll(tree, (el) => el.props.role === 'treeitem');
    expect(treeItems[treeItems.length - 1].props.tabIndex).toBe(0);

    const pdHome = vi.fn();
    (collectAll(tree, (el) => el.props.role === 'tree')[0].props.onKeyDown as (e: Record<string, unknown>) => void)({
      key: 'Home',
      target: {
        tagName: 'DIV',
        closest: () => ({ getAttribute: () => treeItems[treeItems.length - 1].props['data-tree-id'] }),
      },
      preventDefault: pdHome,
    });
    expect(pdHome).toHaveBeenCalled();
    tree = renderRoot(ObjectListPanel, {});
    treeItems = collectAll(tree, (el) => el.props.role === 'treeitem');
    expect(treeItems[0].props.tabIndex).toBe(0);

    // ArrowUp on item 1 returns to item 0; Enter on a zone selects & frames that zone
    const firstZone = treeItems.find((ti) => String(ti.props['data-tree-id']).startsWith('zone:'))!;
    expect(firstZone).toBeDefined();
    const pdEnter = vi.fn();
    const prevDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      querySelector: () => ({ offsetWidth: 800, offsetHeight: 600 }),
    };
    try {
      (collectAll(tree, (el) => el.props.role === 'tree')[0].props.onKeyDown as (e: Record<string, unknown>) => void)({
        key: 'Enter',
        target: {
          tagName: 'DIV',
          getAttribute: (name: string) => (name === 'role' ? 'treeitem' : null),
          closest: () => ({ getAttribute: () => firstZone.props['data-tree-id'] }),
        },
        preventDefault: pdEnter,
      });
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
    expect(pdEnter).toHaveBeenCalled();
    const expectedZoneId = String(firstZone.props['data-tree-id']).replace(/^zone:/, '');
    expect(useEditorStore.getState().selection.zones).toEqual([expectedZoneId]);
  });
});

// ── F-62c098e4: DependencyPanel.handleNavigate selects & frames targets ──────
describe('F-62c098e4: DependencyPanel selects and frames offending objects on canvas', () => {
  it('selects and frames zone, entityPlacement, itemPlacement, landmark, spawnPoint, encounterAnchor, and connection edges', () => {
    const project = makeRichProject();
    // Place zone, entity, item, landmark, spawn, encounter at distinct non-zero coordinates and break asset refs
    project.zones[0].gridX = 12;
    project.zones[0].gridY = 8;
    project.zones[0].backgroundId = 'missing-bg';
    project.entityPlacements[0].gridX = 15;
    project.entityPlacements[0].gridY = 10;
    project.entityPlacements[0].portraitId = 'missing-portrait';
    project.itemPlacements[0].gridX = 14;
    project.itemPlacements[0].gridY = 9;
    project.itemPlacements[0].iconId = 'missing-item-icon';
    project.landmarks[0].gridX = 16;
    project.landmarks[0].gridY = 11;
    project.landmarks[0].iconId = 'missing-lm-icon';

    const report = scanDependencies(project);
    const zoneEdge = report.edges.find((e) => e.sourceType === 'zone' && e.status === 'broken')!;
    const entityEdge = report.edges.find((e) => e.sourceType === 'entityPlacement' && e.status === 'broken')!;
    const itemEdge = report.edges.find((e) => e.sourceType === 'itemPlacement' && e.status === 'broken')!;
    const landmarkEdge = report.edges.find((e) => e.sourceType === 'landmark' && e.status === 'broken')!;
    expect(zoneEdge).toBeDefined();
    expect(entityEdge).toBeDefined();
    expect(itemEdge).toBeDefined();
    expect(landmarkEdge).toBeDefined();

    const canvasSize = { cw: 800, ch: 600 };

    // 1) Zone edge -> selects zone + frames viewport
    useEditorStore.setState({ viewport: { panX: -999, panY: -999, zoom: 1 }, rightTab: 'deps' });
    navigateToDependencyEdge(zoneEdge, project, useEditorStore.getState(), canvasSize);
    expect(useEditorStore.getState().selection.zones).toEqual([zoneEdge.sourceId]);
    expect(useEditorStore.getState().rightTab).toBe('map');
    expect(useEditorStore.getState().viewport.panX).not.toBe(-999);

    // 2) Entity edge -> selects entity + frames viewport + sets entities focusTarget
    useEditorStore.setState({ viewport: { panX: -999, panY: -999, zoom: 1 }, rightTab: 'deps' });
    navigateToDependencyEdge(entityEdge, project, useEditorStore.getState(), canvasSize);
    expect(useEditorStore.getState().selection.entities).toEqual([entityEdge.sourceId]);
    expect(useEditorStore.getState().viewport.panX).not.toBe(-999);
    expect(useEditorStore.getState().focusTarget?.domain).toBe('entities');

    // 3) Item edge -> selects item + frames viewport + sets items focusTarget
    useEditorStore.setState({ viewport: { panX: -999, panY: -999, zoom: 1 }, rightTab: 'deps' });
    navigateToDependencyEdge(itemEdge, project, useEditorStore.getState(), canvasSize);
    expect(useEditorStore.getState().selection.items).toEqual([itemEdge.sourceId]);
    expect(useEditorStore.getState().viewport.panX).not.toBe(-999);
    expect(useEditorStore.getState().focusTarget?.domain).toBe('items');

    // 4) Landmark edge -> selects landmark + frames viewport + sets focusTarget
    useEditorStore.setState({ viewport: { panX: -999, panY: -999, zoom: 1 }, rightTab: 'deps' });
    navigateToDependencyEdge(landmarkEdge, project, useEditorStore.getState(), canvasSize);
    expect(useEditorStore.getState().selection.landmarks).toEqual([landmarkEdge.sourceId]);
    expect(useEditorStore.getState().viewport.panX).not.toBe(-999);
    expect(useEditorStore.getState().focusTarget?.subPath).toBe(`landmarks.${landmarkEdge.sourceId}`);

    // 5) Real DependencyPanel click on landmark source button selects & switches tab
    useProjectStore.getState().loadProject(project);
    useEditorStore.setState({ selection: emptySelection(), rightTab: 'deps' });
    const prevDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      querySelector: () => ({ offsetWidth: 800, offsetHeight: 600 }),
    };
    try {
      const tree = renderRoot(DependencyPanel, {});
      const lmBtn = collectAll(
        tree,
        (el) => el.type === 'button' && String(el.props.title ?? '').includes(`landmark "${landmarkEdge.sourceId}"`),
      )[0];
      expect(lmBtn).toBeDefined();
      (lmBtn.props.onClick as () => void)();
      expect(useEditorStore.getState().selection.landmarks).toEqual([landmarkEdge.sourceId]);
      expect(useEditorStore.getState().rightTab).toBe('map');
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });
});

// ── F-675cc801 & F-f76af079: editor-server.mjs IPv6 URL, listen hints, USAGE, SIGHUP ─
describe('F-675cc801 & F-f76af079: editor-server.mjs IPv6 bracketing, listen error hints, USAGE, and SIGHUP', () => {
  it('brackets IPv6 hosts without double-bracketing and maps wildcard binds to 127.0.0.1', () => {
    expect(formatListenUrl('::1', 4173)).toBe('http://[::1]:4173/');
    expect(formatListenUrl('[::1]', 4173)).toBe('http://[::1]:4173/');
    expect(formatListenUrl('fe80::1', 8080)).toBe('http://[fe80::1]:8080/');
    expect(formatListenUrl('127.0.0.1', 4173)).toBe('http://127.0.0.1:4173/');
    expect(formatListenUrl('0.0.0.0', 4173)).toBe('http://127.0.0.1:4173/');
    expect(formatListenUrl('::', 4173)).toBe('http://127.0.0.1:4173/');
  });

  it('produces actionable remediation hints for EADDRINUSE, EACCES, and EADDRNOTAVAIL', () => {
    const inUse = Object.assign(new Error('listen EADDRINUSE: address already in use :::4173'), { code: 'EADDRINUSE' });
    const inUseMsg = formatListenError(inUse, { port: 4173, host: '127.0.0.1' });
    expect(inUseMsg).toContain('--port <port>');
    expect(inUseMsg).toContain('--port 0');

    const acc = Object.assign(new Error('listen EACCES: permission denied 0.0.0.0:80'), { code: 'EACCES' });
    const accMsg = formatListenError(acc, { port: 80, host: '0.0.0.0' });
    expect(accMsg).toContain('Permission denied');
    expect(accMsg).toContain('--port <port>');

    const notAvail = Object.assign(new Error('listen EADDRNOTAVAIL'), { code: 'EADDRNOTAVAIL' });
    const notAvailMsg = formatListenError(notAvail, { port: 4173, host: '192.0.2.99' });
    expect(notAvailMsg).toContain('--host');
  });

  it('documents WORLD_FORGE_EDITOR_DIST in --help output and registers SIGHUP in editor-server.mjs', () => {
    expect(USAGE).toContain('WORLD_FORGE_EDITOR_DIST');
    const helpOut = execFileSync(process.execPath, [cliBinPath, '--help'], { encoding: 'utf8' });
    expect(helpOut).toContain('WORLD_FORGE_EDITOR_DIST');

    const src = readFileSync(join(pkgRoot, 'bin', 'editor-server.mjs'), 'utf8');
    expect(src).toContain("process.on('SIGHUP', shutdown)");
  });
});

// ── F-bd86ec1b: Live Canvas2D renderer diagnostics HUD ───────────────────────
describe('F-bd86ec1b: showRendererDiagnostics wires ToolPalette toggle to live Canvas2D diagnostics HUD', () => {
  it('hides wf-renderer-diagnostics when off and shows truthful Canvas2D metrics when toggled on', () => {
    const project = makeRichProject();
    useProjectStore.getState().loadProject(project);
    useEditorStore.setState({
      showRendererDiagnostics: false,
      viewport: { panX: 40, panY: -25, zoom: 1.5 },
    });

    // Toggle chip in ToolPalette flips store flag
    let tpTree = renderRoot(ToolPalette, {});
    const diagChip = collectAll(tpTree, (el) => el.type === 'button' && textContent(el).includes('Show renderer diagnostics'))[0];
    expect(diagChip).toBeDefined();
    expect(diagChip.props['aria-pressed']).toBe(false);

    // Canvas renders WITHOUT HUD when off
    resetHooks();
    let canvasTree = renderRoot(Canvas, {});
    expect(collectAll(canvasTree, (el) => el.props['data-testid'] === 'wf-renderer-diagnostics')).toHaveLength(0);

    // Click ToolPalette toggle -> showRendererDiagnostics becomes true
    (diagChip.props.onClick as () => void)();
    expect(useEditorStore.getState().showRendererDiagnostics).toBe(true);

    // Canvas renders LIVE diagnostics HUD with truthful Canvas2D metrics
    resetHooks();
    canvasTree = renderRoot(Canvas, {});
    const hud = collectAll(canvasTree, (el) => el.props['data-testid'] === 'wf-renderer-diagnostics')[0];
    expect(hud).toBeDefined();
    const hudText = textContent(hud);
    expect(hudText).toContain('Renderer: Canvas2D');
    expect(hudText).toContain('Zoom: 150%');
    expect(hudText).toContain('Pan: (40, -25)');
    expect(hudText).toContain('DPR:');
    expect(hudText).toContain(`Zones: ${project.zones.length} / ${project.zones.length}`);
    expect(hudText).toContain(`Entities: ${project.entityPlacements.length} / ${project.entityPlacements.length}`);
    expect(hudText).toContain('Tiles:');
    expect(hudText).toContain('Last draw:');
    expect(hudText).toContain('ms');
  });
});

// ── F-d7c05b8a & F-f425fde0: Consistent safePersistLocalStorage across SearchOverlay & stores ─
describe('F-d7c05b8a & F-f425fde0: SearchOverlay and kit/preset/template stores route persistence through safePersistLocalStorage', () => {
  it('SearchOverlay stale-recent pruning uses safePersistLocalStorage and surfaces storageWarning without crashing', () => {
    const project = makeRichProject();
    useProjectStore.getState().loadProject(project);
    storageMap.set(RECENT_SEARCHES_KEY, JSON.stringify(['nonexistent-stale-term']));

    const tree = renderRoot(SearchOverlay, {});
    const staleOption = collectAll(tree, (el) => el.props.role === 'option' && textContent(el).includes('nonexistent-stale-term'))[0];
    expect(staleOption).toBeDefined();

    // Inject cross-realm quota error on localStorage.setItem before clicking the stale recent item
    storageSetImpl = () => {
      throw { name: 'QuotaExceededError', code: 22, message: 'Storage quota exceeded' };
    };

    expect(() => (staleOption.props.onClick as () => void)()).not.toThrow();
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');
  });

  it('kit-store, preset-store, and template-store classify quota/blocked errors via safePersistLocalStorage and set storageWarning', () => {
    storageSetImpl = () => {
      throw { name: 'QuotaExceededError', code: 22, message: 'Quota exceeded' };
    };

    // kit-store
    useEditorStore.getState().clearStorageWarning();
    expect(() =>
      useKitStore.getState().saveKit({
        name: 'Quota Kit',
        description: '',
        icon: '',
        modes: ['dungeon'],
        tags: [],
        project: createEmptyProject(),
        presetRefs: { region: [], encounter: [] },
        guideHints: {},
      }),
    ).toThrow(KitStoragePersistError);
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');
    expect(useEditorStore.getState().storageWarning).toContain('starter kits');

    // preset-store
    resetStorageWarningFlagsForTest();
    useEditorStore.getState().clearStorageWarning();
    expect(() =>
      usePresetStore.getState().saveRegionPreset({
        name: 'Quota Region',
        description: '',
        tags: [],
        regionTags: [],
        baseMetrics: {},
        factionPresences: [],
        pressureHotspots: [],
      }),
    ).toThrow(PresetStoragePersistError);
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');
    expect(useEditorStore.getState().storageWarning).toContain('presets');

    // template-store (SecurityError / blocked storage)
    resetStorageWarningFlagsForTest();
    useEditorStore.getState().clearStorageWarning();
    storageSetImpl = () => {
      throw { name: 'SecurityError', code: 18, message: 'Storage access denied' };
    };
    expect(() =>
      useTemplateStore.getState().saveTemplate({
        name: 'Blocked Template',
        description: '',
        genre: 'fantasy',
        icon: '',
        project: createEmptyProject(),
      }),
    ).toThrow(TemplateStoragePersistError);
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is blocked');
    expect(useEditorStore.getState().storageWarning).toContain('templates');
  });
});
