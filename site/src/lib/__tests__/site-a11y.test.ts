import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SITE_DIR = resolve(__dirname, '../../..');
const DIST_DIR = join(SITE_DIR, 'dist');

function readSiteFile(relPath: string): string {
  return readFileSync(join(SITE_DIR, relPath), 'utf8').replaceAll('\r\n', '\n');
}

function relativeLuminance(hex: string): number {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  const intVal = Number.parseInt(clean, 16);
  const channels = [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const r = channels[0] ?? 0;
  const g = channels[1] ?? 0;
  const b = channels[2] ?? 0;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseCustomProps(block: string): Record<string, string> {
  const props: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    const key = match[1];
    const value = match[2];
    if (key && value) {
      props[key] = value.trim();
    }
  }
  return props;
}

function resolveColor(token: string, vars: Record<string, string>, depth = 0): string {
  if (depth > 8) throw new Error(`Circular CSS var reference for "${token}"`);
  const val = vars[token];
  if (!val) throw new Error(`Missing CSS custom property "${token}"`);
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val;
  const varMatch = /^var\((--[a-z0-9-]+)\)$/i.exec(val);
  if (varMatch && varMatch[1]) return resolveColor(varMatch[1], vars, depth + 1);
  throw new Error(`Unsupported color value "${val}" for "${token}"`);
}

function extractRuleBlock(css: string, selectorStart: string): string {
  const idx = css.indexOf(selectorStart);
  if (idx === -1) throw new Error(`Selector "${selectorStart}" not found`);
  const openBrace = css.indexOf('{', idx);
  if (openBrace === -1) throw new Error(`Opening brace missing for "${selectorStart}"`);
  const closeBrace = css.indexOf('}', openBrace + 1);
  if (closeBrace === -1) throw new Error(`Closing brace missing for "${selectorStart}"`);
  return css.slice(openBrace + 1, closeBrace);
}

function collectHtmlFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectHtmlFiles(full));
    } else if (entry.endsWith('.html')) {
      files.push(full);
    }
  }
  return files;
}

function isAsciiSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isAttrNameChar(ch: string | undefined): boolean {
  return (
    ch !== undefined &&
    !isAsciiSpace(ch) &&
    ch !== '=' &&
    ch !== '>' &&
    ch !== '/' &&
    ch !== '"' &&
    ch !== "'"
  );
}

/**
 * Linear indexOf opening-tag scanner (CodeQL-safe: zero HTML-filtering regexes).
 */
function findOpeningTags(html: string, tagName: string): string[] {
  const tags: string[] = [];
  const lower = html.toLowerCase();
  const needle = `<${tagName.toLowerCase()}`;
  let cursor = 0;

  while (cursor < html.length) {
    const start = lower.indexOf(needle, cursor);
    if (start === -1) break;
    const after = lower[start + needle.length];
    if (after !== '>' && after !== '/' && !isAsciiSpace(after)) {
      cursor = start + needle.length;
      continue;
    }
    const end = html.indexOf('>', start);
    if (end === -1) break;
    tags.push(html.slice(start, end + 1));
    cursor = end + 1;
  }
  return tags;
}

/**
 * Linear character-by-character attribute parser for a single opening tag (zero regexes).
 */
function parseTagAttrs(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let i = 1;
  // Skip tag name.
  while (i < tag.length && !isAsciiSpace(tag[i]) && tag[i] !== '>' && tag[i] !== '/') {
    i += 1;
  }
  while (i < tag.length) {
    while (i < tag.length && (isAsciiSpace(tag[i]) || tag[i] === '/')) i += 1;
    if (i >= tag.length || tag[i] === '>') break;
    const nameStart = i;
    while (i < tag.length && isAttrNameChar(tag[i])) i += 1;
    if (i === nameStart) {
      i += 1;
      continue;
    }
    const name = tag.slice(nameStart, i).toLowerCase();
    while (i < tag.length && isAsciiSpace(tag[i])) i += 1;
    let value = '';
    if (tag[i] === '=') {
      i += 1;
      while (i < tag.length && isAsciiSpace(tag[i])) i += 1;
      if (tag[i] === '"' || tag[i] === "'") {
        const quote = tag[i];
        const valStart = i + 1;
        const valEnd = tag.indexOf(quote, valStart);
        if (valEnd === -1) {
          value = tag.slice(valStart);
          i = tag.length;
        } else {
          value = tag.slice(valStart, valEnd);
          i = valEnd + 1;
        }
      } else {
        const valStart = i;
        while (i < tag.length && !isAsciiSpace(tag[i]) && tag[i] !== '>') i += 1;
        value = tag.slice(valStart, i);
      }
    }
    attrs.set(name, value);
  }
  return attrs;
}

