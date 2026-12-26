// preset-store.ts — Zustand CRUD for region and encounter presets with localStorage persistence

import { create } from 'zustand';
import { isValidMode, type AuthoringMode } from '@world-forge/schema';
import type { RegionPreset, EncounterPreset } from './types.js';
import { BUILTIN_REGION_PRESETS, BUILTIN_ENCOUNTER_PRESETS } from './built-ins.js';
import { useEditorStore } from '../store/editor-store.js';
import { safePersistLocalStorage, type PersistResult } from '../storage-safety.js';

const STORAGE_KEY = 'world-forge-presets';

interface StoredPresets {
  regionPresets: RegionPreset[];
  encounterPresets: EncounterPreset[];
}

export class StoragePersistError extends Error {
  constructor(message = 'Failed to save presets to localStorage') {
    super(message);
    this.name = 'StoragePersistError';
  }
}

let _presetIdCounter = 0;
function nextPresetId(prefix: string): string {
  _presetIdCounter += 1;
  return `${prefix}-${Date.now()}-${_presetIdCounter}`;
}

function persist(data: StoredPresets): PersistResult {
  const res = safePersistLocalStorage(STORAGE_KEY, JSON.stringify(data), {
    contextLabel: 'presets',
    warnOnceKey: STORAGE_KEY,
  });
  if (!res.ok) {
    useEditorStore.getState().setStorageWarning(res.message);
  }
  return res;
}

export interface StorageLoadResult<T> {
  data: T;
  reset: boolean;
}

function safeRemoveStoredPresets(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors (SecurityError / private browsing)
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function filterStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** F-ffc2131f: sanitize a persisted RegionPreset entry; return null if unrecoverable. */
export function sanitizeStoredRegionPreset(raw: unknown): RegionPreset | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;

  const modes = Array.isArray(raw.modes)
    ? raw.modes.filter((m): m is AuthoringMode => typeof m === 'string' && isValidMode(m))
    : undefined;

  return {
    id: raw.id,
    name: raw.name,
    description: typeof raw.description === 'string' ? raw.description : '',
    tags: filterStringArray(raw.tags),
    ...(typeof raw.genre === 'string' ? { genre: raw.genre } : {}),
    ...(modes !== undefined ? { modes } : {}),
    builtIn: false,
    regionTags: filterStringArray(raw.regionTags),
    ...(typeof raw.controllingFaction === 'string' ? { controllingFaction: raw.controllingFaction } : {}),
    baseMetrics: (isPlainObject(raw.baseMetrics) ? raw.baseMetrics : {}) as RegionPreset['baseMetrics'],
    ...(isPlainObject(raw.economyProfile) ? { economyProfile: raw.economyProfile as RegionPreset['economyProfile'] } : {}),
    factionPresences: Array.isArray(raw.factionPresences)
      ? (raw.factionPresences.filter(isPlainObject) as unknown as RegionPreset['factionPresences'])
      : [],
    pressureHotspots: Array.isArray(raw.pressureHotspots)
      ? (raw.pressureHotspots.filter(isPlainObject) as unknown as RegionPreset['pressureHotspots'])
      : [],
  };
}

/** F-ffc2131f: sanitize a persisted EncounterPreset entry; return null if unrecoverable. */
export function sanitizeStoredEncounterPreset(raw: unknown): EncounterPreset | null {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (typeof raw.encounterType !== 'string' || !raw.encounterType.trim()) return null;

  const modes = Array.isArray(raw.modes)
    ? raw.modes.filter((m): m is AuthoringMode => typeof m === 'string' && isValidMode(m))
    : undefined;
  const prob = typeof raw.probability === 'number' && Number.isFinite(raw.probability)
    ? Math.min(1, Math.max(0, raw.probability))
    : 0.5;
  const cooldown = typeof raw.cooldownTurns === 'number' && Number.isFinite(raw.cooldownTurns) && raw.cooldownTurns >= 0
    ? Math.floor(raw.cooldownTurns)
    : 0;

  return {
    id: raw.id,
    name: raw.name,
    description: typeof raw.description === 'string' ? raw.description : '',
    tags: filterStringArray(raw.tags),
    ...(typeof raw.genre === 'string' ? { genre: raw.genre } : {}),
    ...(modes !== undefined ? { modes } : {}),
    builtIn: false,
    encounterType: raw.encounterType,
    enemyIds: filterStringArray(raw.enemyIds),
    probability: prob,
    cooldownTurns: cooldown,
    encounterTags: filterStringArray(raw.encounterTags),
  };
}

