// safe-css-url.ts — sanitize untrusted asset/image paths before interpolating into CSS url(...).

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const ALLOWED_DATA_IMAGE_RE = /^data:image\/[a-zA-Z0-9.+-]+(?:;[a-zA-Z0-9=+-]+)*,/i;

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
      if (!ALLOWED_DATA_IMAGE_RE.test(trimmed)) return null;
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
