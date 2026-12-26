// wave-w15-editor-features.test.ts — Wave 15 Subwave 15B feature verification for:
// F-9d19f946, F-dd30045a, F-c4b79755, F-c77bd3e1, F-0eca65a5, F-54437a46.

import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { Fragment, type ReactElement, type ReactNode } from 'react';
import * as schema from '@world-forge/schema';
import type { WorldProject } from '@world-forge/schema';
import * as editorProjectBundle from '../projects/bundle.js';
import * as editorProjectIndex from '../projects/index.js';
import * as editorFileLoad from '../file-load.js';
import * as editorKitBundle from '../kits/bundle.js';
import { useProjectStore, createEmptyProject, normalizeProjectShape, MAX_MAP_GRID_DIM } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';
import { BUILTIN_KITS } from '../kits/built-ins.js';
import {
  resolveCanvasAssetDrop,
  commitCanvasAssetDrop,
  parseAssetDropPayload,
} from '../canvas-asset-drop.js';
import { toSafeImageSrc, MAX_SAFE_IMAGE_DATA_URL_BYTES } from '../ui/safe-css-url.js';
import { ScenePreview } from '../panels/ScenePreview.js';
import { SpawnProperties as RootSpawnProperties } from '../SpawnProperties.js';
import { SpawnProperties as PanelSpawnProperties } from '../panels/SpawnProperties.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { ToolPalette } from '../panels/ToolPalette.js';
import { DialoguePanel, createDialogueFromTemplate } from '../panels/DialoguePanel.js';
import { PresetBrowser, appendLayoutTemplateToProject, buildProjectFromLayoutTemplate } from '../panels/PresetBrowser.js';
import { EntityProperties } from '../panels/EntityProperties.js';
import { DIALOGUE_TEMPLATES } from '../templates/dialogue-templates.js';
import { LAYOUT_TEMPLATES } from '../templates/layout-templates.js';
import { getCommandById, runCommand } from '../command-registry.js';
import { productionExecuteStores } from '../panels/speed-panel-stores.js';

type ElementNode = ReactElement<Record<string, unknown>>;

function expandNode(node: ReactNode): ReactNode {
  if (node == null || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expandNode);
  const el = node as ElementNode;
  if (el.type === Fragment) {
    return expandNode(el.props.children as ReactNode);
  }
  if (typeof el.type === 'function') {
    const fn = el.type as (props: Record<string, unknown>) => ReactNode;
    return expandNode(fn(el.props));
  }
  if (el.props && 'children' in el.props) {
    return {
      ...el,
      props: {
        ...el.props,
        children: expandNode(el.props.children as ReactNode),
      },
    };
  }
  return el;
}

function renderComponent<P extends Record<string, unknown>>(
  Comp: (props: P) => ReactNode,
  props: P,
  preserveHooks = false,
): ReactNode {
  if (!preserveHooks) resetHooks();
  else hookIdx = 0;
  return expandNode(Comp(props));
}

function findElements(
  node: ReactNode,
  pred: (el: ElementNode) => boolean,
  acc: ElementNode[] = [],
): ElementNode[] {
  if (node == null || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, pred, acc);
    return acc;
  }
  const el = node as ElementNode;
  if (typeof el.type === 'string' && pred(el)) {
    acc.push(el);
  }
  if (el.props && 'children' in el.props) {
    findElements(el.props.children as ReactNode, pred, acc);
  }
  return acc;
}

function findByTestId(root: ReactNode, testId: string): ElementNode | undefined {
  return findElements(root, (el) => el.props['data-testid'] === testId)[0];
}

