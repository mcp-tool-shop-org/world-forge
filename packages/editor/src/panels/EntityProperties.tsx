import { useState, useMemo } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import type { EntityPlacement, EntityRole } from '@world-forge/schema';
import { DraftCommaListInput, DraftRecordInput, MissingAssetNotice, PanelHeader, VisibilityToggle } from './shared.js';
import { GridPosition } from './GridPosition.js';
import { findZoneAtGrid } from '../canvas-placement.js';
import { labelText, inputCompact, buttonDangerFull as deleteBtnStyle, buttonFullWidth } from '../ui/styles.js';
import { pushToast } from '../ui/Toast.js';
import {
  ALL_ROLES, parseNamedNumbers, formatNamedNumbers,
  emptyToUndef, spawnConditionMessage,
} from './entity-properties-helpers.js';

const labelStyle: React.CSSProperties = labelText;
const inputStyle: React.CSSProperties = inputCompact;

export function EntityProperties() {
  const { project, updateEntity, removeEntity } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateEntity: s.updateEntity,
    removeEntity: s.removeEntity,
  })));
  const { selection, activeTool, clearSelection, selectEntity } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    activeTool: s.activeTool,
    clearSelection: s.clearSelection,
    selectEntity: s.selectEntity,
  })));
  const [activeRole, setActiveRole] = useState<EntityRole | 'all'>('all');

  const entityId = selection.entities.length === 1 ? selection.entities[0] : null;
  const entity = entityId ? project.entityPlacements.find((e) => e.entityId === entityId) : null;

  if (entity) {
    return <EntityInspector entity={entity} onDelete={() => { removeEntity(entity.entityId); clearSelection(); }} />;
  }

  if (activeTool !== 'entity-place') return null;

  return (
    <EntityPlacePalette
      activeRole={activeRole}
      setActiveRole={setActiveRole}
      onSelect={(id) => selectEntity(id, false)}
    />
  );
}

