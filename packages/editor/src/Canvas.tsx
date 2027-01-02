// Canvas.tsx — main viewport with multi-select, box-select, drag-move, pan & zoom

import { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import { useProjectStore } from './store/project-store.js';
import { useEditorStore, getSelectionCount, getSelectedZoneId, getSelectedConnection, isSelected as isSel, type SelectionKind } from './store/editor-store.js';
import { useShallow } from './store/use-shallow.js';
import { useModalStore } from './store/modal-store.js';
import { getConnectionEndpoints, findConnectionAt, getKindStyle, connectionMidpoint } from './connection-lines.js';
import { centerOnZone, zoomAtPoint, computeWheelZoomDelta, MIN_ZOOM, MAX_ZOOM } from './viewport.js';
import { computeMinimapLayout, hitTestMinimapZone } from './minimap.js';
import { findAllHitsAt, findAllInRect, filterHiddenSelection, tileHitId, tileMatchesSelection, type HitResult } from './hit-testing.js';
import { computeSnap, getNonSelectedEdges, computeResizeSnap, SNAP_GUIDE_COLOR, type SnapGuide } from './snap.js';
import { getHandles, findHandleAt, applyResize, HANDLE_SCREEN_RADIUS, type HandleKind, type ResizeResult } from './resize-handles.js';
import type { Zone, Tileset, TileDefinition } from '@world-forge/schema';
import { dispatchHotkey, shouldArmSpacePan, type HotkeyContext } from './hotkeys.js';
import { getModeProfile, getDefaultConnectionKind, generateZoneName } from './mode-profiles.js';
import { getContextMenuActions } from './speed-panel-actions.js';
import { executeContextMenuAction } from './speed-panel-execute.js';
import {
  computeScopeTargetHighlight,
  drawScopeTargetHighlight,
  scopeHighlightToScreenBox,
} from './speed-panel-scope.js';
import {
  fallbackTileColor,
  elevationDrawOffset,
  zoneElevationAt,
  buildZoneElevationIndex,
  buildEncounterLayoutIndex,
  buildDistrictIndexMap,
  clearTileImageCache,
  computeVisibleGridRange,
  renderTileCellToContext,
  type TileImageCacheEntry,
} from './tile-render.js';
import { nextId, generateZoneId } from './ids.js';
import { pushToast } from './ui/Toast.js';
import { readCssVar, resolveCssColor, clearCssVarCache, colorToRgba, normalizeHexColor, withHexAlpha } from './ui/css-var.js';
import { applyPlacementClick } from './canvas-placement.js';
import { collectTownMarkers, TOWN_MARKER_COLORS, TOWN_MARKER_FALLBACKS } from './town-markers.js';
import { applyPresetFromSelection, savePresetFromSelection } from './preset-actions.js';
import { usePresetStore } from './presets/preset-store.js';
import { useSpeedPanelOptions, formatSpeedPanelTriggerFooter } from './store/speed-panel-options-store.js';
import {
  buildCanvasRightPointerHandlersFromRefs,
  createInitialRightClickGestureState,
  isMacPlatform,
  isNodeInsideCanvasOrMenu,
  isRightClickPointer,
  resolveCanvasContextMenu,
  shouldIgnoreLeftMouseUp,
  type CanvasContextMenuState,
} from './speed-panel-gesture.js';
import {
  buildEncounterAnchor,
  cancelSpatialPick,
  commitSpatialPickTarget,
  computePickPreviewLine,
  createCanvasSpatialPickHandlers,
  cyclePickConnectionKind,
  dispatchPickOverlayInputKeyDown,
  drawPickPreviewLine,
  finalizeMergePick,
  formatPickCursorBadge,
  searchPickZones,
} from './speed-panel-steps.js';
import { productionStepStores } from './panels/speed-panel-stores.js';
import { KIND_LABELS } from './panels/ConnectionProperties.js';
import type { SpeedPanelPickSession } from './store/editor-store.js';
import type { WorldProject } from '@world-forge/schema';
import {
  WF_ASSET_MIME,
  resolveCanvasAssetDrop,
  commitCanvasAssetDrop,
  parseAssetDropPayload,
  type CanvasAssetDropResolution,
} from './canvas-asset-drop.js';

export { generateZoneId, resolveCanvasAssetDrop, parseAssetDropPayload };

/**
 * F-f238aaf3: resolve a zone's base 6-digit `#rrggbb` color and paint its rect
 * onto a Canvas2D context with valid 8-digit `#rrggbbaa` fill/stroke values.
 * Exported so unit tests exercise the exact Canvas rendering path directly.
 */
export function resolveZoneBaseHex(
  parentDistrictId: string | undefined,
  districts: readonly { id: string }[],
  paletteColors: readonly string[],
  districtIndexMap?: ReadonlyMap<string, number>,
): string {
  const distIdx = parentDistrictId == null
    ? -1
    : districtIndexMap
      ? (districtIndexMap.get(parentDistrictId) ?? -1)
      : districts.findIndex((d) => d.id === parentDistrictId);
  return normalizeHexColor(
    distIdx >= 0 && paletteColors.length > 0 ? paletteColors[distIdx % paletteColors.length] : undefined,
    '#888888',
  );
}

export function paintZoneBox(
  ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'fillRect' | 'strokeRect'>,
  color: string,
  rect: { x: number; y: number; w: number; h: number },
  opts: { selected: boolean; hovered: boolean; simplifiedSelection: boolean; tokenAccent: string; zoom: number },
): void {
  const { x, y, w, h } = rect;
  const { selected, hovered, simplifiedSelection, tokenAccent, zoom } = opts;
  if (selected && simplifiedSelection) {
    ctx.fillStyle = withHexAlpha(color, '10');
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = tokenAccent;
    ctx.lineWidth = 2 / zoom;
    ctx.strokeRect(x, y, w, h);
  } else {
    ctx.fillStyle = withHexAlpha(color, selected ? '50' : hovered ? '30' : '10');
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = withHexAlpha(color, selected ? 'ff' : hovered ? 'cc' : '80');
    ctx.lineWidth = (selected ? 3 : hovered ? 2 : 1) / zoom;
    ctx.strokeRect(x, y, w, h);
  }
}

/** F-fa0b8bf5: one-line fix-its for placement tools that fail closed. */
export const CANVAS_PLACEMENT_HINTS = {
  needZone: 'Click inside a zone',
  needTile: 'Pick a tile in the left palette first',
  needProp: 'Pick a prop in the left palette first',
  zonePaintSize: 'Drag to at least 2×2',
} as const;

const ZOOM_STEP = 0.1;
const DRAG_THRESHOLD = 3; // screen pixels before drag-move activates

/**
 * F-4ca2d7c3: shape shared by React.MouseEvent and the native MouseEvent a
 * window-level listener receives — lets the mouse-coordinate helpers and
 * handleMouseUp accept either, so a gesture release outside the canvas
 * (caught by a window `mouseup` listener) can still be committed/cleared.
 */
type MouseLike = { clientX: number; clientY: number; shiftKey: boolean; button?: number; ctrlKey?: boolean };

/** FT-021: When selection exceeds this count, use simplified outline-only rendering */
export const LARGE_SELECTION_THRESHOLD = 50;

/** F-868cadf7: cap backing-store devicePixelRatio to keep HiDPI crisp without 9x+ fill-rate blowups. */
export const MAX_CANVAS_DPR = 2;

export function computeCanvasBackingSize(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio?: number,
): { cssWidth: number; cssHeight: number; dpr: number; backingWidth: number; backingHeight: number } {
  const safeW = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 0;
  const safeH = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 0;
  const rawDpr = devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
  const dpr = Math.min(Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1, MAX_CANVAS_DPR);
  return {
    cssWidth: safeW,
    cssHeight: safeH,
    dpr,
    backingWidth: Math.round(safeW * dpr),
    backingHeight: Math.round(safeH * dpr),
  };
}

/** Record a finished canvas duplicate or delete hotkey action in the Speed Panel session log. */
export function recordCanvasHotkeySessionAction(action: string | undefined): void {
  if (action === 'duplicate' || action === 'delete') {
    useEditorStore.getState().recordSessionAction({
      commandId: action,
      label: action === 'duplicate' ? 'Duplicate' : 'Delete',
      timestamp: Date.now(),
    });
  }
}

/** Record a finished canvas encounter-placement click in the Speed Panel session log. */
export function recordCanvasEncounterSessionAction(encType: string): void {
  useEditorStore.getState().recordSessionAction({
    commandId: 'place-encounter',
    label: `Place Encounter (${encType})`,
    timestamp: Date.now(),
    args: { kind: 'place-encounter', encounterType: encType },
  });
}

const ZONE_COLOR_FALLBACKS = ['#4a9eff', '#ff6b6b', '#51cf66', '#ffd43b', '#cc5de8', '#20c997'] as const;

export function readZonePalette(): string[] {
  return ZONE_COLOR_FALLBACKS.map((fb, idx) => readCssVar(`--wf-zone-color-${idx}`, fb));
}

export function readCanvasPalette() {
  return {
    bgApp: readCssVar('--wf-bg-app', '#0d1117'),
    gridLine: readCssVar('--wf-grid-line', '#5c636b'),
    snapGuide: readCssVar('--wf-snap-guide', '#22d3ee'),
    accent: readCssVar('--wf-accent', '#58a6ff'),
    accentText: readCssVar('--wf-accent-text', '#58a6ff'),
    textPrimary: readCssVar('--wf-text-primary', '#c9d1d9'),
    textMuted: readCssVar('--wf-text-muted', '#8b949e'),
    elevated: readCssVar('--wf-bg-elevated', '#1c2128'),
    overlay: readCssVar('--wf-bg-overlay', 'rgba(0, 0, 0, 0.7)'),
    border: readCssVar('--wf-border-default', '#30363d'),
    danger: readCssVar('--wf-danger', '#da3633'),
    warning: readCssVar('--wf-warning', '#9e6a03'),
    warningText: readCssVar('--wf-warning-text', '#d29922'),
    watermark: readCssVar('--wf-canvas-watermark', 'rgba(201, 209, 217, 0.18)'),
    canvasStroke: readCssVar('--wf-canvas-stroke', 'rgba(255, 255, 255, 0.45)'),
    markerOutline: readCssVar('--wf-marker-outline', '#0d1117'),
    landmark: readCssVar('--wf-marker-landmark', '#ffd700'),
    landmarkText: readCssVar('--wf-marker-landmark-text', '#ffd700'),
    item: readCssVar('--wf-marker-item', '#5eead4'),
    spawn: readCssVar('--wf-marker-spawn', '#00ff88'),
    zoneColors: readZonePalette(),
    townColors: {
      market: resolveCssColor(TOWN_MARKER_COLORS.market, TOWN_MARKER_FALLBACKS.market),
      station: resolveCssColor(TOWN_MARKER_COLORS.station, TOWN_MARKER_FALLBACKS.station),
      building: resolveCssColor(TOWN_MARKER_COLORS.building, TOWN_MARKER_FALLBACKS.building),
      hub: resolveCssColor(TOWN_MARKER_COLORS.hub, TOWN_MARKER_FALLBACKS.hub),
      stronghold: resolveCssColor(TOWN_MARKER_COLORS.stronghold, TOWN_MARKER_FALLBACKS.stronghold),
    } as Record<string, string>,
    roleColors: {
      npc: readCssVar('--wf-role-npc', '#4a9eff'),
      enemy: readCssVar('--wf-role-enemy', '#ff4444'),
      merchant: readCssVar('--wf-role-merchant', '#ffd700'),
      'quest-giver': readCssVar('--wf-role-quest-giver', '#44ff44'),
      companion: readCssVar('--wf-role-companion', '#44ffaa'),
      boss: readCssVar('--wf-role-boss', '#ff2222'),
    } as Record<string, string>,
  };
}

export function Canvas({ onSave }: { onSave?: () => void } = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const {
    project, loadGeneration, addZone, addConnection, removeConnection,
    addEntity, addEncounter, addSpawnPoint, addLandmark, addItemPlacement,
    updateZone, updateEntity, updateItemPlacement, updateLandmark,
    moveSelected, resizeZone, removeSelected, duplicateSelected,
  } = useProjectStore(useShallow((s) => ({
    project: s.project,
    loadGeneration: s.loadGeneration,
    addZone: s.addZone,
    addConnection: s.addConnection,
    removeConnection: s.removeConnection,
    addEntity: s.addEntity,
    addEncounter: s.addEncounter,
    addSpawnPoint: s.addSpawnPoint,
    addLandmark: s.addLandmark,
    addItemPlacement: s.addItemPlacement,
    updateZone: s.updateZone,
    updateEntity: s.updateEntity,
    updateItemPlacement: s.updateItemPlacement,
    updateLandmark: s.updateLandmark,
    moveSelected: s.moveSelected,
    resizeZone: s.resizeZone,
    removeSelected: s.removeSelected,
    duplicateSelected: s.duplicateSelected,
  })));
  const {
    activeTool, showGrid, selection, hoveredZoneId,
    showConnections, showEntities, showLandmarks, showSpawns, showTown, showTiles, showProps, showAmbient, snapToObjects,
    selectZone, selectEntity, selectLandmark, selectSpawn, selectEncounter, selectKind, selectConnection,
    selectedConnection,
    setSelectedZone, setHoveredZone, selectAll, clearSelection,
    connectionStart, setConnectionStart, pendingConnectionKind, setPendingConnectionKind,
    viewport, setViewport, setShowSearch, setRightTab, setRightCollapsed,
    openSpeedPanel, showSpeedPanel, speedPanelContext, closeSpeedPanel,
    speedPanelPick, setSpeedPanelPick,
    hiddenIds, showPerfStats, showRendererDiagnostics, showElevation, setTool,
    draggingAsset, setDraggingAsset, showMinimap,
  } = useEditorStore(useShallow((s) => ({
    activeTool: s.activeTool,
    showGrid: s.showGrid,
    selection: s.selection,
    hoveredZoneId: s.hoveredZoneId,
    showConnections: s.showConnections,
    showEntities: s.showEntities,
    showLandmarks: s.showLandmarks,
    showSpawns: s.showSpawns,
    showTown: s.showTown,
    showTiles: s.showTiles,
    showProps: s.showProps,
    showAmbient: s.showAmbient,
    snapToObjects: s.snapToObjects,
    selectZone: s.selectZone,
    selectEntity: s.selectEntity,
    selectLandmark: s.selectLandmark,
    selectSpawn: s.selectSpawn,
    selectEncounter: s.selectEncounter,
    selectKind: s.selectKind,
    selectConnection: s.selectConnection,
    selectedConnection: s.selectedConnection,
    setSelectedZone: s.setSelectedZone,
    setHoveredZone: s.setHoveredZone,
    selectAll: s.selectAll,
    clearSelection: s.clearSelection,
    connectionStart: s.connectionStart,
    setConnectionStart: s.setConnectionStart,
    pendingConnectionKind: s.pendingConnectionKind,
    setPendingConnectionKind: s.setPendingConnectionKind,
    viewport: s.viewport,
    setViewport: s.setViewport,
    setShowSearch: s.setShowSearch,
    setRightTab: s.setRightTab,
    setRightCollapsed: s.setRightCollapsed,
    openSpeedPanel: s.openSpeedPanel,
    showSpeedPanel: s.showSpeedPanel,
    speedPanelContext: s.speedPanelContext,
    closeSpeedPanel: s.closeSpeedPanel,
    speedPanelPick: s.speedPanelPick,
    setSpeedPanelPick: s.setSpeedPanelPick,
    hiddenIds: s.hiddenIds,
    showPerfStats: s.showPerfStats,
    showRendererDiagnostics: s.showRendererDiagnostics,
    showElevation: s.showElevation,
    setTool: s.setTool,
    draggingAsset: s.draggingAsset,
    setDraggingAsset: s.setDraggingAsset,
    showMinimap: s.showMinimap,
  })));

  // F-dd30045a / F-c4b79755: hover feedback during AssetPanel -> Canvas drag-and-drop.
  const [assetDropPreview, setAssetDropPreview] = useState<Extract<CanvasAssetDropResolution, { ok: true }> | null>(null);

  // F-bd86ec1b: Live Canvas2D diagnostics metrics updated on draw() when showRendererDiagnostics is enabled.
  const [diagMetrics, setDiagMetrics] = useState<{
    visibleZones: number;
    totalZones: number;
    visibleEntities: number;
    totalEntities: number;
    visibleTiles: number;
    totalTiles: number;
    backingWidth: number;
    backingHeight: number;
    tileCacheSize: number;
    lastDrawMs: number;
  } | null>(null);

  const tileSize = project.map.tileSize;
  const zonePaintStart = useRef<{ x: number; y: number } | null>(null);
  const isPanning = useRef(false);
  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const spaceHeld = useRef(false);
  const fittedGenRef = useRef<number | null>(null);

  // Box-select state
  const boxSelect = useRef<{ startX: number; startY: number; curX: number; curY: number } | null>(null);

  // Drag-move state
  const dragMove = useRef<{
    startSX: number; startSY: number; startGX: number; startGY: number;
    active: boolean; lastDX: number; lastDY: number;
  } | null>(null);

  // Snap state for drag
  const activeGuides = useRef<SnapGuide[]>([]);
  const snapDelta = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Resize state
  const resizeMove = useRef<{
    zoneId: string; handleKind: HandleKind;
    startSX: number; startSY: number; startGX: number; startGY: number;
    active: boolean; lastResult: ResizeResult | null;
  } | null>(null);
  const hoveredHandle = useRef<HandleKind | null>(null);
  const hoveredConnection = useRef<{ from: string; to: string } | null>(null);

  // Click-cycle state for overlapping objects
  const CYCLE_TOLERANCE = 4;
  const lastClickPos = useRef<{ sx: number; sy: number } | null>(null);
  const cycleIndex = useRef(0);

  // Pointer-based right-click + trigger state for compact menu & Speed Panel
  const speedPanelOptions = useSpeedPanelOptions((s) => s.options);
  const rightClickGesture = useRef(createInitialRightClickGestureState());
  const rightPanStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastRightMoveEvent = useRef<Event | null>(null);
  const contextMenuHandledInPress = useRef(false);
  const suppressNextCanvasContextMenu = useRef(false);
  const suppressNextLeftMouseUp = useRef(false);
  const pointerOverCanvasRef = useRef(false);
  const lastPointerRegionRef = useRef<'none' | 'canvas' | 'other'>('none');
  const lastPointerStampRef = useRef(0);
  const lastCanvasFocusStampRef = useRef(0);
  const panButton = useRef(-1);

  // FT-005: Right-click context menu state. Hit is stored so a later menu-item
  // click can execute against the object that was under the cursor (F-ef5cce21).
  const [contextMenu, setContextMenuState] = useState<{
    x: number;
    y: number;
    actions: { id: string; label: string; icon: string; description?: string }[];
    hit: HitResult | null;
  } | null>(null);
  const contextMenuRef = useRef(contextMenu);
  contextMenuRef.current = contextMenu;
  const setContextMenu = useCallback((next: typeof contextMenu) => {
    contextMenuRef.current = next;
    setContextMenuState(next);
  }, []);
  const contextMenuElRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef({ sx: 0, sy: 0 });

  // FT-007: Connection preview — track cursor position during connection tool
  const connectionCursor = useRef<{ sx: number; sy: number } | null>(null);

  // Memoized spatial & lookup indices across frames so pan/zoom/hover stay O(visible)
  const zoneMap = useMemo(() => new Map(project.zones.map((z) => [z.id, z])), [project.zones]);
  const elevationIndex = useMemo(() => buildZoneElevationIndex(project.zones), [project.zones]);
  const tileLookup = useMemo(() => {
    const map = new Map<string, { def: TileDefinition; tileset: Tileset }>();
    for (const ts of project.tilesets ?? []) {
      for (const t of ts.tiles) map.set(t.id, { def: t, tileset: ts });
    }
    return map;
  }, [project.tilesets]);
  const sortedLayers = useMemo(
    () => [...(project.tileLayers ?? [])].sort((a, b) => a.zIndex - b.zIndex),
    [project.tileLayers],
  );
  const propDefs = useMemo(() => new Map((project.props ?? []).map((p) => [p.id, p])), [project.props]);
  const encounterLayoutIndex = useMemo(
    () => buildEncounterLayoutIndex(project.encounterAnchors),
    [project.encounterAnchors],
  );
  const districtIndexMap = useMemo(
    () => buildDistrictIndexMap(project.districts),
    [project.districts],
  );
  const selectedZoneSet = useMemo(() => new Set(selection.zones), [selection.zones]);
  const selectedTileSet = useMemo(() => new Set(selection.tiles ?? []), [selection.tiles]);

  // --- Coordinate conversion ---
  const screenToWorld = useCallback((screenX: number, screenY: number) => ({
    worldX: screenX / viewport.zoom + viewport.panX,
    worldY: screenY / viewport.zoom + viewport.panY,
  }), [viewport]);

  const screenToGrid = useCallback((screenX: number, screenY: number) => {
    const { worldX, worldY } = screenToWorld(screenX, screenY);
    return { gx: Math.floor(worldX / tileSize), gy: Math.floor(worldY / tileSize) };
  }, [screenToWorld, tileSize]);

  // --- Fit to content on initial non-empty load and project switches ---
  useEffect(() => {
    if (fittedGenRef.current === loadGeneration) return;
    fittedGenRef.current = loadGeneration;
    if (project.zones.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cw = canvas.offsetWidth;
    const ch = canvas.offsetHeight;
    if (cw === 0 || ch === 0) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const z of project.zones) {
      minX = Math.min(minX, z.gridX * tileSize);
      minY = Math.min(minY, z.gridY * tileSize);
      maxX = Math.max(maxX, (z.gridX + z.gridWidth) * tileSize);
      maxY = Math.max(maxY, (z.gridY + z.gridHeight) * tileSize);
    }
    for (const ep of project.entityPlacements) {
      const zone = project.zones.find((z) => z.id === ep.zoneId);
      if (!zone) continue;
      const ex = (ep.gridX ?? zone.gridX + 2) * tileSize;
      const ey = (ep.gridY ?? zone.gridY + 2) * tileSize;
      minX = Math.min(minX, ex); minY = Math.min(minY, ey);
      maxX = Math.max(maxX, ex); maxY = Math.max(maxY, ey);
    }
    for (const lm of project.landmarks) {
      minX = Math.min(minX, lm.gridX * tileSize);
      minY = Math.min(minY, lm.gridY * tileSize);
      maxX = Math.max(maxX, lm.gridX * tileSize);
      maxY = Math.max(maxY, lm.gridY * tileSize);
    }
    for (const sp of project.spawnPoints) {
      minX = Math.min(minX, sp.gridX * tileSize);
      minY = Math.min(minY, sp.gridY * tileSize);
      maxX = Math.max(maxX, sp.gridX * tileSize);
      maxY = Math.max(maxY, sp.gridY * tileSize);
    }

    const pad = 64;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    const bw = maxX - minX;
    const bh = maxY - minY;
    if (bw <= 0 || bh <= 0) return;

    const zoom = Math.min(Math.max(Math.min(cw / bw, ch / bh), MIN_ZOOM), MAX_ZOOM);
    const panX = minX - (cw / zoom - bw) / 2;
    const panY = minY - (ch / zoom - bh) / 2;
    setViewport({ panX, panY, zoom });
  }, [loadGeneration]); // eslint-disable-line react-hooks/exhaustive-deps -- fit-to-content tracks loadGeneration (initial non-empty load + project switches), never painting the first zone in an empty canvas

  // --- Drawing ---
  // B-2: tileset image cache for the tile render pass. Keyed by imagePath; an
  // entry stays loaded:false (→ colored-rect fallback) until the browser finishes
  // decoding, at which point we bump a tick to force exactly one redraw.
  const tileImages = useRef<Map<string, TileImageCacheEntry>>(new Map());
  const [tileImageTick, setTileImageTick] = useState(0);

  // F-e88cd381: clear cached images on project load and unmount, and prune unused paths
  useEffect(() => {
    clearTileImageCache(tileImages.current);
  }, [loadGeneration]);

  useEffect(() => {
    const activePaths = new Set<string>();
    for (const ts of project.tilesets ?? []) {
      if (ts.imagePath) activePaths.add(ts.imagePath);
    }
    for (const pr of project.props ?? []) {
      if (pr.imagePath) activePaths.add(pr.imagePath);
    }
    clearTileImageCache(tileImages.current, activePaths);
  }, [project.tilesets, project.props]);

  useEffect(() => () => {
    clearTileImageCache(tileImages.current);
  }, []);

  const markTileImageFailed = useCallback((path: string | undefined) => {
    if (!path) return;
    const entry = tileImages.current.get(path);
    if (entry) {
      entry.loaded = false;
      entry.failed = true;
    }
  }, []);

  const getTileImage = useCallback((path: string): HTMLImageElement | null => {
    let entry = tileImages.current.get(path);
    if (!entry) {
      const img = new Image();
      entry = { img, loaded: false, failed: false };
      tileImages.current.set(path, entry);
      img.onload = () => {
        if (entry!.img.naturalWidth > 0 && entry!.img.naturalHeight > 0) {
          entry!.loaded = true;
          setTileImageTick((t) => t + 1);
        } else {
          entry!.failed = true;
        }
      };
      img.onerror = () => {
        entry!.failed = true;
      };
      img.src = path;
    }
    return entry.loaded && !entry.failed ? entry.img : null;
  }, []);

  // B-2: tile brush stroke gesture. A drag accumulates cells, committed in ONE
  // undo step on mouseup (applyTileEdits). The draw loop renders an in-progress
  // preview from this ref; tilePaintTick forces a redraw as cells are added.
  const tilePaint = useRef<{ erasing: boolean; layerId: string; tileId: string | null; cells: Map<string, { gridX: number; gridY: number }> } | null>(null);
  const [tilePaintTick, setTilePaintTick] = useState(0);
  const addTilePaintCell = useCallback((gx: number, gy: number) => {
    const g = tilePaint.current;
    if (!g) return;
    const key = `${gx},${gy}`;
    if (!g.cells.has(key)) {
      g.cells.set(key, { gridX: gx, gridY: gy });
      setTilePaintTick((t) => t + 1);
    }
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderStart = performance.now();

    // F-868cadf7: HiDPI backing store capped at MAX_CANVAS_DPR with logical CSS culling bounds.
    const { cssWidth, cssHeight, dpr, backingWidth, backingHeight } = computeCanvasBackingSize(
      canvas.offsetWidth,
      canvas.offsetHeight,
    );
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;

    const applyTransform = (a: number, b: number, c: number, d: number, e: number, f: number) => {
      if (typeof ctx.setTransform === 'function') {
        ctx.setTransform(a, b, c, d, e, f);
      } else if (dpr !== 1 && typeof ctx.scale === 'function') {
        ctx.scale(a, d);
      }
    };

    const palette = readCanvasPalette();
    applyTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.bgApp;
    ctx.fillRect(0, 0, backingWidth, backingHeight);

    const { panX, panY, zoom } = viewport;
    const tokenAccent = palette.accent;
    const tokenTextPrimary = palette.textPrimary;
    const tokenTextMuted = palette.textMuted;
    const tokenElevated = palette.elevated;
    const tokenOverlay = palette.overlay;
    const tokenAccentText = palette.accentText;
    const fillLabelPill = (text: string, tx: number, ty: number, fg: string, align: CanvasTextAlign = 'start') => {
      ctx.save();
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      const tw = ctx.measureText(text).width;
      const fontPx = Number.parseFloat(ctx.font) || 10;
      const pad = 2 / zoom;
      const pillX = align === 'center' ? tx - tw / 2 - pad : tx - pad;
      const pillY = ty - fontPx + pad;
      ctx.fillStyle = tokenElevated;
      ctx.fillRect(pillX, pillY, tw + pad * 2, fontPx + pad * 2);
      ctx.fillStyle = fg;
      ctx.fillText(text, tx, ty);
      ctx.restore();
    };
    applyTransform(zoom * dpr, 0, 0, zoom * dpr, -panX * zoom * dpr, -panY * zoom * dpr);

    // FT-010: Viewport culling bounds (logical CSS dimensions in world coordinates with margin)
    const cullMargin = 64; // px margin in world space
    const vpLeft = panX - cullMargin;
    const vpTop = panY - cullMargin;
    const vpRight = panX + cssWidth / zoom + cullMargin;
    const vpBottom = panY + cssHeight / zoom + cullMargin;

    /** Returns true if a world-space AABB is within (or overlaps) the viewport. */
    const inViewport = (wx: number, wy: number, ww: number, wh: number) =>
      wx + ww > vpLeft && wx < vpRight && wy + wh > vpTop && wy < vpBottom;

    /** Returns true if a world-space point is within the viewport. */
    const pointInViewport = (wx: number, wy: number) =>
      wx > vpLeft && wx < vpRight && wy > vpTop && wy < vpBottom;

    let visibleCount = 0;
    let totalCount = 0;
    let visibleZones = 0;
    let totalZones = 0;
    let visibleEntities = 0;
    let totalEntities = 0;
    let visibleTiles = 0;
    let totalTiles = 0;

    // Drag preview offset (grid cells → world pixels)
    const isDragging = dragMove.current?.active ?? false;
    const dragDX = isDragging ? snapDelta.current.dx : 0;
    const dragDY = isDragging ? snapDelta.current.dy : 0;

    // FT-021: When more than 50 objects are selected, use simplified selection rendering
    // (outline rectangles only) to avoid per-object highlight overhead on large selections.
    const selTotal = getSelectionCount(selection);
    const simplifiedSelection = selTotal > LARGE_SELECTION_THRESHOLD;

    // Resize preview state
    const isResizing = resizeMove.current?.active ?? false;
    const resizeResult = resizeMove.current?.lastResult;
    const resizeZoneId = resizeMove.current?.zoneId;

    // Grid — F-e88cd381: cull grid lines to visible viewport indices
    if (showGrid) {
      const gridRange = computeVisibleGridRange(
        project.map.gridWidth,
        project.map.gridHeight,
        tileSize,
        vpLeft,
        vpTop,
        vpRight,
        vpBottom,
        zoom,
      );
      if (gridRange) {
        ctx.strokeStyle = palette.gridLine;
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        for (let x = gridRange.startX; x <= gridRange.endX; x += gridRange.step) {
          const wx = x * tileSize;
          ctx.moveTo(wx, gridRange.minWorldY);
          ctx.lineTo(wx, gridRange.maxWorldY);
        }
        for (let y = gridRange.startY; y <= gridRange.endY; y += gridRange.step) {
          const wy = y * tileSize;
          ctx.moveTo(gridRange.minWorldX, wy);
          ctx.lineTo(gridRange.maxWorldX, wy);
        }
        ctx.stroke();
      }
    }

    // Tile layers — ground art beneath the authoring overlays. Image-backed when
    // a tileset declares an imagePath (sliced by row/col from its sprite sheet),
    // colored-rect fallback otherwise (mirrors renderer-2d's TileLayerRenderer
    // scheme). Unknown tile ids are skipped. Drawn over the grid, under zones.
    if (showTiles && sortedLayers.length > 0) {
      const prevSmoothing = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false; // crisp pixel-art tile scaling

      // Draw one tile cell — image-backed if available, colored-rect fallback otherwise.
      const drawTileCell = (def: TileDefinition, tileset: Tileset, dx: number, dy: number) => {
        const img = tileset.imagePath ? getTileImage(tileset.imagePath) : null;
        renderTileCellToContext(ctx, def, tileset, img, dx, dy, tileSize, () => {
          markTileImageFailed(tileset.imagePath);
        });
      };

      // Active brush stroke: hide committed cells being erased + preview painted ones.
      const stroke = tilePaint.current;

      for (const layer of sortedLayers) {
        for (const placement of layer.tiles) {
          const entry = tileLookup.get(placement.tileId);
          if (!entry) continue; // tile id not in any loaded tileset
          // Erase preview: skip cells in the active erase stroke for this layer.
          if (stroke?.erasing && stroke.layerId === layer.id && stroke.cells.has(`${placement.gridX},${placement.gridY}`)) continue;
          const tid = tileHitId(layer.id, placement);
          totalCount++;
          totalTiles++;
          if (hiddenIds.has(tid)) continue;
          const tileSelected = tileMatchesSelection(layer.id, placement, selectedTileSet);
          const gx = placement.gridX + (tileSelected && isDragging ? dragDX : 0);
          const gy = placement.gridY + (tileSelected && isDragging ? dragDY : 0);
          const dx = gx * tileSize;
          const baseY = gy * tileSize;
          // Cull against viewport BEFORE elevation lookup (elevationDrawOffset is clamped to -8..+8 px).
          if (!inViewport(dx, baseY - 8, tileSize, tileSize + 16)) continue;
          const dy = baseY + elevationDrawOffset(elevationIndex.get(gx, gy));
          if (!inViewport(dx, dy, tileSize, tileSize)) continue;
          visibleCount++;
          visibleTiles++;
          drawTileCell(entry.def, entry.tileset, dx, dy);
          if (tileSelected) {
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = (simplifiedSelection ? 1.5 : 2) / zoom;
            ctx.strokeRect(dx, dy, tileSize, tileSize);
          }
        }
      }

      // Paint preview: draw the in-progress stroke's cells on top of committed tiles.
      if (stroke && !stroke.erasing && stroke.tileId) {
        const entry = tileLookup.get(stroke.tileId);
        if (entry) {
          for (const c of stroke.cells.values()) {
            const dx = c.gridX * tileSize;
            const baseY = c.gridY * tileSize;
            if (!inViewport(dx, baseY - 8, tileSize, tileSize + 16)) continue;
            const dy = baseY + elevationDrawOffset(elevationIndex.get(c.gridX, c.gridY));
            if (!inViewport(dx, dy, tileSize, tileSize)) continue;
            drawTileCell(entry.def, entry.tileset, dx, dy);
          }
        }
      }

      // Erase preview: outline the cells the stroke will clear.
      if (stroke?.erasing) {
        ctx.strokeStyle = 'rgba(255,80,80,0.9)';
        ctx.lineWidth = 2 / zoom;
        for (const c of stroke.cells.values()) {
          const dx = c.gridX * tileSize;
          const baseY = c.gridY * tileSize;
          if (!inViewport(dx, baseY - 8, tileSize, tileSize + 16)) continue;
          const dy = baseY + elevationDrawOffset(elevationIndex.get(c.gridX, c.gridY));
          if (!inViewport(dx, dy, tileSize, tileSize)) continue;
          ctx.strokeRect(dx + 1 / zoom, dy + 1 / zoom, tileSize - 2 / zoom, tileSize - 2 / zoom);
        }
      }

      ctx.imageSmoothingEnabled = prevSmoothing;
    } else if ((project.tileLayers?.length ?? 0) > 0) {
      totalTiles = (project.tileLayers ?? []).reduce((sum, l) => sum + l.tiles.length, 0);
    }

    // Connections (edge-anchored with visual states)
    if (showConnections) {
      // Build override map for drag/resize preview geometry
      const zoneOverrides = new Map<string, { gridX: number; gridY: number; gridWidth: number; gridHeight: number }>();
      for (const zone of project.zones) {
        if (isResizing && zone.id === resizeZoneId && resizeResult) {
          zoneOverrides.set(zone.id, resizeResult);
        } else if (isDragging && selectedZoneSet.has(zone.id)) {
          zoneOverrides.set(zone.id, { gridX: zone.gridX + dragDX, gridY: zone.gridY + dragDY, gridWidth: zone.gridWidth, gridHeight: zone.gridHeight });
        }
      }

      for (const conn of project.connections) {
        const endpoints = getConnectionEndpoints(conn, project.zones, tileSize, zoneOverrides, zoneMap);
        if (!endpoints) continue;

        const isHovered = hoveredConnection.current?.from === conn.fromZoneId && hoveredConnection.current?.to === conn.toZoneId;
        const isSelConn = selectedConnection?.from === conn.fromZoneId && selectedConnection?.to === conn.toZoneId;
        const kindStyle = getKindStyle(conn.kind);

        // Visual state
        if (isSelConn) {
          ctx.strokeStyle = tokenAccent;
          ctx.lineWidth = 3 / zoom;
        } else if (isHovered) {
          ctx.strokeStyle = resolveCssColor(kindStyle.hoverColor, '#8b949e');
          ctx.lineWidth = 2 / zoom;
        } else {
          ctx.strokeStyle = resolveCssColor(kindStyle.color, '#8b949e');
          ctx.lineWidth = 1 / zoom;
        }

        // Dashing: condition overrides kind dash
        if (conn.condition && !isSelConn) {
          ctx.setLineDash([6 / zoom, 4 / zoom]);
        } else if (!isSelConn && kindStyle.dash) {
          ctx.setLineDash(kindStyle.dash.map((d) => d / zoom));
        }

        ctx.beginPath();
        ctx.moveTo(endpoints.fx, endpoints.fy);
        ctx.lineTo(endpoints.tx, endpoints.ty);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrowhead for non-bidirectional connections
        if (!conn.bidirectional) {
          const dx = endpoints.tx - endpoints.fx;
          const dy = endpoints.ty - endpoints.fy;
          const len = Math.sqrt(dx * dx + dy * dy);
          if (len > 0) {
            const ux = dx / len;
            const uy = dy / len;
            const arrowSize = 8 / zoom;
            const ax = endpoints.tx;
            const ay = endpoints.ty;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(ax - ux * arrowSize + uy * arrowSize * 0.5, ay - uy * arrowSize - ux * arrowSize * 0.5);
            ctx.lineTo(ax - ux * arrowSize - uy * arrowSize * 0.5, ay - uy * arrowSize + ux * arrowSize * 0.5);
            ctx.closePath();
            ctx.fillStyle = ctx.strokeStyle;
            ctx.fill();
          }
        }

        // Label at midpoint when zoomed in enough
        if (conn.label && zoom > 0.3) {
          const mid = connectionMidpoint(endpoints);
          const fontSize = Math.max(8, Math.min(12, 10 / zoom));
          ctx.save();
          ctx.font = `${fontSize / zoom}px 'Segoe UI', system-ui, sans-serif`;
          const textW = ctx.measureText(conn.label).width;
          const pad = 3 / zoom;
          ctx.fillStyle = tokenElevated;
          ctx.fillRect(mid.mx - textW / 2 - pad, mid.my - fontSize / zoom / 2 - pad, textW + pad * 2, fontSize / zoom + pad * 2);
          ctx.fillStyle = tokenTextPrimary;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(conn.label, mid.mx, mid.my);
          ctx.restore();
        }
      }
    }

    // Zones
    const colors = palette.zoneColors;
    for (const zone of project.zones) {
      totalCount++;
      totalZones++;
      // FT-009: skip hidden zones
      if (hiddenIds.has(zone.id)) continue;
      const selected = selectedZoneSet.has(zone.id);
      const isResizeTarget = isResizing && zone.id === resizeZoneId && resizeResult;
      const offX = selected && isDragging && !isResizeTarget ? dragDX : 0;
      const offY = selected && isDragging && !isResizeTarget ? dragDY : 0;
      const zx = isResizeTarget ? resizeResult.gridX : zone.gridX + offX;
      const zy = isResizeTarget ? resizeResult.gridY : zone.gridY + offY;
      const zw = isResizeTarget ? resizeResult.gridWidth : zone.gridWidth;
      const zh = isResizeTarget ? resizeResult.gridHeight : zone.gridHeight;
      const x = zx * tileSize;
      const y = zy * tileSize;
      const w = zw * tileSize;
      const h = zh * tileSize;

      // FT-010: viewport culling
      if (!inViewport(x, y, w, h)) continue;
      visibleCount++;
      visibleZones++;

      const color = resolveZoneBaseHex(zone.parentDistrictId, project.districts, colors, districtIndexMap);

      const hovered = zone.id === hoveredZoneId || zone.id === speedPanelPick?.hoveredZoneId;

      // FT-021 / F-f238aaf3: paint zone fill & stroke with normalized 8-digit hex alpha
      paintZoneBox(ctx, color, { x, y, w, h }, { selected, hovered, simplifiedSelection, tokenAccent, zoom });

      // Zone label on elevated pill (F-407b7c74: leftover of F-ce49d7e0)
      const fontSize = Math.max(9, Math.min(14, 11 / zoom));
      ctx.font = `${fontSize}px monospace`;
      const labelX = x + 4 / zoom;
      const labelY = y + (fontSize + 3) / zoom;
      fillLabelPill(zone.name, labelX, labelY, selected ? tokenTextPrimary : tokenTextMuted);

      // ED-FT-003: elevation badge (e.g. "+12m" or "-4m..+8m") on the same
      // elevated pill as zone names (F-b42da805 leftover of F-407b7c74).
      if (showElevation && (zone.elevation != null || zone.elevationRange != null)) {
        let text = '';
        if (zone.elevationRange) {
          const { floor, ceiling } = zone.elevationRange;
          text = `${floor}m\u2192${ceiling}m`;
        } else if (zone.elevation != null) {
          const sign = zone.elevation >= 0 ? '+' : '';
          text = `${sign}${zone.elevation}m`;
        }
        if (text) {
          const badgeFont = Math.max(8, Math.min(12, 10 / zoom));
          ctx.font = `${badgeFont}px monospace`;
          const tw = ctx.measureText(text).width;
          const tx = x + w - tw - 5 / zoom;
          const ty = y + 2 / zoom + badgeFont;
          fillLabelPill(text, tx, ty, tokenAccentText);
        }
      }
    }

    // District name labels at zone centroids
    if (zoom > 0.25) {
      for (const d of project.districts) {
        if (d.zoneIds.length === 0) continue;
        const dzones = d.zoneIds.map((zid) => zoneMap.get(zid)).filter(Boolean);
        if (dzones.length === 0) continue;
        let sumX = 0, sumY = 0;
        for (const z of dzones) {
          sumX += (z!.gridX + z!.gridWidth / 2) * tileSize;
          sumY += (z!.gridY + z!.gridHeight / 2) * tileSize;
        }
        const cx = sumX / dzones.length;
        const cy = sumY / dzones.length;
        const fs = Math.max(16, 24 / zoom);
        ctx.font = `bold ${fs}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = palette.watermark;
        ctx.fillText(d.name, cx, cy);
        ctx.textAlign = 'start';
      }
    }

    // Town markers — under the props layer (F-5515c044). Distinct glyph/color per kind.
    if (showTown) {
      const townDrag = (id: string, kind: SelectionKind) =>
        isSel(selection, kind, id) && isDragging;
      for (const m of collectTownMarkers(project, tileSize)) {
        totalCount++;
        if (hiddenIds.has(m.id)) continue;
        const dx = townDrag(m.id, m.type) ? dragDX * tileSize : 0;
        const dy = townDrag(m.id, m.type) ? dragDY * tileSize : 0;
        const x = m.x + dx;
        const y = m.y + dy;
        const selected = isSel(selection, m.type, m.id);
        const townColor = palette.townColors[m.type] ?? resolveCssColor(m.color, TOWN_MARKER_FALLBACKS[m.type]);
        if (m.w != null && m.h != null) {
          if (!inViewport(x, y, m.w, m.h)) continue;
          visibleCount++;
          ctx.fillStyle = townColor;
          ctx.globalAlpha = 0.55;
          ctx.fillRect(x, y, m.w, m.h);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = selected ? tokenAccent : palette.canvasStroke;
          ctx.lineWidth = (selected ? 2 : 1) / zoom;
          ctx.strokeRect(x, y, m.w, m.h);
          if (zoom > 0.35) {
            ctx.font = `${8 / zoom}px monospace`;
            fillLabelPill(m.label, x + 4 / zoom, y + 10 / zoom, tokenTextMuted);
          }
        } else {
          if (!pointInViewport(x, y)) continue;
          visibleCount++;
          const s = 5 / zoom;
          ctx.fillStyle = townColor;
          ctx.beginPath();
          if (m.type === 'market') {
            ctx.arc(x, y, s, 0, Math.PI * 2);
          } else if (m.type === 'station') {
            ctx.moveTo(x, y - s);
            ctx.lineTo(x + s, y + s);
            ctx.lineTo(x - s, y + s);
            ctx.closePath();
          } else if (m.type === 'hub') {
            ctx.moveTo(x, y - s);
            ctx.lineTo(x + s * 0.7, y - s * 0.2);
            ctx.lineTo(x + s * 0.7, y + s * 0.7);
            ctx.lineTo(x, y + s);
            ctx.lineTo(x - s * 0.7, y + s * 0.7);
            ctx.lineTo(x - s * 0.7, y - s * 0.2);
            ctx.closePath();
          } else {
            ctx.rect(x - s, y - s, s * 2, s * 2);
          }
          ctx.fill();
          ctx.strokeStyle = selected ? tokenAccent : palette.markerOutline;
          ctx.lineWidth = (selected ? 2 : 1) / zoom;
          ctx.stroke();
          if (zoom > 0.4) {
            ctx.font = `${8 / zoom}px monospace`;
            fillLabelPill(m.label, x + 8 / zoom, y + 3 / zoom, tokenTextMuted);
          }
        }
      }
    }

    // Props — placed furniture/objects. Image when the definition has an
    // imagePath (reusing the path-keyed image cache), else a colored box (amber =
    // interactable, slate = blocking, green = walkable). Sized by the definition's
    // width/height in tiles. Drawn under entities (NPCs stand in front of props).
    if (showProps && (project.propPlacements?.length ?? 0) > 0) {
      const prevSmoothing = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      for (const pp of project.propPlacements) {
        const def = propDefs.get(pp.propId);
        if (!def) continue; // orphan placement (definition removed) — skip
        totalCount++;
        if (hiddenIds.has(pp.id)) continue;
        const selected = isSel(selection, 'prop', pp.id);
        const canDrag = selected && isDragging;
        const px = (pp.gridX + (canDrag ? dragDX : 0)) * tileSize;
        const py = (pp.gridY + (canDrag ? dragDY : 0)) * tileSize;
        const pw = Math.max(1, def.width) * tileSize;
        const ph = Math.max(1, def.height) * tileSize;
        if (!inViewport(px, py, pw, ph)) continue;
        visibleCount++;
        const img = def.imagePath ? getTileImage(def.imagePath) : null;
        let drewPropImg = false;
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          try {
            ctx.drawImage(img, px, py, pw, ph);
            drewPropImg = true;
          } catch {
            markTileImageFailed(def.imagePath);
          }
        }
        if (!drewPropImg) {
          ctx.fillStyle = def.interactable ? 'rgba(210,153,34,0.55)' : (!def.walkable ? 'rgba(110,118,129,0.55)' : 'rgba(63,185,80,0.4)');
          ctx.fillRect(px, py, pw, ph);
          ctx.strokeStyle = palette.canvasStroke;
          ctx.lineWidth = 1 / zoom;
          ctx.strokeRect(px, py, pw, ph);
        }
        if (selected) {
          ctx.strokeStyle = tokenAccent;
          ctx.lineWidth = (simplifiedSelection ? 1.5 : 2) / zoom;
          ctx.strokeRect(px, py, pw, ph);
        }
      }
      ctx.imageSmoothingEnabled = prevSmoothing;
    } else if ((project.tileLayers?.length ?? 0) > 0) {
      totalTiles = (project.tileLayers ?? []).reduce((sum, l) => sum + l.tiles.length, 0);
    }

    // Entities
    if (showEntities) {
      for (const ep of project.entityPlacements) {
        totalCount++;
        totalEntities++;
        if (hiddenIds.has(ep.entityId)) continue;
        const zone = zoneMap.get(ep.zoneId);
        if (!zone) continue;
        const selected = isSel(selection, 'entity', ep.entityId);
        const canDrag = selected && isDragging && ep.gridX != null && ep.gridY != null;
        const x = ((ep.gridX ?? zone.gridX + 2) + (canDrag ? dragDX : 0)) * tileSize;
        const y = ((ep.gridY ?? zone.gridY + 2) + (canDrag ? dragDY : 0)) * tileSize;
        if (!pointInViewport(x, y)) continue;
        visibleCount++;
        visibleEntities++;
        ctx.fillStyle = palette.roleColors[ep.role] ?? tokenTextMuted;
        ctx.beginPath();
        const radius = (ep.role === 'boss' ? 8 : 5) / zoom;
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = palette.markerOutline;
        ctx.lineWidth = 1 / zoom;
        ctx.stroke();
        // Selection ring (FT-021: simplified = outline rect instead of ring for large selections)
        if (selected) {
          if (simplifiedSelection) {
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = 1.5 / zoom;
            const r2 = radius + 3 / zoom;
            ctx.strokeRect(x - r2, y - r2, r2 * 2, r2 * 2);
          } else {
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = 2 / zoom;
            ctx.beginPath();
            ctx.arc(x, y, radius + 3 / zoom, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.font = `${9 / zoom}px monospace`;
        fillLabelPill(ep.entityId, x + 10 / zoom, y + 3 / zoom, tokenTextMuted);
      }
    } else {
      totalEntities = project.entityPlacements.length;
    }

    // Landmarks
    if (showLandmarks) {
      for (const lm of project.landmarks) {
        totalCount++;
        if (hiddenIds.has(lm.id)) continue;
        const zone = zoneMap.get(lm.zoneId);
        if (!zone) continue;
        const selected = isSel(selection, 'landmark', lm.id);
        const x = (lm.gridX + (selected && isDragging ? dragDX : 0)) * tileSize;
        const y = (lm.gridY + (selected && isDragging ? dragDY : 0)) * tileSize;
        if (!pointInViewport(x, y)) continue;
        visibleCount++;
        const s = 6 / zoom;
        ctx.fillStyle = palette.landmark;
        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.lineTo(x + s * 5 / 6, y);
        ctx.lineTo(x, y + s);
        ctx.lineTo(x - s * 5 / 6, y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = palette.markerOutline;
        ctx.lineWidth = 1 / zoom;
        ctx.stroke();
        // Selection ring (FT-021: simplified = outline rect for large selections)
        if (selected) {
          if (simplifiedSelection) {
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = 1.5 / zoom;
            const r2 = s + 2 / zoom;
            ctx.strokeRect(x - r2, y - r2, r2 * 2, r2 * 2);
          } else {
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = 2 / zoom;
            ctx.beginPath();
            ctx.arc(x, y, s + 2 / zoom, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.font = `${9 / zoom}px monospace`;
        fillLabelPill(lm.name, x + 8 / zoom, y + 3 / zoom, palette.landmarkText);
      }
    }

    // Items — small cyan marker (F-df71e70a)
    for (const ip of project.itemPlacements ?? []) {
      totalCount++;
      if (hiddenIds.has(ip.itemId)) continue;
      const zone = zoneMap.get(ip.zoneId);
      if (!zone) continue;
      const selected = isSel(selection, 'item', ip.itemId);
      const canDrag = selected && isDragging && ip.gridX != null && ip.gridY != null;
      const x = ((ip.gridX ?? zone.gridX + 2) + (canDrag ? dragDX : 0)) * tileSize;
      const y = ((ip.gridY ?? zone.gridY + 2) + (canDrag ? dragDY : 0)) * tileSize;
      if (!pointInViewport(x, y)) continue;
      visibleCount++;
      const s = 4 / zoom;
      ctx.fillStyle = palette.item;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s, y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = selected ? tokenAccent : palette.markerOutline;
      ctx.lineWidth = (selected ? 2 : 1) / zoom;
      ctx.stroke();
      if (zoom > 0.4) {
        ctx.font = `${8 / zoom}px monospace`;
        fillLabelPill(ip.name ?? ip.itemId, x + 8 / zoom, y + 3 / zoom, tokenTextMuted);
      }
    }

    // Spawn points
    if (showSpawns) {
      for (const sp of project.spawnPoints) {
        totalCount++;
        if (hiddenIds.has(sp.id)) continue;
        const selected = isSel(selection, 'spawn', sp.id);
        const x = (sp.gridX + (selected && isDragging ? dragDX : 0)) * tileSize;
        const y = (sp.gridY + (selected && isDragging ? dragDY : 0)) * tileSize;
        if (!pointInViewport(x, y)) continue;
        visibleCount++;
        const s = 4 / zoom;
        ctx.fillStyle = palette.spawn;
        ctx.fillRect(x - s, y - s, s * 2, s * 2);
        ctx.strokeStyle = palette.markerOutline;
        ctx.lineWidth = 1 / zoom;
        ctx.strokeRect(x - s, y - s, s * 2, s * 2);
        // Selection ring (FT-021: simplified = thin outline for large selections)
        if (selected) {
          ctx.strokeStyle = tokenAccent;
          ctx.lineWidth = (simplifiedSelection ? 1.5 : 2) / zoom;
          ctx.strokeRect(x - s - 2 / zoom, y - s - 2 / zoom, s * 2 + 4 / zoom, s * 2 + 4 / zoom);
        }
        ctx.font = `${9 / zoom}px monospace`;
        fillLabelPill('SPAWN', x + 8 / zoom, y + 3 / zoom, tokenTextMuted);
      }
    }

    // Encounter anchors (red diamond at zone center)
    for (const enc of project.encounterAnchors) {
      totalCount++;
      if (hiddenIds.has(enc.id)) continue;
      const zone = zoneMap.get(enc.zoneId);
      if (!zone) continue;
      const selected = isSel(selection, 'encounter', enc.id);
      const cx = (zone.gridX + zone.gridWidth / 2) * tileSize;
      const cy = (zone.gridY + zone.gridHeight / 2) * tileSize;
      if (!pointInViewport(cx, cy)) continue;
      visibleCount++;
      // Offset multiple encounters in same zone (O(1) via memoized layout index)
      const slot = encounterLayoutIndex.get(enc);
      const ox = slot ? (slot.index - (slot.count - 1) / 2) * 8 / zoom : 0;
      const s = 6 / zoom;
      // Color by encounter type
      const typeColor = enc.encounterType === 'boss' ? palette.danger
        : enc.encounterType === 'ambush' ? palette.warning
        : enc.encounterType === 'patrol' ? palette.warningText
        : palette.danger;
      ctx.fillStyle = typeColor;
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy - s);
      ctx.lineTo(cx + ox + s, cy);
      ctx.lineTo(cx + ox, cy + s);
      ctx.lineTo(cx + ox - s, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = selected ? tokenAccent : palette.markerOutline;
      ctx.lineWidth = (selected ? 2 : 1) / zoom;
      ctx.stroke();
      // Type label at zoom > 0.4
      if (zoom > 0.4) {
        ctx.font = `${8 / zoom}px monospace`;
        fillLabelPill(enc.encounterType, cx + ox, cy + s + 10 / zoom, tokenTextMuted, 'center');
      }
    }

    // Ambient overlays
    if (showAmbient) {
      for (const al of project.ambientLayers) {
        for (const azId of al.zoneIds) {
          const zone = zoneMap.get(azId);
          if (!zone) continue;
          const x = zone.gridX * tileSize;
          const y = zone.gridY * tileSize;
          const w = zone.gridWidth * tileSize;
          const h = zone.gridHeight * tileSize;
          ctx.fillStyle = colorToRgba(al.color, al.intensity * 0.3, '#888888');
          ctx.fillRect(x, y, w, h);
        }
      }
    }

    // Resize handles (world-space, single zone selected)
    if (activeTool === 'select') {
      const singleZoneId = getSelectedZoneId(selection);
      if (singleZoneId) {
        const szone = zoneMap.get(singleZoneId);
        if (szone) {
          const hZone = isResizing && singleZoneId === resizeZoneId && resizeResult
            ? resizeResult
            : { gridX: szone.gridX, gridY: szone.gridY, gridWidth: szone.gridWidth, gridHeight: szone.gridHeight };
          const handles = getHandles(hZone);
          const hRadius = HANDLE_SCREEN_RADIUS / zoom;
          for (const h of handles) {
            const hx = h.gx * tileSize;
            const hy = h.gy * tileSize;
            ctx.beginPath();
            ctx.arc(hx, hy, hRadius, 0, Math.PI * 2);
            ctx.fillStyle = tokenTextPrimary;
            ctx.fill();
            ctx.strokeStyle = tokenAccent;
            ctx.lineWidth = 2 / zoom;
            ctx.stroke();
          }
        }
      }
    }

    // Snap guide lines (world-space) — drag and resize
    if ((isDragging || isResizing) && activeGuides.current.length > 0) {
      ctx.strokeStyle = SNAP_GUIDE_COLOR === 'var(--wf-snap-guide)'
        ? palette.snapGuide
        : resolveCssColor(SNAP_GUIDE_COLOR, '#22d3ee');
      ctx.lineWidth = 1 / zoom;
      ctx.setLineDash([4 / zoom, 4 / zoom]);
      for (const guide of activeGuides.current) {
        ctx.beginPath();
        if (guide.axis === 'x') {
          ctx.moveTo(guide.value * tileSize, guide.from * tileSize);
          ctx.lineTo(guide.value * tileSize, guide.to * tileSize);
        } else {
          ctx.moveTo(guide.from * tileSize, guide.value * tileSize);
          ctx.lineTo(guide.to * tileSize, guide.value * tileSize);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // FT-007: Connection preview line while in connection tool or Speed Panel spatial pick
    const pickPreview = computePickPreviewLine(speedPanelPick, project, tileSize, viewport);
    if (pickPreview) {
      drawPickPreviewLine(ctx, pickPreview, zoom, {
        valid: palette.snapGuide,
        error: palette.danger,
      });
    } else if (activeTool === 'connection' && connectionStart && connectionCursor.current) {
      const sourceZone = zoneMap.get(connectionStart);
      if (sourceZone) {
        const srcCx = (sourceZone.gridX + sourceZone.gridWidth / 2) * tileSize;
        const srcCy = (sourceZone.gridY + sourceZone.gridHeight / 2) * tileSize;
        const curWorld = {
          x: connectionCursor.current.sx / zoom + panX,
          y: connectionCursor.current.sy / zoom + panY,
        };
        ctx.strokeStyle = palette.snapGuide;
        ctx.lineWidth = 2 / zoom;
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(srcCx, srcCy);
        ctx.lineTo(curWorld.x, curWorld.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Speed Panel active target highlight (temporary view state only)
    if (showSpeedPanel && speedPanelContext) {
      const scopeHl = computeScopeTargetHighlight(speedPanelContext, project, tileSize);
      if (scopeHl) {
        drawScopeTargetHighlight(ctx, scopeHl, zoom, tokenAccent);
      }
    }

    // F-dd30045a / F-c4b79755: Asset drag-and-drop target highlight ring + pill
    if (assetDropPreview) {
      const hl = assetDropPreview.highlight;
      ctx.save();
      ctx.strokeStyle = tokenAccent;
      ctx.lineWidth = 3 / zoom;
      ctx.setLineDash([6 / zoom, 3 / zoom]);
      if (hl.shape === 'rect') {
        ctx.fillStyle = colorToRgba(tokenAccent, 0.16, '#58a6ff');
        ctx.fillRect(hl.x, hl.y, hl.w, hl.h);
        ctx.strokeRect(hl.x, hl.y, hl.w, hl.h);
        ctx.setLineDash([]);
        ctx.font = `${11 / zoom}px monospace`;
        fillLabelPill(assetDropPreview.summary, hl.x + 6 / zoom, hl.y - 6 / zoom, tokenAccentText);
      } else {
        const ringR = 12 / zoom;
        ctx.beginPath();
        ctx.arc(hl.x, hl.y, ringR, 0, Math.PI * 2);
        ctx.fillStyle = colorToRgba(tokenAccent, 0.2, '#58a6ff');
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = `${11 / zoom}px monospace`;
        fillLabelPill(assetDropPreview.summary, hl.x + 14 / zoom, hl.y - 8 / zoom, tokenAccentText);
      }
      ctx.restore();
    }

    // Reset transform for screen-space overlays (logical CSS pixels scaled by DPR)
    applyTransform(dpr, 0, 0, dpr, 0, 0);

    // Box-select rectangle (screen-space)
    if (boxSelect.current) {
      const { startX, startY, curX, curY } = boxSelect.current;
      ctx.strokeStyle = tokenAccent;
      ctx.fillStyle = colorToRgba(tokenAccent, 0.15, '#4a9eff');
      ctx.lineWidth = 1;
      const rx = Math.min(startX, curX);
      const ry = Math.min(startY, curY);
      const rw = Math.abs(curX - startX);
      const rh = Math.abs(curY - startY);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // Selection count badge (screen-space)
    const selCount = getSelectionCount(selection);
    if (selCount > 1) {
      const label = `${selCount} selected`;
      ctx.font = '11px monospace';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = tokenElevated;
      ctx.fillRect(8, 8, tw + 12, 20);
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(8, 8, tw + 12, 20);
      ctx.fillStyle = tokenAccentText;
      ctx.fillText(label, 14, 22);
    }

    // FT-010: Performance stats overlay
    const frameElapsedMs = Math.max(0, performance.now() - renderStart);
    if (showPerfStats) {
      const renderMs = frameElapsedMs.toFixed(1);
      const lines = [
        `Visible: ${visibleCount} / ${totalCount}`,
        `Render: ${renderMs}ms`,
        `Zoom: ${(zoom * 100).toFixed(0)}%`,
      ];
      ctx.font = '10px monospace';
      const statsY = selCount > 1 ? 36 : 8;
      const lineH = 14;
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      ctx.fillStyle = tokenElevated;
      ctx.fillRect(8, statsY, maxW + 12, lines.length * lineH + 6);
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(8, statsY, maxW + 12, lines.length * lineH + 6);
      ctx.fillStyle = tokenAccentText;
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], 14, statsY + 14 + i * lineH);
      }
    }

    // F-bd86ec1b: Capture truthful Canvas2D diagnostics for the live HUD when enabled.
    if (showRendererDiagnostics) {
      const nextDiag = {
        visibleZones,
        totalZones,
        visibleEntities,
        totalEntities,
        visibleTiles,
        totalTiles,
        backingWidth: canvas.width,
        backingHeight: canvas.height,
        tileCacheSize: tileImages.current.size,
        lastDrawMs: Number(frameElapsedMs.toFixed(1)),
      };
      setDiagMetrics((prev) => (
        prev &&
        prev.visibleZones === nextDiag.visibleZones &&
        prev.totalZones === nextDiag.totalZones &&
        prev.visibleEntities === nextDiag.visibleEntities &&
        prev.totalEntities === nextDiag.totalEntities &&
        prev.visibleTiles === nextDiag.visibleTiles &&
        prev.totalTiles === nextDiag.totalTiles &&
        prev.backingWidth === nextDiag.backingWidth &&
        prev.backingHeight === nextDiag.backingHeight &&
        prev.tileCacheSize === nextDiag.tileCacheSize &&
        prev.lastDrawMs === nextDiag.lastDrawMs
          ? prev
          : nextDiag
      ));
    }
    void tokenOverlay;
  // EU-007: All deps are reactive store slices or memoized indices that affect rendering.
  }, [project, zoneMap, elevationIndex, tileLookup, sortedLayers, propDefs, encounterLayoutIndex, districtIndexMap, selectedZoneSet, selectedTileSet, showGrid, showConnections, showEntities, showLandmarks, showSpawns, showTown, showTiles, showProps, showAmbient, selection, selectedConnection, hoveredZoneId, tileSize, viewport, activeTool, connectionStart, showSpeedPanel, speedPanelContext, speedPanelPick, hiddenIds, showPerfStats, showRendererDiagnostics, showElevation, getTileImage, tileImageTick, tilePaintTick, assetDropPreview]);

  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    drawRef.current();
  }, [draw]);

  // Bind DOM resize/theme observers and window resize listener once on mount.
  useEffect(() => {
    const handle = () => drawRef.current();
    window.addEventListener('resize', handle);
    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && canvasRef.current) {
      resizeObs = new ResizeObserver(() => drawRef.current());
      resizeObs.observe(canvasRef.current);
    }
    let obs: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
      obs = new MutationObserver(() => {
        clearCssVarCache();
        drawRef.current();
      });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    return () => {
      window.removeEventListener('resize', handle);
      resizeObs?.disconnect();
      obs?.disconnect();
    };
  }, []);

  // EU-014: Reset drag state refs on unmount to prevent stale state if component remounts
  useEffect(() => {
    return () => {
      dragMove.current = null;
      resizeMove.current = null;
      boxSelect.current = null;
      zonePaintStart.current = null;
      isPanning.current = false;
      panStart.current = null;
      spaceHeld.current = false;
      activeGuides.current = [];
      snapDelta.current = { dx: 0, dy: 0 };
    };
  }, []);

  // --- Keyboard events (delegated to hotkeys.ts) ---
  // ED-A-003 / ED-A-010: Keep the handler identity stable so we register window
  // listeners exactly ONCE (not every render). Latest store/prop values flow
  // through a ref, and zustand actions are read via `getState()` at call time —
  // both are stable, so the effect's dep array is empty and listeners never
  // thrash during re-render storms.
  const hotkeyCtxRef = useRef<HotkeyContext | null>(null);

  // ED-A-010: HotkeyContext object was previously constructed inline in the effect
  // on every dep change. Now it's rebuilt once per render into a ref — no listener
  // churn, and dispatchHotkey() always sees current values.
  hotkeyCtxRef.current = {
    selection, selectedConnection, project,
    showEntities, showLandmarks, showSpawns, showTown, showProps, showTiles, hiddenIds,
    // F-340b4aff: defense-in-depth — dispatchHotkey itself refuses to act
    // while a modal/search overlay is open. The primary guard (below, in
    // onKeyDown) reads live store state at event time so it can never be
    // stale; this ref-snapshotted copy only needs to protect a caller that
    // skips that primary guard.
    activeModal: useModalStore.getState().activeModal,
    showSearch: useEditorStore.getState().showSearch,
    clearSelection, selectAll, moveSelected, removeSelected, removeConnection,
    duplicateSelected, setShowSearch, setRightTab, setRightCollapsed, setTool,
    showSpeedPanel, showContextMenu: contextMenu !== null, closeSpeedPanel,
    undo: () => useProjectStore.getState().undo(),
    redo: () => useProjectStore.getState().redo(),
    copySelection: useEditorStore.getState().copySelection,
    setConnectionStart,
    focusZone: (zoneId: string) => {
      const zone = project.zones.find((z) => z.id === zoneId);
      if (!zone) return;
      selectZone(zoneId, false);
      const canvas = canvasRef.current;
      const cw = canvas?.offsetWidth || 800;
      const ch = canvas?.offsetHeight || 600;
      setViewport(centerOnZone(zone, tileSize, cw, ch));
    },
    // F-6c8800aa: this used to be a hardcoded no-op ("paste handled by
    // project-store when available") — project-store's pasteClipboard action
    // never arrived, so Ctrl+V did nothing while README/CHANGELOG/SCORECARD
    // all publicly certified it as working. Mirrors how duplicateSelected is
    // wired: commit through the project store (a single undoable action), then
    // select the newly-pasted objects, same UX as Ctrl+D.
    pasteClipboard: () => {
      const newSel = useProjectStore.getState().pasteClipboard();
      if (newSel) selectAll(newSel, false);
    },
    save: onSave,
    applyPreset: () => {
      const editor = useEditorStore.getState();
      const projectStore = useProjectStore.getState();
      const result = applyPresetFromSelection(project, editor.selection, {
        regionPresets: usePresetStore.getState().regionPresets,
        encounterPresets: usePresetStore.getState().encounterPresets,
        applyRegionPreset: projectStore.applyRegionPreset,
        createEncounterFromPreset: projectStore.createEncounterFromPreset,
        selectEncounter: editor.selectEncounter,
      });
      pushToast(result.message, result.ok ? 'success' : 'warning', 3000);
    },
    savePreset: () => {
      const editor = useEditorStore.getState();
      const result = savePresetFromSelection(project, editor.selection, {
        saveRegionPreset: usePresetStore.getState().saveRegionPreset,
        saveEncounterPreset: usePresetStore.getState().saveEncounterPreset,
      });
      pushToast(result.message, result.ok ? 'success' : 'warning', 3000);
    },
  };

  const getScreenXY = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { sx: 0, sy: 0 };
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  const visibility = { showEntities, showLandmarks, showSpawns, showConnections, showTown, showItems: true, showProps, showTiles };

  const filterHidden = useCallback((hits: import('./hit-testing.js').HitResult[]): import('./hit-testing.js').HitResult[] =>
    hits.filter((h) => !hiddenIds.has(h.id)), [hiddenIds]);
  const resolveTopVisibleHitAt = (sx: number, sy: number): HitResult | null =>
    filterHidden(findAllHitsAt(sx, sy, viewport, project, tileSize, visibility))[0] ?? null;

  const {
    openObjectContextMenu,
    upgradeContextMenuToSpeedPanel,
    startRightPointer,
    moveRightPointerHandler,
    finishRightPointer,
    handleSpeedPanelKeyTrigger,
  } = buildCanvasRightPointerHandlersFromRefs({
    canvasEl: () => canvasRef.current,
    rightClickGesture,
    rightPanStart,
    lastRightMoveEvent,
    suppressNextLeftMouseUp,
    suppressNextCanvasContextMenu,
    contextMenuHandledInPress,
    lastPointer: lastPointerRef,
    pointerOverCanvas: pointerOverCanvasRef,
    lastPointerRegion: lastPointerRegionRef,
    lastPointerStamp: lastPointerStampRef,
    lastCanvasFocusStamp: lastCanvasFocusStampRef,
    contextMenu: contextMenuRef as { current: CanvasContextMenuState | null },
    setContextMenu: (menu) => setContextMenu(menu as typeof contextMenu),
    getViewport: () => viewport,
    setViewport,
    getOptions: () => useSpeedPanelOptions.getState().options,
    getScreenXY,
    findFilteredHitAt: (sx, sy) => resolveTopVisibleHitAt(sx, sy),
    findFilteredHitsAt: (sx, sy) => filterHidden(findAllHitsAt(sx, sy, viewport, project, tileSize, visibility)),
    getMenuActionsForHit: (hit) =>
      getContextMenuActions(hit, project).map((a) => ({ id: a.id, label: a.label, icon: a.icon, description: a.description })),
    openSpeedPanel,
    getEditorEnv: () => {
      const es = useEditorStore.getState();
      return {
        activeModal: useModalStore.getState().activeModal,
        showSearch: es.showSearch,
        showSpeedPanel: es.showSpeedPanel,
        activeElement: typeof document !== 'undefined' ? document.activeElement : null,
        selection,
        selectedConnection,
        project,
        tileSize,
      };
    },
  });

  const speedPanelKeyTriggerRef = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  speedPanelKeyTriggerRef.current = handleSpeedPanelKeyTrigger;

  const spatialPickHandlers = createCanvasSpatialPickHandlers({
    getPick: () => useEditorStore.getState().speedPanelPick,
    getProject: () => project,
    findZoneIdAtGrid: (gx, gy) => findZoneAt(gx, gy)?.id ?? null,
    setPick: setSpeedPanelPick,
    getStores: productionStepStores,
    onErrorToast: (msg) => pushToast(msg, 'info', 2500),
  });
  const spatialPickKeyRef = useRef(spatialPickHandlers.handleKeyDown);
  spatialPickKeyRef.current = spatialPickHandlers.handleKeyDown;

  useEffect(() => () => {
    useEditorStore.getState().clearSpeedPanelPick();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      suppressNextCanvasContextMenu.current = false;

      // 7c9a7a87: ignore events already handled and prevented by focused widgets (trees, tablists, etc.)
      if (e.defaultPrevented) return;

      // Input/textarea/select/contentEditable fields always keep keystrokes (Tab, Enter, Space)
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;

      // A connect pick can overlap the panel. Let it cycle on Tab without
      // letting Tab reach canvas shortcuts or Enter commit a hidden merge.
      const panelOpen = useEditorStore.getState().showSpeedPanel;
      if (panelOpen && e.code !== 'Escape') {
        if (e.key === 'Tab') spatialPickKeyRef.current(e);
        return;
      }

      if (spatialPickKeyRef.current(e)) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        // F-6c1fa8ce / 7ab9ec8f: do not steal Space from focused buttons / tabs / links
        // or arm canvas pan while the context menu is open.
        if (!contextMenuRef.current && shouldArmSpacePan(e.target, document.activeElement, canvasRef.current)) {
          e.preventDefault();
          spaceHeld.current = true;
        }
        return;
      }

      if (speedPanelKeyTriggerRef.current?.(e)) {
        return;
      }

      // FT-005 & 7ab9ec8f: While the canvas context menu is open, Escape
      // dismisses it (restoring canvas focus) and all other global shortcuts
      // (Delete/Backspace, arrows, tool keys, Ctrl+A/D/Z, etc.) are blocked so
      // they cannot mutate selected objects behind the menu.
      if (contextMenuRef.current) {
        if (e.key === 'Escape' || e.code === 'Escape') {
          e.preventDefault();
          setContextMenu(null);
          canvasRef.current?.focus();
        }
        return;
      }

      // F-340b4aff: modal/overlay-aware guard. While ANY modal (Export/
      // Import/Template Manager/Save Template/Save Kit) or the search
      // overlay is open, that surface sits visually on top of the canvas —
      // return early WITHOUT calling dispatchHotkey so Delete/Backspace,
      // Ctrl+A, Ctrl+D, arrow-key nudges, and the V/Z/C/E/L/S/T/O tool
      // shortcuts can never mutate the canvas underneath it. Read live store
      // state here (not the per-render ctx ref below) so this is correct
      // even if Canvas hasn't re-rendered since the modal opened.
      if (useModalStore.getState().activeModal != null || useEditorStore.getState().showSearch) {
        return;
      }

      // Delegate to centralized dispatch — pull latest ctx from ref so the
      // handler reflects current selection/project without re-binding.
      const ctx = hotkeyCtxRef.current;
      if (!ctx) return;
      const singleKeyShortcutsEnabled = useEditorStore.getState().singleKeyShortcutsEnabled;
      const result = dispatchHotkey(e, {
        ...ctx,
        showSpeedPanel: panelOpen,
        showContextMenu: contextMenuRef.current !== null,
        singleKeyShortcutsEnabled,
      });
      if (result.handled && result.action === 'escape') {
        // Also clear canvas-local drag state
        dragMove.current = null;
        resizeMove.current = null;
        activeGuides.current = [];
        snapDelta.current = { dx: 0, dy: 0 };
      } else if (result.handled) {
        recordCanvasHotkeySessionAction(result.action);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeld.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const gridPos = (e: MouseLike) => {
    const { sx, sy } = getScreenXY(e);
    return screenToGrid(sx, sy);
  };

  const findZoneAt = (gx: number, gy: number): Zone | undefined =>
    project.zones.find((z) =>
      gx >= z.gridX && gx < z.gridX + z.gridWidth &&
      gy >= z.gridY && gy < z.gridY + z.gridHeight,
    );

  const runContextMenuAction = (actionId: string) => {
    if (!contextMenu) return;
    executeContextMenuAction(actionId, contextMenu.hit, {
      w: canvasRef.current?.clientWidth ?? 800,
      h: canvasRef.current?.clientHeight ?? 600,
    });
    setContextMenu(null);
    canvasRef.current?.focus();
  };

  // --- Check if a hit result is already selected ---
  const hitIsSelected = (hit: { type: string; id: string } | null) => {
    if (!hit) return false;
    if (hit.type === 'connection') {
      const [from, to] = hit.id.split('::');
      return selectedConnection?.from === from && selectedConnection?.to === to;
    }
    if (hit.type === 'zone' || hit.type === 'entity' || hit.type === 'landmark' || hit.type === 'spawn' || hit.type === 'encounter'
      || hit.type === 'item' || hit.type === 'market' || hit.type === 'station' || hit.type === 'building' || hit.type === 'hub' || hit.type === 'stronghold' || hit.type === 'prop' || hit.type === 'tile') {
      return isSel(selection, hit.type, hit.id);
    }
    return false;
  };

  // --- Dispatch selection for a hit result ---
  const selectHit = (hit: { type: string; id: string }, additive: boolean) => {
    if (hit.type === 'connection') {
      const [from, to] = hit.id.split('::');
      selectConnection(from, to);
    } else if (hit.type === 'zone') selectZone(hit.id, additive);
    else if (hit.type === 'entity') selectEntity(hit.id, additive);
    else if (hit.type === 'landmark') selectLandmark(hit.id, additive);
    else if (hit.type === 'spawn') selectSpawn(hit.id, additive);
    else if (hit.type === 'encounter') selectEncounter(hit.id, additive);
    else selectKind(hit.type as SelectionKind, hit.id, additive);
  };

  // --- Mouse handlers ---
  const handleMouseDown = (e: React.MouseEvent) => {
    if (isRightClickPointer(e, isMacPlatform())) {
      e.preventDefault();
      return;
    }
    suppressNextLeftMouseUp.current = false;

    // FT-005: Close context menu on non-right click
    if (contextMenu) setContextMenu(null);

    // Pan: middle mouse or space+left (right-button pan is handled on pointer events)
    if (e.button === 1 || (e.button === 0 && spaceHeld.current)) {
      e.preventDefault();
      isPanning.current = true;
      panButton.current = e.button;
      panStart.current = { x: e.clientX, y: e.clientY, panX: viewport.panX, panY: viewport.panY };
      return;
    }

    if (e.button !== 0) return;
    const { sx, sy } = getScreenXY(e);
    const { gx, gy } = screenToGrid(sx, sy);

    if (spatialPickHandlers.handleMouseDown(gx, gy, e.shiftKey)) {
      return;
    }

    if (activeTool === 'select') {
      // Resize handle priority: check before body hit-testing
      const singleZoneId = getSelectedZoneId(selection);
      if (singleZoneId) {
        const szone = project.zones.find((z) => z.id === singleZoneId);
        if (szone) {
          const handleHit = findHandleAt(sx, sy, szone, tileSize, viewport);
          if (handleHit) {
            resizeMove.current = {
              zoneId: singleZoneId, handleKind: handleHit,
              startSX: sx, startSY: sy, startGX: gx, startGY: gy,
              active: false, lastResult: null,
            };
            return;
          }
        }
      }

      // Click-cycle: find all objects at this point, cycle on repeated clicks
      const allHits = filterHidden(findAllHitsAt(sx, sy, viewport, project, tileSize, visibility));
      let hit = allHits[0] ?? null;

      if (allHits.length > 1 && lastClickPos.current) {
        const dx = sx - lastClickPos.current.sx;
        const dy = sy - lastClickPos.current.sy;
        if (Math.sqrt(dx * dx + dy * dy) < CYCLE_TOLERANCE) {
          cycleIndex.current = (cycleIndex.current + 1) % allHits.length;
          hit = allHits[cycleIndex.current];
        } else {
          cycleIndex.current = 0;
        }
      } else {
        cycleIndex.current = 0;
      }
      lastClickPos.current = { sx, sy };

      if (hit) {
        if (e.shiftKey) {
          // Additive select — toggle, no drag
          selectHit(hit, true);
        } else if (hitIsSelected(hit)) {
          // Already selected — start drag tracking (don't change selection)
          dragMove.current = { startSX: sx, startSY: sy, startGX: gx, startGY: gy, active: false, lastDX: 0, lastDY: 0 };
        } else {
          // Not selected — replace selection, start drag tracking
          selectHit(hit, false);
          dragMove.current = { startSX: sx, startSY: sy, startGX: gx, startGY: gy, active: false, lastDX: 0, lastDY: 0 };
        }
      } else {
        // No hit — start box-select
        if (!e.shiftKey) clearSelection();
        boxSelect.current = { startX: sx, startY: sy, curX: sx, curY: sy };
      }
    } else if (activeTool === 'zone-paint') {
      zonePaintStart.current = { x: gx, y: gy };
    } else if (activeTool === 'connection') {
      const zone = findZoneAt(gx, gy);
      if (zone) {
        if (connectionStart) {
          if (connectionStart !== zone.id) {
            addConnection({
              fromZoneId: connectionStart,
              toZoneId: zone.id,
              bidirectional: true,
              kind: pendingConnectionKind ?? getDefaultConnectionKind(project.mode),
            });
            setPendingConnectionKind(null);
          }
          setConnectionStart(null);
        } else {
          setConnectionStart(zone.id);
        }
      } else {
        pushToast(CANVAS_PLACEMENT_HINTS.needZone, 'info');
      }
    } else if (activeTool === 'entity-place') {
      const zone = findZoneAt(gx, gy);
      if (zone) {
        addEntity({
          entityId: nextId('entity'),
          zoneId: zone.id,
          gridX: gx, gridY: gy,
          role: getModeProfile(project.mode).defaultEntityRole as 'npc' | 'enemy' | 'merchant' | 'boss' | 'companion',
        });
      } else {
        pushToast(CANVAS_PLACEMENT_HINTS.needZone, 'info');
      }
    } else if (activeTool === 'landmark' || activeTool === 'item-place') {
      const result = applyPlacementClick(activeTool, gx, gy, project, { addLandmark, addItemPlacement });
      if (result === 'need-zone') pushToast(CANVAS_PLACEMENT_HINTS.needZone, 'info');
    } else if (activeTool === 'spawn') {
      // EUB-011: reject spawn creation if no zone found at click position
      const spawnZone = findZoneAt(gx, gy);
      if (!spawnZone) {
        console.warn('[Canvas] Spawn rejected: no zone at click position', { gx, gy });
        pushToast(CANVAS_PLACEMENT_HINTS.needZone, 'info');
        return;
      }
      addSpawnPoint({
        id: nextId('spawn'),
        zoneId: spawnZone.id,
        gridX: gx, gridY: gy,
        isDefault: project.spawnPoints.length === 0,
      });
    } else if (activeTool === 'encounter-place') {
      const zone = findZoneAt(gx, gy);
      if (zone) {
        const encType = getModeProfile(project.mode).encounterTypes[0];
        addEncounter(buildEncounterAnchor(zone.id, encType));
        recordCanvasEncounterSessionAction(encType);
      } else {
        pushToast(CANVAS_PLACEMENT_HINTS.needZone, 'info');
      }
    } else if (activeTool === 'tile-paint') {
      // Read fresh selection state — a drag must not use a stale closure.
      const ed = useEditorStore.getState();
      const erasing = ed.tileEraseMode || e.altKey;
      if (!erasing && !ed.activeTileId) {
        pushToast(CANVAS_PLACEMENT_HINTS.needTile, 'info');
        return;
      }
      const proj = useProjectStore.getState();
      // Resolve target layer: active, else first existing, else auto-create one.
      let layerId = ed.activeTileLayerId;
      if (!layerId || !(proj.project.tileLayers ?? []).some((l) => l.id === layerId)) {
        const existing = proj.project.tileLayers?.[0];
        if (existing) {
          layerId = existing.id;
        } else {
          layerId = nextId('tile-layer');
          proj.addTileLayer({ id: layerId, name: 'Tiles', zIndex: 0, tiles: [] });
        }
        ed.setActiveTileLayer(layerId);
      }
      tilePaint.current = { erasing, layerId, tileId: erasing ? null : ed.activeTileId, cells: new Map() };
      addTilePaintCell(gx, gy);
    } else if (activeTool === 'prop-place') {
      const propId = useEditorStore.getState().activePropId;
      if (!propId) {
        pushToast(CANVAS_PLACEMENT_HINTS.needProp, 'info');
        return;
      }
      const zone = findZoneAt(gx, gy);
      useProjectStore.getState().addPropPlacement({
        id: nextId('prop'),
        propId,
        gridX: gx, gridY: gy,
        zoneId: zone?.id,
      });
    }
  };

  const handleMouseUp = (e: MouseLike) => {
    if (shouldIgnoreLeftMouseUp(e, isMacPlatform(), suppressNextLeftMouseUp.current)) {
      if ((e.button ?? 0) === 0) suppressNextLeftMouseUp.current = false;
      return;
    }
    suppressNextLeftMouseUp.current = false;

    // Commit an in-progress tile brush stroke as a single undo step.
    if (tilePaint.current) {
      const stroke = tilePaint.current;
      tilePaint.current = null;
      const edits = [...stroke.cells.values()].map((c) => ({ gridX: c.gridX, gridY: c.gridY, tileId: stroke.erasing ? null : stroke.tileId }));
      if (edits.length > 0) useProjectStore.getState().applyTileEdits(stroke.layerId, edits);
      setTilePaintTick((t) => t + 1);
      return;
    }
    if (isPanning.current) {
      isPanning.current = false;
      panButton.current = -1;
      panStart.current = null;
      return;
    }

    // Resize commit
    if (resizeMove.current?.active && resizeMove.current.lastResult) {
      resizeZone(resizeMove.current.zoneId, resizeMove.current.lastResult);
      resizeMove.current = null;
      activeGuides.current = [];
      draw();
      return;
    }
    resizeMove.current = null;

    // Drag-move commit
    if (dragMove.current?.active) {
      const dx = snapDelta.current.dx;
      const dy = snapDelta.current.dy;
      if (dx !== 0 || dy !== 0) {
        moveSelected(selection, dx, dy);
      }
      dragMove.current = null;
      activeGuides.current = [];
      snapDelta.current = { dx: 0, dy: 0 };
      draw();
      return;
    }
    dragMove.current = null;

    // Box-select commit
    if (boxSelect.current) {
      const { startX, startY, curX, curY } = boxSelect.current;
      const rect = { x1: startX, y1: startY, x2: curX, y2: curY };
      const rawResult = findAllInRect(rect, viewport, project, tileSize, visibility);
      // FT-009 + F-fff11b03: filter hidden objects across all SelectionSet arrays
      const result = filterHiddenSelection(rawResult, hiddenIds);
      if (getSelectionCount(result) > 0) {
        selectAll(result, e.shiftKey);
      }
      boxSelect.current = null;
      draw();
      return;
    }

    // Zone-paint commit
    if (activeTool === 'zone-paint' && zonePaintStart.current) {
      const { gx, gy } = gridPos(e);
      const sx = Math.min(zonePaintStart.current.x, gx);
      const sy = Math.min(zonePaintStart.current.y, gy);
      const w = Math.abs(gx - zonePaintStart.current.x) + 1;
      const h = Math.abs(gy - zonePaintStart.current.y) + 1;
      if (w >= 2 && h >= 2) {
        const id = generateZoneId();
        // FT-024: Use generateZoneName for mode-aware auto-naming
        const zoneIndex = project.zones.length + 1;
        addZone({
          id,
          name: generateZoneName(project.mode ?? 'dungeon', zoneIndex),
          tags: [], description: '',
          gridX: sx, gridY: sy, gridWidth: w, gridHeight: h,
          neighbors: [], exits: [],
          light: 5, noise: 0, hazards: [], interactables: [],
        });
        setSelectedZone(id);
      } else {
        pushToast(CANVAS_PLACEMENT_HINTS.zonePaintSize, 'info');
      }
      zonePaintStart.current = null;
    }
  };

  // F-4ca2d7c3: handleMouseUp is wired as React's onMouseUp on the <canvas>
  // element, but a native mouseup fires on whatever element is under the
  // cursor AT RELEASE TIME, not wherever the drag started. The canvas is
  // flanked by the tool palette and properties panel, so starting a drag/
  // resize/box-select/pan/tile-paint gesture on the canvas, moving off it,
  // and releasing there means the canvas's own onMouseUp never runs — the
  // gesture ref (dragMove.current, etc.) is left "stuck active" and the next
  // mousemove over the canvas (even with no button held) is misread as a
  // continuation of the stale gesture.
  //
  // A window-level `mouseup` listener closes that gap. It is safe for it to
  // ALSO fire when the release happened ON the canvas (the common case): DOM
  // bubble order guarantees React's synthetic onMouseUp (delegated at the
  // React root, which sits between the canvas and `window`) runs FIRST, and
  // every branch of handleMouseUp reads-then-nulls its own ref before
  // acting — so this second call sees only already-cleared refs and is a
  // pure no-op. Registered once (empty deps) via a ref, same pattern as the
  // keydown effect above, so handleMouseUp's latest closure (current
  // selection/viewport/project) is always used without re-binding the
  // listener every render.
  const handleMouseUpRef = useRef(handleMouseUp);
  handleMouseUpRef.current = handleMouseUp;
  const moveRightPointerRef = useRef(moveRightPointerHandler);
  moveRightPointerRef.current = moveRightPointerHandler;
  const finishRightPointerRef = useRef(finishRightPointer);
  finishRightPointerRef.current = finishRightPointer;
  useEffect(() => {
    const onWindowMouseUp = (e: MouseEvent) => handleMouseUpRef.current(e);
    const onWindowPointerMove = (e: PointerEvent) => {
      if (!isNodeInsideCanvasOrMenu(canvasRef.current, contextMenuElRef.current, e.target as Node | null)) {
        pointerOverCanvasRef.current = false;
        lastPointerRegionRef.current = 'other';
        lastPointerStampRef.current = performance.now();
      }
      moveRightPointerRef.current(e);
    };
    const onWindowPointerUp = (e: PointerEvent) => {
      finishRightPointerRef.current(e);
    };
    const resetRightPress = () => {
      rightClickGesture.current = { ...rightClickGesture.current, active: null };
      rightPanStart.current = null;
      suppressNextLeftMouseUp.current = false;
    };
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', resetRightPress);
    window.addEventListener('blur', resetRightPress);
    return () => {
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', resetRightPress);
      window.removeEventListener('blur', resetRightPress);
    };
  }, []);

  // F-77c70524: focus the first menuitem when the object-actions menu opens.
  useEffect(() => {
    if (!contextMenu) return;
    const first = contextMenuElRef.current?.querySelector('[role="menuitem"]') as HTMLElement | null;
    first?.focus({ preventScroll: true });
  }, [contextMenu]);

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning.current && panStart.current) {
      const dx = (e.clientX - panStart.current.x) / viewport.zoom;
      const dy = (e.clientY - panStart.current.y) / viewport.zoom;
      setViewport({
        panX: panStart.current.panX - dx,
        panY: panStart.current.panY - dy,
      });
      return;
    }

    const { sx, sy } = getScreenXY(e);
    lastPointerRef.current = { sx, sy };

    // Tile brush drag: extend the active stroke with the cell under the cursor.
    if (tilePaint.current) {
      const { gx, gy } = screenToGrid(sx, sy);
      addTilePaintCell(gx, gy);
      return;
    }

    // Resize tracking
    if (resizeMove.current) {
      if (!resizeMove.current.active) {
        const ddx = sx - resizeMove.current.startSX;
        const ddy = sy - resizeMove.current.startSY;
        if (Math.sqrt(ddx * ddx + ddy * ddy) >= DRAG_THRESHOLD) {
          resizeMove.current.active = true;
        }
      }
      if (resizeMove.current.active) {
        const { gx: curGX, gy: curGY } = screenToGrid(sx, sy);
        let rawDX = curGX - resizeMove.current.startGX;
        let rawDY = curGY - resizeMove.current.startGY;
        const zone = project.zones.find((z) => z.id === resizeMove.current!.zoneId);
        if (zone) {
          if (snapToObjects) {
            const candidates = getNonSelectedEdges(project, selection);
            const snapResult = computeResizeSnap(zone, resizeMove.current.handleKind, rawDX, rawDY, candidates);
            rawDX = snapResult.dx;
            rawDY = snapResult.dy;
            activeGuides.current = snapResult.guides;
          } else {
            activeGuides.current = [];
          }
          resizeMove.current.lastResult = applyResize(zone, resizeMove.current.handleKind, rawDX, rawDY);
        }
        draw();
      }
      return;
    }

    // Drag-move tracking
    if (dragMove.current) {
      if (!dragMove.current.active) {
        const ddx = sx - dragMove.current.startSX;
        const ddy = sy - dragMove.current.startSY;
        if (Math.sqrt(ddx * ddx + ddy * ddy) >= DRAG_THRESHOLD) {
          dragMove.current.active = true;
        }
      }
      if (dragMove.current.active) {
        const { gx: curGX, gy: curGY } = screenToGrid(sx, sy);
        const rawDX = curGX - dragMove.current.startGX;
        const rawDY = curGY - dragMove.current.startGY;
        if (snapToObjects) {
          const result = computeSnap(project, selection, rawDX, rawDY);
          snapDelta.current = { dx: result.dx, dy: result.dy };
          activeGuides.current = result.guides;
        } else {
          snapDelta.current = { dx: rawDX, dy: rawDY };
          activeGuides.current = [];
        }
        draw();
      }
      return;
    }

    // Box-select tracking
    if (boxSelect.current) {
      boxSelect.current.curX = sx;
      boxSelect.current.curY = sy;
      draw();
      return;
    }

    // Speed Panel spatial picking hover + preview line
    const { gx, gy } = screenToGrid(sx, sy);
    if (spatialPickHandlers.handlePointerMove(sx, sy, gx, gy)) {
      draw();
      return;
    }

    // Handle hover detection
    const singleZId = getSelectedZoneId(selection);
    if (singleZId && activeTool === 'select') {
      const sz = project.zones.find((z) => z.id === singleZId);
      if (sz) {
        hoveredHandle.current = findHandleAt(sx, sy, sz, tileSize, viewport);
      } else {
        hoveredHandle.current = null;
      }
    } else {
      hoveredHandle.current = null;
    }

    // Connection hover tracking
    if (showConnections && activeTool === 'select') {
      hoveredConnection.current = findConnectionAt(sx, sy, project.connections, project.zones, tileSize, viewport);
    } else {
      hoveredConnection.current = null;
    }

    // FT-007: Connection cursor tracking for preview line
    if (activeTool === 'connection' && connectionStart) {
      connectionCursor.current = { sx, sy };
      draw();
    } else {
      connectionCursor.current = null;
    }

    // Hover tracking via hit-testing
    const hit = resolveTopVisibleHitAt(sx, sy);
    setHoveredZone(hit?.type === 'zone' ? hit.id : null);
  };

  // --- Wheel zoom ---
  // F-fccce68a: ignore pure horizontal trackpad scroll (`deltaY === 0`) and
  // non-finite deltaY; scale zoom delta proportionally via computeWheelZoomDelta.
  // Read live viewport from store so the wheel listener attaches once on mount.
  const handleWheel = useCallback((e: WheelEvent) => {
    if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const delta = computeWheelZoomDelta(e.deltaY, e.deltaMode, ZOOM_STEP);
    if (delta === 0) return;
    const { viewport: currentViewport, setViewport: updateViewport } = useEditorStore.getState();
    const next = zoomAtPoint(currentViewport, sx, sy, delta, MIN_ZOOM, MAX_ZOOM);
    if (next.zoom === currentViewport.zoom) return;
    updateViewport(next);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  // F-77c70524: Shift+F10 / ContextMenu key fire a contextmenu event with
  // button === 0 and no active pointer press. Right-click timing runs strictly
  // on pointerdown/pointermove/pointerup so Windows and macOS event orders behave identically.
  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const decision = resolveCanvasContextMenu({
      hasActiveRightGesture: rightClickGesture.current.active !== null,
      isRightPointerEvent: isRightClickPointer(e, isMacPlatform()),
      suppressNext: suppressNextCanvasContextMenu.current,
      clientX: e.clientX,
      clientY: e.clientY,
      rect: canvasRef.current?.getBoundingClientRect() ?? null,
      lastPointer: lastPointerRef.current,
    });
    if (decision.kind === 'handled-in-press') {
      contextMenuHandledInPress.current = true;
      return;
    }
    if (decision.kind === 'consume-suppressed') {
      suppressNextCanvasContextMenu.current = false;
      return;
    }
    if (decision.kind === 'open') {
      openObjectContextMenu(decision.sx, decision.sy);
    }
  };

  // --- Double-click to open details for clicked object ---
  const handleDoubleClick = (e: React.MouseEvent) => {
    const { sx, sy } = getScreenXY(e);
    const hit = resolveTopVisibleHitAt(sx, sy);
    const canvas = canvasRef.current;

    if (!hit) {
      clearSelection();
      return;
    }

    // Select the object and switch to map tab so the properties panel appears
    switch (hit.type) {
      case 'zone': {
        selectZone(hit.id, false);
        const zone = project.zones.find((z) => z.id === hit.id);
        if (zone && canvas) setViewport(centerOnZone(zone, tileSize, canvas.offsetWidth, canvas.offsetHeight));
        break;
      }
      case 'encounter': {
        selectEncounter(hit.id, false);
        const enc = project.encounterAnchors.find((a) => a.id === hit.id);
        const zone = enc ? project.zones.find((z) => z.id === enc.zoneId) : null;
        if (zone && canvas) setViewport(centerOnZone(zone, tileSize, canvas.offsetWidth, canvas.offsetHeight));
        break;
      }
      case 'entity':
        selectEntity(hit.id, false);
        break;
      case 'landmark':
        selectLandmark(hit.id, false);
        break;
      case 'spawn':
        selectSpawn(hit.id, false);
        break;
      case 'connection': {
        const [from, to] = hit.id.split('::');
        selectConnection(from, to);
        break;
      }
      default:
        selectKind(hit.type as SelectionKind, hit.id, false);
        break;
    }
    setRightTab('map');
  };

  // --- Cursor ---
  const handleCursors: Record<HandleKind, string> = {
    nw: 'nw-resize', n: 'n-resize', ne: 'ne-resize', e: 'e-resize',
    se: 'se-resize', s: 's-resize', sw: 'sw-resize', w: 'w-resize',
  };
  let cursor = 'crosshair';
  if (isPanning.current || rightClickGesture.current.active?.dragged || spaceHeld.current) cursor = 'grabbing';
  else if (resizeMove.current?.active) cursor = handleCursors[resizeMove.current.handleKind];
  else if (dragMove.current?.active) cursor = 'grabbing';
  else if (boxSelect.current) cursor = 'crosshair';
  else if (hoveredHandle.current) cursor = handleCursors[hoveredHandle.current];
  else if (hoveredConnection.current) cursor = 'pointer';
  else if (activeTool === 'select') cursor = 'default';

  // FT-014: Minimap rendering — F-69a1f39b: size/inset from tokens, not 200×150/8.
  const minimapWidth = parseFloat(readCssVar('--wf-minimap-width', '200px')) || 200;
  const minimapHeight = parseFloat(readCssVar('--wf-minimap-height', '150px')) || 150;
  const renderMinimap = () => {
    if (!showMinimap || project.zones.length === 0) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const cw = canvas.offsetWidth;
    const ch = canvas.offsetHeight;

    const layout = computeMinimapLayout(project.zones, minimapWidth, minimapHeight);
    if (!layout) return null;
    const { minX, minY, maxX, maxY, scale } = layout;

    const distColors = readZonePalette();

    // Viewport rectangle in grid coords
    const vpLeft = viewport.panX / tileSize;
    const vpTop = viewport.panY / tileSize;
    const vpW = cw / (viewport.zoom * tileSize);
    const vpH = ch / (viewport.zoom * tileSize);

    const handleMinimapClick = (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hitZone = hitTestMinimapZone(mx, my, project.zones, layout, hiddenIds);
      if (hitZone) {
        selectZone(hitZone.id, e.shiftKey);
      }
      const gridX = mx / scale + minX;
      const gridY = my / scale + minY;
      const newPanX = (gridX - vpW / 2) * tileSize;
      const newPanY = (gridY - vpH / 2) * tileSize;
      setViewport({ panX: newPanX, panY: newPanY });
    };

    const handleMinimapKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = tileSize * 2;
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setViewport({ panX: viewport.panX - step }); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setViewport({ panX: viewport.panX + step }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setViewport({ panY: viewport.panY - step }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setViewport({ panY: viewport.panY + step }); }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const cx = ((minX + maxX) / 2) * tileSize;
        const cy = ((minY + maxY) / 2) * tileSize;
        setViewport({ panX: cx - (vpW * tileSize) / 2, panY: cy - (vpH * tileSize) / 2 });
      }
    };

    return (
      <div
        role="button"
        tabIndex={0}
        data-testid="wf-minimap"
        aria-label="World minimap — click a zone to select and pan, or use arrow keys to pan"
        onClick={handleMinimapClick}
        onKeyDown={handleMinimapKeyDown}
        style={{
          position: 'absolute',
          bottom: 'var(--wf-space-2)',
          right: 'var(--wf-space-2)',
          width: 'var(--wf-minimap-width)',
          height: 'var(--wf-minimap-height)',
          background: 'var(--wf-bg-elevated)',
          border: '1px solid var(--wf-border-default)', borderRadius: 4,
          cursor: 'pointer', overflow: 'hidden',
        }}
      >
        {project.zones.map((z) => {
          if (hiddenIds.has(z.id)) return null;
          const color = resolveZoneBaseHex(z.parentDistrictId, project.districts, distColors, districtIndexMap);
          const isSelected = selectedZoneSet.has(z.id);
          return (
            <div
              key={z.id}
              data-testid={`wf-minimap-zone-${z.id}`}
              data-selected={isSelected ? 'true' : undefined}
              style={{
                position: 'absolute',
                left: (z.gridX - minX) * scale,
                top: (z.gridY - minY) * scale,
                width: z.gridWidth * scale,
                height: z.gridHeight * scale,
                boxSizing: 'border-box',
                background: isSelected ? 'color-mix(in srgb, var(--wf-accent) 28%, transparent)' : withHexAlpha(color, '40'),
                border: isSelected ? '2px solid var(--wf-accent)' : `1px solid ${withHexAlpha(color, '80')}`,
              }}
            />
          );
        })}
        {/* Viewport rectangle */}
        <div style={{
          position: 'absolute',
          left: (vpLeft - minX) * scale,
          top: (vpTop - minY) * scale,
          width: vpW * scale,
          height: vpH * scale,
          border: '1.5px solid var(--wf-accent)',
          background: 'color-mix(in srgb, var(--wf-accent) 12%, transparent)',
          pointerEvents: 'none',
        }} />
      </div>
    );
  };

  const scopeHighlight = showSpeedPanel && speedPanelContext
    ? computeScopeTargetHighlight(speedPanelContext, project, tileSize)
    : null;
  const scopeHighlightBox = scopeHighlight ? scopeHighlightToScreenBox(scopeHighlight, viewport) : null;

  // F-dd30045a / F-c4b79755: AssetPanel -> Canvas drag-and-drop handlers
  const handleAssetDragOver = (e: React.DragEvent<HTMLCanvasElement>) => {
    const types = Array.from(e.dataTransfer?.types ?? []);
    const isAssetDrag =
      Boolean(draggingAsset) ||
      types.includes(WF_ASSET_MIME) ||
      types.includes('text/plain');
    if (!isAssetDrag) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    const rawPayload =
      draggingAsset ??
      e.dataTransfer?.getData(WF_ASSET_MIME) ??
      e.dataTransfer?.getData('text/plain');
    if (!rawPayload) return;
    const { sx, sy } = getScreenXY(e);
    const { worldX, worldY } = screenToWorld(sx, sy);
    const selectedEntityId = selection.entities.length === 1 ? selection.entities[0] : null;
    const resolution = resolveCanvasAssetDrop(project, viewport, tileSize, worldX, worldY, rawPayload, {
      hiddenIds,
      visibility,
      selectedEntityId,
    });
    setAssetDropPreview(resolution.ok ? resolution : null);
  };

  const handleAssetDragLeave = () => {
    setAssetDropPreview(null);
  };

  const handleAssetDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
    const rawFromMime = e.dataTransfer?.getData(WF_ASSET_MIME) || '';
    const rawFromPlain = e.dataTransfer?.getData('text/plain') || '';
    const rawPayload = rawFromMime || rawFromPlain || draggingAsset;
    if (!rawPayload) {
      setAssetDropPreview(null);
      return;
    }
    e.preventDefault();
    setAssetDropPreview(null);
    setDraggingAsset(null);

    const { sx, sy } = getScreenXY(e);
    const { worldX, worldY } = screenToWorld(sx, sy);
    const selectedEntityId = selection.entities.length === 1 ? selection.entities[0] : null;
    const resolution = resolveCanvasAssetDrop(project, viewport, tileSize, worldX, worldY, rawPayload, {
      hiddenIds,
      visibility,
      selectedEntityId,
    });
    if (resolution.ok) {
      commitCanvasAssetDrop(resolution, {
        updateZone,
        updateEntity,
        updateItemPlacement,
        updateLandmark,
        selectZone,
        selectEntity,
        selectLandmark,
        selectKind,
      });
      pushToast(`Assigned ${resolution.asset.kind} "${resolution.asset.label}" to ${resolution.targetLabel}.`, 'success', 3000);
    } else {
      pushToast(resolution.message, 'info', 3000);
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="World map canvas"
        tabIndex={0}
        style={{ width: '100%', height: '100%', cursor, background: 'var(--wf-bg-app)' }}
        onDoubleClick={handleDoubleClick}
        onDragOver={handleAssetDragOver}
        onDragLeave={handleAssetDragLeave}
        onDrop={handleAssetDrop}
        onPointerDown={(e) => {
          pointerOverCanvasRef.current = true;
          lastPointerRegionRef.current = 'canvas';
          lastPointerStampRef.current = performance.now();
          lastPointerRef.current = getScreenXY(e);
          startRightPointer(e);
        }}
        onPointerMove={(e) => {
          pointerOverCanvasRef.current = true;
          lastPointerRegionRef.current = 'canvas';
          lastPointerStampRef.current = performance.now();
          lastPointerRef.current = getScreenXY(e);
          moveRightPointerHandler(e.nativeEvent);
        }}
        onPointerUp={(e) => {
          finishRightPointer(e);
        }}
        onPointerEnter={(e) => {
          pointerOverCanvasRef.current = true;
          lastPointerRegionRef.current = 'canvas';
          lastPointerStampRef.current = performance.now();
          lastPointerRef.current = getScreenXY(e);
        }}
        onPointerLeave={(e) => {
          const related = e.relatedTarget as Node | null;
          if (!related || !contextMenuElRef.current?.contains(related)) {
            pointerOverCanvasRef.current = false;
          }
        }}
        onFocus={() => {
          lastCanvasFocusStampRef.current = performance.now();
        }}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseMove={handleMouseMove}
        onContextMenu={handleContextMenu}
      />

      {/* FT-005: Right-click context menu — F-77c70524: keyboard-operable. */}
      {contextMenu && (
        <div
          ref={contextMenuElRef}
          data-testid="wf-context-menu"
          role="menu"
          aria-label="Object actions"
          style={{
            position: 'absolute',
            left: contextMenu.x,
            top: contextMenu.y,
            background: 'var(--wf-bg-elevated)',
            border: '1px solid var(--wf-border-default)',
            borderRadius: 6,
            boxShadow: 'var(--wf-shadow-panel)',
            padding: '4px 0',
            zIndex: 100,
            minWidth: 160,
          }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (startRightPointer(e)) {
              e.stopPropagation();
            }
          }}
          onPointerMove={(e) => {
            moveRightPointerHandler(e.nativeEvent);
          }}
          onPointerUp={(e) => {
            if (finishRightPointer(e)) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (speedPanelKeyTriggerRef.current?.(e.nativeEvent)) {
              return;
            }
            e.stopPropagation();
            const items = Array.from(e.currentTarget.querySelectorAll('[role="menuitem"]')) as HTMLElement[];
            const idx = items.indexOf(document.activeElement as HTMLElement);
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              items[(idx + 1 + items.length) % items.length]?.focus();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              items[(idx - 1 + items.length) % items.length]?.focus();
            } else if (e.key === 'Home') {
              e.preventDefault();
              items[0]?.focus();
            } else if (e.key === 'End') {
              e.preventDefault();
              items[items.length - 1]?.focus();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setContextMenu(null);
              canvasRef.current?.focus();
            }
          }}
        >
          {contextMenu.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              onClick={() => {
                // F-ef5cce21: this used to be a hardcoded close-only no-op
                // ("For now, just close. The speed-panel-execute module handles
                // execution.") — executeAction was never imported. Same defect
                // class as the old Ctrl+V empty body. Mirrors SpeedPanel's bag
                // (including mergeZones + selection). Tests reconstruct this
                // closure in context-menu-wiring.test.ts.
                runContextMenuAction(action.id);
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wf-bg-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              style={{
                padding: '6px 12px',
                fontSize: 12,
                color: 'var(--wf-text-primary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                background: 'transparent',
                border: 'none',
                textAlign: 'left',
                font: 'inherit',
              }}
            >
              <span style={{ fontSize: 16, width: 16, textAlign: 'center', color: 'var(--wf-text-muted)', lineHeight: 1 }}>{action.icon}</span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                <span>{action.label}</span>
                {action.description && (
                  <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>{action.description}</span>
                )}
              </span>
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            data-testid="wf-context-menu-footer"
            onClick={upgradeContextMenuToSpeedPanel}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wf-bg-hover)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            style={{
              padding: '5px 12px',
              marginTop: 4,
              fontSize: 10,
              color: 'var(--wf-text-muted)',
              cursor: 'pointer',
              display: 'block',
              width: '100%',
              background: 'transparent',
              border: 'none',
              borderTop: '1px solid var(--wf-border-subtle)',
              textAlign: 'left',
              font: 'inherit',
            }}
          >
            {formatSpeedPanelTriggerFooter(speedPanelOptions)}
          </button>
        </div>
      )}

      {/* FT-014: Minimap overlay */}
      {renderMinimap()}

      {/* F-bd86ec1b: Live Canvas2D renderer diagnostics HUD */}
      {showRendererDiagnostics && (() => {
        const dpr = typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
          ? window.devicePixelRatio
          : 1;
        const fallbackTotalTiles = (project.tileLayers ?? []).reduce((sum, l) => sum + l.tiles.length, 0);
        const visibleZonesCount = diagMetrics?.visibleZones ?? project.zones.filter((z) => !hiddenIds.has(z.id)).length;
        const totalZonesCount = diagMetrics?.totalZones ?? project.zones.length;
        const visibleEntitiesCount = diagMetrics?.visibleEntities ?? (showEntities ? project.entityPlacements.filter((e) => !hiddenIds.has(e.entityId)).length : 0);
        const totalEntitiesCount = diagMetrics?.totalEntities ?? project.entityPlacements.length;
        const visibleTilesCount = diagMetrics?.visibleTiles ?? (showTiles ? fallbackTotalTiles : 0);
        const totalTilesCount = diagMetrics?.totalTiles ?? fallbackTotalTiles;
        const backingW = diagMetrics?.backingWidth ?? (canvasRef.current?.width ?? 0);
        const backingH = diagMetrics?.backingHeight ?? (canvasRef.current?.height ?? 0);
        const cacheCount = diagMetrics?.tileCacheSize ?? tileImages.current.size;
        const drawMs = diagMetrics?.lastDrawMs ?? 0;

        return (
          <div
            data-testid="wf-renderer-diagnostics"
            role="status"
            aria-label="Renderer diagnostics"
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              pointerEvents: 'none',
              zIndex: 50,
              background: 'var(--wf-bg-elevated)',
              color: 'var(--wf-text-primary)',
              border: '1px solid var(--wf-border-default)',
              borderRadius: 4,
              padding: '6px 8px',
              fontFamily: 'monospace',
              fontSize: 10,
              lineHeight: 1.45,
              boxShadow: 'var(--wf-shadow-panel)',
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--wf-accent-text)' }}>Renderer: Canvas2D</div>
            <div>Zoom: {Math.round(viewport.zoom * 100)}% · Pan: ({Math.round(viewport.panX)}, {Math.round(viewport.panY)})</div>
            <div>DPR: {dpr.toFixed(2)} · Backing: {backingW}×{backingH}</div>
            <div>Zones: {visibleZonesCount} / {totalZonesCount} · Entities: {visibleEntitiesCount} / {totalEntitiesCount}</div>
            <div>Tiles: {visibleTilesCount} / {totalTilesCount} · Cache: {cacheCount}</div>
            <div>Last draw: {drawMs.toFixed(1)} ms</div>
          </div>
        );
      })()}

      {/* Speed Panel active scope target highlight overlay */}
      {scopeHighlightBox && speedPanelContext && (
        <div
          data-testid="wf-sp-canvas-highlight"
          data-target-type={speedPanelContext.type}
          data-target-id={speedPanelContext.id}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: scopeHighlightBox.left,
            top: scopeHighlightBox.top,
            width: scopeHighlightBox.width,
            height: scopeHighlightBox.height,
            border: '2px dashed var(--wf-accent, #58a6ff)',
            borderRadius: 4,
            boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.35)',
            pointerEvents: 'none',
            boxSizing: 'border-box',
          }}
        />
      )}

      {/* C4: Speed Panel spatial picking HUD + cursor badge + off-screen selector */}
      {speedPanelPick && (
        <CanvasSpatialPickOverlay
          pick={speedPanelPick}
          project={project}
          onCycleKind={() => setSpeedPanelPick(cyclePickConnectionKind(speedPanelPick, project.mode))}
          onConfirmMerge={() => finalizeMergePick(speedPanelPick, productionStepStores())}
          onPickZone={(zoneId, shiftKey) => {
            const res = commitSpatialPickTarget(speedPanelPick, zoneId, shiftKey, productionStepStores());
            if (res.finished && res.error) pushToast(res.error, 'info', 2500);
          }}
          onCancel={() => cancelSpatialPick(speedPanelPick, productionStepStores())}
        />
      )}
    </div>
  );
}

/** Floating HUD bar, cursor badge, and off-screen zone type-ahead selector for C4 spatial picking. */
export function CanvasSpatialPickOverlay({
  pick,
  project,
  initialQuery = '',
  onCycleKind,
  onConfirmMerge,
  onPickZone,
  onCancel,
}: {
  pick: SpeedPanelPickSession;
  project: WorldProject;
  initialQuery?: string;
  onCycleKind: () => void;
  onConfirmMerge: () => void;
  onPickZone: (zoneId: string, shiftKey: boolean) => void;
  onCancel: () => void;
}) {
  const [zoneQuery, setZoneQuery] = useState(initialQuery);
  const badge = formatPickCursorBadge(pick, project);
  const sourceZone = project.zones.find((z) => z.id === pick.sourceZoneId);
  const candidates = searchPickZones(project, pick, zoneQuery);

  return (
    <>
      <div
        data-testid="wf-sp-pick-bar"
        role="region"
        aria-label="Canvas picking mode"
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          top: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 'calc(var(--wf-z-speed) + 2)' as unknown as number,
          background: 'var(--wf-bg-panel)',
          border: '1px solid var(--wf-border-default)',
          borderRadius: 6,
          boxShadow: 'var(--wf-shadow-panel)',
          padding: '6px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          minWidth: 280,
          maxWidth: 'min(460px, calc(100% - 24px))',
          boxSizing: 'border-box',
          fontSize: 12,
          color: 'var(--wf-text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 600 }}>
            {pick.mode === 'connect'
              ? `Connect from ${sourceZone?.name ?? pick.sourceZoneId}`
              : `Merge Zones (${pick.pickedZoneIds.length} picked)`}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {pick.mode === 'connect' && (
              <button
                type="button"
                data-testid="wf-sp-pick-kind-cycle"
                onClick={onCycleKind}
                style={{
                  background: 'var(--wf-bg-app)',
                  color: 'var(--wf-text-primary)',
                  border: '1px solid var(--wf-border-default)',
                  borderRadius: 4,
                  padding: '2px 6px',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                {KIND_LABELS[pick.connectionKind ?? 'passage'] ?? pick.connectionKind} (Tab)
              </button>
            )}
            {pick.mode === 'merge' && pick.pickedZoneIds.length >= 2 && (
              <button
                type="button"
                data-testid="wf-sp-pick-merge-confirm"
                onClick={onConfirmMerge}
                style={{
                  background: 'var(--wf-accent)',
                  color: 'var(--wf-on-accent)',
                  border: 'none',
                  borderRadius: 4,
                  padding: '2px 8px',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                Merge ({pick.pickedZoneIds.length})
              </button>
            )}
            <button
              type="button"
              data-testid="wf-sp-pick-cancel"
              onClick={onCancel}
              style={{
                background: 'transparent',
                color: 'var(--wf-text-muted)',
                border: '1px solid var(--wf-border-default)',
                borderRadius: 4,
                padding: '2px 6px',
                fontSize: 11,
                cursor: 'pointer',
              }}
            >
              Cancel (Esc)
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <input
            type="text"
            data-testid="wf-sp-pick-search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={zoneQuery.trim() !== ''}
            aria-controls="wf-sp-pick-results-listbox"
            aria-label="Filter destination zone by name"
            value={zoneQuery}
            onChange={(e) => setZoneQuery(e.target.value)}
            onKeyDown={(e) =>
              dispatchPickOverlayInputKeyDown(e, {
                pickMode: pick.mode,
                candidates,
                onCancel,
                onCycleKind,
                onPickZone,
                clearQuery: () => setZoneQuery(''),
              })
            }
            placeholder={
              pick.mode === 'connect'
                ? 'Click a destination zone on canvas or type name for off-screen...'
                : 'Click zone (Shift+Click for multi) or type name...'
            }
            style={{
              background: 'var(--wf-bg-app)',
              color: 'var(--wf-text-primary)',
              border: '1px solid var(--wf-border-default)',
              borderRadius: 4,
              padding: '4px 6px',
              fontSize: 11,
            }}
          />
          {zoneQuery.trim() !== '' && (
            <div
              id="wf-sp-pick-results-listbox"
              data-testid="wf-sp-pick-results"
              role="listbox"
              aria-label="Off-screen zone matches"
              style={{ maxHeight: 120, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}
            >
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  aria-disabled={c.disabledReason !== null ? 'true' : undefined}
                  disabled={c.disabledReason !== null}
                  data-testid={`wf-sp-pick-zone-${c.id}`}
                  onClick={(e) => {
                    onPickZone(c.id, e.shiftKey);
                    setZoneQuery('');
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '3px 6px',
                    fontSize: 11,
                    borderRadius: 3,
                    border: 'none',
                    cursor: c.disabledReason ? 'not-allowed' : 'pointer',
                    background: 'var(--wf-bg-app)',
                    color: c.disabledReason ? 'var(--wf-text-muted)' : 'var(--wf-text-primary)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span>{c.name}</span>
                  {c.disabledReason && <span style={{ fontSize: 10 }}>{c.disabledReason}</span>}
                </button>
              ))}
              {candidates.length === 0 && (
                <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', padding: '2px 4px' }}>
                  No matching zones
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div
        data-testid="wf-sp-cursor-badge"
        role={badge.isError ? 'alert' : 'status'}
        style={{
          position: 'absolute',
          left: Math.max(12, pick.cursorSX + 14),
          top: Math.max(54, pick.cursorSY + 14),
          pointerEvents: 'none',
          zIndex: 'calc(var(--wf-z-speed) + 2)' as unknown as number,
          background: 'var(--wf-bg-panel)',
          color: badge.isError ? 'var(--wf-danger-text, #f87171)' : 'var(--wf-text-primary)',
          border: `1px solid ${badge.isError ? 'var(--wf-danger, #ef4444)' : 'var(--wf-border-default)'}`,
          borderRadius: 4,
          padding: '2px 7px',
          fontSize: 11,
          whiteSpace: 'nowrap',
          boxShadow: 'var(--wf-shadow-panel)',
        }}
      >
        {badge.text}
      </div>
    </>
  );
}
