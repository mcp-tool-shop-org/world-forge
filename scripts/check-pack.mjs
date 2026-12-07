#!/usr/bin/env node
// check-pack.mjs — F-c3504879: SHIP_GATE D actually runs `npm pack --dry-run`.
// Asserts each published workspace tarball contains dist/, README.md, and LICENSE.

import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = join(root, 'packages');
const required = ['README.md', 'LICENSE'];
const MAX_TARBALL_BYTES = 1_150_000;
const MAX_UNPACKED_BYTES = 3_500_000;

function packListing(pkgDir) {
  const raw = execSync('npm pack --dry-run --json', {
    cwd: pkgDir,
    encoding: 'utf8',
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(raw);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  const rawFiles = Array.isArray(entry?.files) ? entry.files : [];
  const files = rawFiles.map((f) => (typeof f === 'string' ? f : f.path)).filter(Boolean);
  return {
    files,
    size: typeof entry?.size === 'number' ? entry.size : 0,
    unpackedSize: typeof entry?.unpackedSize === 'number' ? entry.unpackedSize : 0,
  };
}

let failed = 0;
let checked = 0;
const dirs = readdirSync(packagesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(packagesDir, d.name, 'package.json')))
  .map((d) => d.name);

for (const name of dirs) {
  const pkgDir = join(packagesDir, name);
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  if (pkg.private) continue;
  checked += 1;
  console.log(`pack ${pkg.name}`);
  let packInfo;
  try {
    packInfo = packListing(pkgDir);
  } catch (err) {
    console.error(`  FAIL npm pack --dry-run: ${err instanceof Error ? err.message : err}`);
    failed += 1;
    continue;
  }
  const { files, size, unpackedSize } = packInfo;
  const missing = [];
  const claimsDist = Array.isArray(pkg.files) && pkg.files.some((f) => f === 'dist' || f === 'dist/');
  if (claimsDist && !files.some((p) => p === 'dist' || p.startsWith('dist/'))) {
    missing.push('dist/ (listed in files but not in the tarball)');
  }
  for (const need of required) {
    if (!files.includes(need)) missing.push(need);
  }
  if (existsSync(join(pkgDir, 'LICENSE')) && !files.includes('LICENSE')) {
    missing.push('LICENSE');
  }

  const forbidden = files.filter(
    (p) => p === 'logo.png' || p === 'public/logo.png' || /^README\..+\.md$/.test(p),
  );
  const sizeErrors = [];
  if (size > MAX_TARBALL_BYTES) {
    sizeErrors.push(`tarball size ${size} exceeds ${MAX_TARBALL_BYTES} bytes`);
  }
  if (unpackedSize > MAX_UNPACKED_BYTES) {
    sizeErrors.push(`unpacked size ${unpackedSize} exceeds ${MAX_UNPACKED_BYTES} bytes`);
  }

  if (missing.length > 0 || forbidden.length > 0 || sizeErrors.length > 0) {
    if (missing.length > 0) console.error(`  FAIL missing: ${missing.join(', ')}`);
    if (forbidden.length > 0) console.error(`  FAIL forbidden tarball files: ${forbidden.join(', ')}`);
    if (sizeErrors.length > 0) console.error(`  FAIL size guard: ${sizeErrors.join('; ')}`);
    failed += 1;
  } else {
    console.log(`  ok ${files.length} files (${size} bytes)`);
  }
}

if (failed > 0) {
  console.error(`check-pack: ${failed} package(s) failed`);
  process.exit(1);
}
console.log(`check-pack: ${checked} package(s) ok`);
