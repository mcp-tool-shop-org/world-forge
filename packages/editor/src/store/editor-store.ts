// editor-store.ts — editor UI state

import { create } from 'zustand';
import type { FidelityReport, ImportFormat } from '@world-forge/export-ai-rpg';
import type {
  WorldProject, Zone, EntityPlacement, Landmark, SpawnPoint, EncounterAnchor, ZoneConnection, ConnectionKind,
  ItemPlacement, PropPlacement, MarketNode, CraftingStation, Building, Hub, Stronghold, PressureHotspot,
  AssetKind,
} from '@world-forge/schema';
import { DEFAULT_VIEWPORT, sanitizeViewport } from '../viewport.js';
import type { ViewportState } from '../viewport.js';
import { encodeTileHitId, type HitResult } from '../hit-testing.js';
import { collectZoneAttached } from '../zone-attached.js';
import { getTabSessionId, safePersistLocalStorage } from '../storage-safety.js';

const LEGACY_HIDDEN_IDS_KEY = 'wf-hidden-ids';
const SINGLE_KEY_SHORTCUTS_KEY = 'wf-single-key-shortcuts';

function loadSingleKeyShortcutsEnabled(): boolean {
  try {
    return localStorage.getItem(SINGLE_KEY_SHORTCUTS_KEY) !== 'false';
  } catch {
    return true;
  }
}

function hiddenIdsStorageKey(): string {
  return `${LEGACY_HIDDEN_IDS_KEY}:${getTabSessionId()}`;
}

/** F-69488484: clamp rightTab against the currently rendered tab IDs. */
export function reconcileRightTab(tab: RightTab, availableTabs: readonly RightTab[]): RightTab {
  return availableTabs.includes(tab) ? tab : 'map';
}

/** F-ffc2131f: parse `wf-hidden-ids` strictly as an array of strings (never split a JSON string into char IDs). */
export function parseStoredHiddenIds(raw: string | null): Set<string> {
  if (!raw) return new Set<string>();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set<string>(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set<string>();
  }
}
/** Deep-cloned selection data for clipboard operations. */
export interface ClipboardData {
  zones: Zone[];
  entities: EntityPlacement[];
  landmarks: Landmark[];
  spawns: SpawnPoint[];
  encounters: EncounterAnchor[];
  /**
   * Connections whose both ends were co-selected at copy time.
   * Optional so older clipboards / tests that omit it still paste.
   */
  connections?: ZoneConnection[];
  /**
   * F-00a578f0: zoneId-bearing collections cloned when their parent zone is
   * in the copy batch. Optional so older clipboards still paste.
   */
  itemPlacements?: ItemPlacement[];
  propPlacements?: PropPlacement[];
  marketNodes?: MarketNode[];
  craftingStations?: CraftingStation[];
  buildings?: Building[];
  hubs?: Hub[];
  strongholds?: Stronghold[];
  pressureHotspots?: PressureHotspot[];
}

export type EditorTool = 'select' | 'zone-paint' | 'connection' | 'entity-place' | 'landmark' | 'spawn' | 'encounter-place' | 'tile-paint' | 'prop-place' | 'item-place';
export type RightTab = 'map' | 'player' | 'builds' | 'trees' | 'dialogue' | 'assets' | 'issues' | 'deps' | 'review' | 'guide' | 'import-summary' | 'diff' | 'objects' | 'presets';
export type BuildsSubTab = 'config' | 'archetypes' | 'backgrounds' | 'traits' | 'disciplines' | 'combos';

/** Transient focus target set by validation click. Panels read and clear it. */
export interface FocusTarget {
  domain: string;
  subPath?: string;
  timestamp: number;
}

/** Multi-select state with typed ID arrays */
export interface SelectionSet {
  zones: string[];
  entities: string[];
  landmarks: string[];
  spawns: string[];
  encounters: string[];
  /** Optional so older literals / tests still type-check. */
  items?: string[];
  markets?: string[];
  stations?: string[];
  buildings?: string[];
  hubs?: string[];
  strongholds?: string[];
  props?: string[];
  tiles?: string[];
}

export type SelectionKind =
  | 'zone' | 'entity' | 'landmark' | 'spawn' | 'encounter'
  | 'item' | 'market' | 'station' | 'building' | 'hub' | 'stronghold' | 'prop' | 'tile';

export const SELECTION_KIND_KEY: Record<SelectionKind, keyof SelectionSet> = {
  zone: 'zones',
  entity: 'entities',
  landmark: 'landmarks',
  spawn: 'spawns',
  encounter: 'encounters',
  item: 'items',
  market: 'markets',
  station: 'stations',
  building: 'buildings',
  hub: 'hubs',
  stronghold: 'strongholds',
  prop: 'props',
  tile: 'tiles',
};

export function emptySelection(): SelectionSet {
  return {
    zones: [], entities: [], landmarks: [], spawns: [], encounters: [],
    items: [], markets: [], stations: [], buildings: [], hubs: [], strongholds: [],
    props: [],
    tiles: [],
  };
}

