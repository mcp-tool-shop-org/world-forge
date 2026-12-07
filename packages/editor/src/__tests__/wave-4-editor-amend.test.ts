import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const hookSlots: unknown[] = [];
let hookIdx = 0;
let pendingEffects: Array<() => void | (() => void)> = [];
const effectCleanups: Array<() => void> = [];
const windowListeners = new Map<string, Set<(e: unknown) => void>>();

const mockCanvasElement = {
  parentElement: { clientWidth: 800, clientHeight: 600 },
  width: 800,
  height: 600,
  offsetWidth: 800,
  offsetHeight: 600,
  getContext: () => null,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }),
  addEventListener: () => {},
  removeEventListener: () => {},
  focus: () => {},
};

function cleanupEffects() {
  for (const cleanup of effectCleanups.splice(0)) {
    try {
      cleanup();
    } catch {
      /* ignore teardown errors */
    }
  }
  pendingEffects = [];
}

function resetHooks() {
  cleanupEffects();
  hookSlots.length = 0;
  hookIdx = 0;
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
    useEffect: (effect: () => void | (() => void)) => {
      hookIdx++;
      pendingEffects.push(effect);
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
let failStorageSet = false;
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failStorageSet) throw new Error('QuotaExceededError');
      storage.set(k, String(v));
    },
    removeItem: (k: string) => { storage.delete(k); },
    clear: () => { storage.clear(); },
    key: (i: number) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; },
  },
  configurable: true,
});

import { createElement, Fragment, type ReactNode } from 'react';
import type { District, TraitEffect, Zone } from '@world-forge/schema';
import { buildFidelityReport } from '@world-forge/export-ai-rpg';
import { App } from '../App.js';
import { Canvas } from '../Canvas.js';
import { ConnectionProperties } from '../panels/ConnectionProperties.js';
import { EffectListEditor } from '../panels/BuildCatalogPanel.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { DistrictPanel } from '../panels/DistrictPanel.js';
import { ImportSummaryPanel } from '../panels/ImportSummaryPanel.js';
import { TemplateManager } from '../panels/TemplateManager.js';
import { productionHotkeyContext } from '../panels/speed-panel-stores.js';
import { getCommandById } from '../command-registry.js';
import { pasteFromClipboard } from '../paste.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';
import { useTemplateStore } from '../store/template-store.js';
import { useKitStore } from '../kits/index.js';
import { _getToastsForTest, _resetToastsForTest } from '../ui/Toast.js';

interface ElementNode {
  type: unknown;
  props: Record<string, unknown>;
}

function isElementNode(node: unknown): node is ElementNode {
  return Boolean(node && typeof node === 'object' && 'type' in node && 'props' in node);
}

function expandElement(node: ReactNode): unknown[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return [node];
  }
  if (Array.isArray(node)) {
    return node.flatMap(expandElement);
  }
  if (!isElementNode(node)) return [];
  if (node.type === Fragment) {
    return expandElement(node.props.children as ReactNode);
  }
  if (typeof node.type === 'function') {
    const rendered = (node.type as (p: Record<string, unknown>) => ReactNode)(node.props);
    return expandElement(rendered);
  }
  if (node.type === 'canvas' && node.props.ref && typeof node.props.ref === 'object' && 'current' in (node.props.ref as object)) {
    (node.props.ref as { current: unknown }).current = mockCanvasElement;
  }
  const expandedChildren = expandElement(node.props.children as ReactNode);
  return [{ type: node.type, props: { ...node.props, children: expandedChildren } }];
}

function renderRoot<P extends object>(Component: (props: P) => ReactNode, props: P): unknown[] {
  hookIdx = 0;
  return expandElement(createElement(Component, props));
}

function collectAll(nodes: unknown[], pred: (el: ElementNode) => boolean, out: ElementNode[] = []): ElementNode[] {
  for (const n of nodes) {
    if (Array.isArray(n)) {
      collectAll(n, pred, out);
      continue;
    }
    if (!isElementNode(n)) continue;
    if (pred(n)) out.push(n);
    if (n.props.children !== undefined) {
      collectAll(Array.isArray(n.props.children) ? n.props.children : [n.props.children], pred, out);
    }
  }
  return out;
}

