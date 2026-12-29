// SelectionActionsPanel.tsx — align, distribute, and batch zone operations for multi-selection

import { useState } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectionCount } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import type { AlignAxis, DistributeAxis } from '../layout.js';
import { buttonBase, buttonAccent, inputBase, selectBase } from '../ui/styles.js';
import { deleteSelectedZonesOnly, batchDeleteConfirmMessage } from './batch-zone-delete.js';

export function SelectionActionsPanel() {
  const { project, updateProject, alignSelected, distributeSelected } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
    alignSelected: s.alignSelected,
    distributeSelected: s.distributeSelected,
  })));
  const { selection, clearSelection } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    clearSelection: s.clearSelection,
  })));
  const [tagInput, setTagInput] = useState('');

  const count = getSelectionCount(selection);
  if (count < 2) return null;

  const handleAlign = (axis: AlignAxis) => alignSelected(selection, axis);
  const handleDistribute = (axis: DistributeAxis) => distributeSelected(selection, axis);

  // --- Zone-specific batch ops (migrated from BatchZoneActions) ---
  const zoneCount = selection.zones.length;

  const handleAssignDistrict = (districtId: string) => {
    updateProject((p) => {
      const zones = p.zones.map((z) =>
        selection.zones.includes(z.id) ? { ...z, parentDistrictId: districtId } : z,
      );
      const districts = p.districts.map((d) => {
        if (d.id === districtId) {
          const merged = new Set([...d.zoneIds, ...selection.zones]);
          return { ...d, zoneIds: [...merged] };
        }
        const filtered = d.zoneIds.filter((zid) => !selection.zones.includes(zid));
        return filtered.length !== d.zoneIds.length ? { ...d, zoneIds: filtered } : d;
      });
      return { ...p, zones, districts };
    }, 'Assign zones to district');
  };

  const handleAddTag = () => {
    const tag = tagInput.trim();
    if (!tag) return;
    updateProject((p) => ({
      ...p,
      zones: p.zones.map((z) =>
        selection.zones.includes(z.id) && !z.tags.includes(tag)
          ? { ...z, tags: [...z.tags, tag] }
          : z,
      ),
    }), `Add tag "${tag}" to ${zoneCount} zones`);
    setTagInput('');
  };

  /**
   * ED-FT-005: atomic batch elevation set across all selected zones. Single
   * undoable mutation — if the user hits undo once, the whole batch reverts.
   */
  const handleSetElevation = () => {
    const raw = prompt(`Set elevation (meters) for ${zoneCount} selected zone${zoneCount > 1 ? 's' : ''}. Leave blank to clear.`);
    if (raw == null) return;
    const trimmed = raw.trim();
    let elevation: number | undefined;
    if (trimmed === '') {
      elevation = undefined;
    } else {
      const n = Number(trimmed);
      if (!Number.isFinite(n)) {
        alert('Invalid elevation. Enter a finite number or leave blank to clear.');
        return;
      }
      elevation = n;
    }
    updateProject((p) => ({
      ...p,
      zones: p.zones.map((z) =>
        selection.zones.includes(z.id) ? { ...z, elevation } : z,
      ),
    }), `Set elevation on ${zoneCount} zone${zoneCount > 1 ? 's' : ''}`);
  };

  const handleDeleteAll = () => {
    if (!confirm(batchDeleteConfirmMessage(zoneCount))) return;
    updateProject((p) => deleteSelectedZonesOnly(p, selection.zones), `Delete ${zoneCount} zones`);
    clearSelection();
  };

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 13, color: 'var(--wf-text-primary)', fontWeight: 'bold' }}>
          {count} objects selected
        </span>
        <button onClick={clearSelection} style={smallBtn}>Deselect</button>
      </div>

      {/* Align */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Align</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 3 }}>
          <button onClick={() => handleAlign('left')} style={actionBtn} title="Align left edges">Left</button>
          <button onClick={() => handleAlign('center-h')} style={actionBtn} title="Align horizontal centers">Center H</button>
          <button onClick={() => handleAlign('right')} style={actionBtn} title="Align right edges">Right</button>
          <button onClick={() => handleAlign('top')} style={actionBtn} title="Align top edges">Top</button>
          <button onClick={() => handleAlign('center-v')} style={actionBtn} title="Align vertical centers">Center V</button>
          <button onClick={() => handleAlign('bottom')} style={actionBtn} title="Align bottom edges">Bottom</button>
        </div>
      </div>

      {/* Distribute */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Distribute</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
          <button
            onClick={() => handleDistribute('horizontal')}
            style={{ ...actionBtn, ...(count < 3 ? disabledStyle : {}) }}
            disabled={count < 3}
            title="Distribute horizontally (3+ objects)"
          >
            Horizontal
          </button>
          <button
            onClick={() => handleDistribute('vertical')}
            style={{ ...actionBtn, ...(count < 3 ? disabledStyle : {}) }}
            disabled={count < 3}
            title="Distribute vertically (3+ objects)"
          >
            Vertical
          </button>
        </div>
      </div>

      {/* Zone-specific operations */}
      {zoneCount > 0 && (
        <>
          <div style={{ borderTop: '1px solid var(--wf-border-default)', marginTop: 8, paddingTop: 8 }}>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>
              Zone Operations ({zoneCount} zone{zoneCount > 1 ? 's' : ''})
            </div>
          </div>

          {/* District assignment */}
          {project.districts.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <select
                aria-label="Assign selected zones to district"
                value=""
                onChange={(e) => { if (e.target.value) handleAssignDistrict(e.target.value); }}
                style={selectStyle}
              >
                <option value="">Assign district...</option>
                {project.districts.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Tag batch-add */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', gap: 4, minWidth: 0 }}>
              <input
                aria-label="Tag to add to selected zones"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddTag(); }}
                placeholder="Add tag to zones"
                style={{ ...inputStyle, flex: 1, minWidth: 0 }}
              />
              <button type="button" onClick={handleAddTag} style={{ ...smallBtn, flexShrink: 0 }}>Add</button>
            </div>
          </div>

          {/* ED-FT-005: batch elevation */}
          <div style={{ marginBottom: 8 }}>
            <button
              data-testid="batch-set-elevation"
              onClick={handleSetElevation}
              style={{ ...smallBtn, width: '100%' }}
              title="Set elevation for all selected zones (single undo)"
            >
              Set elevation for {zoneCount} zone{zoneCount > 1 ? 's' : ''}
            </button>
          </div>

          {/* Delete all selected zones */}
          {zoneCount > 1 && (
            <button
              onClick={handleDeleteAll}
              style={{ ...smallBtn, color: 'var(--wf-danger-text)', borderColor: 'var(--wf-danger-text)66', width: '100%', marginTop: 4 }}
            >
              Delete {zoneCount} zones
            </button>
          )}
        </>
      )}
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  ...buttonAccent, fontSize: 10, padding: '2px 6px', borderRadius: 2,
};

const actionBtn: React.CSSProperties = {
  ...buttonBase, fontSize: 10, padding: '4px 2px', borderRadius: 2,
};

const disabledStyle: React.CSSProperties = {
  opacity: 0.4, cursor: 'default',
};

const selectStyle: React.CSSProperties = {
  ...selectBase, padding: '3px 4px', fontSize: 12,
};

const inputStyle: React.CSSProperties = {
  ...inputBase, padding: '3px 4px', fontSize: 12, width: 'auto',
};
