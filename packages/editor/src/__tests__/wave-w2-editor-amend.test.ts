// wave-w2-editor-amend.test.ts — targeted regression coverage for all 11 Wave 2 editor findings:
// F-e08accdc, F-4573e19d, F-c4dc0d85, F-f238aaf3, F-69488484, F-9bab7410,
// F-2a538feb, F-f8b5111f, F-74974f73, F-cac67acf, F-ecf96761.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WorldProject, Zone, District } from '@world-forge/schema';
import {
  useProjectStore,
  createEmptyProject,
  normalizeProjectShape,
  writeAutoSave,
  clearAutoSave,
  recoverAutoSave,
  getAutoSaveHistory,
  restoreAutoSaveHistorySlot,
  getCrossTabConflict,
  clearCrossTabConflict,
  takeOverAutoSaveInThisTab,
  startCrossTabAutoSaveSync,
  stopCrossTabAutoSaveSync,
  subscribeAutoSaveState,
  getLastAutoSaveError,
  clearLastAutoSaveError,
  stopAutoSave,
} from '../store/project-store.js';
import { useEditorStore, reconcileRightTab } from '../store/editor-store.js';
import {
  classifyUploadedJsonEnvelope,
  getLoadEnvelopeGuidanceError,
  hasWorldProjectEvidence,
} from '../file-load.js';
import { confirmDiscardIfDirty } from '../modal-guards.js';
import { normalizeHexColor, withHexAlpha } from '../ui/css-var.js';
import { toSafeCssImageUrl } from '../ui/safe-css-url.js';
import {
  isQuotaExceededError,
  isStorageBlockedError,
  setTabSessionIdForTest,
  resetStorageWarningFlagsForTest,
} from '../storage-safety.js';
import { DistrictPanel, parseScarcityDefaults } from '../panels/DistrictPanel.js';
import { PropPalette, propSwatch } from '../panels/PropPalette.js';
import { TilePalette, tileSwatchStyle } from '../panels/TilePalette.js';
import { saveRecentSearch } from '../panels/SearchOverlay.js';
import { ModalFrame, handleModalFrameTabKey } from '../ui/ModalFrame.js';
import { resolveZoneBaseHex, paintZoneBox } from '../Canvas.js';
import { TemplateManager } from '../panels/TemplateManager.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';

// In-memory Storage shim for deterministic localStorage / sessionStorage tests
function createStorageMap() {
  const map = new Map<string, string>();
  const storage: Storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
  };
  return { map, storage };
}

let ls = createStorageMap();
let ss = createStorageMap();

function installStorageMocks() {
  ls = createStorageMap();
  ss = createStorageMap();
  Object.defineProperty(globalThis, 'localStorage', { value: ls.storage, writable: true, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: ss.storage, writable: true, configurable: true });
}

function makeZone(id: string, parentDistrictId?: string): Zone {
  return {
    id,
    name: `Zone ${id}`,
    description: '',
    tags: [],
    gridX: 0,
    gridY: 0,
    gridWidth: 6,
    gridHeight: 6,
    neighbors: [],
    exits: [],
    light: 5,
    noise: 0,
    hazards: [],
    interactables: [],
    ...(parentDistrictId ? { parentDistrictId } : {}),
  };
}

beforeEach(() => {
  installStorageMocks();
  stopAutoSave();
  setTabSessionIdForTest('tab-primary');
  resetStorageWarningFlagsForTest();
  clearLastAutoSaveError();
  clearCrossTabConflict();
  clearAutoSave({ force: true });
  useProjectStore.setState({ project: createEmptyProject(), dirty: false, undoStack: [], redoStack: [], revision: 0 });
  useEditorStore.getState().resetWorkspaceForProjectSwitch({ isEmptyProject: true });
  useEditorStore.getState().clearStorageWarning();
});

afterEach(() => {
  stopAutoSave();
  vi.restoreAllMocks();
});

