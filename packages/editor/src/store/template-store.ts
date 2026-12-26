// template-store.ts — user template CRUD with localStorage persistence

import { create } from 'zustand';
import type { WorldProject } from '@world-forge/schema';
import { nextId } from '../ids.js';
import { StoragePersistError, type StorageLoadResult } from '../kits/kit-store.js';
import { normalizeProjectShape } from './project-store.js';
import { useEditorStore } from './editor-store.js';
import { safePersistLocalStorage, type PersistResult } from '../storage-safety.js';

export { StoragePersistError };

export interface UserTemplate {
  id: string;
  name: string;
  description: string;
  genre: string;
  icon: string;
  createdAt: string;
  updatedAt: string;
  project: WorldProject;
}

const STORAGE_KEY = 'world-forge-templates';

function persist(templates: UserTemplate[]): PersistResult {
  const res = safePersistLocalStorage(STORAGE_KEY, JSON.stringify(templates), {
    contextLabel: 'templates',
    warnOnceKey: STORAGE_KEY,
  });
  if (!res.ok) {
    useEditorStore.getState().setStorageWarning(res.message);
  }
  return res;
}

function safeRemoveStoredTemplates(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors (SecurityError / private browsing)
  }
}

/**
 * F-ffc2131f: sanitize a persisted UserTemplate entry on load, passing its
 * stored project through normalizeProjectShape and returning null if unrecoverable.
 */
export function sanitizeStoredTemplate(raw: unknown): UserTemplate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string' || !t.id.trim()) return null;
  if (typeof t.name !== 'string' || !t.name.trim()) return null;
  const project = normalizeProjectShape(t.project);
  if (!project) return null;
  const now = new Date().toISOString();
  return {
    id: t.id,
    name: t.name,
    description: typeof t.description === 'string' ? t.description : '',
    genre: typeof t.genre === 'string' ? t.genre : 'fantasy',
    icon: typeof t.icon === 'string' ? t.icon : '',
    createdAt: typeof t.createdAt === 'string' ? t.createdAt : now,
    updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : now,
    project,
  };
}

function loadFromStorage(): StorageLoadResult<UserTemplate[]> {
  // F-0f38470f: separate localStorage read access from JSON/schema parsing so
  // blocked storage does not call removeItem or falsely report reset: true.
  let raw: string | null = null;
  try {
    if (typeof localStorage === 'undefined') return { data: [], reset: false };
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    console.warn('localStorage unavailable when reading templates:', e);
    return { data: [], reset: false };
  }
  if (!raw) return { data: [], reset: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('Corrupted template data in localStorage — resetting');
    safeRemoveStoredTemplates();
    return { data: [], reset: true };
  }

  // F-c27c9e7e: valid JSON that is not an array (null, {}, "x") used to be
  // stored as templates; saveTemplate then threw on [...].map.
  if (!Array.isArray(parsed)) {
    console.warn('Corrupted template data in localStorage — resetting');
    safeRemoveStoredTemplates();
    return { data: [], reset: true };
  }

  const templates: UserTemplate[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const clean = sanitizeStoredTemplate(parsed[i]);
    if (clean) templates.push(clean);
    else console.warn(`Dropping malformed stored template at index ${i}`);
  }
  return { data: templates, reset: false };
}

interface TemplateState {
  templates: UserTemplate[];
  loadTemplates: () => { reset: boolean };
  saveTemplate: (template: Omit<UserTemplate, 'id' | 'createdAt' | 'updatedAt'>) => UserTemplate;
  updateTemplate: (id: string, updates: Partial<Pick<UserTemplate, 'name' | 'description' | 'genre' | 'icon'>>) => void;
  deleteTemplate: (id: string) => void;
  duplicateTemplate: (id: string) => UserTemplate | undefined;
}

export const useTemplateStore = create<TemplateState>((set, get) => ({
  templates: [],

  loadTemplates: () => {
    const stored = loadFromStorage();
    set({ templates: stored.data });
    return { reset: stored.reset };
  },

  saveTemplate: (input) => {
    const now = new Date().toISOString();
    const template: UserTemplate = {
      id: nextId('template'),
      name: input.name,
      description: input.description,
      genre: input.genre,
      icon: input.icon,
      createdAt: now,
      updatedAt: now,
      project: JSON.parse(JSON.stringify(input.project)),
    };
    const prev = get().templates;
    const templates = [...prev, template];
    set({ templates });
    const persisted = persist(templates);
    if (!persisted.ok) {
      set({ templates: prev });
      throw new StoragePersistError(persisted.message);
    }
    return template;
  },

  updateTemplate: (id, updates) => {
    const prev = get().templates;
    const templates = prev.map((t) =>
      t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t,
    );
    set({ templates });
    const persisted = persist(templates);
    if (!persisted.ok) {
      set({ templates: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  deleteTemplate: (id) => {
    const prev = get().templates;
    const templates = prev.filter((t) => t.id !== id);
    set({ templates });
    const persisted = persist(templates);
    if (!persisted.ok) {
      set({ templates: prev });
      throw new StoragePersistError(persisted.message);
    }
  },

  duplicateTemplate: (id) => {
    const original = get().templates.find((t) => t.id === id);
    if (!original) return undefined;
    const now = new Date().toISOString();
    const copy: UserTemplate = {
      id: nextId('template'),
      name: `${original.name} (copy)`,
      description: original.description,
      genre: original.genre,
      icon: original.icon,
      createdAt: now,
      updatedAt: now,
      project: JSON.parse(JSON.stringify(original.project)),
    };
    const prev = get().templates;
    const templates = [...prev, copy];
    set({ templates });
    const persisted = persist(templates);
    if (!persisted.ok) {
      set({ templates: prev });
      throw new StoragePersistError(persisted.message);
    }
    return copy;
  },
}));
