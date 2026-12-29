import { MAX_MAP_GRID_DIM } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { PanelHeader, VisibilityToggle } from './shared.js';
import { applySpawnDefault } from './landmark-spawn-helpers.js';
import { labelText, inputCompact, buttonDangerFull as deleteBtnStyle } from '../ui/styles.js';
import { parseClampedGridInt } from '../geometry-authoring.js';

const labelStyle: React.CSSProperties = labelText;
const inputStyle: React.CSSProperties = inputCompact;

/**
 * SpawnProperties — canonical selected-spawn inspector (re-exported from `../SpawnProperties.tsx`).
 * Supports pointer-free keyboard authoring for Grid X, Grid Y, Zone reassignment, and Default toggle.
 */
export function SpawnProperties() {
  const { project, updateProject, updateSpawnPoint, removeSpawnPoint } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
    updateSpawnPoint: s.updateSpawnPoint,
    removeSpawnPoint: s.removeSpawnPoint,
  })));
  const { selection, clearSelection } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    clearSelection: s.clearSelection,
  })));

  const id = selection.spawns.length === 1 ? selection.spawns[0] : null;
  const sp = id ? project.spawnPoints.find((s) => s.id === id) : null;
  if (!sp) return null;

  const zone = project.zones.find((z) => z.id === sp.zoneId);

  const handleGridChange = (axis: 'gridX' | 'gridY', raw: string) => {
    const parsed = parseClampedGridInt(raw, { min: -MAX_MAP_GRID_DIM, max: MAX_MAP_GRID_DIM });
    if (parsed === null) return;
    updateSpawnPoint(sp.id, { [axis]: parsed });
  };

  return (
    <div data-testid="wf-spawn-properties">
      <PanelHeader title="Spawn Properties" actions={<VisibilityToggle id={sp.id} />} />
      <label style={labelStyle}>ID
        <input style={inputStyle} value={sp.id} readOnly />
      </label>
      <label style={labelStyle}>Zone
        <select
          aria-label="Spawn Zone"
          data-testid="wf-spawn-zone"
          style={inputStyle}
          value={sp.zoneId}
          onChange={(e) => {
            const nextZone = project.zones.find((z) => z.id === e.target.value);
            if (!nextZone) return;
            updateSpawnPoint(sp.id, {
              zoneId: nextZone.id,
              gridX: Math.floor(nextZone.gridX + nextZone.gridWidth / 2),
              gridY: Math.floor(nextZone.gridY + nextZone.gridHeight / 2),
            });
          }}
        >
          {!zone && <option value={sp.zoneId}>{sp.zoneId} (deleted)</option>}
          {project.zones.map((z) => (
            <option key={z.id} value={z.id}>{z.name}</option>
          ))}
        </select>
        {!zone && <span style={{ color: 'var(--wf-danger-text)', fontSize: 11 }}>Zone deleted</span>}
      </label>
      <fieldset
        style={{
          border: '1px solid var(--wf-border-default)',
          borderRadius: 4,
          padding: '6px 8px',
          margin: '0 0 8px',
        }}
      >
        <legend style={{ fontSize: 11, color: 'var(--wf-text-muted)', padding: '0 4px' }}>
          Position
        </legend>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6 }}>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Grid X
            <input
              data-testid="wf-spawn-grid-x"
              aria-label="Spawn Grid X"
              style={inputStyle}
              type="number"
              step={1}
              value={sp.gridX}
              onChange={(e) => handleGridChange('gridX', e.target.value)}
            />
          </label>
          <label style={{ ...labelStyle, marginBottom: 0 }}>Grid Y
            <input
              data-testid="wf-spawn-grid-y"
              aria-label="Spawn Grid Y"
              style={inputStyle}
              type="number"
              step={1}
              value={sp.gridY}
              onChange={(e) => handleGridChange('gridY', e.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8 }} data-testid="wf-spawn-default">
        <input
          type="checkbox"
          data-testid="wf-spawn-is-default"
          checked={sp.isDefault}
          onChange={(e) => {
            const nextChecked = e.target.checked;
            updateProject((p) => ({
              ...p,
              spawnPoints: applySpawnDefault(p.spawnPoints, sp.id, nextChecked),
            }));
          }}
        />
        Default spawn
      </label>
      <button type="button" style={deleteBtnStyle} onClick={() => { removeSpawnPoint(sp.id); clearSelection(); }}>
        Delete Spawn
      </button>
    </div>
  );
}
