import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  USAGE,
  buildIsolatedPackageJson,
  collectSmokeTargets,
  discoverPublishablePackages,
  parseSinglePackFilename,
// @ts-expect-error - untyped .mjs script helper
} from '../../scripts/smoke-pack-install.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const PACKAGES_DIR = resolve(REPO_ROOT, 'packages');

describe('smoke-pack-install.mjs (dfa21ded)', () => {
  it('documents CLI usage clearly', () => {
    expect(USAGE).toContain('node scripts/smoke-pack-install.mjs');
    expect(USAGE).toContain('--help');
  });

  it('discovers all 7 publishable workspace packages under packages/', () => {
    const pkgs = discoverPublishablePackages(PACKAGES_DIR);
    const names = pkgs.map((p: { name: string }) => p.name);
    expect(names).toEqual([
      '@world-forge/editor',
      '@world-forge/export-ai-rpg',
      '@world-forge/export-godot',
      '@world-forge/export-unreal',
      '@world-forge/mcp',
      '@world-forge/renderer-2d',
      '@world-forge/schema',
    ]);
  });

  it('parses tarball filenames from npm pack --json even with leading hook output', () => {
    expect(parseSinglePackFilename('[{"filename":"world-forge-schema-5.5.1.tgz"}]')).toBe(
      'world-forge-schema-5.5.1.tgz',
    );
    expect(
      parseSinglePackFilename('> prepack hook line\n{"filename":"world-forge-editor-5.5.1.tgz"}'),
    ).toBe('world-forge-editor-5.5.1.tgz');
    expect(() => parseSinglePackFilename('[{}]')).toThrow(/tarball filename/i);
  });

  it('builds an isolated consumer package.json pinning dependencies and overrides to local tarballs', () => {
    const manifest = buildIsolatedPackageJson([
      { name: '@world-forge/schema', tarballPath: 'C:\\tmp\\tarballs\\schema.tgz' },
      { name: '@world-forge/mcp', tarballPath: '/tmp/tarballs/mcp.tgz' },
    ]);
    expect(manifest.private).toBe(true);
    expect(manifest.type).toBe('module');
    expect(manifest.dependencies['@world-forge/schema']).toBe('file:C:/tmp/tarballs/schema.tgz');
    expect(manifest.overrides['@world-forge/schema']).toBe('file:C:/tmp/tarballs/schema.tgz');
    expect(manifest.dependencies['@world-forge/mcp']).toBe('file:/tmp/tarballs/mcp.tgz');
    expect(manifest.overrides['@world-forge/mcp']).toBe('file:/tmp/tarballs/mcp.tgz');
  });

  it('collects all 6 ESM import targets and all 5 CLI/MCP binaries across packages/', () => {
    const pkgs = discoverPublishablePackages(PACKAGES_DIR);
    const { importTargets, binTargets } = collectSmokeTargets(pkgs);
    expect(importTargets).toEqual([
      '@world-forge/export-ai-rpg',
      '@world-forge/export-godot',
      '@world-forge/export-unreal',
      '@world-forge/mcp',
      '@world-forge/renderer-2d',
      '@world-forge/schema',
    ]);
    expect(binTargets.map((b: { binName: string }) => b.binName).sort()).toEqual([
      'world-forge-editor',
      'world-forge-export',
      'world-forge-export-godot',
      'world-forge-export-unreal',
      'world-forge-mcp',
    ]);

    // Also supports string-form `bin` entries.
    const stringBin = collectSmokeTargets([
      { name: '@scope/cli-tool', main: null, exports: null, bin: './bin/cli.js' },
    ]);
    expect(stringBin.importTargets).toEqual([]);
    expect(stringBin.binTargets).toEqual([
      { binName: 'cli-tool', pkgName: '@scope/cli-tool', relPath: 'bin/cli.js' },
    ]);
  });

  it('is wired into .github/workflows/ci.yml on the Node 24 leg after Pack contents', () => {
    const ci = readFileSync(resolve(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8');
    const packIdx = ci.indexOf('- name: Pack contents (SHIP_GATE D)');
    const smokeIdx = ci.indexOf('- name: Tarball install smoke test');
    expect(packIdx).toBeGreaterThan(0);
    expect(smokeIdx).toBeGreaterThan(packIdx);
    const snippet = ci.slice(smokeIdx, smokeIdx + 200);
    expect(snippet).toContain('matrix.node-version == 24');
    expect(snippet).toContain('node scripts/smoke-pack-install.mjs');
  });
});