// ── F-e08accdc: Positive format-discriminant evidence ──────────────────────
describe('F-e08accdc: positive format-discriminant evidence on load & envelope classification', () => {
  it('rejects {} and unrelated JSON (package.json, tsconfig.json) in normalizeProjectShape and classifyUploadedJsonEnvelope', () => {
    const pkgJson = { name: 'my-app', version: '1.0.0', scripts: { test: 'vitest' }, dependencies: {} };
    const tsConfig = { compilerOptions: { target: 'ES2022', strict: true }, include: ['src'] };

    expect(hasWorldProjectEvidence({})).toBe(false);
    expect(hasWorldProjectEvidence(pkgJson)).toBe(false);
    expect(hasWorldProjectEvidence(tsConfig)).toBe(false);
    expect(hasWorldProjectEvidence({ foo: 'bar' })).toBe(false);
    expect(hasWorldProjectEvidence({ id: '', name: '' })).toBe(false);

    expect(normalizeProjectShape({})).toBeNull();
    expect(normalizeProjectShape(pkgJson)).toBeNull();
    expect(normalizeProjectShape(tsConfig)).toBeNull();

    expect(classifyUploadedJsonEnvelope({})).toBe('unknown');
    expect(classifyUploadedJsonEnvelope(pkgJson, 'package.json')).toBe('unknown');
    expect(classifyUploadedJsonEnvelope(tsConfig, 'tsconfig.json')).toBe('unknown');
    expect(getLoadEnvelopeGuidanceError('unknown')).toContain('does not look like a World Forge project');
  });

  it('loadProject({}) and loadProject(package.json) return false and preserve active project, undo stack, and autosave', () => {
    const active = { ...createEmptyProject(), id: 'active-world', name: 'Active World' };
    useProjectStore.getState().loadProject(active);
    useProjectStore.getState().updateProject((p) => ({ ...p, name: 'Unsaved Work' }), 'Rename');
    writeAutoSave(useProjectStore.getState().project);

    expect(useProjectStore.getState().loadProject({} as unknown as WorldProject)).toBe(false);
    expect(useProjectStore.getState().loadProject({ name: 'pkg', version: '1.0.0', scripts: {} } as unknown as WorldProject)).toBe(false);

    expect(useProjectStore.getState().project.name).toBe('Unsaved Work');
    expect(useProjectStore.getState().getUndoCount()).toBe(1);
    expect(recoverAutoSave()?.name).toBe('Unsaved Work');
  });

  it('still accepts real WorldProjects, samples, map-only, zones-only, and bare legacy {id, name} objects', () => {
    expect(normalizeProjectShape(createEmptyProject())).not.toBeNull();
    expect(normalizeProjectShape(SAMPLE_WORLDS[0].project)).not.toBeNull();
    expect(normalizeProjectShape({ zones: [] })).not.toBeNull();
    expect(normalizeProjectShape({ map: { gridWidth: 20, gridHeight: 20, tileSize: 32 } })).not.toBeNull();
    expect(normalizeProjectShape({ id: 'legacy-1', name: 'Old Save' })).not.toBeNull();
    expect(classifyUploadedJsonEnvelope({ id: 'legacy-1', name: 'Old Save' })).toBe('world-project');
  });

  it('confirmDiscardIfDirty gates only when dirty is true', () => {
    const confirmMock = vi.fn().mockReturnValue(false);
    vi.stubGlobal('window', { confirm: confirmMock });

    expect(confirmDiscardIfDirty(false)).toBe(true);
    expect(confirmMock).not.toHaveBeenCalled();

    expect(confirmDiscardIfDirty(true)).toBe(false);
    expect(confirmMock).toHaveBeenCalledTimes(1);

    confirmMock.mockReturnValue(true);
    expect(confirmDiscardIfDirty(true)).toBe(true);
  });
});

