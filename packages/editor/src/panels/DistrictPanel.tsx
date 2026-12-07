import { useState } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { assignZonesToDistrictInProject } from '../zone-attached.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { frameBounds } from '../viewport.js';
import { getCanvasSize } from '../frame-helpers.js';
import { inputBase as sharedInputStyle } from '../ui/styles.js';
import { ConfirmButton, DraftRecordTextarea, EmptyState } from './shared.js';
import { inputCompact } from '../ui/styles.js';
import type { DistrictMetrics } from '@world-forge/schema';

export function DistrictPanel() {
  const {
    project, updateProject, addDistrict, updateDistrict, removeDistrict,
    addFaction, updateFaction, removeFaction,
    addPressureHotspot, updatePressureHotspot, removePressureHotspot,
  } = useProjectStore();
  const { selection, setSelection, setViewport } = useEditorStore();
  const selectedZoneId = getSelectedZoneId(selection);
  const [expanded, setExpanded] = useState<string | null>(null);

  const handleCreate = () => {
    const id = `district-${Date.now()}`;
    addDistrict({
      id,
      name: `District ${project.districts.length + 1}`,
      zoneIds: [],
      tags: [],
      baseMetrics: { commerce: 50, morale: 50, safety: 50, stability: 50 },
      economyProfile: { supplyCategories: [], scarcityDefaults: {} },
    });
  };

  const selectedZoneIds = selection.zones;
  const tileSize = project.map.tileSize;

  const handleFrameDistrict = (districtId: string) => {
    const district = project.districts.find((d) => d.id === districtId);
    if (!district || district.zoneIds.length === 0) return;
    // EUB-007: filter to only zones that still exist (guard against deleted zones)
    const liveZoneIds = district.zoneIds.filter((zid) => project.zones.some((z) => z.id === zid));
    if (liveZoneIds.length === 0) return;
    setSelection({ zones: liveZoneIds, entities: [], landmarks: [], spawns: [], encounters: [] });
    const items = liveZoneIds.map((zid) => project.zones.find((z) => z.id === zid)).filter(Boolean) as Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
    if (items.length === 0) return;
    const size = getCanvasSize();
    if (!size) return;
    const vp = frameBounds(items, tileSize, size.cw, size.ch);
    if (vp) setViewport(vp);
  };

  const handleAssignZone = (districtId: string) => {
    if (selectedZoneIds.length === 0) return;
    const district = project.districts.find((d) => d.id === districtId);
    if (!district) return;
    updateProject(
      (p) => assignZonesToDistrictInProject(p, selectedZoneIds, districtId),
      selectedZoneIds.length === 1 ? 'Assign zone to district' : 'Assign zones to district',
    );
  };

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Districts</div>
      {project.districts.length === 0 && (
        <EmptyState
          title="No districts"
          description="Group zones into districts to author faction presence and pressure."
          icon={'\u25A3'}
        />
      )}
      {project.districts.map((d) => {
        const isExpanded = expanded === d.id;
        const factions = project.factionPresences.filter((f) => f.districtIds.includes(d.id));
        const hotspots = project.pressureHotspots.filter((h) => d.zoneIds.includes(h.zoneId));

        return (
          <div key={d.id} style={{ marginBottom: 6, padding: 4, background: 'var(--wf-bg-panel)', borderRadius: 3, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ cursor: 'pointer', color: 'var(--wf-text-muted)', fontSize: 10 }}
                onClick={() => setExpanded(isExpanded ? null : d.id)}>
                {isExpanded ? '\u25BC' : '\u25B6'}
              </span>
              <input
                style={{ background: 'transparent', border: 'none', color: 'var(--wf-text-primary)', fontSize: 12, flex: 1 }}
                value={d.name}
                onChange={(e) => updateDistrict(d.id, { name: e.target.value })}
              />
            </div>
            <div
              style={{ fontSize: 10, color: d.zoneIds.length > 0 ? 'var(--wf-accent)' : 'var(--wf-text-muted)', cursor: d.zoneIds.length > 0 ? 'pointer' : 'default', paddingLeft: 14 }}
              onClick={() => d.zoneIds.length > 0 && handleFrameDistrict(d.id)}
            >
              {d.zoneIds.length} zones{factions.length > 0 ? ` · ${factions.length} factions` : ''}{hotspots.length > 0 ? ` · ${hotspots.length} hotspots` : ''}
            </div>
            {selectedZoneIds.length > 0 && (
              <button onClick={() => handleAssignZone(d.id)}
                style={{ fontSize: 10, background: 'var(--wf-bg-control)', color: 'var(--wf-accent)', border: '1px solid var(--wf-border-default)', borderRadius: 2, cursor: 'pointer', padding: '1px 4px', marginTop: 2 }}>
                + Assign {selectedZoneIds.length === 1 ? 'selected zone' : `${selectedZoneIds.length} zones`}
              </button>
            )}

            {isExpanded && (
              <div style={{ marginTop: 6, paddingLeft: 4 }}>
                {/* Metrics */}
                <div style={sectionLabel}>Metrics</div>
                {(['commerce', 'morale', 'safety', 'stability'] as (keyof DistrictMetrics)[]).map((k) => (
                  <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, marginBottom: 2 }}>
                    <span style={{ width: 52, color: 'var(--wf-text-muted)' }}>{k}</span>
                    <input type="range" min={0} max={100} value={d.baseMetrics[k]}
                      style={{ flex: 1 }}
                      onChange={(e) => updateDistrict(d.id, { baseMetrics: { ...d.baseMetrics, [k]: parseInt(e.target.value) } })} />
                    <span style={{ width: 24, color: 'var(--wf-text-primary)', fontSize: 10, textAlign: 'right' }}>{d.baseMetrics[k]}</span>
                  </label>
                ))}

                {/* Tags */}
                <div style={sectionLabel}>Tags</div>
                <input style={inputStyle} value={d.tags.join(', ')} placeholder="comma-separated"
                  onChange={(e) => updateDistrict(d.id, { tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />

                {/* Controlling Faction */}
                <div style={sectionLabel}>Controlling Faction</div>
                <input style={inputStyle} value={d.controllingFaction ?? ''} placeholder="faction ID"
                  onChange={(e) => updateDistrict(d.id, { controllingFaction: e.target.value || undefined })} />

                {/* Economy Profile */}
                <div style={sectionLabel}>Economy — Supply Categories</div>
                <input style={inputStyle} value={d.economyProfile.supplyCategories.join(', ')} placeholder="e.g. weapons, potions"
                  onChange={(e) => updateDistrict(d.id, { economyProfile: { ...d.economyProfile, supplyCategories: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } })} />
                <div style={sectionLabel}>Economy — Scarcity Defaults</div>
                <DraftRecordTextarea
                  style={{ ...inputStyle, minHeight: 40, resize: 'vertical' }}
                  value={d.economyProfile.scarcityDefaults}
                  ownerKey={d.id}
                  placeholder="key=value per line"
                  format={formatScarcityDefaults}
                  parse={parseScarcityDefaults}
                  onChange={(obj) => updateDistrict(d.id, { economyProfile: { ...d.economyProfile, scarcityDefaults: obj } })}
                />

                {/* Faction Presences */}
                <div style={sectionLabel}>Faction Presences</div>
                {factions.map((f) => (
                  <div key={f.factionId} style={{ padding: 3, background: 'var(--wf-bg-app)', borderRadius: 2, marginBottom: 3 }}>
                    <div style={{ fontSize: 11, color: 'var(--wf-text-primary)' }}>{f.factionId}</div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 2 }}>
                      <span style={{ color: 'var(--wf-text-muted)', width: 50 }}>influence</span>
                      <input type="range" min={0} max={100} value={f.influence} style={{ flex: 1 }}
                        onChange={(e) => updateFaction(f.factionId, { influence: parseInt(e.target.value) })} />
                      <span style={{ width: 20, color: 'var(--wf-text-primary)' }}>{f.influence}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 1 }}>
                      <span style={{ color: 'var(--wf-text-muted)', width: 50 }}>alert</span>
                      <input type="range" min={0} max={100} value={f.alertLevel} style={{ flex: 1 }}
                        onChange={(e) => updateFaction(f.factionId, { alertLevel: parseInt(e.target.value) })} />
                      <span style={{ width: 20, color: 'var(--wf-text-primary)' }}>{f.alertLevel}</span>
                    </label>
                    <button style={{ ...smallBtn, color: 'var(--wf-danger-text)' }}
                      onClick={() => removeFaction(f.factionId)}>remove</button>
                  </div>
                ))}
                <button style={smallBtn} onClick={() => {
                  addFaction({
                    factionId: `faction-${Date.now()}`,
                    districtIds: [d.id],
                    influence: 50,
                    alertLevel: 0,
                  });
                }}>+ Faction</button>

                {/* Pressure Hotspots */}
                <div style={sectionLabel}>Pressure Hotspots</div>
                {hotspots.map((h) => (
                  <div key={h.id} style={{ padding: 3, background: 'var(--wf-bg-app)', borderRadius: 2, marginBottom: 3 }}>
                    <div style={{ fontSize: 11, color: 'var(--wf-text-primary)' }}>{h.id}</div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 2 }}>
                      <span style={{ color: 'var(--wf-text-muted)', width: 50 }}>type</span>
                      <input style={{ ...inputStyle, marginTop: 0, fontSize: 10 }} value={h.pressureType}
                        onChange={(e) => updatePressureHotspot(h.id, { pressureType: e.target.value })} />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 1 }}>
                      <span style={{ color: 'var(--wf-text-muted)', width: 50 }}>prob</span>
                      <input style={{ ...inputStyle, marginTop: 0, fontSize: 10 }} type="number" min={0} max={1} step={0.05} value={h.baseProbability}
                        onChange={(e) => updatePressureHotspot(h.id, { baseProbability: parseFloat(e.target.value) || 0 })} />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, marginTop: 1 }}>
                      <span style={{ color: 'var(--wf-text-muted)', width: 50 }}>tags</span>
                      <input style={{ ...inputStyle, marginTop: 0, fontSize: 10 }} value={h.tags.join(', ')}
                        onChange={(e) => updatePressureHotspot(h.id, { tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
                    </label>
                    <button style={{ ...smallBtn, color: 'var(--wf-danger-text)' }}
                      onClick={() => removePressureHotspot(h.id)}>remove</button>
                  </div>
                ))}
                {d.zoneIds.length > 0 && (
                  <button style={smallBtn} onClick={() => {
                    addPressureHotspot({
                      id: `hotspot-${Date.now()}`,
                      zoneId: d.zoneIds[0],
                      pressureType: 'generic',
                      baseProbability: 0.5,
                      tags: [],
                    });
                  }}>+ Hotspot</button>
                )}

                {/* Delete District */}
                <ConfirmButton label="Delete District" onConfirm={() => { removeDistrict(d.id); if (expanded === d.id) setExpanded(null); }}
                  style={{ fontSize: 10, padding: '3px 8px', marginTop: 8, width: 'auto' }} />
              </div>
            )}
          </div>
        );
      })}
      <button onClick={handleCreate}
        style={{ fontSize: 11, background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 3, cursor: 'pointer', padding: '3px 8px', width: '100%' }}>
        + Add District
      </button>
    </div>
  );
}

export function parseScarcityDefaults(text: string): Record<string, number> {
  const obj: Record<string, number> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const rawVal = trimmed.slice(eq + 1).trim();
    if (!key || rawVal === '') continue;
    const n = Number(rawVal);
    if (Number.isFinite(n)) obj[key] = n;
  }
  return obj;
}

export function formatScarcityDefaults(value: Record<string, number>): string {
  return Object.entries(value)
    .filter(([, v]) => Number.isFinite(v))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

const sectionLabel: React.CSSProperties = { fontSize: 10, color: 'var(--wf-text-muted)', marginTop: 6, marginBottom: 2 };
const inputStyle: React.CSSProperties = {
  ...inputCompact, fontSize: 11, padding: '2px 5px',
};
const smallBtn: React.CSSProperties = {
  fontSize: 10, background: 'transparent', color: 'var(--wf-accent)', border: 'none',
  cursor: 'pointer', padding: '2px 0', marginTop: 2,
};