function makeRichProject(): WorldProject {
  const base = createEmptyProject('dungeon');
  return {
    ...base,
    id: 'w15-test-world',
    name: 'Wave 15 Test World',
    zones: [
      {
        id: 'z-hall',
        name: 'Entry Hall',
        description: 'Stone entrance',
        tags: ['entry'],
        gridX: 2,
        gridY: 2,
        gridWidth: 6,
        gridHeight: 6,
        neighbors: [],
        exits: [],
        light: 7,
        noise: 1,
        hazards: [],
        interactables: [],
      },
      {
        id: 'z-crypt',
        name: 'Crypt',
        description: 'Dark room',
        tags: ['crypt'],
        gridX: 12,
        gridY: 2,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: [],
        exits: [],
        light: 2,
        noise: 3,
        hazards: [],
        interactables: [],
      },
    ],
    entityPlacements: [
      {
        entityId: 'npc-warden',
        name: 'Warden',
        zoneId: 'z-hall',
        gridX: 4,
        gridY: 4,
        role: 'npc',
      },
    ],
    itemPlacements: [
      {
        itemId: 'item-lantern',
        name: 'Brass Lantern',
        zoneId: 'z-hall',
        gridX: 6,
        gridY: 3,
        hidden: false,
      },
    ],
    landmarks: [
      {
        id: 'lm-statue',
        name: 'Weathered Statue',
        zoneId: 'z-hall',
        description: 'A cracked stone bust',
        gridX: 3,
        gridY: 6,
        tags: [],
        interactionType: 'inspect',
      },
    ],
    spawnPoints: [
      {
        id: 'sp-start',
        zoneId: 'z-hall',
        gridX: 5,
        gridY: 5,
        isDefault: true,
      },
    ],
    assets: [
      { id: 'bg-hall', kind: 'background', label: 'Hall Backdrop', path: 'assets/hall.png', tags: [] },
      { id: 'ts-stone', kind: 'tileset', label: 'Stone Tiles', path: 'https://cdn.example.com/stone.webp', tags: [] },
      { id: 'port-warden', kind: 'portrait', label: 'Warden Portrait', path: 'data:image/png;base64,iVBORw0KGgo=', tags: [] },
      { id: 'spr-warden', kind: 'sprite', label: 'Warden Sprite', path: 'assets/warden-sprite.png', tags: [] },
      { id: 'ico-lantern', kind: 'icon', label: 'Lantern Icon', path: 'assets/lantern.png', tags: [] },
      { id: 'bg-evil', kind: 'background', label: 'Evil BG', path: 'javascript:alert(1)', tags: [] },
      { id: 'port-svg', kind: 'portrait', label: 'SVG Portrait', path: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', tags: [] },
    ],
  };
}

describe('F-9d19f946: @world-forge/schema wire-envelope adoption and backward-compat re-exports', () => {
  it('re-exports canonical ProjectBundle codecs and normalizer directly from @world-forge/schema', () => {
    expect(editorProjectBundle.serializeProject).toBe(schema.serializeProject);
    expect(editorProjectBundle.parseProjectBundle).toBe(schema.parseProjectBundle);
    expect(editorProjectBundle.prepareProjectImport).toBe(schema.prepareProjectImport);
    expect(editorProjectBundle.extractDependencies).toBe(schema.extractDependencies);
    expect(editorProjectBundle.projectFilename).toBe(schema.projectFilename);
    expect(editorProjectBundle.migrateBundle).toBe(schema.migrateBundle);
    expect(editorProjectBundle.PROJECT_BUNDLE_VERSION).toBe(schema.PROJECT_BUNDLE_VERSION);
    expect(editorProjectIndex.serializeProject).toBe(schema.serializeProject);
    expect(editorFileLoad.hasWorldProjectEvidence).toBe(schema.hasWorldProjectEvidence);
    expect(normalizeProjectShape).toBe(schema.normalizeProjectShape);
    expect(MAX_MAP_GRID_DIM).toBe(schema.MAX_MAP_GRID_DIM);
  });

  it('matches @world-forge/schema verbatim on bundle round-trips and foreign JSON rejection', () => {
    const chapel = SAMPLE_WORLDS[2].project;
    const bundle = editorProjectBundle.serializeProject(chapel, { name: 'Chapel Kit', source: 'built-in' });
    const schemaParsed = schema.parseProjectBundle(bundle);
    const editorParsed = editorProjectBundle.parseProjectBundle(bundle);
    expect(editorParsed).toEqual(schemaParsed);
    expect(editorParsed.ok).toBe(true);

    const foreignPayloads = [
      {},
      { name: 'my-app', scripts: { test: 'vitest' }, dependencies: { react: '^19.0.0' } },
      { compilerOptions: { strict: true, target: 'ES2022' } },
    ];
    for (const payload of foreignPayloads) {
      expect(editorFileLoad.hasWorldProjectEvidence(payload)).toBe(false);
      expect(editorFileLoad.classifyUploadedJsonEnvelope(payload)).toBe(
        schema.classifyWorldForgeEnvelope(payload).kind,
      );
      expect(editorFileLoad.classifyUploadedJsonEnvelope(payload)).toBe('unknown');
      expect(editorFileLoad.getLoadEnvelopeGuidanceError('unknown')).toBe(
        schema.getEnvelopeLoadGuidanceError('unknown'),
      );
    }
  });

  it('delegates kit bundle structural parsing to parseKitBundleCore while sanitizing SpeedPanel presets locally', () => {
    const kit = BUILTIN_KITS[0];
    const exported = editorKitBundle.serializeKit(kit);
    const rawWithBadPresets = {
      ...exported,
      speedPanelPresets: {
        pins: ['edit-props', 'nonexistent-command-id'],
        macros: [
          'not-a-macro',
          { id: 'm1', name: 'Valid Macro', steps: [{ actionId: 'duplicate' }, { actionId: 'nonexistent-step' }] },
        ],
      },
    };
    const parsed = editorKitBundle.parseKitBundle(rawWithBadPresets);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.speedPanelPresets?.pins).toEqual(['edit-props']);
      expect(parsed.bundle.speedPanelPresets?.macros).toHaveLength(1);
      expect(parsed.bundle.speedPanelPresets?.macros[0].steps).toEqual([{ actionId: 'duplicate' }]);
      expect(parsed.warnings.length).toBeGreaterThan(0);
    }
  });
});

