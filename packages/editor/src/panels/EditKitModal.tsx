// EditKitModal.tsx — edit custom kit metadata, preset refs, and guide hints

import { useState, useCallback } from 'react';
import { useKitStore, StoragePersistError } from '../kits/index.js';
import { pushToast } from '../ui/Toast.js';
import type { StarterKit } from '../kits/index.js';
import { AUTHORING_MODES } from '@world-forge/schema';
import type { AuthoringMode } from '@world-forge/schema';
import { MODE_PROFILES } from '../mode-profiles.js';
import { BUILTIN_REGION_PRESETS, BUILTIN_ENCOUNTER_PRESETS } from '../presets/index.js';
import { ModalFrame } from '../ui/ModalFrame.js';
import { buttonBase, inputBase, labelText, modalFooter } from '../ui/styles.js';
import { isDangerousObjectKey } from '../storage-safety.js';

/** Filter guide hints by dropping dangerous prototype keys and blank entries (F-adb5a84f). */
export function cleanGuideHints(
  guideHints: Record<string, { label: string; description: string }>,
): Record<string, { label: string; description: string }> {
  const cleanedHints: Record<string, { label: string; description: string }> = {};
  for (const [key, val] of Object.entries(guideHints)) {
    if (isDangerousObjectKey(key) || !val || typeof val !== 'object') continue;
    const label = typeof val.label === 'string' ? val.label.trim() : '';
    const description = typeof val.description === 'string' ? val.description.trim() : '';
    if (label || description) {
      Object.defineProperty(cleanedHints, key, {
        value: { label, description },
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return cleanedHints;
}

interface Props {
  kit: StarterKit;
  onClose: () => void;
}

const GUIDE_STEP_KEYS = ['district', 'zone', 'spawn', 'player', 'npc'] as const;

export function EditKitModal({ kit, onClose }: Props) {
  const updateKit = useKitStore((s) => s.updateKit);

  const [name, setName] = useState(kit.name);
  const [description, setDescription] = useState(kit.description);
  const [icon, setIcon] = useState(kit.icon);
  const [modes, setModes] = useState<AuthoringMode[]>([...kit.modes]);
  const [tagsInput, setTagsInput] = useState(kit.tags.join(', '));
  const [regionRefs, setRegionRefs] = useState<string[]>([...kit.presetRefs.region]);
  const [encounterRefs, setEncounterRefs] = useState<string[]>([...kit.presetRefs.encounter]);
  const [guideHints, setGuideHints] = useState<Record<string, { label: string; description: string }>>(() => {
    const initial: Record<string, { label: string; description: string }> = {};
    if (kit.guideHints && typeof kit.guideHints === 'object') {
      for (const [k, v] of Object.entries(kit.guideHints)) {
        if (isDangerousObjectKey(k) || !v) continue;
        Object.defineProperty(initial, k, { value: v, enumerable: true, writable: true, configurable: true });
      }
    }
    return initial;
  });

  const toggleMode = (m: AuthoringMode) => {
    setModes((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m],
    );
  };

  const toggleRef = (list: string[], setList: (v: string[]) => void, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const setGuideHint = (key: string, field: 'label' | 'description', value: string) => {
    if (isDangerousObjectKey(key)) return;
    setGuideHints((prev) => ({
      ...prev,
      [key]: { label: prev[key]?.label ?? '', description: prev[key]?.description ?? '', [field]: value },
    }));
  };

  const handleSave = useCallback(() => {
    if (!name.trim()) return;
    if (modes.length === 0) return;
    const tags = tagsInput.split(',').map((t) => t.trim()).filter(Boolean);
    // Clean guide hints: remove entries where both label and description are empty
    const cleanedHints = cleanGuideHints(guideHints);
    try {
      updateKit(kit.id, {
        name: name.trim(),
        description: description.trim(),
        icon,
        modes,
        tags,
        presetRefs: { region: regionRefs, encounter: encounterRefs },
        guideHints: cleanedHints,
      });
      onClose();
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not save kit — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not save kit.');
      pushToast(msg, 'error', 4000);
    }
  }, [name, description, icon, modes, tagsInput, regionRefs, encounterRefs, guideHints, kit.id, updateKit, onClose]);

  return (
    <ModalFrame title="Edit Kit" width={480} onClose={onClose}>

        {/* Name */}
        <label style={labelText} htmlFor="wf-edit-kit-name">Name</label>
        <input id="wf-edit-kit-name" value={name} onChange={(e) => setName(e.target.value)} style={inputBase} placeholder="Kit name" />

        {/* Description */}
        <label style={labelText} htmlFor="wf-edit-kit-desc">Description</label>
        <textarea
          id="wf-edit-kit-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          style={{ ...inputBase, minHeight: 50, resize: 'vertical' }}
          placeholder="What this kit is for..."
        />

        {/* Icon */}
        <label style={labelText} htmlFor="wf-edit-kit-icon">Icon</label>
        <input id="wf-edit-kit-icon" value={icon} onChange={(e) => setIcon(e.target.value)} style={{ ...inputBase, width: 60 }} maxLength={2} />

        {/* Modes */}
        <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
          <legend style={labelText}>Modes</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 4 }}>
            {AUTHORING_MODES.map((m) => {
              const active = modes.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleMode(m)}
                  aria-pressed={active}
                  style={{
                    background: active ? 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))' : 'var(--wf-bg-app)',
                    border: active ? '2px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
                    borderRadius: 4, padding: '2px 8px', cursor: 'pointer',
                    color: active ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)', fontSize: 10,
                  }}
                >
                  {MODE_PROFILES[m].icon} {MODE_PROFILES[m].label}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Tags */}
        <label style={labelText} htmlFor="wf-edit-kit-tags">Tags (comma-separated)</label>
        <input id="wf-edit-kit-tags" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} style={inputBase} placeholder="e.g. fantasy, dungeon" />

        {/* Region Preset Refs */}
        <div style={labelText}>Region Presets</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 100, overflow: 'auto' }}>
          {BUILTIN_REGION_PRESETS.map((p) => (
            <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--wf-text-primary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={regionRefs.includes(p.id)} onChange={() => toggleRef(regionRefs, setRegionRefs, p.id)} />
              {p.name}
            </label>
          ))}
        </div>

        {/* Encounter Preset Refs */}
        <div style={labelText}>Encounter Presets</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 100, overflow: 'auto' }}>
          {BUILTIN_ENCOUNTER_PRESETS.map((p) => (
            <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--wf-text-primary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={encounterRefs.includes(p.id)} onChange={() => toggleRef(encounterRefs, setEncounterRefs, p.id)} />
              {p.name}
            </label>
          ))}
        </div>

        {/* Guide Hints */}
        <div style={labelText}>Guide Hints (optional)</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflow: 'auto' }}>
          {GUIDE_STEP_KEYS.map((key) => (
            <div key={key} style={{ background: 'var(--wf-bg-app)', border: '1px solid var(--wf-bg-control)', borderRadius: 4, padding: 6 }}>
              <div style={{ fontSize: 10, color: 'var(--wf-accent-text)', marginBottom: 4, textTransform: 'capitalize' }}>{key}</div>
              <input
                aria-label={`${key} guide label override`}
                value={guideHints[key]?.label ?? ''}
                onChange={(e) => setGuideHint(key, 'label', e.target.value)}
                placeholder="Label override"
                style={{ ...inputBase, fontSize: 11, marginBottom: 4 }}
              />
              <input
                aria-label={`${key} guide description override`}
                value={guideHints[key]?.description ?? ''}
                onChange={(e) => setGuideHint(key, 'description', e.target.value)}
                placeholder="Description override"
                style={{ ...inputBase, fontSize: 11 }}
              />
            </div>
          ))}
        </div>

        {/* Actions */}
        <div style={modalFooter}>
          <button type="button" onClick={onClose} style={buttonBase}>Cancel</button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!name.trim() || modes.length === 0}
            style={{
              ...buttonBase,
              background: name.trim() && modes.length > 0 ? 'var(--wf-success)' : 'var(--wf-bg-control)',
              color: name.trim() && modes.length > 0 ? 'var(--wf-on-success)' : 'var(--wf-text-muted)',
              border: 'none',
            }}
          >
            Save Changes
          </button>
        </div>
    </ModalFrame>
  );
}
