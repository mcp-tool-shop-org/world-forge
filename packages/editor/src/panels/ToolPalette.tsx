import { useEffect } from 'react';
import { useEditorStore, getSelectedZoneId, getSelectionCount, type EditorTool } from '../store/editor-store.js';
import { useProjectStore } from '../store/project-store.js';
import { computeContentBounds, fitBoundsToViewport, centerOnZone, frameBounds, MIN_ZOOM, MAX_ZOOM } from '../viewport.js';
import { activeTabBg as ACTIVE_TAB_BG } from '../ui/styles.js';
import { buttonBase } from '../ui/styles.js';
import { defaultShowElevation } from './zone-2d5-helpers.js';
import { LayerChip } from './shared.js';
import { getToolPaletteEntries, runCommand, type ToolPaletteEntry } from '../command-registry.js';
import { productionExecuteStores } from './speed-panel-stores.js';
import { safePersistLocalStorage } from '../storage-safety.js';

const toolEntries: ToolPaletteEntry[] = getToolPaletteEntries();

export const TOOL_PALETTE_TOOLS: { id: EditorTool; label: string; key: string; icon: string }[] = toolEntries.map(
  ({ id, label, key, icon }) => ({ id, label, key, icon }),
);

function ToolPaletteZoomReadout() {
  const zoomPercent = useEditorStore((s) => Math.round(s.viewport.zoom * 100));
  return <span style={{ fontSize: 11, color: 'var(--wf-text-primary)', minWidth: 36, textAlign: 'center' }}>{zoomPercent}%</span>;
}

