// run-proofs.test.ts — regression coverage for F-cba32b2a.

import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const SCRIPT_URL = pathToFileURL(resolve(REPO_ROOT, 'scripts/run-proofs.mjs')).href;

type RunnerResult = {
    id: string;
    verdict: string;
    detail: string;
    errorMessage: string;
};

describe('run-proofs.mjs evaluateProofRunnerResult (F-cba32b2a)', () => {
    it('does not mask exit-1 crashes mentioning godot_bin_missing as SKIPPED', () => {
        const probe = [
            `import { evaluateProofRunnerResult } from ${JSON.stringify(SCRIPT_URL)};`,
            `const optional = { id: 'godot-smoke', godotOptional: true };`,
            `const required = { id: 'unreal-smoke' };`,
            `console.log(JSON.stringify({`,
            `  exit1WithToken: evaluateProofRunnerResult(optional, { status: 1, stdout: 'godot_bin_missing boom', stderr: '' }),`,
            `  exit2WithoutGodot: evaluateProofRunnerResult(optional, { status: 2, stdout: 'unrelated cli error', stderr: '' }),`,
            `  exit2WithGodotMissing: evaluateProofRunnerResult(optional, { status: 2, stdout: '', stderr: 'Godot 4 not found.' }),`,
            `  exit2WithToken: evaluateProofRunnerResult(optional, { status: 2, stdout: 'GODOT_BIN_MISSING', stderr: '' }),`,
            `  requiredExit2: evaluateProofRunnerResult(required, { status: 2, stdout: 'GODOT_BIN_MISSING', stderr: '' }),`,
            `  timedOut: evaluateProofRunnerResult(optional, { status: null, signal: 'SIGTERM', stdout: '', stderr: '', error: { code: 'ETIMEDOUT', message: 'spawnSync timed out' } }),`,
            `  passed: evaluateProofRunnerResult(optional, { status: 0, stdout: 'ok', stderr: '' }),`,
            `}));`,
        ].join('\n');

        const out = JSON.parse(
            execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
            }),
        ) as Record<string, RunnerResult>;

        expect(out.exit1WithToken.verdict).toBe('FAIL');
        expect(out.exit1WithToken.detail).toBe('exit 1');
        expect(out.exit2WithoutGodot.verdict).toBe('FAIL');
        expect(out.exit2WithoutGodot.detail).toBe('exit 2');
        expect(out.exit2WithGodotMissing.verdict).toBe('SKIPPED');
        expect(out.exit2WithToken.verdict).toBe('SKIPPED');
        expect(out.requiredExit2.verdict).toBe('FAIL');
        expect(out.timedOut.verdict).toBe('FAIL');
        expect(out.timedOut.detail).toMatch(/^timeout/);
        expect(out.passed.verdict).toBe('PASS');
    });

    it('formats the summary table with a detail header and clean verdict padding (F-88517f3e)', () => {
        const probe = [
            `import { formatProofTable } from ${JSON.stringify(SCRIPT_URL)};`,
            `console.log(JSON.stringify(formatProofTable([`,
            `  { id: 'multi-target', verdict: 'PASS', detail: '' },`,
            `  { id: 'unreal-smoke', verdict: 'FAIL', detail: 'exit 1' },`,
            `  { id: 'godot-smoke', verdict: 'SKIPPED', detail: 'Godot binary missing' },`,
            `])));`,
        ].join('\n');

        const lines = JSON.parse(
            execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
            }),
        ) as string[];

        expect(lines).toEqual([
            'id               verdict  detail',
            'multi-target     PASS',
            'unreal-smoke     FAIL     exit 1',
            'godot-smoke      SKIPPED  Godot binary missing',
        ]);
        expect(lines[0].indexOf('detail')).toBe(lines[2].indexOf('exit 1'));
        expect(lines[0].indexOf('detail')).toBe(lines[3].indexOf('Godot binary missing'));
        expect(lines[1]).not.toMatch(/\s+$/);
    });
});