const EMPTY_SELECTION: SelectionSet = emptySelection();

function idsOf(sel: SelectionSet, key: keyof SelectionSet): string[] {
  return sel[key] ?? [];
}

// --- Pure selection helpers (exported for tests & panels) ---

/** Returns the single selected zone ID, or null if 0 or 2+ zones selected */
export function getSelectedZoneId(sel: SelectionSet): string | null {
  return sel.zones.length === 1 ? sel.zones[0] : null;
}

/** Total count of all selected objects */
export function getSelectionCount(sel: SelectionSet): number {
  return sel.zones.length + sel.entities.length + sel.landmarks.length + sel.spawns.length + sel.encounters.length
    + idsOf(sel, 'items').length + idsOf(sel, 'markets').length + idsOf(sel, 'stations').length
    + idsOf(sel, 'buildings').length + idsOf(sel, 'hubs').length + idsOf(sel, 'strongholds').length
    + idsOf(sel, 'props').length + idsOf(sel, 'tiles').length;
}

/** Check if a specific object is in the selection */
export function isSelected(sel: SelectionSet, type: SelectionKind, id: string): boolean {
  return idsOf(sel, SELECTION_KIND_KEY[type]).includes(id);
}

/** Filter a SelectionSet down to IDs that still exist in `project`. */
export function pruneSelectionForProject(
  sel: SelectionSet,
  project: WorldProject,
): { selection: SelectionSet; changed: boolean } {
  const zoneIds = new Set(project.zones.map((z) => z.id));
  const entityIds = new Set(project.entityPlacements.map((e) => e.entityId));
  const landmarkIds = new Set(project.landmarks.map((l) => l.id));
  const spawnIds = new Set(project.spawnPoints.map((s) => s.id));
  const encounterIds = new Set(project.encounterAnchors.map((e) => e.id));
  const itemIds = new Set((project.itemPlacements ?? []).map((i) => i.itemId));
  const marketIds = new Set((project.marketNodes ?? []).map((m) => m.id));
  const stationIds = new Set((project.craftingStations ?? []).map((c) => c.id));
  const buildingIds = new Set((project.buildings ?? []).map((b) => b.id));
  const hubIds = new Set((project.hubs ?? []).map((h) => h.id));
  const strongholdIds = new Set((project.strongholds ?? []).map((s) => s.id));
  const propIds = new Set((project.propPlacements ?? []).map((p) => p.id));

  let tileIds: Set<string> | null = null;
  if (idsOf(sel, 'tiles').length > 0) {
    tileIds = new Set<string>();
    for (const layer of project.tileLayers ?? []) {
      for (const t of layer.tiles ?? []) {
        if (t.id) tileIds.add(t.id);
        tileIds.add(encodeTileHitId(layer.id, t.gridX, t.gridY));
      }
    }
  }

  let changed = false;
  const filterIds = (arr: string[] | undefined, valid: Set<string>): string[] => {
    const src = arr ?? [];
    if (src.length === 0) return src;
    const next = src.filter((id) => valid.has(id));
    if (next.length !== src.length) changed = true;
    return next;
  };

  const next: SelectionSet = {
    zones: filterIds(sel.zones, zoneIds),
    entities: filterIds(sel.entities, entityIds),
    landmarks: filterIds(sel.landmarks, landmarkIds),
    spawns: filterIds(sel.spawns, spawnIds),
    encounters: filterIds(sel.encounters, encounterIds),
    items: filterIds(sel.items, itemIds),
    markets: filterIds(sel.markets, marketIds),
    stations: filterIds(sel.stations, stationIds),
    buildings: filterIds(sel.buildings, buildingIds),
    hubs: filterIds(sel.hubs, hubIds),
    strongholds: filterIds(sel.strongholds, strongholdIds),
    props: filterIds(sel.props, propIds),
    tiles: tileIds ? filterIds(sel.tiles, tileIds) : (sel.tiles ?? []),
  };

  return changed ? { selection: next, changed: true } : { selection: sel, changed: false };
}

/** Returns the selected connection, or null if none */
export function getSelectedConnection(state: { selectedConnection: { from: string; to: string } | null }): { from: string; to: string } | null {
  return state.selectedConnection;
}

function toggleInArray(arr: string[], id: string): string[] {
  return arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];
}

