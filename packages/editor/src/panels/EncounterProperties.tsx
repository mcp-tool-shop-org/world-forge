import { useMemo } from 'react';
import { isAiRpgEncounterAnchorType } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { getModeProfile } from '../mode-profiles.js';
import { PanelHeader, VisibilityToggle } from './shared.js';
import { labelText, inputCompact, labelText as sharedLabelStyle, inputBase as sharedInputStyle, buttonDangerFull as deleteBtnStyle } from '../ui/styles.js';

export function EncounterTypeInput({
  encounterType,
  suggestions,
  onChange,
}: {
  encounterType: string;
  suggestions: string[];
  onChange: (value: string) => void;
}) {
  const aiRpgLoadable = encounterType.trim().length === 0 || isAiRpgEncounterAnchorType(encounterType);
  return (
    <label style={labelStyle}>Encounter Type
      <input style={inputStyle} value={encounterType} list="encounter-type-suggestions"
        onChange={(e) => onChange(e.target.value)} />
      <datalist id="encounter-type-suggestions">
        {suggestions.map((t) => (
          <option key={t} value={t} label={isAiRpgEncounterAnchorType(t) ? undefined : 'not loadable by AI RPG Engine'} />
        ))}
      </datalist>
      {!aiRpgLoadable && (
        <span style={{ color: 'var(--wf-warning-text)', fontSize: 11 }}>not loadable by AI RPG Engine</span>
      )}
    </label>
  );
}

export function EncounterProperties() {
  const { project, updateEncounter, removeEncounter } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateEncounter: s.updateEncounter,
    removeEncounter: s.removeEncounter,
  })));
  const { selection, clearSelection } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    clearSelection: s.clearSelection,
  })));

  const encId = selection.encounters.length === 1 ? selection.encounters[0] : null;
  const enc = encId ? project.encounterAnchors.find((e) => e.id === encId) : null;
  const encounterSuggestions = useMemo(() => getModeProfile(project.mode).encounterTypes, [project.mode]);
  if (!enc) return null;

  const zone = project.zones.find((z) => z.id === enc.zoneId);

  return (
    <div>
      <PanelHeader title="Encounter Properties" actions={<VisibilityToggle id={enc.id} />} />
      <label style={labelStyle}>ID
        <input style={inputStyle} value={enc.id} readOnly />
      </label>
      <label style={labelStyle}>Zone
        <input style={inputStyle} value={zone?.name ?? enc.zoneId} readOnly />
        {/* EUB-017: show zone-deleted indicator for orphaned encounters */}
        {!zone && <span style={{ color: 'var(--wf-danger-text)', fontSize: 11 }}>Zone deleted</span>}
      </label>
      <EncounterTypeInput
        encounterType={enc.encounterType}
        suggestions={encounterSuggestions}
        onChange={(value) => updateEncounter(enc.id, { encounterType: value })}
      />
      <label style={labelStyle}>Enemy IDs (comma-separated)
        <input style={inputStyle} value={enc.enemyIds.join(', ')}
          onChange={(e) => updateEncounter(enc.id, { enemyIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
      </label>
      <label style={labelStyle}>Probability (0–1)
        <input style={inputStyle} type="number" min={0} max={1} step={0.05} value={enc.probability}
          onChange={(e) => updateEncounter(enc.id, { probability: parseFloat(e.target.value) || 0 })} />
      </label>
      <label style={labelStyle}>Cooldown Turns
        <input style={inputStyle} type="number" min={0} step={1} value={enc.cooldownTurns}
          onChange={(e) => updateEncounter(enc.id, { cooldownTurns: parseInt(e.target.value) || 0 })} />
      </label>
      <label style={labelStyle}>Tags (comma-separated)
        <input style={inputStyle} value={enc.tags.join(', ')}
          onChange={(e) => updateEncounter(enc.id, { tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
      </label>
      <button style={deleteBtnStyle} onClick={() => { removeEncounter(enc.id); clearSelection(); }}>
        Delete Encounter
      </button>
    </div>
  );
}

const labelStyle: React.CSSProperties = labelText;
const inputStyle: React.CSSProperties = inputCompact;
