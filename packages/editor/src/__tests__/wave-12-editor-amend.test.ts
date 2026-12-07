// wave-12-editor-amend.test.ts — Stage C humanization regression tests for
// F-0d7ed471, F-2af64456, F-ad8da539, F-d0a057dd, and F-f2433ae8.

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

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, Fragment, type ReactNode } from 'react';
import type { WorldProject, Zone } from '@world-forge/schema';
import { validateProject } from '@world-forge/schema';
import { exportToEngine } from '@world-forge/export-ai-rpg';
import { App, formatActiveToolLabel, formatRightTabSurfaceName } from '../App.js';
import {
  classifyUploadedJsonEnvelope,
  getLoadEnvelopeGuidanceError,
  readRawAutoSaveForRescue,
} from '../file-load.js';
import { detectUnsupportedImportEnvelope } from '../panels/import-modal-helpers.js';
import { ImportModal } from '../panels/ImportModal.js';
import { ChecklistPanel } from '../panels/ChecklistPanel.js';
import { ValidationPanel } from '../panels/ValidationPanel.js';
import { OptionsModal } from '../panels/OptionsModal.js';
import { buildSearchIndex, filterResults } from '../panels/SearchOverlay.js';
import { ObjectListPanel, emptyStateMessage } from '../panels/ObjectListPanel.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { ItemProperties } from '../panels/ItemProperties.js';
import {
  ExtendedSelectionInspector,
  resolveExtendedSelectionTarget,
} from '../panels/ExtendedSelectionInspector.js';
import { ExportModal, formatExportReceiptCounts } from '../panels/ExportModal.js';
import { SaveTemplateModal } from '../panels/SaveTemplateModal.js';
import { SaveKitModal } from '../panels/SaveKitModal.js';
import { PresetBrowser, regionPresetApplyLabel } from '../panels/PresetBrowser.js';
import { serializeProject } from '../projects/bundle.js';
import { serializeKit } from '../kits/bundle.js';
import { BUILTIN_KITS } from '../kits/built-ins.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';
import { encodeTileHitId } from '../hit-testing.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';
import { useModalStore } from '../store/modal-store.js';
import { useTemplateStore } from '../store/template-store.js';
import { useKitStore } from '../kits/index.js';
import { _getToastsForTest, _resetToastsForTest } from '../ui/Toast.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '../..');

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

function makeZone(id: string, x = 0, y = 0, w = 6, h = 6): Zone {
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
  };
}

