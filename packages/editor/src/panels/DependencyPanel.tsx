// DependencyPanel.tsx — dependency manager with repair actions

import { useMemo, useState } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, type SelectionKind, type SelectionSet, type FocusTarget, type RightTab } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { scanDependencies, type DependencyEdge, type DepDomain, type WorldProject } from '@world-forge/schema';
import { repairsForEdge, batchRepair, type RepairAction } from '../repairs.js';
import { computeFrameViewport, getCanvasSize } from '../frame-helpers.js';
import { frameBounds, type ViewportState } from '../viewport.js';
import { PanelHeader } from './shared.js';
import { buttonBase, buttonAccent } from '../ui/styles.js';
import { edgeKey } from './dependency-panel-helpers.js';

const domainLabels: Record<DepDomain, string> = {
  'zone-asset': 'Zone Assets',
  'entity-asset': 'Entity Assets',
  'item-asset': 'Item Assets',
  'landmark-asset': 'Landmark Assets',
  'asset-pack': 'Asset Packs',
  'zone-ref': 'Zone References',
  'dialogue-ref': 'Dialogue References',
  'orphan-asset': 'Orphaned Assets',
  'orphan-pack': 'Orphaned Packs',
  'kit-provenance': 'Kit Provenance',
};

const domainOrder: DepDomain[] = [
  'zone-asset', 'entity-asset', 'item-asset', 'landmark-asset',
  'asset-pack', 'zone-ref', 'dialogue-ref', 'orphan-asset', 'orphan-pack', 'kit-provenance',
];

const statusColors: Record<string, string> = {
  broken: 'var(--wf-danger-text)',
  mismatched: 'var(--wf-warning-text)',
  orphaned: 'var(--wf-text-muted)',
  informational: 'var(--wf-accent-text)',
};

const statusPillStyle: Record<string, { bg: string; fg: string }> = {
  broken: { bg: 'var(--wf-danger)', fg: 'var(--wf-on-danger)' },
  mismatched: { bg: 'var(--wf-warning)', fg: 'var(--wf-on-warning)' },
  orphaned: { bg: 'var(--wf-bg-hover)', fg: 'var(--wf-text-primary)' },
  informational: { bg: 'var(--wf-accent)', fg: 'var(--wf-on-accent)' },
};

export interface DependencyNavigationActions {
  selectZone: (id: string, additive: boolean) => void;
  selectEntity: (id: string, additive: boolean) => void;
  selectLandmark: (id: string, additive: boolean) => void;
  selectSpawn: (id: string, additive: boolean) => void;
  selectEncounter: (id: string, additive: boolean) => void;
  selectKind: (kind: SelectionKind, id: string, additive: boolean) => void;
  selectConnection: (from: string, to: string) => void;
  setSelection: (sel: SelectionSet) => void;
  setViewport: (vp: Partial<ViewportState>) => void;
  setRightTab: (tab: RightTab) => void;
  setFocusTarget: (target: FocusTarget | null) => void;
}

/**
 * F-62c098e4: Select, frame on canvas (when canvas dimensions are available),
 * switch to the appropriate inspector tab, and set focusTarget for a dependency edge.
 */
