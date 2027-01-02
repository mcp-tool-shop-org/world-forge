import type { CSSProperties } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { DraftCommaListInput, PanelHeader, EmptyState, useFocusHighlight } from './shared.js';
import { buttonBase } from '../ui/styles.js';

const card: CSSProperties = { border: '1px solid var(--wf-border-default)', borderRadius: 4, padding: 6, marginBottom: 6, background: 'var(--wf-bg-panel)' };
const rowHead: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 };
const lbl: CSSProperties = { display: 'block', fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 };
const inp: CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '3px 5px', background: 'var(--wf-bg-app)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 3, marginTop: 2 };
const addBtn: CSSProperties = { ...buttonBase, padding: '3px 8px', fontSize: 11, borderRadius: 3 };
const delBtn: CSSProperties = { ...buttonBase, padding: '0 6px', fontSize: 12 };
const section: CSSProperties = { fontSize: 11, color: 'var(--wf-text-muted)', margin: '10px 0 4px' };
const grid2: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 };
const numInp = (v: number, on: (n: number) => void) => (
  <input style={inp} type="number" value={v} onChange={(e) => on(Number(e.target.value) || 0)} />
);

/**
 * TownStructuresPanel — edit the selected zone's placed town structures:
 * buildings, hubs, and strongholds. Rendered in the Map tab under EconomyPanel
 * when a single zone is selected; null otherwise. Sibling of EconomyPanel —
 * structures change independently of the market/crafting economy fields.
 */
