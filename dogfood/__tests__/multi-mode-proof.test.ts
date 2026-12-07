/**
 * multi-mode-proof.test.ts — INF-FT-010 multi-mode dogfood proof regression suite.
 *
 * Exercises `dogfood/multi-mode-export-proof.ts` as a real subprocess via
 * `tsx-runner.ts` and verifies the dated proof receipt + fail-closed exit gate.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDogfoodPrereqs, runTsxScript } from './tsx-runner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = resolve(__dirname, '../multi-mode-export-proof.ts');

function receiptPathForToday(): string {
  return resolve(
    __dirname,
    `../output/DOGFOOD_MULTI_MODE_PROOF_${new Date().toISOString().slice(0, 10)}.md`,
  );
}

beforeAll(async () => {
  await ensureDogfoodPrereqs(
    'multi-mode-export-proof.ts imports @world-forge/schema, @world-forge/export-ai-rpg, @world-forge/export-godot, and @world-forge/export-unreal.',
  );
}, 20_000);

describe('INF-FT-010: dogfood/multi-mode-export-proof.ts', () => {
  it('exits 0 and passes space-port (space, 64px) and wilderness-trail (wilderness, 48px) across all three lanes', async () => {
    const { code, stdout, stderr } = await runTsxScript(SCRIPT_PATH);
    if (code !== 0) {
      throw new Error(`multi-mode-export-proof.ts failed (exit ${code}):\nstdout:\n${stdout}\nstderr:\n${stderr}`);
    }
    expect(code).toBe(0);
    expect(stdout).toContain('Done.');
    expect(stdout).toContain('proof-space-port');
    expect(stdout).toContain('proof-wilderness-trail');

    const receipt = await readFile(receiptPathForToday(), 'utf-8');
    expect(receipt).toContain('**Verdict:** **PASS**');
    expect(receipt).toContain('`space`');
    expect(receipt).toContain('`wilderness`');
    expect(receipt).toContain('64px');
    expect(receipt).toContain('48px');
  }, 60_000);

  it('exits non-zero and writes honest FAIL receipt when WORLD_FORGE_FORCE_MULTI_MODE_FAIL=1', async () => {
    const { code, stdout } = await runTsxScript(SCRIPT_PATH, {
      WORLD_FORGE_FORCE_MULTI_MODE_FAIL: '1',
    });
    expect(code).not.toBe(0);
    expect(stdout).not.toContain('Done.');
    expect(stdout).toContain('Test-injected failure');

    const receipt = await readFile(receiptPathForToday(), 'utf-8');
    expect(receipt).toContain('**Verdict:** **FAIL**');
    expect(receipt).toContain('Multi-mode export proof FAILED');
  }, 60_000);
});
