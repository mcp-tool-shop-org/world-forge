// dogfood-runner-exit-codes.test.ts — F-66a22d53 / F-6551ab6c / F-b0172a8e.
//
// chapel-threshold.ts and multi-target-export-proof.ts already have real-
// subprocess exit-code tests. The remaining dogfood/*.ts runners with the
// same "print a verdict / write a receipt / fall off the end" shape did not.
// Each FORCE-env here is checked only by the script, never set in a normal run.

import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';
import { ensureDogfoodPrereqs, REPO_ROOT, runTsxScript } from './tsx-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

beforeAll(async () => {
    await ensureDogfoodPrereqs(`dogfood runners transitively import @world-forge/schema's built output.`);
}, 20_000);

function runScript(
    scriptPath: string,
    extraEnv: Record<string, string> = {},
    extraArgs: string[] = [],
): Promise<{ code: number; stdout: string; stderr: string }> {
    return runTsxScript(scriptPath, extraEnv, extraArgs);
}

describe('run-godot-smoke.ts exit gates (F-66a22d53 / F-6551ab6c)', () => {
    it('exits 1 when WORLD_FORGE_FORCE_GODOT_FAIL is set (no Godot required)', async () => {
        const { code, stdout } = await runScript(
            resolve(__dirname, '../run-godot-smoke.ts'),
            { WORLD_FORGE_FORCE_GODOT_FAIL: '1' },
        );
        expect(stdout).toContain('WORLD_FORGE_FORCE_GODOT_FAIL');
        expect(code).toBe(1);
    }, 60_000);

    it('exits 2 when GODOT_BIN is set but the path does not exist', async () => {
        const missing = resolve(REPO_ROOT, 'definitely-not-a-godot-binary.exe');
        const { code, stderr } = await runScript(
            resolve(__dirname, '../run-godot-smoke.ts'),
            { GODOT_BIN: missing },
        );
        expect(stderr).toContain('GODOT_BIN is set');
        expect(stderr).toContain('does not exist');
        expect(code).toBe(2);
    }, 60_000);

    it('exits 2 when GODOT_BIN exists but --version is not Godot 4 (F-bd5349d4)', async () => {
        const { code, stdout, stderr } = await runScript(
            resolve(__dirname, '../run-godot-smoke.ts'),
            { GODOT_BIN: process.execPath },
        );
        expect(stdout).toContain('Resolved via: GODOT_BIN');
        expect(stderr).toMatch(/Godot 4 required/);
        expect(stderr).toMatch(/Set GODOT_BIN/);
        expect(code).toBe(2);
    }, 60_000);
});

