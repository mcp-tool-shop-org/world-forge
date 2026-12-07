import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const hookSlots: unknown[] = [];
let hookIdx = 0;

function resetHooks() {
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
    useEffect: () => {
      hookIdx++;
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

import { createElement, Fragment, type ReactNode } from 'react';
import type { District, Zone } from '@world-forge/schema';
import type { HitResult } from '../hit-testing.js';
import { executeMacroAtomic } from '../speed-panel-macros.js';
import { productionExecuteStores } from '../panels/speed-panel-stores.js';
import { BuildCatalogPanel, parseRecordNumbers } from '../panels/BuildCatalogPanel.js';
import { EntityProperties } from '../panels/EntityProperties.js';
import { parseNamedNumbers } from '../panels/entity-properties-helpers.js';
import { ItemProperties } from '../panels/ItemProperties.js';
import { parseModifiers, defaultItemPlacement } from '../panels/item-loot-transition-helpers.js';
import { DistrictPanel, parseScarcityDefaults } from '../panels/DistrictPanel.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';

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

function buildAtomicStores() {
  return {
    ...productionExecuteStores(),
    updateProject: useProjectStore.getState().updateProject,
  };
}

describe('Wave 6 editor Stage A amend fixes', () => {
  beforeEach(() => {
    storage.clear();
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
      buildsSubTab: 'archetypes',
      rightCollapsed: false,
      selection: emptySelection(),
      selectedConnection: null,
      hoveredZoneId: null,
      hiddenIds: new Set<string>(),
      focusTarget: null,
    });
  });

  afterEach(() => {
    resetHooks();
  });

  it('F-0179731b: removeZone and ZoneProperties Delete Zone strip deleted zoneId from districts[].zoneIds', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 4, 4, 'd1'), makeZone('z2', 6, 0, 4, 4, 'd1')];
    p.districts = [makeDistrict('d1', 'Harbor Ward', ['z1', 'z2'])];
    useProjectStore.getState().loadProject(p);
    useEditorStore.getState().selectZone('z1', false);

    const zTree = renderRoot(ZoneProperties, {});
    const deleteBtn = findButtonByText(zTree, 'Delete Zone');
    expect(deleteBtn).toBeDefined();
    (deleteBtn!.props.onClick as () => void)();

    let proj = useProjectStore.getState().project;
    expect(proj.zones.map((z) => z.id)).toEqual(['z2']);
    expect(proj.districts[0].zoneIds).toEqual(['z2']);

    // DistrictPanel reflects 1 zone and '+ Hotspot' targets surviving z2 instead of deleted z1
    resetHooks();
    let dTree = renderRoot(DistrictPanel, {});
    expect(textContent(dTree)).toContain('1 zones');
    const toggleArrow = collectAll(dTree, (el) => el.type === 'span' && textContent(el) === '\u25B6')[0];
    (toggleArrow.props.onClick as () => void)();
    dTree = renderRoot(DistrictPanel, {});
    const hotspotBtn = findButtonByText(dTree, '+ Hotspot');
    expect(hotspotBtn).toBeDefined();
    (hotspotBtn!.props.onClick as () => void)();
    expect(useProjectStore.getState().project.pressureHotspots[0].zoneId).toBe('z2');

    // Undo hotspot + undo delete zone restores z1 in district.zoneIds
    useProjectStore.getState().undo();
    useProjectStore.getState().undo();
    proj = useProjectStore.getState().project;
    expect(proj.districts[0].zoneIds).toEqual(['z1', 'z2']);
  });

  it('F-73ce616e: executeMacroAtomic swap-direction syncs neighbors + effectiveContext and connection delete cleans up neighbors', () => {
    // 1. swap-direction followed by delete on a one-way connection removes the swapped connection and cleans neighbors
    const p1 = createEmptyProject();
    p1.zones = [makeZone('z1', 0, 0), makeZone('z2', 8, 0)];
    useProjectStore.getState().loadProject(p1);
    useProjectStore.getState().addConnection({ fromZoneId: 'z1', toZoneId: 'z2', bidirectional: false });

    expect(useProjectStore.getState().project.zones.find((z) => z.id === 'z1')!.neighbors).toEqual(['z2']);
    expect(useProjectStore.getState().project.zones.find((z) => z.id === 'z2')!.neighbors).toEqual([]);

    const swapOnly = executeMacroAtomic(
      { id: 'm-swap', name: 'Swap Only', steps: [{ actionId: 'swap-direction' }, { actionId: 'edit-props' }] },
      { type: 'connection', id: 'z1::z2' },
      buildAtomicStores(),
    );
    expect(swapOnly.completed).toBe(2);
    let proj = useProjectStore.getState().project;
    expect(proj.connections).toEqual([{ fromZoneId: 'z2', toZoneId: 'z1', bidirectional: false }]);
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual(['z1']);
    expect(useEditorStore.getState().selectedConnection).toEqual({ from: 'z2', to: 'z1' });

    // Now chain swap-direction + delete on z2::z1 -> swaps back to z1::z2 and deletes it cleanly
    const swapAndDel = executeMacroAtomic(
      { id: 'm-swap-del', name: 'Swap Then Delete', steps: [{ actionId: 'swap-direction' }, { actionId: 'delete' }] },
      { type: 'connection', id: 'z2::z1' },
      buildAtomicStores(),
    );
    expect(swapAndDel.completed).toBe(2);
    proj = useProjectStore.getState().project;
    expect(proj.connections).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual([]);

    // 2. Connection delete on bidirectional strips both neighbors, while preserving surviving reverse connection
    const p2 = createEmptyProject();
    p2.zones = [
      { ...makeZone('z1', 0, 0), neighbors: ['z2'] },
      { ...makeZone('z2', 8, 0), neighbors: ['z1'] },
    ];
    p2.connections = [
      { fromZoneId: 'z1', toZoneId: 'z2', bidirectional: true },
      { fromZoneId: 'z2', toZoneId: 'z1', bidirectional: false },
    ];
    useProjectStore.getState().loadProject(p2);

    const delBidirWithReverse = executeMacroAtomic(
      { id: 'm-del-bidir', name: 'Delete Bidir', steps: [{ actionId: 'delete' }] },
      { type: 'connection', id: 'z1::z2' },
      buildAtomicStores(),
    );
    expect(delBidirWithReverse.completed).toBe(1);
    proj = useProjectStore.getState().project;
    expect(proj.connections).toEqual([{ fromZoneId: 'z2', toZoneId: 'z1', bidirectional: false }]);
    expect(proj.zones.find((z) => z.id === 'z1')!.neighbors).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual(['z1']);

    // Delete the remaining z2::z1 connection -> z2.neighbors becomes []
    const delRemaining = executeMacroAtomic(
      { id: 'm-del-rem', name: 'Delete Remaining', steps: [{ actionId: 'delete' }] },
      { type: 'connection', id: 'z2::z1' },
      buildAtomicStores(),
    );
    expect(delRemaining.completed).toBe(1);
    proj = useProjectStore.getState().project;
    expect(proj.connections).toEqual([]);
    expect(proj.zones.find((z) => z.id === 'z2')!.neighbors).toEqual([]);
  });

  it('F-7a89d2a0: executeMacroAtomic duplicate supports spawn and encounter hit targets and multi-selections', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 10, 10)];
    p.spawnPoints = [{ id: 'sp-1', zoneId: 'z1', gridX: 1, gridY: 2, isDefault: true }];
    p.encounterAnchors = [{
      id: 'enc-1',
      zoneId: 'z1',
      encounterType: 'ambush',
      enemyIds: [],
      probability: 0.5,
      cooldownTurns: 2,
      tags: ['night'],
    }];
    useProjectStore.getState().loadProject(p);

    // 1. Hit target = spawn
    const spRes = executeMacroAtomic(
      { id: 'm-dup-sp', name: 'Dup Spawn', steps: [{ actionId: 'duplicate' }] },
      { type: 'spawn', id: 'sp-1' },
      buildAtomicStores(),
    );
    expect(spRes.completed).toBe(1);
    expect(spRes.abortedAt).toBeUndefined();
    expect(useProjectStore.getState().project.spawnPoints).toHaveLength(2);
    expect(useProjectStore.getState().project.spawnPoints[1]).toMatchObject({
      zoneId: 'z1',
      gridX: 3,
      gridY: 4,
      isDefault: false,
    });

    // 2. Hit target = encounter
    const encRes = executeMacroAtomic(
      { id: 'm-dup-enc', name: 'Dup Encounter', steps: [{ actionId: 'duplicate' }] },
      { type: 'encounter', id: 'enc-1' },
      buildAtomicStores(),
    );
    expect(encRes.completed).toBe(1);
    expect(encRes.abortedAt).toBeUndefined();
    expect(useProjectStore.getState().project.encounterAnchors).toHaveLength(2);
    expect(useProjectStore.getState().project.encounterAnchors[1]).toMatchObject({
      zoneId: 'z1',
      encounterType: 'ambush',
      tags: ['night'],
    });

    // 3. Selection-driven duplicate preserves spawns and encounters
    useEditorStore.getState().setSelection({
      ...emptySelection(),
      spawns: ['sp-1'],
      encounters: ['enc-1'],
    });
    const selRes = executeMacroAtomic(
      { id: 'm-dup-sel', name: 'Dup Selection', steps: [{ actionId: 'duplicate' }] },
      undefined as unknown as HitResult | null,
      buildAtomicStores(),
    );
    expect(selRes.completed).toBe(1);
    expect(useProjectStore.getState().project.spawnPoints).toHaveLength(3);
    expect(useProjectStore.getState().project.encounterAnchors).toHaveLength(3);
  });

  it('F-9b5eb698: parsers reject empty numeric substrings after colon/equals while accepting 0, negatives, and decimals', () => {
    expect(parseRecordNumbers('str:')).toEqual({});
    expect(parseRecordNumbers('str:   , dex:2')).toEqual({ dex: 2 });
    expect(parseRecordNumbers('str:0, will:-1, luck:1.5')).toEqual({ str: 0, will: -1, luck: 1.5 });

    expect(parseNamedNumbers('vigor:')).toEqual({});
    expect(parseNamedNumbers('vigor: , hp:0, will:-2')).toEqual({ hp: 0, will: -2 });
    expect(parseModifiers('vigor:')).toBeUndefined();

    expect(parseScarcityDefaults('food=\nwater=  ')).toEqual({});
    expect(parseScarcityDefaults('food=0\nwater=1.25\njunk=abc')).toEqual({ food: 0, water: 1.25 });
  });

  it('F-9b5eb698: BuildCatalogPanel, EntityProperties, ItemProperties, and DistrictPanel preserve in-progress draft text and canonicalize on blur', () => {
    // 1. BuildCatalogPanel (RecordNumberField)
    useProjectStore.getState().setBuildCatalog({
      statBudget: 10,
      maxTraits: 3,
      requiredFlaws: 0,
      archetypes: [{
        id: 'arch-1',
        name: 'Ranger',
        description: '',
        statPriorities: {},
        startingTags: [],
        progressionTreeId: '',
      }],
      backgrounds: [],
      traits: [],
      disciplines: [],
      crossTitles: [],
      entanglements: [],
    });

    let tree = renderRoot(BuildCatalogPanel, {});
    const archCard = collectAll(tree, (el) => el.type === 'div' && textContent(el).includes('Ranger') && Boolean(el.props.onClick))[0];
    (archCard.props.onClick as () => void)();

    const getArchInput = () =>
      collectAll(renderRoot(BuildCatalogPanel, {}), (el) => el.type === 'input' && el.props['data-testid'] === 'wf-arch-stat-priorities')[0];

    for (const draft of ['v', 'vigor', 'vigor:']) {
      (getArchInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: draft } });
      expect(getArchInput().props.value).toBe(draft);
      expect(useProjectStore.getState().project.buildCatalog!.archetypes[0].statPriorities).toEqual({});
    }
    (getArchInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'vigor:2' } });
    expect(getArchInput().props.value).toBe('vigor:2');
    expect(useProjectStore.getState().project.buildCatalog!.archetypes[0].statPriorities).toEqual({ vigor: 2 });

    for (const draft of ['vigor:2, ', 'vigor:2, instinct', 'vigor:2, instinct:']) {
      (getArchInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: draft } });
      expect(getArchInput().props.value).toBe(draft);
      expect(useProjectStore.getState().project.buildCatalog!.archetypes[0].statPriorities).toEqual({ vigor: 2 });
    }
    (getArchInput().props.onBlur as () => void)();
    expect(getArchInput().props.value).toBe('vigor:2');

    (getArchInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'vigor:2, instinct:1' } });
    expect(useProjectStore.getState().project.buildCatalog!.archetypes[0].statPriorities).toEqual({ vigor: 2, instinct: 1 });
    useProjectStore.getState().undo();
    expect(getArchInput().props.value).toBe('vigor:2');

    // 2. EntityProperties (Stats & Resources)
    resetHooks();
    const epProj = createEmptyProject();
    epProj.zones = [makeZone('z1', 0, 0)];
    epProj.entityPlacements = [
      { entityId: 'e1', name: 'Guard', zoneId: 'z1', role: 'npc' },
      { entityId: 'e2', name: 'Scout', zoneId: 'z1', role: 'npc' },
    ];
    useProjectStore.getState().loadProject(epProj);
    useEditorStore.getState().selectEntity('e1', false);

    const getEntityStatsInput = () =>
      collectAll(renderRoot(EntityProperties, {}), (el) => el.type === 'input' && el.props.placeholder === 'vigor:3, instinct:2')[0];

    (getEntityStatsInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'str:' } });
    expect(getEntityStatsInput().props.value).toBe('str:');
    expect(useProjectStore.getState().project.entityPlacements[0].stats).toBeUndefined();

    (getEntityStatsInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'str:4, agi:' } });
    expect(getEntityStatsInput().props.value).toBe('str:4, agi:');
    expect(useProjectStore.getState().project.entityPlacements[0].stats).toEqual({ str: 4 });

    // Switching selection to e2 resets uncommitted draft even when e2 also has undefined stats
    useEditorStore.getState().selectEntity('e2', false);
    expect(getEntityStatsInput().props.value).toBe('');

    // 3. ItemProperties (Stat modifiers & Resource modifiers)
    resetHooks();
    const itemProj = createEmptyProject();
    itemProj.zones = [makeZone('z1', 0, 0)];
    itemProj.itemPlacements = [defaultItemPlacement('item-1', 'z1')];
    useProjectStore.getState().loadProject(itemProj);
    useEditorStore.getState().selectZone('z1', false);

    const getItemStatModInput = () => {
      const iTree = renderRoot(ItemProperties, {});
      const statModLabel = collectAll(iTree, (el) => el.type === 'label' && textContent(el).startsWith('Stat modifiers'))[0];
      return collectAll([statModLabel], (el) => el.type === 'input')[0];
    };

    (getItemStatModInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'atk:' } });
    expect(getItemStatModInput().props.value).toBe('atk:');
    expect(useProjectStore.getState().project.itemPlacements[0].statModifiers).toBeUndefined();

    (getItemStatModInput().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'atk:5, def:' } });
    expect(getItemStatModInput().props.value).toBe('atk:5, def:');
    expect(useProjectStore.getState().project.itemPlacements[0].statModifiers).toEqual({ atk: 5 });
    (getItemStatModInput().props.onBlur as () => void)();
    expect(getItemStatModInput().props.value).toBe('atk:5');

    // 4. DistrictPanel (Economy — Scarcity Defaults textarea)
    resetHooks();
    const distProj = createEmptyProject();
    distProj.districts = [makeDistrict('d1', 'Market', [])];
    useProjectStore.getState().loadProject(distProj);

    let dTree = renderRoot(DistrictPanel, {});
    const expandSpan = collectAll(dTree, (el) => el.type === 'span' && textContent(el) === '\u25B6')[0];
    (expandSpan.props.onClick as () => void)();

    const getScarcityTextarea = () =>
      collectAll(renderRoot(DistrictPanel, {}), (el) => el.type === 'textarea' && el.props.placeholder === 'key=value per line')[0];

    for (const draft of ['food', 'food=', 'food=1.5\n', 'food=1.5\nwater=']) {
      (getScarcityTextarea().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: draft } });
      expect(getScarcityTextarea().props.value).toBe(draft);
    }
    expect(useProjectStore.getState().project.districts[0].economyProfile.scarcityDefaults).toEqual({ food: 1.5 });

    (getScarcityTextarea().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'food=1.5\nwater=0.5\n' } });
    expect(getScarcityTextarea().props.value).toBe('food=1.5\nwater=0.5\n');
    expect(useProjectStore.getState().project.districts[0].economyProfile.scarcityDefaults).toEqual({ food: 1.5, water: 0.5 });

    (getScarcityTextarea().props.onBlur as () => void)();
    expect(getScarcityTextarea().props.value).toBe('food=1.5\nwater=0.5');
  });
});