describe('Starlight docs accessibility (9ad55f3d)', () => {
  it('wires Search and MobileMenuToggle overrides in site/astro.config.mjs', () => {
    const config = readSiteFile('astro.config.mjs');
    expect(config).toContain("Search: './src/components/starlight/Search.astro'");
    expect(config).toContain("MobileMenuToggle: './src/components/starlight/MobileMenuToggle.astro'");
  });

  it('meets WCAG 2.2 AA contrast for Starlight dark palette, hairline borders, and Expressive Code focus tokens', () => {
    const css = readSiteFile('src/styles/starlight-custom.css');
    const tokenBlock = extractRuleBlock(css, ':root,\n:root[data-theme=\'light\'],\n:root ::backdrop');
    const vars = parseCustomProps(tokenBlock);

    const textTokens = [
      '--sl-color-white',
      '--sl-color-gray-1',
      '--sl-color-gray-2',
      '--sl-color-gray-3',
      '--sl-color-text',
      '--sl-color-text-accent',
      '--sl-color-accent',
      '--sl-color-accent-high',
    ];
    for (const token of textTokens) {
      const hex = resolveColor(token, vars);
      expect(contrastRatio(hex, '#09090b'), `${token} (${hex}) on #09090b`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex, '#18181b'), `${token} (${hex}) on #18181b`).toBeGreaterThanOrEqual(4.5);
    }

    const invert = resolveColor('--sl-color-text-invert', vars);
    const accent = resolveColor('--sl-color-accent', vars);
    expect(contrastRatio(invert, accent), 'text-invert on accent').toBeGreaterThanOrEqual(4.5);

    for (const token of ['--sl-color-hairline', '--sl-color-hairline-light', '--ec-brdCol', '--ec-focusBrd']) {
      const hex = resolveColor(token, vars);
      expect(contrastRatio(hex, '#09090b'), `${token} (${hex}) on #09090b`).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(hex, '#18181b'), `${token} (${hex}) on #18181b`).toBeGreaterThanOrEqual(3.0);
    }
  });

  it('wires polite live region, MutationObserver, aria-hidden kbd, hairline borders, and placeholder contrast in Search.astro', () => {
    const search = readSiteFile('src/components/starlight/Search.astro');
    expect(search).toContain("import { Icon } from '@astrojs/starlight/components';");
    expect(search).toContain('// @ts-expect-error Starlight virtual module provided at build time');
    expect(search).toContain('<kbd class="sl-hidden md:sl-flex" style="display: none" aria-hidden="true">');
    expect(search).toContain('border: 1px solid var(--sl-color-hairline);');
    expect(search).toContain('--pagefind-ui-border: var(--sl-color-hairline);');
    expect(search).not.toContain('border: 1px solid var(--sl-color-gray-5);');
    expect(search).not.toContain('--pagefind-ui-border: var(--sl-color-gray-5);');

    expect(search).toContain('class="sl-search-status"');
    expect(search).toContain('role="status"');
    expect(search).toContain('aria-live="polite"');
    expect(search).toContain('aria-atomic="true"');
    expect(search).toContain('data-search-status');
    expect(search).toContain("this.querySelector<HTMLElement>('[data-search-status]')");
    expect(search).toContain("if (statusRegion) statusRegion.textContent = '';");
    expect(search).toContain('.pagefind-ui__message');
    expect(search).toContain('new MutationObserver(syncSearchStatus)');
    expect(search).toContain('.sl-search-status {');

    const placeholderBlock = extractRuleBlock(
      search,
      '#starlight__search .pagefind-ui__search-input::placeholder',
    );
    expect(placeholderBlock).toContain('color: var(--sl-color-gray-3);');
    expect(placeholderBlock).toContain('opacity: 1;');
  });

  it('toggles aria-expanded on the button element itself in MobileMenuToggle.astro', () => {
    const toggle = readSiteFile('src/components/starlight/MobileMenuToggle.astro');
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('aria-controls="starlight__sidebar"');
    expect(toggle).toContain("this.btn.setAttribute('aria-expanded', String(expanded))");
    expect(toggle).not.toContain("this.setAttribute('aria-expanded'");
  });

  it('defines focus-visible (including pre), SC 1.4.10 reflow, and SC 2.5.8 24px chrome target rules in starlight-custom.css', () => {
    const css = readSiteFile('src/styles/starlight-custom.css');
    expect(css).toContain('--ec-focusBrd');
    expect(css).toContain('pre:focus-visible');
    expect(css).toContain('.expressive-code pre:focus-visible');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('min-height: 24px');
    expect(css).toContain('min-width: 24px');
    expect(css).toContain('#starlight__search .pagefind-ui__search-input::placeholder');
  });

  it('verifies built site/dist handbook HTML accessibility markers when dist is present', () => {
    const handbookDir = join(DIST_DIR, 'handbook');
    if (!existsSync(handbookDir)) {
      return;
    }

    const handbookPages = collectHtmlFiles(handbookDir);
    expect(handbookPages.length).toBeGreaterThanOrEqual(1);

    for (const page of handbookPages) {
      const html = readFileSync(page, 'utf8');

      const shortcutKbds = findOpeningTags(html, 'kbd').filter((tag) => {
        const cls = parseTagAttrs(tag).get('class') ?? '';
        return cls.includes('sl-hidden') && cls.includes('md:sl-flex');
      });
      expect(shortcutKbds.length, `search kbd present in ${page}`).toBeGreaterThanOrEqual(1);
      for (const kbd of shortcutKbds) {
        expect(parseTagAttrs(kbd).get('aria-hidden'), `aria-hidden on ${kbd}`).toBe('true');
      }

      const statusRegions = findOpeningTags(html, 'div').filter((tag) =>
        parseTagAttrs(tag).has('data-search-status'),
      );
      expect(statusRegions.length, `[data-search-status] present in ${page}`).toBe(1);
      const statusAttrs = parseTagAttrs(statusRegions[0] ?? '');
      expect(statusAttrs.get('role'), `role on status region in ${page}`).toBe('status');
      expect(statusAttrs.get('aria-live'), `aria-live on status region in ${page}`).toBe('polite');
      expect(statusAttrs.get('aria-atomic'), `aria-atomic on status region in ${page}`).toBe('true');

      const menuButtons = findOpeningTags(html, 'button').filter(
        (tag) => parseTagAttrs(tag).get('aria-controls') === 'starlight__sidebar',
      );
      expect(menuButtons.length, `mobile menu button present in ${page}`).toBe(1);
      expect(
        parseTagAttrs(menuButtons[0] ?? '').get('aria-expanded'),
        `aria-expanded on mobile menu button in ${page}`,
      ).toBe('false');
    }
  });
});
