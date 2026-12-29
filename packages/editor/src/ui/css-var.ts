let cachedRoot: Element | null = null;
let cachedClassName = '';
let cachedGetComputedStyle: typeof getComputedStyle | null = null;
let cachedComputedStyle: CSSStyleDeclaration | null = null;
const cachedCssVars = new Map<string, string>();
const cachedResolvedColors = new Map<string, string>();

/** Clear cached CSS custom properties (e.g., on theme toggle or in unit tests). */
export function clearCssVarCache(): void {
  cachedRoot = null;
  cachedClassName = '';
  cachedGetComputedStyle = null;
  cachedComputedStyle = null;
  cachedCssVars.clear();
  cachedResolvedColors.clear();
}

function getRootClassName(root: Element): string {
  if (typeof root.className === 'string') return root.className;
  if (root.classList) return String(root.classList);
  return '';
}

function ensureCssVarCache(): CSSStyleDeclaration | null {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return null;
  const root = document.documentElement;
  if (!root) return null;
  const className = getRootClassName(root);
  if (
    cachedRoot !== root ||
    cachedClassName !== className ||
    cachedGetComputedStyle !== getComputedStyle ||
    cachedComputedStyle === null
  ) {
    cachedRoot = root;
    cachedClassName = className;
    cachedGetComputedStyle = getComputedStyle;
    cachedComputedStyle = getComputedStyle(root);
    cachedCssVars.clear();
    cachedResolvedColors.clear();
  }
  return cachedComputedStyle;
}

/** Read a CSS custom property from :root, with a fallback for canvas / Node. */
export function readCssVar(name: string, fallback: string): string {
  try {
    const styles = ensureCssVarCache();
    if (!styles) return fallback;
    let raw = cachedCssVars.get(name);
    if (raw === undefined) {
      raw = styles.getPropertyValue(name).trim();
      cachedCssVars.set(name, raw);
    }
    return raw || fallback;
  } catch {
    return fallback;
  }
}

/** Resolve `var(--token)` / `var(--token, fallback)` or pass a raw color through. */
export function resolveCssColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith('var(')) return trimmed || fallback;
  try {
    const styles = ensureCssVarCache();
    if (styles) {
      const cacheKey = `${trimmed}\0${fallback}`;
      const hit = cachedResolvedColors.get(cacheKey);
      if (hit !== undefined) return hit;
      const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(trimmed);
      if (!m) return trimmed || fallback;
      const innerFallback = (m[2] ?? fallback).trim();
      const resolved = readCssVar(m[1], innerFallback);
      cachedResolvedColors.set(cacheKey, resolved);
      return resolved;
    }
  } catch {
    // Fall through to uncached resolution below.
  }
  const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(trimmed);
  if (!m) return trimmed || fallback;
  const innerFallback = (m[2] ?? fallback).trim();
  return readCssVar(m[1], innerFallback);
}

const NAMED_CSS_RGB: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0],
  blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255],
  magenta: [255, 0, 255], fuchsia: [255, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128],
  silver: [192, 192, 192], maroon: [128, 0, 0], olive: [128, 128, 0], lime: [0, 255, 0],
  teal: [0, 128, 128], navy: [0, 0, 128], purple: [128, 0, 128], orange: [255, 165, 0],
  gold: [255, 215, 0], pink: [255, 192, 203], brown: [165, 42, 42], transparent: [0, 0, 0],
};

function parseHexRgb(hex: string): [number, number, number] | null {
  if (!hex.startsWith('#')) return null;
  const h = hex.slice(1);
  if (/^[0-9a-fA-F]{3,4}$/.test(h)) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g).toString(16).padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

/**
 * F-f238aaf3: normalize any CSS color (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`,
 * `rgb(...)`, named color, or `var(--token)`) into a guaranteed valid 6-digit
 * `#rrggbb` hex string (default fallback `'#888888'`). Prevents invalid 5-char
 * hex colors like `'#88810'` when appending a 2-digit hex alpha suffix.
 */
export function normalizeHexColor(color: string | undefined, fallback = '#888888'): string {
  const safeFallbackRgb = parseHexRgb(fallback.trim()) ?? [136, 136, 136];
  const safeFallback = rgbToHex(safeFallbackRgb[0], safeFallbackRgb[1], safeFallbackRgb[2]);
  if (!color) return safeFallback;
  const resolved = resolveCssColor(color, safeFallback).trim();
  const hexRgb = parseHexRgb(resolved);
  if (hexRgb) return rgbToHex(hexRgb[0], hexRgb[1], hexRgb[2]);

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(resolved);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return rgbToHex(r, g, b);
    }
  }

  const named = NAMED_CSS_RGB[resolved.toLowerCase()];
  if (named) return rgbToHex(named[0], named[1], named[2]);

  return safeFallback;
}

/**
 * F-f238aaf3: append a 2-digit hex alpha suffix onto a normalized 6-digit
 * `#rrggbb` color, guaranteeing a valid 8-digit `#rrggbbaa` CSS/Canvas2D color.
 */
export function withHexAlpha(color: string | undefined, alphaHex: string, fallback = '#888888'): string {
  const base = normalizeHexColor(color, fallback);
  const safeAlpha = /^[0-9a-fA-F]{2}$/.test(alphaHex) ? alphaHex.toLowerCase() : 'ff';
  return `${base}${safeAlpha}`;
}

/** Convert a CSS color (#RGB, #RRGGBB, rgb/rgba, named, or var(--token)) to `rgba(r,g,b,alpha)` without NaN. */
export function colorToRgba(color: string | undefined, alpha: number, fallbackHex = '#888888'): string {
  const safeAlpha = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 0;
  let resolved = resolveCssColor(color ?? fallbackHex, fallbackHex).trim();
  let rgb = parseHexRgb(resolved);
  if (!rgb) {
    const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(resolved);
    if (rgbMatch) {
      const r = Number(rgbMatch[1]);
      const g = Number(rgbMatch[2]);
      const b = Number(rgbMatch[3]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) rgb = [r, g, b];
    }
  }
  if (!rgb && typeof document !== 'undefined') {
    try {
      const probe = document.createElement('canvas').getContext('2d');
      if (probe) {
        probe.fillStyle = '#010203';
        probe.fillStyle = resolved;
        if (probe.fillStyle !== '#010203' || resolved.toLowerCase() === '#010203') {
          resolved = probe.fillStyle;
          rgb = parseHexRgb(resolved);
        }
      }
    } catch { /* ignore */ }
  }
  if (!rgb) {
    rgb = NAMED_CSS_RGB[resolved.toLowerCase()] ?? parseHexRgb(fallbackHex) ?? [136, 136, 136];
  }
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${safeAlpha})`;
}
