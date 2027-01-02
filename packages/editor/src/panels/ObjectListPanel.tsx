// ObjectListPanel.tsx — hierarchical object browser (districts → zones → entities/landmarks/spawns)

import { useState, useEffect, useRef, useMemo, type KeyboardEvent } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, isSelected as isSel } from '../store/editor-store.js';
import { computeFrameViewport, getCanvasSize } from '../frame-helpers.js';
import { frameBounds } from '../viewport.js';
import { connectionLabel } from '../connection-lines.js';
import { getModeProfile } from '../mode-profiles.js';
import { EmptyState, VisibilityToggle } from './shared.js';
import { findOrphanedEncounters, reassignEncounterZone, deleteEncounter } from '../orphans.js';
import { pushToast } from '../ui/Toast.js';
import { runCommand } from '../command-registry.js';
import { productionExecuteStores } from './speed-panel-stores.js';

/** Build the empty-state message for the object list. Pure, exported for testing. */
export function emptyStateMessage(mode: import('@world-forge/schema').AuthoringMode | undefined): string {
  return `No objects yet. Use the Zone tool to add your first ${getModeProfile(mode).zoneNamePattern.toLowerCase()}.`;
}

interface DistrictGroup {
  districtId: string | null; // null = "Unassigned"
  districtName: string;
  zoneIds: string[];
}

interface VisibleTreeNode {
  id: string;
  parentId?: string;
  expandable?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onActivate: () => void;
}

