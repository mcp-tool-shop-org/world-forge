import { GridPosition } from './GridPosition.js';
import { findZoneAtGrid } from '../canvas-placement.js';
import { pushToast } from '../ui/Toast.js';
// ExtendedSelectionInspector.tsx — F-d0a057dd: Map-tab inspector for single extended
// canvas selections (market, station, building, hub, stronghold, prop, tile).

import type { CSSProperties } from 'react';
import type {
  Building,
  CraftingStation,
  Hub,
  MarketNode,
  PropDefinition,
  PropPlacement,
  Stronghold,
  TileLayer,
  TilePlacement,
  WorldProject,
  Zone,
} from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectionCount, type SelectionSet } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { decodeTileHitId, tileHitId } from '../hit-testing.js';
import { PanelHeader } from './shared.js';
import { buttonBase, buttonDangerFull } from '../ui/styles.js';

const card: CSSProperties = {
  border: '1px solid var(--wf-border-default)',
  borderRadius: 4,
  padding: 8,
  marginBottom: 8,
  background: 'var(--wf-bg-panel)',
};
const lbl: CSSProperties = { display: 'block', fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 };
const inp: CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '3px 5px',
  background: 'var(--wf-bg-app)', color: 'var(--wf-text-primary)',
  border: '1px solid var(--wf-border-default)', borderRadius: 3, marginTop: 2,
};
const grid2: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 };
const actionBtn: CSSProperties = { ...buttonBase, fontSize: 11, padding: '4px 8px' };
const csv = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);

export type ExtendedInspectorTarget =
  | { kind: 'market'; id: string; market: MarketNode | null; zone: Zone | null }
  | { kind: 'station'; id: string; station: CraftingStation | null; zone: Zone | null }
  | { kind: 'building'; id: string; building: Building | null; zone: Zone | null }
  | { kind: 'hub'; id: string; hub: Hub | null; zone: Zone | null }
  | { kind: 'stronghold'; id: string; stronghold: Stronghold | null; zone: Zone | null }
  | { kind: 'prop'; id: string; placement: PropPlacement | null; definition: PropDefinition | null; zone: Zone | null }
  | { kind: 'tile'; id: string; tile: TilePlacement | null; layer: TileLayer | null; zone: Zone | null };