function textContent(node: unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (isElementNode(node)) return textContent(node.props.children);
  return '';
}

function findButtonByText(tree: unknown[], text: string): ElementNode | undefined {
  return collectAll(tree, (el) => el.type === 'button' && textContent(el).trim() === text)[0];
}

function makeZone(id: string, x = 0, y = 0, w = 4, h = 4, parentDistrictId?: string): Zone {
  return {
    id,
    name: `Zone ${id}`,
    description: '',
    tags: [],
    gridX: x,
    gridY: y,
    gridWidth: w,
    gridHeight: h,
    neighbors: [],
    exits: [],
    light: 5,
    noise: 0,
    hazards: [],
    interactables: [],
    parentDistrictId,
  };
}

function makeDistrict(id: string, name: string, zoneIds: string[] = []): District {
  return {
    id,
    name,
    zoneIds,
    tags: [],
    baseMetrics: { commerce: 50, morale: 50, safety: 50, stability: 50 },
    economyProfile: { supplyCategories: [], scarcityDefaults: {} },
  };
}

describe('Wave 4 editor Stage A amend fixes', () => {
  beforeEach(() => {
    failStorageSet = false;
    storage.clear();
    windowListeners.clear();
    _resetToastsForTest();
    resetHooks();
    vi.restoreAllMocks();

    useProjectStore.setState({
      project: createEmptyProject(),
      dirty: false,
      undoStack: [],
      redoStack: [],
      loadGeneration: 0,
    });
    useEditorStore.setState({
      activeTool: 'select',
      rightTab: 'map',
      rightCollapsed: false,
      selection: emptySelection(),
      selectedConnection: null,
      hoveredZoneId: null,
      hiddenIds: new Set<string>(),
      showEntities: true,
      showLandmarks: true,
      showSpawns: true,
      showConnections: true,
      showTown: true,
      showProps: true,
      showTiles: true,
      importFidelity: null,
      importSourceFormat: null,
      importSnapshot: null,
      projectBundleSource: null,
      clipboard: null,
    });
    useTemplateStore.setState({ templates: [] });
    useKitStore.getState().loadKits();

    const win = ((globalThis as Record<string, unknown>).window ?? globalThis) as Record<string, unknown>;
    (globalThis as Record<string, unknown>).window = win;
    win.addEventListener = (type: string, fn: (e: unknown) => void) => {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(fn);
    };
    win.removeEventListener = (type: string, fn: (e: unknown) => void) => {
      windowListeners.get(type)?.delete(fn);
    };
    const doc = ((globalThis as Record<string, unknown>).document as Record<string, unknown> | undefined) ?? {
      createElement: () => ({ href: '', download: '', click: () => {}, remove: () => {} }),
      getElementById: () => null,
      body: { appendChild: () => {}, removeChild: () => {} },
      activeElement: null,
    };
    doc.activeElement = null;
    (globalThis as Record<string, unknown>).document = doc;
  });

  afterEach(() => {
    failStorageSet = false;
    resetHooks();
    windowListeners.clear();
    _resetToastsForTest();
  });

  it('F-205bbcd1: ConnectionProperties delegates Swap Direction to swapConnection and syncs neighbors on Bidirectional toggle', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0), makeZone('z2', 8, 0)];
    useProjectStore.getState().loadProject(p);
    useProjectStore.getState().addConnection({ fromZoneId: 'z1', toZoneId: 'z2', bidirectional: false });
    useEditorStore.getState().selectConnection('z1', 'z2');

    expect(useProjectStore.getState().project.zones.find((z) => z.id === 'z1')!.neighbors).toEqual(['z2']);
    expect(useProjectStore.getState().project.zones.find((z) => z.id === 'z2')!.neighbors).toEqual([]);

    let tree = renderRoot(ConnectionProperties, {});
    const swapBtn = findButtonByText(tree, 'Swap Direction');
    expect(swapBtn).toBeDefined();
    (swapBtn!.props.onClick as () => void)();

    let proj = useProjectStore.getState().project;
    expect(proj.connections[0]).toMatchObject({ fromZoneId: 'z2', toZoneId: 'z1', bidirectional: false });
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual(['z1']);
    expect(useEditorStore.getState().selectedConnection).toEqual({ from: 'z2', to: 'z1' });
    expect(useProjectStore.getState().getUndoLabel()).toBe('Swap connection direction');

    // Toggle Bidirectional ON -> z1.neighbors gains 'z2'
    tree = renderRoot(ConnectionProperties, {});
    const bidirCheckbox = collectAll(tree, (el) => el.type === 'input' && el.props.type === 'checkbox')[0];
    expect(bidirCheckbox).toBeDefined();
    (bidirCheckbox.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });

    proj = useProjectStore.getState().project;
    expect(proj.connections[0].bidirectional).toBe(true);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual(['z1']);
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual(['z2']);

    // Toggle Bidirectional OFF -> z1.neighbors removes 'z2', z2.neighbors keeps 'z1'
    tree = renderRoot(ConnectionProperties, {});
    const bidirCheckbox2 = collectAll(tree, (el) => el.type === 'input' && el.props.type === 'checkbox')[0];
    (bidirCheckbox2.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } });

    proj = useProjectStore.getState().project;
    expect(proj.connections[0].bidirectional).toBe(false);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual(['z1']);
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual([]);
  });

  it('F-224040e7: Canvas hover, double-click, and context menu fall through hidden objects to visible zone beneath', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 4, 4)];
    p.encounterAnchors = [{
      id: 'enc-hid',
      zoneId: 'z1',
      encounterType: 'ambush',
      enemyIds: [],
      probability: 0.5,
      cooldownTurns: 2,
      tags: [],
    }];
    p.props = [{ id: 'crate', name: 'Crate', width: 4, height: 4, tags: [], walkable: false, interactable: false }];
    p.propPlacements = [{ id: 'prop-hid', propId: 'crate', gridX: 0, gridY: 0, zoneId: 'z1' }];
    useProjectStore.getState().loadProject(p);
    useEditorStore.setState({
      viewport: { panX: 0, panY: 0, zoom: 1 },
      hiddenIds: new Set(['enc-hid', 'prop-hid']),
    });

    const tileSize = p.map.tileSize; // 32 -> zone center is (64, 64)
    const cx = 2 * tileSize;
    const cy = 2 * tileSize;

    let tree = renderRoot(Canvas, {});
    const canvasNode = collectAll(tree, (el) => el.type === 'canvas')[0];
    expect(canvasNode).toBeDefined();

    // 1. Hover tracking falls through hidden encounter + prop to z1
    (canvasNode.props.onMouseMove as (e: unknown) => void)({ clientX: cx, clientY: cy, buttons: 0 });
    expect(useEditorStore.getState().hoveredZoneId).toBe('z1');

    // 2. Double-click falls through hidden encounter + prop to select z1 instead of clearing selection
    (canvasNode.props.onDoubleClick as (e: unknown) => void)({ clientX: cx, clientY: cy });
    expect(useEditorStore.getState().selection.zones).toEqual(['z1']);

    // 3. Context menu falls through hidden encounter + prop to open z1 object menu (not empty-canvas menu)
    (canvasNode.props.onContextMenu as (e: unknown) => void)({
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 0,
      ctrlKey: false,
      preventDefault: () => {},
    });
    tree = renderRoot(Canvas, {});
    const dupMenuItem = collectAll(tree, (el) => el.type === 'button' && el.props.role === 'menuitem' && textContent(el).includes('Duplicate'))[0];
    expect(dupMenuItem).toBeDefined();
    (dupMenuItem.props.onClick as () => void)();
    expect(useProjectStore.getState().project.zones).toHaveLength(2);
  });

  it('F-46d9052b: productionHotkeyContext threads showProps, showTiles, and hiddenIds to select-all', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z-vis', 0, 0), makeZone('z-hid', 6, 0)];
    p.propPlacements = [
      { id: 'prop-vis', propId: 'chair', gridX: 1, gridY: 1, zoneId: 'z-vis' },
      { id: 'prop-hid', propId: 'chair', gridX: 2, gridY: 2, zoneId: 'z-vis' },
    ];
    p.tileLayers = [{
      id: 'layer-1',
      name: 'Ground',
      zIndex: 0,
      tiles: [
        { id: 'tile-vis', tileId: 'floor', gridX: 0, gridY: 0 },
        { id: 'tile-hid', tileId: 'floor', gridX: 1, gridY: 0 },
      ],
    }];
    useProjectStore.getState().loadProject(p);
    useEditorStore.setState({
      hiddenIds: new Set(['z-hid', 'prop-hid', 'tile-hid']),
      showProps: true,
      showTiles: true,
    });

    const selectAllCmd = getCommandById('select-all')!;
    selectAllCmd.run({ hotkeyCtx: productionHotkeyContext() });
    expect(useEditorStore.getState().selection.zones).toEqual(['z-vis']);
    expect(useEditorStore.getState().selection.props).toEqual(['prop-vis']);
    expect(useEditorStore.getState().selection.tiles).toEqual(['tile-vis']);

    useEditorStore.setState({ showProps: false, showTiles: false });
    selectAllCmd.run({ hotkeyCtx: productionHotkeyContext() });
    expect(useEditorStore.getState().selection.props).toEqual([]);
    expect(useEditorStore.getState().selection.tiles).toEqual([]);
  });

  it('F-671793de: pasteClipboard and pasteFromClipboard support standalone selected items and return them in newSelection.items', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 8, 8)];
    p.itemPlacements = [{ itemId: 'item-1', name: 'Silver Key', zoneId: 'z1', gridX: 2, gridY: 3, hidden: false }];
    useProjectStore.getState().loadProject(p);

    useEditorStore.getState().selectKind('item', 'item-1', false);
    useEditorStore.getState().copySelection(useProjectStore.getState().project);

    const newSel = useProjectStore.getState().pasteClipboard();
    expect(newSel).not.toBeNull();
    expect(newSel!.items).toHaveLength(1);
    const pastedItemId = newSel!.items![0];
    expect(pastedItemId).not.toBe('item-1');

    useEditorStore.getState().selectAll(newSel!, false);
    expect(useEditorStore.getState().selection.items).toEqual([pastedItemId]);
    expect(useProjectStore.getState().project.itemPlacements).toHaveLength(2);
    expect(useProjectStore.getState().project.itemPlacements.find((i) => i.itemId === pastedItemId)).toMatchObject({
      zoneId: 'z1',
      gridX: 4,
      gridY: 5,
      name: 'Silver Key',
    });
    expect(useProjectStore.getState().getUndoLabel()).toBe('Paste 1 object');

    // Zone paste with zone-attached item still counts only the zone and leaves newSelection.items empty
    const zoneClip = pasteFromClipboard({
      zones: [makeZone('z1', 0, 0, 8, 8)],
      entities: [],
      landmarks: [],
      spawns: [],
      encounters: [],
      itemPlacements: [{ itemId: 'item-1', zoneId: 'z1', gridX: 2, gridY: 3, hidden: false }],
    }, p);
    expect(zoneClip.newSelection.zones).toHaveLength(1);
    expect(zoneClip.newSelection.items).toEqual([]);
  });

  it('F-6a5c0416: EffectListEditor clears prior variant fields on type change and keeps every variant input editable', () => {
    let effects: TraitEffect[] = [];
    const onChange = (next: TraitEffect[]) => { effects = next; };

    let tree = renderRoot(EffectListEditor, { effects, onChange });
    const addBtn = findButtonByText(tree, '+ effect')!;
    (addBtn.props.onClick as () => void)();
    expect(effects).toEqual([{ type: 'stat-modifier', stat: '', amount: 0 }]);

    const variants: Array<{
      type: TraitEffect['type'];
      key: 'stat' | 'resource' | 'tag' | 'verb' | 'faction';
      sample: string;
      hasAmount: boolean;
    }> = [
      { type: 'resource-modifier', key: 'resource', sample: 'stamina', hasAmount: true },
      { type: 'grant-tag', key: 'tag', sample: 'blessed', hasAmount: false },
      { type: 'verb-access', key: 'verb', sample: 'lockpick', hasAmount: false },
      { type: 'faction-modifier', key: 'faction', sample: 'guild', hasAmount: true },
      { type: 'stat-modifier', key: 'stat', sample: 'vigor', hasAmount: true },
    ];

    for (const v of variants) {
      resetHooks();
      tree = renderRoot(EffectListEditor, { effects, onChange });
      const selectEl = collectAll(tree, (el) => el.type === 'select')[0];
      (selectEl.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: v.type } });

      // Verify stale variant fields were wiped
      const staleKeys = (['stat', 'resource', 'tag', 'verb', 'faction'] as const).filter((k) => k !== v.key);
      for (const sk of staleKeys) {
        expect(sk in effects[0]).toBe(false);
      }
      expect('amount' in effects[0]).toBe(v.hasAmount);

      // Type into the controlled target input and verify rendered input reflects the typed value
      resetHooks();
      tree = renderRoot(EffectListEditor, { effects, onChange });
      const keyInput = collectAll(tree, (el) => el.type === 'input' && el.props.placeholder === 'key')[0];
      expect(keyInput.props.value).toBe('');
      (keyInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: v.sample } });

      resetHooks();
      tree = renderRoot(EffectListEditor, { effects, onChange });
      const updatedKeyInput = collectAll(tree, (el) => el.type === 'input' && el.props.placeholder === 'key')[0];
      expect(updatedKeyInput.props.value).toBe(v.sample);
      expect(effects[0][v.key]).toBe(v.sample);
    }
  });

  it('F-82b31a0f: ZoneProperties and DistrictPanel atomically sync parentDistrictId and districts[].zoneIds', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0), makeZone('z2', 6, 0)];
    p.districts = [
      makeDistrict('d1', 'Harbor'),
      makeDistrict('d2', 'Citadel'),
      makeDistrict('d3', 'Slums'),
    ];
    useProjectStore.getState().loadProject(p);
    useEditorStore.getState().selectZone('z1', false);

    const findDistrictSelect = (tree: unknown[]) =>
      collectAll(tree, (el) =>
        el.type === 'select' &&
        collectAll([el], (opt) => opt.type === 'option' && opt.props.value === 'd1').length > 0,
      )[0];

    // 1. ZoneProperties: None -> d1
    let tree = renderRoot(ZoneProperties, {});
    (findDistrictSelect(tree).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'd1' } });
    let proj = useProjectStore.getState().project;
    expect(proj.zones.find((z) => z.id === 'z1')!.parentDistrictId).toBe('d1');
    expect(proj.districts.find((d) => d.id === 'd1')!.zoneIds).toEqual(['z1']);
    expect(useProjectStore.getState().getUndoCount()).toBe(1);

    // 2. ZoneProperties: d1 -> d2 removes from d1 and adds to d2
    resetHooks();
    tree = renderRoot(ZoneProperties, {});
    (findDistrictSelect(tree).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'd2' } });
    proj = useProjectStore.getState().project;
    expect(proj.zones.find((z) => z.id === 'z1')!.parentDistrictId).toBe('d2');
    expect(proj.districts.find((d) => d.id === 'd1')!.zoneIds).toEqual([]);
    expect(proj.districts.find((d) => d.id === 'd2')!.zoneIds).toEqual(['z1']);
    expect(useProjectStore.getState().getUndoCount()).toBe(2);

    // 3. ZoneProperties: d2 -> None clears parentDistrictId and removes from d2
    resetHooks();
    tree = renderRoot(ZoneProperties, {});
    (findDistrictSelect(tree).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '' } });
    proj = useProjectStore.getState().project;
    expect(proj.zones.find((z) => z.id === 'z1')!.parentDistrictId).toBeUndefined();
    expect(proj.districts.find((d) => d.id === 'd2')!.zoneIds).toEqual([]);
    expect(useProjectStore.getState().getUndoCount()).toBe(3);

    // 4. DistrictPanel: reassigning ['z1', 'z2'] from d1/d2 into d3 removes from old districts in ONE undo step
    useProjectStore.getState().loadProject({
      ...createEmptyProject(),
      zones: [makeZone('z1', 0, 0, 4, 4, 'd1'), makeZone('z2', 6, 0, 4, 4, 'd2')],
      districts: [
        makeDistrict('d1', 'Harbor', ['z1']),
        makeDistrict('d2', 'Citadel', ['z2']),
        makeDistrict('d3', 'Slums', []),
      ],
    });
    useEditorStore.getState().setSelection({ zones: ['z1', 'z2'], entities: [], landmarks: [], spawns: [], encounters: [] });

    resetHooks();
    const dTree = renderRoot(DistrictPanel, {});
    const assignBtns = collectAll(dTree, (el) => el.type === 'button' && textContent(el).includes('+ Assign 2 zones'));
    expect(assignBtns).toHaveLength(3);
    (assignBtns[2].props.onClick as () => void)(); // d3

    proj = useProjectStore.getState().project;
    expect(proj.zones.map((z) => z.parentDistrictId)).toEqual(['d3', 'd3']);
    expect(proj.districts.find((d) => d.id === 'd1')!.zoneIds).toEqual([]);
    expect(proj.districts.find((d) => d.id === 'd2')!.zoneIds).toEqual([]);
    expect(proj.districts.find((d) => d.id === 'd3')!.zoneIds).toEqual(['z1', 'z2']);
    expect(useProjectStore.getState().getUndoCount()).toBe(1);
  });

  it('F-b8f7f6a1: App omits null% badge when losslessPercent is null and ImportSummaryPanel labels project-bundle as ProjectBundle (lossless)', () => {
    useEditorStore.getState().setImportFidelity(buildFidelityReport([]), 'project-bundle');
    useEditorStore.getState().setRightTab('import-summary');

    const appTree = renderRoot(App, {});
    const importTabBtn = collectAll(appTree, (el) => el.type === 'button' && el.props.id === 'wf-tab-import-summary')[0];
    expect(importTabBtn).toBeDefined();
    expect(textContent(importTabBtn)).toBe('Import');
    expect(textContent(importTabBtn)).not.toContain('null%');

    resetHooks();
    const panelTree = renderRoot(ImportSummaryPanel, {});
    const panelText = textContent(panelTree);
    expect(panelText).toContain('ProjectBundle (lossless)');
    expect(panelText).not.toContain('ContentPack (lossy)');
    const badgeSpan = collectAll(panelTree, (el) => el.type === 'span' && textContent(el) === 'ProjectBundle (lossless)')[0];
    expect(badgeSpan).toBeDefined();
    expect((badgeSpan.props.style as Record<string, unknown>).color).toBe('var(--wf-success-text)');
  });

  it('F-ba98a8c5: TemplateManager catches StoragePersistError on template duplicate and delete and shows error toasts', () => {
    const saved = useTemplateStore.getState().saveTemplate({
      name: 'My Dungeon',
      description: 'desc',
      genre: 'fantasy',
      icon: 'D',
      project: createEmptyProject(),
    });

    let tree = renderRoot(TemplateManager, { onClose: () => {}, initialTab: 'templates' });
    failStorageSet = true;

    // 1. Duplicate failure -> error toast, no uncaught exception, templates unchanged
    const dupBtn = findButtonByText(tree, 'Duplicate')!;
    expect(() => (dupBtn.props.onClick as () => void)()).not.toThrow();
    expect(useTemplateStore.getState().templates.map((t) => t.id)).toEqual([saved.id]);
    expect(_getToastsForTest().at(-1)).toMatchObject({
      kind: 'error',
      message: 'Could not duplicate template — browser storage is full or blocked.',
    });

    // 2. Delete failure -> arm Confirm?, then confirm -> error toast, confirmDelete resets, template rolled back
    _resetToastsForTest();
    tree = renderRoot(TemplateManager, { onClose: () => {}, initialTab: 'templates' });
    const delBtn = findButtonByText(tree, 'Delete')!;
    (delBtn.props.onClick as () => void)();

    tree = renderRoot(TemplateManager, { onClose: () => {}, initialTab: 'templates' });
    const confirmBtn = findButtonByText(tree, 'Confirm?')!;
    expect(() => (confirmBtn.props.onClick as () => void)()).not.toThrow();
    expect(useTemplateStore.getState().templates.map((t) => t.id)).toEqual([saved.id]);
    expect(_getToastsForTest().at(-1)).toMatchObject({
      kind: 'error',
      message: 'Could not delete template — browser storage is full or blocked.',
    });

    tree = renderRoot(TemplateManager, { onClose: () => {}, initialTab: 'templates' });
    expect(findButtonByText(tree, 'Confirm?')).toBeUndefined();
    expect(findButtonByText(tree, 'Delete')).toBeDefined();
  });
});
