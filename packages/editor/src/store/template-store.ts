// template-store.ts — user template CRUD with localStorage persistence

import { create } from 'zustand';
import type { WorldProject } from '@world-forge/schema';
import { nextId } from '../ids.js';
import { StoragePersistError } from '../kits/kit-store.js';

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

function persist(templates: UserTemplate[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
    return true;
  } catch (e) {
    console.warn('Failed to save templates to localStorage:', e);
    return false;
  }
}

function loadFromStorage(): UserTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    // F-c27c9e7e: valid JSON that is not an array (null, {}, "x") used to be
    // stored as templates; saveTemplate then threw on [...].map.
    if (!Array.isArray(parsed)) {
      console.warn('Corrupted template data in localStorage — resetting');
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      return [];
    }
    return parsed as UserTemplate[];
  } catch {
    console.warn('Corrupted template data in localStorage — resetting');
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    return [];
  }
}

interface TemplateState {
  templates: UserTemplate[];
  loadTemplates: () => void;
  saveTemplate: (template: Omit<UserTemplate, 'id' | 'createdAt' | 'updatedAt'>) => UserTemplate;
  updateTemplate: (id: string, updates: Partial<Pick<UserTemplate, 'name' | 'description' | 'genre' | 'icon'>>) => void;
  deleteTemplate: (id: string) => void;
  duplicateTemplate: (id: string) => UserTemplate | undefined;
}

export const useTemplateStore = create<TemplateState>((set, get) => ({
  templates: [],

  loadTemplates: () => {
    set({ templates: loadFromStorage() });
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
    if (!persist(templates)) {
      set({ templates: prev });
      throw new StoragePersistError('Failed to save templates to localStorage');
    }
    return template;
  },

  updateTemplate: (id, updates) => {
    const prev = get().templates;
    const templates = prev.map((t) =>
      t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t,
    );
    set({ templates });
    if (!persist(templates)) {
      set({ templates: prev });
      throw new StoragePersistError('Failed to save templates to localStorage');
    }
  },

  deleteTemplate: (id) => {
    const prev = get().templates;
    const templates = prev.filter((t) => t.id !== id);
    set({ templates });
    if (!persist(templates)) {
      set({ templates: prev });
      throw new StoragePersistError('Failed to save templates to localStorage');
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
    if (!persist(templates)) {
      set({ templates: prev });
      throw new StoragePersistError('Failed to save templates to localStorage');
    }
    return copy;
  },
}));
