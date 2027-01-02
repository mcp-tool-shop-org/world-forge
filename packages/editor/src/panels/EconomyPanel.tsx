import type { CSSProperties } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { DraftCommaListInput, PanelHeader, EmptyState } from './shared.js';
import { buttonBase } from '../ui/styles.js';
import { ItemProperties } from './ItemProperties.js';
import { TransitionProperties } from './TransitionProperties.js';

const card: CSSProperties = { border: '1px solid var(--wf-border-default)', borderRadius: 4, padding: 6, marginBottom: 6, background: 'var(--wf-bg-panel)' };
const rowHead: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 };
const lbl: CSSProperties = { display: 'block', fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 };
const inp: CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '3px 5px', background: 'var(--wf-bg-app)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 3, marginTop: 2 };
const addBtn: CSSProperties = { ...buttonBase, padding: '3px 8px', fontSize: 11, borderRadius: 3 };
const delBtn: CSSProperties = { ...buttonBase, padding: '0 6px', fontSize: 12 };
const section: CSSProperties = { fontSize: 11, color: 'var(--wf-text-muted)', margin: '10px 0 4px' };

/**
 * EconomyPanel — edit the selected zone's market nodes + crafting stations
 * (zone-attached town economy). Rendered in the Map tab under ZoneProperties
 * when a single zone is selected; null otherwise.
 */
export function EconomyPanel() {
  const {
    project,
    addMarketNode, updateMarketNode, removeMarketNode,
    addCraftingStation, updateCraftingStation, removeCraftingStation,
  } = useProjectStore(useShallow((s) => ({
    project: s.project,
    addMarketNode: s.addMarketNode,
    updateMarketNode: s.updateMarketNode,
    removeMarketNode: s.removeMarketNode,
    addCraftingStation: s.addCraftingStation,
    updateCraftingStation: s.updateCraftingStation,
    removeCraftingStation: s.removeCraftingStation,
  })));
  const selection = useEditorStore((s) => s.selection);
  const zoneId = getSelectedZoneId(selection);
  if (!zoneId || !project.zones.some((z) => z.id === zoneId)) return null;

  const markets = (project.marketNodes ?? []).filter((m) => m.zoneId === zoneId);
  const stations = (project.craftingStations ?? []).filter((c) => c.zoneId === zoneId);

  return (
    <>
    <div style={{ marginTop: 12 }} data-testid="wf-economy-panel">
      <PanelHeader title="Economy" />

      <div style={{ ...section, marginTop: 0 }}>Markets ({markets.length})</div>
      {markets.length === 0 && (
        <EmptyState
          title="No markets"
          description="Add a market node to this zone to author supply categories and prices."
          icon={'\u25A7'}
        />
      )}
      {markets.map((m) => (
        <div key={m.id} style={card}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{m.id}</span>
            <button type="button" title="Remove market" aria-label={`Remove market ${m.id}`} style={delBtn} onClick={() => removeMarketNode(m.id)}>×</button>
          </div>
          <label style={lbl}>Supply categories (comma-separated)
            <DraftCommaListInput style={inp} value={m.supplyCategories} ownerKey={m.id}
              onChange={(supplyCategories) => updateMarketNode(m.id, { supplyCategories })} />
          </label>
          <label style={lbl}>Price modifier
            <input style={inp} type="number" step="0.1" value={m.priceModifier}
              onChange={(e) => updateMarketNode(m.id, { priceModifier: Number(e.target.value) || 0 })} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 4 }}>
            <input type="checkbox" checked={m.contrabandAvailable}
              onChange={(e) => updateMarketNode(m.id, { contrabandAvailable: e.target.checked })} /> Contraband available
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
        </div>
      ))}
      <button type="button" style={addBtn} onClick={() => addMarketNode({ id: `market-${Date.now()}`, zoneId, supplyCategories: [], priceModifier: 1, contrabandAvailable: false })}>+ Add market</button>

      <div style={section}>Crafting Stations ({stations.length})</div>
      {stations.map((c) => (
        <div key={c.id} style={card}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{c.id}</span>
            <button type="button" title="Remove station" aria-label={`Remove crafting station ${c.id}`} style={delBtn} onClick={() => removeCraftingStation(c.id)}>×</button>
          </div>
          <label style={lbl}>Station type
            <input style={inp} value={c.stationType}
              onChange={(e) => updateCraftingStation(c.id, { stationType: e.target.value })} />
          </label>
          <label style={lbl}>Recipes (comma-separated)
            <DraftCommaListInput style={inp} value={c.availableRecipes} ownerKey={c.id}
              onChange={(availableRecipes) => updateCraftingStation(c.id, { availableRecipes })} />
          </label>
        </div>
      ))}
      <button type="button" style={addBtn} onClick={() => addCraftingStation({ id: `craft-${Date.now()}`, zoneId, stationType: 'general', availableRecipes: [] })}>+ Add crafting station</button>
    </div>
    <ItemProperties />
    <TransitionProperties />
    </>
  );
}