describe('F-dd30045a & F-c4b79755: AssetPanel -> Canvas drag-and-drop binding', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(makeRichProject());
    useEditorStore.getState().clearSelection();
  });

  it('parses both JSON { id, kind } and plain string assetId payloads', () => {
    expect(parseAssetDropPayload(JSON.stringify({ id: 'bg-hall', kind: 'background' }))).toEqual({
      id: 'bg-hall',
      kind: 'background',
    });
    expect(parseAssetDropPayload('bg-hall')).toEqual({ id: 'bg-hall' });
    expect(parseAssetDropPayload('')).toBeNull();
    expect(parseAssetDropPayload('{bad json')).toBeNull();
  });

  it('binds background/tileset to zones, portrait/sprite to entities (and selected entity in zone), and icon to item/landmark atomically', () => {
    const viewport = { panX: 0, panY: 0, zoom: 1 };
    const tileSize = 32;

    // 1. background -> zone (logical world coords inside z-hall: grid 2..8 => world 64..256)
    let project = useProjectStore.getState().project;
    const bgRes = resolveCanvasAssetDrop(
      project, viewport, tileSize, 3.5 * tileSize, 3.5 * tileSize,
      JSON.stringify({ id: 'bg-hall', kind: 'background' }),
    );
    expect(bgRes.ok).toBe(true);
    if (bgRes.ok) {
      expect(bgRes.targetType).toBe('zone');
      expect(bgRes.targetId).toBe('z-hall');
      expect(bgRes.field).toBe('backgroundId');
      const undoBefore = useProjectStore.getState().getUndoCount();
      commitCanvasAssetDrop(bgRes, {
        ...useProjectStore.getState(),
        ...useEditorStore.getState(),
      });
      expect(useProjectStore.getState().project.zones[0].backgroundId).toBe('bg-hall');
      expect(useProjectStore.getState().getUndoCount()).toBe(undoBefore + 1);
      expect(useEditorStore.getState().selection.zones).toEqual(['z-hall']);
    }

    // 2. tileset -> zone (plain string assetId payload)
    project = useProjectStore.getState().project;
    const tsRes = resolveCanvasAssetDrop(project, viewport, tileSize, 3.5 * tileSize, 3.5 * tileSize, 'ts-stone');
    expect(tsRes.ok).toBe(true);
    if (tsRes.ok) {
      commitCanvasAssetDrop(tsRes, { ...useProjectStore.getState(), ...useEditorStore.getState() });
      expect(useProjectStore.getState().project.zones[0].tilesetId).toBe('ts-stone');
    }

    // 3. portrait -> direct hit on npc-warden at (4, 4)
    project = useProjectStore.getState().project;
    const portRes = resolveCanvasAssetDrop(project, viewport, tileSize, 4 * tileSize, 4 * tileSize, 'port-warden');
    expect(portRes.ok).toBe(true);
    if (portRes.ok) {
      expect(portRes.targetType).toBe('entity');
      expect(portRes.targetId).toBe('npc-warden');
      expect(portRes.field).toBe('portraitId');
      commitCanvasAssetDrop(portRes, { ...useProjectStore.getState(), ...useEditorStore.getState() });
      expect(useProjectStore.getState().project.entityPlacements[0].portraitId).toBe('port-warden');
      expect(useEditorStore.getState().selection.entities).toEqual(['npc-warden']);
    }

    // 4. sprite -> dropped elsewhere in z-hall while npc-warden is selected
    project = useProjectStore.getState().project;
    const sprRes = resolveCanvasAssetDrop(
      project, viewport, tileSize, 7 * tileSize, 7 * tileSize, 'spr-warden',
      { selectedEntityId: 'npc-warden' },
    );
    expect(sprRes.ok).toBe(true);
    if (sprRes.ok) {
      expect(sprRes.targetType).toBe('entity');
      expect(sprRes.targetId).toBe('npc-warden');
      expect(sprRes.field).toBe('spriteId');
      commitCanvasAssetDrop(sprRes, { ...useProjectStore.getState(), ...useEditorStore.getState() });
      expect(useProjectStore.getState().project.entityPlacements[0].spriteId).toBe('spr-warden');
    }

    // 5. icon -> hit item-lantern at (6, 3) and hit lm-statue at (3, 6)
    project = useProjectStore.getState().project;
    const itemRes = resolveCanvasAssetDrop(project, viewport, tileSize, 6 * tileSize, 3 * tileSize, 'ico-lantern');
    expect(itemRes.ok).toBe(true);
    if (itemRes.ok) {
      expect(itemRes.targetType).toBe('item');
      expect(itemRes.targetId).toBe('item-lantern');
      commitCanvasAssetDrop(itemRes, { ...useProjectStore.getState(), ...useEditorStore.getState() });
      expect(useProjectStore.getState().project.itemPlacements[0].iconId).toBe('ico-lantern');
    }

    project = useProjectStore.getState().project;
    const lmRes = resolveCanvasAssetDrop(project, viewport, tileSize, 3 * tileSize, 6 * tileSize, 'ico-lantern');
    expect(lmRes.ok).toBe(true);
    if (lmRes.ok) {
      expect(lmRes.targetType).toBe('landmark');
      expect(lmRes.targetId).toBe('lm-statue');
      commitCanvasAssetDrop(lmRes, { ...useProjectStore.getState(), ...useEditorStore.getState() });
      expect(useProjectStore.getState().project.landmarks[0].iconId).toBe('ico-lantern');
    }

    // 6. Empty canvas margin -> clean no-op
    const revBefore = useProjectStore.getState().revision;
    const emptyRes = resolveCanvasAssetDrop(project, viewport, tileSize, 30 * tileSize, 30 * tileSize, 'bg-hall');
    expect(emptyRes.ok).toBe(false);
    expect(useProjectStore.getState().revision).toBe(revBefore);
  });
});

