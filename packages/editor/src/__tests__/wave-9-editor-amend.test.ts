import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { validateProject, type WorldProject } from '@world-forge/schema';

import { useKitStore, sanitizeStoredKit } from '../kits/kit-store.js';
import { BUILTIN_KITS } from '../kits/built-ins.js';
import {
  usePresetStore,
  sanitizeStoredRegionPreset,
  sanitizeStoredEncounterPreset,
} from '../presets/preset-store.js';
import { BUILTIN_REGION_PRESETS, BUILTIN_ENCOUNTER_PRESETS } from '../presets/built-ins.js';
import { useTemplateStore, sanitizeStoredTemplate } from '../store/template-store.js';
import {
  useEditorStore,
  parseStoredHiddenIds,
  emptySelection,
} from '../store/editor-store.js';
import {
  useProjectStore,
  createEmptyProject,
  normalizeProjectShape,
  attemptCrashRecovery,
  writeAutoSave,
  clearAutoSave,
  stopAutoSave,
  clearLastAutoSaveError,
  MAX_MAP_GRID_DIM,
} from '../store/project-store.js';
import {
  parseProjectBundle,
  prepareProjectImport,
  extractDependencies,
  serializeProject,
} from '../projects/bundle.js';
import { safeExtractDependencies } from '../panels/import-modal-helpers.js';
import { countContent } from '../panels/TemplateManager.js';
import {
  ErrorBoundary,
  describeProjectPreservationStatus,
  buildEmergencyProjectBackup,
} from '../ErrorBoundary.js';
import {
  MAX_JSON_UPLOAD_BYTES,
  WARN_INLINE_DATA_URL_BYTES,
  MAX_INLINE_DATA_URL_BYTES,
  validateJsonUploadFile,
  checkInlineAssetPath,
} from '../file-load.js';
import {
  MIN_ZOOM,
  MAX_ZOOM,
  MAX_PAN,
  DEFAULT_VIEWPORT,
  sanitizeViewport,
  computeWheelZoomDelta,
  fitBoundsToViewport,
  centerOnPoint,
  zoomAtPoint,
} from '../viewport.js';
import {
  clearTileImageCache,
  computeVisibleGridRange,
  renderTileCellToContext,
  fallbackTileColor,
  type TileImageCacheEntry,
} from '../tile-render.js';
import {
  runEngineExport,
  runUnrealExport,
  runGodotExport,
  createScopedExportSession,
  type ExportCallbacks,
} from '../panels/export-handlers.js';
import { downloadReviewMarkdown } from '../panels/SearchOverlay.js';
import { getCommandById } from '../command-registry.js';
import { buildExecuteStores } from '../speed-panel-execute.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const readSrc = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');

const storageMap = new Map<string, string>();
const defaultStorage: Storage = {
  getItem: (k: string) => storageMap.get(k) ?? null,
  setItem: (k: string, v: string) => { storageMap.set(k, String(v)); },
  removeItem: (k: string) => { storageMap.delete(k); },
  clear: () => { storageMap.clear(); },
  key: (i: number) => [...storageMap.keys()][i] ?? null,
  get length() { return storageMap.size; },
};