describe('run-ai-rpg-smoke.ts exit gate (F-66a22d53 / F-9721d756)', () => {
    beforeAll(async () => {
        try {
            await import('@ai-rpg-engine/content-schema');
        } catch {
            throw new Error(
                '@ai-rpg-engine/content-schema is not resolvable. ' +
                'run-ai-rpg-smoke.ts is the claimed runtime proof and needs the engine packages installed.',
            );
        }
    });

    it('exits 0 on a clean run in an isolated --out dir with full-pack conformance, authored zones, and Engine.deserialize', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-ai-rpg-smoke-'));
        try {
            const { code, stdout } = await runScript(
                resolve(__dirname, '../run-ai-rpg-smoke.ts'),
                {},
                ['--out', out],
            );
            expect(stdout).toContain('VERDICT: PASS');
            expect(stdout).toContain('checkContentPackConformance_ok');
            expect(stdout).toContain('exported_entities_preserve_authored_zoneIds');
            expect(stdout).toContain('player_entity_hydrated_matching_playerId');
            expect(stdout).toContain('player_in_start_zone');
            expect(stdout).toContain('player_moved_to_neighbor');
            expect(stdout).toContain('player_returned_to_start');
            expect(stdout).toContain('traversal_verb_registered');
            expect(stdout).toContain('deserialize_restores_location');
            expect(stdout).toContain('deserialize_restores_tick');
            expect(stdout).toContain('entryGate_refuses_unmet_entry');
            expect(stdout).toContain('bootContentPack_bare_ok_with_optional_equipment');
            expect(stdout).toContain('bootContentPack_with_equipment_registry_ok');
            expect(stdout).toContain('hazardBlocksEntry_enforced_in_traversalCore_430');
            const match = stdout.match(/Assertions: (\d+)\/(\d+) passed/);
            expect(match, 'prints an Assertions: N/N passed line').toBeTruthy();
            expect(Number(match![1])).toBe(Number(match![2]));
            expect(Number(match![1])).toBeGreaterThanOrEqual(20);
            expect(code).toBe(0);
        } finally {
            rmSync(out, { recursive: true, force: true });
        }
    }, 60_000);

    it('exits non-zero when WORLD_FORGE_FORCE_AI_RPG_FAIL is set', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-ai-rpg-fail-'));
        try {
            const { code, stdout } = await runScript(
                resolve(__dirname, '../run-ai-rpg-smoke.ts'),
                { WORLD_FORGE_FORCE_AI_RPG_FAIL: '1' },
                [`--out=${out}`],
            );
            expect(stdout).toMatch(/✗ test_injected_failure/);
            expect(code).not.toBe(0);
        } finally {
            rmSync(out, { recursive: true, force: true });
        }
    }, 60_000);

    it('prints path: message per export error, not the raw errors array (F-b0172a8e)', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-ai-rpg-err-'));
        try {
            const { code, stderr } = await runScript(
                resolve(__dirname, '../run-ai-rpg-smoke.ts'),
                { WORLD_FORGE_FORCE_AI_RPG_EXPORT_FAIL: '1' },
                ['--out', out],
            );
            expect(stderr).toContain('Export failed:');
            expect(stderr).toMatch(/forced-export-fail: WORLD_FORGE_FORCE_AI_RPG_EXPORT_FAIL/);
            // util.inspect of `{path, message}[]` quotes the path as a field, not `path: message`.
            expect(stderr).not.toMatch(/path:\s*'forced-export-fail'/);
            expect(stderr).not.toMatch(/\[\s*\{/);
            expect(code).not.toBe(0);
        } finally {
            rmSync(out, { recursive: true, force: true });
        }
    }, 60_000);
});

/** console.error(label, *.errors) dumps util.inspect of the array instead of path: message. */
const ERRORS_ARRAY_DUMP = /console\.error\([^;]*,\s*[^;]*\.errors\s*\)/;

function collectDogfoodTs(dir: string, acc: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        if (name === '__tests__' || name === 'output' || name === 'node_modules') continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) collectDogfoodTs(p, acc);
        else if (name.endsWith('.ts')) acc.push(p);
    }
    return acc;
}

describe('dogfood export-failure stderr (F-b0172a8e)', () => {
    it('does not dump an errors object/array as a console.error argument', () => {
        const dogfoodDir = resolve(__dirname, '..');
        const offenders = collectDogfoodTs(dogfoodDir).filter((file) =>
            ERRORS_ARRAY_DUMP.test(readFileSync(file, 'utf-8')),
        );
        expect(offenders.map((f) => relative(REPO_ROOT, f).replaceAll('\\', '/'))).toEqual([]);
    });
});

describe('export-stage-fixture.ts exit gate (F-66a22d53)', () => {
    it('exits 2 when --out is missing', async () => {
        const { code, stderr } = await runScript(
            resolve(__dirname, '../export-stage-fixture.ts'),
        );
        expect(stderr).toContain('--out=<dir> is required');
        expect(code).toBe(2);
    }, 60_000);

    it('exits non-zero when WORLD_FORGE_FORCE_FIXTURE_FAIL is set', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-fixture-'));
        const { code, stderr } = await runScript(
            resolve(__dirname, '../export-stage-fixture.ts'),
            { WORLD_FORGE_FORCE_FIXTURE_FAIL: '1' },
            [`--world=proof`, `--out=${out}`],
        );
        expect(stderr).toContain('WORLD_FORGE_FORCE_FIXTURE_FAIL');
        expect(code).not.toBe(0);
    }, 60_000);
});

