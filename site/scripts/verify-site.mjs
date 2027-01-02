#!/usr/bin/env node
/**
 * verify-site.mjs — post-build verifier for site/dist/ (ed8620d5).
 *
 * Uses linear indexOf scanning (no HTML-filtering regular expressions) to:
 *   1. Confirm required entrypoints exist and are non-empty.
 *   2. Collect element `id` attributes and `href` / `src` attributes across all
 *      built HTML files while skipping HTML comments, <script>, and <style>.
 *   3. Verify every internal link, asset reference, base-path prefix
 *      (`/world-forge/`), and same-page / cross-page `#fragment` anchor resolves
 *      to a real file or anchor inside `site/dist/`.
 *
 * Usage:
 *   node scripts/verify-site.mjs
 *   node scripts/verify-site.mjs --require-app
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SITE_DIR = resolve(__dirname, '..');
const DIST_DIR = resolve(SITE_DIR, 'dist');
const BASE_PREFIX = '/world-forge';

const args = new Set(process.argv.slice(2));
const requireApp = args.has('--require-app');

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function isAsciiSpace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isTagNameChar(ch) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 65 && code <= 90) ||  // A-Z
    (code >= 48 && code <= 57) ||  // 0-9
    ch === '-' ||
    ch === ':'
  );
}

function isAttrNameChar(ch) {
  return (
    !isAsciiSpace(ch) &&
    ch !== '=' &&
    ch !== '>' &&
    ch !== '/' &&
    ch !== '"' &&
    ch !== "'"
  );
}

/**
 * Linear indexOf HTML scanner (CodeQL-safe: zero HTML-filtering regexes).
 * Extracts `{ ids: Set<string>, refs: Array<{ tag, attr, raw }> }`.
 */
export function scanHtmlDocument(html) {
  const ids = new Set();
  const refs = [];
  const lower = html.toLowerCase();
  const len = html.length;
  let pos = 0;

  while (pos < len) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) break;

    // Skip HTML comments using linear indexOf.
    if (html.startsWith('<!--', lt)) {
      const commentEnd = html.indexOf('-->', lt + 4);
      pos = commentEnd === -1 ? len : commentEnd + 3;
      continue;
    }

    // Skip declarations / processing instructions (<!DOCTYPE ...>, <?...?>).
    const nextCh = html[lt + 1];
    if (!nextCh || nextCh === '!' || nextCh === '?' || nextCh === '/') {
      const gt = html.indexOf('>', lt + 1);
      pos = gt === -1 ? len : gt + 1;
      continue;
    }

    // Read tag name.
    let i = lt + 1;
    while (i < len && isTagNameChar(html[i])) i += 1;
    if (i === lt + 1) {
      pos = lt + 1;
      continue;
    }
    const tag = lower.slice(lt + 1, i);

    // Parse attributes linearly until '>' of this start tag.
    let selfClosing = false;
    while (i < len) {
      while (i < len && isAsciiSpace(html[i])) i += 1;
      if (i >= len) break;
      if (html[i] === '>') {
        i += 1;
        break;
      }
      if (html[i] === '/') {
        if (html[i + 1] === '>') {
          selfClosing = true;
          i += 2;
          break;
        }
        i += 1;
        continue;
      }

      const attrStart = i;
      while (i < len && isAttrNameChar(html[i])) i += 1;
      const attrName = lower.slice(attrStart, i);

      while (i < len && isAsciiSpace(html[i])) i += 1;
      let attrValue = null;
      if (i < len && html[i] === '=') {
        i += 1;
        while (i < len && isAsciiSpace(html[i])) i += 1;
        if (i < len && (html[i] === '"' || html[i] === "'")) {
          const quote = html[i];
          const valStart = i + 1;
          const valEnd = html.indexOf(quote, valStart);
          if (valEnd === -1) {
            attrValue = html.slice(valStart);
            i = len;
          } else {
            attrValue = html.slice(valStart, valEnd);
            i = valEnd + 1;
          }
        } else {
          const valStart = i;
          while (i < len && !isAsciiSpace(html[i]) && html[i] !== '>') i += 1;
          attrValue = html.slice(valStart, i);
        }
      }

      if (attrValue !== null) {
        if (attrName === 'id' && attrValue.length > 0) {
          ids.add(attrValue);
        } else if (attrName === 'href' || attrName === 'src') {
          refs.push({ tag, attr: attrName, raw: attrValue });
        }
      }
    }

    // Skip raw text bodies of <script> and <style> using linear indexOf.
    if (!selfClosing && (tag === 'script' || tag === 'style')) {
      const closeNeedle = `</${tag}`;
      let searchFrom = i;
      let closedAt = -1;
      while (searchFrom < len) {
        const idx = lower.indexOf(closeNeedle, searchFrom);
        if (idx === -1) break;
        const after = lower[idx + closeNeedle.length];
        if (!after || after === '>' || isAsciiSpace(after) || after === '/') {
          const closeGt = html.indexOf('>', idx + closeNeedle.length);
          closedAt = closeGt === -1 ? len : closeGt + 1;
          break;
        }
        searchFrom = idx + closeNeedle.length;
      }
      pos = closedAt === -1 ? len : closedAt;
      continue;
    }

    pos = i;
  }

  return { ids, refs };
}

