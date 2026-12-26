// multi-target-export-proof-exit-code.test.ts — regression coverage for the
// exit-code + receipt-honesty gate on dogfood/multi-target-export-proof.ts
// (F-6245cd73, F-987419c9, and F-a490b775 isolated --out temp directories).

import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ensureDogfoodPrereqs, runTsxScript } from './tsx-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SCRIPT_PATH = resolve(__dirname, '../multi-target-export-proof.ts');

function receiptPathIn(outDir: string): string {
    return resolve(
        outDir,
        `DOGFOOD_MULTI_TARGET_EXPORT_${new Date().toISOString().slice(0, 10)}.md`,
    );
}

beforeAll(async () => {
    await ensureDogfoodPrereqs(
        `multi-target-export-proof.ts transitively imports @world-forge/schema's built output via packages/export-ai-rpg (and export-godot / export-unreal).`,
    );
}, 20_000);

async function runIsolated(
    extraEnv: Record<string, string> = {},
    flagForm: 'space' | 'equals' = 'space',
): Promise<{ code: number; stdout: string; stderr: string; receipt: string; outDir: string; cleanup: () => Promise<void> }> {
    const outDir = await mkdtemp(join(tmpdir(), 'wf-mt-proof-'));
    const args = flagForm === 'space' ? ['--out', outDir] : [`--out=${outDir}`];
    try {
        const res = await runTsxScript(SCRIPT_PATH, extraEnv, args);
        const receipt = await readFile(receiptPathIn(outDir), 'utf-8');
        return {
            ...res,
            receipt,
            outDir,
            cleanup: () => rm(outDir, { recursive: true, force: true }),
        };
    } catch (err) {
        await rm(outDir, { recursive: true, force: true });
        throw err;
    }
}

describe('multi-target-export-proof.ts exit code gate (F-6245cd73 / F-a490b775)', () => {
    it('exits 0 on a clean run and isolates all outputs including worldforge.json under --out', async () => {
        const run = await runIsolated({}, 'space');
        try {
            expect(run.stdout).toContain('Done.');
            expect(run.code).toBe(0);
            expect((await stat(join(run.outDir, 'worlds', 'multi-target-proof.worldforge.json'))).isFile()).toBe(true);
            expect((await stat(join(run.outDir, 'ai-rpg', 'content-pack.json'))).isFile()).toBe(true);
            expect((await stat(join(run.outDir, 'godot', 'world.tscn'))).isFile()).toBe(true);
            expect((await stat(join(run.outDir, 'unreal', 'content-pack.json'))).isFile()).toBe(true);
        } finally {
            await run.cleanup();
        }
    }, 60_000);

    it('exits non-zero when a cross-lane invariant is forced to fail', async () => {
        const run = await runIsolated({ WORLD_FORGE_FORCE_DOGFOOD_FAIL: '1' }, 'equals');
        try {
            expect(run.stdout).toContain('Test-injected failure');
            expect(run.stdout).not.toContain('Done.');
            expect(run.code).not.toBe(0);
        } finally {
            await run.cleanup();
        }
    }, 60_000);

    it('receipt Product Assessment reports failure honestly (agrees with verdict) when the gate fires', async () => {
        const run = await runIsolated({ WORLD_FORGE_FORCE_DOGFOOD_FAIL: '1' });
        try {
            expect(run.code).not.toBe(0);
            expect(run.receipt).toMatch(/\*\*(BLOCKED|NEEDS FOLLOW-UP)/);
            expect(run.receipt).not.toContain('World Forge exported one canonical authored world to three engine targets, and all');
            expect(run.receipt).toContain('did NOT cleanly export');
        } finally {
            await run.cleanup();
        }
    }, 60_000);

    it('receipt Product Assessment reports success (agrees with verdict) when the gate does not fire', async () => {
        const run = await runIsolated();
        try {
            expect(run.code).toBe(0);
            expect(run.receipt).toMatch(/\*\*PASSES/);
            expect(run.receipt).toContain('cross-lane invariant assertions passed');
        } finally {
            await run.cleanup();
        }
    }, 60_000);

    it('F-a490b775: exits 2 on missing --out value or unknown CLI flag', async () => {
        const missing = await runTsxScript(SCRIPT_PATH, {}, ['--out']);
        expect(missing.code).toBe(2);
        expect(missing.stderr).toMatch(/--out requires/i);

        const unknown = await runTsxScript(SCRIPT_PATH, {}, ['--unexpected']);
        expect(unknown.code).toBe(2);
        expect(unknown.stderr).toMatch(/unknown argument/i);
    }, 60_000);
});

const PROOF_FORCE_FLAGS = [
    'breakFixCaught',
    'breakFixRepaired',
    'hasGdScene',
    'allResValid',
    'zoneIdsPreserved',
    'entityIdsPreserved',
    'unrealZoneIdsPreserved',
] as const;

const PROOF_FLAG_RECEIPT: Record<(typeof PROOF_FORCE_FLAGS)[number], string> = {
    breakFixCaught: 'ghost-invalid=false',
    breakFixRepaired: 'repair-valid=false',
    hasGdScene: '[gd_scene] header=false',
    allResValid: 'res:// prefixed=false',
    zoneIdsPreserved: '**Zone IDs preserved:** false',
    entityIdsPreserved: '**Entity IDs preserved:** false',
    unrealZoneIdsPreserved: '**Zone IDs preserved:** false',
};

describe('multi-target-export-proof.ts structural gates (F-987419c9)', () => {
    it.each(PROOF_FORCE_FLAGS)(
        'exits non-zero and receipt is honest when %s is forced false',
        async (flag) => {
            const run = await runIsolated({ WORLD_FORGE_FORCE_PROOF_FLAG: flag });
            try {
                expect(run.code).not.toBe(0);
                expect(run.receipt).toMatch(/\*\*(BLOCKED|NEEDS FOLLOW-UP)/);
                expect(run.receipt).toContain(PROOF_FLAG_RECEIPT[flag]);
                expect(run.receipt).not.toContain('Ghost entity in nonexistent zone caught → removed → revalidated clean');
                expect(run.receipt).not.toMatch(/valid `\[gd_scene\]` header/);
                expect(run.receipt).not.toContain('all valid `res://` prefixed');
            } finally {
                await run.cleanup();
            }
        },
        60_000,
    );
});