describe('export-stage-fixture.ts operator CLI (F-e430ef33 / F-aa8332da)', () => {
    const SCRIPT = resolve(__dirname, '../export-stage-fixture.ts');

    it('--help prints the real contract (salt-road, --engine-out) and does not demand --out', async () => {
        const { code, stdout, stderr } = await runScript(SCRIPT, {}, ['--help']);
        const text = `${stdout}${stderr}`;
        expect(text).toMatch(/salt-road/);
        expect(text).toMatch(/--engine-out/);
        expect(text).toMatch(/coverage\|proof\|salt-road/);
        expect(text).not.toContain('--out=<dir> is required');
        expect(code).toBe(0);
    }, 60_000);

    it('unknown flags print the contract and exit 2', async () => {
        const { code, stdout, stderr } = await runScript(SCRIPT, {}, ['--not-a-flag']);
        expect(stderr).toMatch(/unknown flag/);
        expect(stderr).toMatch(/--engine-out/);
        expect(stderr).toMatch(/salt-road/);
        expect(stdout).not.toContain('done.');
        expect(code).toBe(2);
    }, 60_000);

    it('bare --engine-out without a file is a usage error (exit 2, no done.)', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-fixture-'));
        const { code, stdout, stderr } = await runScript(
            SCRIPT,
            {},
            ['--world=proof', `--out=${out}`, '--engine-out'],
        );
        expect(stderr).toMatch(/--engine-out requires a file path/);
        expect(stdout).not.toContain('done.');
        expect(code).toBe(2);
    }, 60_000);

    it('accepts --engine-out <file> space form (does not treat it as a usage error)', async () => {
        const out = mkdtempSync(join(tmpdir(), 'wf-fixture-'));
        const { code, stderr, stdout } = await runScript(
            SCRIPT,
            { WORLD_FORGE_FORCE_FIXTURE_FAIL: '1' },
            ['--world=proof', `--out=${out}`, '--engine-out', join(out, 'engine-pack.json')],
        );
        expect(stderr).toContain('WORLD_FORGE_FORCE_FIXTURE_FAIL');
        expect(stderr).not.toMatch(/--engine-out requires a file path/);
        expect(stderr).not.toMatch(/unknown flag/);
        expect(stdout).not.toContain('done.');
        expect(code).toBe(1);
    }, 60_000);

    it('F-556da0cc: exits 1 cleanly (no raw stack trace) when --out points at an existing regular file', async () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-fixture-file-'));
        const blockerFile = join(tmp, 'regular-file.txt');
        writeFileSync(blockerFile, 'not a directory');
        const { code, stderr, stdout } = await runScript(
            SCRIPT,
            {},
            ['--world=proof', `--out=${blockerFile}`],
        );
        expect(code).toBe(1);
        expect(stderr).toContain('not a directory');
        expect(stderr).not.toContain('at Object.writeFileSync');
        expect(stdout).not.toContain('done.');
    }, 60_000);

    it('F-225c7e6a: handles --out directory paths containing spaces with zero DEP0190 warnings', async () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-space-test-'));
        const spacedOut = join(tmp, 'dir with spaces');
        const { code, stderr, stdout } = await runScript(
            SCRIPT,
            {},
            ['--world=proof', `--out=${spacedOut}`],
        );
        expect(code).toBe(0);
        expect(stderr).not.toContain('DEP0190');
        expect(stdout).toContain('done.');
        expect(statSync(join(spacedOut, 'pack.json')).isFile()).toBe(true);
    }, 60_000);
});
