// SaveTemplateModal.tsx — save current project as a reusable template

import { useState, useCallback } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useTemplateStore, StoragePersistError } from '../store/template-store.js';
import { pushToast } from '../ui/Toast.js';
import { labelText as labelStyle, inputBase as inputStyle } from '../ui/styles.js';
import { ModalFrame } from '../ui/ModalFrame.js';
import { buttonBase, modalFooter } from '../ui/styles.js';

interface Props { onClose: () => void }

const GENRE_OPTIONS = ['fantasy', 'cyberpunk', 'detective', 'pirate', 'zombie', 'custom'];

export function SaveTemplateModal({ onClose }: Props) {
  const project = useProjectStore((s) => s.project);
  const saveTemplate = useTemplateStore((s) => s.saveTemplate);

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [genre, setGenre] = useState(project.genre || 'fantasy');
  const [icon, setIcon] = useState('📦');

  const handleSave = useCallback(() => {
    if (!name.trim()) return;
    try {
      saveTemplate({
        name: name.trim(),
        description: description.trim(),
        genre,
        icon,
        project: JSON.parse(JSON.stringify(project)),
      });
      pushToast(
        `Saved template "${name.trim()}" to browser storage — find it under New \u2192 My Templates.`,
        'success',
        4000,
      );
      onClose();
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not save template — browser storage is full or blocked. The template was not kept.'
        : (err instanceof Error ? err.message : 'Could not save template.');
      pushToast(msg, 'error', 4000);
    }
  }, [name, description, genre, icon, project, saveTemplate, onClose]);

  return (
    <ModalFrame title="Save as Template" width={400} onClose={onClose}>

        {/* Name */}
        <label style={labelStyle} htmlFor="wf-save-tpl-name">Name</label>
        <input
          id="wf-save-tpl-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={inputStyle}
          placeholder="Template name"
        />

        {/* Description */}
        <label style={labelStyle} htmlFor="wf-save-tpl-desc">Description</label>
        <textarea
          id="wf-save-tpl-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          style={{ ...inputStyle, minHeight: 60, resize: 'vertical' }}
          placeholder="What this template is for..."
        />

        {/* Genre */}
        <label style={labelStyle} htmlFor="wf-save-tpl-genre">Genre</label>
        <select id="wf-save-tpl-genre" value={genre} onChange={(e) => setGenre(e.target.value)} style={inputStyle}>
          {GENRE_OPTIONS.map((g) => (
            <option key={g} value={g}>{g.charAt(0).toUpperCase() + g.slice(1)}</option>
          ))}
        </select>

        {/* Icon */}
        <label style={labelStyle} htmlFor="wf-save-tpl-icon">Icon</label>
        <input
          id="wf-save-tpl-icon"
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          style={{ ...inputStyle, width: 60 }}
          maxLength={2}
        />

        {/* Content summary */}
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginTop: 8, marginBottom: 16 }}>
          This template will include: {project.zones.length} zones, {project.entityPlacements.length} entities,
          {' '}{project.dialogues.length} dialogues, {project.itemPlacements.length} items
        </div>

        {/* Actions */}
        <div style={modalFooter}>
          <button type="button" onClick={onClose} style={buttonBase}>Cancel</button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!name.trim()}
            style={{
              ...buttonBase,
              background: name.trim() ? 'var(--wf-success)' : 'var(--wf-bg-control)',
              color: name.trim() ? 'var(--wf-on-success)' : 'var(--wf-text-muted)',
              border: 'none',
            }}
          >
            Save Template
          </button>
        </div>
    </ModalFrame>
  );
}