// ── F-4573e19d: Centralized workspace-boundary reset ───────────────────────
describe('F-4573e19d: workspace-boundary reset on loadProject and newProject', () => {
  function dirtyAllWorkspaceState() {
    const ed = useEditorStore.getState();
    ed.clearRecentPanelActions();
    ed.setTool('tile-paint');
    ed.setActiveTileset('ts-1');
    ed.setActiveTile('tile-1');
    ed.setActiveTileLayer('layer-1');
    ed.toggleTileEraseMode();
    ed.setActiveProp('prop-1');
    ed.setConnectionStart('z1');
    ed.setPendingConnectionKind('secret');
    ed.setHoveredZone('z1');
    ed.setFocusTarget({ domain: 'zones', timestamp: 1 });
    ed.setActiveKitId('kit-dungeon');
    ed.markExported();
    ed.selectZone('z1', false);
    ed.setViewport({ panX: 300, panY: 200, zoom: 2.5 });
    ed.openSpeedPanel(10, 20, null);
    ed.setLastPanelAction({ commandId: 'duplicate', label: 'Duplicate', timestamp: 1 });
    ed.recordSessionAction({ commandId: 'duplicate', label: 'Duplicate', timestamp: 1 });
    ed.setImportSnapshot(createEmptyProject());
    ed.setProjectBundleSource('imported');
    ed.setRightTab('diff');
  }

  it('loadProject resets all project-scoped editor workspace fields (and viewport for 0-zone projects)', () => {
    dirtyAllWorkspaceState();
    useProjectStore.getState().loadProject(createEmptyProject());

    const ed = useEditorStore.getState();
    expect(ed.activeTool).toBe('select');
    expect(ed.activeTilesetId).toBeNull();
    expect(ed.activeTileId).toBeNull();
    expect(ed.activeTileLayerId).toBeNull();
    expect(ed.tileEraseMode).toBe(false);
    expect(ed.activePropId).toBeNull();
    expect(ed.connectionStart).toBeNull();
    expect(ed.pendingConnectionKind).toBeNull();
    expect(ed.hoveredZoneId).toBeNull();
    expect(ed.focusTarget).toBeNull();
    expect(ed.activeKitId).toBeNull();
    expect(ed.hasExported).toBe(false);
    expect(ed.selection.zones).toEqual([]);
    expect(ed.showSpeedPanel).toBe(false);
    expect(ed.lastPanelAction).toBeNull();
    // Session macro log intentionally survives project switches so macros with missing-ID prompts work across projects.
    expect(ed.recentPanelActions).toHaveLength(1);
    expect(ed.importSnapshot).toBeNull();
    expect(ed.projectBundleSource).toBeNull();
    expect(ed.rightTab).toBe('map');
    expect(ed.viewport).toEqual({ panX: 0, panY: 0, zoom: 1 });
  });

  it('newProject resets all project-scoped editor workspace fields', () => {
    dirtyAllWorkspaceState();
    useProjectStore.getState().newProject();

    const ed = useEditorStore.getState();
    expect(ed.activeTool).toBe('select');
    expect(ed.activeTilesetId).toBeNull();
    expect(ed.activePropId).toBeNull();
    expect(ed.activeKitId).toBeNull();
    expect(ed.hasExported).toBe(false);
    expect(ed.showSpeedPanel).toBe(false);
    expect(ed.recentPanelActions).toHaveLength(1);
    expect(ed.viewport).toEqual({ panX: 0, panY: 0, zoom: 1 });
  });
});

// ── F-c4dc0d85: Cross-tab localStorage collision detection ─────────────────
describe('F-c4dc0d85: cross-tab autosave collision detection & ownership protection', () => {
  it('detects another tab owning wf-autosave, avoids clobbering or clearing it, and allows explicit takeover', () => {
    // Tab A saves
    setTabSessionIdForTest('tab-a');
    const projA = { ...createEmptyProject(), id: 'world-a', name: 'Tab A World' };
    writeAutoSave(projA);
    expect(recoverAutoSave()?.name).toBe('Tab A World');

    // Tab B tries to autosave without takeover
    setTabSessionIdForTest('tab-b');
    const projB = { ...createEmptyProject(), id: 'world-b', name: 'Tab B World' };
    useProjectStore.setState({ project: projB, dirty: true, revision: 5 });

    const listener = vi.fn();
    const unsub = subscribeAutoSaveState(listener);
    writeAutoSave(projB, 5);

    // Tab A's primary slot was NOT clobbered; conflict surfaced; Tab B saved its own fallback slot
    expect(recoverAutoSave()?.name).toBe('Tab A World');
    const conflict = getCrossTabConflict();
    expect(conflict).not.toBeNull();
    expect(conflict!.otherTabId).toBe('tab-a');
    expect(conflict!.projectName).toBe('Tab A World');
    expect(listener).toHaveBeenCalled();
    expect(ls.map.has('wf-autosave-tab-tab-b')).toBe(true);

    // Tab B calling clearAutoSave (e.g. markClean/loadProject/newProject) must NOT wipe Tab A's recovery
    clearAutoSave();
    expect(recoverAutoSave()?.name).toBe('Tab A World');
    expect(ls.map.has('wf-autosave-history')).toBe(true);

    // Explicit user override in Tab B claims ownership
    takeOverAutoSaveInThisTab();
    expect(getCrossTabConflict()).toBeNull();
    expect(recoverAutoSave()?.name).toBe('Tab B World');
    const stored = JSON.parse(ls.map.get('wf-autosave')!) as { tabId?: string };
    expect(stored.tabId).toBe('tab-b');
    unsub();
  });

  it('reacts immediately to window storage events from another tab', () => {
    const handlers: Array<(e: StorageEvent) => void> = [];
    vi.stubGlobal('window', {
      addEventListener: (_type: string, fn: (e: StorageEvent) => void) => { handlers.push(fn); },
      removeEventListener: (_type: string, fn: (e: StorageEvent) => void) => {
        const idx = handlers.indexOf(fn);
        if (idx >= 0) handlers.splice(idx, 1);
      },
    });
    setTabSessionIdForTest('tab-local');
    startCrossTabAutoSaveSync();
    expect(handlers).toHaveLength(1);

    const externalPayload = JSON.stringify({
      project: { ...createEmptyProject(), id: 'ext', name: 'Other Tab' },
      timestamp: Date.now(),
      tabId: 'tab-remote',
    });
    handlers[0]({ key: 'wf-autosave', newValue: externalPayload } as StorageEvent);

    expect(getCrossTabConflict()?.otherTabId).toBe('tab-remote');
    expect(getCrossTabConflict()?.projectName).toBe('Other Tab');
    stopCrossTabAutoSaveSync();
  });

  it('namespaces hiddenIds per tab so two tabs do not clobber each other', () => {
    setTabSessionIdForTest('tab-a');
    useEditorStore.getState().toggleHidden('zone-a');
    setTabSessionIdForTest('tab-b');
    useEditorStore.getState().toggleHidden('zone-b');

    expect(ls.map.has('wf-hidden-ids:tab-a')).toBe(true);
    expect(ls.map.has('wf-hidden-ids:tab-b')).toBe(true);
    expect(JSON.parse(ls.map.get('wf-hidden-ids:tab-a')!)).toEqual(['zone-a']);
  });
});

