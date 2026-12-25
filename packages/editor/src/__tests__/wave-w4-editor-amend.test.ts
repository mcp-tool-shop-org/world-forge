// wave-w4-editor-amend.test.ts — targeted regression tests for Wave 4 editor findings:
// F-a0b9740f, F-adb5a84f, F-b9f8aa6d, F-d8b58457.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { District, WorldProject } from '@world-forge/schema';
import {
  useProjectStore,
  createEmptyProject,
  writeAutoSave,
  clearAutoSave,
  recoverAutoSave,
  getAutoSaveRecoveryStatus,
  attemptCrashRecovery,
  getTabAutoSaveBackups,
  recoverTabAutoSave,
  pruneStaleTabAutoSaves,
  takeOverAutoSaveInThisTab,
  getCrossTabConflict,
  clearCrossTabConflict,
  getLastAutoSaveError,
  clearLastAutoSaveError,
  stopAutoSave,
} from '../store/project-store.js';
import {
  SPEED_PANEL_STATE_V2_KEY,
  loadSpeedPanelStateV2,
  pruneAdaptiveHistory,
  useSpeedPanelPins,
} from '../store/speed-panel-store.js';
import { sanitizeStoredKit } from '../kits/kit-store.js';
import { EditKitModal, cleanGuideHints } from '../panels/EditKitModal.js';
import { applyRegionPresetToProject } from '../project-ops.js';
import { buildRegionPresetFromDistrict } from '../preset-actions.js';
import type { RegionPreset } from '../presets/types.js';
import { setTabSessionIdForTest, resetStorageWarningFlagsForTest } from '../storage-safety.js';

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

function expectNoDangerousOwnKeys(obj: object) {
  expect(Object.getPrototypeOf(obj)).toBe(Object.prototype);
  expect(Object.prototype.hasOwnProperty.call(obj, '__proto__')).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(obj, 'constructor')).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(obj, 'prototype')).toBe(false);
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
});

afterEach(() => {
  stopAutoSave();
  vi.restoreAllMocks();
});

// ── F-a0b9740f: Speed Panel prototype-key filtering ──────────────────────────
describe('F-a0b9740f: speed-panel-store filters dangerous prototype keys', () => {
  it('strips __proto__, constructor, and prototype from v2 frecency and adaptiveHistory on load', () => {
    const crafted = `{
      "version": 2,
      "pinnedIds": [],
      "recentIds": ["__proto__", "constructor", "prototype", "undo"],
      "frecency": {
        "__proto__": { "score": 99, "lastUsedAt": 1000, "count": 5 },
        "constructor": { "score": 50, "lastUsedAt": 1000, "count": 2 },
        "prototype": { "score": 40, "lastUsedAt": 1000, "count": 1 },
        "undo": { "score": 3, "lastUsedAt": 1000, "count": 1 }
      },
      "adaptiveHistory": {
        "__proto__": { "commandId": "evil", "score": 99, "lastUsedAt": 1000 },
        "constructor": { "commandId": "evil", "score": 50, "lastUsedAt": 1000 },
        "prototype": { "commandId": "evil", "score": 40, "lastUsedAt": 1000 },
        "zone": { "commandId": "add-zone", "score": 5, "lastUsedAt": 1000 }
      },
      "groups": [],
      "macros": [],
      "showRecents": true
    }`;
    ls.map.set(SPEED_PANEL_STATE_V2_KEY, crafted);

    const state = loadSpeedPanelStateV2(1000);
    expectNoDangerousOwnKeys(state.frecency);
    expectNoDangerousOwnKeys(state.adaptiveHistory);
    expect(Object.keys(state.frecency)).toEqual(['undo']);
    expect(Object.keys(state.adaptiveHistory)).toEqual(['zone']);
    expect(state.adaptiveHistory.zone.commandId).toBe('add-zone');
  });

  it('strips dangerous keys in legacy seedFrecencyFromRecents path', () => {
    ls.map.set('world-forge-speed-panel-recents', JSON.stringify(['__proto__', 'constructor', 'prototype', 'save']));
    const state = loadSpeedPanelStateV2(5000);
    expectNoDangerousOwnKeys(state.frecency);
    expect(Object.keys(state.frecency)).toEqual(['save']);
  });

  it('pruneAdaptiveHistory strips dangerous keys under and over maxEntries and ignores dangerous pinnedKey', () => {
    const raw = JSON.parse(`{
      "__proto__": { "commandId": "evil", "score": 999, "lastUsedAt": 9999 },
      "constructor": { "commandId": "evil", "score": 500, "lastUsedAt": 9999 },
      "prototype": { "commandId": "evil", "score": 400, "lastUsedAt": 9999 },
      "a": { "commandId": "cmd-a", "score": 10, "lastUsedAt": 1000 },
      "b": { "commandId": "cmd-b", "score": 5, "lastUsedAt": 1000 }
    }`);

    const underCap = pruneAdaptiveHistory(raw, 1000, 10, '__proto__');
    expectNoDangerousOwnKeys(underCap);
    expect(Object.keys(underCap).sort()).toEqual(['a', 'b']);

    const overCap = pruneAdaptiveHistory(raw, 1000, 1, '__proto__');
    expectNoDangerousOwnKeys(overCap);
    expect(Object.keys(overCap)).toEqual(['a']);
  });

  it('addRecent and recordCommandUsage do not write dangerous keys into frecency or adaptiveHistory', () => {
    const prevFrecency = useSpeedPanelPins.getState().frecency;
    const prevAdaptive = useSpeedPanelPins.getState().adaptiveHistory;

    useSpeedPanelPins.getState().addRecent('__proto__', 1000);
    useSpeedPanelPins.getState().addRecent('constructor', 1000);
    useSpeedPanelPins.getState().recordCommandUsage('prototype', '__proto__', 1000);

    const next = useSpeedPanelPins.getState();
    expectNoDangerousOwnKeys(next.frecency);
    expectNoDangerousOwnKeys(next.adaptiveHistory);

    // Restore store snapshot
    useSpeedPanelPins.setState({ frecency: prevFrecency, adaptiveHistory: prevAdaptive });
  });
});

