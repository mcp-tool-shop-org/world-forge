// TemplateManager.tsx — unified template browser (genres + samples + user templates)

import { useState, useEffect, useCallback, useRef } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useTemplateStore, type UserTemplate } from '../store/template-store.js';
import { GENRE_TEMPLATES, SAMPLE_WORLDS, createProjectFromWizard } from '../templates/registry.js';
import {
  useKitStore,
  filterKitsByMode,
  buildExportBundleForKit,
  mergeKitSpeedPanelPresetsIfEnabled,
  StoragePersistError,
} from '../kits/index.js';
import { useSpeedPanelPins } from '../store/speed-panel-store.js';
import { pushToast } from '../ui/Toast.js';
import type { StarterKit } from '../kits/index.js';
import type { WorldProject, AuthoringMode } from '@world-forge/schema';
import { AUTHORING_MODES } from '@world-forge/schema';
import { MODE_PROFILES } from '../mode-profiles.js';
import { downloadJsonSync } from './export-handlers.js';
import { EditKitModal } from './EditKitModal.js';
import { ImportKitModal } from './ImportKitModal.js';
import { confirmDiscardIfDirty } from '../modal-guards.js';
import { activeTabBg as ACTIVE_TAB_BG } from '../ui/styles.js';
import { ModalFrame } from '../ui/ModalFrame.js';
import { buttonBase, badgePill, modalFooter } from '../ui/styles.js';
import { EmptyState } from './shared.js';
import { useModalStore } from '../store/modal-store.js';
import {
  consumePendingTemplateManagerTab,
  requestTemplateManagerTab,
  type TemplateManagerTab,
} from './template-manager-tab.js';

export { requestTemplateManagerTab };

interface Props { onClose: () => void; initialTab?: Tab }

type Tab = TemplateManagerTab;

export function countContent(p: WorldProject) {
  return {
    zones: p.zones.length,
    entities: p.entityPlacements.length,
    dialogues: p.dialogues.length,
    trees: p.progressionTrees.length,
    items: p.itemPlacements.length,
  };
}

/** Create a new project from a StarterKit (deep clone + new ID). */
export function createProjectFromKit(kit: StarterKit, projectName?: string): WorldProject {
  const copy: WorldProject = structuredClone(kit.project);
  copy.id = `project-${Date.now()}`;
  copy.name = projectName || kit.name;
  return copy;
}