interface EditorState {
  activeTool: EditorTool;
  leftCollapsed: boolean;
  rightTab: RightTab;
  rightCollapsed: boolean;
  buildsSubTab: BuildsSubTab;
  focusTarget: FocusTarget | null;
  gridSnap: boolean;
  snapToObjects: boolean;
  showGrid: boolean;
  showConnections: boolean;
  showEntities: boolean;
  showLandmarks: boolean;
  showSpawns: boolean;
  /** F-5515c044: town markers (markets, stations, buildings, hubs, strongholds). */
  showTown: boolean;
  showBackgrounds: boolean;
  showTiles: boolean;
  showProps: boolean;
  showAmbient: boolean;
  showMinimap: boolean;
  /** ED-FT-003: toggle elevation visualization overlay on the canvas. */
  showElevation: boolean;
  viewport: ViewportState;
  selection: SelectionSet;
  hoveredZoneId: string | null;
  selectedConnection: { from: string; to: string } | null;
  connectionStart: string | null;
  /** F-04f58b32: kind used when the connection rubber-band finalizes. */
  pendingConnectionKind: ConnectionKind | null;
  checklistDismissed: boolean;
  hasExported: boolean;
  activeKitId: string | null;

  // Import fidelity tracking
  importFidelity: FidelityReport | null;
  importSourceFormat: ImportFormat | null;
  importSnapshot: WorldProject | null;
  projectBundleSource: 'local' | 'imported' | null;
  setProjectBundleSource: (source: 'local' | 'imported' | null) => void;

  setTool: (tool: EditorTool) => void;
  setLeftCollapsed: (collapsed: boolean) => void;
  setRightTab: (tab: RightTab) => void;
  setRightCollapsed: (collapsed: boolean) => void;
  setBuildsSubTab: (tab: BuildsSubTab) => void;
  setFocusTarget: (target: FocusTarget | null) => void;
  setSelection: (sel: SelectionSet) => void;
  clearSelection: () => void;
  /** Prune deleted object IDs from selection, selectedConnection, hover, and connectionStart after undo/redo. */
  reconcileWithProject: (project: WorldProject) => void;
  selectZone: (id: string, additive: boolean) => void;
  selectEntity: (id: string, additive: boolean) => void;
  selectLandmark: (id: string, additive: boolean) => void;
  selectSpawn: (id: string, additive: boolean) => void;
  selectEncounter: (id: string, additive: boolean) => void;
  /** F-df71e70a / F-5515c044: select items and town markers. */
  selectKind: (type: SelectionKind, id: string, additive: boolean) => void;
  selectAll: (set: SelectionSet, additive: boolean) => void;
  /** Backward compat: set single zone selection (used by validation/export navigation) */
  setSelectedZone: (id: string | null) => void;
  selectConnection: (from: string, to: string) => void;
  setHoveredZone: (id: string | null) => void;
  setConnectionStart: (id: string | null) => void;
  setPendingConnectionKind: (kind: ConnectionKind | null) => void;
  toggleSnapToObjects: () => void;
  toggleGrid: () => void;
  toggleConnections: () => void;
  toggleEntities: () => void;
  toggleLandmarks: () => void;
  toggleSpawns: () => void;
  toggleTown: () => void;
  toggleBackgrounds: () => void;
  toggleTiles: () => void;
  toggleProps: () => void;
  toggleAmbient: () => void;
  toggleMinimap: () => void;
  toggleElevation: () => void;
  setViewport: (vp: Partial<ViewportState>) => void;
  resetViewport: () => void;
  dismissChecklist: () => void;
  showGuide: () => void;
  markExported: () => void;
  resetChecklist: () => void;
  setActiveKitId: (id: string | null) => void;
  setImportFidelity: (report: FidelityReport, format: ImportFormat) => void;
  clearImportFidelity: () => void;
  setImportSnapshot: (project: WorldProject) => void;
  showSearch: boolean;
  setShowSearch: (show: boolean) => void;

  // Clipboard
  clipboard: ClipboardData | null;
  copySelection: (project: WorldProject) => void;
  getClipboard: () => ClipboardData | null;

  // Per-object visibility (FT-009)
  hiddenIds: Set<string>;
  toggleHidden: (id: string) => void;
  isHidden: (id: string) => boolean;
  showAll: () => void;
  hideSelected: () => void;
  /** F-17014243: drop per-object hidden ids (memory + localStorage). Called on load/new. */
  clearHiddenIds: () => void;

  /** F-2a538feb: non-crashing user-visible warning when localStorage persistence fails. */
  storageWarning: string | null;
  setStorageWarning: (warning: string | null) => void;
  clearStorageWarning: () => void;

  /**
   * F-4573e19d: central workspace-boundary reset invoked on loadProject() and
   * newProject() so stale tool/tile/prop/kit/speed-panel/import/selection state
   * never bleeds across projects.
   */
  resetWorkspaceForProjectSwitch: (options?: {
    isEmptyProject?: boolean;
    sameProjectSurvivingZoneIds?: ReadonlySet<string>;
  }) => void;

  // Performance stats overlay (FT-010)
  showPerfStats: boolean;
  togglePerfStats: () => void;

  // INF-FT-003: Renderer diagnostics overlay toggle.
  showRendererDiagnostics: boolean;
  toggleRendererDiagnostics: () => void;