// ── F-adb5a84f: Kit guideHints prototype-key filtering ───────────────────────
describe('F-adb5a84f: kit-store and EditKitModal filter dangerous guideHints keys', () => {
  it('sanitizeStoredKit drops __proto__, constructor, and prototype from guideHints', () => {
    const rawKit = JSON.parse(`{
      "id": "custom-1",
      "name": "Custom Kit",
      "modes": ["dungeon"],
      "tags": [],
      "project": { "id": "p1", "name": "World", "zones": [] },
      "presetRefs": { "region": [], "encounter": [] },
      "guideHints": {
        "__proto__": { "label": "bad", "description": "pwn" },
        "constructor": { "label": "bad", "description": "pwn" },
        "prototype": { "label": "bad", "description": "pwn" },
        "district": { "label": "Region", "description": "Add a district" }
      }
    }`);

    const clean = sanitizeStoredKit(rawKit);
    expect(clean).not.toBeNull();
    expectNoDangerousOwnKeys(clean!.guideHints);
    expect(Object.keys(clean!.guideHints)).toEqual(['district']);
    expect(clean!.guideHints.district).toEqual({ label: 'Region', description: 'Add a district' });
  });

  it('cleanGuideHints drops dangerous keys and blank entries while trimming valid entries', () => {
    const rawHints = JSON.parse(`{
      "__proto__": { "label": "bad", "description": "pwn" },
      "constructor": { "label": "bad", "description": "pwn" },
      "prototype": { "label": "bad", "description": "pwn" },
      "empty": { "label": "   ", "description": "" },
      "zone": { "label": " Area ", "description": " Create an area " }
    }`);

    const cleaned = cleanGuideHints(rawHints);
    expectNoDangerousOwnKeys(cleaned);
    expect(Object.keys(cleaned)).toEqual(['zone']);
    expect(cleaned.zone).toEqual({ label: 'Area', description: 'Create an area' });

    const kit = sanitizeStoredKit({
      id: 'k-modal',
      name: 'Modal Kit',
      modes: ['dungeon'],
      tags: [],
      project: createEmptyProject(),
      presetRefs: { region: [], encounter: [] },
      guideHints: rawHints,
    })!;
    expect(() => renderToStaticMarkup(React.createElement(EditKitModal, { kit, onClose: () => {} }))).not.toThrow();
  });
});