export function TemplateManager({ onClose, initialTab }: Props) {
  const loadProject = useProjectStore((s) => s.loadProject);
  const dirty = useProjectStore((s) => s.dirty);
  const resetChecklist = useEditorStore((s) => s.resetChecklist);
  const setActiveKitId = useEditorStore((s) => s.setActiveKitId);
  const { templates, loadTemplates, duplicateTemplate, deleteTemplate } = useTemplateStore();
  const { kits, loadKits, duplicateKit: duplicateKitAction, deleteKit: deleteKitAction } = useKitStore();

  const [tab, setTab] = useState<Tab>(() => {
    const next = consumePendingTemplateManagerTab() ?? initialTab ?? 'genres';
    return next;
  });

  // Wizard state (genres tab)
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<AuthoringMode>('dungeon');
  const [genre, setGenre] = useState('blank');
  const [includePlayer, setIncludePlayer] = useState(false);
  const [includeBuildCatalog, setIncludeBuildCatalog] = useState(false);
  const [includeProgressionTree, setIncludeProgressionTree] = useState(false);
  const [includeDialogue, setIncludeDialogue] = useState(false);
  const [includeSampleNPCs, setIncludeSampleNPCs] = useState(false);

  // Template management state
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmDeleteKit, setConfirmDeleteKit] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<AuthoringMode | undefined>(undefined);
  const [editingKit, setEditingKit] = useState<StarterKit | null>(null);
  const [showImportKit, setShowImportKit] = useState(false);
  const [exportIncludeSpeedPanel, setExportIncludeSpeedPanel] = useState(false);
  const [applyKitPresetsById, setApplyKitPresetsById] = useState<Record<string, boolean>>({});
  // F-c28f6fa5: keep the kit-export object URL; revoke on unmount / replace only.
  const [kitFallback, setKitFallback] = useState<{ href: string; filename: string } | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const result = loadTemplates();
    if (result?.reset) {
      pushToast('Saved templates could not be read and were reset.', 'warning', 4000);
    }
  }, [loadTemplates]);
  useEffect(() => {
    const result = loadKits();
    if (result?.reset) {
      pushToast('Saved kits could not be read and were reset.', 'warning', 4000);
    }
  }, [loadKits]);
  useEffect(() => {
    return () => {
      if (kitFallback?.href) {
        try { URL.revokeObjectURL(kitFallback.href); } catch { /* ignore */ }
      }
    };
  }, [kitFallback]);

  // Samples mode filter
  const [sampleModeFilter, setSampleModeFilter] = useState<AuthoringMode | undefined>(undefined);

  const selectGenre = (id: string) => {
    setGenre(id);
    const isTemplate = id !== 'blank';
    setIncludePlayer(isTemplate);
    setIncludeBuildCatalog(isTemplate);
    setIncludeProgressionTree(isTemplate);
    setIncludeDialogue(isTemplate);
    setIncludeSampleNPCs(isTemplate);
    // Auto-default mode from genre template
    const template = GENRE_TEMPLATES.find((t) => t.id === id);
    if (template?.mode) setMode(template.mode);
  };

  const handleCreate = useCallback(() => {
    if (!confirmDiscardIfDirty(dirty)) return;
    const project = createProjectFromWizard({
      name: name || 'Untitled World',
      genre,
      mode,
      includePlayer,
      includeBuildCatalog,
      includeProgressionTree,
      includeDialogue,
      includeSampleNPCs,
    });
    loadProject(project);
    resetChecklist();
    onClose();
  }, [dirty, name, genre, mode, includePlayer, includeBuildCatalog, includeProgressionTree, includeDialogue, includeSampleNPCs, loadProject, resetChecklist, onClose]);

  const handleOpenKit = useCallback((kit: StarterKit) => {
    if (!confirmDiscardIfDirty(dirty)) return;
    const project = createProjectFromKit(kit, name || undefined);
    loadProject(project);
    resetChecklist();
    setActiveKitId(kit.id);
    const notice = mergeKitSpeedPanelPresetsIfEnabled(
      kit,
      applyKitPresetsById[kit.id] ?? true,
      (p, kName) => useSpeedPanelPins.getState().mergeKitPresets(p, kName),
    );
    if (notice) pushToast(notice.message, notice.level, notice.level === 'warning' ? 4000 : 3500);
    onClose();
  }, [dirty, name, loadProject, resetChecklist, setActiveKitId, applyKitPresetsById, onClose]);

  const handleOpenSample = useCallback((project: WorldProject) => {
    if (!confirmDiscardIfDirty(dirty)) return;
    const copy: WorldProject = structuredClone(project);
    copy.id = `sample-${Date.now()}`;
    loadProject(copy);
    resetChecklist();
    onClose();
  }, [dirty, loadProject, resetChecklist, onClose]);

  const handleOpenTemplate = useCallback((template: UserTemplate) => {
    if (!confirmDiscardIfDirty(dirty)) return;
    const copy: WorldProject = structuredClone(template.project);
    copy.id = `from-template-${Date.now()}`;
    copy.name = `${template.name} Project`;
    loadProject(copy);
    resetChecklist();
    onClose();
  }, [dirty, loadProject, resetChecklist, onClose]);

  const handleDuplicate = useCallback((id: string) => {
    try {
      duplicateTemplate(id);
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not duplicate template — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not duplicate template.');
      pushToast(msg, 'error', 4000);
    }
  }, [duplicateTemplate]);

  const handleDelete = useCallback((id: string) => {
    if (confirmDelete === id) {
      try {
        deleteTemplate(id);
      } catch (err) {
        const msg = err instanceof StoragePersistError
          ? 'Could not delete template — browser storage is full or blocked.'
          : (err instanceof Error ? err.message : 'Could not delete template.');
        pushToast(msg, 'error', 4000);
      } finally {
        setConfirmDelete(null);
      }
    } else {
      setConfirmDelete(id);
    }
  }, [confirmDelete, deleteTemplate]);

  const handleDuplicateKit = useCallback((id: string) => {
    try {
      duplicateKitAction(id);
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not duplicate kit — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not duplicate kit.');
      pushToast(msg, 'error', 4000);
    }
  }, [duplicateKitAction]);

  const handleExportKit = useCallback((kit: StarterKit) => {
    if (kitFallback?.href) {
      try { URL.revokeObjectURL(kitFallback.href); } catch { /* ignore */ }
    }
    const { pinnedIds, macros } = useSpeedPanelPins.getState();
    const { filename, bundle } = buildExportBundleForKit(kit, {
      includeSpeedPanel: exportIncludeSpeedPanel,
      currentPresets: { pins: pinnedIds, macros },
    });
    const url = downloadJsonSync(filename, bundle);
    if (url) setKitFallback({ href: url, filename });
  }, [kitFallback, exportIncludeSpeedPanel]);

  const handleDeleteKit = useCallback((id: string) => {
    if (confirmDeleteKit === id) {
      try {
        deleteKitAction(id);
        setConfirmDeleteKit(null);
      } catch (err) {
        const msg = err instanceof StoragePersistError
          ? 'Could not delete kit — browser storage is full or blocked.'
          : (err instanceof Error ? err.message : 'Could not delete kit.');
        pushToast(msg, 'error', 4000);
      }
    } else {
      setConfirmDeleteKit(id);
    }
  }, [confirmDeleteKit, deleteKitAction]);

  return (
    <>
    <ModalFrame title="New Project" width={520} onClose={onClose}>

        {/* Tab bar */}
        <div
          role="tablist"
          aria-label="New project sources"
          style={{ display: 'flex', flexWrap: 'wrap', gap: 0, borderBottom: '1px solid var(--wf-border-default)', marginBottom: 16 }}
        >
          {(['genres', 'starters', 'samples', 'templates'] as Tab[]).map((t, i, arr) => {
            const labels: Record<Tab, string> = {
              genres: 'Genres',
              starters: 'Starter Kits',
              samples: 'Samples',
              templates: `My Templates (${templates.length})`,
            };
            const active = tab === t;
            return (
              <button
                key={t}
                ref={(el) => { tabRefs.current[t] = el; }}
                id={`wf-tm-tab-${t}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="wf-tm-tabpanel"
                tabIndex={active ? 0 : -1}
                onClick={() => { setTab(t); setStep(1); }}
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
                    setTab(nextTab);
                    setStep(1);
                    tabRefs.current[nextTab]?.focus();
                  }
                }}
                style={{
                  background: 'none', border: 'none', borderBottom: active ? '2px solid var(--wf-accent)' : '2px solid transparent',
                  color: active ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)', padding: '8px 14px', cursor: 'pointer', fontSize: 12,
                }}
              >
                {labels[t]}
              </button>
            );
          })}
        </div>

        <div id="wf-tm-tabpanel" role="tabpanel" aria-labelledby={`wf-tm-tab-${tab}`}>
        {/* Genres tab */}
        {tab === 'genres' && step === 1 && (
          <>
            <label style={labelStyle} htmlFor="wf-tm-genre-name">Project Name</label>
            <input
              id="wf-tm-genre-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. My First World"
              style={inputStyle}
              autoFocus
            />

            <div style={{ ...labelStyle, marginTop: 12 }}>Scale</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 12 }}>
              {AUTHORING_MODES.map((m) => {
                const p = MODE_PROFILES[m];
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    style={{
                      background: mode === m ? 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))' : 'var(--wf-bg-app)',
                      border: mode === m ? '2px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
                      borderRadius: 4, padding: '4px 8px', cursor: 'pointer', color: 'var(--wf-text-primary)',
                      fontSize: 11, display: 'flex', alignItems: 'center', gap: 4,
                    }}
                    title={p.description}
                  >
                    <span style={{ fontSize: 13 }}>{p.icon}</span>
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 10, color: 'var(--wf-accent-text)', marginBottom: 12, fontStyle: 'italic' }}>
              {MODE_PROFILES[mode].icon} {MODE_PROFILES[mode].description}
            </div>

            <div style={{ ...labelStyle }}>Template</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                type="button"
                onClick={() => selectGenre('blank')}
                style={genre === 'blank' ? selectedCardBtnStyle : cardBtnStyle}
              >
                <div style={{ fontSize: 18 }}>{'\u2B1C'}</div>
                <div style={{ fontSize: 12, fontWeight: 'bold' }}>Blank</div>
                <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Empty canvas</div>
              </button>
              {GENRE_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectGenre(t.id)}
                  style={genre === t.id ? selectedCardBtnStyle : cardBtnStyle}
                >
                  <div style={{ fontSize: 18 }}>{t.icon}</div>
                  <div style={{ fontSize: 12, fontWeight: 'bold' }}>{t.name}</div>
                  <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>{t.description}</div>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'genres' && step === 2 && (
          <>
            <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', marginBottom: 8 }}>
              Template: <strong>{genre === 'blank' ? 'Blank' : GENRE_TEMPLATES.find((t) => t.id === genre)?.name}</strong>
            </div>
            <div style={labelStyle}>Include in project:</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <CheckItem label="Player template" checked={includePlayer} onChange={setIncludePlayer} hint="Starting stats, inventory, spawn" />
              <CheckItem label="Build catalog" checked={includeBuildCatalog} onChange={setIncludeBuildCatalog} hint="Archetypes, backgrounds, traits" />
              <CheckItem label="Progression tree" checked={includeProgressionTree} onChange={setIncludeProgressionTree} hint="Skills and abilities" />
              <CheckItem label="Starter dialogue" checked={includeDialogue} onChange={setIncludeDialogue} hint="NPC conversation example" />
              <CheckItem label="Sample NPCs" checked={includeSampleNPCs} onChange={setIncludeSampleNPCs} hint="Pre-placed entities and items" />
            </div>
          </>
        )}

        {/* Starter Kits tab */}
        {tab === 'starters' && (
          <>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 12 }}>
              Browse starter kits to begin a new project. Built-in kits ship with World Forge; custom kits are ones you&apos;ve saved.
            </div>
            <label style={labelStyle} htmlFor="wf-tm-kit-name">Project Name</label>
            <input
              id="wf-tm-kit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Leave blank to use kit name"
              style={{ ...inputStyle, marginBottom: 12 }}
            />
            <div style={{ display: 'flex', gap: 4, marginBottom: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setFilterMode(undefined)}
                style={{
                  background: filterMode === undefined ? 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))' : 'var(--wf-bg-app)',
                  border: filterMode === undefined ? '2px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
                  borderRadius: 4, padding: '2px 8px', cursor: 'pointer',
                  color: filterMode === undefined ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)', fontSize: 10,
                }}
              >
                All
              </button>
              {AUTHORING_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilterMode(m)}
                  style={{
                    background: filterMode === m ? 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))' : 'var(--wf-bg-app)',
                    border: filterMode === m ? '2px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
                    borderRadius: 4, padding: '2px 8px', cursor: 'pointer',
                    color: filterMode === m ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)', fontSize: 10,
                  }}
                >
                  {MODE_PROFILES[m].icon} {MODE_PROFILES[m].label}
                </button>
              ))}
            </div>
            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setShowImportKit(true)} style={smallBtnStyle}>Import Kit</button>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--wf-text-muted)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  data-testid="wf-kit-export-include-speed-panel"
                  checked={exportIncludeSpeedPanel}
                  onChange={(e) => setExportIncludeSpeedPanel(e.target.checked)}
                />
                Include Speed Panel pins &amp; macros on export
              </label>
              {kitFallback && (
                <a
                  href={kitFallback.href}
                  download={kitFallback.filename}
                  data-testid="wf-kit-export-fallback-link"
                  style={{ fontSize: 11, color: 'var(--wf-accent-text)', marginLeft: 8, textDecoration: 'underline' }}
                >
                  If nothing appears, click here
                </a>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filterKitsByMode(kits, filterMode).length === 0 && (
                <EmptyState
                  title="No starter kits"
                  description={filterMode
                    ? 'No kits match this mode. Clear the filter or import a kit.'
                    : 'Import a kit or save one from the current project.'}
                  icon={'\u25A8'}
                  actions={[{ label: 'Import Kit', onClick: () => setShowImportKit(true) }]}
                />
              )}
              {filterKitsByMode(kits, filterMode).map((kit) => {
                const c = countContent(kit.project);
                const presetCount = kit.presetRefs.region.length + kit.presetRefs.encounter.length;
                return (
                  <div key={kit.id} style={sampleCardStyle}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 16 }}>{kit.icon}</span>
                      <span style={{ fontSize: 14, fontWeight: 'bold', color: 'var(--wf-text-primary)' }}>{kit.name}</span>
                      {kit.builtIn && <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }} title="Built-in kit">{'\uD83D\uDD12'}</span>}
                      {!kit.builtIn && kit.source === 'imported' && (
                        <span style={importedBadgeStyle} title="Imported kit">imported</span>
                      )}
                      {!kit.builtIn && kit.source !== 'imported' && (
                        <span style={customBadgeStyle} title="Custom kit">custom</span>
                      )}
                      {kit.modes.map((m) => (
                        <span key={m} style={{ fontSize: 9, padding: '1px 6px', borderRadius: 8, background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)' }}>
                          {MODE_PROFILES[m].icon} {MODE_PROFILES[m].label}
                        </span>
                      ))}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>{kit.description}</div>
                    {kit.tags.length > 0 && (
                      <div style={{ display: 'flex', gap: 4, marginBottom: 4, flexWrap: 'wrap' }}>
                        {kit.tags.map((tag) => (
                          <span key={tag} style={badgePill}>{tag}</span>
                        ))}
                      </div>
                    )}
                    <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
                      {c.zones} zones &middot; {c.entities} entities &middot; {c.dialogues} dialogues &middot; {c.trees} trees &middot; {c.items} items
                      {presetCount > 0 && <> &middot; {presetCount} presets</>}
                    </div>
                    {kit.speedPanelPresets && (kit.speedPanelPresets.pins.length > 0 || kit.speedPanelPresets.macros.length > 0) && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: 'var(--wf-text-secondary)', marginBottom: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          data-testid={`wf-kit-apply-speed-panel-${kit.id}`}
                          checked={applyKitPresetsById[kit.id] ?? true}
                          onChange={(e) => setApplyKitPresetsById((prev) => ({ ...prev, [kit.id]: e.target.checked }))}
                        />
                        Add Speed Panel pins ({kit.speedPanelPresets.pins.length}) &amp; macros ({kit.speedPanelPresets.macros.length}) without overwriting existing
                      </label>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" onClick={() => handleOpenKit(kit)} style={openBtnStyle}>Start Project</button>
                      <button type="button" onClick={() => handleDuplicateKit(kit.id)} style={smallBtnStyle}>Duplicate</button>
                      <button type="button" onClick={() => handleExportKit(kit)} style={smallBtnStyle} title="Export as .wfkit.json">Export</button>
                      {!kit.builtIn && (
                        <>
                          <button type="button" onClick={() => setEditingKit(kit)} style={smallBtnStyle}>Edit</button>
                          <button
                            type="button"
                            onClick={() => handleDeleteKit(kit.id)}
                            style={{ ...smallBtnStyle, color: confirmDeleteKit === kit.id ? 'var(--wf-danger-text)' : 'var(--wf-text-muted)' }}
                          >
                            {confirmDeleteKit === kit.id ? 'Confirm?' : 'Delete'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Samples tab */}
        {tab === 'samples' && (
          <>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
              Open a sample to explore, learn from, or build on. Each opens as an editable copy.
            </div>
            {/* Mode filter pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 12 }}>
              <button
                type="button"
                onClick={() => setSampleModeFilter(undefined)}
                style={{
                  fontSize: 10, padding: '3px 8px', cursor: 'pointer', borderRadius: 3,
                  background: sampleModeFilter === undefined ? 'var(--wf-accent)' : 'var(--wf-bg-control)',
                  color: sampleModeFilter === undefined ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)',
                  border: '1px solid var(--wf-border-default)',
                }}
              >All</button>
              {AUTHORING_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSampleModeFilter(sampleModeFilter === m ? undefined : m)}
                  style={{
                    fontSize: 10, padding: '3px 8px', cursor: 'pointer', borderRadius: 3,
                    background: sampleModeFilter === m ? 'var(--wf-accent)' : 'var(--wf-bg-control)',
                    color: sampleModeFilter === m ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)',
                    border: '1px solid var(--wf-border-default)',
                  }}
                >{MODE_PROFILES[m].icon} {MODE_PROFILES[m].label}</button>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {SAMPLE_WORLDS.filter((s) => !sampleModeFilter || s.mode === sampleModeFilter).map((sample) => {
                const c = countContent(sample.project);
                return (
                  <div key={sample.id} style={sampleCardStyle}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 14, fontWeight: 'bold', color: 'var(--wf-text-primary)' }}>{sample.name}</span>
                      <span style={{ fontSize: 9, padding: '1px 6px', borderRadius: 8, fontWeight: 'bold', ...badgeColors[sample.complexity] }}>
                        {sample.complexity}
                      </span>
                      {sample.mode && (
                        <span style={{ fontSize: 9, padding: '1px 6px', borderRadius: 8, background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)' }}>
                          {MODE_PROFILES[sample.mode].icon} {MODE_PROFILES[sample.mode].label}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6 }}>{sample.description}</div>
                    <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
                      {c.zones} zones &middot; {c.entities} entities &middot; {c.dialogues} dialogues &middot; {c.trees} trees &middot; {c.items} items
                    </div>
                    <button type="button" onClick={() => handleOpenSample(sample.project)} style={openBtnStyle}>Open as Copy</button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* My Templates tab */}
        {tab === 'templates' && (
          <>
            {templates.length === 0 ? (
              <EmptyState
                title="No templates yet"
                description="Save your current project as a template to see it here."
                icon={'\u25A2'}
                actions={[{
                  label: 'Save as Template',
                  onClick: () => { onClose(); useModalStore.getState().openModal('save-template'); },
                }]}
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {templates.map((t) => {
                  const c = countContent(t.project);
                  return (
                    <div key={t.id} style={sampleCardStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontSize: 16 }}>{t.icon}</span>
                        <span style={{ fontSize: 14, fontWeight: 'bold', color: 'var(--wf-text-primary)' }}>{t.name}</span>
                        <span style={{ fontSize: 9, padding: '1px 6px', borderRadius: 8, fontWeight: 'bold', background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)', border: '1px solid var(--wf-border-default)' }}>
                          {t.genre}
                        </span>
                      </div>
                      {t.description && <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6 }}>{t.description}</div>}
                      <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
                        {c.zones} zones &middot; {c.entities} entities &middot; {c.dialogues} dialogues &middot; {c.items} items
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => handleOpenTemplate(t)} style={openBtnStyle}>Open</button>
                        <button type="button" onClick={() => handleDuplicate(t.id)} style={smallBtnStyle}>Duplicate</button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t.id)}
                          style={{ ...smallBtnStyle, color: confirmDelete === t.id ? 'var(--wf-danger-text)' : 'var(--wf-text-muted)' }}
                        >
                          {confirmDelete === t.id ? 'Confirm?' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        </div>

        {/* Footer */}
        <div style={modalFooter}>
          {tab === 'genres' && step === 2 && (
            <button type="button" onClick={() => setStep(1)} style={buttonBase}>Back</button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" onClick={onClose} style={buttonBase}>Cancel</button>
          {tab === 'genres' && step === 1 && (
            <button type="button" onClick={() => setStep(2)} style={{ ...buttonBase, background: 'var(--wf-success)', color: 'var(--wf-on-success)' }}>Next</button>
          )}
          {tab === 'genres' && step === 2 && (
            <button type="button" onClick={handleCreate} style={{ ...buttonBase, background: 'var(--wf-success)', color: 'var(--wf-on-success)' }}>Create</button>
          )}
        </div>
    </ModalFrame>
    {editingKit && <EditKitModal kit={editingKit} onClose={() => setEditingKit(null)} />}
    {showImportKit && <ImportKitModal onClose={() => { setShowImportKit(false); loadKits(); }} />}
    </>
  );
}

function CheckItem({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--wf-text-primary)', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginLeft: 6 }}>{hint}</span>
      </span>
    </label>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '6px 8px', fontSize: 13, borderRadius: 4,
  background: 'var(--wf-bg-app)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)',
  boxSizing: 'border-box',
};

const cardBtnStyle: React.CSSProperties = {
  background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 6,
  padding: '8px 6px', cursor: 'pointer', textAlign: 'center', color: 'var(--wf-text-primary)',
};

const selectedCardBtnStyle: React.CSSProperties = {
  ...cardBtnStyle,
  border: '2px solid var(--wf-accent)', background: 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))',
};

const sampleCardStyle: React.CSSProperties = {
  background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 6, padding: 12,
};

const badgeColors: Record<string, React.CSSProperties> = {
  minimal: { background: 'color-mix(in srgb, var(--wf-success) 18%, var(--wf-bg-panel))', color: 'var(--wf-success-text)', border: '1px solid var(--wf-success)' },
  intermediate: { background: 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))', color: 'var(--wf-accent-text)', border: `1px solid ${ACTIVE_TAB_BG}` },
  rich: { background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))', color: 'var(--wf-warning-text)', border: '1px solid var(--wf-warning)' },
};

const openBtnStyle: React.CSSProperties = {
  background: 'var(--wf-success)', color: 'var(--wf-on-success)', border: 'none', borderRadius: 4,
  padding: '5px 12px', cursor: 'pointer', fontSize: 11, fontWeight: 'bold',
};

const smallBtnStyle: React.CSSProperties = {
  background: 'none', color: 'var(--wf-text-muted)', border: '1px solid var(--wf-border-default)', borderRadius: 4,
  padding: '4px 10px', cursor: 'pointer', fontSize: 10,
};



const importedBadgeStyle: React.CSSProperties = {
  fontSize: 9, padding: '1px 6px', borderRadius: 4,
  background: 'color-mix(in srgb, var(--wf-accent) 18%, var(--wf-bg-panel))', color: 'var(--wf-accent-text)', border: `1px solid ${ACTIVE_TAB_BG}`,
};

const customBadgeStyle: React.CSSProperties = {
  fontSize: 9, padding: '1px 6px', borderRadius: 4,
  background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)', border: '1px solid var(--wf-border-default)',
};
