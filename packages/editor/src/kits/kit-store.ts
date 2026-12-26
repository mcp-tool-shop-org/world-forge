// kit-store.ts — Zustand CRUD for starter kits with localStorage persistence

import { create } from 'zustand';
import type { StarterKit } from './types.js';
import { BUILTIN_KITS } from './built-ins.js';
import { isValidMode, type AuthoringMode } from '@world-forge/schema';
import { normalizeProjectShape } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { isDangerousObjectKey, safePersistLocalStorage, type PersistResult } from '../storage-safety.js';

const STORAGE_KEY = 'world-forge-kits';

/**
 * ED-A-012: monotonic counter used to disambiguate ids generated in the same
 * millisecond. `Date.now()` alone can collide under rapid batch imports (which
 * is exactly how importKit gets called for multi-kit bundles). Keeping a
 * module-scoped counter is the simplest always-unique fallback and works in
 * every JS runtime (no `crypto.randomUUID` dependency).
 */
let _kitIdCounter = 0;
function nextKitId(prefix: string): string {
  _kitIdCounter += 1;
  return `${prefix}-${Date.now()}-${_kitIdCounter}`;
}

/**
 * F-76d031d9: save/duplicate used `kit-${Date.now()}` which collides in the
 * same millisecond. Digit-only suffix keeps the existing `/^kit-\d+$/` shape
 * that kit-store tests lock, while the counter makes two same-ms writes unique.
 */
function nextSavedKitId(): string {
  _kitIdCounter += 1;
  return `kit-${Date.now()}${String(_kitIdCounter).padStart(4, '0')}`;
}

interface StoredKits {
  kits: StarterKit[];
}

/** Thrown when localStorage persist fails after an in-memory write is rolled back. */
export class StoragePersistError extends Error {
  constructor(message = 'Failed to save kits to localStorage') {
    super(message);
    this.name = 'StoragePersistError';
  }
}

function persist(allKits: StarterKit[]): PersistResult {
  const res = safePersistLocalStorage(
    STORAGE_KEY,
    JSON.stringify({
      kits: allKits.filter((k) => !k.builtIn),
    }),
    {
      contextLabel: 'starter kits',
      warnOnceKey: STORAGE_KEY,
    },
  );
  if (!res.ok) {
    useEditorStore.getState().setStorageWarning(res.message);
  }
  return res;
}

export interface StorageLoadResult<T> {
  data: T;
  reset: boolean;
}

function safeRemoveStoredKits(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors (SecurityError / private browsing)
  }
}

/**
 * F-ffc2131f: sanitize a single persisted StarterKit entry on load, running its
 * nested project through normalizeProjectShape and returning null when
 * unrecoverable (non-object, missing id/name, or non-object project).
 */