describe('F-c77bd3e1: ScenePreview live safe imagery and broken/blocked fallbacks', () => {
  it('toSafeImageSrc allows safe schemes and rejects dangerous schemes and oversized data URLs', () => {
    expect(toSafeImageSrc('assets/hall.png')).toBe('assets/hall.png');
    expect(toSafeImageSrc('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
    expect(toSafeImageSrc('http://localhost:8080/b.png')).toBe('http://localhost:8080/b.png');
    expect(toSafeImageSrc('blob:https://example.com/1234')).toBe('blob:https://example.com/1234');
    expect(toSafeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(toSafeImageSrc('data:image/jpeg;base64,/9j/4AAQ')).toBe('data:image/jpeg;base64,/9j/4AAQ');
    expect(toSafeImageSrc('data:image/gif;base64,R0lGODlh')).toBe('data:image/gif;base64,R0lGODlh');
    expect(toSafeImageSrc('data:image/webp;base64,UklGRh4=')).toBe('data:image/webp;base64,UklGRh4=');

    expect(toSafeImageSrc('javascript:alert(1)')).toBeNull();
    expect(toSafeImageSrc('vbscript:msgbox(1)')).toBeNull();
    expect(toSafeImageSrc('file:///etc/passwd')).toBeNull();
    expect(toSafeImageSrc('//evil.example/x.png')).toBeNull();
    expect(toSafeImageSrc('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull();
    expect(toSafeImageSrc('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
    expect(toSafeImageSrc('assets/x.png\nbackground:red')).toBeNull();
    expect(toSafeImageSrc(`data:image/png;base64,${'A'.repeat(MAX_SAFE_IMAGE_DATA_URL_BYTES)}`)).toBeNull();
  });

  it('renders real <img> thumbnails, blocked URL badges, and switches to broken badge on onError', () => {
    const proj = makeRichProject();
    proj.zones[0].backgroundId = 'bg-hall';
    proj.zones[0].tilesetId = 'ts-stone';
    proj.entityPlacements[0].portraitId = 'port-warden';
    proj.entityPlacements[0].spriteId = 'port-svg';
    useProjectStore.getState().loadProject(proj);

    const tree1 = renderComponent(ScenePreview, { zoneId: 'z-hall' });
    const imgs = findElements(tree1, (el) => el.type === 'img' && el.props['data-testid'] === 'wf-scene-preview-img');
    expect(imgs.map((el) => el.props['data-asset-id'])).toEqual(['bg-hall', 'ts-stone', 'port-warden']);
    const blocked = findElements(tree1, (el) => el.props['data-testid'] === 'wf-scene-preview-broken');
    expect(blocked).toHaveLength(1);
    expect(blocked[0].props['data-reason']).toBe('blocked');

    // Trigger onError on the background <img> and re-render with preserved hook state
    (imgs[0].props.onError as () => void)();
    const tree2 = renderComponent(ScenePreview, { zoneId: 'z-hall' }, true);
    const brokenAfter = findElements(tree2, (el) => el.props['data-testid'] === 'wf-scene-preview-broken');
    expect(brokenAfter.some((el) => el.props['data-reason'] === 'load-error')).toBe(true);
  });
});

describe('F-0eca65a5: Pointer-free keyboard geometry authoring', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(makeRichProject());
    useEditorStore.getState().clearSelection();
  });

  it('consolidates root and panel SpawnProperties into one identical canonical component', () => {
    expect(RootSpawnProperties).toBe(PanelSpawnProperties);
  });

  it('exposes editable numeric inputs in ZoneProperties and SpawnProperties with clamping and single-step undo', () => {
    useEditorStore.getState().selectZone('z-hall', false);
    const zoneTree = renderComponent(ZoneProperties, {});
    const gxInput = findByTestId(zoneTree, 'wf-zone-grid-x')!;
    const gyInput = findByTestId(zoneTree, 'wf-zone-grid-y')!;
    const gwInput = findByTestId(zoneTree, 'wf-zone-grid-width')!;
    const ghInput = findByTestId(zoneTree, 'wf-zone-grid-height')!;
    expect(gxInput.props['aria-label']).toBe('Zone Grid X');
    expect(gyInput.props['aria-label']).toBe('Zone Grid Y');
    expect(gwInput.props['aria-label']).toBe('Zone Grid Width');
    expect(ghInput.props['aria-label']).toBe('Zone Grid Height');

    (gxInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '10' } });
    (gwInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '0' } }); // clamped to 1
    (ghInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '999999' } }); // clamped to MAX_MAP_GRID_DIM
    const updatedZone = useProjectStore.getState().project.zones[0];
    expect(updatedZone.gridX).toBe(10);
    expect(updatedZone.gridWidth).toBe(1);
    expect(updatedZone.gridHeight).toBe(MAX_MAP_GRID_DIM);

    // Undo restores previous step cleanly
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project.zones[0].gridHeight).toBe(6);

    // SpawnProperties numeric X / Y editing
    useEditorStore.getState().selectSpawn('sp-start', false);
    const spawnTree = renderComponent(RootSpawnProperties, {});
    const spX = findByTestId(spawnTree, 'wf-spawn-grid-x')!;
    const spY = findByTestId(spawnTree, 'wf-spawn-grid-y')!;
    expect(spX.props['aria-label']).toBe('Spawn Grid X');
    expect(spY.props['aria-label']).toBe('Spawn Grid Y');
    (spX.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '7' } });
    (spY.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '8' } });
    expect(useProjectStore.getState().project.spawnPoints[0].gridX).toBe(7);
    expect(useProjectStore.getState().project.spawnPoints[0].gridY).toBe(8);
  });

  it('registers create-zone and create-spawn commands and mounts accessible ToolPalette buttons', () => {
    expect(getCommandById('create-zone')).toBeDefined();
    expect(getCommandById('create-spawn')).toBeDefined();

    const paletteTree = renderComponent(ToolPalette, {});
    const createZoneBtn = findByTestId(paletteTree, 'wf-create-zone-btn')!;
    const createSpawnBtn = findByTestId(paletteTree, 'wf-create-spawn-btn')!;
    expect(createZoneBtn).toBeDefined();
    expect(createSpawnBtn).toBeDefined();

    const initialZones = useProjectStore.getState().project.zones.length;
    const zRes = runCommand('create-zone', { stores: productionExecuteStores() });
    expect(zRes.executed).toBe(true);
    const zonesAfter = useProjectStore.getState().project.zones;
    expect(zonesAfter.length).toBe(initialZones + 1);
    const createdZone = zonesAfter[zonesAfter.length - 1];
    expect(useEditorStore.getState().selection.zones).toEqual([createdZone.id]);
    expect(useEditorStore.getState().rightTab).toBe('map');

    // Non-overlapping guarantee against existing zones
    for (const prev of zonesAfter.slice(0, initialZones)) {
      const overlaps =
        createdZone.gridX < prev.gridX + prev.gridWidth &&
        createdZone.gridX + createdZone.gridWidth > prev.gridX &&
        createdZone.gridY < prev.gridY + prev.gridHeight &&
        createdZone.gridY + createdZone.gridHeight > prev.gridY;
      expect(overlaps).toBe(false);
    }

    const initialSpawns = useProjectStore.getState().project.spawnPoints.length;
    const sRes = runCommand('create-spawn', {
      stores: productionExecuteStores(),
      selection: useEditorStore.getState().selection,
    });
    expect(sRes.executed).toBe(true);
    const spawnsAfter = useProjectStore.getState().project.spawnPoints;
    expect(spawnsAfter.length).toBe(initialSpawns + 1);
    const createdSpawn = spawnsAfter[spawnsAfter.length - 1];
    expect(createdSpawn.zoneId).toBe(createdZone.id);
    expect(useEditorStore.getState().selection.spawns).toEqual([createdSpawn.id]);
  });
});

