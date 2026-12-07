// ObjectListPanel.tsx — hierarchical object browser (districts → zones → entities/landmarks/spawns)

import { useState, useEffect, useRef, useMemo } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, isSelected as isSel } from '../store/editor-store.js';
import { computeFrameViewport, getCanvasSize } from '../frame-helpers.js';
import { frameBounds } from '../viewport.js';
import { connectionLabel } from '../connection-lines.js';
import { getModeProfile } from '../mode-profiles.js';
import { EmptyState, VisibilityToggle } from './shared.js';
import { findOrphanedEncounters, reassignEncounterZone, deleteEncounter } from '../orphans.js';
import { pushToast } from '../ui/Toast.js';

/** Keyboard handler — fires callback on Enter or Space, matching button semantics. */
const onEnter = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

/** Build the empty-state message for the object list. Pure, exported for testing. */
export function emptyStateMessage(mode: import('@world-forge/schema').AuthoringMode | undefined): string {
  return `No objects yet. Use the Zone tool to add your first ${getModeProfile(mode).zoneNamePattern.toLowerCase()}.`;
}

interface DistrictGroup {
  districtId: string | null; // null = "Unassigned"
  districtName: string;
  zoneIds: string[];
}

export function ObjectListPanel() {
  const { project, updateProject } = useProjectStore();
  const {
    selection, selectedConnection, selectZone, selectEntity, selectLandmark, selectSpawn, selectEncounter, selectConnection,
    setSelection, setViewport, setRightTab, setLeftCollapsed, setTool, setFocusTarget, hiddenIds,
  } = useEditorStore();

  // ED-B-002: orphaned encounters surface as a dedicated group so the user
  // can see, select, and repair work that would otherwise be invisible.
  const orphanedEncounters = useMemo(() => findOrphanedEncounters(project), [project]);

  const [filter, setFilter] = useState('');
  const [expandedDistricts, setExpandedDistricts] = useState<Set<string>>(() => new Set(['__unassigned__']));
  const [expandedZones, setExpandedZones] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);

  // Group zones by district
  const groups = useMemo((): DistrictGroup[] => {
    const assigned = new Set<string>();
    const result: DistrictGroup[] = [];

    for (const d of project.districts) {
      const zoneIds = d.zoneIds.filter((zid) => {
        const exists = project.zones.some((z) => z.id === zid);
        // EUB-014: log when orphaned zone IDs are filtered from districts
        if (!exists) console.warn(`[ObjectListPanel] District "${d.name}" references orphaned zone "${zid}" — filtered out.`);
        return exists;
      });
      for (const zid of zoneIds) assigned.add(zid);
      result.push({ districtId: d.id, districtName: d.name, zoneIds });
    }

    const unassigned = project.zones.filter((z) => !assigned.has(z.id)).map((z) => z.id);
    if (unassigned.length > 0) {
      result.push({ districtId: null, districtName: 'Unassigned', zoneIds: unassigned });
    }

    return result;
  }, [project]);

  const q = filter.toLowerCase();

  const toggleDistrict = (key: string) => {
    setExpandedDistricts((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleZone = (id: string) => {
    setExpandedZones((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectZone = (id: string) => {
    selectZone(id, false);
    const size = getCanvasSize();
    if (size) {
      const vp = computeFrameViewport({ type: 'zone', id }, project, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const handleSelectEntity = (id: string) => {
    selectEntity(id, false);
    const size = getCanvasSize();
    if (size) {
      const vp = computeFrameViewport({ type: 'entity', id }, project, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const handleSelectLandmark = (id: string) => {
    selectLandmark(id, false);
    const size = getCanvasSize();
    if (size) {
      const vp = computeFrameViewport({ type: 'landmark', id }, project, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const handleSelectSpawn = (id: string) => {
    selectSpawn(id, false);
    const size = getCanvasSize();
    if (size) {
      const vp = computeFrameViewport({ type: 'spawn', id }, project, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const handleSelectItem = (itemId: string, zoneId: string) => {
    selectZone(zoneId, false);
    setFocusTarget({ domain: 'items', subPath: `itemPlacements.${itemId}`, timestamp: Date.now() });
    setRightTab('map');
  };

  const handleSelectEncounter = (id: string, zoneId: string) => {
    selectEncounter(id, false);
    const size = getCanvasSize();
    if (size) {
      const vp = computeFrameViewport({ type: 'zone', id: zoneId }, project, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  const handleSelectConnection = (from: string, to: string) => {
    selectConnection(from, to);
    const size = getCanvasSize();
    if (size) {
      const fromZone = project.zones.find((z) => z.id === from);
      const toZone = project.zones.find((z) => z.id === to);
      const items = [fromZone, toZone].filter(Boolean) as Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
      const vp = frameBounds(items, project.map.tileSize, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  // ED-B-002: repair handlers for orphaned encounters. We go through
  // updateProject so the change is undoable — the user isn't punished for
  // experimenting with Reassign vs Delete.
  const handleReassignOrphan = (encounterId: string, newZoneId: string) => {
    updateProject((p) => reassignEncounterZone(p, encounterId, newZoneId), 'Reassign encounter');
    pushToast('Encounter reassigned. Check the zone it moved into.', 'success', 2500);
  };

  const handleDeleteOrphan = (encounterId: string) => {
    updateProject((p) => deleteEncounter(p, encounterId), 'Delete orphaned encounter');
    pushToast('Orphaned encounter deleted. Use Undo if this was wrong.', 'info', 3000);
  };

  const handleSelectOrphanEncounter = (encounterId: string) => {
    selectEncounter(encounterId, false);
  };

  const handleSelectDistrict = (districtId: string) => {
    const district = project.districts.find((d) => d.id === districtId);
    if (!district || district.zoneIds.length === 0) return;
    setSelection({ zones: district.zoneIds, entities: [], landmarks: [], spawns: [], encounters: [] });
    const size = getCanvasSize();
    if (size) {
      const items = district.zoneIds
        .map((zid) => project.zones.find((z) => z.id === zid))
        .filter(Boolean) as Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
      const vp = frameBounds(items, project.map.tileSize, size.cw, size.ch);
      if (vp) setViewport(vp);
    }
  };

  // Auto-scroll selected item into view
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-selected="true"]');
    if (el) (el as HTMLElement).scrollIntoView({ block: 'nearest' });
  }, [selection]);

  const matchesFilter = (name: string, id: string) => {
    if (!q) return true;
    return name.toLowerCase().includes(q) || id.toLowerCase().includes(q);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter objects..."
        style={{
          width: '100%', background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)',
          borderRadius: 4, padding: '6px 8px', color: 'var(--wf-text-primary)', fontSize: 12,
          outline: 'none', marginBottom: 6, boxSizing: 'border-box',
        }}
      />
      <div ref={listRef} style={{ flex: 1, overflow: 'auto', fontSize: 12 }}>
        {groups.map((group) => {
          const key = group.districtId ?? '__unassigned__';
          const expanded = expandedDistricts.has(key);

          // Filter zones in this group
          const visibleZones = group.zoneIds.filter((zid) => {
            const zone = project.zones.find((z) => z.id === zid);
            if (!zone) return false;
            if (!q) return true;
            // Show zone if it matches, or any child matches
            if (matchesFilter(zone.name, zone.id)) return true;
            const entities = project.entityPlacements.filter((e) => e.zoneId === zid);
            if (entities.some((e) => matchesFilter(e.name ?? e.entityId, e.entityId))) return true;
            const landmarks = project.landmarks.filter((l) => l.zoneId === zid);
            if (landmarks.some((l) => matchesFilter(l.name, l.id))) return true;
            const spawns = project.spawnPoints.filter((s) => s.zoneId === zid);
            if (spawns.some((s) => matchesFilter(s.id, s.id))) return true;
            const encs = project.encounterAnchors.filter((e) => e.zoneId === zid);
            if (encs.some((e) => matchesFilter(e.encounterType, e.id))) return true;
            const items = project.itemPlacements.filter((i) => i.zoneId === zid);
            if (items.some((i) => matchesFilter(i.name ?? i.itemId, i.itemId))) return true;
            return false;
          });

          if (q && visibleZones.length === 0) return null;

          return (
            <div key={key} style={{ marginBottom: 4 }}>
              {/* District header */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => group.districtId ? handleSelectDistrict(group.districtId) : toggleDistrict(key)}
                onKeyDown={onEnter(() => group.districtId ? handleSelectDistrict(group.districtId) : toggleDistrict(key))}
                onDoubleClick={() => toggleDistrict(key)}
                style={{
                  padding: '3px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                  background: 'var(--wf-bg-panel)', borderRadius: 3, fontWeight: 'bold', color: 'var(--wf-accent)',
                }}
              >
                <span style={{ fontSize: 10, width: 12, textAlign: 'center', color: 'var(--wf-text-muted)' }}>
                  {expanded ? '\u25BC' : '\u25B6'}
                </span>
                <span onClick={(e) => { e.stopPropagation(); toggleDistrict(key); }} style={{ cursor: 'pointer' }}>
                  {group.districtName}
                </span>
                <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>
                  {visibleZones.length} zones
                </span>
              </div>

              {expanded && visibleZones.map((zid) => {
                const zone = project.zones.find((z) => z.id === zid);
                if (!zone) return null;
                const zoneExpanded = expandedZones.has(zid);
                const zoneSelected = isSel(selection, 'zone', zid);
                const entities = project.entityPlacements.filter((e) => e.zoneId === zid);
                const landmarks = project.landmarks.filter((l) => l.zoneId === zid);
                const spawns = project.spawnPoints.filter((s) => s.zoneId === zid);
                const encounters = project.encounterAnchors.filter((e) => e.zoneId === zid);
                const items = project.itemPlacements.filter((i) => i.zoneId === zid);
                const childCount = entities.length + landmarks.length + spawns.length + encounters.length + items.length;

                // Filter children
                const visEntities = q ? entities.filter((e) => matchesFilter(e.name ?? e.entityId, e.entityId)) : entities;
                const visLandmarks = q ? landmarks.filter((l) => matchesFilter(l.name, l.id)) : landmarks;
                const visSpawns = q ? spawns.filter((s) => matchesFilter(s.id, s.id)) : spawns;
                const visEncounters = q ? encounters.filter((e) => matchesFilter(e.encounterType, e.id)) : encounters;
                const visItems = q ? items.filter((i) => matchesFilter(i.name ?? i.itemId, i.itemId)) : items;

                return (
                  <div key={zid} style={{ marginLeft: 12 }}>
                    {/* Zone row */}
                    <div
                      data-selected={zoneSelected}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectZone(zid)}
                      onKeyDown={onEnter(() => handleSelectZone(zid))}
                      onDoubleClick={() => toggleZone(zid)}
                      style={{
                        padding: '2px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                        borderLeft: zoneSelected ? '2px solid var(--wf-accent)' : '2px solid transparent',
                        opacity: hiddenIds.has(zid) ? 0.4 : 1,
                      }}
                    >
                      <VisibilityToggle id={zid} />
                      {childCount > 0 && (
                        <span
                          onClick={(e) => { e.stopPropagation(); toggleZone(zid); }}
                          style={{ fontSize: 10, width: 12, textAlign: 'center', color: 'var(--wf-text-muted)', cursor: 'pointer' }}
                        >
                          {zoneExpanded ? '\u25BC' : '\u25B6'}
                        </span>
                      )}
                      {childCount === 0 && <span style={{ width: 12 }} />}
                      <span style={{ color: 'var(--wf-accent)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>Z</span>
                      <span style={{ color: 'var(--wf-text-primary)', fontWeight: zoneSelected ? 600 : 400 }}>{zone.name}</span>
                      {childCount > 0 && (
                        <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>{childCount}</span>
                      )}
                    </div>

                    {/* Zone children */}
                    {zoneExpanded && (
                      <div style={{ marginLeft: 16 }}>
                        {visEntities.map((ep) => {
                          const sel = isSel(selection, 'entity', ep.entityId);
                          return (
                            <div
                              key={ep.entityId}
                              data-selected={sel}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectEntity(ep.entityId)}
                              onKeyDown={onEnter(() => handleSelectEntity(ep.entityId))}
                              style={{
                                padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                borderLeft: sel ? '2px solid var(--wf-success-text)' : '2px solid transparent',
                                opacity: hiddenIds.has(ep.entityId) ? 0.4 : 1,
                              }}
                            >
                              <VisibilityToggle id={ep.entityId} />
                              <span style={{ color: 'var(--wf-success-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>E</span>
                              <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400 }}>{ep.name ?? ep.entityId}</span>
                              <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>{ep.role}</span>
                            </div>
                          );
                        })}
                        {visLandmarks.map((lm) => {
                          const sel = isSel(selection, 'landmark', lm.id);
                          return (
                            <div
                              key={lm.id}
                              data-selected={sel}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectLandmark(lm.id)}
                              onKeyDown={onEnter(() => handleSelectLandmark(lm.id))}
                              style={{
                                padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                borderLeft: sel ? '2px solid var(--wf-accent)' : '2px solid transparent',
                                opacity: hiddenIds.has(lm.id) ? 0.4 : 1,
                              }}
                            >
                              <VisibilityToggle id={lm.id} />
                              <span style={{ color: 'var(--wf-accent)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>L</span>
                              <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400 }}>{lm.name}</span>
                            </div>
                          );
                        })}
                        {visSpawns.map((sp) => {
                          const sel = isSel(selection, 'spawn', sp.id);
                          return (
                            <div
                              key={sp.id}
                              data-selected={sel}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectSpawn(sp.id)}
                              onKeyDown={onEnter(() => handleSelectSpawn(sp.id))}
                              style={{
                                padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                borderLeft: sel ? '2px solid var(--wf-warning)' : '2px solid transparent',
                                opacity: hiddenIds.has(sp.id) ? 0.4 : 1,
                              }}
                            >
                              <VisibilityToggle id={sp.id} />
                              <span style={{ color: 'var(--wf-warning)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>S</span>
                              <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400 }}>{sp.id}</span>
                              {sp.isDefault && <span style={{ fontSize: 9, color: 'var(--wf-text-muted)' }}>(default)</span>}
                            </div>
                          );
                        })}
                        {visItems.map((it) => (
                            <div
                              key={it.itemId}
                              role="button"
                              tabIndex={0}
                              data-testid={`wf-object-item-${it.itemId}`}
                              onClick={() => handleSelectItem(it.itemId, it.zoneId)}
                              onKeyDown={onEnter(() => handleSelectItem(it.itemId, it.zoneId))}
                              style={{
                                padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                borderLeft: '2px solid transparent',
                                opacity: hiddenIds.has(it.itemId) ? 0.4 : 1,
                              }}
                            >
                              <span style={{ color: 'var(--wf-warning)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>I</span>
                              <span style={{ color: 'var(--wf-text-primary)' }}>{it.name ?? it.itemId}</span>
                              {it.slot && <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>{it.slot}</span>}
                            </div>
                        ))}
                        {visEncounters.map((enc) => {
                          const sel = isSel(selection, 'encounter', enc.id);
                          return (
                            <div
                              key={enc.id}
                              data-selected={sel}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectEncounter(enc.id, enc.zoneId)}
                              onKeyDown={onEnter(() => handleSelectEncounter(enc.id, enc.zoneId))}
                              style={{
                                padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                borderLeft: sel ? '2px solid var(--wf-danger)' : '2px solid transparent',
                                opacity: hiddenIds.has(enc.id) ? 0.4 : 1,
                              }}
                            >
                              <VisibilityToggle id={enc.id} />
                              <span style={{ color: 'var(--wf-danger)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>Enc</span>
                              <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400 }}>{enc.id}</span>
                              <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>{enc.encounterType}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {/* Connections section */}
        {project.connections.length > 0 && (() => {
          const visConns = project.connections.filter((c) => {
            if (!q) return true;
            const from = project.zones.find((z) => z.id === c.fromZoneId);
            const to = project.zones.find((z) => z.id === c.toZoneId);
            const label = connectionLabel(c, project.zones).toLowerCase();
            const cond = (c.condition ?? '').toLowerCase();
            return label.includes(q) || cond.includes(q);
          });
          if (visConns.length === 0) return null;
          return (
            <div style={{ marginTop: 8, marginBottom: 4 }}>
              <div style={{ padding: '3px 4px', background: 'var(--wf-bg-panel)', borderRadius: 3, fontWeight: 'bold', color: 'var(--wf-text-muted)', fontSize: 11 }}>
                Connections ({visConns.length})
              </div>
              {visConns.map((c) => {
                const isSel = selectedConnection?.from === c.fromZoneId && selectedConnection?.to === c.toZoneId;
                return (
                  <div
                    key={`${c.fromZoneId}::${c.toZoneId}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectConnection(c.fromZoneId, c.toZoneId)}
                    onKeyDown={onEnter(() => handleSelectConnection(c.fromZoneId, c.toZoneId))}
                    style={{
                      padding: '2px 4px', marginLeft: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                      borderLeft: isSel ? '2px solid var(--wf-accent)' : '2px solid transparent',
                    }}
                  >
                    <span style={{ color: 'var(--wf-text-muted)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px' }}>C</span>
                    {c.kind && c.kind !== 'passage' && (
                      <span style={{ fontSize: 9, color: 'var(--wf-text-muted)', background: 'var(--wf-bg-control)', borderRadius: 2, padding: '0 3px' }}>{c.kind}</span>
                    )}
                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: isSel ? 600 : 400 }}>{connectionLabel(c, project.zones)}</span>
                    {c.condition && <span style={{ fontSize: 9, color: 'var(--wf-warning)' }} title={c.condition}>&#9679;</span>}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* ED-B-002: Orphaned encounters — encounters whose zone was deleted.
            Kept visible + selectable + repairable so the user never silently
            loses authored encounter data when a zone is removed. */}
        {orphanedEncounters.length > 0 && (
          <div data-testid="orphaned-encounters" style={{ marginTop: 12, marginBottom: 4 }}>
            <div
              style={{
                padding: '3px 4px', background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))', borderRadius: 3, fontWeight: 'bold',
                color: 'var(--wf-danger-text)', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6,
              }}
              title="These encounters reference a zone that has been deleted. Reassign or delete them below."
            >
              <span>Orphaned encounters ({orphanedEncounters.length})</span>
            </div>
            <div style={{ marginLeft: 12, fontSize: 11, color: 'var(--wf-text-muted)', padding: '3px 4px' }}>
              Their zone was deleted. Reassign or delete — either action can be undone.
            </div>
            {orphanedEncounters.map(({ encounter, missingZoneId }) => {
              const sel = isSel(selection, 'encounter', encounter.id);
              return (
                <div
                  key={encounter.id}
                  data-selected={sel}
                  data-testid={`orphaned-encounter-${encounter.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectOrphanEncounter(encounter.id)}
                  onKeyDown={onEnter(() => handleSelectOrphanEncounter(encounter.id))}
                  style={{
                    padding: '3px 4px', marginLeft: 12, cursor: 'pointer',
                    display: 'flex', flexDirection: 'column', gap: 3,
                    borderLeft: sel ? '2px solid var(--wf-danger)' : '2px solid transparent',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{
                      color: 'var(--wf-danger-text)', fontSize: 9, fontWeight: 'bold',
                      background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px',
                    }}>Orphan</span>
                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400 }}>{encounter.id}</span>
                    <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)' }}>
                      {encounter.encounterType}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginLeft: 2 }}>
                    was in zone "{missingZoneId}" (missing)
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginLeft: 2 }}>
                    <select
                      aria-label={`Reassign encounter ${encounter.id} to another zone`}
                      defaultValue=""
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const target = e.target.value;
                        if (target) handleReassignOrphan(encounter.id, target);
                      }}
                      style={{
                        background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 3,
                        color: 'var(--wf-text-primary)', fontSize: 11, padding: '2px 4px', flex: 1,
                      }}
                    >
                      <option value="">Reassign to zone…</option>
                      {project.zones.map((z) => (
                        <option key={z.id} value={z.id}>{z.name}</option>
                      ))}
                    </select>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDeleteOrphan(encounter.id); }}
                      style={{
                        background: 'var(--wf-bg-control)', border: '1px solid var(--wf-border-default)', borderRadius: 3,
                        color: 'var(--wf-danger-text)', fontSize: 11, padding: '2px 8px', cursor: 'pointer',
                      }}
                      title="Remove this orphaned encounter. Use Undo to restore."
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {project.zones.length === 0 && (
          <EmptyState
            title="No objects yet"
            description={`Use the Zone tool to add your first ${getModeProfile(project.mode).zoneNamePattern.toLowerCase()}.`}
            actions={[{
              label: 'Paint a Zone (Z)',
              onClick: () => {
                setTool('zone-paint');
                setLeftCollapsed(false);
              },
            }]}
          />
        )}
      </div>
    </div>
  );
}
