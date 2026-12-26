// file-load.ts — helpers for JSON file upload bounds, inline asset data: URLs,
// and wire-envelope classification delegated to @world-forge/schema.

import {
  classifyWorldForgeEnvelope,
  getEnvelopeLoadGuidanceError,
  hasWorldProjectEvidence,
  type WorldForgeEnvelopeKind,
} from '@world-forge/schema';

export { hasWorldProjectEvidence };

/** F-bafc18ff: maximum JSON upload size (25 MB) before synchronous main-thread JSON.parse. */
export const MAX_JSON_UPLOAD_BYTES = 25 * 1024 * 1024;

/** F-bafc18ff: warn at 256 KB and reject > 1 MB inline data: URLs that threaten the 4.5 MB localStorage auto-save cap. */
export const WARN_INLINE_DATA_URL_BYTES = 256 * 1024;
export const MAX_INLINE_DATA_URL_BYTES = 1024 * 1024;

/**
 * F-5c713675: always clear the file input so choosing the same .json again
 * fires onChange (the natural "revert from disk" path after accidental edits).
 */
export function resetFileInput(input: { value: string } | null | undefined): void {
  if (input) input.value = '';
}

/**
 * F-bafc18ff: check JSON file size before FileReader.readAsText so multi-50MB
 * picks cannot freeze or OOM-crash the browser tab while unsaved edits exist.
 * Returns null when within limit, or an actionable user-facing error message.
 */
export function validateJsonUploadFile(
  file: { name: string; size: number },
  maxBytes: number = MAX_JSON_UPLOAD_BYTES,
): string | null {
  if (!Number.isFinite(file.size) || file.size < 0) {
    return `Could not determine size of "${file.name}".`;
  }
  if (file.size > maxBytes) {
    const fileMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    return `File "${file.name}" is too large (${fileMb} MB). Maximum supported JSON file size is ${limitMb} MB.`;
  }
  return null;
}

export type InlineAssetPathCheck =
  | { ok: true; warning?: string }
  | { ok: false; error: string };

/**
 * F-bafc18ff: validate inline `data:` URLs entered in AssetPanel / PropPalette
 * before committing multi-MB strings into project JSON and overflowing localStorage.
 */
export function checkInlineAssetPath(
  value: string,
  warnBytes: number = WARN_INLINE_DATA_URL_BYTES,
  maxBytes: number = MAX_INLINE_DATA_URL_BYTES,
): InlineAssetPathCheck {
  const trimmed = value.trim();
  if (!/^data:/i.test(trimmed)) return { ok: true };
  const bytes = trimmed.length;
  if (bytes > maxBytes) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `Inline data: URL is too large (${mb} MB > ${limitMb} MB limit) and would exceed browser localStorage quota. Reference an external file path instead.`,
    };
  }
  if (bytes > warnBytes) {
    const kb = Math.round(bytes / 1024);
    return {
      ok: true,
      warning: `Large inline data: URL (${kb} KB) may push the project toward the 4.5 MB auto-save limit. Prefer an external file path.`,
    };
  }
  return { ok: true };
}

export type UploadedJsonEnvelopeKind = WorldForgeEnvelopeKind;

/**
 * F-2af64456 / F-e08accdc / F-9d19f946: classify parsed JSON at the Load / Import
 * file-upload boundary using the canonical `@world-forge/schema` classifier.
 */
export function classifyUploadedJsonEnvelope(
  data: unknown,
  fileName?: string,
): UploadedJsonEnvelopeKind {
  return classifyWorldForgeEnvelope(data, fileName !== undefined ? { fileName } : undefined).kind;
}

/** Actionable guidance message when Load receives a non-WorldProject JSON envelope. */
export function getLoadEnvelopeGuidanceError(kind: UploadedJsonEnvelopeKind): string | null {
  return getEnvelopeLoadGuidanceError(kind);
}

/** Read raw `localStorage['wf-autosave']` payload for emergency rescue download after a failed crash recovery. */
export function readRawAutoSaveForRescue(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem('wf-autosave');
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}