function isExternalOrSpecial(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('//')) return true;
  const colon = trimmed.indexOf(':');
  const slash = trimmed.indexOf('/');
  const hash = trimmed.indexOf('#');
  const query = trimmed.indexOf('?');
  if (colon !== -1) {
    const beforeDelim =
      (slash === -1 || colon < slash) &&
      (hash === -1 || colon < hash) &&
      (query === -1 || colon < query);
    if (beforeDelim) return true;
  }
  return false;
}

function resolveDistTarget(relPosixPath) {
  const clean = relPosixPath.replace(/^\/+/, '');
  const candidates = [];
  if (!clean) {
    candidates.push('index.html');
  } else if (clean.endsWith('/')) {
    candidates.push(`${clean}index.html`);
  } else if (extname(clean)) {
    candidates.push(clean);
  } else {
    candidates.push(`${clean}/index.html`, `${clean}.html`, clean);
  }
  for (const rel of candidates) {
    const abs = resolve(DIST_DIR, rel);
    if (!abs.startsWith(DIST_DIR)) continue;
    if (existsSync(abs) && statSync(abs).isFile()) {
      return abs;
    }
  }
  return null;
}

function main() {
  if (!existsSync(DIST_DIR)) {
    console.error(`[verify-site] dist directory not found: ${DIST_DIR}`);
    process.exit(1);
  }

  const errors = [];
  const requiredFiles = ['index.html', 'handbook/index.html', '404.html', 'sitemap-index.xml'];
  if (requireApp) {
    requiredFiles.push('app/index.html');
  }

  for (const rel of requiredFiles) {
    const full = resolve(DIST_DIR, rel);
    if (!existsSync(full) || statSync(full).size === 0) {
      errors.push(`missing or empty required build artifact: dist/${rel}`);
    }
  }

  const hasAppDist = existsSync(resolve(DIST_DIR, 'app/index.html'));
  const allFiles = walkFiles(DIST_DIR);
  const htmlFiles = allFiles.filter((f) => f.endsWith('.html'));

  const scannedByAbs = new Map();
  for (const abs of htmlFiles) {
    const html = readFileSync(abs, 'utf8');
    scannedByAbs.set(abs, scanHtmlDocument(html));
  }

  // c6666dc4: verify the landing page built the interactive World Inspector DOM hooks.
  const indexAbs = resolve(DIST_DIR, 'index.html');
  const indexScan = scannedByAbs.get(indexAbs);
  if (indexScan) {
    const requiredInspectorIds = [
      'inspector',
      'wf-inspector-heading',
      'wf-zone-svg',
      'wf-main-tablist',
      'wf-tab-zone',
      'wf-tab-dialogue',
      'wf-tab-validation',
      'wf-tab-export',
      'wf-quick-fix-btn',
    ];
    for (const id of requiredInspectorIds) {
      if (!indexScan.ids.has(id)) {
        errors.push(`index.html: missing required World Inspector DOM id="#${id}"`);
      }
    }
  }

  let checkedLinks = 0;
  let skippedAppLinks = 0;

  for (const abs of htmlFiles) {
    const relFromDist = relative(DIST_DIR, abs).replace(/\\/g, '/');
    const sourceDirPosix = posix.dirname(`/${relFromDist}`);
    const { ids: ownIds, refs } = scannedByAbs.get(abs);

    for (const { tag, attr, raw } of refs) {
      const value = raw.trim();
      if (isExternalOrSpecial(value)) continue;

      // Same-page fragment link.
      if (value.startsWith('#')) {
        checkedLinks += 1;
        const fragment = value.slice(1);
        if (fragment && !ownIds.has(decodeURIComponent(fragment))) {
          errors.push(`${relFromDist}: <${tag} ${attr}="${raw}"> target fragment #${fragment} not found on page`);
        }
        continue;
      }

      checkedLinks += 1;
      const hashIdx = value.indexOf('#');
      const withoutHash = hashIdx === -1 ? value : value.slice(0, hashIdx);
      const fragment = hashIdx === -1 ? '' : value.slice(hashIdx + 1);
      const queryIdx = withoutHash.indexOf('?');
      const pathPart = queryIdx === -1 ? withoutHash : withoutHash.slice(0, queryIdx);

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(pathPart);
      } catch {
        errors.push(`${relFromDist}: <${tag} ${attr}="${raw}"> has malformed URI encoding`);
        continue;
      }

      let distRelPath;
      if (decodedPath.startsWith('/')) {
        if (decodedPath !== BASE_PREFIX && !decodedPath.startsWith(`${BASE_PREFIX}/`)) {
          errors.push(
            `${relFromDist}: <${tag} ${attr}="${raw}"> is root-relative without base prefix "${BASE_PREFIX}/"`,
          );
          continue;
        }
        distRelPath = decodedPath.slice(BASE_PREFIX.length) || '/';
      } else {
        distRelPath = posix.normalize(posix.join(sourceDirPosix, decodedPath));
      }

      if (!requireApp && !hasAppDist && (distRelPath === '/app' || distRelPath === '/app/' || distRelPath.startsWith('/app/'))) {
        skippedAppLinks += 1;
        continue;
      }

      const targetAbs = resolveDistTarget(distRelPath);
      if (!targetAbs) {
        errors.push(`${relFromDist}: <${tag} ${attr}="${raw}"> resolved to missing target dist${distRelPath}`);
        continue;
      }

      if (fragment && targetAbs.endsWith('.html')) {
        const targetScan = scannedByAbs.get(targetAbs);
        let decodedFrag = fragment;
        try {
          decodedFrag = decodeURIComponent(fragment);
        } catch {
          // keep raw fragment
        }
        if (targetScan && !targetScan.ids.has(decodedFrag)) {
          const targetRel = relative(DIST_DIR, targetAbs).replace(/\\/g, '/');
          errors.push(
            `${relFromDist}: <${tag} ${attr}="${raw}"> fragment #${decodedFrag} not found in ${targetRel}`,
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[verify-site] FAILED with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const appNote = !hasAppDist
    ? ` (${skippedAppLinks} /app/ link(s) skipped — dist/app not built; pass --require-app in full CI builds)`
    : '';
  console.log(
    `[verify-site] OK — verified ${htmlFiles.length} HTML files and ${checkedLinks} internal link(s)/asset(s), 0 broken.${appNote}`,
  );
}

main();
