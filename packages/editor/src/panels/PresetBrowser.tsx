import { useState, useEffect, useRef } from 'react';
import type { WorldProject } from '@world-forge/schema';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, getSelectedZoneId } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { usePresetStore, StoragePersistError } from '../presets/preset-store.js';
import { pushToast } from '../ui/Toast.js';
import type { RegionPreset, EncounterPreset } from '../presets/types.js';
import { buttonBase, buttonAccent } from '../ui/styles.js';
import { ConfirmButton } from './shared.js';
import { confirmDiscardIfDirty } from '../modal-guards.js';
import { LAYOUT_TEMPLATES, type LayoutTemplate } from '../templates/layout-templates.js';
import {
  filterPresetsByMode,
  buildRegionPresetFromDistrict,
  buildEncounterPresetFromAnchor,
  rememberAppliedRegionPreset,
  rememberAppliedEncounterPreset,
} from '../preset-actions.js';

export { filterPresetsByMode } from '../preset-actions.js';

function uniqueId(base: string, taken: Set<string>): string {
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

/**
 * F-54437a46: append a `LayoutTemplate` to an existing `WorldProject` offset past
 * current content bounds with collision-free zone, district, and spawn IDs.
 */
export function appendLayoutTemplateToProject(
  project: WorldProject,
  template: LayoutTemplate,
): { project: WorldProject; addedZoneIds: string[] } {
  const generated = template.generate();
  const rawZones = generated.zones ?? [];
  const rawConnections = generated.connections ?? [];
  const rawDistricts = generated.districts ?? [];
  const rawSpawns = generated.spawnPoints ?? [];

  let offsetX = 0;
  if (project.zones.length > 0 && rawZones.length > 0) {
    const existingMaxRight = Math.max(...project.zones.map((z) => z.gridX + z.gridWidth));
    const incomingMinX = Math.min(...rawZones.map((z) => z.gridX));
    offsetX = existingMaxRight + 2 - incomingMinX;
  }

  const takenZoneIds = new Set(project.zones.map((z) => z.id));
  const zoneIdMap = new Map<string, string>();
  for (const z of rawZones) {
    zoneIdMap.set(z.id, uniqueId(z.id, takenZoneIds));
  }

  const takenDistrictIds = new Set(project.districts.map((d) => d.id));
  const districtIdMap = new Map<string, string>();
  for (const d of rawDistricts) {
    districtIdMap.set(d.id, uniqueId(d.id, takenDistrictIds));
  }

  const takenSpawnIds = new Set(project.spawnPoints.map((sp) => sp.id));
  const hasExistingDefaultSpawn = project.spawnPoints.some((sp) => sp.isDefault);

  const appendedZones = rawZones.map((z) => ({
    ...z,
    id: zoneIdMap.get(z.id) ?? z.id,
    gridX: z.gridX + offsetX,
    parentDistrictId: z.parentDistrictId ? (districtIdMap.get(z.parentDistrictId) ?? z.parentDistrictId) : undefined,
  }));

  const appendedConnections = rawConnections.map((c) => ({
    ...c,
    fromZoneId: zoneIdMap.get(c.fromZoneId) ?? c.fromZoneId,
    toZoneId: zoneIdMap.get(c.toZoneId) ?? c.toZoneId,
  }));

  const appendedDistricts = rawDistricts.map((d) => ({
    ...d,
    id: districtIdMap.get(d.id) ?? d.id,
    zoneIds: d.zoneIds.map((zid) => zoneIdMap.get(zid) ?? zid),
  }));

  const appendedSpawns = rawSpawns.map((sp, idx) => ({
    ...sp,
    id: uniqueId(sp.id, takenSpawnIds),
    zoneId: zoneIdMap.get(sp.zoneId) ?? sp.zoneId,
    gridX: sp.gridX + offsetX,
    isDefault: !hasExistingDefaultSpawn && idx === 0 && sp.isDefault,
  }));

  return {
    project: {
      ...project,
      zones: [...project.zones, ...appendedZones],
      connections: [...project.connections, ...appendedConnections],
      districts: [...project.districts, ...appendedDistricts],
      spawnPoints: [...project.spawnPoints, ...appendedSpawns],
    },
    addedZoneIds: appendedZones.map((z) => z.id),
  };
}

/** Build a standalone `WorldProject` from a `LayoutTemplate` for "Start new map". */
export function buildProjectFromLayoutTemplate(template: LayoutTemplate): WorldProject {
  const base = createEmptyProject(template.category);
  const partial = template.generate();
  return {
    ...base,
    ...partial,
    id: template.id,
    name: template.label,
    description: template.description,
    mode: template.category,
  };
}

/** F-f2433ae8: distinguish an unassigned selected zone from having no zone selected at all. */
export function regionPresetApplyLabel(
  selectedZoneId: string | null,
  selectedDistrict: { name: string } | null | undefined,
): string {
  if (selectedDistrict) return `Apply to ${selectedDistrict.name}`;
  if (selectedZoneId) return 'Assign zone to a district first';
  return 'Select a district zone';
}

type SubTab = 'region' | 'encounter' | 'layout';

export function PresetBrowser() {
  const [subTab, setSubTab] = useState<SubTab>('region');
  const [applyMode, setApplyMode] = useState<'merge' | 'overwrite'>('merge');
  const [confirmTarget, setConfirmTarget] = useState<{ preset: RegionPreset | EncounterPreset; type: SubTab } | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const { project, dirty, updateProject, loadProject, applyRegionPreset, createEncounterFromPreset } = useProjectStore(useShallow((s) => ({
    project: s.project,
    dirty: s.dirty,
    updateProject: s.updateProject,
    loadProject: s.loadProject,
    applyRegionPreset: s.applyRegionPreset,
    createEncounterFromPreset: s.createEncounterFromPreset,
  })));
  const { selection, selectEncounter, selectZone } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    selectEncounter: s.selectEncounter,
    selectZone: s.selectZone,
  })));
  const {
    regionPresets, encounterPresets, loadPresets,
    saveRegionPreset, deleteRegionPreset, duplicateRegionPreset,
    saveEncounterPreset, deleteEncounterPreset, duplicateEncounterPreset,
  } = usePresetStore();

  useEffect(() => {
    const result = loadPresets();
    if (result?.reset) {
      pushToast('Saved presets could not be read and were reset.', 'warning', 4000);
    }
  }, [loadPresets]);

  const selectedZoneId = getSelectedZoneId(selection);

  // Mode-aware preset filtering
  const currentMode = project.mode;
  const filteredRegion = filterPresetsByMode(regionPresets, currentMode);
  const filteredEncounter = filterPresetsByMode(encounterPresets, currentMode);
  const hiddenRegionCount = regionPresets.length - filteredRegion.length;
  const hiddenEncounterCount = encounterPresets.length - filteredEncounter.length;

  // Find which district the selected zone belongs to
  const selectedDistrict = selectedZoneId
    ? project.districts.find((d) => d.zoneIds.includes(selectedZoneId))
    : null;

  // Selected encounter
  const selectedEnc = selection.encounters.length === 1
    ? project.encounterAnchors.find((e) => e.id === selection.encounters[0])
    : null;

  const handleApplyRegion = (preset: RegionPreset) => {
    if (!selectedDistrict) return;
    applyRegionPreset(selectedDistrict.id, preset, applyMode);
    rememberAppliedRegionPreset(preset.id);
    setConfirmTarget(null);
    pushToast(`Applied preset "${preset.name}" to ${selectedDistrict.name} (${applyMode}).`, 'success', 3000);
  };

  const handleApplyEncounter = (preset: EncounterPreset) => {
    if (!selectedZoneId) return;
    const id = createEncounterFromPreset(selectedZoneId, preset);
    rememberAppliedEncounterPreset(preset.id);
    selectEncounter(id, false);
    setConfirmTarget(null);
    pushToast(`Placed "${preset.name}" encounter in zone.`, 'success', 3000);
  };

  const handleSaveRegionFromCurrent = () => {
    if (!selectedDistrict) return;
    try {
      saveRegionPreset(buildRegionPresetFromDistrict(project, selectedDistrict));
      pushToast(`Saved "${selectedDistrict.name}" to browser presets (Presets \u2192 Region).`, 'success', 3500);
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not save region preset — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not save region preset.');
      pushToast(msg, 'error', 4000);
    }
  };

  const handleSaveEncounterFromCurrent = () => {
    if (!selectedEnc) return;
    try {
      saveEncounterPreset(buildEncounterPresetFromAnchor(selectedEnc));
      pushToast(`Saved "${selectedEnc.encounterType}" to browser presets (Presets \u2192 Encounter).`, 'success', 3500);
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not save encounter preset — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not save encounter preset.');
      pushToast(msg, 'error', 4000);
    }
  };

  const handleAppendLayout = (tpl: LayoutTemplate) => {
    let addedZones: string[] = [];
    updateProject((p) => {
      const res = appendLayoutTemplateToProject(p, tpl);
      addedZones = res.addedZoneIds;
      return res.project;
    }, `Append layout: ${tpl.label}`);
    if (addedZones.length > 0) {
      selectZone(addedZones[0], false);
    }
    pushToast(`Appended "${tpl.label}" layout (${addedZones.length} zones).`, 'success', 3000);
  };

  const handleStartNewFromLayout = (tpl: LayoutTemplate) => {
    if (!confirmDiscardIfDirty(dirty, `Start a new map from "${tpl.label}" and discard unsaved changes?`)) {
      return;
    }
    const nextProject = buildProjectFromLayoutTemplate(tpl);
    loadProject(nextProject);
    pushToast(`Started new map from "${tpl.label}" layout.`, 'success', 3000);
  };

  return (
    <div>
      {/* Sub-tab bar */}
      <div role="tablist" aria-label="Preset categories" style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
        {(['region', 'encounter', 'layout'] as SubTab[]).map((t, i, arr) => {
          const active = subTab === t;
          return (
            <button
              key={t}
              ref={(el) => { tabRefs.current[t] = el; }}
              id={`wf-preset-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="wf-preset-tabpanel"
              tabIndex={active ? 0 : -1}
              onClick={() => setSubTab(t)}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === 'ArrowRight') nextIdx = (i + 1) % arr.length;
                else if (e.key === 'ArrowLeft') nextIdx = (i - 1 + arr.length) % arr.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = arr.length - 1;
                if (nextIdx !== null) {
                  e.preventDefault();
                  e.stopPropagation?.();
                  const nextTab = arr[nextIdx];
                  setSubTab(nextTab);
                  tabRefs.current[nextTab]?.focus();
                }
              }}
              style={{
                flex: 1, padding: '4px 0', fontSize: 11, cursor: 'pointer',
                background: active ? 'var(--wf-bg-control)' : 'transparent',
                color: active ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)',
                border: active ? '1px solid var(--wf-border-default)' : '1px solid transparent',
                borderRadius: 3,
              }}
            >
              {t === 'region' ? 'Region' : t === 'encounter' ? 'Encounter' : 'Layouts'}
            </button>
          );
        })}
      </div>

      <div id="wf-preset-tabpanel" role="tabpanel" aria-labelledby={`wf-preset-tab-${subTab}`}>
      {/* Mode toggle */}
      {subTab === 'region' && (
        <div style={{ display: 'flex', gap: 4, marginBottom: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>Mode:</span>
          {(['merge', 'overwrite'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setApplyMode(m)} style={{
              fontSize: 10, padding: '2px 6px', cursor: 'pointer',
              background: applyMode === m ? 'var(--wf-success)' : 'var(--wf-bg-control)',
              color: applyMode === m ? 'var(--wf-on-success)' : 'var(--wf-text-muted)',
              border: '1px solid var(--wf-border-default)', borderRadius: 3,
            }}>
              {m}
            </button>
          ))}
        </div>
      )}

      {/* Save current */}
      {subTab === 'region' && selectedDistrict && (
        <button type="button" onClick={handleSaveRegionFromCurrent} style={saveBtn}>
          Save &quot;{selectedDistrict.name}&quot; as Preset
        </button>
      )}
      {subTab === 'encounter' && selectedEnc && (
        <button type="button" onClick={handleSaveEncounterFromCurrent} style={saveBtn}>
          Save &quot;{selectedEnc.encounterType}&quot; as Preset
        </button>
      )}

      {/* Hidden by mode count */}
      {subTab === 'region' && hiddenRegionCount > 0 && (
        <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 6 }}>
          {hiddenRegionCount} hidden by mode
        </div>
      )}
      {subTab === 'encounter' && hiddenEncounterCount > 0 && (
        <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 6 }}>
          {hiddenEncounterCount} hidden by mode
        </div>
      )}

      {/* Preset list */}
      {subTab === 'region' && filteredRegion.map((p) => (
        <PresetCard
          key={p.id}
          name={p.name}
          description={p.description}
          tags={p.tags}
          builtIn={p.builtIn}
          canApply={!!selectedDistrict}
          applyLabel={regionPresetApplyLabel(selectedZoneId, selectedDistrict)}
          onApply={() => {
            if (confirmTarget?.preset.id === p.id) {
              handleApplyRegion(p);
            } else {
              setConfirmTarget({ preset: p, type: 'region' });
            }
          }}
          isConfirming={confirmTarget?.preset.id === p.id}
          onDuplicate={() => {
            try { duplicateRegionPreset(p.id); }
            catch (err) {
              pushToast(err instanceof StoragePersistError
                ? 'Could not duplicate preset — browser storage is full or blocked.'
                : 'Could not duplicate preset.', 'error', 4000);
            }
          }}
          onDelete={!p.builtIn ? () => {
            try { deleteRegionPreset(p.id); }
            catch (err) {
              pushToast(err instanceof StoragePersistError
                ? 'Could not delete preset — browser storage is full or blocked.'
                : 'Could not delete preset.', 'error', 4000);
            }
          } : undefined}
          previewLines={[
            p.controllingFaction ? `Faction: ${p.controllingFaction}` : '',
            p.baseMetrics.commerce != null ? `Commerce: ${p.baseMetrics.commerce}` : '',
            p.baseMetrics.safety != null ? `Safety: ${p.baseMetrics.safety}` : '',
            p.pressureHotspots.length > 0 ? `Pressure: ${p.pressureHotspots.map((h) => h.pressureType).join(', ')}` : '',
          ].filter(Boolean)}
        />
      ))}

      {subTab === 'encounter' && filteredEncounter.map((p) => (
        <PresetCard
          key={p.id}
          name={p.name}
          description={p.description}
          tags={p.tags}
          builtIn={p.builtIn}
          canApply={!!selectedZoneId}
          applyLabel={selectedZoneId ? 'Place in zone' : 'Select a zone'}
          onApply={() => handleApplyEncounter(p)}
          isConfirming={false}
          onDuplicate={() => {
            try { duplicateEncounterPreset(p.id); }
            catch {
              pushToast('Could not duplicate preset — browser storage is full or blocked.', 'error', 4000);
            }
          }}
          onDelete={!p.builtIn ? () => {
            try { deleteEncounterPreset(p.id); }
            catch {
              pushToast('Could not delete preset — browser storage is full or blocked.', 'error', 4000);
            }
          } : undefined}
          previewLines={[
            `Type: ${p.encounterType}`,
            `Probability: ${p.probability}`,
            `Cooldown: ${p.cooldownTurns} turns`,
            p.encounterTags.length > 0 ? `Tags: ${p.encounterTags.join(', ')}` : '',
          ].filter(Boolean)}
        />
      ))}

      {subTab === 'layout' && LAYOUT_TEMPLATES.map((tpl) => {
        const preview = tpl.generate();
        const zoneCount = preview.zones?.length ?? 0;
        const connCount = preview.connections?.length ?? 0;
        return (
          <div key={tpl.id} data-testid={`wf-layout-template-${tpl.id}`} style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
              <strong style={{ fontSize: 12, color: 'var(--wf-text-primary)', overflowWrap: 'anywhere' }}>{tpl.label}</strong>
              <span style={tagChip}>{tpl.category}</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4, overflowWrap: 'anywhere' }}>
              {tpl.description}
            </div>
            <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 6 }}>
              {zoneCount} zones &middot; {connCount} connections
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <button
                type="button"
                data-testid={`wf-layout-append-${tpl.id}`}
                onClick={() => handleAppendLayout(tpl)}
                style={{ ...smallBtn, color: 'var(--wf-accent-text)' }}
              >
                Append to map
              </button>
              <button
                type="button"
                data-testid={`wf-layout-new-${tpl.id}`}
                onClick={() => handleStartNewFromLayout(tpl)}
                style={smallBtn}
              >
                Start new map
              </button>
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

// ── Reusable card ─────────────────────────────────────────────

function PresetCard({ name, description, tags, builtIn, canApply, applyLabel, onApply, isConfirming, onDuplicate, onDelete, previewLines }: {
  name: string;
  description: string;
  tags: string[];
  builtIn: boolean;
  canApply: boolean;
  applyLabel: string;
  onApply: () => void;
  isConfirming: boolean;
  onDuplicate: () => void;
  onDelete?: () => void;
  previewLines: string[];
}) {
  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4, minWidth: 0 }}>
        {builtIn && <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }} title="Built-in preset">&#128274;</span>}
        <strong style={{ fontSize: 12, color: 'var(--wf-text-primary)', overflowWrap: 'anywhere' }}>{name}</strong>
      </div>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4, overflowWrap: 'anywhere' }}>{description}</div>
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginBottom: 6 }}>
          {tags.map((t) => (
            <span key={t} style={tagChip}>{t}</span>
          ))}
        </div>
      )}
      {/* Preview */}
      <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 6 }}>
        {previewLines.map((line, i) => <div key={i} style={{ overflowWrap: 'anywhere' }}>{line}</div>)}
      </div>
      {/* Actions */}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onApply}
          disabled={!canApply}
          style={{
            ...smallBtn,
            background: isConfirming ? 'var(--wf-success)' : 'var(--wf-bg-control)',
            color: isConfirming ? 'var(--wf-on-success)' : canApply ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)',
            cursor: canApply ? 'pointer' : 'not-allowed',
          }}
        >
          {isConfirming ? 'Confirm' : applyLabel}
        </button>
        <button type="button" onClick={onDuplicate} style={smallBtn}>Duplicate</button>
        {/* F-92ae872e: preset-store.ts has no undo/redo at all, so an
            unconfirmed delete here is genuinely, permanently irreversible —
            unlike most deletes in the app, which sit on the project undo
            stack. Reuses the same ConfirmButton this file's sibling modal
            (TemplateManager.tsx) and DistrictPanel.tsx already rely on for
            the same class of "library item" deletion, instead of a bare
            single-click onClick={onDelete}. */}
        {onDelete && (
          <ConfirmButton
            label="Delete"
            onConfirm={onDelete}
            style={{ fontSize: 10, padding: '2px 8px', width: 'auto', marginTop: 0 }}
          />
        )}
      </div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', borderRadius: 4,
  padding: 8, marginBottom: 6,
};
const tagChip: React.CSSProperties = {
  fontSize: 10, color: 'var(--wf-text-primary)', background: 'var(--wf-bg-hover)',
  borderRadius: 8, padding: '1px 6px',
};
const smallBtn: React.CSSProperties = {
  ...buttonBase, fontSize: 10, padding: '2px 8px', color: 'var(--wf-text-muted)',
};
const saveBtn: React.CSSProperties = {
  ...buttonAccent, display: 'block', width: '100%', fontSize: 11, padding: '4px 8px',
  marginBottom: 8,
};