describe('Wave 9 editor Stage B proactive robustness fixes', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: defaultStorage,
      writable: true,
      configurable: true,
    });
    storageMap.clear();
    stopAutoSave();
    clearLastAutoSaveError();
    useKitStore.setState({ kits: [...BUILTIN_KITS] });
    usePresetStore.setState({
      regionPresets: [...BUILTIN_REGION_PRESETS],
      encounterPresets: [...BUILTIN_ENCOUNTER_PRESETS],
    });
    useTemplateStore.setState({ templates: [] });
    useProjectStore.setState({
      project: createEmptyProject(),
      dirty: false,
      undoStack: [],
      redoStack: [],
      loadGeneration: 0,
    });
    useEditorStore.setState({
      viewport: { ...DEFAULT_VIEWPORT },
      hasExported: false,
      selection: emptySelection(),
      hiddenIds: new Set<string>(),
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: defaultStorage,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('F-0f38470f: blocked localStorage (SecurityError / undefined) falls back cleanly with reset:false and never throws unguarded removeItem', () => {
    let removeCalls = 0;
    const securityBlockedStorage = {
      getItem: () => {
        const err = new Error('Access is denied for this document.');
        err.name = 'SecurityError';
        throw err;
      },
      setItem: () => {
        const err = new Error('Access is denied.');
        err.name = 'SecurityError';
        throw err;
      },
      removeItem: () => {
        removeCalls += 1;
        const err = new Error('Access is denied.');
        err.name = 'SecurityError';
        throw err;
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: securityBlockedStorage,
      writable: true,
      configurable: true,
    });

    expect(() => useKitStore.getState().loadKits()).not.toThrow();
    expect(useKitStore.getState().loadKits()).toEqual({ reset: false });
    expect(useKitStore.getState().kits.length).toBe(BUILTIN_KITS.length);

    expect(() => usePresetStore.getState().loadPresets()).not.toThrow();
    expect(usePresetStore.getState().loadPresets()).toEqual({ reset: false });
    expect(usePresetStore.getState().regionPresets.length).toBe(BUILTIN_REGION_PRESETS.length);

    expect(() => useTemplateStore.getState().loadTemplates()).not.toThrow();
    expect(useTemplateStore.getState().loadTemplates()).toEqual({ reset: false });
    expect(removeCalls).toBe(0);

    // Corrupted JSON path still reports reset:true and guards removeItem if removeItem throws
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => '{bad-json',
        setItem: () => {},
        removeItem: () => { throw new Error('SecurityError on removeItem'); },
      },
      writable: true,
      configurable: true,
    });
    expect(useKitStore.getState().loadKits()).toEqual({ reset: true });
    expect(usePresetStore.getState().loadPresets()).toEqual({ reset: true });
    expect(useTemplateStore.getState().loadTemplates()).toEqual({ reset: true });
  });

  it('F-ffc2131f: persisted kit, template, preset, and hiddenIds readers sanitize entries and normalize stored projects', () => {
    storageMap.set('world-forge-kits', JSON.stringify({
      kits: [
        null,
        'not-an-object',
        { id: '', name: 'Missing ID', project: { id: 'p', name: 'P' } },
        {
          id: 'kit-legacy-1',
          name: 'Legacy Kit',
          modes: ['dungeon', 42, 'not-a-mode'],
          tags: ['crypt', null],
          presetRefs: 'bad',
          guideHints: { step1: { label: 'Step', description: 'Hint' }, bad: 123 },
          project: { id: 'legacy-proj', name: 'Legacy World' }, // missing zones/entities/etc.
        },
      ],
    }));
    const kitLoad = useKitStore.getState().loadKits();
    expect(kitLoad.reset).toBe(false);
    const loadedKit = useKitStore.getState().kits.find((k) => k.id === 'kit-legacy-1');
    expect(loadedKit).toBeDefined();
    expect(loadedKit!.modes).toEqual(['dungeon']);
    expect(loadedKit!.tags).toEqual(['crypt']);
    expect(() => countContent(loadedKit!.project)).not.toThrow();
    expect(sanitizeStoredKit(null)).toBeNull();

    storageMap.set('world-forge-templates', JSON.stringify([
      null,
      { id: 'tpl-bad', name: 'No Project', project: null },
      { id: 'tpl-1', name: 'Legacy Template', project: { id: 'tp', name: 'TP' } },
    ]));
    const tplLoad = useTemplateStore.getState().loadTemplates();
    expect(tplLoad.reset).toBe(false);
    expect(useTemplateStore.getState().templates).toHaveLength(1);
    expect(() => countContent(useTemplateStore.getState().templates[0].project)).not.toThrow();
    expect(sanitizeStoredTemplate('bad')).toBeNull();

    storageMap.set('world-forge-presets', JSON.stringify({
      regionPresets: [
        null,
        { id: 'rp-1', name: 'Saved Region', tags: ['urban', 123], modes: ['district', 'bogus'] },
      ],
      encounterPresets: [
        { id: 'ep-missing-type', name: 'Broken Encounter' }, // missing encounterType -> dropped
        { id: 'ep-1', name: 'Saved Ambush', encounterType: 'ambush', tags: ['night', null], probability: 5 },
      ],
    }));
    const presetLoad = usePresetStore.getState().loadPresets();
    expect(presetLoad.reset).toBe(false);
    const rp = usePresetStore.getState().regionPresets.find((p) => p.id === 'rp-1');
    const ep = usePresetStore.getState().encounterPresets.find((p) => p.id === 'ep-1');
    expect(rp?.tags).toEqual(['urban']);
    expect(rp?.modes).toEqual(['district']);
    expect(usePresetStore.getState().encounterPresets.find((p) => p.id === 'ep-missing-type')).toBeUndefined();
    expect(ep?.tags).toEqual(['night']);
    expect(ep?.probability).toBe(1);
    expect(sanitizeStoredRegionPreset(null)).toBeNull();
    expect(sanitizeStoredEncounterPreset({ id: 'x', name: 'y' })).toBeNull();

    // wf-hidden-ids: JSON string must not split into single-char IDs
    expect([...parseStoredHiddenIds('"zone-1"')]).toEqual([]);
    expect([...parseStoredHiddenIds(JSON.stringify([123, null, 'zone-1', {}, 'entity-2']))]).toEqual(['zone-1', 'entity-2']);
  });

  it('F-dfc0fcf0: normalizeProjectShape filters non-objects across collections, loadProject/attemptCrashRecovery reject { zones: [null] } without wiping autosave, and parseProjectBundle sanitizes summary/dependencies', () => {
    const normalized = normalizeProjectShape({
      id: 'p-mixed',
      name: 'Mixed',
      zones: [
        null,
        42,
        { id: 'z1', name: 'Hall', gridX: NaN, gridY: 2, gridWidth: 5, gridHeight: 4, neighbors: [null, 'z2'], hazards: null },
      ],
      connections: [null, { fromZoneId: 'z1', toZoneId: 'z2', bidirectional: true }],
      districts: [null, { id: 'd1', name: 'Ward', zoneIds: [null, 'z1'] }],
      entityPlacements: [null, { entityId: 'e1', zoneId: 'z1', role: 'npc' }],
      landmarks: [null, { id: 'l1', name: 'Statue', zoneId: 'z1', gridX: Infinity, gridY: 1 }],
      spawnPoints: [null, { id: 'sp1', zoneId: 'z1', gridX: 1, gridY: 1, isDefault: true }],
      tileLayers: [null, { id: 'tl1', name: 'Ground', zIndex: 0, tiles: [null, { tileId: 't1', gridX: 0, gridY: 0 }] }],
      tilesets: [null, { id: 'ts1', name: 'Stone', tileWidth: 32, tileHeight: 32, tiles: [null, { id: 't1', row: 0, col: 0, tags: null }] }],
      ambientLayers: [null, { id: 'al1', name: 'Fog', zoneIds: 'not-array' }],
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.zones).toHaveLength(1);
    expect(normalized!.zones[0].gridX).toBe(0);
    expect(normalized!.zones[0].neighbors).toEqual(['z2']);
    expect(normalized!.districts[0].zoneIds).toEqual(['z1']);
    expect(normalized!.tileLayers[0].tiles).toHaveLength(1);
    expect(normalized!.tilesets[0].tiles).toHaveLength(1);
    expect(normalized!.ambientLayers[0].zoneIds).toEqual([]);
    expect(() => validateProject(normalized!)).not.toThrow();

    // { zones: [null] } must be rejected by loadProject and preserve wf-autosave + wf-autosave-history
    const current = useProjectStore.getState().project;
    current.name = 'Safe Active Project';
    expect(useProjectStore.getState().loadProject({ zones: [null] } as unknown as WorldProject)).toBe(false);
    expect(useProjectStore.getState().project.name).toBe('Safe Active Project');

    storageMap.set('wf-autosave', JSON.stringify({ project: { zones: [null] }, timestamp: Date.now() }));
    storageMap.set('wf-autosave-history', JSON.stringify([{ project: { id: 'hist-1', name: 'Prior Good' }, timestamp: Date.now() }]));
    const outcome = attemptCrashRecovery();
    expect(outcome).toEqual({ attempted: true, loaded: false, status: 'needs-rescue' });
    expect(storageMap.has('wf-autosave')).toBe(true);
    expect(storageMap.has('wf-autosave-history')).toBe(true);

    // parseProjectBundle sanitizes non-primitive summary & dependencies fields
    const sample = SAMPLE_WORLDS[0].project;
    const rawBundle = {
      ...serializeProject(sample),
      summary: { zones: { bad: true }, districts: 'oops', entities: 3 },
      dependencies: { kitName: { nested: true }, kitSource: ['bad'], assetPackIds: [123, null, 'pack-a'] },
    };
    const parsed = parseProjectBundle(rawBundle);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(typeof parsed.bundle.summary.zones).toBe('number');
      expect(parsed.bundle.summary.zones).toBe(sample.zones.length);
      expect(parsed.bundle.summary.entities).toBe(3);
      expect(parsed.bundle.dependencies.kitName).toBeUndefined();
      expect(parsed.bundle.dependencies.kitSource).toBeUndefined();
      expect(parsed.bundle.dependencies.assetPackIds).toEqual(['pack-a']);

      const imported = prepareProjectImport(rawBundle);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        const deps = safeExtractDependencies(extractDependencies, imported.bundle);
        expect(deps?.kitRef).toBeUndefined();
      }
    }
  });

  it('F-a88ad0a9: ErrorBoundary verifies real autosave state, offers emergency JSON backup, cleans timers, and App wires scoped boundaries + unmount flush', () => {
    // 1. Clean state with no wf-autosave: does NOT falsely claim preserved in local storage
    clearAutoSave();
    expect(describeProjectPreservationStatus()).not.toContain('Your project data is preserved in local storage.');

    // 2. Dirty state with no wf-autosave: warns unsaved changes are not in local storage
    useProjectStore.getState().updateProject((p) => ({ ...p, name: 'Unsaved Boss Arena' }));
    expect(describeProjectPreservationStatus()).toContain('not saved in local storage');

    // 3. Fresh writeAutoSave: accurately confirms preservation
    const now = Date.now();
    writeAutoSave(useProjectStore.getState().project);
    expect(describeProjectPreservationStatus(now + 100)).toBe('Your project data is preserved in local storage.');

    // 4. Stale wf-autosave while dirty (>5s old): warns snapshot is older
    expect(describeProjectPreservationStatus(now + 30_000)).toContain('older auto-save snapshot');

    // 5. Blocked localStorage: handles SecurityError cleanly
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: () => { throw new Error('SecurityError'); } },
      writable: true,
      configurable: true,
    });
    expect(describeProjectPreservationStatus()).toContain('Local storage is unavailable');
    Object.defineProperty(globalThis, 'localStorage', { value: defaultStorage, writable: true, configurable: true });

    // 6. Emergency backup serializer & ErrorBoundary markup + lifecycle cleanup
    const backup = buildEmergencyProjectBackup();
    expect(backup).not.toBeNull();
    expect(backup!.filename).toBe('unsaved-boss-arena-backup.json');
    expect(JSON.parse(backup!.json).name).toBe('Unsaved Boss Arena');

    const fullBoundary = new ErrorBoundary({ children: createElement('div', null, 'App') });
    fullBoundary.state = {
      ...fullBoundary.state,
      ...(ErrorBoundary.getDerivedStateFromError(new Error('Panel exploded')) as Partial<typeof fullBoundary.state>),
    };
    const fullHtml = renderToStaticMarkup(fullBoundary.render() as ReactElement);
    expect(fullHtml).toContain('Download Project Backup (.json)');
    expect(fullHtml).toContain('data-testid="error-download-backup"');

    const panelBoundary = new ErrorBoundary({
      variant: 'panel',
      surfaceName: 'Review panel',
      children: createElement('div', null, 'Panel'),
    });
    panelBoundary.state = {
      ...panelBoundary.state,
      ...(ErrorBoundary.getDerivedStateFromError(new Error('Panel exploded')) as Partial<typeof panelBoundary.state>),
    };
    const panelHtml = renderToStaticMarkup(panelBoundary.render() as ReactElement);
    expect(panelHtml).toContain('Review panel encountered an error');
    expect(panelHtml).toContain('Download Project Backup (.json)');

    // Instance lifecycle: componentDidCatch flushes dirty project, componentWillUnmount clears copy timer
    clearAutoSave();
    const inst = new ErrorBoundary({ children: null });
    inst.setState = ((updater: unknown) => {
      const patch = typeof updater === 'function' ? (updater as (s: typeof inst.state) => Partial<typeof inst.state>)(inst.state) : updater;
      inst.state = { ...inst.state, ...(patch as Partial<typeof inst.state>) };
    }) as typeof inst.setState;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    inst.componentDidCatch(new Error('render fail'), { componentStack: '\n  at Panel' });
    errSpy.mockRestore();
    expect(storageMap.has('wf-autosave')).toBe(true);
    expect(() => inst.componentWillUnmount()).not.toThrow();

    // App.tsx flushes before stopAutoSave and wraps Canvas / tab panel / ModalLayer in scoped boundaries
    const appSrc = readSrc('../App.tsx');
    expect(appSrc).toMatch(/flushAutoSaveIfDirty\(\);\s*stopAutoSave\(\);/);
    expect(appSrc).toContain('surfaceName="Canvas"');
    expect(appSrc).toContain('surfaceName="Modal dialog"');
  });

  it('F-e88cd381: drawTileCell guards broken images with fallback rect, grid loop culls to viewport, normalizeMap caps grid size, and tileImages cache clears handlers', () => {
    const capped = normalizeProjectShape({
      id: 'huge-map',
      name: 'Huge',
      map: { id: 'm1', name: 'M', description: '', tileSize: 32, gridWidth: 500_000, gridHeight: 500_000 },
    });
    expect(capped!.map.gridWidth).toBe(MAX_MAP_GRID_DIM);
    expect(capped!.map.gridHeight).toBe(MAX_MAP_GRID_DIM);

    // Grid culling on a 4096x4096 map with a 640x480 viewport only visits visible indices
    const range = computeVisibleGridRange(4096, 4096, 32, 320, 640, 320 + 640, 640 + 480, 1);
    expect(range).not.toBeNull();
    expect(range!.startX).toBe(10);
    expect(range!.endX).toBe(30);
    expect(range!.startY).toBe(20);
    expect(range!.endY).toBe(35);
    // Entirely off-screen viewport returns null (0 lines drawn)
    expect(computeVisibleGridRange(100, 100, 32, 5000, 5000, 6000, 6000, 1)).toBeNull();

    // Broken 0-dimension image & throwing drawImage fall back to fallbackTileColor
    const fillRectCalls: Array<[number, number, number, number]> = [];
    let failedCallbacks = 0;
    const mockCtx = {
      globalAlpha: 1,
      fillStyle: '',
      drawImage: () => { throw new Error('InvalidStateError'); },
      fillRect: (x: number, y: number, w: number, h: number) => { fillRectCalls.push([x, y, w, h]); },
    };
    const def = { col: 1, row: 2, opacity: 0.8, tags: ['water'] };
    const tileset = { tileWidth: 32, tileHeight: 32 };

    // Case 1: 0-dimension SVG / unloaded image
    renderTileCellToContext(
      mockCtx,
      def,
      tileset,
      { naturalWidth: 0, naturalHeight: 0 } as unknown as HTMLImageElement,
      64,
      96,
      32,
      () => { failedCallbacks += 1; },
    );
    expect(fillRectCalls).toHaveLength(1);
    expect(mockCtx.fillStyle).toBe(fallbackTileColor(['water']));
    expect(mockCtx.globalAlpha).toBe(1);

    // Case 2: positive dimensions, but drawImage throws DOMException -> caught, fallback drawn, onImageError fired
    renderTileCellToContext(
      mockCtx,
      def,
      tileset,
      { naturalWidth: 128, naturalHeight: 128 } as unknown as HTMLImageElement,
      64,
      96,
      32,
      () => { failedCallbacks += 1; },
    );
    expect(fillRectCalls).toHaveLength(2);
    expect(failedCallbacks).toBe(1);

    // tileImages cache clear & prune detaches handlers
    const imgA = { onload: () => {}, onerror: () => {} } as unknown as HTMLImageElement;
    const imgB = { onload: () => {}, onerror: () => {} } as unknown as HTMLImageElement;
    const cache = new Map<string, TileImageCacheEntry>([
      ['tiles/keep.png', { img: imgA, loaded: true }],
      ['tiles/stale.png', { img: imgB, loaded: true }],
    ]);
    clearTileImageCache(cache, new Set(['tiles/keep.png']));
    expect(cache.has('tiles/keep.png')).toBe(true);
    expect(cache.has('tiles/stale.png')).toBe(false);
    expect(imgB.onload).toBeNull();
    expect(imgB.onerror).toBeNull();

    clearTileImageCache(cache);
    expect(cache.size).toBe(0);
    expect(imgA.onload).toBeNull();
    expect(imgA.onerror).toBeNull();
  });

  it('F-bafc18ff: JSON file upload size guard, App activeReaderRef superseding, and inline data: URL bounds', () => {
    expect(validateJsonUploadFile({ name: 'ok.json', size: MAX_JSON_UPLOAD_BYTES })).toBeNull();
    const oversizeMsg = validateJsonUploadFile({ name: 'giant.json', size: MAX_JSON_UPLOAD_BYTES + 1024 });
    expect(oversizeMsg).toContain('giant.json');
    expect(oversizeMsg).toContain('25 MB');

    expect(checkInlineAssetPath('assets/hero.png')).toEqual({ ok: true });
    expect(checkInlineAssetPath('data:image/png;base64,AAAA')).toEqual({ ok: true });

    const warnUrl = `data:image/png;base64,${'A'.repeat(WARN_INLINE_DATA_URL_BYTES + 100)}`;
    const warnRes = checkInlineAssetPath(warnUrl);
    expect(warnRes.ok).toBe(true);
    if (warnRes.ok) expect(warnRes.warning).toContain('4.5 MB');

    const rejectUrl = `data:image/png;base64,${'A'.repeat(MAX_INLINE_DATA_URL_BYTES + 100)}`;
    const rejectRes = checkInlineAssetPath(rejectUrl);
    expect(rejectRes.ok).toBe(false);
    if (!rejectRes.ok) expect(rejectRes.error).toContain('localStorage quota');

    const appSrc = readSrc('../App.tsx');
    expect(appSrc).toContain('activeReaderRef');
    expect(appSrc).toContain('validateJsonUploadFile(file)');
    expect(appSrc).toContain('if (activeReaderRef.current !== reader) return;');
  });

  it('F-fccce68a: horizontal wheel scroll does not zoom and setViewport / viewport helpers clamp non-finite and out-of-range inputs', () => {
    // deltaY === 0 (horizontal pan) or non-finite deltaY -> 0 zoom delta
    expect(computeWheelZoomDelta(0, 0, 0.1)).toBe(0);
    expect(computeWheelZoomDelta(NaN, 0, 0.1)).toBe(0);
    expect(computeWheelZoomDelta(Infinity, 0, 0.1)).toBe(0);
    // Standard 100px scroll down -> -0.1; small trackpad tick -> proportional
    expect(computeWheelZoomDelta(100, 0, 0.1)).toBeCloseTo(-0.1, 6);
    expect(computeWheelZoomDelta(5, 0, 0.1)).toBeCloseTo(-0.005, 6);
    expect(Math.abs(computeWheelZoomDelta(10_000, 0, 0.1))).toBeCloseTo(0.3, 6);

    // editor-store setViewport rejects NaN/Infinity and clamps negative/zero/oversize zoom & pan bounds
    useEditorStore.getState().setViewport({ panX: 120, panY: -80, zoom: 2 });
    useEditorStore.getState().setViewport({ panX: NaN, panY: Infinity, zoom: NaN });
    expect(useEditorStore.getState().viewport).toEqual({ panX: 120, panY: -80, zoom: 2 });
    useEditorStore.getState().setViewport({ zoom: -5 });
    expect(useEditorStore.getState().viewport.zoom).toBe(MIN_ZOOM);

    useEditorStore.getState().setViewport({ panX: MAX_PAN * 10, panY: -MAX_PAN * 10, zoom: 999 });
    expect(useEditorStore.getState().viewport).toEqual({
      panX: MAX_PAN,
      panY: -MAX_PAN,
      zoom: MAX_ZOOM,
    });

    useEditorStore.getState().setViewport({ zoom: 0.001 });
    expect(useEditorStore.getState().viewport.zoom).toBe(MIN_ZOOM);

    // viewport.ts helpers survive zoom <= 0 and NaN inputs without poisoning state
    const centered = centerOnPoint(NaN, Infinity, 800, 600, 0);
    expect(Number.isFinite(centered.panX)).toBe(true);
    expect(Number.isFinite(centered.panY)).toBe(true);
    expect(centered.zoom).toBe(DEFAULT_VIEWPORT.zoom);

    const fitted = fitBoundsToViewport({ minX: NaN, minY: 0, maxX: 100, maxY: 100 }, 800, 600, NaN, NaN);
    expect(Number.isFinite(fitted.panX)).toBe(true);
    expect(Number.isFinite(fitted.zoom)).toBe(true);

    const zoomed = zoomAtPoint({ panX: NaN, panY: 0, zoom: 0 }, NaN, 300, NaN);
    expect(sanitizeViewport(zoomed)).toEqual(zoomed);
    expect(zoomed.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
  });

  it('F-2204c9c1: unmounting ExportModal mid-export revokes ObjectURLs cleanly, SearchOverlay checks download result before toasting, and export-summary reads live hasExported', async () => {
    const validProject = SAMPLE_WORLDS[2].project;
    const revoked: string[] = [];
    const origRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = ((u: string) => { revoked.push(u); }) as typeof URL.revokeObjectURL;

    try {
      let mounted = true;
      let fallbackSet: unknown = null;
      let finalStatus: string = 'idle';
      let exportedCount = 0;

      const baseCb: ExportCallbacks = {
        setErrors: () => {},
        setWarnings: () => {},
        setStatus: (s) => { finalStatus = s; },
        markExported: () => { exportedCount += 1; },
        setFallback: (fb) => { fallbackSet = fb; },
      };

      const session = createScopedExportSession(
        () => mounted,
        baseCb,
        async () => {
          // Simulate modal unmount while async worker serialization is in flight
          mounted = false;
          session.cancel();
          return 'blob:world-forge-unmounted-leak';
        },
      );

      await runEngineExport(validProject, session.cb, session.env);
      expect(revoked).toContain('blob:world-forge-unmounted-leak');
      expect(fallbackSet).toBeNull();
      expect(exportedCount).toBe(0);
      expect(finalStatus).toBe('exporting');

      // Verify runUnrealExport and runGodotExport honor cancellation too
      await runUnrealExport(validProject, session.cb, session.env);
      await runGodotExport(validProject, session.cb, session.env);
      expect(exportedCount).toBe(0);
    } finally {
      URL.revokeObjectURL = origRevoke;
    }

    // SearchOverlay downloadReviewMarkdown only fires success toast when download succeeds
    const toasts: Array<{ msg: string; kind: string }> = [];
    const fakeToast = ((msg: string, kind = 'info') => {
      toasts.push({ msg, kind });
      return 't1';
    }) as unknown as typeof import('../ui/Toast.js').pushToast;

    const failedDl = await downloadReviewMarkdown(validProject, async () => false, fakeToast);
    expect(failedDl.ok).toBe(false);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('error');

    toasts.length = 0;
    const okDl = await downloadReviewMarkdown(validProject, async () => true, fakeToast);
    expect(okDl.ok).toBe(true);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('success');
    expect(toasts[0].msg).toContain(okDl.filename);

    // command-registry export-summary reflects live useEditorStore.getState().hasExported
    useProjectStore.getState().loadProject(validProject);
    useEditorStore.setState({ hasExported: true });
    let capturedMd = '';
    const cmd = getCommandById('export-summary')!;
    const res = cmd.run({
      hit: null,
      selection: emptySelection(),
      project: validProject,
      stores: {
        ...buildExecuteStores(),
        downloadFile: (_fn, content) => { capturedMd = content; },
      },
    });
    expect(res.executed).toBe(true);
    expect(capturedMd).toContain('- **Exported:** Yes');
  });
});