  // WCAG 2.2 SC 2.1.4: allow turning off character-only shortcuts for speech input.
  singleKeyShortcutsEnabled: boolean;
  setSingleKeyShortcutsEnabled: (enabled: boolean) => void;

  // B-2: tile painting — active tileset/tile/layer selection + erase mode.
  activeTilesetId: string | null;
  activeTileId: string | null;
  activeTileLayerId: string | null;
  tileEraseMode: boolean;
  setActiveTileset: (id: string | null) => void;
  setActiveTile: (id: string | null) => void;
  setActiveTileLayer: (id: string | null) => void;
  toggleTileEraseMode: () => void;

  // Interiors: active prop definition for the prop-place tool.
  activePropId: string | null;
  setActiveProp: (id: string | null) => void;

  // F-dd30045a: active asset being dragged from AssetPanel onto Canvas (available during dragover).
  draggingAsset: { id: string; kind: AssetKind } | null;
  setDraggingAsset: (asset: { id: string; kind: AssetKind } | null) => void;

  // Speed panel (double-right-click command palette)
  showSpeedPanel: boolean;
  speedPanelPosition: { x: number; y: number } | null;
  speedPanelContext: HitResult | null;
  speedPanelHits: HitResult[];
  speedPanelEditMode: boolean;
  speedPanelPick: SpeedPanelPickSession | null;
  lastPanelAction: LastPanelAction | null;
  recentPanelActions: SessionActionLogEntry[];
  openSpeedPanel: (x: number, y: number, context: HitResult | null, hits?: HitResult[]) => void;
  setSpeedPanelContext: (context: HitResult | null) => void;
  closeSpeedPanel: () => void;
  toggleSpeedPanelEditMode: () => void;
  setSpeedPanelPick: (pick: SpeedPanelPickSession | null) => void;
  clearSpeedPanelPick: () => void;
  setLastPanelAction: (action: LastPanelAction | null) => void;
  recordSessionAction: (entry: Omit<SessionActionLogEntry, 'id'>) => void;
  clearRecentPanelActions: () => void;
}

export type SpeedPanelPickMode = 'connect' | 'merge';

export interface SpeedPanelPickSession {
  commandId: string;
  mode: SpeedPanelPickMode;
  sourceZoneId: string;
  pickedZoneIds: string[];
  connectionKind?: ConnectionKind;
  cursorSX: number;
  cursorSY: number;
  hoveredZoneId: string | null;
  invalidReason: string | null;
  previousTool: EditorTool;
}

export type LastPanelActionParams =
  | { kind: 'assign-district'; districtId: string }
  | { kind: 'apply-region-preset'; presetId: string; applyMode: 'merge' | 'overwrite' }
  | { kind: 'apply-encounter-preset'; presetId: string }
  | { kind: 'place-encounter'; encounterType: string }
  | { kind: 'set-elevation'; elevation: number | undefined };

export interface LastPanelAction {
  commandId: string;
  label: string;
  timestamp: number;
  params?: LastPanelActionParams;
}

export const MAX_RECENT_PANEL_ACTIONS = 8;

export interface SessionActionLogEntry {
  id: string;
  commandId: string;
  label: string;
  timestamp: number;
  args?: LastPanelActionParams;
}

const PARAM_KINDS_BY_COMMAND: Readonly<Record<string, readonly LastPanelActionParams['kind'][]>> = {
  'assign-district': ['assign-district'],
  'apply-preset': ['apply-region-preset', 'apply-encounter-preset'],
  'place-encounter': ['place-encounter'],
  'set-elevation': ['set-elevation'],
};

const ARGLESS_REPLAYABLE_COMMANDS = new Set([
  'fit-content',
  'edit-props',
  'delete',
  'duplicate',
  'swap-direction',
  'open-review',
  'export-summary',
]);

let _sessionActionCounter = 0;

/**
 * Validate whether an action entry can be deterministically replayed from `(commandId, args)`
 * without interactive pointer picking or label parsing.
 */
export function isReplayableSessionAction(
  commandId: string,
  args?: LastPanelActionParams,
): boolean {
  if (args) {
    const allowed = PARAM_KINDS_BY_COMMAND[commandId];
    return Boolean(allowed && allowed.includes(args.kind));
  }
  return ARGLESS_REPLAYABLE_COMMANDS.has(commandId);
}

/**
 * ED-A-005: one-time warning flag for hidden-ids persistence failures. We
 * surface the first failure to the console so the user has a breadcrumb, then
 * fall silent so a broken localStorage doesn't flood the log on every toggle.
 */
let _warnedHiddenWrite = false;