// ── F-b9f8aa6d: Per-tab conflict backup cleanup, recovery & stale pruning ────
describe('F-b9f8aa6d: wf-autosave-tab-* lifecycle, recovery fallback, and quota pruning', () => {
  it('takeOverAutoSaveInThisTab removes wf-autosave-tab-<tabId> without prior clearAutoSave', () => {
    setTabSessionIdForTest('tab-a');
    writeAutoSave({ ...createEmptyProject(), id: 'wa', name: 'Tab A World' });

    setTabSessionIdForTest('tab-b');
    const projB = { ...createEmptyProject(), id: 'wb', name: 'Tab B World' };
    useProjectStore.setState({ project: projB, dirty: true, revision: 3 });
    writeAutoSave(projB, 3);

    expect(ls.map.has('wf-autosave-tab-tab-b')).toBe(true);
    expect(getCrossTabConflict()?.otherTabId).toBe('tab-a');

    // Direct takeover (without clearAutoSave first) must delete the per-tab backup slot
    takeOverAutoSaveInThisTab();
    expect(ls.map.has('wf-autosave-tab-tab-b')).toBe(false);
    expect(getCrossTabConflict()).toBeNull();
    expect(recoverAutoSave()?.name).toBe('Tab B World');
  });

  it('exposes getTabAutoSaveBackups / recoverTabAutoSave and falls back on missing primary without masking needs-rescue', () => {
    setTabSessionIdForTest('tab-b');
    const backupB = { ...createEmptyProject(), id: 'wb', name: 'Tab B Backup' };
    ls.map.set('wf-autosave-tab-tab-b', JSON.stringify({ project: backupB, timestamp: 2000, tabId: 'tab-b' }));
    ls.map.set('wf-autosave-tab-tab-c', JSON.stringify({
      project: { ...createEmptyProject(), id: 'wc', name: 'Tab C Backup' },
      timestamp: 3000,
      tabId: 'tab-c',
    }));

    const backups = getTabAutoSaveBackups();
    expect(backups.map((b) => b.projectName)).toEqual(['Tab C Backup', 'Tab B Backup']);
    expect(recoverTabAutoSave('tab-b')?.name).toBe('Tab B Backup');

    // Primary absent -> recovery falls back to this tab's conflict backup
    expect(getAutoSaveRecoveryStatus()).toBe('recoverable');
    expect(recoverAutoSave()?.name).toBe('Tab B Backup');
    const outcome = attemptCrashRecovery();
    expect(outcome).toEqual({ attempted: true, loaded: true, status: 'recoverable' });
    expect(useProjectStore.getState().project.name).toBe('Tab B Backup');
    expect(useProjectStore.getState().dirty).toBe(true);

    // Corrupt primary -> still needs-rescue (do NOT mask corruption with tab backup)
    ls.map.set('wf-autosave', '{not-valid-json');
    expect(getAutoSaveRecoveryStatus()).toBe('needs-rescue');
    expect(recoverAutoSave()).toBeNull();
  });

  it('prunes corrupt and expired tab backup slots at boot and retries on quota failure', () => {
    const now = Date.now();
    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
    const oneHourAgo = now - 60 * 60 * 1000;

    setTabSessionIdForTest('tab-current');
    ls.map.set('wf-autosave-tab-stale', JSON.stringify({
      project: { ...createEmptyProject(), id: 'old', name: 'Stale' },
      timestamp: eightDaysAgo,
      tabId: 'stale',
    }));
    ls.map.set('wf-autosave-tab-corrupt', '{broken');
    ls.map.set('wf-autosave-tab-fresh', JSON.stringify({
      project: { ...createEmptyProject(), id: 'fresh', name: 'Fresh' },
      timestamp: oneHourAgo,
      tabId: 'fresh',
    }));
    ls.map.set('wf-autosave-tab-tab-current', JSON.stringify({
      project: { ...createEmptyProject(), id: 'mine', name: 'Mine' },
      timestamp: eightDaysAgo,
      tabId: 'tab-current',
    }));

    expect(pruneStaleTabAutoSaves(now)).toBe(2);
    expect(ls.map.has('wf-autosave-tab-stale')).toBe(false);
    expect(ls.map.has('wf-autosave-tab-corrupt')).toBe(false);
    expect(ls.map.has('wf-autosave-tab-fresh')).toBe(true);
    expect(ls.map.has('wf-autosave-tab-tab-current')).toBe(true);

    // Re-seed stale slot, then simulate quota error on primary write until stale slot is pruned
    ls.map.set('wf-autosave-tab-stale-2', JSON.stringify({
      project: { ...createEmptyProject(), id: 'old2', name: 'Stale 2' },
      timestamp: eightDaysAgo,
      tabId: 'stale-2',
    }));
    const origSetItem = ls.storage.setItem;
    let firstPrimaryAttempt = true;
    ls.storage.setItem = (k: string, v: string) => {
      if (k === 'wf-autosave' && firstPrimaryAttempt) {
        firstPrimaryAttempt = false;
        throw { name: 'QuotaExceededError', code: 22, message: 'quota exceeded' };
      }
      origSetItem(k, v);
    };

    writeAutoSave({ ...createEmptyProject(), id: 'p-ok', name: 'Recovered Save' });
    expect(ls.map.has('wf-autosave-tab-stale-2')).toBe(false);
    expect(ls.map.has('wf-autosave-tab-tab-current')).toBe(false); // cleared on primary success
    expect(recoverAutoSave()?.name).toBe('Recovered Save');
    expect(getLastAutoSaveError()).toBeNull();
  });

  it('surfaces error instead of silently swallowing when conflicted tab backup write fails', () => {
    setTabSessionIdForTest('tab-a');
    writeAutoSave({ ...createEmptyProject(), id: 'wa', name: 'Tab A World' });

    setTabSessionIdForTest('tab-b');
    ls.storage.setItem = () => {
      throw { name: 'QuotaExceededError', code: 22, message: 'quota full' };
    };

    writeAutoSave({ ...createEmptyProject(), id: 'wb', name: 'Tab B World' });
    expect(getCrossTabConflict()?.otherTabId).toBe('tab-a');
    expect(getLastAutoSaveError()?.toLowerCase()).toContain('tab conflict backup');
  });
});