function EntityInspector({ entity, onDelete }: { entity: EntityPlacement; onDelete: () => void }) {
  const { project, updateEntity } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateEntity: s.updateEntity,
  })));
  const zone = project.zones.find((z) => z.id === entity.zoneId);
  const condErr = spawnConditionMessage(entity.spawnCondition);
  const patch = (updates: Partial<EntityPlacement>) => updateEntity(entity.entityId, updates);

  return (
    <div data-testid="wf-entity-inspector">
      <PanelHeader title="Entity Properties" actions={<VisibilityToggle id={entity.entityId} />} />
      <GridPosition
        key={entity.entityId}
        x={entity.gridX ?? (zone ? zone.gridX + 2 : 0)}
        y={entity.gridY ?? (zone ? zone.gridY + 2 : 0)}
        label="Move entity"
        onApply={(gridX, gridY) => {
          const next = findZoneAtGrid(project.zones, gridX, gridY);
          if (next) patch({ gridX, gridY, zoneId: next.id });
          else pushToast('Entities must be inside a zone.', 'info');
        }}
      />
      <label style={labelStyle}>ID
        <input style={inputStyle} value={entity.entityId} readOnly />
      </label>
      <label style={labelStyle}>Zone
        <input style={inputStyle} value={zone?.name ?? entity.zoneId} readOnly />
        {!zone && <span style={{ color: 'var(--wf-danger-text)', fontSize: 11 }}>Zone deleted</span>}
      </label>
      <label style={labelStyle}>Name
        <input style={inputStyle} value={entity.name ?? ''}
          onChange={(e) => patch({ name: emptyToUndef(e.target.value) })} />
      </label>
      <label style={labelStyle}>Role
        <select style={inputStyle} value={entity.role} data-testid="wf-entity-role"
          onChange={(e) => patch({ role: e.target.value as EntityRole })}>
          {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Dialogue
        <select style={inputStyle} value={entity.dialogueId ?? ''} data-testid="wf-entity-dialogue"
          onChange={(e) => patch({ dialogueId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.dialogues.map((d) => <option key={d.id} value={d.id}>{d.id}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Faction
        <select style={inputStyle} value={entity.factionId ?? ''}
          onChange={(e) => patch({ factionId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.factionPresences.map((f) => <option key={f.factionId} value={f.factionId}>{f.factionId}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Spawn condition
        <input style={{ ...inputStyle, borderColor: condErr ? 'var(--wf-danger-text)' : undefined }}
          value={entity.spawnCondition ?? ''} placeholder="always / random:0.3 / time:night"
          data-testid="wf-entity-spawn-condition"
          onChange={(e) => patch({ spawnCondition: emptyToUndef(e.target.value) })} />
        {condErr && <div style={{ fontSize: 10, color: 'var(--wf-danger-text)' }} title={condErr}>⚠ unrecognized condition</div>}
      </label>
      <label style={labelStyle}>Stats (name:value, comma-separated)
        <DraftRecordInput
          style={inputStyle}
          value={entity.stats}
          ownerKey={entity.entityId}
          placeholder="vigor:3, instinct:2"
          format={formatNamedNumbers}
          parse={parseNamedNumbers}
          onChange={(stats) => patch({ stats: Object.keys(stats).length ? stats : undefined })}
        />
      </label>
      <label style={labelStyle}>Resources (name:value, comma-separated)
        <DraftRecordInput
          style={inputStyle}
          value={entity.resources}
          ownerKey={entity.entityId}
          placeholder="hp:10, stamina:5"
          format={formatNamedNumbers}
          parse={parseNamedNumbers}
          onChange={(resources) => patch({ resources: Object.keys(resources).length ? resources : undefined })}
        />
      </label>
      <label style={labelStyle}>Tags (comma-separated)
        <DraftCommaListInput style={inputStyle} value={entity.tags} ownerKey={entity.entityId}
          onChange={(tags) => patch({ tags })} />
      </label>
      <label style={labelStyle}>Portrait
        <select style={inputStyle} value={entity.portraitId ?? ''}
          onChange={(e) => patch({ portraitId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.assets.filter((a) => a.kind === 'portrait').map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
        {entity.portraitId && !project.assets.some((a) => a.id === entity.portraitId) && (
          <MissingAssetNotice
            assetId={entity.portraitId}
            onClear={() => patch({ portraitId: undefined })}
          />
        )}
      </label>
      <label style={labelStyle}>Sprite
        <select style={inputStyle} value={entity.spriteId ?? ''}
          onChange={(e) => patch({ spriteId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.assets.filter((a) => a.kind === 'sprite').map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
        {entity.spriteId && !project.assets.some((a) => a.id === entity.spriteId) && (
          <MissingAssetNotice
            assetId={entity.spriteId}
            onClear={() => patch({ spriteId: undefined })}
          />
        )}
      </label>
      <button style={deleteBtnStyle} onClick={onDelete}>Delete Entity</button>
    </div>
  );
}

function EntityPlacePalette({
  activeRole, setActiveRole, onSelect,
}: {
  activeRole: EntityRole | 'all';
  setActiveRole: (r: EntityRole | 'all') => void;
  onSelect: (id: string) => void;
}) {
  const { project, batchPlaceEntities } = useProjectStore(useShallow((s) => ({
    project: s.project,
    batchPlaceEntities: s.batchPlaceEntities,
  })));
  const selection = useEditorStore((s) => s.selection);
  const selectedZoneId = getSelectedZoneId(selection);
  const defaultZoneId = selectedZoneId ?? project.zones[0]?.id ?? '';
  const [batchZoneId, setBatchZoneId] = useState<string>(defaultZoneId);
  const [batchRole, setBatchRole] = useState<EntityRole>('enemy');
  const [batchCount, setBatchCount] = useState<number>(4);
  const [batchPattern, setBatchPattern] = useState<'grid' | 'random' | 'circle'>('grid');
  const [batchSpacing, setBatchSpacing] = useState<number>(1);

  const effectiveBatchZoneId = project.zones.some((z) => z.id === batchZoneId)
    ? batchZoneId
    : defaultZoneId;

  const handleBatchPlace = () => {
    if (!effectiveBatchZoneId) return;
    const clampedCount = Math.min(50, Math.max(1, Math.floor(batchCount || 1)));
    const clampedSpacing = Math.min(10, Math.max(1, Math.floor(batchSpacing || 1)));
    batchPlaceEntities({
      zoneId: effectiveBatchZoneId,
      role: batchRole,
      count: clampedCount,
      pattern: batchPattern,
      spacing: clampedSpacing,
    });
    const zoneName = project.zones.find((z) => z.id === effectiveBatchZoneId)?.name ?? effectiveBatchZoneId;
    pushToast(`Placed ${clampedCount} ${batchRole} entit${clampedCount === 1 ? 'y' : 'ies'} in ${zoneName}.`, 'success', 3000);
  };

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { all: project.entityPlacements.length };
    for (const role of ALL_ROLES) counts[role] = 0;
    for (const ep of project.entityPlacements) {
      if (ep.role in counts) counts[ep.role]++;
    }
    return counts;
  }, [project.entityPlacements]);

  const filteredEntities = useMemo(() => {
    if (activeRole === 'all') return project.entityPlacements;
    return project.entityPlacements.filter((ep) => ep.role === activeRole);
  }, [project.entityPlacements, activeRole]);

  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Entity Placement</div>
      <p style={{ fontSize: 12, color: 'var(--wf-text-muted)' }}>
        Click on a zone to place an entity. Select an entity below to edit its properties.
      </p>

      <details
        data-testid="wf-batch-place-section"
        style={{
          margin: '8px 0',
          padding: '6px 8px',
          border: '1px solid var(--wf-border-default)',
          borderRadius: 4,
          background: 'var(--wf-bg-panel)',
          fontSize: 11,
        }}
      >
        <summary style={{ cursor: 'pointer', color: 'var(--wf-text-primary)', fontWeight: 600 }}>
          Batch Place in Zone
        </summary>
        <div style={{ marginTop: 6 }}>
          <label style={labelStyle}>Zone
            <select
              aria-label="Target zone"
              data-testid="wf-batch-place-zone"
              style={inputStyle}
              value={effectiveBatchZoneId}
              onChange={(e) => setBatchZoneId(e.target.value)}
            >
              {project.zones.length === 0 && <option value="">No zones</option>}
              {project.zones.map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
            <label style={labelStyle}>Role
              <select
                aria-label="Entity role"
                data-testid="wf-batch-place-role"
                style={inputStyle}
                value={batchRole}
                onChange={(e) => setBatchRole(e.target.value as EntityRole)}
              >
                {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label style={labelStyle}>Count (1-50)
              <input
                aria-label="Entity count"
                data-testid="wf-batch-place-count"
                style={inputStyle}
                type="number"
                min={1}
                max={50}
                value={batchCount}
                onChange={(e) => setBatchCount(Math.min(50, Math.max(1, Math.trunc(Number(e.target.value) || 1))))}
              />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
            <label style={labelStyle}>Pattern
              <select
                aria-label="Placement pattern"
                data-testid="wf-batch-place-pattern"
                style={inputStyle}
                value={batchPattern}
                onChange={(e) => setBatchPattern(e.target.value as 'grid' | 'random' | 'circle')}
              >
                <option value="grid">grid</option>
                <option value="random">random</option>
                <option value="circle">circle</option>
              </select>
            </label>
            <label style={labelStyle}>Spacing (1-10)
              <input
                aria-label="Grid spacing"
                data-testid="wf-batch-place-spacing"
                style={inputStyle}
                type="number"
                min={1}
                max={10}
                value={batchSpacing}
                onChange={(e) => setBatchSpacing(Math.min(10, Math.max(1, Math.trunc(Number(e.target.value) || 1))))}
              />
            </label>
          </div>
          <button
            type="button"
            data-testid="wf-batch-place-submit"
            disabled={!effectiveBatchZoneId}
            onClick={handleBatchPlace}
            style={{
              ...buttonFullWidth,
              marginTop: 6,
              opacity: effectiveBatchZoneId ? 1 : 0.45,
            }}
          >
            Place Entities
          </button>
        </div>
      </details>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8, marginTop: 8 }}>
        {(['all', ...ALL_ROLES] as const).map((role) => (
          <button
            key={role}
            type="button"
            aria-pressed={role === activeRole}
            onClick={() => setActiveRole(role)}
            data-testid={`role-pill-${role}`}
            style={{
              padding: '2px 8px', fontSize: 11, borderRadius: 10, cursor: 'pointer',
              border: role === activeRole ? '1px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
              background: role === activeRole ? 'var(--wf-accent)' : 'var(--wf-bg-control)',
              color: role === activeRole ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)',
            }}
          >
            {role === 'all' ? 'All' : role} ({roleCounts[role] ?? 0})
          </button>
        ))}
      </div>

      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginTop: 4 }}>
        {filteredEntities.length === 0 ? (
          <div style={{ fontStyle: 'italic', padding: '4px 0' }}>No entities{activeRole !== 'all' ? ` with role "${activeRole}"` : ''}</div>
        ) : (
          filteredEntities.map((ep) => (
            <div
              key={ep.entityId}
              style={{ padding: '2px 0', display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}
            >
              <VisibilityToggle id={ep.entityId} />
              <button
                type="button"
                data-testid={`wf-entity-row-${ep.entityId}`}
                onClick={() => onSelect(ep.entityId)}
                style={{
                  flex: 1, minWidth: 0, display: 'flex', gap: 6, alignItems: 'center',
                  background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
                  textAlign: 'left', font: 'inherit',
                }}
              >
                <span style={{ color: 'var(--wf-text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.name ?? ep.entityId}</span>
                <span style={{ color: 'var(--wf-text-muted)', fontSize: 10, flexShrink: 0 }}>{ep.role}</span>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