export function TownStructuresPanel() {
  const {
    project,
    addBuilding, updateBuilding, removeBuilding,
    addHub, updateHub, removeHub,
    addStronghold, updateStronghold, removeStronghold,
  } = useProjectStore(useShallow((s) => ({
    project: s.project,
    addBuilding: s.addBuilding,
    updateBuilding: s.updateBuilding,
    removeBuilding: s.removeBuilding,
    addHub: s.addHub,
    updateHub: s.updateHub,
    removeHub: s.removeHub,
    addStronghold: s.addStronghold,
    updateStronghold: s.updateStronghold,
    removeStronghold: s.removeStronghold,
  })));
  const selection = useEditorStore((s) => s.selection);
  const zoneId = getSelectedZoneId(selection);
  const focusRef = useFocusHighlight('town');
  const zone = zoneId ? project.zones.find((z) => z.id === zoneId) : undefined;
  if (!zoneId || !zone) return null;

  const ox = zone.gridX;
  const oy = zone.gridY;

  const buildings = (project.buildings ?? []).filter((b) => b.zoneId === zoneId);
  const hubs = (project.hubs ?? []).filter((h) => h.zoneId === zoneId);
  const strongholds = (project.strongholds ?? []).filter((s) => s.zoneId === zoneId);

  return (
    <div ref={focusRef} style={{ marginTop: 12 }} data-testid="wf-town-structures-panel">
      <PanelHeader title="Town Structures" />

      <div style={{ ...section, marginTop: 0 }}>Buildings ({buildings.length})</div>
      {buildings.length === 0 && hubs.length === 0 && strongholds.length === 0 && (
        <EmptyState
          title="No town structures"
          description="Add a building, hub, or stronghold to furnish this zone."
          icon={'\u25A8'}
        />
      )}
      {buildings.map((b) => (
        <div key={b.id} style={card}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{b.id}</span>
            <button type="button" title="Remove building" aria-label={`Remove building ${b.name || b.id}`} style={delBtn} onClick={() => removeBuilding(b.id)}>×</button>
          </div>
          <label style={lbl}>Name
            <input style={inp} value={b.name} onChange={(e) => updateBuilding(b.id, { name: e.target.value })} />
          </label>
          <label style={lbl}>Building type
            <input style={inp} value={b.buildingType} onChange={(e) => updateBuilding(b.id, { buildingType: e.target.value })} />
          </label>
          <div style={grid2}>
            <label style={lbl}>Grid X{numInp(b.gridX, (n) => updateBuilding(b.id, { gridX: n }))}</label>
            <label style={lbl}>Grid Y{numInp(b.gridY, (n) => updateBuilding(b.id, { gridY: n }))}</label>
            <label style={lbl}>Width{numInp(b.width, (n) => updateBuilding(b.id, { width: n }))}</label>
            <label style={lbl}>Height{numInp(b.height, (n) => updateBuilding(b.id, { height: n }))}</label>
          </div>
          <label style={lbl}>Interior zone id (enter target)
            <input style={inp} value={b.interiorZoneId ?? ''}
              onChange={(e) => updateBuilding(b.id, { interiorZoneId: e.target.value || undefined })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <DraftCommaListInput style={inp} value={b.tags} ownerKey={b.id}
              onChange={(tags) => updateBuilding(b.id, { tags })} />
          </label>
        </div>
      ))}
      <button type="button" style={addBtn} onClick={() => addBuilding({ id: `building-${Date.now()}`, name: 'Building', buildingType: 'house', gridX: ox, gridY: oy, width: 2, height: 2, zoneId, tags: [] })}>+ Add building</button>

      <div style={section}>Hubs ({hubs.length})</div>
      {hubs.map((h) => (
        <div key={h.id} style={card}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{h.id}</span>
            <button type="button" title="Remove hub" aria-label={`Remove hub ${h.name || h.id}`} style={delBtn} onClick={() => removeHub(h.id)}>×</button>
          </div>
          <label style={lbl}>Name
            <input style={inp} value={h.name} onChange={(e) => updateHub(h.id, { name: e.target.value })} />
          </label>
          <label style={lbl}>Hub type
            <input style={inp} value={h.hubType} onChange={(e) => updateHub(h.id, { hubType: e.target.value })} />
          </label>
          <label style={lbl}>Service types (comma-separated)
            <DraftCommaListInput style={inp} value={h.serviceTypes} ownerKey={h.id}
              onChange={(serviceTypes) => updateHub(h.id, { serviceTypes })} />
          </label>
          <label style={lbl}>Connected zone ids (comma-separated)
            <DraftCommaListInput style={inp} value={h.connectedZoneIds} ownerKey={h.id}
              onChange={(connectedZoneIds) => updateHub(h.id, { connectedZoneIds })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <DraftCommaListInput style={inp} value={h.tags} ownerKey={h.id}
              onChange={(tags) => updateHub(h.id, { tags })} />
          </label>
        </div>
      ))}
      <button type="button" style={addBtn} onClick={() => addHub({ id: `hub-${Date.now()}`, name: 'Hub', zoneId, hubType: 'town-center', serviceTypes: [], connectedZoneIds: [], tags: [] })}>+ Add hub</button>

      <div style={section}>Strongholds ({strongholds.length})</div>
      {strongholds.map((s) => (
        <div key={s.id} style={card}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{s.id}</span>
            <button type="button" title="Remove stronghold" aria-label={`Remove stronghold ${s.name || s.id}`} style={delBtn} onClick={() => removeStronghold(s.id)}>×</button>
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
            <DraftCommaListInput style={inp} value={s.garrisonEntityIds} ownerKey={s.id}
              onChange={(garrisonEntityIds) => updateStronghold(s.id, { garrisonEntityIds })} />
          </label>
          <label style={lbl}>Tags (comma-separated)
            <DraftCommaListInput style={inp} value={s.tags} ownerKey={s.id}
              onChange={(tags) => updateStronghold(s.id, { tags })} />
          </label>
        </div>
      ))}
      <button type="button" style={addBtn} onClick={() => addStronghold({ id: `stronghold-${Date.now()}`, name: 'Stronghold', zoneId, defenseLevel: 1, garrisonEntityIds: [], tags: [] })}>+ Add stronghold</button>
    </div>
  );
}
