// export-stage-fixture-presentation.test.ts — stage pack.json carries the
// authored presentation block additively, and --strict refuses to write when
// a presentation advisory is in the export warnings.

import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ensureDogfoodPrereqs, runTsxScript, stderrDiagnostics } from './tsx-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SCRIPT = resolve(__dirname, '../export-stage-fixture.ts');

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

function tmpOut(prefix: string): string {
    return mkdtempSync(join(tmpdir(), prefix));
}

describe('export-stage-fixture.ts presentation carry', () => {
    it('--world=salt-road writes occupancy.length === 6', async () => {
        const out = tmpOut('wf-stage-pres-salt-');
        const { code, stderr } = await runScript(SCRIPT, {}, [`--world=salt-road`, `--out=${out}`]);
        expect(stderrDiagnostics(stderr), stderr).toEqual([]);
        expect(code).toBe(0);
        const pack = JSON.parse(readFileSync(join(out, 'pack.json'), 'utf-8')) as {
            presentation?: { occupancy?: unknown[] };
        };
        expect(pack.presentation?.occupancy).toHaveLength(6);
        const scene = readFileSync(join(out, 'world.tscn'), 'utf-8');
        expect(scene).not.toContain('player.gd');
        expect(scene).not.toContain('world_data');
        expect(scene).not.toContain('CharacterBody2D');
        expect(scene).toContain('metadata/zone_id = "counting-house"');
        expect(scene).toContain('mother in Dockward');
    }, 60_000);

    it('--engine-out is an engine 4.x pack: no presentation, no zone-stand itemPlacements', async () => {
        const out = tmpOut('wf-stage-engine-lane-');
        const engineOut = join(out, 'engine-pack.json');
        const { code, stderr } = await runScript(SCRIPT, {}, [
            '--world=salt-road',
            `--out=${out}`,
            `--engine-out=${engineOut}`,
        ]);
        expect(stderrDiagnostics(stderr), stderr).toEqual([]);
        expect(code).toBe(0);
        const engine = JSON.parse(readFileSync(engineOut, 'utf-8')) as Record<string, unknown>;
        expect(Object.prototype.hasOwnProperty.call(engine, 'presentation')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(engine, 'connections')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(engine, 'spawnPoints')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(engine, 'lootTables')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(engine, 'itemPlacements')).toBe(false);
        expect(Array.isArray(engine.zones)).toBe(true);
        expect((engine.zones as unknown[]).length).toBe(6);
    }, 60_000);

    it('--world=proof emits no presentation key', async () => {
        const out = tmpOut('wf-stage-pres-proof-');
        const { code, stderr } = await runScript(SCRIPT, {}, [`--world=proof`, `--out=${out}`]);
        expect(stderrDiagnostics(stderr), stderr).toEqual([]);
        expect(code).toBe(0);
        const pack = JSON.parse(readFileSync(join(out, 'pack.json'), 'utf-8')) as Record<string, unknown>;
        expect(Object.prototype.hasOwnProperty.call(pack, 'presentation')).toBe(false);
    }, 60_000);

    it('--strict with WORLD_FORGE_FORCE_PRESENTATION_ADVISORY exits 1 and writes no pack.json', async () => {
        const out = tmpOut('wf-stage-pres-strict-');
        const { code, stderr } = await runScript(
            SCRIPT,
            { WORLD_FORGE_FORCE_PRESENTATION_ADVISORY: '1' },
            ['--world=salt-road', `--out=${out}`, '--strict'],
        );
        expect(stderr).toContain('✗ strict:');
        expect(code).toBe(1);
        expect(existsSync(join(out, 'pack.json'))).toBe(false);
    }, 60_000);

    it('F-89fd5869: exits 1 without writing world.tscn, pack.json, or world.doctored.tscn when --engine-out is an existing directory', async () => {
        const out = tmpOut('wf-stage-atomic-out-');
        const engineDir = tmpOut('wf-stage-atomic-engine-dir-');
        const { code, stdout, stderr } = await runScript(
            SCRIPT,
            {},
            ['--world=proof', `--out=${out}`, '--doctor', `--engine-out=${engineDir}`],
        );
        expect(code).toBe(1);
        expect(stderr).toContain('already exists and is a directory');
        expect(stdout).not.toContain('done.');
        expect(existsSync(join(out, 'world.tscn'))).toBe(false);
        expect(existsSync(join(out, 'pack.json'))).toBe(false);
        expect(existsSync(join(out, 'world.doctored.tscn'))).toBe(false);
    }, 60_000);
});
