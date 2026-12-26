/**
 * multi-mode-proof.test.ts — INF-FT-010 multi-mode dogfood proof regression suite.
 *
 * Exercises `dogfood/multi-mode-export-proof.ts` as a real subprocess via
 * `tsx-runner.ts` with isolated `--out <tmpDir>` directories (F-a490b775) and
 * verifies full ALLOWED_PACK_KEYS + checkContentPackConformance (F-eabce8b4)
 * and fail-closed exit gates.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureDogfoodPrereqs, runTsxScript } from './tsx-runner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = resolve(__dirname, '../multi-mode-export-proof.ts');

function receiptPathIn(outDir: string): string {
  return resolve(
    outDir,
    `DOGFOOD_MULTI_MODE_PROOF_${new Date().toISOString().slice(0, 10)}.md`,
  );
}

beforeAll(async () => {
  await ensureDogfoodPrereqs(
    'multi-mode-export-proof.ts imports @world-forge/schema, @world-forge/export-ai-rpg, @world-forge/export-godot, and @world-forge/export-unreal.',
  );
}, 20_000);

describe('INF-FT-010: dogfood/multi-mode-export-proof.ts', () => {
  it('exits 0 and passes space-port (space, 64px) and wilderness-trail (wilderness, 48px) in an isolated --out dir', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'wf-mm-pass-'));
    try {
      const { code, stdout, stderr } = await runTsxScript(SCRIPT_PATH, {}, ['--out', outDir]);
      if (code !== 0) {
        throw new Error(`multi-mode-export-proof.ts failed (exit ${code}):\nstdout:\n${stdout}\nstderr:\n${stderr}`);
      }
      expect(code).toBe(0);
      expect(stdout).toContain('Done.');
      expect(stdout).toContain('proof-space-port');
      expect(stdout).toContain('proof-wilderness-trail');
      expect(stdout).toContain('ALLOWED_PACK_KEYS clean');
      expect(stdout).toContain('checkContentPackConformance');

      const receipt = await readFile(receiptPathIn(outDir), 'utf-8');
      expect(receipt).toContain('**Verdict:** **PASS**');
      expect(receipt).toContain('`space`');
      expect(receipt).toContain('`wilderness`');
      expect(receipt).toContain('64px');
      expect(receipt).toContain('48px');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('exits non-zero and writes honest FAIL receipt into isolated --out when WORLD_FORGE_FORCE_MULTI_MODE_FAIL=1', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'wf-mm-fail-'));
    try {
      const { code, stdout } = await runTsxScript(
        SCRIPT_PATH,
        { WORLD_FORGE_FORCE_MULTI_MODE_FAIL: '1' },
        [`--out=${outDir}`],
      );
      expect(code).not.toBe(0);
      expect(stdout).not.toContain('Done.');
      expect(stdout).toContain('Test-injected failure');

      const receipt = await readFile(receiptPathIn(outDir), 'utf-8');
      expect(receipt).toContain('**Verdict:** **FAIL**');
      expect(receipt).toContain('Multi-mode export proof FAILED');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('F-b7d5e6da: fails closed (VERDICT: FAIL, exit non-zero) when @ai-rpg-engine/content-schema cannot be loaded', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'wf-mm-missing-cs-'));
    const outDir = join(tempDir, 'out');
    try {
      const hookPath = join(tempDir, 'block-content-schema.mjs');
      await writeFile(
        hookPath,
        [
          `import { registerHooks } from 'node:module';`,
          `registerHooks({`,
          `  resolve(specifier, context, nextResolve) {`,
          `    if (specifier === '@ai-rpg-engine/content-schema') {`,
          `      const err = new Error('Simulated missing @ai-rpg-engine/content-schema');`,
          `      err.code = 'ERR_MODULE_NOT_FOUND';`,
          `      throw err;`,
          `    }`,
          `    return nextResolve(specifier, context);`,
          `  },`,
          `});`,
        ].join('\n'),
        'utf-8',
      );
      const hookUrl = pathToFileURL(hookPath).href;
      const { code, stdout } = await runTsxScript(
        SCRIPT_PATH,
        { NODE_OPTIONS: `--import=${hookUrl}` },
        ['--out', outDir],
      );
      expect(code).not.toBe(0);
      expect(stdout).toContain('VERDICT: FAIL');
      expect(stdout).not.toContain('VERDICT: PASS');
      expect(stdout).not.toContain('Done.');
      expect(stdout).toContain('Simulated missing @ai-rpg-engine/content-schema');

      const receipt = await readFile(receiptPathIn(outDir), 'utf-8');
      expect(receipt).toContain('**Verdict:** **FAIL**');
      expect(receipt).toContain('@ai-rpg-engine/content-schema');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('F-a490b775: exits 2 on missing --out value or unknown CLI flag', async () => {
    const missing = await runTsxScript(SCRIPT_PATH, {}, ['--out']);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toMatch(/--out requires/i);

    const unknown = await runTsxScript(SCRIPT_PATH, {}, ['--bogus-flag']);
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toMatch(/unknown argument/i);
  }, 60_000);
});
