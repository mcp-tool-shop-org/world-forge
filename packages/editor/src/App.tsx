// App.tsx — editor layout shell

import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  useProjectStore,
  getLastAutoSaveError, clearLastAutoSaveError, getAutoSaveHealth,
  getAutoSaveHistory, restoreAutoSaveHistorySlot,
  getCrossTabConflict, clearCrossTabConflict, takeOverAutoSaveInThisTab,
  subscribeAutoSaveState,
  attemptCrashRecovery,
  startAutoSave, stopAutoSave,
  flushAutoSaveIfDirty,
  AUTOSAVE_SAVE_HINT,
} from './store/project-store.js';
import { saveProjectFile, defaultDownloadViaAnchor } from './save-project.js';
import {
  resetFileInput,
  validateJsonUploadFile,
  classifyUploadedJsonEnvelope,
  getLoadEnvelopeGuidanceError,
  readRawAutoSaveForRescue,
} from './file-load.js';
import { ScopedErrorBoundary } from './ErrorBoundary.js';
import { validateProject } from '@world-forge/schema';
import { prepareProjectImport } from './projects/index.js';
import { useEditorStore, getSelectedZoneId, getSelectionCount, reconcileRightTab, type EditorTool, type RightTab } from './store/editor-store.js';
import { useShallow } from './store/use-shallow.js';
import { clearCssVarCache } from './ui/css-var.js';
import { notifySpeedPanelLoadWarnings } from './store/speed-panel-store.js';
import { ToastHost, pushToast } from './ui/Toast.js';
import { useModalStore } from './store/modal-store.js';
import { ToolPalette, TOOL_PALETTE_TOOLS } from './panels/ToolPalette.js';
import { TilePalette } from './panels/TilePalette.js';
import { PropPalette } from './panels/PropPalette.js';
import { ZoneProperties } from './panels/ZoneProperties.js';
import { EconomyPanel } from './panels/EconomyPanel.js';
import { TownStructuresPanel } from './panels/TownStructuresPanel.js';
import { ItemProperties } from './panels/ItemProperties.js';
import { ExtendedSelectionInspector } from './panels/ExtendedSelectionInspector.js';
import { StrataPanel } from './panels/StrataPanel.js';
import { HazardLibraryPanel } from './panels/HazardLibraryPanel.js';
import { DistrictPanel } from './panels/DistrictPanel.js';
import { EntityProperties } from './panels/EntityProperties.js';
import { SelectionActionsPanel } from './panels/SelectionActionsPanel.js';
import { ConnectionProperties } from './panels/ConnectionProperties.js';
import { EncounterProperties } from './panels/EncounterProperties.js';
import { LandmarkProperties } from './LandmarkProperties.js';
import { SpawnProperties } from './SpawnProperties.js';
import { ValidationPanel, useIssueCount } from './panels/ValidationPanel.js';
import { PlayerTemplatePanel } from './panels/PlayerTemplatePanel.js';
import { BuildCatalogPanel } from './panels/BuildCatalogPanel.js';
import { ProgressionPanel } from './panels/ProgressionPanel.js';
import { DialoguePanel } from './panels/DialoguePanel.js';
import { ChecklistPanel } from './panels/ChecklistPanel.js';
import { ImportSummaryPanel } from './panels/ImportSummaryPanel.js';
import { DiffPanel } from './panels/DiffPanel.js';
import { AssetPanel } from './panels/AssetPanel.js';
import { ObjectListPanel } from './panels/ObjectListPanel.js';
import { PresetBrowser } from './panels/PresetBrowser.js';
import { SpeedPanel } from './panels/SpeedPanel.js';
import { DependencyPanel, useDependencyCount } from './panels/DependencyPanel.js';
import { ReviewPanel } from './panels/ReviewPanel.js';
import { ModalLayer } from './panels/ModalLayer.js';
import { requestTemplateManagerTab } from './panels/template-manager-tab.js';
import { Canvas } from './Canvas.js';
import { getModeProfile } from './mode-profiles.js';
import { confirmDiscardIfDirty } from './modal-guards.js';
import { safePersistLocalStorage } from './storage-safety.js';
import { buttonBase, buttonPrimary, toolbarRow } from './ui/styles.js';
import { SAMPLE_WORLDS } from './templates/samples.js';
import { hasNonEmptyStorageSlot, resolveZeroInstallBootAction } from './boot-sample.js';

const MARK_SRC = (() => {
  const baseUrl = import.meta.env?.BASE_URL;
  return baseUrl ? `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}mark.svg` : './mark.svg';
})();

const RIGHT_TAB_SURFACE_LABELS: Record<RightTab, string> = {
  map: 'Map',
  player: 'Player',
  builds: 'Builds',
  trees: 'Trees',
  dialogue: 'Dialogue',
  objects: 'Objects',
  presets: 'Presets',
  assets: 'Assets',
  issues: 'Issues',
  deps: 'Dependencies',
  review: 'Review',
  guide: 'Guide',
  'import-summary': 'Import Summary',
  diff: 'Diff',
};

/** F-f2433ae8: map raw EditorTool enum slug to human Tool Palette label for the status bar. */
export function formatActiveToolLabel(tool: EditorTool): string {
  return TOOL_PALETTE_TOOLS.find((t) => t.id === tool)?.label ?? tool;
}

/** F-f2433ae8: map raw RightTab id to human-readable panel surface name for ScopedErrorBoundary. */
export function formatRightTabSurfaceName(tab: RightTab): string {
  return `${RIGHT_TAB_SURFACE_LABELS[tab] ?? tab} panel`;
}