export const useEditorStore = create<EditorState>((set, get) => ({
  activeTool: 'select',
  leftCollapsed: false,
  rightTab: 'map',
  rightCollapsed: false,
  buildsSubTab: 'config',
  focusTarget: null,
  gridSnap: true,
  snapToObjects: true,
  showGrid: true,
  showConnections: true,
  showEntities: true,
  showLandmarks: true,
  showSpawns: true,
  showTown: true,
  showBackgrounds: true,
  showTiles: true,
  showProps: true,
  showAmbient: true,
  showMinimap: true,
  // ED-FT-003: Rehydrate from localStorage. If unset, default on — Wave 2 ships
  // mostly to the modes that care about elevation (space, wilderness); other
  // modes can flip it off manually. Any read failure falls back to true.
  showElevation: (() => {
    try {
      const raw = localStorage.getItem('wf-show-elevation');
      if (raw == null) return true;
      return raw === 'true';
    } catch { return true; }
  })(),
  viewport: { panX: 0, panY: 0, zoom: 1 },
  selection: { ...EMPTY_SELECTION },
  hoveredZoneId: null,
  selectedConnection: null,
  connectionStart: null,
  pendingConnectionKind: null,
  checklistDismissed: false,
  hasExported: false,
  activeKitId: null,
  importFidelity: null,
  importSourceFormat: null,
  importSnapshot: null,
  projectBundleSource: null,

  setTool: (tool) => set((s) => ({
    activeTool: tool,
    connectionStart: null,
    pendingConnectionKind: tool === 'connection' ? s.pendingConnectionKind : null,
  })),
  setLeftCollapsed: (collapsed) => set({ leftCollapsed: collapsed }),
  setRightTab: (tab) => set({ rightTab: tab }),
  setRightCollapsed: (collapsed) => set({ rightCollapsed: collapsed }),
  setBuildsSubTab: (tab) => set({ buildsSubTab: tab }),
  setFocusTarget: (target) => set({ focusTarget: target }),

  // Selection actions (all clear selectedConnection for mutual exclusion)
  setSelection: (sel) => set({ selection: sel, selectedConnection: null }),
  clearSelection: () => set({ selection: { ...EMPTY_SELECTION }, selectedConnection: null }),
  reconcileWithProject: (project) => set((s) => {
    const pruned = pruneSelectionForProject(s.selection, project);
    const zoneIds = new Set(project.zones.map((z) => z.id));
    const connStillExists = s.selectedConnection
      ? project.connections.some(
          (c) => c.fromZoneId === s.selectedConnection!.from && c.toZoneId === s.selectedConnection!.to,
        )
      : true;
    const nextConnection = connStillExists ? s.selectedConnection : null;
    const nextHovered = s.hoveredZoneId && !zoneIds.has(s.hoveredZoneId) ? null : s.hoveredZoneId;
    const nextConnStart = s.connectionStart && !zoneIds.has(s.connectionStart) ? null : s.connectionStart;

    if (
      !pruned.changed &&
      nextConnection === s.selectedConnection &&
      nextHovered === s.hoveredZoneId &&
      nextConnStart === s.connectionStart
    ) {
      return {};
    }
    return {
      selection: pruned.selection,
      selectedConnection: nextConnection,
      hoveredZoneId: nextHovered,
      connectionStart: nextConnStart,
    };
  }),
  selectZone: (id, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive
      ? { ...s.selection, zones: toggleInArray(s.selection.zones, id) }
      : { ...EMPTY_SELECTION, zones: [id] },
  })),
  selectEntity: (id, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive
      ? { ...s.selection, entities: toggleInArray(s.selection.entities, id) }
      : { ...EMPTY_SELECTION, entities: [id] },
  })),
  selectLandmark: (id, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive
      ? { ...s.selection, landmarks: toggleInArray(s.selection.landmarks, id) }
      : { ...EMPTY_SELECTION, landmarks: [id] },
  })),
  selectSpawn: (id, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive
      ? { ...s.selection, spawns: toggleInArray(s.selection.spawns, id) }
      : { ...EMPTY_SELECTION, spawns: [id] },
  })),
  selectEncounter: (id, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive
      ? { ...s.selection, encounters: toggleInArray(s.selection.encounters, id) }
      : { ...EMPTY_SELECTION, encounters: [id] },
  })),
  selectKind: (type, id, additive) => set((s) => {
    const key = SELECTION_KIND_KEY[type];
    return {
      selectedConnection: null,
      selection: additive
        ? { ...s.selection, [key]: toggleInArray(idsOf(s.selection, key), id) }
        : { ...EMPTY_SELECTION, [key]: [id] },
    };
  }),
  selectAll: (incoming, additive) => set((s) => ({
    selectedConnection: null,
    selection: additive ? {
      zones: [...new Set([...s.selection.zones, ...incoming.zones])],
      entities: [...new Set([...s.selection.entities, ...incoming.entities])],
      landmarks: [...new Set([...s.selection.landmarks, ...incoming.landmarks])],
      spawns: [...new Set([...s.selection.spawns, ...incoming.spawns])],
      encounters: [...new Set([...s.selection.encounters, ...incoming.encounters])],
      items: [...new Set([...idsOf(s.selection, 'items'), ...idsOf(incoming, 'items')])],
      markets: [...new Set([...idsOf(s.selection, 'markets'), ...idsOf(incoming, 'markets')])],
      stations: [...new Set([...idsOf(s.selection, 'stations'), ...idsOf(incoming, 'stations')])],
      buildings: [...new Set([...idsOf(s.selection, 'buildings'), ...idsOf(incoming, 'buildings')])],
      hubs: [...new Set([...idsOf(s.selection, 'hubs'), ...idsOf(incoming, 'hubs')])],
      strongholds: [...new Set([...idsOf(s.selection, 'strongholds'), ...idsOf(incoming, 'strongholds')])],
      props: [...new Set([...idsOf(s.selection, 'props'), ...idsOf(incoming, 'props')])],
      tiles: [...new Set([...idsOf(s.selection, 'tiles'), ...idsOf(incoming, 'tiles')])],
    } : { ...EMPTY_SELECTION, ...incoming },
  })),
  /** Backward compat: replaces selection with single zone (or clears if null) */
  setSelectedZone: (id) => set({ selectedConnection: null, selection: id ? { ...EMPTY_SELECTION, zones: [id] } : { ...EMPTY_SELECTION } }),
  /** Select a connection (clears object selection) */
  selectConnection: (from, to) => set({ selectedConnection: { from, to }, selection: { ...EMPTY_SELECTION } }),

  setHoveredZone: (id) => set((s) => (s.hoveredZoneId === id ? s : { hoveredZoneId: id })),
  setConnectionStart: (id) => set({ connectionStart: id }),
  setPendingConnectionKind: (kind) => set({ pendingConnectionKind: kind }),
  toggleSnapToObjects: () => set((s) => ({ snapToObjects: !s.snapToObjects })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleConnections: () => set((s) => ({ showConnections: !s.showConnections })),
  toggleEntities: () => set((s) => ({ showEntities: !s.showEntities })),
  toggleLandmarks: () => set((s) => ({ showLandmarks: !s.showLandmarks })),
  toggleSpawns: () => set((s) => ({ showSpawns: !s.showSpawns })),
  toggleTown: () => set((s) => ({ showTown: !s.showTown })),
  toggleBackgrounds: () => set((s) => ({ showBackgrounds: !s.showBackgrounds })),
  toggleTiles: () => set((s) => ({ showTiles: !s.showTiles })),
  toggleProps: () => set((s) => ({ showProps: !s.showProps })),
  toggleAmbient: () => set((s) => ({ showAmbient: !s.showAmbient })),
  toggleMinimap: () => set((s) => ({ showMinimap: !s.showMinimap })),
  toggleElevation: () => set((s) => {
    const next = !s.showElevation;
    safePersistLocalStorage('wf-show-elevation', String(next), {
      contextLabel: 'elevation overlay preference',
      warnOnceKey: 'wf-show-elevation',
      onWarning: (msg) => useEditorStore.getState().setStorageWarning(msg),
    });
    return { showElevation: next };
  }),
  setViewport: (vp) => set((s) => {
    const next = sanitizeViewport(vp, s.viewport);
    if (
      next.panX === s.viewport.panX &&
      next.panY === s.viewport.panY &&
      next.zoom === s.viewport.zoom
    ) {
      return s;
    }
    return { viewport: next };
  }),
  resetViewport: () => set((s) => (
    s.viewport.panX === DEFAULT_VIEWPORT.panX &&
    s.viewport.panY === DEFAULT_VIEWPORT.panY &&
    s.viewport.zoom === DEFAULT_VIEWPORT.zoom
      ? s
      : { viewport: { ...DEFAULT_VIEWPORT } }
  )),
  dismissChecklist: () => set((s) => ({
    checklistDismissed: true,
    rightTab: s.rightTab === 'guide' ? 'map' : s.rightTab,
  })),
  showGuide: () => set({ checklistDismissed: false, rightTab: 'guide', rightCollapsed: false }),
  markExported: () => set({ hasExported: true }),
  resetChecklist: () => set({ checklistDismissed: false, hasExported: false, activeKitId: null, projectBundleSource: null, rightTab: 'guide' }),
  setProjectBundleSource: (source) => set({ projectBundleSource: source }),
  setActiveKitId: (id) => set({ activeKitId: id }),
  setImportFidelity: (report, format) => set({ importFidelity: report, importSourceFormat: format }),
  clearImportFidelity: () => set((s) => ({
    importFidelity: null,
    importSourceFormat: null,
    importSnapshot: null,
    rightTab: (s.rightTab === 'import-summary' || s.rightTab === 'diff') ? 'map' : s.rightTab,
  })),
  setImportSnapshot: (project) => set({ importSnapshot: project }),
  showSearch: false,
  setShowSearch: (show) => set({ showSearch: show }),

  clipboard: null,
  copySelection: (project) => set((s) => {
    const sel = s.selection;
    const zones = project.zones.filter((z) => sel.zones.includes(z.id)).map((z) => structuredClone(z));
    const entities = project.entityPlacements.filter((e) => sel.entities.includes(e.entityId)).map((e) => structuredClone(e));
    const landmarks = project.landmarks.filter((l) => sel.landmarks.includes(l.id)).map((l) => structuredClone(l));
    const spawns = project.spawnPoints.filter((sp) => sel.spawns.includes(sp.id)).map((sp) => structuredClone(sp));
    const encounters = project.encounterAnchors.filter((enc) => sel.encounters.includes(enc.id)).map((enc) => structuredClone(enc));
    const items = (project.itemPlacements ?? []).filter((i) => idsOf(sel, 'items').includes(i.itemId)).map((i) => structuredClone(i));
    // F-923c690c: copy connections whose both ends are in the selected zone set
    // (same predicate as duplicateSelected). Canvas draws from project.connections,
    // so omitting them produced isolated pasted rooms with no door line.
    const zoneSet = new Set(sel.zones);
    const connections = project.connections
      .filter((c) => zoneSet.has(c.fromZoneId) && zoneSet.has(c.toZoneId))
      .map((c) => structuredClone(c));
    // F-00a578f0: clone every zoneId-bearing object whose zone is in the batch
    // (same predicate as connections: parent zone co-selected). These types
    // cannot be independently selected, so omitting them dropped furniture
    // when duplicating a furnished room.
    const attached = collectZoneAttached(project, zoneSet);
    if (zones.length + entities.length + landmarks.length + spawns.length + encounters.length + items.length === 0) return {};
    const attachedItems = attached.itemPlacements ?? [];
    const itemIds = new Set(attachedItems.map((i) => i.itemId));
    const extraItems = items.filter((i) => !itemIds.has(i.itemId));
    return { clipboard: { zones, entities, landmarks, spawns, encounters, connections, ...attached, itemPlacements: [...attachedItems, ...extraItems] } };
  }),
  getClipboard: () => get().clipboard,

  // FT-009 / F-ffc2131f / F-c4dc0d85: Per-object visibility (tab-scoped in localStorage to avoid cross-tab clobber)
  hiddenIds: (() => {
    try {
      if (typeof localStorage === 'undefined') return new Set<string>();
      const scoped = localStorage.getItem(hiddenIdsStorageKey());
      if (scoped != null) return parseStoredHiddenIds(scoped);
      return parseStoredHiddenIds(localStorage.getItem(LEGACY_HIDDEN_IDS_KEY));
    } catch { return new Set<string>(); }
  })(),
  toggleHidden: (id) => set((s) => {
    const next = new Set(s.hiddenIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    const res = safePersistLocalStorage(hiddenIdsStorageKey(), JSON.stringify([...next]), {
      contextLabel: 'hidden object list',
      warnOnceKey: LEGACY_HIDDEN_IDS_KEY,
    });
    if (!res.ok) {
      if (!_warnedHiddenWrite) _warnedHiddenWrite = true;
      return { hiddenIds: next, storageWarning: res.message };
    }
    return { hiddenIds: next };
  }),
  isHidden: (id) => get().hiddenIds.has(id),
  showAll: () => {
    get().clearHiddenIds();
  },
  clearHiddenIds: () => {
    try {
      localStorage.removeItem(hiddenIdsStorageKey());
      localStorage.removeItem(LEGACY_HIDDEN_IDS_KEY);
    } catch { /* ignore */ }
    set({ hiddenIds: new Set<string>() });
  },
  hideSelected: () => set((s) => {
    const sel = s.selection;
    const ids = [
      ...sel.zones, ...sel.entities, ...sel.landmarks, ...sel.spawns, ...sel.encounters,
      ...idsOf(sel, 'items'), ...idsOf(sel, 'markets'), ...idsOf(sel, 'stations'),
      ...idsOf(sel, 'buildings'), ...idsOf(sel, 'hubs'), ...idsOf(sel, 'strongholds'),
      ...idsOf(sel, 'props'), ...idsOf(sel, 'tiles'),
    ];
    if (ids.length === 0) return {};
    const next = new Set(s.hiddenIds);
    for (const id of ids) next.add(id);
    const res = safePersistLocalStorage(hiddenIdsStorageKey(), JSON.stringify([...next]), {
      contextLabel: 'hidden object list',
      warnOnceKey: LEGACY_HIDDEN_IDS_KEY,
    });
    if (!res.ok) {
      if (!_warnedHiddenWrite) _warnedHiddenWrite = true;
      return { hiddenIds: next, storageWarning: res.message };
    }
    return { hiddenIds: next };
  }),

  storageWarning: null,
  setStorageWarning: (warning) => set({ storageWarning: warning }),
  clearStorageWarning: () => set({ storageWarning: null }),

  resetWorkspaceForProjectSwitch: (options) => {
    try {
      localStorage.removeItem(hiddenIdsStorageKey());
      localStorage.removeItem(LEGACY_HIDDEN_IDS_KEY);
    } catch { /* ignore */ }
    set((s) => {
      const keepSpeedPanel =
        s.showSpeedPanel &&
        s.speedPanelContext?.type === 'zone' &&
        Boolean(options?.sameProjectSurvivingZoneIds?.has(s.speedPanelContext.id));
      return {
        activeTool: 'select',
        selection: emptySelection(),
        selectedConnection: null,
        connectionStart: null,
        pendingConnectionKind: null,
        hoveredZoneId: null,
        focusTarget: null,
        activeTilesetId: null,
        activeTileId: null,
        activeTileLayerId: null,
        tileEraseMode: false,
        activePropId: null,
        draggingAsset: null,
        activeKitId: null,
        hasExported: false,
        importFidelity: null,
        importSourceFormat: null,
        importSnapshot: null,
        projectBundleSource: null,
        rightTab: (s.rightTab === 'import-summary' || s.rightTab === 'diff') ? 'map' : s.rightTab,
        hiddenIds: new Set<string>(),
        ...(keepSpeedPanel
          ? {}
          : {
              showSpeedPanel: false,
              speedPanelPosition: null,
              speedPanelContext: null,
              speedPanelHits: [],
              speedPanelEditMode: false,
            }),
        speedPanelPick: null,
        lastPanelAction: null,
        ...(options?.isEmptyProject ? { viewport: { ...DEFAULT_VIEWPORT } } : {}),
      };
    });
  },

  // FT-010: Performance stats overlay
  showPerfStats: false,
  togglePerfStats: () => set((s) => ({ showPerfStats: !s.showPerfStats })),

  // INF-FT-003: Renderer diagnostics overlay — opt-in debug HUD.
  showRendererDiagnostics: false,
  toggleRendererDiagnostics: () => set((s) => ({ showRendererDiagnostics: !s.showRendererDiagnostics })),

  // WCAG 2.2 SC 2.1.4: persisted character-key shortcut toggle (default enabled).
  singleKeyShortcutsEnabled: loadSingleKeyShortcutsEnabled(),
  setSingleKeyShortcutsEnabled: (enabled) => {
    set({ singleKeyShortcutsEnabled: enabled });
    safePersistLocalStorage(SINGLE_KEY_SHORTCUTS_KEY, String(enabled), {
      contextLabel: 'single-key shortcut preference',
      warnOnceKey: SINGLE_KEY_SHORTCUTS_KEY,
      onWarning: (msg) => set({ storageWarning: msg }),
    });
  },

  // B-2: tile painting selection state.
  activeTilesetId: null,
  activeTileId: null,
  activeTileLayerId: null,
  tileEraseMode: false,
  setActiveTileset: (id) => set({ activeTilesetId: id }),
  setActiveTile: (id) => set({ activeTileId: id }),
  setActiveTileLayer: (id) => set({ activeTileLayerId: id }),
  toggleTileEraseMode: () => set((s) => ({ tileEraseMode: !s.tileEraseMode })),

  activePropId: null,
  setActiveProp: (id) => set({ activePropId: id }),

  draggingAsset: null,
  setDraggingAsset: (asset) => set({ draggingAsset: asset }),

  showSpeedPanel: false,
  speedPanelPosition: null,
  speedPanelContext: null,
  speedPanelHits: [],
  speedPanelEditMode: false,
  speedPanelPick: null,
  lastPanelAction: null,
  recentPanelActions: [],
  openSpeedPanel: (x, y, context, hits = []) =>
    set({ showSpeedPanel: true, speedPanelPosition: { x, y }, speedPanelContext: context, speedPanelHits: hits, speedPanelPick: null }),
  setSpeedPanelContext: (context) => set({ speedPanelContext: context }),
  closeSpeedPanel: () => set({ showSpeedPanel: false, speedPanelPosition: null, speedPanelContext: null, speedPanelHits: [], speedPanelEditMode: false }),
  toggleSpeedPanelEditMode: () => set((s) => ({ speedPanelEditMode: !s.speedPanelEditMode })),
  setSpeedPanelPick: (pick) => set({ speedPanelPick: pick }),
  clearSpeedPanelPick: () => set({ speedPanelPick: null }),
  setLastPanelAction: (action) => set({ lastPanelAction: action }),
  recordSessionAction: (entry) => set((s) => {
    if (!isReplayableSessionAction(entry.commandId, entry.args)) {
      return {};
    }
    _sessionActionCounter += 1;
    const nextEntry: SessionActionLogEntry = {
      id: `act-${_sessionActionCounter}`,
      commandId: entry.commandId,
      label: entry.label,
      timestamp: entry.timestamp,
      ...(entry.args ? { args: { ...entry.args } } : {}),
    };
    return {
      recentPanelActions: [nextEntry, ...s.recentPanelActions].slice(0, MAX_RECENT_PANEL_ACTIONS),
    };
  }),
  clearRecentPanelActions: () => set({ recentPanelActions: [] }),
}));