export function ToolPalette() {
  const activeTool = useEditorStore((s) => s.activeTool);
  const selection = useEditorStore((s) => s.selection);
  const showGrid = useEditorStore((s) => s.showGrid);
  const showConnections = useEditorStore((s) => s.showConnections);
  const showEntities = useEditorStore((s) => s.showEntities);
  const showLandmarks = useEditorStore((s) => s.showLandmarks);
  const showSpawns = useEditorStore((s) => s.showSpawns);
  const showTown = useEditorStore((s) => s.showTown);
  const showBackgrounds = useEditorStore((s) => s.showBackgrounds);
  const showTiles = useEditorStore((s) => s.showTiles);
  const showProps = useEditorStore((s) => s.showProps);
  const showAmbient = useEditorStore((s) => s.showAmbient);
  const showMinimap = useEditorStore((s) => s.showMinimap);
  const showElevation = useEditorStore((s) => s.showElevation);
  const snapToObjects = useEditorStore((s) => s.snapToObjects);
  const showPerfStats = useEditorStore((s) => s.showPerfStats);
  const showRendererDiagnostics = useEditorStore((s) => s.showRendererDiagnostics);
  const {
    setTool, toggleSnapToObjects,
    toggleGrid, toggleConnections, toggleEntities, toggleLandmarks, toggleSpawns, toggleTown,
    toggleBackgrounds, toggleTiles, toggleProps, toggleAmbient, toggleMinimap, toggleElevation,
    setViewport, resetViewport, togglePerfStats, toggleRendererDiagnostics,
  } = useEditorStore.getState();
  const selectedZoneId = getSelectedZoneId(selection);
  const project = useProjectStore((s) => s.project);
  const tileSize = project.map.tileSize;

  // F-2514135c: ED-FT-003 helper had zero callers; editor-store rehydrates
  // with a hard default-on. Apply the mode-aware default only when the
  // localStorage key has never been set.
  useEffect(() => {
    try {
      if (localStorage.getItem('wf-show-elevation') != null) return;
    } catch { return; }
    const next = defaultShowElevation(project.mode);
    if (next !== useEditorStore.getState().showElevation) {
      useEditorStore.setState({ showElevation: next });
    }
    safePersistLocalStorage('wf-show-elevation', String(next), {
      contextLabel: 'elevation overlay preference',
      warnOnceKey: 'wf-show-elevation',
      onWarning: (msg) => useEditorStore.getState().setStorageWarning(msg),
    });
  }, [project.mode]);

  const getCanvasSize = () => {
    const canvas = document.querySelector('canvas');
    if (!canvas) {
      // EUB-013: warn when canvas DOM element is missing
      console.warn('[ToolPalette] Canvas DOM element not found — viewport operations will be skipped.');
      return null;
    }
    const cw = canvas.offsetWidth;
    const ch = canvas.offsetHeight;
    return cw > 0 && ch > 0 ? { cw, ch } : null;
  };

  const fitToContent = () => {
    const size = getCanvasSize();
    if (!size) return;
    const bounds = computeContentBounds(project, tileSize);
    if (!bounds) return;
    setViewport(fitBoundsToViewport(bounds, size.cw, size.ch));
  };

  const selCount = getSelectionCount(selection);

  const centerOnSelected = () => {
    const size = getCanvasSize();
    if (!size) return;
    // Single zone: center on it
    if (selectedZoneId) {
      const zone = project.zones.find((z) => z.id === selectedZoneId);
      if (!zone) return;
      setViewport(centerOnZone(zone, tileSize, size.cw, size.ch));
      return;
    }
    // Multi-selection: frame all selected items
    if (selCount > 0) {
      const items: Array<{ gridX: number; gridY: number; gridWidth?: number; gridHeight?: number }> = [];
      for (const zid of selection.zones) {
        const z = project.zones.find((zone) => zone.id === zid);
        if (z) items.push({ gridX: z.gridX, gridY: z.gridY, gridWidth: z.gridWidth, gridHeight: z.gridHeight });
      }
      for (const eid of selection.entities) {
        const ep = project.entityPlacements.find((e) => e.entityId === eid);
        if (ep) {
          const zone = project.zones.find((z) => z.id === ep.zoneId);
          items.push({ gridX: ep.gridX ?? (zone ? zone.gridX + 2 : 0), gridY: ep.gridY ?? (zone ? zone.gridY + 2 : 0) });
        }
      }
      for (const lid of selection.landmarks) {
        const lm = project.landmarks.find((l) => l.id === lid);
        if (lm) items.push({ gridX: lm.gridX, gridY: lm.gridY });
      }
      for (const sid of selection.spawns) {
        const sp = project.spawnPoints.find((s) => s.id === sid);
        if (sp) items.push({ gridX: sp.gridX, gridY: sp.gridY });
      }
      if (items.length === 0) return;
      const vp = frameBounds(items, tileSize, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const btnStyle = {
    ...buttonBase, padding: '2px 6px', fontSize: 11, borderRadius: 3,
  };

  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Tools</div>
      {toolEntries.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => runCommand(t.commandId, { setTool })}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
            padding: '4px 8px', marginBottom: 2, cursor: 'pointer', fontSize: 12,
            background: activeTool === t.id ? ACTIVE_TAB_BG : 'var(--wf-bg-control)',
            color: activeTool === t.id ? 'var(--wf-on-accent)' : 'var(--wf-text-primary)',
            border: '1px solid var(--wf-border-default)', borderRadius: 3,
          }}
        >
          <span style={{ width: 16, textAlign: 'center', flexShrink: 0 }} aria-hidden>{t.icon}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label}</span>
          <kbd style={{ fontSize: 10, color: activeTool === t.id ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)', flexShrink: 0 }}>{t.key}</kbd>
        </button>
      ))}

      <div style={{ marginTop: 10, fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Quick Create</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <button
          type="button"
          data-testid="wf-create-zone-btn"
          onClick={() => {
            const size = getCanvasSize();
            const stores = productionExecuteStores();
            runCommand('create-zone', {
              stores: size ? { ...stores, canvasSize: { w: size.cw, h: size.ch } } : stores,
            });
          }}
          style={{
            ...btnStyle,
            width: '100%',
            padding: '4px 8px',
            textAlign: 'left',
            fontSize: 11,
          }}
        >
          + New Zone
        </button>
        <button
          type="button"
          data-testid="wf-create-spawn-btn"
          disabled={project.zones.length === 0}
          title={project.zones.length === 0 ? 'Create a zone first' : 'Place a spawn point in the selected or first zone'}
          onClick={() => {
            runCommand('create-spawn', {
              stores: productionExecuteStores(),
              selection,
            });
          }}
          style={{
            ...btnStyle,
            width: '100%',
            padding: '4px 8px',
            textAlign: 'left',
            fontSize: 11,
            opacity: project.zones.length === 0 ? 0.45 : 1,
          }}
        >
          + New Spawn
        </button>
      </div>

      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--wf-text-muted)' }}>Viewport</div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 4, alignItems: 'center' }}>
        <button type="button" aria-label="Zoom in" title="Zoom in" style={btnStyle} onClick={() => setViewport({ zoom: Math.min(MAX_ZOOM, useEditorStore.getState().viewport.zoom + 0.1) })}>+</button>
        <ToolPaletteZoomReadout />
        <button type="button" aria-label="Zoom out" title="Zoom out" style={btnStyle} onClick={() => setViewport({ zoom: Math.max(MIN_ZOOM, useEditorStore.getState().viewport.zoom - 0.1) })}>-</button>
      </div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 4, flexWrap: 'wrap' }}>
        <button type="button" style={btnStyle} onClick={fitToContent}>Fit</button>
        <button type="button" style={{ ...btnStyle, opacity: selCount > 0 ? 1 : 0.4 }} onClick={centerOnSelected} disabled={selCount === 0}>Center</button>
        <button type="button" style={btnStyle} onClick={resetViewport}>Reset</button>
      </div>

      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--wf-text-muted)' }}>Layers</div>
      <LayerChip label="Grid" pressed={showGrid} onToggle={toggleGrid} />
      <LayerChip label="Connections" pressed={showConnections} onToggle={toggleConnections} />
      <LayerChip label="Entities" pressed={showEntities} onToggle={toggleEntities} />
      <LayerChip label="Landmarks" pressed={showLandmarks} onToggle={toggleLandmarks} />
      <LayerChip label="Spawns" pressed={showSpawns} onToggle={toggleSpawns} />
      <LayerChip label="Town" pressed={showTown} onToggle={toggleTown} />
      <LayerChip label="Backgrounds" pressed={showBackgrounds} onToggle={toggleBackgrounds} />
      <LayerChip label="Tiles" pressed={showTiles} onToggle={toggleTiles} />
      <LayerChip label="Props" pressed={showProps} onToggle={toggleProps} />
      <LayerChip label="Ambient" pressed={showAmbient} onToggle={toggleAmbient} />
      <LayerChip label="Minimap" pressed={showMinimap} onToggle={toggleMinimap} />
      <LayerChip label="Show Elevation" pressed={showElevation} onToggle={toggleElevation} />
      <hr style={{ margin: '6px 0 4px', borderColor: 'var(--wf-border-default)', borderStyle: 'solid', borderWidth: '1px 0 0' }} />
      <LayerChip label="Snap to Objects" pressed={snapToObjects} onToggle={toggleSnapToObjects} />
      <LayerChip label="Perf Stats" pressed={showPerfStats} onToggle={togglePerfStats} />
      <LayerChip label="Show renderer diagnostics" pressed={showRendererDiagnostics} onToggle={toggleRendererDiagnostics} />
    </div>
  );
}
