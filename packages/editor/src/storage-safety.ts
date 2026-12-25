// storage-safety.ts — cross-realm storage error classification, tab session IDs, and non-crashing persistence.

import { pushToast } from './ui/Toast.js';

const TAB_SESSION_KEY = 'wf-tab-session-id';

let _tabSessionId: string | null = null;
const _warnedStorageKeys = new Set<string>();

function generateTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Return a stable identifier for this browser tab.
 * Backed by `sessionStorage` when available so reloads in the same tab preserve
 * ownership while two simultaneously open tabs get distinct IDs.
 */
export function getTabSessionId(): string {
  if (_tabSessionId) return _tabSessionId;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const existing = sessionStorage.getItem(TAB_SESSION_KEY);
      if (existing && existing.trim().length > 0) {
        _tabSessionId = existing;
        return _tabSessionId;
      }
      const created = generateTabId();
      sessionStorage.setItem(TAB_SESSION_KEY, created);
      _tabSessionId = created;
      return _tabSessionId;
    }
  } catch {
    // sessionStorage unavailable or blocked (e.g. strict privacy mode / Node)
  }
  _tabSessionId = generateTabId();
  return _tabSessionId;
}

/** Test-only override for simulating multiple browser tabs in unit tests. */
export function setTabSessionIdForTest(id: string | null): void {
  _tabSessionId = id;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (id === null) sessionStorage.removeItem(TAB_SESSION_KEY);
      else sessionStorage.setItem(TAB_SESSION_KEY, id);
    }
  } catch {
    // ignore
  }
}

/** Test-only helper to clear one-time storage warning suppression flags. */
export function resetStorageWarningFlagsForTest(): void {
  _warnedStorageKeys.clear();
}

/**
 * Cross-realm safe detection for browser storage quota errors (F-2a538feb).
 * Avoids relying strictly on `err instanceof Error` because DOMException
 * instances across iframes/realms or mocked storage errors may not share
 * `globalThis.Error`.
 */
export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }
  if (e.code === 22 || e.code === 1014) {
    return true;
  }
  if (typeof e.message === 'string' && /quota/i.test(e.message)) {
    return true;
  }
  return false;
}

/** Cross-realm safe detection for blocked/disabled storage (`SecurityError`). */
export function isStorageBlockedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  if (e.name === 'SecurityError' || e.code === 18) return true;
  if (typeof e.message === 'string' && /(security|storage.*disabled|access.*denied)/i.test(e.message)) {
    return true;
  }
  return false;
}

/** Build a clear user-facing warning message for a localStorage write failure. */
export function describeStorageError(err: unknown, contextLabel: string): string {
  if (isQuotaExceededError(err)) {
    return `Browser storage is full — could not save ${contextLabel}. Changes remain active for this session.`;
  }
  if (isStorageBlockedError(err)) {
    return `Browser storage is blocked — could not save ${contextLabel}. Changes remain active for this session.`;
  }
  const msg = err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
    ? (err as { message: string }).message
    : String(err);
  return `Could not save ${contextLabel} to browser storage (${msg}). Changes remain active for this session.`;
}

export type PersistResult =
  | { ok: true }
  | { ok: false; error: unknown; message: string; isQuota: boolean; isBlocked: boolean };

/**
 * Write a string to `localStorage` without crashing on quota or SecurityError.
 * Emits a one-time console warning + toast (and invokes optional `onWarning`)
 * per `warnOnceKey` so failures are visible to users without flooding.
 */
export function safePersistLocalStorage(
  key: string,
  value: string,
  options: {
    contextLabel: string;
    warnOnceKey?: string;
    onWarning?: (message: string) => void;
  },
): PersistResult {
  try {
    if (typeof localStorage === 'undefined') return { ok: true };
    localStorage.setItem(key, value);
    return { ok: true };
  } catch (err) {
    const isQuota = isQuotaExceededError(err);
    const isBlocked = isStorageBlockedError(err);
    const message = describeStorageError(err, options.contextLabel);
    const warnKey = options.warnOnceKey ?? key;
    if (!_warnedStorageKeys.has(warnKey)) {
      _warnedStorageKeys.add(warnKey);
      console.warn(`[storage] ${message}`, err);
      try {
        pushToast(message, 'warning', 4500);
      } catch {
        // Toast store may be unavailable in isolated test contexts
      }
      options.onWarning?.(message);
    }
    return { ok: false, error: err, message, isQuota, isBlocked };
  }
}

/** Check whether an object key is a reserved prototype-pollution property name (F-ecf96761). */
export function isDangerousObjectKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}