export function navigateToDependencyEdge(
  edge: DependencyEdge,
  project: WorldProject,
  actions: DependencyNavigationActions,
  canvasSize: { cw: number; ch: number } | null = getCanvasSize(),
): void {
  const tileSize = project.map.tileSize;
  const frameZoneId = (zoneId: string | undefined) => {
    if (!canvasSize || !zoneId) return;
    const vp = computeFrameViewport({ type: 'zone', id: zoneId }, project, canvasSize.cw, canvasSize.ch);
    if (vp) actions.setViewport(vp);
  };
  const framePointOrZone = (gridX: number | undefined, gridY: number | undefined, zoneId: string | undefined) => {
    if (!canvasSize) return;
    if (typeof gridX === 'number' && typeof gridY === 'number') {
      const vp = frameBounds([{ gridX, gridY }], tileSize, canvasSize.cw, canvasSize.ch);
      if (vp) actions.setViewport(vp);
      return;
    }
    frameZoneId(zoneId);
  };

  const ts = Date.now();
  switch (edge.sourceType) {
    case 'zone': {
      actions.selectZone(edge.sourceId, false);
      frameZoneId(edge.sourceId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `zones.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'asset':
    case 'assetPack': {
      actions.setRightTab('assets');
      actions.setFocusTarget({
        domain: 'assets',
        subPath: `${edge.sourceType === 'assetPack' ? 'assetPacks' : 'assets'}.${edge.sourceId}`,
        timestamp: ts,
      });
      return;
    }
    case 'entityPlacement': {
      actions.selectEntity(edge.sourceId, false);
      if (canvasSize) {
        const vp = computeFrameViewport({ type: 'entity', id: edge.sourceId }, project, canvasSize.cw, canvasSize.ch);
        if (vp) actions.setViewport(vp);
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'entities', subPath: `entityPlacements.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'itemPlacement': {
      actions.selectKind('item', edge.sourceId, false);
      const ip = project.itemPlacements.find((i) => i.itemId === edge.sourceId);
      if (ip) {
        framePointOrZone(ip.gridX, ip.gridY, ip.zoneId);
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'items', subPath: `itemPlacements.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'landmark': {
      actions.selectLandmark(edge.sourceId, false);
      if (canvasSize) {
        const vp = computeFrameViewport({ type: 'landmark', id: edge.sourceId }, project, canvasSize.cw, canvasSize.ch);
        if (vp) actions.setViewport(vp);
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `landmarks.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'spawnPoint': {
      actions.selectSpawn(edge.sourceId, false);
      if (canvasSize) {
        const vp = computeFrameViewport({ type: 'spawn', id: edge.sourceId }, project, canvasSize.cw, canvasSize.ch);
        if (vp) actions.setViewport(vp);
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `spawnPoints.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'encounterAnchor': {
      actions.selectEncounter(edge.sourceId, false);
      const enc = project.encounterAnchors.find((e) => e.id === edge.sourceId);
      frameZoneId(enc?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `encounterAnchors.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'connection': {
      const conn = project.connections.find((c) => `${c.fromZoneId}-${c.toZoneId}` === edge.sourceId);
      if (conn) {
        actions.selectConnection(conn.fromZoneId, conn.toZoneId);
        if (canvasSize) {
          const endpoints = [
            project.zones.find((z) => z.id === conn.fromZoneId),
            project.zones.find((z) => z.id === conn.toZoneId),
          ].filter(Boolean) as Array<{ gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
          const vp = frameBounds(endpoints, tileSize, canvasSize.cw, canvasSize.ch);
          if (vp) actions.setViewport(vp);
        }
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `connections.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'district': {
      const district = project.districts.find((d) => d.id === edge.sourceId);
      if (district) {
        const survivingZones = district.zoneIds
          .map((zid) => project.zones.find((z) => z.id === zid))
          .filter(Boolean) as Array<{ id: string; gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
        if (survivingZones.length > 0) {
          actions.setSelection({
            zones: survivingZones.map((z) => z.id),
            entities: [],
            landmarks: [],
            spawns: [],
            encounters: [],
          });
          if (canvasSize) {
            const vp = frameBounds(survivingZones, tileSize, canvasSize.cw, canvasSize.ch);
            if (vp) actions.setViewport(vp);
          }
        }
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `districts.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'building': {
      actions.selectKind('building', edge.sourceId, false);
      const b = (project.buildings ?? []).find((x) => x.id === edge.sourceId);
      framePointOrZone(b?.gridX, b?.gridY, b?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `buildings.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'hub': {
      actions.selectKind('hub', edge.sourceId, false);
      const h = (project.hubs ?? []).find((x) => x.id === edge.sourceId);
      frameZoneId(h?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `hubs.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'stronghold': {
      actions.selectKind('stronghold', edge.sourceId, false);
      const s = (project.strongholds ?? []).find((x) => x.id === edge.sourceId);
      frameZoneId(s?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `strongholds.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'marketNode': {
      actions.selectKind('market', edge.sourceId, false);
      const m = project.marketNodes.find((x) => x.id === edge.sourceId);
      frameZoneId(m?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `marketNodes.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'craftingStation': {
      actions.selectKind('station', edge.sourceId, false);
      const cs = project.craftingStations.find((x) => x.id === edge.sourceId);
      frameZoneId(cs?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `craftingStations.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'propPlacement': {
      actions.selectKind('prop', edge.sourceId, false);
      const pp = (project.propPlacements ?? []).find((x) => x.id === edge.sourceId);
      framePointOrZone(pp?.gridX, pp?.gridY, pp?.zoneId);
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `propPlacements.${edge.sourceId}`, timestamp: ts });
      return;
    }
    case 'transition': {
      const tr = (project.transitions ?? []).find((x) => x.id === edge.sourceId);
      if (tr) {
        if (project.zones.some((z) => z.id === tr.zoneId)) {
          actions.selectZone(tr.zoneId, false);
          frameZoneId(tr.zoneId);
        }
      }
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'transitions', subPath: `transitions.${edge.sourceId}`, timestamp: ts });
      return;
    }
    default: {
      actions.setRightTab('map');
      actions.setFocusTarget({ domain: 'world', subPath: `${edge.sourceType}.${edge.sourceId}`, timestamp: ts });
    }
  }
}

export function DependencyPanel() {
  const { project, updateProject } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
  })));
  const {
    selectZone, selectEntity, selectLandmark, selectSpawn, selectEncounter, selectKind, selectConnection,
    setSelection, setViewport, setRightTab, setFocusTarget,
  } = useEditorStore(useShallow((s) => ({
    selectZone: s.selectZone,
    selectEntity: s.selectEntity,
    selectLandmark: s.selectLandmark,
    selectSpawn: s.selectSpawn,
    selectEncounter: s.selectEncounter,
    selectKind: s.selectKind,
    selectConnection: s.selectConnection,
    setSelection: s.setSelection,
    setViewport: s.setViewport,
    setRightTab: s.setRightTab,
    setFocusTarget: s.setFocusTarget,
  })));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [relinkEdge, setRelinkEdge] = useState<DependencyEdge | null>(null);

  const report = useMemo(() => scanDependencies(project), [project]);

  // F-010: scanDependencies() is pure and returns brand-new edge objects on
  // every call, so relinkEdge (captured object reference) can never `===`
  // any edge from a later scan — comparing by this stable derived key
  // instead survives unrelated project edits without the picker vanishing.
  const relinkKey = relinkEdge ? edgeKey(relinkEdge) : null;

  // Group non-ok edges by domain
  const issueEdges = useMemo(
    () => report.edges.filter((e) => e.status !== 'ok'),
    [report],
  );

  const grouped = useMemo(() => {
    const map: Record<string, DependencyEdge[]> = {};
    for (const domain of domainOrder) map[domain] = [];
    for (const edge of issueEdges) {
      if (!map[edge.domain]) map[edge.domain] = [];
      map[edge.domain].push(edge);
    }
    return map;
  }, [issueEdges]);

  const handleRepair = (repair: RepairAction) => {
    updateProject(repair.apply, `Repair: ${repair.label}`);
    setRelinkEdge(null);
  };

  const handleBatchClearBroken = () => {
    const broken = issueEdges.filter((e) => e.status === 'broken');
    const repairs = broken.flatMap((e) => {
      const r = repairsForEdge(e, project);
      return r.filter((a) => a.kind === 'clear-broken-ref' || a.kind === 'clear-pack-ref' || a.kind === 'clear-broken-zone-ref' || a.kind === 'clear-broken-dialogue-ref');
    });
    if (repairs.length > 0) updateProject(batchRepair(repairs), `Clear ${repairs.length} broken ref${repairs.length !== 1 ? 's' : ''}`);
  };

  const handleBatchRemoveOrphans = () => {
    const orphans = issueEdges.filter((e) => e.status === 'orphaned');
    const repairs = orphans.flatMap((e) => repairsForEdge(e, project));
    if (repairs.length > 0) updateProject(batchRepair(repairs), `Remove ${repairs.length} orphan${repairs.length !== 1 ? 's' : ''}`);
  };

  const handleNavigate = (edge: DependencyEdge) => {
    navigateToDependencyEdge(edge, project, {
      selectZone,
      selectEntity,
      selectLandmark,
      selectSpawn,
      selectEncounter,
      selectKind,
      selectConnection,
      setSelection,
      setViewport,
      setRightTab,
      setFocusTarget,
    });
  };

  const toggle = (domain: string) => {
    setCollapsed((c) => ({ ...c, [domain]: !c[domain] }));
  };

  const brokenCount = report.summary.broken;
  const mismatchedCount = report.summary.mismatched;
  const orphanedCount = report.summary.orphaned;
  const totalIssues = brokenCount + mismatchedCount + orphanedCount;

  if (totalIssues === 0) {
    return (
      <div>
        <PanelHeader title="Dependencies" />
        <div style={{ color: 'var(--wf-success-text)', fontSize: 13, padding: '12px 0', textAlign: 'center' }}>
          No dependency issues found.
        </div>
      </div>
    );
  }

  return (
    <div>
      <PanelHeader title="Dependencies" badge={`${totalIssues} issue${totalIssues !== 1 ? 's' : ''}`} />

      {/* Summary bar */}
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
        {brokenCount > 0 && <span style={{ color: 'var(--wf-danger-text)' }}>{brokenCount} broken</span>}
        {brokenCount > 0 && (mismatchedCount > 0 || orphanedCount > 0) && ', '}
        {mismatchedCount > 0 && <span style={{ color: 'var(--wf-warning-text)' }}>{mismatchedCount} mismatched</span>}
        {mismatchedCount > 0 && orphanedCount > 0 && ', '}
        {orphanedCount > 0 && <span style={{ color: 'var(--wf-text-muted)' }}>{orphanedCount} orphaned</span>}
      </div>

      {/* Batch actions */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
        {brokenCount > 0 && (
          <button type="button" onClick={handleBatchClearBroken} style={batchBtnStyle}>
            Clear all broken refs
          </button>
        )}
        {orphanedCount > 0 && (
          <button type="button" onClick={handleBatchRemoveOrphans} style={batchBtnStyle}>
            Remove all orphans
          </button>
        )}
      </div>

      {/* Domain groups */}
      {domainOrder.map((domain) => {
        const edges = grouped[domain];
        if (!edges || edges.length === 0) return null;
        const isCollapsed = !!collapsed[domain];
        return (
          <div key={domain} style={{ marginBottom: 8 }}>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggle(domain)}
              style={{
                width: '100%', background: 'transparent', border: 'none', textAlign: 'left',
                fontSize: 12, fontWeight: 600,
                color: statusColors[edges[0]?.status] || 'var(--wf-text-muted)',
                cursor: 'pointer', padding: '4px 0', userSelect: 'none',
              }}
            >
              {isCollapsed ? '\u25b6' : '\u25bc'} {domainLabels[domain]} ({edges.length})
            </button>
            {!isCollapsed && edges.map((edge, i) => {
              const pill = statusPillStyle[edge.status] ?? { bg: 'var(--wf-bg-hover)', fg: 'var(--wf-text-primary)' };
              return (
              <div key={i} style={{
                fontSize: 11, padding: '4px 0 4px 14px',
                borderLeft: `2px solid ${statusColors[edge.status] || 'var(--wf-border-default)'}`,
              }}>
                {/* Status badge */}
                <span style={{
                  display: 'inline-block', fontSize: 9, fontWeight: 600,
                  background: pill.bg,
                  color: pill.fg, borderRadius: 4, padding: '1px 4px', marginRight: 4,
                }}>
                  {edge.status}
                </span>

                {/* Source label — clickable */}
                <button
                  type="button"
                  onClick={() => handleNavigate(edge)}
                  style={{
                    background: 'transparent', border: 'none', padding: 0, font: 'inherit',
                    color: 'var(--wf-accent-text)', cursor: 'pointer', textDecoration: 'underline',
                    overflowWrap: 'anywhere', textAlign: 'left',
                  }}
                  title={`Navigate to ${edge.sourceType} "${edge.sourceId}"`}
                >
                  {edge.sourceLabel || edge.sourceId}
                </button>

                {/* Message */}
                <div style={{ color: 'var(--wf-text-muted)', fontSize: 10, marginTop: 2, overflowWrap: 'anywhere' }}>
                  {edge.message}
                </div>

                {/* Repair buttons */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                  {repairsForEdge(edge, project)
                    .filter((r) => r.kind !== 'relink-asset')
                    .map((repair, j) => (
                      <button
                        key={j}
                        type="button"
                        onClick={() => handleRepair(repair)}
                        style={repairBtnStyle}
                      >
                        {repair.label}
                      </button>
                    ))}
                  {/* Relink button — opens picker */}
                  {repairsForEdge(edge, project).some((r) => r.kind === 'relink-asset') && (
                    <button
                      type="button"
                      onClick={() => setRelinkEdge(relinkKey === edgeKey(edge) ? null : edge)}
                      style={repairBtnStyle}
                    >
                      Relink...
                    </button>
                  )}
                </div>

                {/* Relink picker */}
                {relinkKey === edgeKey(edge) && (
                  <div style={{ marginTop: 4, padding: 4, background: 'var(--wf-bg-panel)', borderRadius: 4, border: '1px solid var(--wf-border-default)' }}>
                    <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 4 }}>
                      Choose a {edge.expectedKind} asset:
                    </div>
                    {repairsForEdge(edge, project)
                      .filter((r) => r.kind === 'relink-asset')
                      .map((repair, j) => (
                        <button
                          key={j}
                          type="button"
                          onClick={() => handleRepair(repair)}
                          style={{
                            display: 'block', width: '100%', background: 'transparent', border: 'none', textAlign: 'left',
                            fontSize: 11, color: 'var(--wf-accent-text)', cursor: 'pointer', padding: '2px 4px',
                            borderRadius: 3,
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wf-bg-elevated)'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          {repair.label}
                        </button>
                      ))}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Returns the count of non-ok, non-informational dependency edges. */
export function useDependencyCount(): number {
  const project = useProjectStore((s) => s.project);
  return useMemo(() => {
    const r = scanDependencies(project);
    return r.summary.broken + r.summary.mismatched + r.summary.orphaned;
  }, [project]);
}

const batchBtnStyle: React.CSSProperties = {
  ...buttonBase, fontSize: 10, padding: '3px 8px',
};

const repairBtnStyle: React.CSSProperties = {
  ...buttonAccent, fontSize: 10, padding: '2px 6px', borderRadius: 3,
};