export function ObjectListPanel() {
  const project = useProjectStore((s) => s.project);
  const { updateProject } = useProjectStore.getState();
  const selection = useEditorStore((s) => s.selection);
  const selectedConnection = useEditorStore((s) => s.selectedConnection);
  const hiddenIds = useEditorStore((s) => s.hiddenIds);
  const {
    selectZone, selectEntity, selectLandmark, selectSpawn, selectEncounter, selectConnection,
    setSelection, setViewport, setRightTab, setLeftCollapsed, setTool, setFocusTarget,
  } = useEditorStore.getState();

  // ED-B-002: orphaned encounters surface as a dedicated group so the user
  // can see, select, and repair work that would otherwise be invisible.
  const orphanedEncounters = useMemo(() => findOrphanedEncounters(project), [project]);

  const [filter, setFilter] = useState('');
  const [expandedDistricts, setExpandedDistricts] = useState<Set<string>>(() => new Set(['__unassigned__']));
  const [expandedZones, setExpandedZones] = useState<Set<string>>(new Set());
  const [activeTreeId, setActiveTreeId] = useState<string | null>(null);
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

  const q = filter.trim().toLowerCase();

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

  // Precompute filtered tree data so both empty-filter feedback (F-c69ab492) and
  // WAI-ARIA TreeView keyboard navigation (F-a97680e5) operate on the exact rendered rows.
  const visibleGroups = groups
    .map((group) => {
      const key = group.districtId ?? '__unassigned__';
      const visibleZones = group.zoneIds
        .map((zid) => {
          const zone = project.zones.find((z) => z.id === zid);
          if (!zone) return null;
          const entities = project.entityPlacements.filter((e) => e.zoneId === zid);
          const landmarks = project.landmarks.filter((l) => l.zoneId === zid);
          const spawns = project.spawnPoints.filter((s) => s.zoneId === zid);
          const encounters = project.encounterAnchors.filter((e) => e.zoneId === zid);
          const items = project.itemPlacements.filter((i) => i.zoneId === zid);
          const childCount = entities.length + landmarks.length + spawns.length + encounters.length + items.length;

          const visEntities = q ? entities.filter((e) => matchesFilter(e.name ?? e.entityId, e.entityId)) : entities;
          const visLandmarks = q ? landmarks.filter((l) => matchesFilter(l.name, l.id)) : landmarks;
          const visSpawns = q ? spawns.filter((s) => matchesFilter(s.id, s.id)) : spawns;
          const visEncounters = q ? encounters.filter((e) => matchesFilter(e.encounterType, e.id)) : encounters;
          const visItems = q ? items.filter((i) => matchesFilter(i.name ?? i.itemId, i.itemId)) : items;
          const visChildCount = visEntities.length + visLandmarks.length + visSpawns.length + visEncounters.length + visItems.length;

          if (q && !matchesFilter(zone.name, zone.id) && visChildCount === 0) return null;
          const zoneExpanded = q ? visChildCount > 0 : expandedZones.has(zid);
          return {
            zone,
            childCount,
            visEntities,
            visLandmarks,
            visSpawns,
            visEncounters,
            visItems,
            visChildCount,
            zoneExpanded,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      const districtMatches = !q || matchesFilter(group.districtName, group.districtId ?? '__unassigned__');
      if (q && visibleZones.length === 0 && !districtMatches) return null;
      const expanded = q ? visibleZones.length > 0 : expandedDistricts.has(key);
      return { group, key, expanded, visibleZones };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const visConns = project.connections.filter((c) => {
    if (!q) return true;
    const label = connectionLabel(c, project.zones).toLowerCase();
    const cond = (c.condition ?? '').toLowerCase();
    return label.includes(q) || cond.includes(q);
  });

  const visOrphanedEncounters = q
    ? orphanedEncounters.filter(
        ({ encounter, missingZoneId }) =>
          matchesFilter(encounter.encounterType, encounter.id) || missingZoneId.toLowerCase().includes(q),
      )
    : orphanedEncounters;

  const hasAnyObjects = project.zones.length > 0 || project.connections.length > 0 || orphanedEncounters.length > 0;
  const hasVisibleMatches = visibleGroups.length > 0 || visConns.length > 0 || visOrphanedEncounters.length > 0;
  const isEmptyFiltered = q.length > 0 && hasAnyObjects && !hasVisibleMatches;

  // Build ordered visible tree nodes for WAI-ARIA keyboard navigation
  const visibleTreeNodes: VisibleTreeNode[] = [];
  for (const vg of visibleGroups) {
    const districtTreeId = `district:${vg.key}`;
    visibleTreeNodes.push({
      id: districtTreeId,
      expandable: vg.visibleZones.length > 0,
      expanded: vg.expanded,
      onToggleExpand: () => toggleDistrict(vg.key),
      onActivate: () => (vg.group.districtId ? handleSelectDistrict(vg.group.districtId) : toggleDistrict(vg.key)),
    });
    if (vg.expanded) {
      for (const vz of vg.visibleZones) {
        const zoneTreeId = `zone:${vz.zone.id}`;
        visibleTreeNodes.push({
          id: zoneTreeId,
          parentId: districtTreeId,
          expandable: vz.childCount > 0,
          expanded: vz.zoneExpanded,
          onToggleExpand: () => toggleZone(vz.zone.id),
          onActivate: () => handleSelectZone(vz.zone.id),
        });
        if (vz.zoneExpanded) {
          for (const ep of vz.visEntities) {
            visibleTreeNodes.push({
              id: `entity:${ep.entityId}`,
              parentId: zoneTreeId,
              onActivate: () => handleSelectEntity(ep.entityId),
            });
          }
          for (const lm of vz.visLandmarks) {
            visibleTreeNodes.push({
              id: `landmark:${lm.id}`,
              parentId: zoneTreeId,
              onActivate: () => handleSelectLandmark(lm.id),
            });
          }
          for (const sp of vz.visSpawns) {
            visibleTreeNodes.push({
              id: `spawn:${sp.id}`,
              parentId: zoneTreeId,
              onActivate: () => handleSelectSpawn(sp.id),
            });
          }
          for (const it of vz.visItems) {
            visibleTreeNodes.push({
              id: `item:${it.itemId}`,
              parentId: zoneTreeId,
              onActivate: () => handleSelectItem(it.itemId, it.zoneId),
            });
          }
          for (const enc of vz.visEncounters) {
            visibleTreeNodes.push({
              id: `encounter:${enc.id}`,
              parentId: zoneTreeId,
              onActivate: () => handleSelectEncounter(enc.id, enc.zoneId),
            });
          }
        }
      }
    }
  }
  for (const c of visConns) {
    visibleTreeNodes.push({
      id: `connection:${c.fromZoneId}::${c.toZoneId}`,
      onActivate: () => handleSelectConnection(c.fromZoneId, c.toZoneId),
    });
  }
  for (const { encounter } of visOrphanedEncounters) {
    visibleTreeNodes.push({
      id: `orphan:${encounter.id}`,
      onActivate: () => handleSelectOrphanEncounter(encounter.id),
    });
  }

  const effectiveActiveTreeId = visibleTreeNodes.some((n) => n.id === activeTreeId)
    ? activeTreeId
    : (visibleTreeNodes[0]?.id ?? null);

  const focusTreeId = (treeId: string) => {
    setActiveTreeId(treeId);
    const items = listRef.current?.querySelectorAll?.('[role="treeitem"]');
    if (!items) return;
    for (const el of Array.from(items)) {
      if (el.getAttribute('data-tree-id') === treeId) {
        (el as HTMLElement).focus?.();
        break;
      }
    }
  };

  const handleTreeKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    const tag = targetEl?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (visibleTreeNodes.length === 0) return;

    const closestTreeItem = targetEl?.closest?.('[role="treeitem"]') as HTMLElement | null;
    const currentId = closestTreeItem?.getAttribute?.('data-tree-id') ?? effectiveActiveTreeId;
    const idx = Math.max(0, visibleTreeNodes.findIndex((n) => n.id === currentId));
    const currentNode = visibleTreeNodes[idx];
    if (!currentNode) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation?.();
      const next = visibleTreeNodes[Math.min(idx + 1, visibleTreeNodes.length - 1)];
      if (next) focusTreeId(next.id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation?.();
      const prev = visibleTreeNodes[Math.max(idx - 1, 0)];
      if (prev) focusTreeId(prev.id);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation?.();
      focusTreeId(visibleTreeNodes[0].id);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation?.();
      focusTreeId(visibleTreeNodes[visibleTreeNodes.length - 1].id);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation?.();
      if (currentNode.expandable) {
        if (!currentNode.expanded) {
          currentNode.onToggleExpand?.();
        } else {
          const firstChild = visibleTreeNodes[idx + 1];
          if (firstChild && firstChild.parentId === currentNode.id) {
            focusTreeId(firstChild.id);
          }
        }
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation?.();
      if (currentNode.expandable && currentNode.expanded) {
        currentNode.onToggleExpand?.();
      } else if (currentNode.parentId) {
        focusTreeId(currentNode.parentId);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      const isNestedActionButton = tag === 'BUTTON' && targetEl?.getAttribute?.('role') !== 'treeitem';
      if (!isNestedActionButton) {
        e.preventDefault();
        e.stopPropagation?.();
        currentNode.onActivate();
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
        <input
          aria-label="Filter objects"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter objects..."
          style={{
            flex: 1, minWidth: 0, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)',
            borderRadius: 4, padding: '6px 8px', color: 'var(--wf-text-primary)', fontSize: 12,
            boxSizing: 'border-box',
          }}
        />
        <button
          type="button"
          data-testid="wf-object-list-add-zone"
          onClick={() => {
            const size = getCanvasSize();
            const stores = productionExecuteStores();
            runCommand('create-zone', {
              stores: size ? { ...stores, canvasSize: { w: size.cw, h: size.ch } } : stores,
            });
          }}
          style={{
            background: 'var(--wf-bg-control)', border: '1px solid var(--wf-border-default)',
            borderRadius: 4, padding: '4px 8px', color: 'var(--wf-text-primary)', fontSize: 11,
            cursor: 'pointer', flexShrink: 0,
          }}
        >
          + Zone
        </button>
      </div>
      <div
        ref={listRef}
        role="tree"
        aria-label="World objects"
        onKeyDown={handleTreeKeyDown}
        style={{ flex: 1, overflow: 'auto', fontSize: 12 }}
      >
        {visibleGroups.map(({ group, key, expanded, visibleZones }) => {
          const districtTreeId = `district:${key}`;
          const districtSelected = group.zoneIds.length > 0 && group.zoneIds.every((zid) => isSel(selection, 'zone', zid));

          return (
            <div
              key={key}
              role="treeitem"
              aria-level={1}
              aria-expanded={visibleZones.length > 0 ? expanded : undefined}
              aria-selected={districtSelected}
              data-tree-id={districtTreeId}
              tabIndex={effectiveActiveTreeId === districtTreeId ? 0 : -1}
              onFocus={() => setActiveTreeId(districtTreeId)}
              style={{ marginBottom: 4 }}
            >
              {/* District header */}
              <div
                style={{
                  padding: '3px 4px', display: 'flex', alignItems: 'center', gap: 4,
                  background: 'var(--wf-bg-panel)', borderRadius: 3, fontWeight: 'bold', minWidth: 0,
                }}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Collapse' : 'Expand'} ${group.districtName}`}
                  onClick={() => toggleDistrict(key)}
                  style={{
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    fontSize: 10, width: 14, textAlign: 'center', color: 'var(--wf-text-muted)', padding: 0, flexShrink: 0,
                  }}
                >
                  {expanded ? '\u25BC' : '\u25B6'}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => group.districtId ? handleSelectDistrict(group.districtId) : toggleDistrict(key)}
                  onDoubleClick={() => toggleDistrict(key)}
                  style={{
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    color: 'var(--wf-accent-text)', fontWeight: 'bold', fontSize: 'inherit', padding: 0,
                    textAlign: 'left', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}
                >
                  {group.districtName}
                </button>
                <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>
                  {visibleZones.length} zones
                </span>
              </div>

              {expanded && visibleZones.length > 0 && (
                <div role="group">
                  {visibleZones.map(({
                    zone, childCount, visEntities, visLandmarks, visSpawns, visEncounters, visItems, visChildCount, zoneExpanded,
                  }) => {
                    const zid = zone.id;
                    const zoneTreeId = `zone:${zid}`;
                    const zoneSelected = isSel(selection, 'zone', zid);

                    return (
                      <div
                        key={zid}
                        role="treeitem"
                        aria-level={2}
                        aria-expanded={childCount > 0 ? zoneExpanded : undefined}
                        aria-selected={zoneSelected}
                        data-selected={zoneSelected}
                        data-tree-id={zoneTreeId}
                        tabIndex={effectiveActiveTreeId === zoneTreeId ? 0 : -1}
                        onFocus={(e) => {
                          e.stopPropagation?.();
                          setActiveTreeId(zoneTreeId);
                        }}
                        style={{ marginLeft: 12 }}
                      >
                        {/* Zone row */}
                        <div
                          style={{
                            padding: '2px 4px', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                            borderLeft: zoneSelected ? '2px solid var(--wf-accent)' : '2px solid transparent',
                            opacity: hiddenIds.has(zid) ? 0.4 : 1,
                          }}
                        >
                          <VisibilityToggle id={zid} />
                          {childCount > 0 ? (
                            <button
                              type="button"
                              tabIndex={-1}
                              aria-expanded={zoneExpanded}
                              aria-label={`${zoneExpanded ? 'Collapse' : 'Expand'} ${zone.name}`}
                              onClick={() => toggleZone(zid)}
                              style={{
                                background: 'transparent', border: 'none', padding: 0, fontSize: 10, width: 12,
                                textAlign: 'center', color: 'var(--wf-text-muted)', cursor: 'pointer', flexShrink: 0,
                              }}
                            >
                              {zoneExpanded ? '\u25BC' : '\u25B6'}
                            </button>
                          ) : (
                            <span style={{ width: 12, flexShrink: 0 }} />
                          )}
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => handleSelectZone(zid)}
                            onDoubleClick={() => toggleZone(zid)}
                            style={{
                              flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4,
                              background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                            }}
                          >
                            <span style={{ color: 'var(--wf-accent-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>Z</span>
                            <span style={{ color: 'var(--wf-text-primary)', fontWeight: zoneSelected ? 600 : 400, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{zone.name}</span>
                          </button>
                          {childCount > 0 && (
                            <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>{childCount}</span>
                          )}
                        </div>

                        {/* Zone children */}
                        {zoneExpanded && visChildCount > 0 && (
                          <div role="group" style={{ marginLeft: 16 }}>
                            {visEntities.map((ep) => {
                              const sel = isSel(selection, 'entity', ep.entityId);
                              const treeId = `entity:${ep.entityId}`;
                              return (
                                <div
                                  key={ep.entityId}
                                  role="treeitem"
                                  aria-level={3}
                                  aria-selected={sel}
                                  data-selected={sel}
                                  data-tree-id={treeId}
                                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                                  onFocus={(e) => {
                                    e.stopPropagation?.();
                                    setActiveTreeId(treeId);
                                  }}
                                  style={{
                                    padding: '1px 4px', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                                    borderLeft: sel ? '2px solid var(--wf-success-text)' : '2px solid transparent',
                                    opacity: hiddenIds.has(ep.entityId) ? 0.4 : 1,
                                  }}
                                >
                                  <VisibilityToggle id={ep.entityId} />
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleSelectEntity(ep.entityId)}
                                    style={{
                                      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4,
                                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                                    }}
                                  >
                                    <span style={{ color: 'var(--wf-success-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>E</span>
                                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.name ?? ep.entityId}</span>
                                    <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>{ep.role}</span>
                                  </button>
                                </div>
                              );
                            })}
                            {visLandmarks.map((lm) => {
                              const sel = isSel(selection, 'landmark', lm.id);
                              const treeId = `landmark:${lm.id}`;
                              return (
                                <div
                                  key={lm.id}
                                  role="treeitem"
                                  aria-level={3}
                                  aria-selected={sel}
                                  data-selected={sel}
                                  data-tree-id={treeId}
                                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                                  onFocus={(e) => {
                                    e.stopPropagation?.();
                                    setActiveTreeId(treeId);
                                  }}
                                  style={{
                                    padding: '1px 4px', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                                    borderLeft: sel ? '2px solid var(--wf-accent)' : '2px solid transparent',
                                    opacity: hiddenIds.has(lm.id) ? 0.4 : 1,
                                  }}
                                >
                                  <VisibilityToggle id={lm.id} />
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleSelectLandmark(lm.id)}
                                    style={{
                                      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4,
                                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                                    }}
                                  >
                                    <span style={{ color: 'var(--wf-accent-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>L</span>
                                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lm.name}</span>
                                  </button>
                                </div>
                              );
                            })}
                            {visSpawns.map((sp) => {
                              const sel = isSel(selection, 'spawn', sp.id);
                              const treeId = `spawn:${sp.id}`;
                              return (
                                <div
                                  key={sp.id}
                                  role="treeitem"
                                  aria-level={3}
                                  aria-selected={sel}
                                  data-selected={sel}
                                  data-tree-id={treeId}
                                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                                  onFocus={(e) => {
                                    e.stopPropagation?.();
                                    setActiveTreeId(treeId);
                                  }}
                                  style={{
                                    padding: '1px 4px', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                                    borderLeft: sel ? '2px solid var(--wf-warning)' : '2px solid transparent',
                                    opacity: hiddenIds.has(sp.id) ? 0.4 : 1,
                                  }}
                                >
                                  <VisibilityToggle id={sp.id} />
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleSelectSpawn(sp.id)}
                                    style={{
                                      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4,
                                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                                    }}
                                  >
                                    <span style={{ color: 'var(--wf-warning-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>S</span>
                                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sp.id}</span>
                                    {sp.isDefault && <span style={{ fontSize: 9, color: 'var(--wf-text-muted)', flexShrink: 0 }}>(default)</span>}
                                  </button>
                                </div>
                              );
                            })}
                            {visItems.map((it) => {
                              const sel = isSel(selection, 'item', it.itemId);
                              const treeId = `item:${it.itemId}`;
                              return (
                                <button
                                  key={it.itemId}
                                  type="button"
                                  role="treeitem"
                                  aria-level={3}
                                  aria-selected={sel}
                                  data-selected={sel}
                                  data-tree-id={treeId}
                                  data-testid={`wf-object-item-${it.itemId}`}
                                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                                  onFocus={(e) => {
                                    e.stopPropagation?.();
                                    setActiveTreeId(treeId);
                                  }}
                                  onClick={() => handleSelectItem(it.itemId, it.zoneId)}
                                  style={{
                                    width: '100%', padding: '1px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                                    background: 'transparent', border: 'none', borderLeft: sel ? '2px solid var(--wf-warning)' : '2px solid transparent',
                                    opacity: hiddenIds.has(it.itemId) ? 0.4 : 1, textAlign: 'left', font: 'inherit',
                                  }}
                                >
                                  <span style={{ color: 'var(--wf-warning-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>I</span>
                                  <span style={{ color: 'var(--wf-text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name ?? it.itemId}</span>
                                  {it.slot && <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>{it.slot}</span>}
                                </button>
                              );
                            })}
                            {visEncounters.map((enc) => {
                              const sel = isSel(selection, 'encounter', enc.id);
                              const treeId = `encounter:${enc.id}`;
                              return (
                                <div
                                  key={enc.id}
                                  role="treeitem"
                                  aria-level={3}
                                  aria-selected={sel}
                                  data-selected={sel}
                                  data-tree-id={treeId}
                                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                                  onFocus={(e) => {
                                    e.stopPropagation?.();
                                    setActiveTreeId(treeId);
                                  }}
                                  style={{
                                    padding: '1px 4px', display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                                    borderLeft: sel ? '2px solid var(--wf-danger)' : '2px solid transparent',
                                    opacity: hiddenIds.has(enc.id) ? 0.4 : 1,
                                  }}
                                >
                                  <VisibilityToggle id={enc.id} />
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleSelectEncounter(enc.id, enc.zoneId)}
                                    style={{
                                      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4,
                                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                                    }}
                                  >
                                    <span style={{ color: 'var(--wf-danger-text)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>Enc</span>
                                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{enc.id}</span>
                                    <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>{enc.encounterType}</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Connections section */}
        {visConns.length > 0 && (
          <div role="group" aria-label="Connections" style={{ marginTop: 8, marginBottom: 4 }}>
            <div style={{ padding: '3px 4px', background: 'var(--wf-bg-panel)', borderRadius: 3, fontWeight: 'bold', color: 'var(--wf-text-muted)', fontSize: 11 }}>
              Connections ({visConns.length})
            </div>
            {visConns.map((c) => {
              const isSelConn = selectedConnection?.from === c.fromZoneId && selectedConnection?.to === c.toZoneId;
              const treeId = `connection:${c.fromZoneId}::${c.toZoneId}`;
              return (
                <button
                  key={`${c.fromZoneId}::${c.toZoneId}`}
                  type="button"
                  role="treeitem"
                  aria-level={1}
                  aria-selected={isSelConn}
                  data-selected={isSelConn}
                  data-tree-id={treeId}
                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                  onFocus={() => setActiveTreeId(treeId)}
                  onClick={() => handleSelectConnection(c.fromZoneId, c.toZoneId)}
                  style={{
                    width: 'calc(100% - 12px)', padding: '2px 4px', marginLeft: 12, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
                    background: 'transparent', border: 'none', textAlign: 'left', font: 'inherit',
                    borderLeft: isSelConn ? '2px solid var(--wf-accent)' : '2px solid transparent',
                  }}
                >
                  <span style={{ color: 'var(--wf-text-muted)', fontSize: 9, fontWeight: 'bold', background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>C</span>
                  {c.kind && c.kind !== 'passage' && (
                    <span style={{ fontSize: 9, color: 'var(--wf-text-muted)', background: 'var(--wf-bg-control)', borderRadius: 2, padding: '0 3px', flexShrink: 0 }}>{c.kind}</span>
                  )}
                  <span style={{ color: 'var(--wf-text-primary)', fontWeight: isSelConn ? 600 : 400, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{connectionLabel(c, project.zones)}</span>
                  {c.condition && <span style={{ fontSize: 9, color: 'var(--wf-warning-text)', flexShrink: 0 }} title={c.condition}>&#9679;</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* ED-B-002: Orphaned encounters — encounters whose zone was deleted.
            Kept visible + selectable + repairable so the user never silently
            loses authored encounter data when a zone is removed. */}
        {visOrphanedEncounters.length > 0 && (
          <div role="group" aria-label="Orphaned encounters" data-testid="orphaned-encounters" style={{ marginTop: 12, marginBottom: 4 }}>
            <div
              style={{
                padding: '3px 4px', background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))', borderRadius: 3, fontWeight: 'bold',
                color: 'var(--wf-danger-text)', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6,
              }}
              title="These encounters reference a zone that has been deleted. Reassign or delete them below."
            >
              <span>Orphaned encounters ({visOrphanedEncounters.length})</span>
            </div>
            <div style={{ marginLeft: 12, fontSize: 11, color: 'var(--wf-text-muted)', padding: '3px 4px' }}>
              Their zone was deleted. Reassign or delete — either action can be undone.
            </div>
            {visOrphanedEncounters.map(({ encounter, missingZoneId }) => {
              const sel = isSel(selection, 'encounter', encounter.id);
              const treeId = `orphan:${encounter.id}`;
              return (
                <div
                  key={encounter.id}
                  role="treeitem"
                  aria-level={1}
                  aria-selected={sel}
                  data-selected={sel}
                  data-tree-id={treeId}
                  data-testid={`orphaned-encounter-${encounter.id}`}
                  tabIndex={effectiveActiveTreeId === treeId ? 0 : -1}
                  onFocus={() => setActiveTreeId(treeId)}
                  style={{
                    padding: '3px 4px', marginLeft: 12,
                    display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0,
                    borderLeft: sel ? '2px solid var(--wf-danger)' : '2px solid transparent',
                  }}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => handleSelectOrphanEncounter(encounter.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, width: '100%',
                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                    }}
                  >
                    <span style={{
                      color: 'var(--wf-danger-text)', fontSize: 9, fontWeight: 'bold',
                      background: 'var(--wf-bg-app)', borderRadius: 2, padding: '0 3px', flexShrink: 0,
                    }}>Orphan</span>
                    <span style={{ color: 'var(--wf-text-primary)', fontWeight: sel ? 600 : 400, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{encounter.id}</span>
                    <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>
                      {encounter.encounterType}
                    </span>
                  </button>
                  <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginLeft: 2, overflowWrap: 'anywhere' }}>
                    was in zone "{missingZoneId}" (missing)
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginLeft: 2, minWidth: 0 }}>
                    <select
                      aria-label={`Reassign encounter ${encounter.id} to another zone`}
                      defaultValue=""
                      onChange={(e) => {
                        const target = e.target.value;
                        if (target) handleReassignOrphan(encounter.id, target);
                      }}
                      style={{
                        background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 3,
                        color: 'var(--wf-text-primary)', fontSize: 11, padding: '2px 4px', flex: 1, minWidth: 0,
                      }}
                    >
                      <option value="">Reassign to zone…</option>
                      {project.zones.map((z) => (
                        <option key={z.id} value={z.id}>{z.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDeleteOrphan(encounter.id)}
                      style={{
                        background: 'var(--wf-bg-control)', border: '1px solid var(--wf-border-default)', borderRadius: 3,
                        color: 'var(--wf-danger-text)', fontSize: 11, padding: '2px 8px', cursor: 'pointer', flexShrink: 0,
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

        {/* F-c69ab492: Informative empty-filter state instead of blank sidebar */}
        {isEmptyFiltered && (
          <div data-testid="wf-object-list-empty-filter">
            <EmptyState
              title={`No objects match "${filter}"`}
              description="Try a different search term or clear the filter to show all objects."
              actions={[{
                label: 'Clear Filter',
                onClick: () => setFilter(''),
              }]}
            />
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