/** Resolve a single non-item extended selection against the live project. Pure, exported for tests. */
export function resolveExtendedSelectionTarget(
  selection: SelectionSet,
  project: WorldProject,
): ExtendedInspectorTarget | null {
  if (getSelectionCount(selection) !== 1) return null;

  const findZone = (zoneId?: string): Zone | null =>
    zoneId ? (project.zones.find((z) => z.id === zoneId) ?? null) : null;

  if ((selection.markets?.length ?? 0) === 1) {
    const id = selection.markets![0];
    const market = (project.marketNodes ?? []).find((m) => m.id === id) ?? null;
    return { kind: 'market', id, market, zone: findZone(market?.zoneId) };
  }
  if ((selection.stations?.length ?? 0) === 1) {
    const id = selection.stations![0];
    const station = (project.craftingStations ?? []).find((c) => c.id === id) ?? null;
    return { kind: 'station', id, station, zone: findZone(station?.zoneId) };
  }
  if ((selection.buildings?.length ?? 0) === 1) {
    const id = selection.buildings![0];
    const building = (project.buildings ?? []).find((b) => b.id === id) ?? null;
    return { kind: 'building', id, building, zone: findZone(building?.zoneId) };
  }
  if ((selection.hubs?.length ?? 0) === 1) {
    const id = selection.hubs![0];
    const hub = (project.hubs ?? []).find((h) => h.id === id) ?? null;
    return { kind: 'hub', id, hub, zone: findZone(hub?.zoneId) };
  }
  if ((selection.strongholds?.length ?? 0) === 1) {
    const id = selection.strongholds![0];
    const stronghold = (project.strongholds ?? []).find((s) => s.id === id) ?? null;
    return { kind: 'stronghold', id, stronghold, zone: findZone(stronghold?.zoneId) };
  }
  if ((selection.props?.length ?? 0) === 1) {
    const id = selection.props![0];
    const placement = (project.propPlacements ?? []).find((p) => p.id === id) ?? null;
    const definition = placement
      ? ((project.props ?? []).find((d) => d.id === placement.propId) ?? null)
      : null;
    const zone = placement?.zoneId
      ? findZone(placement.zoneId)
      : placement
        ? (project.zones.find(
            (z) =>
              placement.gridX >= z.gridX &&
              placement.gridX < z.gridX + z.gridWidth &&
              placement.gridY >= z.gridY &&
              placement.gridY < z.gridY + z.gridHeight,
          ) ?? null)
        : null;
    return { kind: 'prop', id, placement, definition, zone };
  }
  if ((selection.tiles?.length ?? 0) === 1) {
    const id = selection.tiles![0];
    const decoded = decodeTileHitId(id);
    let foundTile: TilePlacement | null = null;
    let foundLayer: TileLayer | null = null;
    for (const layer of project.tileLayers ?? []) {
      for (const t of layer.tiles ?? []) {
        if (t.id === id || tileHitId(layer.id, t) === id) {
          foundTile = t;
          foundLayer = layer;
          break;
        }
      }
      if (foundTile) break;
    }
    if (!foundTile && decoded) {
      const layer = (project.tileLayers ?? []).find((l) => l.id === decoded.layerId) ?? null;
      const tile = layer?.tiles?.find((t) => t.gridX === decoded.gridX && t.gridY === decoded.gridY) ?? null;
      foundLayer = layer;
      foundTile = tile;
    }
    const gx = foundTile?.gridX ?? decoded?.gridX;
    const gy = foundTile?.gridY ?? decoded?.gridY;
    const zone = gx != null && gy != null
      ? (project.zones.find(
          (z) => gx >= z.gridX && gx < z.gridX + z.gridWidth && gy >= z.gridY && gy < z.gridY + z.gridHeight,
        ) ?? null)
      : null;
    return { kind: 'tile', id, tile: foundTile, layer: foundLayer, zone };
  }
  return null;
}