/** FT-030: persisted theme, else prefers-color-scheme, else dark. */
export function getInitialTheme(): 'dark' | 'light' {
  try {
    const stored = localStorage.getItem('wf-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch { /* ignore */ }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    } catch { /* ignore */ }
  }
  return 'dark';
}

function StatusBarZoom() {
  const zoomPct = useEditorStore((s) => Math.round(s.viewport.zoom * 100));
  return <span style={{ flexShrink: 0 }}>Zoom: {zoomPct}%</span>;
}

export function App() {
  const { project, dirty, revision, loadProject, markClean, undo, redo, getUndoCount, getRedoCount, getUndoLabel, getRedoLabel } = useProjectStore(useShallow((s) => ({
    project: s.project,
    dirty: s.dirty,
    revision: s.revision,
    loadProject: s.loadProject,
    markClean: s.markClean,
    undo: s.undo,
    redo: s.redo,
    getUndoCount: s.getUndoCount,
    getRedoCount: s.getRedoCount,
    getUndoLabel: s.getUndoLabel,
    getRedoLabel: s.getRedoLabel,
  })));
  const {
    activeTool, setTool, selection, selectedConnection, clearSelection,
    leftCollapsed, setLeftCollapsed,
    rightTab: rawRightTab, setRightTab, rightCollapsed, setRightCollapsed,
    checklistDismissed, showSpeedPanel, showMinimap,
  } = useEditorStore(useShallow((s) => ({
    activeTool: s.activeTool,
    setTool: s.setTool,
    selection: s.selection,
    selectedConnection: s.selectedConnection,
    clearSelection: s.clearSelection,
    leftCollapsed: s.leftCollapsed,
    setLeftCollapsed: s.setLeftCollapsed,
    rightTab: s.rightTab,
    setRightTab: s.setRightTab,
    rightCollapsed: s.rightCollapsed,
    setRightCollapsed: s.setRightCollapsed,
    checklistDismissed: s.checklistDismissed,
    showSpeedPanel: s.showSpeedPanel,
    showMinimap: s.showMinimap,
  })));
  const selectedZoneId = getSelectedZoneId(selection);
  const selectionCount = getSelectionCount(selection);
  const importFidelity = useEditorStore((s) => s.importFidelity);
  const importSnapshot = useEditorStore((s) => s.importSnapshot);
  const showSearch = useEditorStore((s) => s.showSearch);
  const storageWarning = useEditorStore((s) => s.storageWarning);
  const clearStorageWarning = useEditorStore((s) => s.clearStorageWarning);
  const openModal = useModalStore((s) => s.openModal);
  const activeModal = useModalStore((s) => s.activeModal);
  const closeModal = useModalStore((s) => s.closeModal);
  const [fileError, setFileError] = useState<string | null>(null);
  const [recoveryRescueAvailable, setRecoveryRescueAvailable] = useState(false);
  const [fileLoading, setFileLoading] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const savingRef = useRef(false);
  const saveMenuToggleRef = useRef<HTMLButtonElement>(null);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const saveMenuFocusEdgeRef = useRef<'first' | 'last'>('first');
  const fileInput = useRef<HTMLInputElement>(null);
  const activeReaderRef = useRef<FileReader | null>(null);
  const issueCount = useIssueCount();
  const depsCount = useDependencyCount();

  // FT-030: Theme toggle state
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  useEffect(() => {
    document.body.classList.toggle('light', theme === 'light');
    document.body.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    clearCssVarCache();
    safePersistLocalStorage('wf-theme', theme, {
      contextLabel: 'theme preference',
      warnOnceKey: 'wf-theme',
      onWarning: (msg) => useEditorStore.getState().setStorageWarning(msg),
    });
  }, [theme]);

  // FT-022: Validation toast when issues are resolved — F-2fc5e0ad: one live region.
  const prevIssueCount = useRef(issueCount);
  useEffect(() => {
    if (prevIssueCount.current > 0 && issueCount < prevIssueCount.current) {
      pushToast('Issue resolved \u2713', 'success', 2000);
    }
    prevIssueCount.current = issueCount;
  }, [issueCount]);

  // FT-001: Start auto-save timer on mount; check for crash recovery.
  // Recovery is an unsaved restore, not a clean file load: the store keeps
  // dirty=true and retains both autosave slots. Malformed raw data follows the
  // same needs-rescue path as a rejected project, so the banner stays visible.
  useEffect(() => {
    const outcome = attemptCrashRecovery();
    if (outcome.attempted) {
      if (outcome.loaded) {
        pushToast('Recovered unsaved project from last session', 'success', 4000);
      } else {
        setRecoveryRescueAvailable(true);
        pushToast(
          'Could not recover the last session — raw autosave was preserved in localStorage["wf-autosave"]. Download it from the banner above before New, Load, or Save clears it.',
          'error', 8000,
        );
      }
    } else {
      const bootAction = resolveZeroInstallBootAction({
        search: typeof window !== 'undefined' ? window.location?.search ?? '' : '',
        crashOutcome: outcome,
        hasAutoSaveSlot: hasNonEmptyStorageSlot('wf-autosave'),
        hasAutoSaveHistory: hasNonEmptyStorageSlot('wf-autosave-history'),
      });
      if (bootAction.kind === 'load-sample') {
        if (loadProject(bootAction.project)) {
          useEditorStore.getState().resetChecklist();
          pushToast(`Loaded sample "${bootAction.project.name}"`, 'info', 3000);
        }
      } else if (bootAction.kind === 'load-kit') {
        if (loadProject(bootAction.project)) {
          const ed = useEditorStore.getState();
          ed.resetChecklist();
          ed.setActiveKitId(bootAction.kitId);
          pushToast(`Loaded starter kit "${bootAction.kit.name}"`, 'info', 3000);
        }
      }
    }
    notifySpeedPanelLoadWarnings(pushToast);
    startAutoSave();
    return () => {
      flushAutoSaveIfDirty();
      stopAutoSave();
      if (activeReaderRef.current) {
        try { activeReaderRef.current.abort(); } catch { /* ignore */ }
        activeReaderRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // FT-002: warn on unsaved changes before closing
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      // Legacy browsers need returnValue set
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // F-e6f1b71a: flush the crash-recovery slot on hide/quit. Timers freeze
  // when a mobile browser backgrounds; beforeunload is only a prompt.
  useEffect(() => {
    const onPageHide = () => { flushAutoSaveIfDirty(); };
    const onVisibility = () => { if (document.hidden) flushAutoSaveIfDirty(); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // F-2a538feb / F-c4dc0d85 / F-9bab7410: subscribe reactively to auto-save
  // error, health, cross-tab conflict, and history updates (no 3s polling).
  const [autoSaveErr, setAutoSaveErr] = useState<string | null>(() => getLastAutoSaveError());
  const [autoSaveHealth, setAutoSaveHealth] = useState(() => getAutoSaveHealth());
  const [crossTabConflict, setCrossTabConflict] = useState(() => getCrossTabConflict());
  const [autoSaveHistory, setAutoSaveHistory] = useState(() => getAutoSaveHistory());
  useEffect(() => {
    const sync = () => {
      setAutoSaveErr(getLastAutoSaveError());
      setAutoSaveHealth(getAutoSaveHealth());
      setCrossTabConflict(getCrossTabConflict());
      setAutoSaveHistory(getAutoSaveHistory());
    };
    sync();
    return subscribeAutoSaveState(sync);
  }, []);

  const losslessPct = importFidelity?.summary.losslessPercent;

  const tabs: { id: RightTab; label: string; badge?: string; badgeColor?: string; badgeFg?: string }[] = [
    { id: 'map', label: 'Map' },
    { id: 'player', label: 'Player' },
    { id: 'builds', label: 'Builds' },
    { id: 'trees', label: 'Trees' },
    { id: 'dialogue', label: 'Dialogue' },
    { id: 'objects', label: 'Objects' },
    { id: 'presets', label: 'Presets' },
    { id: 'assets', label: 'Assets', badge: (project.assets?.length ?? 0) > 0 ? `${project.assets!.length}` : undefined },
    { id: 'issues', label: 'Issues' },
    { id: 'deps', label: 'Deps', badge: depsCount > 0 ? `${depsCount}` : undefined, badgeColor: 'var(--wf-warning)', badgeFg: 'var(--wf-on-warning)' },
    { id: 'review', label: 'Review' },
    ...(!checklistDismissed ? [{ id: 'guide' as RightTab, label: 'Guide' }] : []),
    ...(importFidelity ? [{ id: 'import-summary' as RightTab, label: 'Import', badge: losslessPct != null ? `${losslessPct}%` : undefined, badgeColor: losslessPct === 100 ? 'var(--wf-success)' : 'var(--wf-warning)', badgeFg: losslessPct === 100 ? 'var(--wf-on-success)' : 'var(--wf-on-warning)' }] : []),
    ...(importSnapshot ? [{ id: 'diff' as RightTab, label: 'Diff' }] : []),
  ];

  // F-69488484: clamp active rightTab against the currently rendered tabs array
  // and reconcile store state so conditional tabs never strand the tablist.
  const tabIds = tabs.map((t) => t.id);
  const rightTab = reconcileRightTab(rawRightTab, tabIds);
  useEffect(() => {
    if (rightTab !== rawRightTab) {
      setRightTab(rightTab);
    }
  }, [rightTab, rawRightTab, setRightTab]);

  const handleLoad = useCallback(() => {
    if (!confirmDiscardIfDirty(dirty)) return;
    fileInput.current?.click();
  }, [dirty]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // F-5c713675: always clear so choosing the same .json again fires onChange
    // (success, parse error, and empty-file paths).
    resetFileInput(e.target);
    if (!file) return;
    // F-bafc18ff: abort any superseded FileReader so a stale larger file read
    // cannot resolve second and overwrite a newer project.
    if (activeReaderRef.current) {
      try { activeReaderRef.current.abort(); } catch { /* ignore */ }
      activeReaderRef.current = null;
    }
    setFileLoading(null);
    setFileError(null);
    const sizeErr = validateJsonUploadFile(file);
    if (sizeErr) {
      setFileError(sizeErr);
      pushToast(sizeErr, 'error', 5000);
      return;
    }
    setFileLoading(`Reading ${file.name}\u2026`);
    const reader = new FileReader();
    activeReaderRef.current = reader;
    const clearLoading = () => setFileLoading(null);
    reader.onloadstart = () => {
      if (activeReaderRef.current === reader) setFileLoading(`Reading ${file.name}\u2026`);
    };
    reader.onload = async () => {
      if (activeReaderRef.current !== reader) return;
      activeReaderRef.current = null;
      clearLoading();
      const raw = reader.result;
      try {
        const p = JSON.parse(raw as string);
        // F-2af64456: intercept non-WorldProject envelopes before loadProject()
        // so Starter Kits (.wfkit.json) and engine export packs never wipe the
        // active canvas + wf-autosave into an empty 0-zone project, while valid
        // .wfproject.json bundles unwrap cleanly with provenance.
        const envelopeKind = classifyUploadedJsonEnvelope(p, file.name);
        const envelopeGuidance = getLoadEnvelopeGuidanceError(envelopeKind);
        if (envelopeGuidance) {
          setFileError(envelopeGuidance);
          return;
        }
        if (envelopeKind === 'project-bundle') {
          const bundleRes = prepareProjectImport(p);
          if (!bundleRes.ok) {
            setFileError(`Cannot load project bundle: ${bundleRes.error} Click Import in the top bar for bundle diagnostics.`);
            return;
          }
          if (!bundleRes.isValid) {
            const firstErr = bundleRes.validationErrors[0] ?? 'schema validation failed';
            setFileError(
              `Project bundle has ${bundleRes.validationErrors.length} validation error${bundleRes.validationErrors.length === 1 ? '' : 's'} (${firstErr}). Click Import in the top bar to inspect all errors.`,
            );
            return;
          }
          const bundleLoaded = loadProject(bundleRes.project);
          if (!bundleLoaded) {
            setFileError('Failed to load project bundle.');
            return;
          }
          setRecoveryRescueAvailable(false);
          useEditorStore.getState().resetChecklist();
          const { buildFidelityReport } = await import('./panels/ai-rpg-loader.js');
          useEditorStore.getState().setImportFidelity(buildFidelityReport([]), 'project-bundle');
          useEditorStore.getState().setImportSnapshot(structuredClone(bundleRes.project));
          useEditorStore.getState().setProjectBundleSource('imported');
          pushToast(`Loaded project bundle "${bundleRes.bundle.name}".`, 'success', 3500);
          return;
        }
        // EU-010 / F-b7d3a887: loadProject() now structurally normalizes the
        // incoming project (backfilling every array/object field it expects)
        // and reports failure via its boolean return instead of throwing —
        // a rejected load leaves the current project untouched. The
        // try/catch stays as a defensive backstop for anything unexpected.
        try {
          const ok = loadProject(p);
          if (!ok) {
            setFileError('Failed to load project: the file does not look like a World Forge project (expected a JSON object with project fields).');
          } else {
            setRecoveryRescueAvailable(false);
            const validation = validateProject(useProjectStore.getState().project);
            if (!validation.valid) {
              pushToast(
                `Loaded with ${validation.errors.length} validation issue${validation.errors.length === 1 ? '' : 's'} — see the Issues tab.`,
                'warning', 5000,
              );
            }
          }
        } catch (loadErr) {
          setFileError(`Failed to load project: ${loadErr instanceof Error ? loadErr.message : String(loadErr)}`);
        }
      } catch (parseErr) {
        // EUB-001: log first 200 chars of file content for debugging
        console.warn('[WorldForge] JSON parse failed. File starts with:', typeof raw === 'string' ? raw.slice(0, 200) : '(non-string)');
        // EUB-010: log stack trace for debugging
        console.error('[WorldForge] Parse error:', parseErr);
        setFileError('Invalid project JSON — the file could not be parsed.');
      }
    };
    // EU-002: Handle FileReader error and abort events
    reader.onerror = () => {
      const supplanted = activeReaderRef.current !== reader;
      if (!supplanted) activeReaderRef.current = null;
      if (supplanted) return;
      // EUB-002: log full reader.error for debugging
      console.error('[WorldForge] FileReader error:', reader.error);
      clearLoading();
      setFileError(`Failed to read file: ${reader.error?.message ?? 'unknown error'}`);
    };
    reader.onabort = () => {
      const supplanted = activeReaderRef.current !== reader;
      if (!supplanted) {
        activeReaderRef.current = null;
        clearLoading();
        setFileError('File reading was aborted.');
      }
    };
    reader.readAsText(file);
  }, [loadProject]);

  const handleSave = useCallback(() => {
    // F-579225c9: ignore a second click while a picker/download is in flight.
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    // Only a confirmed write of this exact revision may clear dirty/recovery.
    void saveProjectFile(project, { markClean, revision, toast: pushToast }).finally(() => {
      savingRef.current = false;
      setSaving(false);
    });
  }, [project, revision, markClean]);

  const handleOpenSample = useCallback(() => {
    if (!confirmDiscardIfDirty(dirty)) return;
    if (loadProject(structuredClone(SAMPLE_WORLDS[0].project))) {
      useEditorStore.getState().resetChecklist();
    }
  }, [dirty, loadProject]);

  const handleOpenChapelThreshold = useCallback(() => {
    if (!confirmDiscardIfDirty(dirty)) return;
    const chapel = SAMPLE_WORLDS.find((s) => s.id === 'chapel-threshold')?.project;
    if (chapel) {
      loadProject(structuredClone(chapel));
      useEditorStore.getState().resetChecklist();
    }
  }, [dirty, loadProject]);

  const handleRestoreHistorySlot = useCallback((index: number, skipConfirm = false) => {
    if (!skipConfirm && !confirmDiscardIfDirty(dirty)) return;
    if (restoreAutoSaveHistorySlot(index)) {
      setRecoveryRescueAvailable(false);
      pushToast('Restored snapshot from auto-save history (unsaved)', 'success', 4000);
    } else {
      pushToast('Could not restore the selected auto-save history snapshot.', 'error', 4000);
    }
  }, [dirty]);

  useEffect(() => {
    if (!saveMenuOpen) return;
    const menuEl = saveMenuRef.current;
    if (menuEl && typeof menuEl.querySelectorAll === 'function') {
      const items = Array.from(menuEl.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      const target = saveMenuFocusEdgeRef.current === 'last' ? items[items.length - 1] : items[0];
      target?.focus?.();
    }
    saveMenuFocusEdgeRef.current = 'first';
    const close = () => setSaveMenuOpen(false);
    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSaveMenuOpen(false);
        saveMenuToggleRef.current?.focus?.();
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onWinKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onWinKeyDown);
    };
  }, [saveMenuOpen]);

  return (
    <div className="wf-workbench">
      <a className="wf-skip" href="#wf-canvas">Skip to world canvas</a>
      <a className="wf-skip" href="#wf-inspector">Skip to inspector</a>
      {/* Top bar — F-4ba7e396: toolbarRow + layout tokens; Save menu; wrap; pin Export. */}
      <header style={toolbarRow}>
        <img src={MARK_SRC} alt="" width={24} height={24} style={{ height: 24, width: 24, flexShrink: 0 }} />
        <h1 style={{ margin: 0, fontSize: 'inherit', color: 'var(--wf-accent-text)' }}><strong>World Forge</strong></h1>
        <span
          title={project.name}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-muted)',
            fontSize: 12, minWidth: 0, maxWidth: 200,
          }}
        >
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.name}
          </span>
          {dirty && (
            <span
              title="Unsaved changes"
              aria-label="Unsaved changes"
              role="status"
              style={{
                display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
                background: 'var(--wf-warning-text)', flexShrink: 0,
              }}
            />
          )}
        </span>
        <span style={{ fontSize: 11, color: 'var(--wf-text-muted)', background: 'var(--wf-bg-control)', borderRadius: 8, padding: '1px 6px', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {getModeProfile(project.mode).icon} {getModeProfile(project.mode).label}
        </span>
        <div style={{ flex: 1, minWidth: 8 }} />
        <button
          onClick={() => openModal('options')}
          style={buttonBase}
          title="Options"
          aria-label="Editor options"
          data-testid="wf-options-btn"
        >
          Options
        </button>
        {/* FT-030: Theme toggle button */}
        <button
          onClick={() => setTheme((t) => t === 'dark' ? 'light' : 'dark')}
          style={{ ...buttonBase, fontSize: 16, lineHeight: 1 }}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          data-testid="theme-toggle"
        >
          {theme === 'dark' ? '\uD83C\uDF19' : '\u2600\uFE0F'}
        </button>
        <button
          onClick={() => useEditorStore.getState().setShowSearch(true)}
          style={{ ...buttonBase, display: 'flex', alignItems: 'center', gap: 4 }}
          title="Search (Ctrl+K)"
          aria-label="Search (Ctrl+K)"
        >
          <span style={{ fontSize: 13 }}>{'\uD83D\uDD0D'}</span>
          <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Ctrl+K</span>
        </button>
        <button onClick={() => openModal('template-manager')} style={buttonBase}>New</button>
        <button onClick={() => openModal('import')} style={buttonBase}>Import</button>
        <button onClick={handleLoad} style={buttonBase}>Load</button>
        <div style={{ display: 'flex', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
          <button
            onClick={handleSave}
            style={{ ...buttonBase, borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
            disabled={saving}
            aria-busy={saving}
            aria-label={saving ? 'Saving' : 'Save'}
          >
            {saving ? 'Saving\u2026' : 'Save'}
          </button>
          <button
            ref={saveMenuToggleRef}
            id="wf-save-menu-toggle"
            type="button"
            aria-label="More save options"
            aria-haspopup="menu"
            aria-expanded={saveMenuOpen}
            aria-controls="wf-save-menu"
            data-testid="wf-save-menu-toggle"
            onClick={() => {
              saveMenuFocusEdgeRef.current = 'first';
              setSaveMenuOpen((o) => !o);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation?.();
                saveMenuFocusEdgeRef.current = 'first';
                setSaveMenuOpen(true);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation?.();
                saveMenuFocusEdgeRef.current = 'last';
                setSaveMenuOpen(true);
              } else if (e.key === 'Escape' && saveMenuOpen) {
                e.preventDefault();
                e.stopPropagation?.();
                setSaveMenuOpen(false);
              }
            }}
            style={{ ...buttonBase, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: 'none', padding: '4px 6px' }}
          >
            {'\u25BE'}
          </button>
          {saveMenuOpen && (
            <div
              ref={saveMenuRef}
              id="wf-save-menu"
              role="menu"
              aria-labelledby="wf-save-menu-toggle"
              data-testid="wf-save-menu"
              onKeyDown={(e) => {
                e.stopPropagation?.();
                const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                const idx = items.indexOf(document.activeElement as HTMLElement);
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  items[(idx + 1 + items.length) % items.length]?.focus();
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  items[(idx - 1 + items.length) % items.length]?.focus();
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  items[0]?.focus();
                } else if (e.key === 'End') {
                  e.preventDefault();
                  items[items.length - 1]?.focus();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setSaveMenuOpen(false);
                  saveMenuToggleRef.current?.focus?.();
                } else if (e.key === 'Tab') {
                  setSaveMenuOpen(false);
                }
              }}
              style={{
                position: 'absolute', top: '100%', right: 0, zIndex: 20, marginTop: 4,
                background: 'var(--wf-bg-elevated)', border: '1px solid var(--wf-border-default)',
                borderRadius: 'var(--wf-radius-md)', boxShadow: 'var(--wf-shadow-panel)', minWidth: 160,
              }}
            >
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setSaveMenuOpen(false);
                  if (savingRef.current) return;
                  savingRef.current = true;
                  setSaving(true);
                  void saveProjectFile(project, { markClean, revision, toast: pushToast, saveAs: true }).finally(() => {
                    savingRef.current = false;
                    setSaving(false);
                  });
                }}
                style={{ ...buttonBase, display: 'block', width: '100%', border: 'none', borderRadius: 0, textAlign: 'left' }}
              >
                Save As…
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => { setSaveMenuOpen(false); openModal('save-template'); }}
                style={{ ...buttonBase, display: 'block', width: '100%', border: 'none', borderRadius: 0, textAlign: 'left' }}
              >
                Save as Template
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => { setSaveMenuOpen(false); openModal('save-kit'); }}
                style={{ ...buttonBase, display: 'block', width: '100%', border: 'none', borderRadius: 0, textAlign: 'left' }}
              >
                Save as Kit
              </button>
              {autoSaveHistory.length > 0 && (
                <div
                  data-testid="wf-autosave-history-menu"
                  style={{ borderTop: '1px solid var(--wf-border-default)', paddingTop: 4, marginTop: 4 }}
                >
                  <div style={{ padding: '2px 8px', fontSize: 10, color: 'var(--wf-text-muted)' }}>
                    Restore Auto-Save History ({autoSaveHistory.length})
                  </div>
                  {autoSaveHistory.map((slot) => (
                    <button
                      key={`${slot.index}-${slot.timestamp}`}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      data-testid={`wf-restore-history-slot-${slot.index}`}
                      onClick={() => {
                        setSaveMenuOpen(false);
                        handleRestoreHistorySlot(slot.index);
                      }}
                      style={{ ...buttonBase, display: 'block', width: '100%', border: 'none', borderRadius: 0, textAlign: 'left', fontSize: 11 }}
                    >
                      {slot.projectName} ({slot.zoneCount}z) · {new Date(slot.timestamp).toLocaleTimeString()}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <button
          onClick={undo}
          style={{ ...buttonBase, opacity: getUndoCount() > 0 ? 1 : 0.4 }}
          title={getUndoLabel() ? `Undo: ${getUndoLabel()}` : 'Nothing to undo'}
          disabled={getUndoCount() === 0}
        >
          Undo{getUndoCount() > 0 ? ` (${getUndoCount()})` : ''}
        </button>
        <button
          onClick={redo}
          style={{ ...buttonBase, opacity: getRedoCount() > 0 ? 1 : 0.4 }}
          title={getRedoLabel() ? `Redo: ${getRedoLabel()}` : 'Nothing to redo'}
          disabled={getRedoCount() === 0}
        >
          Redo{getRedoCount() > 0 ? ` (${getRedoCount()})` : ''}
        </button>
        <button onClick={() => openModal('export')} style={{ ...buttonPrimary, marginLeft: 'auto' }}>Export</button>
        <input ref={fileInput} type="file" accept=".json,.wfproject.json" style={{ display: 'none' }} onChange={handleFileChange} />
      </header>

      {/* F-c4dc0d85: cross-tab localStorage autosave collision banner */}
      {crossTabConflict && (
        <div
          data-testid="wf-crosstab-conflict-banner"
          role="alert"
          aria-live="assertive"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
            background: 'var(--wf-danger-bg, #3d1214)', borderBottom: '1px solid var(--wf-warning)',
            color: 'var(--wf-warning-text)', fontSize: 12,
          }}
        >
          <span style={{ flex: 1 }}>
            Another World Forge tab saved a newer auto-save (&ldquo;{crossTabConflict.projectName}&rdquo; at {new Date(crossTabConflict.timestamp).toLocaleTimeString()}). Auto-save in this tab is paused so it will not overwrite the other tab.
          </span>
          <button
            type="button"
            data-testid="wf-crosstab-takeover"
            onClick={() => {
              takeOverAutoSaveInThisTab();
              pushToast('Auto-save ownership switched to this tab.', 'info', 3000);
            }}
            style={{ ...buttonBase, fontSize: 11, padding: '2px 8px' }}
          >
            Save / Take Over in This Tab
          </button>
          <button
            type="button"
            onClick={() => clearCrossTabConflict()}
            aria-label="Dismiss cross-tab warning"
            style={{ background: 'none', border: 'none', color: 'var(--wf-warning-text)', cursor: 'pointer', fontSize: 14 }}
          >
            {'\u2715'}
          </button>
        </div>
      )}

      {/* F-2a538feb: non-crashing storage quota / blocked storage warning banner */}
      {storageWarning && (
        <div
          data-testid="wf-storage-warning-banner"
          role="status"
          aria-live="polite"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
            background: 'var(--wf-bg-panel)', borderBottom: '1px solid var(--wf-warning)',
            color: 'var(--wf-warning-text)', fontSize: 12,
          }}
        >
          <span style={{ flex: 1 }}>{storageWarning}</span>
          <button
            type="button"
            onClick={() => clearStorageWarning()}
            aria-label="Dismiss storage warning"
            style={{ background: 'none', border: 'none', color: 'var(--wf-warning-text)', cursor: 'pointer', fontSize: 14 }}
          >
            {'\u2715'}
          </button>
        </div>
      )}

      {/* F-2af64456 / F-9bab7410: actionable rescue banner when boot crash recovery fails so the user can save raw wf-autosave JSON or restore an earlier history slot */}
      {recoveryRescueAvailable && (
        <div
          data-testid="wf-recovery-failed-banner"
          role="alert"
          aria-live="assertive"
          style={{
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '6px 12px',
            background: 'var(--wf-danger-bg, #3d1214)', borderBottom: '1px solid var(--wf-danger)',
            color: 'var(--wf-danger-text)', fontSize: 12,
          }}
        >
          <span style={{ flex: 1 }}>
            Crash recovery failed — raw snapshot kept in <code>localStorage[&apos;wf-autosave&apos;]</code>. Download a copy now (using New, Load, or Save will overwrite it).
          </span>
          {autoSaveHistory.length > 0 && (
            <button
              type="button"
              data-testid="wf-rescue-restore-history"
              onClick={() => handleRestoreHistorySlot(0, true)}
              style={{ ...buttonBase, fontSize: 11, padding: '2px 8px' }}
            >
              Restore history ({autoSaveHistory[0].projectName})
            </button>
          )}
          <button
            type="button"
            data-testid="wf-download-raw-autosave"
            onClick={() => {
              const raw = readRawAutoSaveForRescue();
              if (!raw) {
                pushToast('No raw autosave data found in localStorage["wf-autosave"].', 'warning', 3500);
                setRecoveryRescueAvailable(false);
                return;
              }
              void defaultDownloadViaAnchor(raw, 'wf-autosave-recovery.json', 1000, 'application/json');
            }}
            style={{ ...buttonBase, fontSize: 11, padding: '2px 8px' }}
          >
            Download raw autosave JSON
          </button>
          <button
            type="button"
            onClick={() => setRecoveryRescueAvailable(false)}
            aria-label="Dismiss crash recovery warning"
            style={{ background: 'none', border: 'none', color: 'var(--wf-danger-text)', cursor: 'pointer', fontSize: 14 }}
          >
            {'\u2715'}
          </button>
        </div>
      )}

      {/* ED-B-008: oversize auto-save warning. Persistent (no dismiss) since the
          suspension is structural — it ends when the project shrinks. */}
      {autoSaveHealth.oversize && (
        <div
          data-testid="wf-autosave-oversize-banner"
          role="alert"
          aria-live="assertive"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
            background: 'var(--wf-danger-bg, #3d1214)', borderBottom: '1px solid var(--wf-warning)',
            color: 'var(--wf-warning-text)', fontSize: 12,
          }}
        >
          <span style={{ flex: 1 }}>
            Project too large for auto-save — {AUTOSAVE_SAVE_HINT}. Auto-save will resume if the project shrinks.
            {autoSaveHealth.lastBytes > 0 && (
              <span style={{ color: 'var(--wf-text-muted)', marginLeft: 6 }}>
                ({Math.round(autoSaveHealth.lastBytes / 1024 / 1024 * 10) / 10} MB /
                {' '}{Math.round(autoSaveHealth.limitBytes / 1024 / 1024 * 10) / 10} MB)
              </span>
            )}
          </span>
        </div>
      )}

      {/* ED-B-001: surface auto-save errors (typically quota) as a dismissable
          banner. Only shown when we have a non-oversize error — oversize has its
          own persistent banner above. */}
      {autoSaveErr && !autoSaveHealth.oversize && (
        <div
          data-testid="wf-autosave-error-banner"
          role="alert"
          aria-live="assertive"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
            background: 'var(--wf-danger-bg, #3d1214)', borderBottom: '1px solid var(--wf-danger)',
            color: 'var(--wf-danger-text)', fontSize: 12,
          }}
        >
          <span style={{ flex: 1 }}>{autoSaveErr}</span>
          <button
            type="button"
            onClick={() => { clearLastAutoSaveError(); setAutoSaveErr(null); }}
            aria-label="Dismiss auto-save error"
            style={{ background: 'none', border: 'none', color: 'var(--wf-danger-text)', cursor: 'pointer', fontSize: 14 }}
          >
            {'\u2715'}
          </button>
        </div>
      )}

      {/* EU-004: File error banner */}
      {fileLoading && (
        <div
          data-testid="wf-file-reading-banner"
          role="status"
          aria-live="polite"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
            background: 'var(--wf-bg-panel)', borderBottom: '1px solid var(--wf-border-default)',
            color: 'var(--wf-text-muted)', fontSize: 12,
          }}
        >
          {fileLoading}
        </div>
      )}

      {fileError && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="wf-file-error-banner"
          style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px',
          background: 'var(--wf-danger-bg, #3d1214)', borderBottom: '1px solid var(--wf-danger)',
          color: 'var(--wf-danger-text)', fontSize: 12,
        }}>
          <span style={{ flex: 1 }}>{fileError}</span>
          <button
            type="button"
            onClick={() => setFileError(null)}
            aria-label="Dismiss file error"
            style={{ background: 'none', border: 'none', color: 'var(--wf-danger-text)', cursor: 'pointer', fontSize: 14 }}
          >
            {'\u2715'}
          </button>
        </div>
      )}

      {/* Main area */}
      <div className="wf-work-area">
        {/* Left sidebar */}
        <aside aria-label="Authoring tools" style={{
          width: leftCollapsed ? 36 : 'var(--wf-sidebar-width)',
          background: 'var(--wf-bg-app)', borderRight: '1px solid var(--wf-border-default)',
          overflow: 'hidden', display: 'flex', flexDirection: 'column',
          transition: 'width var(--wf-transition-fast)',
          position: 'relative', zIndex: 1, flexShrink: 0,
        }}>
          <button
            type="button"
            onClick={() => setLeftCollapsed(!leftCollapsed)}
            title={leftCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={leftCollapsed ? 'Expand left sidebar' : 'Collapse left sidebar'}
            aria-expanded={!leftCollapsed}
            style={{
              background: 'none', border: 'none', color: 'var(--wf-text-muted)', cursor: 'pointer',
              padding: '6px 8px', fontSize: 14, textAlign: leftCollapsed ? 'center' : 'right',
              borderBottom: '1px solid var(--wf-border-default)', flexShrink: 0,
            }}
          >
            {leftCollapsed ? '▶' : '◀'}
          </button>
          {!leftCollapsed && (
            <div style={{ overflow: 'auto', padding: 8, flex: 1 }}>
              <ScopedErrorBoundary variant="panel" surfaceName="Left sidebar" resetKey={project.id}>
                <ToolPalette />
                <TilePalette />
                <PropPalette />
                <DistrictPanel />
              </ScopedErrorBoundary>
            </div>
          )}
        </aside>

        {/* Canvas */}
        <main id="wf-canvas" aria-label="World canvas" tabIndex={-1} style={{ flex: 1, position: 'relative', minWidth: 0, overflow: 'hidden' }}>
          <ScopedErrorBoundary variant="panel" surfaceName="Canvas" resetKey={project.id}>
            <Canvas onSave={handleSave} />
          </ScopedErrorBoundary>
          {project.zones.length === 0 && (
            <div
              data-testid="wf-first-run-welcome"
              style={{
                position: 'absolute', inset: 0, display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                pointerEvents: 'none', zIndex: 2,
              }}
            >
              <div
                style={{
                  pointerEvents: 'auto', textAlign: 'center',
                  background: 'var(--wf-bg-elevated)',
                  border: '1px solid var(--wf-border-default)',
                  borderRadius: 'var(--wf-radius-lg)',
                  boxShadow: 'var(--wf-shadow-panel)',
                  padding: 'var(--wf-space-6) var(--wf-space-5)',
                  maxWidth: 420,
                }}
              >
                <img src={MARK_SRC} alt="" width={32} height={32} style={{ display: 'block', margin: '0 auto 12px' }} />
                <div style={{ fontSize: 'var(--wf-font-2xl)', fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 6 }}>
                  World Forge
                </div>
                <p style={{ margin: '0 0 16px', fontSize: 'var(--wf-font-md)', color: 'var(--wf-text-muted)' }}>
                  Author a world, then export it to a game engine.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                  <button type="button" onClick={handleOpenChapelThreshold} style={buttonPrimary} data-testid="wf-open-chapel-threshold">Open Chapel Threshold</button>
                  <button
                    type="button"
                    onClick={() => {
                      requestTemplateManagerTab('starters');
                      openModal('template-manager');
                    }}
                    style={buttonBase}
                    data-testid="wf-open-starter-kits"
                  >
                    Starter Kits
                  </button>
                  <button type="button" onClick={() => openModal('template-manager')} style={buttonBase}>New template</button>
                  <button type="button" onClick={handleLoad} style={buttonBase}>Load</button>
                  <button type="button" onClick={() => openModal('import')} style={buttonBase}>Import</button>
                  <button type="button" onClick={handleOpenSample} style={buttonBase} data-testid="wf-open-sample">Open sample</button>
                </div>
              </div>
            </div>
          )}
          {showSpeedPanel && <SpeedPanel onSave={handleSave} />}
          {/* F-69a1f39b: same containing block as the minimap (canvas well), not viewport-fixed. */}
          <ToastHost shiftForMinimap={showMinimap && project.zones.length > 0} />
        </main>

        {/* Right sidebar */}
        <aside id="wf-inspector" aria-label="Inspector" tabIndex={-1} style={{
          width: rightCollapsed ? 36 : 'var(--wf-inspector-width)',
          background: 'var(--wf-bg-app)', borderLeft: '1px solid var(--wf-border-default)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          transition: 'width var(--wf-transition-fast)',
          position: 'relative', zIndex: 1, flexShrink: 0,
        }}>
          <button
            type="button"
            onClick={() => setRightCollapsed(!rightCollapsed)}
            title={rightCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={rightCollapsed ? 'Expand right sidebar' : 'Collapse right sidebar'}
            aria-expanded={!rightCollapsed}
            style={{
              background: 'none', border: 'none', color: 'var(--wf-text-muted)', cursor: 'pointer',
              padding: '6px 8px', fontSize: 14, textAlign: rightCollapsed ? 'center' : 'left',
              borderBottom: '1px solid var(--wf-border-default)', flexShrink: 0,
            }}
          >
            {rightCollapsed ? '◀' : '▶'}
          </button>
          {!rightCollapsed && (
            <>
              {/* Tab bar — scrollable to handle many tabs.
                  ED-B-007: subtle right-edge gradient hints that tabs overflow. */}
              <div style={{ position: 'relative' }}>
              <div
                data-testid="wf-tab-bar"
                role="tablist"
                aria-label="Editor panels"
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
                  e.preventDefault();
                  e.stopPropagation?.();
                  const ids = tabs.map((t) => t.id);
                  const idx = Math.max(0, ids.indexOf(rightTab));
                  let next = idx;
                  if (e.key === 'ArrowRight') next = (idx + 1) % ids.length;
                  else if (e.key === 'ArrowLeft') next = (idx - 1 + ids.length) % ids.length;
                  else if (e.key === 'Home') next = 0;
                  else if (e.key === 'End') next = ids.length - 1;
                  const nextId = ids[next];
                  setRightTab(nextId);
                  const btn = e.currentTarget.querySelector(`[data-tab-id="${nextId}"]`) as HTMLButtonElement | null;
                  btn?.focus();
                }}
                style={{ display: 'flex', borderBottom: '1px solid var(--wf-border-default)', background: 'var(--wf-bg-panel)', overflowX: 'auto' }}
              >
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`wf-tab-${t.id}`}
                    data-tab-id={t.id}
                    aria-selected={rightTab === t.id}
                    aria-controls={`wf-tab-panel-${t.id}`}
                    tabIndex={rightTab === t.id ? 0 : -1}
                    onClick={() => setRightTab(t.id)}
                    style={{
                      flexShrink: 0, padding: '6px 8px', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap',
                      background: rightTab === t.id ? 'var(--wf-bg-app)' : 'transparent',
                      color: rightTab === t.id ? 'var(--wf-accent-text)' : 'var(--wf-text-muted)',
                      border: 'none',
                      borderBottom: rightTab === t.id ? '2px solid var(--wf-accent)' : '2px solid transparent',
                    }}
                  >
                    {t.label}
                    {t.id === 'issues' && issueCount > 0 && (
                      <span style={{
                        marginLeft: 4, fontSize: 9, background: 'var(--wf-danger)', color: 'var(--wf-on-danger)',
                        borderRadius: 8, padding: '1px 5px', fontWeight: 'bold',
                      }}>
                        {issueCount}
                      </span>
                    )}
                    {t.badge && (
                      <span style={{
                        marginLeft: 4, fontSize: 9, background: t.badgeColor ?? 'var(--wf-text-muted)', color: t.badgeFg ?? 'var(--wf-on-accent)',
                        borderRadius: 8, padding: '1px 5px', fontWeight: 'bold',
                      }}>
                        {t.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {/* ED-B-007: right-edge overflow indicator. `pointer-events:none`
                  keeps it from swallowing clicks on the rightmost tab. */}
              <div
                aria-hidden="true"
                data-testid="wf-tab-overflow-fade"
                style={{
                  position: 'absolute', top: 0, right: 0, bottom: 0, width: 18,
                  pointerEvents: 'none',
                  background: 'linear-gradient(to right, transparent, var(--wf-bg-panel))',
                }}
              />
              </div>

              {/* Tab content */}
              <div
                role="tabpanel"
                id={`wf-tab-panel-${rightTab}`}
                aria-labelledby={`wf-tab-${rightTab}`}
                style={{ flex: 1, overflow: 'auto', padding: 8 }}
              >
                <ScopedErrorBoundary variant="panel" surfaceName={formatRightTabSurfaceName(rightTab)} resetKey={`${project.id}:${rightTab}`}>
                {rightTab === 'map' && (() => {
                  const hasMapTarget = selectionCount > 0 || Boolean(selectedConnection) || activeTool === 'entity-place';
                  return (
                    <>
                      {hasMapTarget && (
                        <div
                          data-testid="wf-world-settings-bar"
                          style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
                            padding: '4px 6px', marginBottom: 8, borderRadius: 4,
                            background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)',
                            fontSize: 11, color: 'var(--wf-text-muted)',
                          }}
                        >
                          <span>Strata, Hazards &amp; Loot</span>
                          <button
                            type="button"
                            data-testid="wf-world-settings-btn"
                            onClick={() => {
                              clearSelection();
                              if (activeTool === 'entity-place') setTool('select');
                            }}
                            style={{ ...buttonBase, padding: '2px 6px', fontSize: 10 }}
                            title="Deselect to edit Strata, Hazards & Loot Tables (Esc)"
                          >
                            World Settings (Esc)
                          </button>
                        </div>
                      )}
                      {getSelectionCount(selection) >= 2 && <SelectionActionsPanel />}
                      {selectedConnection && <ConnectionProperties />}
                      {selection.encounters.length === 1 && <EncounterProperties />}
                      {selection.landmarks.length === 1 && <LandmarkProperties />}
                      {selection.spawns.length === 1 && <SpawnProperties />}
                      {selectedZoneId && <ZoneProperties />}
                      {selectedZoneId && <EconomyPanel />}
                      {selectedZoneId && <TownStructuresPanel />}
                      {(activeTool === 'entity-place' || selection.entities.length === 1) && <EntityProperties />}
                      {!selectedZoneId && selectionCount === 1 && (selection.items?.length ?? 0) === 1 && <ItemProperties />}
                      {selectionCount === 1 && <ExtendedSelectionInspector />}
                      {!hasMapTarget && <StrataPanel />}
                      {!hasMapTarget && <HazardLibraryPanel />}
                      {!hasMapTarget && (
                        <div style={{ fontSize: 12, color: 'var(--wf-text-muted)', padding: '8px 0' }}>
                          Select a zone or use a tool to see properties.
                        </div>
                      )}
                    </>
                  );
                })()}
                {rightTab === 'player' && <PlayerTemplatePanel />}
                {rightTab === 'builds' && <BuildCatalogPanel />}
                {rightTab === 'trees' && <ProgressionPanel />}
                {rightTab === 'dialogue' && <DialoguePanel />}
                {rightTab === 'objects' && <ObjectListPanel />}
                {rightTab === 'presets' && <PresetBrowser />}
                {rightTab === 'assets' && <AssetPanel />}
                {rightTab === 'issues' && <ValidationPanel />}
                {rightTab === 'deps' && <DependencyPanel />}
                {rightTab === 'review' && <ReviewPanel />}
                {rightTab === 'guide' && <ChecklistPanel />}
                {rightTab === 'import-summary' && <ImportSummaryPanel />}
                {rightTab === 'diff' && <DiffPanel />}
                </ScopedErrorBoundary>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Bottom bar */}
      <footer
        data-testid="wf-status-line"
        style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '4px 12px',
        minHeight: 'var(--wf-bottombar-height)', boxSizing: 'border-box',
        flexWrap: 'wrap', flexShrink: 0, rowGap: 4, overflowWrap: 'anywhere',
        background: 'var(--wf-bg-panel)', borderTop: '1px solid var(--wf-border-default)', fontSize: 11, color: 'var(--wf-text-muted)',
      }}>
        <span>Mode: {getModeProfile(project.mode).icon} {getModeProfile(project.mode).label}</span>
        <span>Tool: {formatActiveToolLabel(activeTool)}</span>
        <span style={{ flexShrink: 0 }}>Zones: {project.zones.length}</span>
        <span style={{ flexShrink: 0 }}>Entities: {project.entityPlacements.length}</span>
        <span style={{ flexShrink: 0 }}>Assets: {project.assets.length}</span>
        <StatusBarZoom />
        {selectionCount > 0 && <span style={{ flexShrink: 0 }}>Selected: {selectionCount}</span>}
        <div style={{ flex: 1, minWidth: 4 }} />
        {issueCount > 0 ? (
          <button
            type="button"
            onClick={() => setRightTab('issues')}
            aria-label={`${issueCount} issue${issueCount !== 1 ? 's' : ''} — open Issues tab`}
            style={{
              background: 'none', border: 'none', padding: 0, font: 'inherit',
              color: 'var(--wf-danger-text)', cursor: 'pointer', flexShrink: 0,
            }}
          >
            {issueCount} issue{issueCount !== 1 ? 's' : ''}
          </button>
        ) : (
          <span style={{ color: 'var(--wf-success-text)', flexShrink: 0 }}>Valid</span>
        )}
      </footer>

      <ScopedErrorBoundary
        variant="panel"
        surfaceName="Modal dialog"
        resetKey={`${activeModal ?? 'none'}:${showSearch ? 'search' : ''}`}
        onDismiss={() => {
          closeModal();
          useEditorStore.getState().setShowSearch(false);
        }}
      >
        <ModalLayer />
      </ScopedErrorBoundary>
    </div>
  );
}


