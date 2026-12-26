// safe-css-url.ts — sanitize untrusted asset/image paths before interpolating into CSS url(...) or <img src>.

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const ALLOWED_CSS_DATA_IMAGE_RE = /^data:image\/[a-zA-Z0-9.+-]+(?:;[a-zA-Z0-9=+-]+)*,/i;
const ALLOWED_IMG_DATA_URL_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

/** Upper bound for inline base64 data:image/* URLs rendered into `<img src>` (1 MB). */
export const MAX_SAFE_IMAGE_DATA_URL_BYTES = 1024 * 1024;

/**
 * F-c77bd3e1: validate an image path/URL for safe use in `<img src={...} />`.
 *
 * - Rejects empty strings, control characters, and protocol-relative `//` URLs.
 * - Allows safe relative paths, `https://`, `http://`, `blob:`, and bounded
 *   `data:image/(png|jpeg|gif|webp);base64,...` data URLs (<= 1 MB).
 * - Rejects `javascript:`, `vbscript:`, `file:`, `data:image/svg+xml`, `data:text/html`, etc.
 *
 * Returns the trimmed safe `src` string, or `null` when empty or blocked.
 */
export function toSafeImageSrc(
  rawPath: string | null | undefined,
  maxDataUrlBytes: number = MAX_SAFE_IMAGE_DATA_URL_BYTES,
): string | null {
  if (typeof rawPath !== 'string') return null;
  if (CONTROL_CHAR_RE.test(rawPath)) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  // Reject protocol-relative URLs (e.g. //evil.example/x.png)
  if (trimmed.startsWith('//')) return null;

  const schemeMatch = SCHEME_RE.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https') {
      if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
      return trimmed;
    }
    if (scheme === 'blob') {
      return trimmed;
    }
    if (scheme === 'data') {
      if (trimmed.length > maxDataUrlBytes) return null;
      if (!ALLOWED_IMG_DATA_URL_RE.test(trimmed)) return null;
      return trimmed;
    }
    return null;
  }

  return trimmed;
}

/**
 * F-74974f73: validate and escape an image path/URL for safe use inside CSS
 * `backgroundImage` / `background` `url(...)` declarations.
 *
 * - Rejects empty strings and control characters (including `\r`, `\n`, `\t`, NUL).
 * - Permits only relative paths (no scheme), `http:`, `https:`, `blob:`, and `data:image/*`.
 * - Rejects `javascript:`, `vbscript:`, `file:`, `data:text/html`, protocol-relative `//`, etc.
 * - Escapes backslashes, quotes, and parentheses inside double-quoted `url("...")`.
 *
 * Returns `null` when the path is unsafe or empty so callers can fall back cleanly.
 */
export function toSafeCssImageUrl(rawPath: string | null | undefined): string | null {
  if (typeof rawPath !== 'string') return null;
  if (CONTROL_CHAR_RE.test(rawPath)) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  // Reject protocol-relative URLs (e.g. //evil.example/x.png)
  if (trimmed.startsWith('//')) return null;

  const schemeMatch = SCHEME_RE.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https' || scheme === 'blob') {
      // Allowed external/blob image schemes
    } else if (scheme === 'data') {
      if (!ALLOWED_CSS_DATA_IMAGE_RE.test(trimmed)) return null;
    } else {
      return null;
    }
  }

  // Escape CSS string/url breakout characters: backslash, double/single quotes, parentheses.
  const escaped = trimmed
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

  return `url("${escaped}")`;
}