// ── F-f238aaf3: 6-digit hex color normalization + Canvas2D unassigned zones ─
describe('F-f238aaf3: hex color normalization and unassigned zone Canvas2D fillStyle/strokeStyle', () => {
  it('expands 3-digit hex, validates 6-digit hex, and guarantees valid 8-digit hex with alpha', () => {
    expect(normalizeHexColor('#888')).toBe('#888888');
    expect(normalizeHexColor('#f0a')).toBe('#ff00aa');
    expect(normalizeHexColor('#123456')).toBe('#123456');
    expect(normalizeHexColor('#123456aa')).toBe('#123456');
    expect(normalizeHexColor('red')).toBe('#ff0000');
    expect(normalizeHexColor(undefined)).toBe('#888888');
    expect(normalizeHexColor('not-a-color')).toBe('#888888');

    expect(withHexAlpha('#888', '10')).toBe('#88888810');
    expect(withHexAlpha('#888', 'ff')).toBe('#888888ff');
    expect(withHexAlpha(undefined, '80')).toBe('#88888880');
    expect(withHexAlpha('#abc', '40')).toBe('#aabbcc40');
  });

  it('draws unassigned zones in Canvas with valid 8-digit hex (#88888810 / #888888ff), never #88810', () => {
    // Exercise the actual Canvas.tsx zone painting functions on an unassigned zone (distIdx = -1)
    const fillStyles: string[] = [];
    const strokeStyles: string[] = [];
    const mockCtx = {
      set fillStyle(v: string | CanvasGradient | CanvasPattern) { fillStyles.push(String(v)); },
      get fillStyle(): string | CanvasGradient | CanvasPattern { return fillStyles[fillStyles.length - 1] ?? ''; },
      set strokeStyle(v: string | CanvasGradient | CanvasPattern) { strokeStyles.push(String(v)); },
      get strokeStyle(): string | CanvasGradient | CanvasPattern { return strokeStyles[strokeStyles.length - 1] ?? ''; },
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      lineWidth: 1,
    };

    const colors = ['#4a9eff', '#f59e0b'];
    const districts: District[] = [];
    const unassignedZone = makeZone('z-unassigned'); // parentDistrictId undefined -> distIdx = -1

    for (const { selected, hovered } of [
      { selected: false, hovered: false },
      { selected: false, hovered: true },
      { selected: true, hovered: false },
    ]) {
      const color = resolveZoneBaseHex(unassignedZone.parentDistrictId, districts, colors);
      paintZoneBox(mockCtx, color, { x: 0, y: 0, w: 64, h: 64 }, {
        selected,
        hovered,
        simplifiedSelection: false,
        tokenAccent: '#4a9eff',
        zoom: 1,
      });
    }

    expect(fillStyles).toEqual(['#88888810', '#88888830', '#88888850']);
    expect(strokeStyles).toEqual(['#88888880', '#888888cc', '#888888ff']);
    for (const c of [...fillStyles, ...strokeStyles]) {
      expect(c).toMatch(/^#[0-9a-f]{8}$/);
      expect(c).not.toBe('#88810');
      expect(c).not.toBe('#888ff');
    }
  });
});

// ── F-69488484: Conditional rightTab reconciliation ────────────────────────
describe('F-69488484: rightTab reconciliation when conditional tabs unmount', () => {
  it('resets rightTab to map on dismissChecklist when guide is active', () => {
    useEditorStore.getState().showGuide();
    expect(useEditorStore.getState().rightTab).toBe('guide');

    useEditorStore.getState().dismissChecklist();
    expect(useEditorStore.getState().checklistDismissed).toBe(true);
    expect(useEditorStore.getState().rightTab).toBe('map');
  });

  it('resets rightTab to map on clearImportFidelity when import-summary or diff is active', () => {
    useEditorStore.getState().setRightTab('import-summary');
    useEditorStore.getState().clearImportFidelity();
    expect(useEditorStore.getState().rightTab).toBe('map');

    useEditorStore.getState().setRightTab('diff');
    useEditorStore.getState().clearImportFidelity();
    expect(useEditorStore.getState().rightTab).toBe('map');
  });

  it('preserves non-conditional tabs and clamps via reconcileRightTab', () => {
    useEditorStore.getState().setRightTab('issues');
    useEditorStore.getState().dismissChecklist();
    expect(useEditorStore.getState().rightTab).toBe('issues');

    expect(reconcileRightTab('guide', ['map', 'issues'])).toBe('map');
    expect(reconcileRightTab('diff', ['map', 'issues'])).toBe('map');
    expect(reconcileRightTab('issues', ['map', 'issues'])).toBe('issues');
  });
});

// ── F-9bab7410: Auto-save history restore API + quota isolation ────────────
describe('F-9bab7410: 3-slot auto-save history API and primary-vs-history quota isolation', () => {
  it('exposes getAutoSaveHistory() newest-first and restores any slot with dirty: true', () => {
    const p1 = { ...createEmptyProject(), id: 'w1', name: 'Draft 1', zones: [makeZone('z1')] };
    const p2 = { ...createEmptyProject(), id: 'w1', name: 'Draft 2', zones: [makeZone('z1'), makeZone('z2')] };
    const p3 = { ...createEmptyProject(), id: 'w1', name: 'Draft 3', zones: [makeZone('z1'), makeZone('z2'), makeZone('z3')] };

    writeAutoSave(p1);
    writeAutoSave(p2);
    writeAutoSave(p3);

    const history = getAutoSaveHistory();
    expect(history).toHaveLength(3);
    expect(history.map((s) => s.projectName)).toEqual(['Draft 3', 'Draft 2', 'Draft 1']);
    expect(history[1].zoneCount).toBe(2);

    const restored = restoreAutoSaveHistorySlot(1);
    expect(restored).toBe(true);
    expect(useProjectStore.getState().project.name).toBe('Draft 2');
    expect(useProjectStore.getState().dirty).toBe(true);
    // Slots remain intact after recovery restore
    expect(ls.map.has('wf-autosave')).toBe(true);
    expect(ls.map.has('wf-autosave-history')).toBe(true);
    expect(restoreAutoSaveHistorySlot(99)).toBe(false);
  });

  it('trims history when 3-slot ring exceeds quota without rolling back primary wf-autosave', () => {
    // Seed 2 entries first
    writeAutoSave({ ...createEmptyProject(), id: 'w', name: 'Snap 1' });
    writeAutoSave({ ...createEmptyProject(), id: 'w', name: 'Snap 2' });

    const origSetItem = ls.storage.setItem;
    let historyRejectsRemaining = 2; // reject 3-entry and 2-entry history, allow 1-entry trimmed history
    ls.storage.setItem = (k: string, v: string) => {
      if (k === 'wf-autosave-history' && historyRejectsRemaining > 0) {
        historyRejectsRemaining--;
        throw { name: 'QuotaExceededError', code: 22, message: 'quota exceeded' };
      }
      origSetItem(k, v);
    };

    writeAutoSave({ ...createEmptyProject(), id: 'w', name: 'Snap 3' });

    expect(recoverAutoSave()?.name).toBe('Snap 3');
    expect(getAutoSaveHistory()).toHaveLength(1);
    expect(getAutoSaveHistory()[0].projectName).toBe('Snap 3');
    expect(getLastAutoSaveError()).toBeNull();
  });
});

// ── F-2a538feb: Cross-realm quota/blocked-storage handling ─────────────────
describe('F-2a538feb: cross-realm quota/blocked storage detection & non-crashing UI warning', () => {
  it('detects QuotaExceededError across realms and browsers without instanceof Error', () => {
    expect(isQuotaExceededError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);
    expect(isQuotaExceededError({ message: 'Storage quota exceeded' })).toBe(true);
    expect(isQuotaExceededError(new Error('unrelated'))).toBe(false);
    expect(isStorageBlockedError({ name: 'SecurityError' })).toBe(true);
    expect(isStorageBlockedError({ code: 18 })).toBe(true);
  });

  it('handles blocked/quota localStorage in editor-store and SearchOverlay without crashing and sets storageWarning', () => {
    ls.storage.setItem = () => {
      throw { name: 'NS_ERROR_DOM_QUOTA_REACHED', code: 1014 };
    };

    expect(() => useEditorStore.getState().toggleHidden('z-1')).not.toThrow();
    expect(useEditorStore.getState().isHidden('z-1')).toBe(true);
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');

    useEditorStore.getState().clearStorageWarning();
    useEditorStore.getState().selectZone('z-2', false);
    resetStorageWarningFlagsForTest();
    expect(() => useEditorStore.getState().hideSelected()).not.toThrow();
    expect(useEditorStore.getState().isHidden('z-2')).toBe(true);
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');

    useEditorStore.getState().clearStorageWarning();
    expect(() => saveRecentSearch('chapel')).not.toThrow();
    expect(useEditorStore.getState().storageWarning).toContain('Browser storage is full');
  });

  it('notifies subscribeAutoSaveState immediately on cross-realm quota failure (no polling)', () => {
    const onChange = vi.fn();
    const unsub = subscribeAutoSaveState(onChange);
    ls.storage.setItem = () => {
      throw { name: 'NS_ERROR_DOM_QUOTA_REACHED', code: 1014, message: 'Firefox quota' };
    };

    writeAutoSave({ ...createEmptyProject(), name: 'Big' });

    expect(onChange).toHaveBeenCalled();
    expect(getLastAutoSaveError()?.toLowerCase()).toContain('storage is full');
    unsub();
  });
});

// ── F-f8b5111f: ModalFrame Shift+Tab from container & non-nested sub-modals ─
describe('F-f8b5111f: ModalFrame focus trap wraps Shift+Tab from dialog container', () => {
  it('wraps Shift+Tab to last focusable when activeElement is cardRef, and prevents Tab when empty', () => {
    const focusFirst = vi.fn();
    const focusLast = vi.fn();
    const firstEl = { focus: focusFirst } as unknown as HTMLElement;
    const lastEl = { focus: focusLast } as unknown as HTMLElement;
    let queryResult: HTMLElement[] = [firstEl, lastEl];
    const cardEl = {
      focus: vi.fn(),
      contains: (el: unknown) => el === cardEl || el === firstEl || el === lastEl,
      querySelectorAll: () => queryResult,
    } as unknown as HTMLElement;

    const markup = renderToStaticMarkup(
      React.createElement(ModalFrame, {
        title: 'Test Modal',
        onClose: () => {},
        children: React.createElement('button', null, 'OK'),
      }),
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');

    // Verify TemplateManager renders without error
    const tmMarkup = renderToStaticMarkup(
      React.createElement(TemplateManager, { onClose: () => {} }),
    );
    expect(tmMarkup).toContain('role="dialog"');

    // Initial mount: activeElement is dialog container -> Shift+Tab must wrap to last!
    const prevent1 = vi.fn();
    expect(handleModalFrameTabKey({ key: 'Tab', shiftKey: true, preventDefault: prevent1 }, cardEl, cardEl)).toBe(true);
    expect(prevent1).toHaveBeenCalledTimes(1);
    expect(focusLast).toHaveBeenCalledTimes(1);

    // Shift+Tab from first -> wraps to last
    const prevent2 = vi.fn();
    expect(handleModalFrameTabKey({ key: 'Tab', shiftKey: true, preventDefault: prevent2 }, cardEl, firstEl)).toBe(true);
    expect(prevent2).toHaveBeenCalledTimes(1);
    expect(focusLast).toHaveBeenCalledTimes(2);

    // Forward Tab from card -> wraps to first
    const prevent3 = vi.fn();
    expect(handleModalFrameTabKey({ key: 'Tab', shiftKey: false, preventDefault: prevent3 }, cardEl, cardEl)).toBe(true);
    expect(prevent3).toHaveBeenCalledTimes(1);
    expect(focusFirst).toHaveBeenCalledTimes(1);

    // Forward Tab from last -> wraps to first
    const prevent4 = vi.fn();
    expect(handleModalFrameTabKey({ key: 'Tab', shiftKey: false, preventDefault: prevent4 }, cardEl, lastEl)).toBe(true);
    expect(prevent4).toHaveBeenCalledTimes(1);
    expect(focusFirst).toHaveBeenCalledTimes(2);

    // Empty modal prevents Tab instead of letting focus escape
    queryResult = [];
    const prevent5 = vi.fn();
    expect(handleModalFrameTabKey({ key: 'Tab', shiftKey: false, preventDefault: prevent5 }, cardEl, cardEl)).toBe(true);
    expect(prevent5).toHaveBeenCalledTimes(1);
  });
});

// ── F-74974f73: Safe CSS image URL escaping & scheme validation ────────────
describe('F-74974f73: toSafeCssImageUrl escapes CSS breakout characters and rejects unsafe schemes', () => {
  it('allows relative paths, http/https/blob, and data:image/* while escaping quotes/backslashes/parens', () => {
    expect(toSafeCssImageUrl('assets/stone.png')).toBe('url("assets/stone.png")');
    expect(toSafeCssImageUrl('https://example.com/a.png')).toBe('url("https://example.com/a.png")');
    expect(toSafeCssImageUrl('blob:https://example.com/123')).toBe('url("blob:https://example.com/123")');
    expect(toSafeCssImageUrl('data:image/png;base64,iVBOR')).toBe('url("data:image/png;base64,iVBOR")');

    // Escapes breakout payload instead of letting it close url("...")
    const crafted = 'tiles\\wall"); background: red; ("x.png';
    const escaped = toSafeCssImageUrl(crafted);
    expect(escaped).toBe('url("tiles\\\\wall\\"\\); background: red; \\(\\"x.png")');
  });

  it('rejects control chars/newlines and unsafe schemes', () => {
    expect(toSafeCssImageUrl('')).toBeNull();
    expect(toSafeCssImageUrl('   ')).toBeNull();
    expect(toSafeCssImageUrl('img.png\nbackground:red')).toBeNull();
    expect(toSafeCssImageUrl('img.png\r\n')).toBeNull();
    expect(toSafeCssImageUrl('javascript:alert(1)')).toBeNull();
    expect(toSafeCssImageUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(toSafeCssImageUrl('file:///etc/passwd')).toBeNull();
    expect(toSafeCssImageUrl('//evil.example/x.png')).toBeNull();
  });

  it('PropPalette and TilePalette never emit unescaped CSS url() breakout strings', () => {
    const evilPath = 'evil"); background: red; (".png';
    const propStyle = propSwatch(
      { id: 'p1', name: 'Crate', width: 1, height: 1, tags: [], walkable: false, interactable: false, imagePath: evilPath },
      20,
    );
    expect(propStyle.backgroundImage).toBe('url("evil\\"\\); background: red; \\(\\".png")');

    const unsafePropStyle = propSwatch(
      { id: 'p2', name: 'Bad', width: 1, height: 1, tags: [], walkable: false, interactable: false, imagePath: 'javascript:alert(1)' },
      20,
    );
    expect(unsafePropStyle.backgroundImage).toBeUndefined();

    const tileDef = { id: 't1', tilesetId: 'ts1', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 };
    const unsafeTileStyle = tileSwatchStyle(
      { id: 'ts1', name: 'Sheet', tileWidth: 32, tileHeight: 32, imagePath: 'javascript:alert(1)', tiles: [tileDef] },
      tileDef,
      28,
    );
    expect(unsafeTileStyle.backgroundImage).toBeUndefined();

    const escapedTileStyle = tileSwatchStyle(
      { id: 'ts2', name: 'Sheet2', tileWidth: 32, tileHeight: 32, imagePath: evilPath, tiles: [tileDef] },
      tileDef,
      28,
    );
    expect(escapedTileStyle.backgroundImage).toBe('url("evil\\"\\); background: red; \\(\\".png")');

    // Keep component imports live and renderable
    expect(typeof PropPalette).toBe('function');
    expect(typeof TilePalette).toBe('function');
  });
});

// ── F-cac67acf: DistrictPanel optional economyProfile safety ───────────────
describe('F-cac67acf: DistrictPanel and normalizeProjectShape handle missing economyProfile', () => {
  it('normalizeProjectShape always backfills economyProfile and baseMetrics on districts', () => {
    const normalized = normalizeProjectShape({
      id: 'p1',
      name: 'World',
      districts: [
        { id: 'd1', name: 'Old District', zoneIds: [], tags: [] },
        { id: 'd2', name: 'Null Economy', zoneIds: [], tags: [], economyProfile: null },
      ],
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.districts[0].economyProfile).toEqual({ supplyCategories: [], scarcityDefaults: {} });
    expect(normalized!.districts[1].economyProfile).toEqual({ supplyCategories: [], scarcityDefaults: {} });
    expect(normalized!.districts[0].baseMetrics).toEqual({ commerce: 50, morale: 50, safety: 50, stability: 50 });
  });

  it('DistrictPanel renders without crashing even if a district in state lacks economyProfile', () => {
    const project = createEmptyProject();
    // Deliberately inject a district missing economyProfile directly into state
    project.districts = [{
      id: 'd-missing',
      name: 'Bare District',
      zoneIds: [],
      tags: [],
      baseMetrics: undefined as unknown as District['baseMetrics'],
      economyProfile: undefined as unknown as District['economyProfile'],
    }];
    useProjectStore.setState({ project });

    expect(() => renderToStaticMarkup(React.createElement(DistrictPanel))).not.toThrow();
  });
});

// ── F-ecf96761: Prototype-pollution key filtering ──────────────────────────
describe('F-ecf96761: dangerous prototype keys are stripped in normalizeProjectShape and parseScarcityDefaults', () => {
  it('strips __proto__, constructor, and prototype from dialogue nodes and district scarcityDefaults without mutating prototypes', () => {
    const untrustedJson = `{
      "id": "p1",
      "name": "Untrusted",
      "districts": [{
        "id": "d1",
        "name": "Market",
        "zoneIds": [],
        "tags": [],
        "economyProfile": {
          "supplyCategories": ["food"],
          "scarcityDefaults": { "__proto__": 99, "constructor": 1, "prototype": 2, "food": 0.75 }
        }
      }],
      "dialogues": [{
        "id": "dlg-1",
        "speakers": ["npc"],
        "entryNodeId": "n1",
        "nodes": {
          "__proto__": { "id": "pwn", "speaker": "bad", "text": "pwned", "choices": [] },
          "constructor": { "id": "c", "speaker": "bad", "text": "c", "choices": [] },
          "prototype": { "id": "pr", "speaker": "bad", "text": "pr", "choices": [] },
          "n1": { "id": "n1", "speaker": "npc", "text": "hello", "choices": [] }
        }
      }]
    }`;

    const parsed = JSON.parse(untrustedJson);
    const normalized = normalizeProjectShape(parsed);
    expect(normalized).not.toBeNull();

    const nodes = normalized!.dialogues[0].nodes;
    expect(Object.getPrototypeOf(nodes)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(nodes, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(nodes, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(nodes, 'prototype')).toBe(false);
    expect(Object.keys(nodes)).toEqual(['n1']);

    const scarcity = normalized!.districts[0].economyProfile.scarcityDefaults;
    expect(Object.getPrototypeOf(scarcity)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(scarcity, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(scarcity, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(scarcity, 'prototype')).toBe(false);
    expect(scarcity).toEqual({ food: 0.75 });
  });

  it('parseScarcityDefaults skips __proto__, constructor, and prototype', () => {
    const res = parseScarcityDefaults('__proto__=99\nconstructor=1\nprototype=2\nwater=0.5');
    expect(Object.getPrototypeOf(res)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(res, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(res, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(res, 'prototype')).toBe(false);
    expect(res).toEqual({ water: 0.5 });
  });
});
