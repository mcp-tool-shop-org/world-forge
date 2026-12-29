import { useMemo, useRef } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { assignZonesToDistrictInProject } from '../zone-attached.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { ScenePreview } from './ScenePreview.js';
import { getModeProfile } from '../mode-profiles.js';
import { MissingAssetNotice, PanelHeader, VisibilityToggle, prefersReducedMotion } from './shared.js';
import { labelText, inputCompact, buttonDangerFull as deleteBtnStyle } from '../ui/styles.js';
import { toSafeCssImageUrl } from '../ui/safe-css-url.js';
import type { ParallaxLayer, Zone } from '@world-forge/schema';
import { MAX_MAP_GRID_DIM, validateSpawnCondition } from '@world-forge/schema';
import { parseClampedGridInt, createSpawnInZoneForProject } from '../geometry-authoring.js';
import {
  validateElevationRange,
  parseElevation,
  nextElevationRange,
  createDefaultLayer,
  filterParallaxAssets,
  filterSkylineAssets,
  sortLayersForPreview,
  isLayerIdUnique,
} from './zone-2d5-helpers.js';

export function ZoneProperties() {
  const { project, updateProject, updateZone, removeZone, addSpawnPoint, setZoneStratum, setZoneHazardRefs, setZoneEntryGate } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
    updateZone: s.updateZone,
    removeZone: s.removeZone,
    addSpawnPoint: s.addSpawnPoint,
    setZoneStratum: s.setZoneStratum,
    setZoneHazardRefs: s.setZoneHazardRefs,
    setZoneEntryGate: s.setZoneEntryGate,
  })));
  const { selection, setSelectedZone, selectSpawn, clearSelection, setFocusTarget } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    setSelectedZone: s.setSelectedZone,
    selectSpawn: s.selectSpawn,
    clearSelection: s.clearSelection,
    setFocusTarget: s.setFocusTarget,
  })));
  const jumpToWorldSection = (domain: 'strata' | 'hazards') => {
    clearSelection();
    setFocusTarget({ domain, timestamp: Date.now() });
  };
  const selectedZoneId = getSelectedZoneId(selection);
  const zone = project.zones.find((z) => z.id === selectedZoneId);
  const suggestedTags = useMemo(() => getModeProfile(project.mode).suggestedZoneTags, [project.mode]);
  if (!zone) return (
    <div style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
      This zone was deleted. Select another zone to see its properties.
    </div>
  );
  const unusedTags = suggestedTags.filter((t) => !zone.tags.includes(t));

  return (
    <div>
      <ScenePreview zoneId={zone.id} />
      <PanelHeader title="Zone Properties" actions={<VisibilityToggle id={zone.id} />} />
      <label style={labelStyle}>Name
        <input style={inputStyle} value={zone.name}
          onChange={(e) => updateZone(zone.id, { name: e.target.value })} />
      </label>
      {(project.strata ?? []).length > 0 ? (
        <div style={{ marginBottom: 6 }}>
          <label style={labelStyle}>Stratum (vertical layer)
            <select style={inputStyle} value={zone.stratumId ?? ''} data-testid="wf-zone-stratum-select"
              onChange={(e) => setZoneStratum(zone.id, e.target.value || undefined)}>
              <option value="">— none —</option>
              {(project.strata ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button type="button" data-testid="wf-manage-strata-btn" style={inlineLinkBtnStyle} onClick={() => jumpToWorldSection('strata')}>
            Manage strata (Esc)
          </button>
        </div>
      ) : (
        <div style={{ marginBottom: 6, fontSize: 11, color: 'var(--wf-text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} data-testid="wf-zone-strata-empty">
          <span>Stratum: none defined</span>
          <button type="button" data-testid="wf-manage-strata-btn" style={inlineLinkBtnStyle} onClick={() => jumpToWorldSection('strata')}>
            + Define strata
          </button>
        </div>
      )}
      <fieldset
        data-testid="wf-zone-geometry"
        style={{
          border: '1px solid var(--wf-border-default)',
          borderRadius: 4,
          padding: '6px 8px',
          margin: '0 0 8px',
        }}
      >
        <legend style={{ fontSize: 11, color: 'var(--wf-text-muted)', padding: '0 4px' }}>
          Geometry
        </legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Grid X
            <input
              data-testid="wf-zone-grid-x"
              aria-label="Zone Grid X"
              style={inputStyle}
              type="number"
              step={1}
              value={zone.gridX}
              onChange={(e) => {
                const v = parseClampedGridInt(e.target.value, { min: -MAX_MAP_GRID_DIM, max: MAX_MAP_GRID_DIM });
                if (v !== null) updateZone(zone.id, { gridX: v });
              }}
            />
          </label>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Grid Y
            <input
              data-testid="wf-zone-grid-y"
              aria-label="Zone Grid Y"
              style={inputStyle}
              type="number"
              step={1}
              value={zone.gridY}
              onChange={(e) => {
                const v = parseClampedGridInt(e.target.value, { min: -MAX_MAP_GRID_DIM, max: MAX_MAP_GRID_DIM });
                if (v !== null) updateZone(zone.id, { gridY: v });
              }}
            />
          </label>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Width
            <input
              data-testid="wf-zone-grid-width"
              aria-label="Zone Grid Width"
              style={inputStyle}
              type="number"
              min={1}
              max={MAX_MAP_GRID_DIM}
              step={1}
              value={zone.gridWidth}
              onChange={(e) => {
                const v = parseClampedGridInt(e.target.value, { min: 1, max: MAX_MAP_GRID_DIM });
                if (v !== null) updateZone(zone.id, { gridWidth: v });
              }}
            />
          </label>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Height
            <input
              data-testid="wf-zone-grid-height"
              aria-label="Zone Grid Height"
              style={inputStyle}
              type="number"
              min={1}
              max={MAX_MAP_GRID_DIM}
              step={1}
              value={zone.gridHeight}
              onChange={(e) => {
                const v = parseClampedGridInt(e.target.value, { min: 1, max: MAX_MAP_GRID_DIM });
                if (v !== null) updateZone(zone.id, { gridHeight: v });
              }}
            />
          </label>
        </div>
        <button
          type="button"
          data-testid="wf-zone-add-spawn-btn"
          style={{ ...chipStyle, marginTop: 6, width: '100%' }}
          onClick={() => {
            const sp = createSpawnInZoneForProject(project, zone.id);
            if (!sp) return;
            addSpawnPoint(sp);
            selectSpawn(sp.id, false);
          }}
        >
          + Add Spawn in Zone
        </button>
      </fieldset>
      {(project.hazardDefinitions ?? []).length > 0 ? (
        <div style={{ marginBottom: 6 }} data-testid="wf-zone-hazards">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
            <span style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>Hazards</span>
            <button type="button" data-testid="wf-manage-hazards-btn" style={inlineLinkBtnStyle} onClick={() => jumpToWorldSection('hazards')}>
              Manage hazards (Esc)
            </button>
          </div>
          {(project.hazardDefinitions ?? []).map((h) => {
            const refs = zone.hazardRefs ?? [];
            const on = refs.includes(h.id);
            return (
              <label key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={on}
                  onChange={(e) => setZoneHazardRefs(zone.id, e.target.checked ? [...refs, h.id] : refs.filter((r) => r !== h.id))} />
                {h.name}
              </label>
            );
          })}
        </div>
      ) : (
        <div style={{ marginBottom: 6, fontSize: 11, color: 'var(--wf-text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} data-testid="wf-zone-hazards-empty">
          <span>Hazards: none defined</span>
          <button type="button" data-testid="wf-manage-hazards-btn" style={inlineLinkBtnStyle} onClick={() => jumpToWorldSection('hazards')}>
            + Define hazards
          </button>
        </div>
      )}
      <div style={{ marginBottom: 6 }} data-testid="wf-zone-entry-gate">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
          <span style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>Entry gate</span>
          {zone.entryGate && (
            <button type="button" style={{ background: 'none', border: 'none', color: 'var(--wf-text-muted)', cursor: 'pointer', fontSize: 12 }}
              title="Remove entry gate" aria-label="Remove entry gate" onClick={() => setZoneEntryGate(zone.id, undefined)}>×</button>
          )}
        </div>
        {!zone.entryGate ? (
          <button type="button" data-testid="wf-add-entry-gate"
            style={{ fontSize: 11, padding: '3px 8px', borderRadius: 3, background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', cursor: 'pointer' }}
            onClick={() => setZoneEntryGate(zone.id, { conditions: ['party-level:>=5'], mode: 'hard' })}>
            + Add entry gate
          </button>
        ) : (
          <div style={{ border: '1px solid var(--wf-border-default)', borderRadius: 4, padding: 6, background: 'var(--wf-bg-panel)' }}>
            <label style={labelStyle}>Mode
              <select style={inputStyle} value={zone.entryGate.mode}
                onChange={(e) => setZoneEntryGate(zone.id, { ...zone.entryGate!, mode: e.target.value as 'hard' | 'soft' })}>
                <option value="hard">hard (block entry)</option>
                <option value="soft">soft (advisory)</option>
              </select>
            </label>
            <label style={labelStyle}>Reason (shown when unmet)
              <input style={inputStyle} value={zone.entryGate.reason ?? ''}
                onChange={(e) => setZoneEntryGate(zone.id, { ...zone.entryGate!, reason: e.target.value || undefined })} />
            </label>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', margin: '4px 0 2px' }}>Conditions — all must pass (AND)</div>
            {zone.entryGate.conditions.map((cond, i) => {
              const err = validateSpawnCondition(cond);
              return (
                <div key={i} style={{ marginBottom: 3 }}>
                  <div style={{ display: 'flex', gap: 4, minWidth: 0 }}>
                    <input aria-label={`Entry gate condition ${i + 1}`} style={{ ...inputStyle, marginTop: 0, flex: 1, minWidth: 0, borderColor: err ? 'var(--wf-danger-text)' : undefined }} value={cond}
                      onChange={(e) => setZoneEntryGate(zone.id, { ...zone.entryGate!, conditions: zone.entryGate!.conditions.map((c, ci) => ci === i ? e.target.value : c) })} />
                    <button type="button" aria-label={`Remove entry gate condition ${i + 1}`} style={{ background: 'none', border: 'none', color: 'var(--wf-text-muted)', cursor: 'pointer', fontSize: 12, flexShrink: 0 }}
                      title="Remove condition" onClick={() => setZoneEntryGate(zone.id, { ...zone.entryGate!, conditions: zone.entryGate!.conditions.filter((_, ci) => ci !== i) })}>×</button>
                  </div>
                  {err && <div style={{ fontSize: 10, color: 'var(--wf-danger-text)' }} title={err}>⚠ unrecognized condition</div>}
                </div>
              );
            })}
            <button type="button" data-testid="wf-add-gate-condition"
              style={{ fontSize: 11, padding: '3px 8px', borderRadius: 3, background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', cursor: 'pointer' }}
              onClick={() => setZoneEntryGate(zone.id, { ...zone.entryGate!, conditions: [...zone.entryGate!.conditions, 'party-level:>=5'] })}>
              + Add condition
            </button>
          </div>
        )}
      </div>
      <label style={labelStyle}>Tags (comma-separated)
        <input style={inputStyle} value={zone.tags.join(', ')}
          onChange={(e) => updateZone(zone.id, { tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
      </label>
      {unusedTags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
          {unusedTags.map((tag) => (
            <button key={tag} type="button" style={chipStyle}
              onClick={() => updateZone(zone.id, { tags: [...zone.tags, tag] })}>
              + {tag}
            </button>
          ))}
        </div>
      )}
      <label style={labelStyle}>Description
        <textarea style={{ ...inputStyle, height: 60, resize: 'vertical' }} value={zone.description}
          onChange={(e) => updateZone(zone.id, { description: e.target.value })} />
      </label>
      <label style={labelStyle}>Light (0-10)
        <input style={inputStyle} type="range" min={0} max={10} value={zone.light}
          onChange={(e) => updateZone(zone.id, { light: Number(e.target.value) })} />
        <span style={{ fontSize: 11 }}>{zone.light}</span>
      </label>
      <label style={labelStyle}>Noise (0-10)
        <input data-testid="wf-zone-noise" style={inputStyle} type="range" min={0} max={10} value={zone.noise}
          onChange={(e) => updateZone(zone.id, { noise: Number(e.target.value) })} />
        <span style={{ fontSize: 11 }}>{zone.noise}</span>
      </label>
      <div style={{ ...labelStyle, marginTop: 8 }}>Exits
        {(zone.exits ?? []).map((ex, i) => (
          <div key={`${ex.targetZoneId}-${i}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto', gap: 4, marginTop: 4, minWidth: 0 }}>
            <select aria-label={`Exit ${i + 1} target zone`} style={{ ...inputStyle, minWidth: 0 }} value={ex.targetZoneId}
              onChange={(e) => {
                const exits = zone.exits.map((x, xi) => xi === i ? { ...x, targetZoneId: e.target.value } : x);
                updateZone(zone.id, { exits });
              }}>
              {project.zones.filter((z) => z.id !== zone.id).map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </select>
            <input aria-label={`Exit ${i + 1} label`} style={{ ...inputStyle, minWidth: 0 }} value={ex.label} placeholder="label"
              onChange={(e) => {
                const exits = zone.exits.map((x, xi) => xi === i ? { ...x, label: e.target.value } : x);
                updateZone(zone.id, { exits });
              }} />
            <button type="button" aria-label={`Remove exit ${i + 1}`} title="Remove exit" style={{ background: 'none', border: 'none', color: 'var(--wf-text-muted)', cursor: 'pointer', fontSize: 12, flexShrink: 0 }} onClick={() => updateZone(zone.id, { exits: zone.exits.filter((_, xi) => xi !== i) })}>×</button>
          </div>
        ))}
        <button type="button" data-testid="wf-zone-add-exit" style={{ ...inputStyle, marginTop: 4 }}
          onClick={() => {
            const other = project.zones.find((z) => z.id !== zone.id);
            if (!other) return;
            updateZone(zone.id, { exits: [...zone.exits, { targetZoneId: other.id, label: 'exit' }] });
          }}>+ Add exit</button>
      </div>
      <label style={labelStyle}>District
        <select style={inputStyle} value={zone.parentDistrictId ?? ''}
          onChange={(e) => {
            const nextDistrictId = e.target.value || undefined;
            updateProject(
              (p) => assignZonesToDistrictInProject(p, [zone.id], nextDistrictId),
              nextDistrictId ? 'Assign zone to district' : 'Unassign zone from district',
            );
          }}>
          <option value="">None</option>
          {project.districts.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </label>
      <label style={labelStyle}>Background
        <select style={inputStyle} value={zone.backgroundId ?? ''}
          onChange={(e) => updateZone(zone.id, { backgroundId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.assets.filter((a) => a.kind === 'background').map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
        {zone.backgroundId && !project.assets.some((a) => a.id === zone.backgroundId) && (
          <MissingAssetNotice
            assetId={zone.backgroundId}
            onClear={() => updateZone(zone.id, { backgroundId: undefined })}
          />
        )}
      </label>
      <label style={labelStyle}>Tileset
        <select style={inputStyle} value={zone.tilesetId ?? ''}
          onChange={(e) => updateZone(zone.id, { tilesetId: e.target.value || undefined })}>
          <option value="">None</option>
          {project.assets.filter((a) => a.kind === 'tileset').map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
        {zone.tilesetId && !project.assets.some((a) => a.id === zone.tilesetId) && (
          <MissingAssetNotice
            assetId={zone.tilesetId}
            onClear={() => updateZone(zone.id, { tilesetId: undefined })}
          />
        )}
      </label>
      {/* ED-FT-001: full edit surface for the 2.5D fields. */}
      <Advanced25DSection zone={zone} />
      <button type="button" onClick={() => { removeZone(zone.id); setSelectedZone(null); }}
        style={deleteBtnStyle}>
        Delete Zone
      </button>
    </div>
  );
}

/**
 * ED-FT-001: full 2.5D editor — elevation, elevation range, parallax layers,
 * skyline ref. Replaces the Stage C read-only preview. All writes go through
 * `updateZone` which routes through the undo/redo stack in zustand.
 */
function Advanced25DSection({ zone }: { zone: Zone }) {
  const { project, updateZone } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateZone: s.updateZone,
  })));
  const parallaxChoices = filterParallaxAssets(project.assets);
  const skylineChoices = filterSkylineAssets(project.assets);

  const rangeError = validateElevationRange(
    zone.elevationRange?.floor,
    zone.elevationRange?.ceiling,
  );

  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const rowKeySeq = useRef(0);
  const nextRowKey = () => `parallax-row-key-${++rowKeySeq.current}`;
  const rowKeysZoneId = useRef<string>(zone.id);
  const rowKeysRef = useRef<string[]>((zone.parallaxLayers ?? []).map(() => nextRowKey()));

  const layers = zone.parallaxLayers ?? [];
  if (rowKeysZoneId.current !== zone.id || rowKeysRef.current.length !== layers.length) {
    rowKeysZoneId.current = zone.id;
    rowKeysRef.current = layers.map(() => nextRowKey());
  }

  const handleElevationChange = (raw: string) => {
    const parsed = parseElevation(raw);
    updateZone(zone.id, { elevation: parsed });
  };

  const handleRangeChange = (side: 'floor' | 'ceiling', raw: string) => {
    const parsed = parseElevation(raw);
    const current = zone.elevationRange;
    if (parsed == null && current == null) return;
    // F-2f33dcb9: empty sides stay undefined — never coerce to 0.
    const next = nextElevationRange(current, side, parsed);
    updateZone(zone.id, {
      elevationRange: next as { floor: number; ceiling: number } | undefined,
    });
  };

  const handleRangeClear = () => {
    updateZone(zone.id, { elevationRange: undefined });
  };

  const handleAddLayer = () => {
    const next = createDefaultLayer(zone.parallaxLayers ?? []);
    rowKeysRef.current = [...rowKeysRef.current, nextRowKey()];
    updateZone(zone.id, { parallaxLayers: [...(zone.parallaxLayers ?? []), next] });
  };

  const handleRemoveLayer = (idx: number) => {
    const nextLayers = [...(zone.parallaxLayers ?? [])];
    nextLayers.splice(idx, 1);
    const nextKeys = [...rowKeysRef.current];
    nextKeys.splice(idx, 1);
    rowKeysRef.current = nextKeys;
    updateZone(zone.id, { parallaxLayers: nextLayers.length > 0 ? nextLayers : undefined });
  };

  const handleLayerField = <K extends keyof ParallaxLayer>(
    idx: number, field: K, value: ParallaxLayer[K],
  ) => {
    const layers = [...(zone.parallaxLayers ?? [])];
    if (!layers[idx]) return;
    layers[idx] = { ...layers[idx], [field]: value };
    updateZone(zone.id, { parallaxLayers: layers });
  };

  const focusLayerRow = (id: string) => {
    const el = rowRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      const firstInput = el.querySelector('input, select') as HTMLElement | null;
      firstInput?.focus();
    }
  };

  const elevation = zone.elevation;
  const range = zone.elevationRange;

  return (
    <details
      data-testid="zone-advanced-25d"
      open
      style={{ margin: '8px 0', fontSize: 12, color: 'var(--wf-text-muted)' }}
    >
      <summary style={{ cursor: 'pointer', color: 'var(--wf-text-muted)' }}>
        Advanced: 2.5D
      </summary>
      <div style={{ padding: '6px 8px', borderLeft: '2px solid var(--wf-border-default)', marginTop: 4 }}>
        {/* Elevation */}
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-primary)', marginBottom: 2 }}>
            Elevation (m)
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
            <input
              data-testid="elevation-slider"
              aria-label="Elevation slider (meters)"
              type="range"
              min={-100}
              max={100}
              step={0.5}
              value={elevation ?? 0}
              onChange={(e) => handleElevationChange(e.target.value)}
              style={{ flex: 1, minWidth: 0 }}
            />
            <input
              data-testid="elevation-number"
              aria-label="Elevation value (meters)"
              type="number"
              step={0.5}
              value={elevation ?? ''}
              onChange={(e) => handleElevationChange(e.target.value)}
              placeholder="—"
              style={{ ...inputStyle, width: 70, flexShrink: 0 }}
            />
          </div>
        </div>

        {/* Elevation range */}
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-primary)', marginBottom: 2 }}>
            Elevation Range (m)
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
            <input
              data-testid="elevation-range-floor"
              aria-label="Elevation range floor"
              type="number"
              step={0.5}
              value={range?.floor ?? ''}
              onChange={(e) => handleRangeChange('floor', e.target.value)}
              placeholder="floor"
              style={{ ...inputStyle, flex: '1 1 68px', maxWidth: 84, minWidth: 0 }}
            />
            <span style={{ fontSize: 11, flexShrink: 0 }}>{'\u2192'}</span>
            <input
              data-testid="elevation-range-ceiling"
              aria-label="Elevation range ceiling"
              type="number"
              step={0.5}
              value={range?.ceiling ?? ''}
              onChange={(e) => handleRangeChange('ceiling', e.target.value)}
              placeholder="ceiling"
              style={{ ...inputStyle, flex: '1 1 68px', maxWidth: 84, minWidth: 0 }}
            />
            {range && (
              <button
                type="button"
                onClick={handleRangeClear}
                title="Clear elevation range"
                style={{ ...chipStyle, fontSize: 10, flexShrink: 0 }}
              >
                Clear
              </button>
            )}
          </div>
          {rangeError && (
            <div
              data-testid="elevation-range-error"
              style={{ fontSize: 11, color: 'var(--wf-danger-text)', marginTop: 2 }}
            >
              {rangeError.message}
            </div>
          )}
        </div>

        {/* Parallax layers */}
        <div style={{ marginBottom: 10 }}>
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 4,
          }}>
            <span style={{ fontSize: 11, color: 'var(--wf-text-primary)' }}>
              Parallax Layers ({layers.length})
            </span>
            <button
              type="button"
              data-testid="parallax-add-layer"
              onClick={handleAddLayer}
              style={chipStyle}
            >
              + Add layer
            </button>
          </div>
          {layers.length === 0 && (
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', fontStyle: 'italic', padding: '2px 0' }}>
              No parallax layers. Add one to build depth for 2.5D scenes.
            </div>
          )}
          {layers.map((layer, idx) => {
            const idUnique = isLayerIdUnique(layers, layer.id, idx);
            const assetValid = layer.assetRef === '' || parallaxChoices.some((a) => a.id === layer.assetRef);
            const rowKey = rowKeysRef.current[idx] ?? `parallax-row-fallback-${idx}`;
            return (
              <div
                // F-004 + F-e5d3bef2: stable row key independent of editable
                // layer.id text (so typing in ID never unmounts/loses focus or
                // collides) and spliced on remove (so focus never shifts to a
                // neighboring layer).
                key={rowKey}
                ref={(el) => { rowRefs.current[layer.id] = el; }}
                data-testid={`parallax-row-${idx}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '6px 0',
                  borderTop: idx > 0 ? '1px solid var(--wf-border-subtle)' : 'none',
                  minWidth: 0,
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 64px auto', gap: 4, alignItems: 'center', minWidth: 0 }}>
                  <input
                    data-testid={`parallax-id-${idx}`}
                    aria-label={`Parallax layer ${idx + 1} ID`}
                    type="text"
                    value={layer.id}
                    onChange={(e) => handleLayerField(idx, 'id', e.target.value)}
                    placeholder="id"
                    style={{
                      ...inputStyle,
                      minWidth: 0,
                      borderColor: !idUnique ? 'var(--wf-danger-text)' : undefined,
                    }}
                    title={!idUnique ? 'Layer ids must be unique' : 'Layer id'}
                  />
                  <input
                    data-testid={`parallax-depth-${idx}`}
                    aria-label={`Parallax layer ${idx + 1} depth`}
                    type="number"
                    value={layer.depth}
                    onChange={(e) => handleLayerField(idx, 'depth', Number(e.target.value))}
                    placeholder="depth"
                    style={{ ...inputStyle, minWidth: 0 }}
                  />
                  <button
                    type="button"
                    data-testid={`parallax-remove-${idx}`}
                    onClick={() => handleRemoveLayer(idx)}
                    title="Remove layer"
                    aria-label={`Remove parallax layer ${layer.id || idx + 1}`}
                    style={{ ...chipStyle, color: 'var(--wf-danger-text)', flexShrink: 0 }}
                  >
                    ×
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 4, alignItems: 'center', minWidth: 0 }}>
                  <select
                    data-testid={`parallax-asset-${idx}`}
                    aria-label={`Parallax layer ${idx + 1} asset`}
                    value={layer.assetRef}
                    onChange={(e) => handleLayerField(idx, 'assetRef', e.target.value)}
                    style={{
                      ...inputStyle,
                      minWidth: 0,
                      borderColor: !assetValid ? 'var(--wf-danger-text)' : undefined,
                    }}
                  >
                    <option value="">— pick asset —</option>
                    {parallaxChoices.map((a) => (
                      <option key={a.id} value={a.id}>{a.label}</option>
                    ))}
                  </select>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center', minWidth: 0 }}>
                    <input
                      data-testid={`parallax-scroll-slider-${idx}`}
                      aria-label={`Parallax layer ${idx + 1} scroll factor slider`}
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={layer.scrollFactor}
                      onChange={(e) => handleLayerField(idx, 'scrollFactor', Number(e.target.value))}
                      style={{ flex: 1, minWidth: 0 }}
                    />
                    <input
                      data-testid={`parallax-scroll-number-${idx}`}
                      aria-label={`Parallax layer ${idx + 1} scroll factor value`}
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={layer.scrollFactor}
                      onChange={(e) => handleLayerField(idx, 'scrollFactor', Number(e.target.value))}
                      style={{ ...inputStyle, width: 48, flexShrink: 0 }}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {/* ED-FT-004: visual stack preview */}
          {layers.length > 0 && (
            <ParallaxPreviewStack
              layers={layers}
              assets={project.assets}
              onLayerClick={focusLayerRow}
            />
          )}
        </div>

        {/* Skyline */}
        <label style={labelStyle}>Skyline Ref
          <select
            data-testid="skyline-ref"
            style={inputStyle}
            value={zone.skylineRef ?? ''}
            onChange={(e) => updateZone(zone.id, { skylineRef: e.target.value || undefined })}
          >
            <option value="">None</option>
            {skylineChoices.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          {zone.skylineRef && !project.assets.some((a) => a.id === zone.skylineRef) && (
            <MissingAssetNotice
              assetId={zone.skylineRef}
              onClear={() => updateZone(zone.id, { skylineRef: undefined })}
            />
          )}
        </label>
      </div>
    </details>
  );
}

/**
 * ED-FT-004: compact visual stack. Furthest layer drawn first (top-back),
 * closest last (bottom-front). Each rectangle shows a faded thumbnail when a
 * path is available; otherwise a neutral colored box with the asset id.
 */
function ParallaxPreviewStack({
  layers,
  assets,
  onLayerClick,
}: {
  layers: import('@world-forge/schema').ParallaxLayer[];
  assets: import('@world-forge/schema').AssetEntry[];
  onLayerClick: (layerId: string) => void;
}) {
  const sorted = sortLayersForPreview(layers);
  // Neutral color palette for placeholder tiles, cycled by index for variety.
  const placeholderPalette = [
    'var(--wf-bg-control)',
    'var(--wf-bg-hover)',
    'var(--wf-border-default)',
    'var(--wf-bg-elevated)',
  ];

  return (
    <div
      data-testid="parallax-preview-stack"
      style={{
        position: 'relative',
        height: 80,
        marginTop: 8,
        border: '1px solid var(--wf-border-default)',
        background: 'var(--wf-bg-app)',
        borderRadius: 3,
        overflow: 'hidden',
      }}
    >
      {sorted.map((layer, i) => {
        const asset = assets.find((a) => a.id === layer.assetRef);
        const safeCssUrl = toSafeCssImageUrl(asset?.path);
        const z = i + 1; // further back layers drawn first = lower z
        // Stack tiles with a small offset so each is visible.
        const offset = i * 6;
        const color = placeholderPalette[i % placeholderPalette.length];
        return (
          <button
            key={layer.id + '::' + i}
            type="button"
            data-testid={`parallax-preview-tile-${layer.id}`}
            onClick={() => onLayerClick(layer.id)}
            title={`Click to edit layer ${layer.id}`}
            style={{
              position: 'absolute',
              left: offset + 6,
              top: offset + 6,
              right: offset + 6,
              height: 60 - offset,
              background: safeCssUrl
                ? `center / cover no-repeat ${safeCssUrl}`
                : color,
              opacity: 0.85,
              border: '1px solid var(--wf-border-default)',
              borderRadius: 2,
              zIndex: z,
              color: 'var(--wf-text-primary)',
              fontSize: 10,
              padding: '2px 6px',
              textAlign: 'left',
              cursor: 'pointer',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{
              background: 'var(--wf-bg-elevated)', color: 'var(--wf-text-primary)',
              padding: '1px 4px', borderRadius: 2,
            }}>
              {layer.id} · sf {layer.scrollFactor.toFixed(2)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const labelStyle: React.CSSProperties = labelText;
const inputStyle: React.CSSProperties = inputCompact;
const chipStyle: React.CSSProperties = {
  background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)', border: '1px solid var(--wf-border-default)',
  borderRadius: 12, padding: '1px 8px', fontSize: 11, cursor: 'pointer',
};
const inlineLinkBtnStyle: React.CSSProperties = {
  background: 'none', border: 'none', padding: 0, color: 'var(--wf-accent-text)',
  fontSize: 11, cursor: 'pointer', textDecoration: 'underline',
};