// ── F-d8b58457: Guard optional district baseMetrics & economyProfile ─────────
describe('F-d8b58457: applyRegionPresetToProject and buildRegionPresetFromDistrict tolerate missing fields', () => {
  const samplePreset: RegionPreset = {
    id: 'preset-market',
    name: 'Market Preset',
    description: 'Market template',
    tags: ['market'],
    builtIn: false,
    regionTags: ['trade', 'busy'],
    controllingFaction: 'merchants',
    baseMetrics: { commerce: 85, morale: 60 },
    economyProfile: { supplyCategories: ['food', 'cloth'], scarcityDefaults: { food: 0.4 } },
    factionPresences: [],
    pressureHotspots: [],
  };

  function makeUnnormalizedProject(districtPatch: Partial<District> = {}): WorldProject {
    const project = createEmptyProject();
    project.districts = [{
      id: 'd1',
      name: 'Bare District',
      zoneIds: [],
      tags: undefined as unknown as string[],
      baseMetrics: undefined as unknown as District['baseMetrics'],
      economyProfile: undefined as unknown as District['economyProfile'],
      ...districtPatch,
    }];
    return project;
  }

  it('applyRegionPresetToProject succeeds in merge and overwrite modes without economyProfile or baseMetrics', () => {
    const merged = applyRegionPresetToProject(makeUnnormalizedProject(), 'd1', samplePreset, 'merge');
    expect(merged.applied).toBe(true);
    expect(merged.project.districts[0].baseMetrics).toEqual({ commerce: 50, morale: 50, safety: 50, stability: 50 });
    expect(merged.project.districts[0].economyProfile).toEqual({
      supplyCategories: ['food', 'cloth'],
      scarcityDefaults: { food: 0.4 },
    });
    expect(merged.project.districts[0].tags).toEqual(['trade', 'busy']);

    const overwritten = applyRegionPresetToProject(makeUnnormalizedProject(), 'd1', samplePreset, 'overwrite');
    expect(overwritten.applied).toBe(true);
    expect(overwritten.project.districts[0].baseMetrics).toEqual({ commerce: 85, morale: 60, safety: 50, stability: 50 });
    expect(overwritten.project.districts[0].economyProfile).toEqual({
      supplyCategories: ['food', 'cloth'],
      scarcityDefaults: { food: 0.4 },
    });

    // Malformed non-array supplyCategories / non-object scarcityDefaults
    const malformed = applyRegionPresetToProject(
      makeUnnormalizedProject({
        economyProfile: {
          supplyCategories: 'not-an-array' as unknown as string[],
          scarcityDefaults: ['bad'] as unknown as Record<string, number>,
        },
      }),
      'd1',
      samplePreset,
      'merge',
    );
    expect(malformed.project.districts[0].economyProfile).toEqual({
      supplyCategories: ['food', 'cloth'],
      scarcityDefaults: { food: 0.4 },
    });
  });

  it('buildRegionPresetFromDistrict defaults missing/malformed baseMetrics and economyProfile', () => {
    const project = makeUnnormalizedProject();
    const built = buildRegionPresetFromDistrict(project, project.districts[0]);
    expect(built.tags).toEqual([]);
    expect(built.regionTags).toEqual([]);
    expect(built.baseMetrics).toEqual({ commerce: 50, morale: 50, safety: 50, stability: 50 });
    expect(built.economyProfile).toEqual({ supplyCategories: [], scarcityDefaults: {} });

    const malformedProject = makeUnnormalizedProject({
      economyProfile: {
        supplyCategories: 123 as unknown as string[],
        scarcityDefaults: null as unknown as Record<string, number>,
      },
    });
    const built2 = buildRegionPresetFromDistrict(malformedProject, malformedProject.districts[0]);
    expect(built2.economyProfile).toEqual({ supplyCategories: [], scarcityDefaults: {} });
  });
});