function loadFromStorage(): StorageLoadResult<StoredPresets> {
  // F-0f38470f: separate localStorage read access from JSON/schema parsing so
  // blocked storage (SecurityError / ReferenceError) returns reset: false without
  // throwing an unguarded removeItem.
  let raw: string | null = null;
  try {
    if (typeof localStorage === 'undefined') {
      return { data: { regionPresets: [], encounterPresets: [] }, reset: false };
    }
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    console.warn('localStorage unavailable when reading presets:', e);
    return { data: { regionPresets: [], encounterPresets: [] }, reset: false };
  }
  if (!raw) return { data: { regionPresets: [], encounterPresets: [] }, reset: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('Corrupted preset data in localStorage — resetting');
    safeRemoveStoredPresets();
    return { data: { regionPresets: [], encounterPresets: [] }, reset: true };
  }

  // F-6cf2e4a4: valid JSON missing arrays (or null) used to crash loadPresets.
  if (
    !isPlainObject(parsed)
    || !Array.isArray(parsed.regionPresets)
    || !Array.isArray(parsed.encounterPresets)
  ) {
    console.warn('Corrupted preset data in localStorage — resetting');
    safeRemoveStoredPresets();
    return { data: { regionPresets: [], encounterPresets: [] }, reset: true };
  }

  const regionPresets: RegionPreset[] = [];
  for (let i = 0; i < parsed.regionPresets.length; i++) {
    const clean = sanitizeStoredRegionPreset(parsed.regionPresets[i]);
    if (clean) regionPresets.push(clean);
    else console.warn(`Dropping malformed stored region preset at index ${i}`);
  }
  const encounterPresets: EncounterPreset[] = [];
  for (let i = 0; i < parsed.encounterPresets.length; i++) {
    const clean = sanitizeStoredEncounterPreset(parsed.encounterPresets[i]);
    if (clean) encounterPresets.push(clean);
    else console.warn(`Dropping malformed stored encounter preset at index ${i}`);
  }

  return {
    data: {
      regionPresets,
      encounterPresets,
    },
    reset: false,
  };
}

interface PresetState {
  /** All region presets: built-in + user. */
  regionPresets: RegionPreset[];
  /** All encounter presets: built-in + user. */
  encounterPresets: EncounterPreset[];

  /** Load custom presets from localStorage. `reset` is true when stored data was unreadable and wiped. */
  loadPresets: () => { reset: boolean };

  // Region preset CRUD (user presets only)
  saveRegionPreset: (preset: Omit<RegionPreset, 'id' | 'builtIn'>) => RegionPreset;
  updateRegionPreset: (id: string, updates: Partial<Omit<RegionPreset, 'id' | 'builtIn'>>) => void;
  deleteRegionPreset: (id: string) => void;
  duplicateRegionPreset: (id: string) => RegionPreset | undefined;

  // Encounter preset CRUD (user presets only)
  saveEncounterPreset: (preset: Omit<EncounterPreset, 'id' | 'builtIn'>) => EncounterPreset;
  updateEncounterPreset: (id: string, updates: Partial<Omit<EncounterPreset, 'id' | 'builtIn'>>) => void;
  deleteEncounterPreset: (id: string) => void;
  duplicateEncounterPreset: (id: string) => EncounterPreset | undefined;
}

function userRegionPresets(all: RegionPreset[]): RegionPreset[] {
  return all.filter((p) => !p.builtIn);
}

function userEncounterPresets(all: EncounterPreset[]): EncounterPreset[] {
  return all.filter((p) => !p.builtIn);
}

/** Persist user-created presets (excluding built-ins) to localStorage. */
function persistUserPresets(regionPresets: RegionPreset[], encounterPresets: EncounterPreset[]): PersistResult {
  return persist({
    regionPresets: userRegionPresets(regionPresets),
    encounterPresets: userEncounterPresets(encounterPresets),
  });
}