export function sanitizeStoredKit(raw: unknown): StarterKit | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  const project = normalizeProjectShape(r.project);
  if (!project) return null;

  const modes = Array.isArray(r.modes)
    ? r.modes.filter((m): m is AuthoringMode => typeof m === 'string' && isValidMode(m))
    : [];
  const tags = Array.isArray(r.tags)
    ? r.tags.filter((t): t is string => typeof t === 'string')
    : [];

  const rawRefs = r.presetRefs && typeof r.presetRefs === 'object' && !Array.isArray(r.presetRefs)
    ? (r.presetRefs as Record<string, unknown>)
    : {};
  const presetRefs = {
    region: Array.isArray(rawRefs.region) ? rawRefs.region.filter((x): x is string => typeof x === 'string') : [],
    encounter: Array.isArray(rawRefs.encounter) ? rawRefs.encounter.filter((x): x is string => typeof x === 'string') : [],
  };

  const guideHints: StarterKit['guideHints'] = {};
  if (r.guideHints && typeof r.guideHints === 'object' && !Array.isArray(r.guideHints)) {
    for (const [k, v] of Object.entries(r.guideHints as Record<string, unknown>)) {
      if (isDangerousObjectKey(k)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const vh = v as Record<string, unknown>;
        if (typeof vh.label === 'string' && typeof vh.description === 'string') {
          Object.defineProperty(guideHints, k, {
            value: { label: vh.label, description: vh.description },
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
    }
  }

  let speedPanelPresets: StarterKit['speedPanelPresets'];
  if (r.speedPanelPresets && typeof r.speedPanelPresets === 'object' && !Array.isArray(r.speedPanelPresets)) {
    const sp = r.speedPanelPresets as Record<string, unknown>;
    const pins = Array.isArray(sp.pins) ? sp.pins.filter((p): p is string => typeof p === 'string') : [];
    const macros = Array.isArray(sp.macros)
      ? (sp.macros.filter(
          (m) => Boolean(m && typeof m === 'object' && !Array.isArray(m) && typeof (m as Record<string, unknown>).id === 'string' && typeof (m as Record<string, unknown>).name === 'string' && Array.isArray((m as Record<string, unknown>).steps)),
        ) as StarterKit['speedPanelPresets'] extends { macros: infer M } | undefined ? M : never)
      : [];
    speedPanelPresets = { pins, macros };
  }

  return {
    id: r.id,
    name: r.name,
    description: typeof r.description === 'string' ? r.description : '',
    icon: typeof r.icon === 'string' ? r.icon : '',
    modes,
    tags,
    builtIn: false,
    project,
    presetRefs,
    guideHints,
    ...(speedPanelPresets ? { speedPanelPresets } : {}),
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
    ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
    ...(typeof r.version === 'string' ? { version: r.version } : {}),
    ...(r.source === 'local' || r.source === 'imported' ? { source: r.source } : {}),
  };
}

function loadFromStorage(): StorageLoadResult<StoredKits> {
  // F-0f38470f: separate localStorage read access from JSON/schema parsing so
  // blocked storage (SecurityError / ReferenceError) falls back to built-in kits
  // with reset: false and never throws an unguarded removeItem.
  let raw: string | null = null;
  try {
    if (typeof localStorage === 'undefined') return { data: { kits: [] }, reset: false };
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    console.warn('localStorage unavailable when reading kits:', e);
    return { data: { kits: [] }, reset: false };
  }
  if (!raw) return { data: { kits: [] }, reset: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('Corrupted kit data in localStorage — resetting');
    safeRemoveStoredKits();
    return { data: { kits: [] }, reset: true };
  }

  // F-6cf2e4a4: valid JSON missing `kits` (or kits: null) used to crash
  // loadKits via `[...stored.kits]` on boot. Reset like the corrupt-JSON path.
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray((parsed as StoredKits).kits)) {
    console.warn('Corrupted kit data in localStorage — resetting');
    safeRemoveStoredKits();
    return { data: { kits: [] }, reset: true };
  }

  // F-ffc2131f: sanitize individual entries and drop unrecoverable ones with a warning.
  const rawKits = (parsed as { kits: unknown[] }).kits;
  const kits: StarterKit[] = [];
  for (let i = 0; i < rawKits.length; i++) {
    const clean = sanitizeStoredKit(rawKits[i]);
    if (clean) {
      kits.push(clean);
    } else {
      console.warn(`Dropping malformed stored kit at index ${i}`);
    }
  }
  return { data: { kits }, reset: false };
}

interface KitState {
  /** All starter kits: built-in + custom. */
  kits: StarterKit[];

  /** Load custom kits from localStorage. `reset` is true when stored data was unreadable and wiped. */
  loadKits: () => { reset: boolean };

  // Kit CRUD (custom kits only)
  saveKit: (kit: Omit<StarterKit, 'id' | 'builtIn' | 'createdAt' | 'updatedAt'>) => StarterKit;
  updateKit: (id: string, updates: Partial<Omit<StarterKit, 'id' | 'builtIn'>>) => void;
  deleteKit: (id: string) => void;
  duplicateKit: (id: string) => StarterKit | undefined;

  /** Import a kit from a bundle. If replaceId is set and points to a custom kit, replaces it in-place. */
  importKit: (
    input: Omit<StarterKit, 'id' | 'builtIn' | 'createdAt' | 'updatedAt'>,
    replaceId?: string,
  ) => StarterKit;
}

export const useKitStore = create<KitState>((set, get) => ({
  kits: [...BUILTIN_KITS],

  loadKits: () => {
    const stored = loadFromStorage();
    set({ kits: [...BUILTIN_KITS, ...stored.data.kits] });
    return { reset: stored.reset };
  },

  saveKit: (input) => {
    const now = new Date().toISOString();
    const kit: StarterKit = {
      ...structuredClone(input),
      id: nextSavedKitId(),
      builtIn: false,
      source: input.source ?? 'local',
      createdAt: now,
      updatedAt: now,
    };
    const prev = get().kits;
    const kits = [...prev, kit];
    set({ kits });
    const persisted = persist(kits);
    if (!persisted.ok) {
      set({ kits: prev });
      throw new StoragePersistError(persisted.message);
    }
    return kit;
  },

  updateKit: (id, updates) => {
    const prev = get().kits;
    const kits = prev.map((k) =>
      k.id === id && !k.builtIn
        ? { ...k, ...updates, updatedAt: new Date().toISOString() }
        : k,
    );
    set({ kits });
    const persisted = persist(kits);
    if (!persisted.ok) {
      set({ kits: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  deleteKit: (id) => {
    const prev = get().kits;
    const kits = prev.filter((k) => !(k.id === id && !k.builtIn));
    set({ kits });
    const persisted = persist(kits);
    if (!persisted.ok) {
      set({ kits: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  duplicateKit: (id) => {
    const original = get().kits.find((k) => k.id === id);
    if (!original) return undefined;
    const now = new Date().toISOString();
    const copy: StarterKit = {
      ...structuredClone(original),
      id: nextSavedKitId(),
      name: `${original.name} (copy)`,
      builtIn: false,
      source: original.builtIn ? undefined : original.source,
      createdAt: now,
      updatedAt: now,
    };
    const prev = get().kits;
    const kits = [...prev, copy];
    set({ kits });
    const persisted = persist(kits);
    if (!persisted.ok) {
      set({ kits: prev });
      throw new StoragePersistError(persisted.message);
    }
    return copy;
  },

  importKit: (input, replaceId) => {
    const now = new Date().toISOString();

    // Replace existing custom kit if replaceId targets one
    if (replaceId) {
      const existing = get().kits.find((k) => k.id === replaceId);
      if (existing && !existing.builtIn) {
        const updated: StarterKit = {
          ...structuredClone(input),
          id: replaceId,
          builtIn: false,
          createdAt: existing.createdAt,
          updatedAt: now,
        };
        const prev = get().kits;
        const kits = prev.map((k) => (k.id === replaceId ? updated : k));
        set({ kits });
        const persisted = persist(kits);
        if (!persisted.ok) {
          set({ kits: prev });
          throw new StoragePersistError(persisted.message);
        }
        return updated;
      }
    }

    // Import as new kit. ED-A-012: use a monotonic counter so same-ms imports
    // can't collide (previously `kit-<ts>-i` repeated on bulk imports).
    const kit: StarterKit = {
      ...structuredClone(input),
      id: nextKitId('kit-import'),
      builtIn: false,
      createdAt: now,
      updatedAt: now,
    };
    const prev = get().kits;
    const kits = [...prev, kit];
    set({ kits });
    const persisted = persist(kits);
    if (!persisted.ok) {
      set({ kits: prev });
      throw new StoragePersistError(persisted.message);
    }
    return kit;
  },
}));

/** Pure filter: keep kits matching the given mode. Returns all when mode is undefined. */
export function filterKitsByMode(kits: StarterKit[], mode: AuthoringMode | undefined): StarterKit[] {
  if (!mode) return kits;
  return kits.filter((k) => k.modes.includes(mode));
}
