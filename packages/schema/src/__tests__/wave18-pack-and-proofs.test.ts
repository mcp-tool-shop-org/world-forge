// wave18-pack-and-proofs.test.ts — F-6d4ede4b regression tests
// Verifies @world-forge/editor tarball manifest rules in scripts/check-pack.mjs
// and multi-mode proof runner registration in scripts/run-proofs.mjs.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SCHEMA_VERSION } from '../validate.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..', '..', '..');
const CHECK_PACK_SCRIPT = join(REPO_ROOT, 'scripts', 'check-pack.mjs');
const RUN_PROOFS_SCRIPT = join(REPO_ROOT, 'scripts', 'run-proofs.mjs');

type PackVerdict = {
  missing: string[];
  forbidden: string[];
  sizeErrors: string[];
};

function runValidatePackManifest(
  pkg: Record<string, unknown>,
  packInfo: { files: string[]; size: number; unpackedSize: number },
): PackVerdict {
  const scriptUrl = pathToFileURL(CHECK_PACK_SCRIPT).href;
  const probe = [
    `import { validatePackManifest } from ${JSON.stringify(scriptUrl)};`,
    `console.log(JSON.stringify(validatePackManifest(${JSON.stringify(pkg)}, ${JSON.stringify(packInfo)})));`,
  ].join('\n');
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }),
  ) as PackVerdict;
}

describe('F-6d4ede4b: @world-forge/editor tarball pack gate & multi-mode proof registration', () => {
  it('preserves v5.x major schema compatibility aligned with lockstep release version', () => {
    expect(SCHEMA_VERSION).toMatch(/^5\.\d+\.\d+$/);
  });

  it('passes @world-forge/editor when dist/index.html, dist/assets/*.js, bin/world-forge-editor.mjs, README.md, and LICENSE are present without bloat', () => {
    const pkg = {
      name: '@world-forge/editor',
      files: ['dist', '!dist/logo.png', 'bin', 'README.md', 'LICENSE'],
      bin: { 'world-forge-editor': 'bin/world-forge-editor.mjs' },
    };
    const verdict = runValidatePackManifest(pkg, {
      files: [
        'package.json',
        'README.md',
        'LICENSE',
        'bin/world-forge-editor.mjs',
        'dist/index.html',
        'dist/assets/index-abc123.js',
        'dist/assets/index-abc123.css',
        'dist/mark.svg',
      ],
      size: 420_000,
      unpackedSize: 1_500_000,
    });

    expect(verdict.missing).toEqual([]);
    expect(verdict.forbidden).toEqual([]);
    expect(verdict.sizeErrors).toEqual([]);
  });

  it('requires dist/index.html, dist/assets/*.js, and declared bin/world-forge-editor.mjs for @world-forge/editor', () => {
    const pkg = {
      name: '@world-forge/editor',
      files: ['dist', 'bin', 'README.md', 'LICENSE'],
      bin: { 'world-forge-editor': 'bin/world-forge-editor.mjs' },
    };
    const verdict = runValidatePackManifest(pkg, {
      files: ['package.json', 'README.md', 'LICENSE', 'dist/assets/style.css'],
      size: 100_000,
      unpackedSize: 200_000,
    });

    expect(verdict.missing).toContain('dist/index.html');
    expect(verdict.missing).toContain('dist/assets/*.js');
    expect(verdict.missing.some((m) => m.includes('bin/world-forge-editor.mjs'))).toBe(true);
  });

  it('forbids dist/logo.png globally and forbids *.map files for @world-forge/editor', () => {
    const editorVerdict = runValidatePackManifest(
      {
        name: '@world-forge/editor',
        files: ['dist', 'bin', 'README.md', 'LICENSE'],
        bin: { 'world-forge-editor': 'bin/world-forge-editor.mjs' },
      },
      {
        files: [
          'package.json',
          'README.md',
          'LICENSE',
          'bin/world-forge-editor.mjs',
          'dist/index.html',
          'dist/assets/index-abc123.js',
          'dist/assets/index-abc123.js.map',
          'dist/logo.png',
        ],
        size: 500_000,
        unpackedSize: 1_800_000,
      },
    );

    expect(editorVerdict.missing).toEqual([]);
    expect(editorVerdict.forbidden).toEqual([
      'dist/logo.png',
      'dist/assets/index-abc123.js.map',
    ]);

    const otherPkgVerdict = runValidatePackManifest(
      { name: '@world-forge/schema', files: ['dist', 'README.md', 'LICENSE'] },
      {
        files: ['package.json', 'README.md', 'LICENSE', 'dist/index.js', 'dist/index.js.map', 'dist/logo.png'],
        size: 100_000,
        unpackedSize: 300_000,
      },
    );
    expect(otherPkgVerdict.forbidden).toEqual(['dist/logo.png']);
  });

  it('registers all 5 proof runners including multi-mode in scripts/run-proofs.mjs and updates USAGE', () => {
    const scriptUrl = pathToFileURL(RUN_PROOFS_SCRIPT).href;
    const probe = [
      `import { runners, USAGE } from ${JSON.stringify(scriptUrl)};`,
      `console.log(JSON.stringify({ runners, USAGE }));`,
    ].join('\n');
    const { runners, USAGE } = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      }),
    ) as {
      runners: Array<{ id: string; file: string; godotOptional?: boolean }>;
      USAGE: string;
    };

    expect(runners).toEqual([
      { id: 'multi-target', file: 'dogfood/multi-target-export-proof.ts' },
      { id: 'multi-mode', file: 'dogfood/multi-mode-export-proof.ts' },
      { id: 'unreal-smoke', file: 'dogfood/run-unreal-smoke.ts' },
      { id: 'ai-rpg-smoke', file: 'dogfood/run-ai-rpg-smoke.ts' },
      { id: 'godot-smoke', file: 'dogfood/run-godot-smoke.ts', godotOptional: true },
    ]);
    expect(USAGE).toContain('multi-mode');
    expect(USAGE).toContain('five');

    const helpRes = spawnSync(process.execPath, [RUN_PROOFS_SCRIPT, '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(helpRes.status).toBe(0);
    expect(helpRes.stdout).toContain('multi-mode');
  });

  it('documents Scope & Design Philosophy in packages/renderer-2d/README.md', () => {
    const readme = readFileSync(join(REPO_ROOT, 'packages', 'renderer-2d', 'README.md'), 'utf8');
    expect(readme).toContain('## Scope & Design Philosophy');
    expect(readme).toContain('minimal 2D embeddable PixiJS v8 viewer');
    expect(readme).toContain('@world-forge/editor');
  });
});