describe('F-54437a46: Mount DIALOGUE_TEMPLATES, LAYOUT_TEMPLATES, and batchPlaceEntities', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(makeRichProject());
    useEditorStore.getState().clearSelection();
  });

  it('mounts DIALOGUE_TEMPLATES in DialoguePanel and deduplicates repeated template IDs', () => {
    const emptyTree = renderComponent(DialoguePanel, {});
    for (const tpl of DIALOGUE_TEMPLATES) {
      expect(findByTestId(emptyTree, `wf-dialogue-template-chip-${tpl.id}`)).toBeDefined();
    }

    // Click first template chip to create dialogue
    const chip = findByTestId(emptyTree, 'wf-dialogue-template-chip-merchant')!;
    (chip.props.onClick as () => void)();
    expect(useProjectStore.getState().project.dialogues).toHaveLength(1);

    // Populated panel mounts selector + button
    const populatedTree = renderComponent(DialoguePanel, {});
    expect(findByTestId(populatedTree, 'wf-dialogue-template-select')).toBeDefined();
    expect(findByTestId(populatedTree, 'wf-dialogue-template-add-btn')).toBeDefined();

    // Explicit deduplication check when identical ID already exists
    const first = createDialogueFromTemplate('greeting', [])!;
    const second = createDialogueFromTemplate('greeting', [first.id])!;
    expect(second.id).not.toBe(first.id);
  });

  it('mounts LAYOUT_TEMPLATES in PresetBrowser Layouts tab with collision-free append and new-map builder', () => {
    const tree = renderComponent(PresetBrowser, {});
    const layoutTab = findElements(tree, (el) => el.props.id === 'wf-preset-tab-layout')[0];
    expect(layoutTab).toBeDefined();
    (layoutTab.props.onClick as () => void)();
    const layoutTree = renderComponent(PresetBrowser, {}, true);
    for (const tpl of LAYOUT_TEMPLATES) {
      expect(findByTestId(layoutTree, `wf-layout-template-${tpl.id}`)).toBeDefined();
    }

    // Pure append offsets past existing zones with collision-free IDs
    const before = useProjectStore.getState().project;
    const { project: appended, addedZoneIds } = appendLayoutTemplateToProject(before, LAYOUT_TEMPLATES[0]);
    expect(addedZoneIds.length).toBeGreaterThanOrEqual(4);
    expect(appended.zones.length).toBe(before.zones.length + addedZoneIds.length);
    const maxOldRight = Math.max(...before.zones.map((z) => z.gridX + z.gridWidth));
    for (const zid of addedZoneIds) {
      const z = appended.zones.find((item) => item.id === zid)!;
      expect(z.gridX).toBeGreaterThanOrEqual(maxOldRight + 2);
    }

    // Appending the same template a second time deduplicates all IDs
    const { project: appendedTwice, addedZoneIds: secondIds } = appendLayoutTemplateToProject(appended, LAYOUT_TEMPLATES[0]);
    const uniqueZoneIds = new Set(appendedTwice.zones.map((z) => z.id));
    expect(uniqueZoneIds.size).toBe(appendedTwice.zones.length);
    expect(secondIds.every((id) => !addedZoneIds.includes(id))).toBe(true);

    // Standalone new-map builder produces valid WorldProject
    const standalone = buildProjectFromLayoutTemplate(LAYOUT_TEMPLATES[3]);
    expect(standalone.mode).toBe('district');
    expect(standalone.zones.length).toBeGreaterThan(0);
  });

  it('mounts batchPlaceEntities in EntityProperties and clamps coordinates inside small zones', () => {
    // Add a tiny 1x2 zone to verify clamping
    const proj = makeRichProject();
    proj.zones.push({
      id: 'z-tiny',
      name: 'Tiny Alcove',
      description: '',
      tags: [],
      gridX: 20,
      gridY: 10,
      gridWidth: 1,
      gridHeight: 2,
      neighbors: [],
      exits: [],
      light: 3,
      noise: 0,
      hazards: [],
      interactables: [],
    });
    useProjectStore.getState().loadProject(proj);
    useEditorStore.getState().setTool('entity-place');

    const tree = renderComponent(EntityProperties, {});
    expect(findByTestId(tree, 'wf-batch-place-section')).toBeDefined();
    expect(findByTestId(tree, 'wf-batch-place-submit')).toBeDefined();

    for (const pattern of ['grid', 'random', 'circle'] as const) {
      useProjectStore.getState().batchPlaceEntities({
        zoneId: 'z-tiny',
        role: 'enemy',
        count: 6,
        pattern,
        spacing: 3,
      });
    }
    const tinyEntities = useProjectStore.getState().project.entityPlacements.filter((e) => e.zoneId === 'z-tiny');
    expect(tinyEntities).toHaveLength(18);
    for (const ep of tinyEntities) {
      expect(ep.gridX).toBeGreaterThanOrEqual(20);
      expect(ep.gridX).toBeLessThanOrEqual(20);
      expect(ep.gridY).toBeGreaterThanOrEqual(10);
      expect(ep.gridY).toBeLessThanOrEqual(11);
    }
  });
});