export const usePresetStore = create<PresetState>((set, get) => ({
  regionPresets: [...BUILTIN_REGION_PRESETS],
  encounterPresets: [...BUILTIN_ENCOUNTER_PRESETS],

  loadPresets: () => {
    const stored = loadFromStorage();
    set({
      regionPresets: [...BUILTIN_REGION_PRESETS, ...stored.data.regionPresets],
      encounterPresets: [...BUILTIN_ENCOUNTER_PRESETS, ...stored.data.encounterPresets],
    });
    return { reset: stored.reset };
  },

  // ── Region preset CRUD ──────────────────────────────────────

  saveRegionPreset: (input) => {
    const preset: RegionPreset = {
      ...structuredClone(input),
      id: nextPresetId('region-preset'),
      builtIn: false,
    };
    const prev = get().regionPresets;
    const regionPresets = [...prev, preset];
    set({ regionPresets });
    const persisted = persistUserPresets(regionPresets, get().encounterPresets);
    if (!persisted.ok) {
      set({ regionPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
    return preset;
  },

  updateRegionPreset: (id, updates) => {
    const prev = get().regionPresets;
    const regionPresets = prev.map((p) =>
      p.id === id && !p.builtIn ? { ...p, ...updates } : p,
    );
    set({ regionPresets });
    const persisted = persistUserPresets(regionPresets, get().encounterPresets);
    if (!persisted.ok) {
      set({ regionPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  deleteRegionPreset: (id) => {
    const prev = get().regionPresets;
    const regionPresets = prev.filter((p) => !(p.id === id && !p.builtIn));
    set({ regionPresets });
    const persisted = persistUserPresets(regionPresets, get().encounterPresets);
    if (!persisted.ok) {
      set({ regionPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  duplicateRegionPreset: (id) => {
    const original = get().regionPresets.find((p) => p.id === id);
    if (!original) return undefined;
    const copy: RegionPreset = {
      ...structuredClone(original),
      id: nextPresetId('region-preset'),
      name: `${original.name} (copy)`,
      builtIn: false,
    };
    const prev = get().regionPresets;
    const regionPresets = [...prev, copy];
    set({ regionPresets });
    const persisted = persistUserPresets(regionPresets, get().encounterPresets);
    if (!persisted.ok) {
      set({ regionPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
    return copy;
  },

  // ── Encounter preset CRUD ───────────────────────────────────

  saveEncounterPreset: (input) => {
    const preset: EncounterPreset = {
      ...structuredClone(input),
      id: nextPresetId('encounter-preset'),
      builtIn: false,
    };
    const prev = get().encounterPresets;
    const encounterPresets = [...prev, preset];
    set({ encounterPresets });
    const persisted = persistUserPresets(get().regionPresets, encounterPresets);
    if (!persisted.ok) {
      set({ encounterPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
    return preset;
  },

  updateEncounterPreset: (id, updates) => {
    const prev = get().encounterPresets;
    const encounterPresets = prev.map((p) =>
      p.id === id && !p.builtIn ? { ...p, ...updates } : p,
    );
    set({ encounterPresets });
    const persisted = persistUserPresets(get().regionPresets, encounterPresets);
    if (!persisted.ok) {
      set({ encounterPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  deleteEncounterPreset: (id) => {
    const prev = get().encounterPresets;
    const encounterPresets = prev.filter((p) => !(p.id === id && !p.builtIn));
    set({ encounterPresets });
    const persisted = persistUserPresets(get().regionPresets, encounterPresets);
    if (!persisted.ok) {
      set({ encounterPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  duplicateEncounterPreset: (id) => {
    const original = get().encounterPresets.find((p) => p.id === id);
    if (!original) return undefined;
    const copy: EncounterPreset = {
      ...structuredClone(original),
      id: nextPresetId('encounter-preset'),
      name: `${original.name} (copy)`,
      builtIn: false,
    };
    const prev = get().encounterPresets;
    const encounterPresets = [...prev, copy];
    set({ encounterPresets });
    const persisted = persistUserPresets(get().regionPresets, encounterPresets);
    if (!persisted.ok) {
      set({ encounterPresets: prev });
      throw new StoragePersistError(persisted.message);
    }
    return copy;
  },
}));
