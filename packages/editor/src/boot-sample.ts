// boot-sample.ts — non-destructive zero-install boot resolution (?sample= / ?kit=)

import type { WorldProject } from '@world-forge/schema';
import type { CrashRecoveryOutcome } from './store/project-store.js';
import { SAMPLE_WORLDS } from './templates/samples.js';
import { BUILTIN_KITS } from './kits/built-ins.js';
import type { StarterKit } from './kits/types.js';

export type ZeroInstallBootAction =
  | { kind: 'none'; reason: 'recovery-attempted' | 'autosave-present' | 'no-match' | 'empty-default' }
  | { kind: 'load-sample'; sampleId: string; project: WorldProject }
  | { kind: 'load-kit'; kitId: string; kit: StarterKit; project: WorldProject };

export interface ResolveZeroInstallBootInput {
  search: string;
  crashOutcome: CrashRecoveryOutcome;
  hasAutoSaveSlot: boolean;
  hasAutoSaveHistory: boolean;
  defaultSampleId?: string | null;
}

/**
 * Check whether a localStorage key holds non-empty data without throwing
 * when localStorage is unavailable or blocked.
 */
export function hasNonEmptyStorageSlot(key: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(key);
    return typeof raw === 'string' && raw.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Resolve optional zero-install boot preload strictly AFTER crash recovery.
 *
 * Never auto-loads when `crashOutcome.attempted` is true (whether recovery
 * loaded or failed and preserved raw `wf-autosave`) or when `wf-autosave` /
 * `wf-autosave-history` contains any stored value.
 */
export function resolveZeroInstallBootAction(
  input: ResolveZeroInstallBootInput,
): ZeroInstallBootAction {
  if (input.crashOutcome.attempted) {
    return { kind: 'none', reason: 'recovery-attempted' };
  }
  if (input.hasAutoSaveSlot || input.hasAutoSaveHistory) {
    return { kind: 'none', reason: 'autosave-present' };
  }

  const rawSearch = input.search.startsWith('?') ? input.search.slice(1) : input.search;
  const params = new URLSearchParams(rawSearch);
  const sampleParam = params.get('sample')?.trim() ?? '';
  const kitParam = params.get('kit')?.trim() ?? '';

  if (sampleParam) {
    const sample = SAMPLE_WORLDS.find((s) => s.id === sampleParam);
    if (!sample) return { kind: 'none', reason: 'no-match' };
    return {
      kind: 'load-sample',
      sampleId: sample.id,
      project: structuredClone(sample.project),
    };
  }

  if (kitParam) {
    const kit = BUILTIN_KITS.find((k) => k.id === kitParam || k.modes[0] === kitParam);
    if (!kit) return { kind: 'none', reason: 'no-match' };
    return {
      kind: 'load-kit',
      kitId: kit.id,
      kit,
      project: structuredClone(kit.project),
    };
  }

  const fallbackSampleId = input.defaultSampleId?.trim() || '';
  if (!fallbackSampleId) {
    return { kind: 'none', reason: 'empty-default' };
  }
  const fallback = SAMPLE_WORLDS.find((s) => s.id === fallbackSampleId);
  if (!fallback) return { kind: 'none', reason: 'no-match' };
  return {
    kind: 'load-sample',
    sampleId: fallback.id,
    project: structuredClone(fallback.project),
  };
}
