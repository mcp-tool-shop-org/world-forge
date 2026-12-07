// chapel-threshold-unreal-25d-gate.test.ts — F-4641d61e / F-66a22d53 / F-43c9fbfa.
//
// chapel-threshold-unreal.ts authored elevation/skyline/parallax then only
// console.log'd OriginCm/ElevationCm. A converter that zeroed elevation or
// dropped parallax still exited 0. WORLD_FORGE_FORCE_UNREAL_25D_FAIL mutates
// the pack so this suite can fire the gate without a live converter bug.
// F-43c9fbfa: after the gate the writer must emit actors/parallax-manifest.json
// and actors/transitions.json (Unreal CLI layout) with a non-empty parallax
// manifest on a clean chapel 2.5D run.

import { describe, it, expect, beforeAll } from 'vitest';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { ensureDogfoodPrereqs, runTsxScript } from './tsx-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SCRIPT_PATH = resolve(__dirname, '../chapel-threshold-unreal.ts');
const OUT_DIR = resolve(__dirname, '../output/unreal');

beforeAll(async () => {
    await ensureDogfoodPrereqs(
        `chapel-threshold-unreal.ts imports @world-forge/export-unreal which transitively needs @world-forge/schema's built output.`,
    );
}, 20_000);

function runScript(extraEnv: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
    return runTsxScript(SCRIPT_PATH, extraEnv);
}

describe('chapel-threshold-unreal.ts 2.5D gate (F-4641d61e)', () => {
    it('exits 0 when elevation/skyline/parallax survive', async () => {
        const { code, stdout } = await runScript();
        expect(stdout).toContain('✓ cellar_elevation_cm');
        expect(stdout).toContain('✓ zone_0_skyline_survives');
        expect(stdout).toContain('✓ zone_0_parallax_survives');
        expect(code).toBe(0);

        // F-43c9fbfa / F-225c7e6a: full v1.3 CLI-layout sidecars must land on disk after a clean 2.5D run.
        const parallaxPath = resolve(OUT_DIR, 'actors', 'parallax-manifest.json');
        const transitionsPath = resolve(OUT_DIR, 'actors', 'transitions.json');
        await access(parallaxPath);
        await access(transitionsPath);
        for (const sidecar of ['strata.json', 'tiles.json', 'props.json', 'hazards.json', 'spawns.json']) {
            const sidecarPath = resolve(OUT_DIR, 'actors', sidecar);
            await access(sidecarPath);
            const parsed = JSON.parse(await readFile(sidecarPath, 'utf-8')) as unknown;
            expect(parsed).not.toBeNull();
            expect(typeof parsed).toBe('object');
        }
        const parallax = JSON.parse(await readFile(parallaxPath, 'utf-8')) as { Actors?: unknown[] };
        expect(Array.isArray(parallax.Actors)).toBe(true);
        expect(parallax.Actors!.length).toBeGreaterThan(0);
    }, 60_000);

    it('exits non-zero when 2.5D fields are forced dropped', async () => {
        const { code, stdout } = await runScript({ WORLD_FORGE_FORCE_UNREAL_25D_FAIL: '1' });
        expect(stdout).toMatch(/✗ cellar_elevation_cm/);
        expect(stdout).toMatch(/✗ zone_0_skyline_survives/);
        expect(stdout).toMatch(/✗ zone_0_parallax_survives/);
        expect(code).not.toBe(0);
    }, 60_000);
});