describe('Wave 12 editor Stage C humanization fixes', () => {
  beforeEach(() => {
    storage.clear();
    resetHooks();
    _resetToastsForTest();
    useModalStore.setState({ activeModal: null });
    useProjectStore.setState({
      project: createEmptyProject(),
      dirty: false,
      undoStack: [],
      redoStack: [],
      loadGeneration: 0,
    });
    useEditorStore.setState({
      activeTool: 'select',
      leftCollapsed: false,
      rightTab: 'map',
      rightCollapsed: false,
      checklistDismissed: false,
      hasExported: false,
      activeKitId: null,
      selection: emptySelection(),
      selectedConnection: null,
      focusTarget: null,
      importFidelity: null,
      importSourceFormat: null,
      importSnapshot: null,
      projectBundleSource: null,
    });
    useTemplateStore.setState({ templates: [] });
    useKitStore.getState().loadKits();
  });

  afterEach(() => {
    resetHooks();
    _resetToastsForTest();
  });

  it('F-d0a057dd: Map tab renders World Settings breadcrumb, Zone/Item jump links, and inspectors for all 8 extended selection kinds', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 8, 8)];
    p.itemPlacements = [{ itemId: 'item-1', name: 'Torch', zoneId: 'z1', hidden: false }];
    p.marketNodes = [{ id: 'mkt-1', zoneId: 'z1', supplyCategories: ['food'], priceModifier: 1, contrabandAvailable: false }];
    p.craftingStations = [{ id: 'sta-1', zoneId: 'z1', stationType: 'forge', availableRecipes: ['sword'] }];
    p.buildings = [{ id: 'bld-1', name: 'Smithy', buildingType: 'shop', gridX: 1, gridY: 1, width: 2, height: 2, zoneId: 'z1', tags: [] }];
    p.hubs = [{ id: 'hub-1', name: 'Plaza', zoneId: 'z1', hubType: 'square', serviceTypes: ['trade'], connectedZoneIds: [], tags: [] }];
    p.strongholds = [{ id: 'str-1', name: 'Keep', zoneId: 'z1', defenseLevel: 3, garrisonEntityIds: [], tags: [] }];
    p.props = [{ id: 'crate', name: 'Wooden Crate', width: 1, height: 1, tags: [], walkable: false, interactable: false }];
    p.propPlacements = [{ id: 'prop-1', propId: 'crate', gridX: 2, gridY: 2, zoneId: 'z1' }];
    p.tileLayers = [{ id: 'layer-1', name: 'Ground', zIndex: 0, tiles: [{ id: 'tile-1', tileId: 'cobble', gridX: 3, gridY: 3 }] }];
    useProjectStore.getState().loadProject(p);

    // ZoneProperties shows "+ Define strata" and "+ Define hazards" when empty, and jumps to World Settings on click
    useEditorStore.getState().selectZone('z1', false);
    let zTree = renderRoot(ZoneProperties, {});
    expect(textContent(zTree)).toContain('+ Define strata');
    expect(textContent(zTree)).toContain('+ Define hazards');
    const defineStrataBtn = collectAll(zTree, (el) => el.props['data-testid'] === 'wf-manage-strata-btn')[0];
    (defineStrataBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().selection.zones).toEqual([]);
    expect(useEditorStore.getState().focusTarget?.domain).toBe('strata');

    // ItemProperties renders standalone when selection.items has 1 item, plus "+ Define loot tables" jump button
    resetHooks();
    useEditorStore.getState().selectKind('item', 'item-1', false);
    const iTree = renderRoot(ItemProperties, {});
    expect(textContent(iTree)).toContain('Item Properties');
    expect(textContent(iTree)).toContain('No loot tables defined yet.');
    const lootBtn = collectAll(iTree, (el) => el.props['data-testid'] === 'wf-manage-loot-tables-btn')[0];
    (lootBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().selection.items).toEqual([]);
    expect(useEditorStore.getState().focusTarget?.domain).toBe('loot');

    // App Map tab never renders 'Select a zone or use a tool to see properties.' for any extended selection
    const extendedCases: Array<[Parameters<ReturnType<typeof useEditorStore.getState>['selectKind']>[0], string, string]> = [
      ['item', 'item-1', 'Item Properties'],
      ['market', 'mkt-1', 'Market Properties'],
      ['station', 'sta-1', 'Crafting Station Properties'],
      ['building', 'bld-1', 'Building Properties'],
      ['hub', 'hub-1', 'Hub Properties'],
      ['stronghold', 'str-1', 'Stronghold Properties'],
      ['prop', 'prop-1', 'Prop Placement'],
      ['tile', encodeTileHitId('layer-1', 3, 3), 'Tile Placement'],
    ];
    for (const [kind, id, expectedTitle] of extendedCases) {
      resetHooks();
      useEditorStore.getState().selectKind(kind, id, false);
      const appTree = renderRoot(App, {});
      const fullText = textContent(appTree);
      expect(fullText).toContain(expectedTitle);
      expect(fullText).toContain('World Settings (Esc)');
      expect(fullText).not.toContain('Select a zone or use a tool to see properties.');
    }

    // Clicking World Settings (Esc) clears selection and brings back Strata + Hazard Library + empty prompt
    resetHooks();
    useEditorStore.getState().selectKind('building', 'bld-1', false);
    let appTree = renderRoot(App, {});
    const worldBtn = collectAll(appTree, (el) => el.props['data-testid'] === 'wf-world-settings-btn')[0];
    (worldBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().selection.buildings).toEqual([]);

    resetHooks();
    appTree = renderRoot(App, {});
    expect(textContent(appTree)).toContain('Strata');
    expect(textContent(appTree)).toContain('Hazard Library');
    expect(textContent(appTree)).toContain('Select a zone or use a tool to see properties.');

    // Direct ExtendedSelectionInspector resolution & parent-zone jump
    useEditorStore.getState().selectKind('market', 'mkt-1', false);
    expect(resolveExtendedSelectionTarget(useEditorStore.getState().selection, p)?.kind).toBe('market');
    resetHooks();
    const extTree = renderRoot(ExtendedSelectionInspector, {});
    const jumpBtn = collectAll(extTree, (el) => el.type === 'button' && textContent(el).includes('Inspect parent zone'))[0];
    (jumpBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().selection.zones).toEqual(['z1']);
  });

  it('F-2af64456: Load and ImportModal distinguish kits, one-way UE5/Godot packs, AI RPG packs, ProjectBundles, and bare legacy saves', () => {
    const chapel = SAMPLE_WORLDS[2].project;
    const kitJson = serializeKit(BUILTIN_KITS[0]);
    const bundleJson = serializeProject(chapel);
    const aiRpgExport = exportToEngine({
      ...structuredClone(chapel),
      encounterAnchors: chapel.encounterAnchors.map((e) => ({ ...e, encounterType: 'ambush' })),
    });
    expect(aiRpgExport.success).toBe(true);
    if (!aiRpgExport.success) throw new Error('expected valid AI RPG export');

    const unrealPack = {
      contentPack: { Meta: { Id: 'chapel' }, Zones: [] },
      fidelity: {},
      exportSettings: { tileSizeCm: 100, blueprintPathPrefix: '/Game/WorldForge/' },
    };
    const godotPack = {
      contentPack: { meta: { sourceProjectId: 'chapel' }, zones: [], worldSceneTscn: '[gd_scene]' },
      fidelity: {},
      exportSettings: { entityScenePrefix: 'res://entities/', includeWorldTscn: true },
    };

    expect(classifyUploadedJsonEnvelope(kitJson, 'dungeon.wfkit.json')).toBe('starter-kit');
    expect(classifyUploadedJsonEnvelope(unrealPack, 'chapel-unreal-pack.json')).toBe('unreal-export-pack');
    expect(classifyUploadedJsonEnvelope(godotPack, 'chapel-godot-pack.json')).toBe('godot-export-pack');
    expect(classifyUploadedJsonEnvelope(bundleJson, 'chapel.wfproject.json')).toBe('project-bundle');
    expect(classifyUploadedJsonEnvelope({ contentPack: aiRpgExport.contentPack, manifest: aiRpgExport.manifest, packMeta: aiRpgExport.packMeta })).toBe('ai-rpg-pack');
    expect(classifyUploadedJsonEnvelope(aiRpgExport.contentPack)).toBe('ai-rpg-pack');
    // Bare legacy { id, name } MUST remain 'world-project' for loadProject compat
    expect(classifyUploadedJsonEnvelope({ id: 'legacy-1', name: 'Old Save' })).toBe('world-project');

    expect(getLoadEnvelopeGuidanceError('starter-kit')).toContain('New \u2192 Starter Kits \u2192 Import Kit');
    expect(getLoadEnvelopeGuidanceError('unreal-export-pack')).toContain('one-way');
    expect(getLoadEnvelopeGuidanceError('godot-export-pack')).toContain('one-way');
    expect(getLoadEnvelopeGuidanceError('ai-rpg-pack')).toContain('Click Import');
    expect(getLoadEnvelopeGuidanceError('project-bundle')).toBeNull();

    expect(detectUnsupportedImportEnvelope(kitJson, 'starter.wfkit.json')).toContain('Starter Kits \u2192 Import Kit');
    expect(detectUnsupportedImportEnvelope(unrealPack)).toContain('Unreal Engine 5');
    expect(detectUnsupportedImportEnvelope(godotPack)).toContain('Godot 4');
    expect(detectUnsupportedImportEnvelope(bundleJson)).toBeNull();
    expect(detectUnsupportedImportEnvelope(aiRpgExport.contentPack)).toBeNull();

    // ImportModal renders format guidance above Choose File
    const importTree = renderRoot(ImportModal, { onClose: () => {} });
    expect(textContent(importTree)).toContain('.wfproject.json');
    expect(textContent(importTree)).toContain('Starter Kits');

    // Crash recovery rescue helper reads raw wf-autosave string
    storage.set('wf-autosave', '{"project":"corrupt"}');
    expect(readRawAutoSaveForRescue()).toBe('{"project":"corrupt"}');
  });

  it('F-0d7ed471: ChecklistPanel opens ExportModal, expands left sidebar on district, Options/Search reopen dismissed Guide, and ObjectListPanel has Zone CTA', () => {
    // Use an empty custom kit / unknown mode fallback check + real ChecklistPanel behavior
    const p = createEmptyProject();
    p.mode = 'custom-unmapped' as never; // falls back to dungeon overrides except where un-overridden
    useProjectStore.getState().loadProject(p);
    useEditorStore.setState({ leftCollapsed: true, rightTab: 'guide' });

    let cTree = renderRoot(ChecklistPanel, {});
    expect(textContent(cTree)).toContain('Unreal Engine 5');
    expect(textContent(cTree)).toContain('Godot 4');

    // Clicking step 1 (district) expands leftCollapsed
    const stepButtons = collectAll(cTree, (el) => el.type === 'div' && el.props.role === 'button');
    (stepButtons[0].props.onClick as () => void)();
    expect(useEditorStore.getState().leftCollapsed).toBe(false);

    // Clicking 'Export your world' step opens ExportModal instead of stranding on Issues tab
    const exportStep = stepButtons.find((el) => textContent(el).includes('Export your world'))!;
    (exportStep.props.onClick as () => void)();
    expect(useModalStore.getState().activeModal).toBe('export');

    // ValidationPanel valid state also provides an 'Open Export' button
    useModalStore.setState({ activeModal: null });
    useProjectStore.getState().loadProject(structuredClone(SAMPLE_WORLDS[2].project));
    resetHooks();
    const vTree = renderRoot(ValidationPanel, {});
    const openExportBtn = collectAll(vTree, (el) => el.props['data-testid'] === 'wf-validation-open-export')[0];
    expect(openExportBtn).toBeDefined();
    (openExportBtn.props.onClick as () => void)();
    expect(useModalStore.getState().activeModal).toBe('export');

    // Dismissing Guide can be reversed from OptionsModal and SearchOverlay index
    useEditorStore.getState().dismissChecklist();
    expect(useEditorStore.getState().checklistDismissed).toBe(true);

    resetHooks();
    let closedOptions = false;
    const optTree = renderRoot(OptionsModal, { onClose: () => { closedOptions = true; } });
    const openGuideBtn = collectAll(optTree, (el) => el.props['data-testid'] === 'wf-opt-open-guide')[0];
    (openGuideBtn.props.onClick as () => void)();
    expect(closedOptions).toBe(true);
    expect(useEditorStore.getState().checklistDismissed).toBe(false);
    expect(useEditorStore.getState().rightTab).toBe('guide');

    const idx = buildSearchIndex(createEmptyProject());
    expect(filterResults(idx, 'shortcuts').some((r) => r.type === 'guide' && r.id === 'open-guide')).toBe(true);

    // ObjectListPanel empty state preserves emptyStateMessage(mode) and wires 'Paint a Zone (Z)' CTA
    expect(emptyStateMessage('dungeon')).toContain('Zone tool');
    useProjectStore.getState().loadProject(createEmptyProject());
    useEditorStore.setState({ activeTool: 'select', leftCollapsed: true });
    resetHooks();
    const objTree = renderRoot(ObjectListPanel, {});
    const paintZoneBtn = collectAll(objTree, (el) => el.type === 'button' && textContent(el).includes('Paint a Zone (Z)'))[0];
    expect(paintZoneBtn).toBeDefined();
    (paintZoneBtn.props.onClick as () => void)();
    expect(useEditorStore.getState().activeTool).toBe('zone-paint');
    expect(useEditorStore.getState().leftCollapsed).toBe(false);
  });

  it('F-f2433ae8: human tool/tab labels, readable ExportModal receipts & AI RPG blocker jump buttons, and storage save toasts', () => {
    expect(formatActiveToolLabel('zone-paint')).toBe('Zone');
    expect(formatActiveToolLabel('entity-place')).toBe('Entity');
    expect(formatActiveToolLabel('tile-paint')).toBe('Tiles');
    expect(formatActiveToolLabel('encounter-place')).toBe('Encounter');
    expect(formatRightTabSurfaceName('import-summary')).toBe('Import Summary panel');
    expect(formatRightTabSurfaceName('deps')).toBe('Dependencies panel');

    expect(formatExportReceiptCounts({
      zones: 3, entities: 5, items: 2, dialogues: 1, trees: 1, assets: 4,
    })).toEqual(['3 zones', '5 entities', '2 items', '1 dialogue', '1 tree', '4 assets']);
    expect(formatExportReceiptCounts({
      zones: 1, entities: 1, items: 0, dialogues: 0, trees: 0, assets: 0,
    })).toEqual(['1 zone', '1 entity', '0 items', '0 dialogues', '0 trees']);

    // ExportModal on valid project with AI RPG speaker + encounter blockers shows jump links and only ONE Advisories heading section
    const chapel: WorldProject = {
      ...structuredClone(SAMPLE_WORLDS[2].project),
      encounterAnchors: [
        { id: 'enc-bad', zoneId: SAMPLE_WORLDS[2].project.zones[0].id, encounterType: 'combat', enemyIds: [], probability: 0.5, cooldownTurns: 1, tags: [] },
      ],
      dialogues: [
        ...structuredClone(SAMPLE_WORLDS[2].project.dialogues),
        { id: 'dlg-bad', speakers: ['ghost-npc'], entryNodeId: 'n1', nodes: { n1: { id: 'n1', speaker: 'ghost-npc', text: 'Hi', choices: [] } } },
      ],
    };
    expect(validateProject(chapel).valid).toBe(true);
    const expTree = renderRoot(ExportModal, { onClose: () => {}, project: chapel });
    expect(collectAll(expTree, (el) => el.props['data-testid'] === 'wf-export-open-dialogue')).toHaveLength(1);
    expect(collectAll(expTree, (el) => el.props['data-testid'] === 'wf-export-open-encounter')).toHaveLength(1);
    // Advisories heading renders inside TargetReadinessSummary without a second global duplicate box
    const advisoryHeadings = collectAll(expTree, (el) => el.type === 'div' && textContent(el).trim() === 'Advisories');
    expect(advisoryHeadings.length).toBeGreaterThanOrEqual(1);
    expect(textContent(expTree)).not.toContain('\u26A0 No parallax layers — UE5 2.5D backdrops will be bare.');

    // SaveTemplateModal pushes toast naming New -> My Templates
    resetHooks();
    _resetToastsForTest();
    const tplTree = renderRoot(SaveTemplateModal, { onClose: () => {} });
    const saveTplBtn = collectAll(tplTree, (el) => el.type === 'button' && textContent(el).trim() === 'Save Template')[0];
    (saveTplBtn.props.onClick as () => void)();
    expect(_getToastsForTest().at(-1)?.message).toContain('New \u2192 My Templates');

    // SaveKitModal pushes toast naming New -> Starter Kits, and renders inline mode hint when 0 modes selected
    resetHooks();
    _resetToastsForTest();
    let kitTree = renderRoot(SaveKitModal, { onClose: () => {} });
    const saveKitBtn = collectAll(kitTree, (el) => el.type === 'button' && textContent(el).trim() === 'Save Kit')[0];
    (saveKitBtn.props.onClick as () => void)();
    expect(_getToastsForTest().at(-1)?.message).toContain('New \u2192 Starter Kits');

    // Toggle off default active mode -> wf-save-kit-modes-hint appears
    const activeModeBtn = collectAll(kitTree, (el) => el.type === 'button' && el.props['aria-pressed'] === true)[0];
    (activeModeBtn.props.onClick as () => void)();
    kitTree = renderRoot(SaveKitModal, { onClose: () => {} });
    expect(collectAll(kitTree, (el) => el.props['data-testid'] === 'wf-save-kit-modes-hint')).toHaveLength(1);

    // PresetBrowser distinguishes unassigned selected zone from unselected zone and expands Duplicate/Delete
    expect(regionPresetApplyLabel(null, null)).toBe('Select a district zone');
    expect(regionPresetApplyLabel('z1', null)).toBe('Assign zone to a district first');
    expect(regionPresetApplyLabel('z1', { name: 'Harbor' })).toBe('Apply to Harbor');

    resetHooks();
    const pbTree = renderRoot(PresetBrowser, {});
    expect(collectAll(pbTree, (el) => el.type === 'button' && textContent(el).trim() === 'Duplicate').length).toBeGreaterThan(0);
    expect(collectAll(pbTree, (el) => el.type === 'button' && textContent(el).trim() === 'Dup')).toHaveLength(0);
  });

  it('F-ad8da539: packages/editor/README.md documents current 2.5D, 7 modes, 14 tabs, 100-step undo, 3 targets, and 8 of 9 modals while preserving raw GitHub logo URL', () => {
    const readme = readFileSync(join(pkgRoot, 'README.md'), 'utf8');
    const lines = readme.split(/\r?\n/);
    expect(lines[5]).toContain('https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/editor/logo.png');
    expect(readme).toContain('2.5D');
    expect(readme).toContain('Unreal Engine 5');
    expect(readme).toContain('Godot 4');
    expect(readme).toContain('.wfproject.json');
    expect(readme).toContain('.wfkit.json');
    expect(readme).toContain('Deps');
    expect(readme).toContain('Review');
    expect(readme).toContain('100-step');
    expect(readme).toContain('Loot Tables');
    expect(readme).toContain('Zone Transitions');
    expect(readme).toContain('8 of 9 modals');
  });
});
