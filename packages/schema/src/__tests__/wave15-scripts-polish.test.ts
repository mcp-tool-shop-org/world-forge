// wave15-scripts-polish.test.ts — F-6599865e regression tests
// Verifies sync-version.mjs subPackageMismatches remediation guidance and
// check-pack.mjs per-package stream grouping on stderr/stdout.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..', '..', '..');
const SYNC_VERSION_SCRIPT = join(REPO_ROOT, 'scripts', 'sync-version.mjs');
const CHECK_PACK_SCRIPT = join(REPO_ROOT, 'scripts', 'check-pack.mjs');

describe('F-6599865e: sync-version.mjs subPackageMismatches remediation & check-pack.mjs stream alignment', () => {
  it('sync-version.mjs --check prints actionable sub-package remediation when only subPackageMismatches fails', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-subpkg-'));
    try {
      writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'tmp-root', version: '2.0.0', type: 'module' }));
      writeFileSync(
        join(tmp, 'README.md'),
        '# Temp\n<!-- version:start -->\nv2.0.0 — 1 tests\n<!-- version:end -->\n',
      );
      writeFileSync(
        join(tmp, 'vitest.config.mjs'),
        `export default { test: { include: ['pass.test.mjs'] } };\n`,
      );
      writeFileSync(
        join(tmp, 'pass.test.mjs'),
        `import { it, expect } from 'vitest';\nit('passes', () => { expect(1).toBe(1); });\n`,
      );

      mkdirSync(join(tmp, 'packages', 'alpha'), { recursive: true });
      writeFileSync(
        join(tmp, 'packages', 'alpha', 'package.json'),
        JSON.stringify({ name: '@tmp/alpha', version: '1.9.0' }),
      );

      const env: NodeJS.ProcessEnv = { ...process.env, WORLD_FORGE_SYNC_VERSION_ROOT: tmp };
      delete env.CI;
      delete env.GITHUB_ACTIONS;

      const res = spawnSync(process.execPath, [SYNC_VERSION_SCRIPT, '--check'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env,
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('sub-package version drift: packages/alpha is v1.9.0, expected v2.0.0');
      expect(res.stderr).toContain('Align the mismatched packages/*/package.json "version" field(s) to match root v2.0.0');
      expect(res.stderr).not.toMatch(/drift detected:[\s\S]*\n\s*\n$/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 20_000);

  it('formatDriftRemediation covers subPackage-only, README-only, and combined drift cleanly', () => {
    const scriptUrl = pathToFileURL(SYNC_VERSION_SCRIPT).href;
    const probe = [
      `import { formatDriftRemediation } from ${JSON.stringify(scriptUrl)};`,
      `console.log(JSON.stringify({`,
      `  subOnly: formatDriftRemediation({ version: '5.0.0', versionDrifted: false, testCountDrifted: false, subPackageMismatches: ['packages/a is v4.0.0, expected v5.0.0'] }),`,
      `  readmeOnly: formatDriftRemediation({ version: '5.0.0', versionDrifted: true, testCountDrifted: true, subPackageMismatches: [] }),`,
      `  both: formatDriftRemediation({ version: '5.0.0', versionDrifted: true, testCountDrifted: false, subPackageMismatches: ['packages/a is v4.0.0, expected v5.0.0'] }),`,
      `}));`,
    ].join('\n');

    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      }),
    ) as { subOnly: string[]; readmeOnly: string[]; both: string[] };

    expect(out.subOnly).toHaveLength(1);
    expect(out.subOnly[0]).toContain('packages/*/package.json');
    expect(out.readmeOnly).toEqual(['Run: node scripts/sync-version.mjs --sync-tests']);
    expect(out.both).toHaveLength(2);
  }, 15_000);

  it('check-pack.mjs groups each failed package header with its FAIL diagnostics on stderr', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wf-check-pack-'));
    try {
      mkdirSync(join(tmp, 'packages', 'good-pkg'), { recursive: true });
      writeFileSync(
        join(tmp, 'packages', 'good-pkg', 'package.json'),
        JSON.stringify({
          name: '@tmp/good-pkg',
          version: '1.0.0',
          main: 'index.js',
          files: ['index.js', 'README.md', 'LICENSE'],
        }),
      );
      writeFileSync(join(tmp, 'packages', 'good-pkg', 'index.js'), 'export const ok = true;\n');
      writeFileSync(join(tmp, 'packages', 'good-pkg', 'README.md'), '# Good\n');
      writeFileSync(join(tmp, 'packages', 'good-pkg', 'LICENSE'), 'MIT\n');

      mkdirSync(join(tmp, 'packages', 'bad-pkg'), { recursive: true });
      writeFileSync(
        join(tmp, 'packages', 'bad-pkg', 'package.json'),
        JSON.stringify({
          name: '@tmp/bad-pkg',
          version: '1.0.0',
          main: 'dist/missing.js',
          files: ['dist', 'README.md', 'LICENSE'],
        }),
      );

      const res = spawnSync(process.execPath, [CHECK_PACK_SCRIPT], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: { ...process.env, WORLD_FORGE_CHECK_PACK_ROOT: tmp },
      });

      expect(res.status).toBe(1);
      // Passing package header + ok line stay grouped on stdout.
      expect(res.stdout).toMatch(/pack @tmp\/good-pkg\r?\n {2}ok \d+ files/);
      expect(res.stdout).not.toContain('pack @tmp/bad-pkg');
      // Failing package header + FAIL diagnostics stay grouped together on stderr.
      expect(res.stderr).toMatch(/pack @tmp\/bad-pkg\r?\n {2}FAIL missing:/);
      expect(res.stderr).toContain('check-pack: 1 package(s) failed');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 20_000);
});