export function ExtendedSelectionInspector() {
  const {
    project,
    updateMarketNode, removeMarketNode,
    updateCraftingStation, removeCraftingStation,
    updateBuilding, removeBuilding,
    updateHub, removeHub,
    updateStronghold, removeStronghold,
    removeSelected,
  } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateMarketNode: s.updateMarketNode,
    removeMarketNode: s.removeMarketNode,
    updateCraftingStation: s.updateCraftingStation,
    removeCraftingStation: s.removeCraftingStation,
    updateBuilding: s.updateBuilding,
    removeBuilding: s.removeBuilding,
    updateHub: s.updateHub,
    removeHub: s.removeHub,
    updateStronghold: s.updateStronghold,
    removeStronghold: s.removeStronghold,
    removeSelected: s.removeSelected,
  })));
  const {
    selection, selectZone, clearSelection, setTool,
    setActiveProp, setActiveTile, setActiveTileLayer, setFocusTarget,
  } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    selectZone: s.selectZone,
    clearSelection: s.clearSelection,
    setTool: s.setTool,
    setActiveProp: s.setActiveProp,
    setActiveTile: s.setActiveTile,
    setActiveTileLayer: s.setActiveTileLayer,
    setFocusTarget: s.setFocusTarget,
  })));

  const target = resolveExtendedSelectionTarget(selection, project);
  if (!target) return null;

  const jumpToZone = (zoneId: string, focusDomain?: string) => {
    selectZone(zoneId, false);
    if (focusDomain) {
      setFocusTarget({ domain: focusDomain, timestamp: Date.now() });
    }
  };

  if (target.kind === 'market') {
    const m = target.market;
    if (!m) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This market node was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Market Properties" />
        <div style={card}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, overflowWrap: 'anywhere' }}>
            ID: <code>{m.id}</code> {target.zone ? `\u00B7 Zone: ${target.zone.name}` : ''}
          </div>
          <label style={lbl}>Supply categories (comma-separated)
            <input style={inp} value={m.supplyCategories.join(', ')}
              onChange={(e) => updateMarketNode(m.id, { supplyCategories: csv(e.target.value) })} />
          </label>
          <label style={lbl}>Price modifier
            <input style={inp} type="number" step="0.1" value={m.priceModifier}
              onChange={(e) => updateMarketNode(m.id, { priceModifier: Number(e.target.value) || 0 })} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', margin: '4px 0' }}>
            <input type="checkbox" checked={m.contrabandAvailable}
              onChange={(e) => updateMarketNode(m.id, { contrabandAvailable: e.target.checked })} />
            Contraband available
          </label>
          <label style={lbl}>Merchant entity
            <select style={inp} value={m.merchantEntityId ?? ''}
              onChange={(e) => updateMarketNode(m.id, { merchantEntityId: e.target.value || undefined })}>
              <option value="">None</option>
              {project.entityPlacements.map((ep) => (
                <option key={ep.entityId} value={ep.entityId}>{ep.name ?? ep.entityId}</option>
              ))}
            </select>
          </label>
          {target.zone && (
            <button type="button" style={{ ...actionBtn, marginTop: 6 }} onClick={() => jumpToZone(target.zone!.id)}>
              Inspect parent zone ({target.zone.name})
            </button>
          )}
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeMarketNode(m.id); clearSelection(); }}>
          Delete Market
        </button>
      </div>
    );
  }

  if (target.kind === 'station') {
    const c = target.station;
    if (!c) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This crafting station was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Crafting Station Properties" />
        <div style={card}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, overflowWrap: 'anywhere' }}>
            ID: <code>{c.id}</code> {target.zone ? `\u00B7 Zone: ${target.zone.name}` : ''}
          </div>
          <label style={lbl}>Station type
            <input style={inp} value={c.stationType}
              onChange={(e) => updateCraftingStation(c.id, { stationType: e.target.value })} />
          </label>
          <label style={lbl}>Recipes (comma-separated)
            <input style={inp} value={c.availableRecipes.join(', ')}
              onChange={(e) => updateCraftingStation(c.id, { availableRecipes: csv(e.target.value) })} />
          </label>
          {target.zone && (
            <button type="button" style={{ ...actionBtn, marginTop: 6 }} onClick={() => jumpToZone(target.zone!.id)}>
              Inspect parent zone ({target.zone.name})
            </button>
          )}
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeCraftingStation(c.id); clearSelection(); }}>
          Delete Crafting Station
        </button>
      </div>
    );
  }

  if (target.kind === 'building') {
    const b = target.building;
    if (!b) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This building was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Building Properties" />
        <div style={card}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, overflowWrap: 'anywhere' }}>
            ID: <code>{b.id}</code> {target.zone ? `\u00B7 Zone: ${target.zone.name}` : ''}
          </div>
          <label style={lbl}>Name
            <input style={inp} value={b.name} onChange={(e) => updateBuilding(b.id, { name: e.target.value })} />
          </label>
          <label style={lbl}>Building type
            <input style={inp} value={b.buildingType} onChange={(e) => updateBuilding(b.id, { buildingType: e.target.value })} />
          </label>
          <div style={grid2}>
            <label style={lbl}>Grid X
              <input style={inp} type="number" value={b.gridX} onChange={(e) => updateBuilding(b.id, { gridX: Number(e.target.value) || 0 })} />
            </label>
            <label style={lbl}>Grid Y
              <input style={inp} type="number" value={b.gridY} onChange={(e) => updateBuilding(b.id, { gridY: Number(e.target.value) || 0 })} />
            </label>
            <label style={lbl}>Width
              <input style={inp} type="number" value={b.width} onChange={(e) => updateBuilding(b.id, { width: Number(e.target.value) || 0 })} />
            </label>
            <label style={lbl}>Height
              <input style={inp} type="number" value={b.height} onChange={(e) => updateBuilding(b.id, { height: Number(e.target.value) || 0 })} />
            </label>
          </div>
          <label style={lbl}>Interior zone id (enter target)
            <input style={inp} value={b.interiorZoneId ?? ''}
              onChange={(e) => updateBuilding(b.id, { interiorZoneId: e.target.value || undefined })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <input style={inp} value={(b.tags ?? []).join(', ')}
              onChange={(e) => updateBuilding(b.id, { tags: csv(e.target.value) })} />
          </label>
          {target.zone && (
            <button type="button" style={{ ...actionBtn, marginTop: 6 }} onClick={() => jumpToZone(target.zone!.id, 'town')}>
              Inspect parent zone ({target.zone.name})
            </button>
          )}
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeBuilding(b.id); clearSelection(); }}>
          Delete Building
        </button>
      </div>
    );
  }

  if (target.kind === 'hub') {
    const h = target.hub;
    if (!h) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This hub was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Hub Properties" />
        <div style={card}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, overflowWrap: 'anywhere' }}>
            ID: <code>{h.id}</code> {target.zone ? `\u00B7 Zone: ${target.zone.name}` : ''}
          </div>
          <label style={lbl}>Name
            <input style={inp} value={h.name} onChange={(e) => updateHub(h.id, { name: e.target.value })} />
          </label>
          <label style={lbl}>Hub type
            <input style={inp} value={h.hubType} onChange={(e) => updateHub(h.id, { hubType: e.target.value })} />
          </label>
          <label style={lbl}>Service types (comma-separated)
            <input style={inp} value={h.serviceTypes.join(', ')}
              onChange={(e) => updateHub(h.id, { serviceTypes: csv(e.target.value) })} />
          </label>
          <label style={lbl}>Connected zone ids (comma-separated)
            <input style={inp} value={h.connectedZoneIds.join(', ')}
              onChange={(e) => updateHub(h.id, { connectedZoneIds: csv(e.target.value) })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <input style={inp} value={(h.tags ?? []).join(', ')}
              onChange={(e) => updateHub(h.id, { tags: csv(e.target.value) })} />
          </label>
          {target.zone && (
            <button type="button" style={{ ...actionBtn, marginTop: 6 }} onClick={() => jumpToZone(target.zone!.id, 'town')}>
              Inspect parent zone ({target.zone.name})
            </button>
          )}
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeHub(h.id); clearSelection(); }}>
          Delete Hub
        </button>
      </div>
    );
  }

  if (target.kind === 'stronghold') {
    const s = target.stronghold;
    if (!s) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This stronghold was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Stronghold Properties" />
        <div style={card}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, overflowWrap: 'anywhere' }}>
            ID: <code>{s.id}</code> {target.zone ? `\u00B7 Zone: ${target.zone.name}` : ''}
          </div>
          <label style={lbl}>Name
            <input style={inp} value={s.name} onChange={(e) => updateStronghold(s.id, { name: e.target.value })} />
          </label>
          <label style={lbl}>Faction id
            <input style={inp} value={s.factionId ?? ''}
              onChange={(e) => updateStronghold(s.id, { factionId: e.target.value || undefined })} />
          </label>
          <label style={lbl}>Defense level
            <input style={inp} type="number" value={s.defenseLevel}
              onChange={(e) => updateStronghold(s.id, { defenseLevel: Number(e.target.value) || 0 })} />
          </label>
          <label style={lbl}>Garrison entity ids (comma-separated)
            <input style={inp} value={s.garrisonEntityIds.join(', ')}
              onChange={(e) => updateStronghold(s.id, { garrisonEntityIds: csv(e.target.value) })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <input style={inp} value={(s.tags ?? []).join(', ')}
              onChange={(e) => updateStronghold(s.id, { tags: csv(e.target.value) })} />
          </label>
          {target.zone && (
            <button type="button" style={{ ...actionBtn, marginTop: 6 }} onClick={() => jumpToZone(target.zone!.id, 'town')}>
              Inspect parent zone ({target.zone.name})
            </button>
          )}
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeStronghold(s.id); clearSelection(); }}>
          Delete Stronghold
        </button>
      </div>
    );
  }

  if (target.kind === 'prop') {
    const pl = target.placement;
    if (!pl) {
      return (
        <div data-testid="wf-extended-selection-inspector" style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This prop placement was deleted.
        </div>
      );
    }
    return (
      <div data-testid="wf-extended-selection-inspector">
        <PanelHeader title="Prop Placement" />
        <div style={card}>
          <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', fontWeight: 600, marginBottom: 4, overflowWrap: 'anywhere' }}>
            {target.definition?.name ?? pl.propId}
          </div>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8, overflowWrap: 'anywhere' }}>
            <div>Placement ID: <code>{pl.id}</code></div>
            <div>Prop definition: <code>{pl.propId}</code></div>
            <GridPosition key={pl.id} x={pl.gridX} y={pl.gridY} label="Move prop" onApply={(gridX, gridY) => {
              useProjectStore.getState().updatePropPlacement(pl.id, {
                gridX, gridY, zoneId: findZoneAtGrid(project.zones, gridX, gridY)?.id,
              });
            }} />
            {target.zone && <div>Zone: {target.zone.name}</div>}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              style={actionBtn}
              onClick={() => {
                setActiveProp(pl.propId);
                setTool('prop-place');
              }}
            >
              Switch to Prop Tool (O)
            </button>
            {target.zone && (
              <button type="button" style={actionBtn} onClick={() => jumpToZone(target.zone!.id)}>
                Inspect parent zone ({target.zone.name})
              </button>
            )}
          </div>
        </div>
        <button type="button" style={buttonDangerFull} onClick={() => { removeSelected(selection); clearSelection(); }}>
          Delete Prop Placement
        </button>
      </div>
    );
  }

  // target.kind === 'tile'
  const decoded = decodeTileHitId(target.id);
  const gx = target.tile?.gridX ?? decoded?.gridX;
  const gy = target.tile?.gridY ?? decoded?.gridY;
  return (
    <div data-testid="wf-extended-selection-inspector">
      <PanelHeader title="Tile Placement" />
      <div style={card}>
        <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', fontWeight: 600, marginBottom: 4, overflowWrap: 'anywhere' }}>
          {target.tile ? `Tile: ${target.tile.tileId}` : 'Painted Tile'}
        </div>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8, overflowWrap: 'anywhere' }}>
          {target.layer && <div>Layer: {target.layer.name} (<code>{target.layer.id}</code>)</div>}
          {gx != null && gy != null && target.tile && target.layer && (
            <GridPosition key={target.id} x={gx} y={gy} label="Move tile" onApply={(gridX, gridY) => {
              const { tile, layer } = target;
              if (!tile || !layer || (gx === gridX && gy === gridY)) return;
              if (layer.tiles.some(t => t.gridX === gridX && t.gridY === gridY)) {
                pushToast('Choose an empty cell in this layer.', 'info');
                return;
              }
              const moved = { ...tile, gridX, gridY };
              useProjectStore.getState().updateTileLayer(layer.id, {
                tiles: layer.tiles.map(t => t === tile ? moved : t),
              });
              useEditorStore.getState().selectKind('tile', tileHitId(layer.id, moved), false);
            }} />
          )}
          {target.zone && <div>Containing zone: {target.zone.name}</div>}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            style={actionBtn}
            onClick={() => {
              if (target.layer) setActiveTileLayer(target.layer.id);
              if (target.tile) setActiveTile(target.tile.tileId);
              setTool('tile-paint');
            }}
          >
            Switch to Tiles Tool (T)
          </button>
          {target.zone && (
            <button type="button" style={actionBtn} onClick={() => jumpToZone(target.zone!.id)}>
              Inspect containing zone ({target.zone.name})
            </button>
          )}
        </div>
      </div>
      <button type="button" style={buttonDangerFull} onClick={() => { removeSelected(selection); clearSelection(); }}>
        Erase Selected Tile
      </button>
    </div>
  );
}
