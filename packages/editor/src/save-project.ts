// save-project.ts — File → Save with a confirmed write before markClean.
// File System Access writes can confirm completion; an anchor download can
// only confirm that a download was triggered, so it never clears dirty state
// or the crash-recovery slots.

import type { WorldProject } from '@world-forge/schema';

export type SaveToastFn = (message: string, kind: 'success' | 'error' | 'warning' | 'info', durationMs?: number) => void;

interface FileWritable {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandleLike {
  name?: string;
  createWritable: () => Promise<FileWritable>;
}

export interface SaveProjectDeps {
  markClean: (revision?: number) => void | boolean;
  /** Revision of `project` when the async write begins, when available. */
  revision?: number;
  toast: SaveToastFn;
  /** Injected in tests; production reads `globalThis.showSaveFilePicker`. */
  showSaveFilePicker?: (opts: unknown) => Promise<FileHandleLike>;
  /** Injected in tests; production uses defaultDownloadViaAnchor. */
  downloadViaAnchor?: (json: string, filename: string) => Promise<boolean>;
  /**
   * F-8680d2f9: previously-chosen File System Access handle. When set and
   * `saveAs` is false, Skip the picker and overwrite that file.
   */
  existingHandle?: FileHandleLike | null;
  /** Force a new picker even if a handle is cached (Save As). */
  saveAs?: boolean;
  /** Called after a successful picker write so the next Save can reuse it. */
  onHandle?: (handle: FileHandleLike) => void;
}

/** F-8680d2f9: last picker handle. Module-level so App/hotkeys share it. */
let lastSaveHandle: FileHandleLike | null = null;

export function getSavedFileHandle(): FileHandleLike | null {
  return lastSaveHandle;
}

export function setSavedFileHandle(handle: FileHandleLike | null): void {
  lastSaveHandle = handle;
}

export function clearSavedFileHandle(): void {
  lastSaveHandle = null;
}

/**
 * Keep the blob URL alive past the click (Safari otherwise cancels) and
 * append the anchor so the download is a real navigation, not a detached
 * element. Resolves true once the click has been dispatched (or on `load`);
 * false if the environment can't download or the click errors.
 */
export function defaultDownloadViaAnchor(json: string, filename: string, holdMs = 1000, mimeType = 'application/json'): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        resolve(false);
        return;
      }
      const blob = new Blob([json], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        try { a.remove(); } catch { /* ignore */ }
        setTimeout(() => {
          try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        }, holdMs);
        resolve(ok);
      };
      a.addEventListener('load', () => finish(true), { once: true });
      a.addEventListener('error', () => finish(false), { once: true });
      a.click();
      setTimeout(() => finish(true), holdMs);
    } catch {
      resolve(false);
    }
  });
}

/** Sanitize a project ID or name into a safe filename slug (mirrors projectFilename/summaryFilename). */
export function sanitizeFilenameSlug(raw: string, fallback = 'project'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || fallback;
}

/**
 * Write `project` to disk. Only a confirmed File System Access write calls
 * `markClean` (which also clears the autosave slot), and only for the supplied
 * snapshot revision. Anchor downloads, failures, and user-cancel all leave
 * dirty=true and the autosave intact.
 */
export async function saveProjectFile(project: WorldProject, deps: SaveProjectDeps): Promise<boolean> {
  const filename = `${sanitizeFilenameSlug(project.id)}.json`;
  let json: string;
  try {
    json = JSON.stringify(project, null, 2);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    deps.toast(`Could not serialize project (${msg}). Auto-save was kept.`, 'error', 4000);
    return false;
  }

  const picker = deps.showSaveFilePicker
    ?? (globalThis as unknown as { showSaveFilePicker?: SaveProjectDeps['showSaveFilePicker'] }).showSaveFilePicker;

  const cached = deps.existingHandle !== undefined ? deps.existingHandle : lastSaveHandle;

  const writeHandle = async (handle: FileHandleLike): Promise<boolean> => {
    const writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
    // Keep legacy no-argument mocks/callers compatible when no revision was
    // supplied. Production passes the snapshot revision so an edit made while
    // createWritable/write/close was pending remains dirty with autosave intact.
    let savedSnapshotIsCurrent = true;
    if (deps.revision === undefined) deps.markClean();
    else savedSnapshotIsCurrent = deps.markClean(deps.revision) !== false;
    if (!savedSnapshotIsCurrent) {
      // The old snapshot did reach disk, but it is not the current project.
      // Do not cache its handle across a possible load, or claim the newer
      // edits were saved. The dirty indicator and recovery remain in place.
      deps.toast(
        `Saved an earlier snapshot as ${handle.name ?? filename}; newer changes remain unsaved.`,
        'warning', 4000,
      );
      return true;
    }
    lastSaveHandle = handle;
    deps.onHandle?.(handle);
    deps.toast(`Saved as ${handle.name ?? filename}`, 'success', 2000);
    return true;
  };

  if (!deps.saveAs && cached && typeof cached.createWritable === 'function') {
    try {
      return await writeHandle(cached);
    } catch (err) {
      // Stale handle (file moved / permission dropped) — fall through to picker.
      lastSaveHandle = null;
      const msg = err instanceof Error ? err.message : String(err);
      deps.toast(`Saved file is no longer writable (${msg}). Pick a location.`, 'warning', 3000);
    }
  }

  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: 'World Forge project', accept: { 'application/json': ['.json'] } }],
      });
      return await writeHandle(handle);
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
      // User dismissed the picker — not a write failure.
      if (name === 'AbortError') return false;
      const msg = err instanceof Error ? err.message : String(err);
      deps.toast(`Save failed: ${msg}. Auto-save was kept.`, 'error', 4000);
      return false;
    }
  }

  const download = deps.downloadViaAnchor ?? defaultDownloadViaAnchor;
  const ok = await download(json, filename);
  if (!ok) {
    deps.toast('Save failed — the download was blocked or aborted. Auto-save was kept.', 'error', 4000);
    return false;
  }
  // A browser gives no reliable completion signal for an anchor download.
  // Report only what we know and keep dirty + recovery until a confirmed write.
  deps.toast(`Download triggered: ${filename}. Confirm it completed; auto-save was kept.`, 'info', 4000);
  return true;
}
