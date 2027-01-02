/**
 * cli.test.ts — world-forge-export-godot operator CLI (F-1a660063).
 *
 * Imports runGodotCli from the TypeScript source so the suite does not depend
 * on a pre-built dist/cli.js (verify still compiles the bin for npx).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { writeFile, rm, mkdtemp, access, readFile, readdir, mkdir, symlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { runGodotCli, writeGodotPackToDisk, USAGE } from '../cli.js';
import { exportToGodot, GODOT_PACK_FORMAT_VERSION } from '../export.js';
import { nodeAssetFs } from '../copy-assets-node.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { invalidOrphanProject } from '../../../schema/src/__tests__/fixtures/invalid-orphan.js';

function capture() {
    const stdout: string[] = [];
    const stderr: string[] = [];
    return {
        stdout,
        stderr,
        io: {
            log: (line: string) => stdout.push(line),
            error: (line: string) => stderr.push(line),
            stderrWrite: (line: string) => stderr.push(line),
        },
    };
}

let tmpDir: string;
let validJsonPath: string;
let invalidJsonPath: string;
let badJsonPath: string;

beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'wf-godot-cli-'));
    validJsonPath = join(tmpDir, 'valid.json');
    invalidJsonPath = join(tmpDir, 'invalid.json');
    badJsonPath = join(tmpDir, 'bad.json');
    await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
    await writeFile(invalidJsonPath, JSON.stringify(invalidOrphanProject, null, 2));
    await writeFile(badJsonPath, 'not json at all {{{');
});

afterAll(async () => {
    await rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('CLI: world-forge-export-godot', () => {
    it('shows help with --help and exits 0 (format version 1.1.0, files/zoneGates)', async () => {
        const cap = capture();
        const code = await runGodotCli(['--help'], cap.io);
        expect(code).toBe(0);
        const out = cap.stdout.join('\n');
        expect(out).toContain('Usage: world-forge-export-godot');
        expect(out).toContain('--validate-only');
        expect(out).toContain('--out');
        expect(out).toContain('--include-world-tscn');
        expect(out).toContain('--no-world-tscn');
        expect(out).toContain(GODOT_PACK_FORMAT_VERSION);
        expect(out).toContain('1.1.0');
        expect(out).toContain('files');
        expect(out).toContain('zoneGates');
        expect(USAGE).toContain('files');
        expect(USAGE).toContain('zoneGates');
    });

    it('shows help with no args and exits 0', async () => {
        const cap = capture();
        const code = await runGodotCli([], cap.io);
        expect(code).toBe(0);
        expect(cap.stdout.join('\n')).toContain('Usage: world-forge-export-godot');
    });

    it('rejects swallowed --out (following token starts with -) with exit 2', async () => {
        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--out', '--validate-only'], cap.io);
        expect(code).toBe(2);
        const err = cap.stderr.join('\n');
        expect(err).toContain('--out requires a path');
        expect(err).toMatch(/swallowed flag/);
        let existed = true;
        try {
            await access(join(tmpDir, '--validate-only'));
        } catch {
            existed = false;
        }
        expect(existed).toBe(false);
    });

    it('rejects --out with no value with exit 2', async () => {
        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--out'], cap.io);
        expect(code).toBe(2);
        expect(cap.stderr.join('\n')).toContain('--out requires a path');
    });

    it('validation-failure exits 1 with path + message + a fix hint', async () => {
        const cap = capture();
        const code = await runGodotCli([invalidJsonPath], cap.io);
        expect(code).toBe(1);
        const err = cap.stderr.join('\n');
        expect(err).toMatch(/Godot export failed|Validation failed/);
        expect(err).toMatch(/\[.+\] .+/);
        expect(err.toLowerCase()).toContain('hint');
    });

    it('--validate-only on a valid project exits 0 and does not write files', async () => {
        const outDir = join(tmpDir, 'validate-only-out');
        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--validate-only', '--out', outDir], cap.io);
        expect(code).toBe(0);
        expect(cap.stdout.join('\n')).toContain('Validation passed');
        let exists = true;
        try {
            await access(outDir);
        } catch {
            exists = false;
        }
        expect(exists).toBe(false);
    });

    it('--out is a loadable Godot 4 project (project.godot + res://-stripped .tres) (F-cd4f3071)', async () => {
        const outDir = join(tmpDir, 'godot-project-out');
        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--out', outDir], cap.io);
        expect(code).toBe(0);
        const godot = await readFile(join(outDir, 'project.godot'), 'utf-8');
        expect(godot).toContain('config_version=5');
        expect(godot).toContain('PackedStringArray("4.4", "GL Compatibility")');
        expect(godot).toContain('run/main_scene="res://world.tscn"');
        expect(godot).toContain('[input]');
        expect(godot).toContain('ui_left=');
        expect(godot).toContain('ui_right=');
        expect(godot).toContain('ui_up=');
        expect(godot).toContain('ui_down=');
        expect(godot).toContain('[autoload]');
        expect(godot).toContain('WorldRuntime="*res://scripts/world_runtime.gd"');
        await access(join(outDir, 'world.tscn'));
        await access(join(outDir, 'world_data', 'zones', 'zone-entrance.tres'));
        await access(join(outDir, 'world_data', 'items', 'item-torch.tres'));
        await access(join(outDir, 'scripts', 'player.gd'));
        await access(join(outDir, 'scripts', 'world_runtime.gd'));
        const tscn = await readFile(join(outDir, 'world.tscn'), 'utf-8');
        expect(tscn).toContain('[node name="Player" type="CharacterBody2D" parent="."]');
        expect(tscn).toContain('[ext_resource type="Resource" path="res://world_data/items/item-torch.tres"');
        let filesSidecar = true;
        try {
            await access(join(outDir, 'files', 'world_data'));
        } catch {
            filesSidecar = false;
        }
        expect(filesSidecar).toBe(false);
    });

    it('copies an image-backed tileset atlas into --out at the Texture2D ExtResource path (F-fd38903f)', async () => {
        const png = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64',
        );
        const fixtureDir = join(tmpDir, 'img-fixture');
        const outDir = join(tmpDir, 'img-out');
        await mkdir(fixtureDir, { recursive: true });
        await writeFile(join(fixtureDir, 'town.png'), png);
        const project = {
            ...minimalProject,
            tilesets: [{
                id: 'town',
                name: 'Town',
                tileWidth: 32,
                tileHeight: 32,
                imagePath: 'town.png',
                tiles: [
                    { id: 'floor', tilesetId: 'town', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 },
                ],
            }],
            tileLayers: [{
                id: 'ground',
                name: 'Ground',
                zIndex: 0,
                tiles: [{ tileId: 'floor', gridX: 0, gridY: 0 }],
            }],
        };
        const jsonPath = join(fixtureDir, 'world.json');
        await writeFile(jsonPath, JSON.stringify(project));
        const cap = capture();
        const code = await runGodotCli([jsonPath, '--out', outDir], cap.io);
        expect(code).toBe(0);
        await access(join(outDir, 'assets', 'tilesets', 'town.png'));
        const copied = await readFile(join(outDir, 'assets', 'tilesets', 'town.png'));
        expect(copied.equals(png)).toBe(true);
        const tscn = await readFile(join(outDir, 'world.tscn'), 'utf-8');
        expect(tscn).toContain('[ext_resource type="Texture2D" path="res://assets/tilesets/town.png"');
    });

    it('fidelity-warns when an asset path is a URI and does not copy it (F-fd38903f)', async () => {
        const outDir = join(tmpDir, 'uri-out');
        const project = {
            ...minimalProject,
            assets: [{
                id: 'remote-sprite',
                kind: 'sprite',
                label: 'Remote',
                path: 'https://example.com/hero.png',
                tags: [],
            }],
            // Referenced so validateProject does not reject the asset as orphaned.
            entityPlacements: minimalProject.entityPlacements.map((ep, i) =>
                i === 0 ? { ...ep, spriteId: 'remote-sprite' } : ep,
            ),
        };
        const jsonPath = join(tmpDir, 'uri-world.json');
        await writeFile(jsonPath, JSON.stringify(project));
        const cap = capture();
        const code = await runGodotCli([jsonPath, '--out', outDir], cap.io);
        expect(code).toBe(0);
        const fidelity = JSON.parse(await readFile(join(outDir, 'fidelity.json'), 'utf-8')) as {
            entries: Array<{ message: string; fieldPath?: string }>;
        };
        expect(fidelity.entries.some((e) => e.message.includes('URI') && e.fieldPath === 'assets.remote-sprite.path')).toBe(true);
        let copied = true;
        try {
            await access(join(outDir, 'assets', 'sprites', 'hero.png'));
        } catch {
            copied = false;
        }
        expect(copied).toBe(false);
    });

    it('F-98d563d2: executes when invoked via a symlink (npm .bin shim)', async () => {
        const distCli = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/cli.js');
        const linkPath = join(tmpDir, 'bin-shim-godot.mjs');
        try {
            await symlink(distCli, linkPath);
        } catch {
            // Windows without Developer Mode may forbid symlinks for unprivileged users; skip gracefully.
            return;
        }
        const out = await new Promise<{ code: number; stdout: string }>((res) => {
            execFile('node', [linkPath, '--help'], { timeout: 10_000 }, (err, stdout) => {
                res({ code: err ? 1 : 0, stdout });
            });
        });
        expect(out.code).toBe(0);
        expect(out.stdout).toContain('Usage: world-forge-export-godot');
    });

    it('F-1b7897a7 & F-69d16cae: supports -h, --version/-v/-V, --out=<dir>, bounded suggestFlag(), and suppresses misleading first-arg hints', async () => {
        const capH = capture();
        expect(await runGodotCli(['-h'], capH.io)).toBe(0);
        const helpText = capH.stdout.join('\n');
        expect(helpText).toContain('Usage: world-forge-export-godot');
        expect(helpText).toContain('scripts/world_runtime.gd');
        expect(helpText).toContain('WorldRuntime');
        expect(helpText).toContain('--warnings-only');
        expect(helpText).toContain('--strict');
        expect(helpText).toContain('--version');

        for (const flag of ['--version', '-v', '-V']) {
            const capV = capture();
            expect(await runGodotCli([flag], capV.io)).toBe(0);
            expect(capV.stdout.join('\n')).toMatch(/world-forge-export-godot v\d+\.\d+\.\d+/);
            expect(capV.stdout.join('\n')).toContain(GODOT_PACK_FORMAT_VERSION);
        }

        const eqOutDir = join(tmpDir, 'inline-eq-out');
        const capEq = capture();
        expect(await runGodotCli([validJsonPath, `--out=${eqOutDir}`, '--validate-only'], capEq.io)).toBe(0);

        for (const distant of ['-x', '--bogus']) {
            const capBad = capture();
            expect(await runGodotCli([distant], capBad.io)).toBe(2);
            const err = capBad.stderr.join('\n');
            expect(err).toContain(`unknown option '${distant}'`);
            expect(err).not.toContain('Did you mean');
            expect(err).not.toContain('project.json must be the first argument');
        }

        const capHelpTypo = capture();
        expect(await runGodotCli(['--hlp'], capHelpTypo.io)).toBe(2);
        expect(capHelpTypo.stderr.join('\n')).toContain('Did you mean --help?');
        expect(capHelpTypo.stderr.join('\n')).not.toContain('project.json must be the first argument');

        const capExportTypo = capture();
        expect(await runGodotCli(['--verbos', validJsonPath], capExportTypo.io)).toBe(2);
        expect(capExportTypo.stderr.join('\n')).toContain('Did you mean --verbose?');
        expect(capExportTypo.stderr.join('\n')).toContain('project.json must be the first argument');
    });

    it('F-3f844d8f: strips UTF-8 BOM, preserves SyntaxError details, and detects directory or exported pack.json inputs', async () => {
        const bomPath = join(tmpDir, 'bom-valid.json');
        await writeFile(bomPath, '\uFEFF' + JSON.stringify(minimalProject, null, 2), 'utf-8');
        const capBom = capture();
        expect(await runGodotCli([bomPath, '--validate-only'], capBom.io)).toBe(0);
        expect(capBom.stdout.join('\n')).toContain('Validation passed.');

        const capSyntax = capture();
        expect(await runGodotCli([badJsonPath], capSyntax.io)).toBe(1);
        const syntaxErr = capSyntax.stderr.join('\n');
        expect(syntaxErr).toContain('is not valid JSON:');
        expect(syntaxErr).toMatch(/Unexpected token|JSON|position/i);
        expect(syntaxErr).toContain('Hint:');

        const exportedDir = join(tmpDir, 'exported-dir-input');
        await runGodotCli([validJsonPath, '--out', exportedDir], capture().io);

        const capDir = capture();
        expect(await runGodotCli([exportedDir], capDir.io)).toBe(1);
        const dirErr = capDir.stderr.join('\n');
        expect(dirErr).toContain('directory');
        expect(dirErr).not.toContain('EISDIR');
        expect(dirErr).toContain('Hint:');

        const capPack = capture();
        expect(await runGodotCli([join(exportedDir, 'pack.json')], capPack.io)).toBe(1);
        const packErr = capPack.stderr.join('\n');
        expect(packErr).toContain('exported Godot pack.json');
        expect(packErr).toContain('Hint:');
    });

    it('F-b5c693a7: reports dropped/approximated counts, supports standalone --warnings-only, and enforces --strict', async () => {
        const capVal = capture();
        expect(await runGodotCli([validJsonPath, '--validate-only', '--warnings-only'], capVal.io)).toBe(0);
        const valOut = capVal.stdout.join('\n');
        expect(valOut).toMatch(/Fidelity:.*entries, \d+ dropped, \d+ approximated\); incomplete=/);
        expect(valOut).toContain('Fidelity entries (warnings only:');
        expect(valOut).not.toContain('[lossless/info]');

        // Project with dropped field (ambientLayers is dropped in Godot) fails under --strict
        const projectWithDropped = {
            ...minimalProject,
            ambientLayers: [{ id: 'amb-1', name: 'Rain', type: 'rain', intensity: 0.5, zoneIds: ['zone-entrance'] }],
        };
        const droppedPath = join(tmpDir, 'with-dropped.json');
        await writeFile(droppedPath, JSON.stringify(projectWithDropped, null, 2));

        const capStrictFail = capture();
        expect(await runGodotCli([droppedPath, '--validate-only', '--strict'], capStrictFail.io)).toBe(1);
        expect(capStrictFail.stderr.join('\n')).toContain('--strict failed');

        // Clean project with 0 dropped entries passes under --strict
        const cleanLossless = {
            ...minimalProject,
            genre: '',
            tones: [],
            difficulty: '',
            narratorTone: '',
            zones: minimalProject.zones.map((z) => ({ ...z, interactables: [], hazards: [] })),
            landmarks: [],
            factionPresences: [],
            pressureHotspots: [],
            playerTemplate: undefined,
            progressionTrees: [],
            encounterAnchors: [],
            ambientLayers: [],
        };
        const cleanPath = join(tmpDir, 'clean-strict.json');
        await writeFile(cleanPath, JSON.stringify(cleanLossless, null, 2));
        const capStrictOk = capture();
        const strictCode = await runGodotCli([cleanPath, '--validate-only', '--strict', '--warnings-only'], capStrictOk.io);
        if (strictCode !== 0) {
            throw new Error(`Expected clean Godot project to pass --strict:\n${capStrictOk.stdout.join('\n')}\n${capStrictOk.stderr.join('\n')}`);
        }
        expect(strictCode).toBe(0);
    });

    it('F-e577582e / aaa92534 / f599528e: world_runtime.gd uses bound-callable checks for hazards & wf_gate_areas and CLI writes resource scripts', async () => {
        const outDir = join(tmpDir, 'runtime-autoload-out');
        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--out', outDir], cap.io);
        expect(code).toBe(0);
        const runtime = await readFile(join(outDir, 'scripts', 'world_runtime.gd'), 'utf-8');
        expect(runtime).toContain('call_deferred("_bind_scene_nodes")');
        expect(runtime).toContain('node_added.connect(_on_node_added)');
        expect(runtime).toContain('func _process(_delta: float) -> void:');
        expect(runtime).toContain('if current != _bound_scene:');
        expect(runtime).toContain('func _wire_hazard(node: Node) -> void:');
        expect(runtime).toContain('var cb := _on_hazard_entered.bind(node)');
        expect(runtime).toContain('if not node.body_entered.is_connected(cb):');
        expect(runtime).toContain('node.body_entered.connect(cb)');
        expect(runtime).toContain('func _wire_gate_area(node: Node) -> void:');
        expect(runtime).toContain('var cb := _on_gate_entered.bind(node)');
        expect(runtime).toContain('wf_gate_areas');
        expect(runtime).toContain('func _on_gate_entered(body: Node, area: Area2D) -> void:');
        // Hazard handler no longer logs duplicate gate messages
        const hazardFn = runtime.slice(
            runtime.indexOf('func _on_hazard_entered('),
            runtime.indexOf('func _on_gate_entered('),
        );
        expect(hazardFn).not.toContain('[world_runtime] gate');

        // Typed resource scripts are written under scripts/resources/
        const zoneScript = await readFile(join(outDir, 'scripts', 'resources', 'godot_zone_resource.gd'), 'utf-8');
        expect(zoneScript).toContain('class_name GodotZoneResource');
        expect(zoneScript).toContain('extends Resource');

        // project.godot emits numeric 4.4 and GL Compatibility features
        const projectGodot = await readFile(join(outDir, 'project.godot'), 'utf-8');
        expect(projectGodot).toContain('config/features=PackedStringArray("4.4", "GL Compatibility")');
    });

    it('F-5e27c90a: refuses symlinked world_data/ or assets/ directories without deleting or writing outside --out', async () => {
        const outDir = join(tmpDir, 'godot-symlink-out');
        const outsideDir = join(tmpDir, 'godot-outside-target');
        const sentinelFile = join(outsideDir, 'keep-me.tres');
        await mkdir(outDir, { recursive: true });
        await mkdir(outsideDir, { recursive: true });
        await writeFile(sentinelFile, 'do not delete');

        const linkType = process.platform === 'win32' ? 'junction' : 'dir';
        try {
            await symlink(outsideDir, join(outDir, 'world_data'), linkType);
        } catch {
            return;
        }

        const cap = capture();
        const code = await runGodotCli([validJsonPath, '--out', outDir], cap.io);
        expect(code).toBe(1);
        expect(cap.stderr.join('\n')).toMatch(/symlink/i);
        // Sentinel outside --out must still exist untouched.
        expect(await readFile(sentinelFile, 'utf-8')).toBe('do not delete');
        // No zone files should have been created in the outside directory.
        await expect(access(join(outsideDir, 'zones'))).rejects.toThrow();
    });

    it('F-0167c1f5: rejects whitespace-only --out and refuses --out matching or containing project.json', async () => {
        for (const badArgs of [
            [validJsonPath, '--out', '   '],
            [validJsonPath, '--out=   '],
            [validJsonPath, '--out='],
        ]) {
            const cap = capture();
            const code = await runGodotCli(badArgs, cap.io);
            expect(code).toBe(2);
            expect(cap.stderr.join('\n')).toContain('--out requires a path');
        }

        // --out pointing directly at dirname(projectAbs)
        const sameDir = join(tmpDir, 'same-dir-project');
        await mkdir(sameDir, { recursive: true });
        const sameProjPath = join(sameDir, 'project.json');
        await writeFile(sameProjPath, JSON.stringify(minimalProject, null, 2));
        const capSame = capture();
        expect(await runGodotCli([sameProjPath, '--out', sameDir], capSame.io)).toBe(1);
        expect(capSame.stderr.join('\n')).toMatch(/cannot match or contain/i);
        expect(await readFile(sameProjPath, 'utf-8')).toContain(minimalProject.id);

        // --out as an ancestor such that project.json sits under resolvedOut/world_data/
        const ancestorDir = join(tmpDir, 'ancestor-out');
        const nestedWorldData = join(ancestorDir, 'world_data');
        await mkdir(nestedWorldData, { recursive: true });
        const nestedProjPath = join(nestedWorldData, 'project.json');
        await writeFile(nestedProjPath, JSON.stringify(minimalProject, null, 2));
        const capNested = capture();
        expect(await runGodotCli([nestedProjPath, '--out', ancestorDir], capNested.io)).toBe(1);
        expect(capNested.stderr.join('\n')).toMatch(/cannot match or contain/i);
        expect(await readFile(nestedProjPath, 'utf-8')).toContain(minimalProject.id);
    });

    it('F-86befc72: disambiguates case-colliding zone IDs on disk and preserves differing-case files during pruning', async () => {
        const caseProj = {
            ...minimalProject,
            zones: [
                ...minimalProject.zones,
                {
                    ...minimalProject.zones[0],
                    id: 'Cave',
                    name: 'Upper Cave',
                    gridX: 10,
                    gridY: 0,
                    neighbors: ['cave'],
                    exits: [{ targetZoneId: 'cave', label: 'down' }],
                    parentDistrictId: undefined,
                },
                {
                    ...minimalProject.zones[1],
                    id: 'cave',
                    name: 'Lower Cave',
                    gridX: 10,
                    gridY: 10,
                    neighbors: ['Cave'],
                    exits: [{ targetZoneId: 'Cave', label: 'up' }],
                    parentDistrictId: undefined,
                },
            ],
        };
        const caseProjPath = join(tmpDir, 'case-zones.json');
        await writeFile(caseProjPath, JSON.stringify(caseProj, null, 2));
        const outDir = join(tmpDir, 'case-zones-out');

        const cap = capture();
        expect(await runGodotCli([caseProjPath, '--out', outDir], cap.io)).toBe(0);
        const pack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
        const cavePaths = pack.zones
            .filter((z: { id: string }) => z.id === 'Cave' || z.id === 'cave')
            .map((z: { resourcePath: string }) => z.resourcePath);
        expect(cavePaths).toEqual([
            'res://world_data/zones/Cave.tres',
            'res://world_data/zones/cave_2.tres',
        ]);
        await expect(access(join(outDir, 'world_data', 'zones', 'Cave.tres'))).resolves.toBeUndefined();
        await expect(access(join(outDir, 'world_data', 'zones', 'cave_2.tres'))).resolves.toBeUndefined();
    });

    it('F-9ffc5e9c: closes TOCTOU window when an authored asset is replaced with a symlink after planning', async () => {
        const projDir = join(tmpDir, 'toctou-proj');
        const outsideDir = join(tmpDir, 'toctou-outside');
        const outDir = join(tmpDir, 'toctou-out');
        await mkdir(projDir, { recursive: true });
        await mkdir(outsideDir, { recursive: true });

        const imgPath = join(projDir, 'hero.png');
        const secretPath = join(outsideDir, 'secret.txt');
        await writeFile(imgPath, Buffer.from('original-png'));
        await writeFile(secretPath, Buffer.from('TOP-SECRET-BYTES'));

        const proj = {
            ...minimalProject,
            entityPlacements: minimalProject.entityPlacements.map((e, i) =>
                i === 0 ? { ...e, spriteId: 'hero' } : e,
            ),
            assets: [
                { id: 'hero', kind: 'sprite' as const, label: 'Hero', path: 'hero.png', tags: [] },
            ],
        };
        const planned = exportToGodot(proj, { assetBaseDir: projDir, assetFs: nodeAssetFs });
        expect(planned.success).toBe(true);
        if (!planned.success) return;
        expect(planned.assetCopies).toHaveLength(1);

        // Simulate TOCTOU swap: replace hero.png with a symlink to secret outside baseDir.
        await rm(imgPath, { force: true });
        try {
            await symlink(secretPath, imgPath, 'file');
        } catch {
            // Unprivileged Windows without Developer Mode may disallow file symlinks;
            // still exercise the realpath-escape containment check by pointing sourceAbs outside baseDir.
            const fakeEscape = {
                ...planned,
                assetCopies: [{ ...planned.assetCopies[0], sourceAbs: secretPath }],
            };
            const escRes = await writeGodotPackToDisk(outDir, fakeEscape, true, capture().io, false, projDir);
            expect(escRes.ok).toBe(false);
            if (!escRes.ok) expect(escRes.message).toMatch(/escapes base directory/i);
            return;
        }

        const writeRes = await writeGodotPackToDisk(outDir, planned, true, capture().io, false, projDir);
        expect(writeRes.ok).toBe(false);
        if (!writeRes.ok) {
            expect(writeRes.message).toMatch(/symlink|escapes/i);
        }
        await expect(access(join(outDir, 'assets', 'sprites', 'hero.png'))).rejects.toThrow();
    });

    it('F-58f8c7a5: unwraps v1 ProjectBundle (.wfproject.json) and refuses .wfkit.json, bad bundleVersion, export packs, and foreign JSON', async () => {
        const bundlePath = join(tmpDir, 'valid.wfproject.json');
        await writeFile(bundlePath, JSON.stringify({ bundleVersion: 1, project: minimalProject }, null, 2));

        // 1. One-shot export of .wfproject.json succeeds
        const bundleOut = join(tmpDir, 'bundle-export-out');
        const capExport = capture();
        expect(await runGodotCli([bundlePath, '--out', bundleOut], capExport.io)).toBe(0);
        const exportedPack = JSON.parse(await readFile(join(bundleOut, 'pack.json'), 'utf-8'));
        expect(exportedPack.meta.name).toBe(minimalProject.name);

        // 2. --validate-only on .wfproject.json succeeds
        const capVal = capture();
        expect(await runGodotCli([bundlePath, '--validate-only'], capVal.io)).toBe(0);
        expect(capVal.stdout.join('\n')).toContain('Validation passed.');

        // 3. --watch preflight accepts .wfproject.json and builds initial pack
        const watchOut = join(tmpDir, 'bundle-watch-out');
        const ac = new AbortController();
        const capWatch = capture();
        const watchPromise = runGodotCli([bundlePath, '--out', watchOut, '--watch'], capWatch.io, {
            signal: ac.signal,
            debounceMs: 50,
        });
        const deadline = Date.now() + 5000;
        while (!capWatch.stdout.some((l) => l.includes('Watching ')) && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 25));
        }
        ac.abort();
        expect(await watchPromise).toBe(0);
        const watchedPack = JSON.parse(await readFile(join(watchOut, 'pack.json'), 'utf-8'));
        expect(watchedPack.meta.name).toBe(minimalProject.name);

        // 4. Reject .wfkit.json Starter Kit in one-shot and --watch preflight
        const kitPath = join(tmpDir, 'starter.wfkit.json');
        await writeFile(
            kitPath,
            JSON.stringify({ bundleVersion: 1, modes: ['dungeon'], kit: { id: 'k1' }, project: minimalProject }, null, 2),
        );
        const capKit = capture();
        expect(await runGodotCli([kitPath, '--validate-only'], capKit.io)).toBe(1);
        expect(capKit.stderr.join('\n')).toContain('.wfkit.json');
        expect(capKit.stderr.join('\n')).toContain('Hint:');

        const capKitWatch = capture();
        expect(await runGodotCli([kitPath, '--out', join(tmpDir, 'kit-watch-out'), '--watch'], capKitWatch.io)).toBe(1);
        expect(capKitWatch.stderr.join('\n')).toContain('.wfkit.json');

        // 5. Reject unsupported bundleVersion values (2, 0, 1.5, '1')
        for (const badVersion of [2, 0, 1.5, '1']) {
            const p = join(tmpDir, `bad-ver-${String(badVersion)}.wfproject.json`);
            await writeFile(p, JSON.stringify({ bundleVersion: badVersion, project: minimalProject }, null, 2));
            const capBadVer = capture();
            expect(await runGodotCli([p, '--validate-only'], capBadVer.io)).toBe(1);
            expect(capBadVer.stderr.join('\n')).toMatch(/Unsupported ProjectBundle version/i);
            expect(capBadVer.stderr.join('\n')).toContain('Hint:');
        }

        // 6. Reject non-object inner project & schema-invalid inner project
        const nullProjPath = join(tmpDir, 'null-proj.wfproject.json');
        await writeFile(nullProjPath, JSON.stringify({ bundleVersion: 1, project: null }, null, 2));
        const capNullProj = capture();
        expect(await runGodotCli([nullProjPath, '--validate-only'], capNullProj.io)).toBe(1);
        expect(capNullProj.stderr.join('\n')).toMatch(/plain-object "project"|missing/i);

        const invalidInnerPath = join(tmpDir, 'invalid-inner.wfproject.json');
        await writeFile(invalidInnerPath, JSON.stringify({ bundleVersion: 1, project: invalidOrphanProject }, null, 2));
        const capInvalidInner = capture();
        expect(await runGodotCli([invalidInnerPath, '--validate-only'], capInvalidInner.io)).toBe(1);
        expect(capInvalidInner.stderr.join('\n')).toMatch(/Godot export failed/);

        // 7. Reject AI RPG pack envelope and foreign JSON ({} / package.json)
        const aiRpgPath = join(tmpDir, 'ai-rpg-pack.json');
        await writeFile(aiRpgPath, JSON.stringify({ packMeta: { id: 'p' }, manifest: {} }, null, 2));
        const capAi = capture();
        expect(await runGodotCli([aiRpgPath, '--validate-only'], capAi.io)).toBe(1);
        expect(capAi.stderr.join('\n')).toMatch(/AI RPG/i);
        expect(capAi.stderr.join('\n')).toContain('Hint:');

        const emptyObjPath = join(tmpDir, 'empty-obj.json');
        await writeFile(emptyObjPath, '{}');
        const capEmpty = capture();
        expect(await runGodotCli([emptyObjPath, '--validate-only'], capEmpty.io)).toBe(1);
        expect(capEmpty.stderr.join('\n')).toContain('Hint:');
    });

    it('7bba357d: exits 2 on bad CLI arguments (and 1 on runtime/IO/validation errors), including on dist/cli.js', async () => {
        const usageCases: Array<{ args: string[]; pattern: RegExp }> = [
            { args: ['--unknown-flag'], pattern: /unknown option/i },
            { args: [validJsonPath, '--out'], pattern: /--out requires a path/i },
            { args: [validJsonPath, '--strict=true'], pattern: /does not take a value/i },
            { args: ['--validate-only'], pattern: /expected a project\.json path/i },
            { args: [validJsonPath, 'extra-positional'], pattern: /unexpected argument/i },
            { args: [validJsonPath, '--watch', '--validate-only'], pattern: /cannot be combined/i },
            { args: [validJsonPath, '--version'], pattern: /cannot be combined/i },
        ];
        for (const { args, pattern } of usageCases) {
            const cap = capture();
            expect(await runGodotCli(args, cap.io), `expected exit 2 for ${args.join(' ')}`).toBe(2);
            expect(cap.stderr.join('\n')).toMatch(pattern);
        }

        // Runtime/IO/validation errors remain exit 1
        const capMissing = capture();
        expect(await runGodotCli([join(tmpDir, 'no-such-project.json')], capMissing.io)).toBe(1);
        expect(capMissing.stderr.join('\n')).toContain('cannot read');

        // Also verify USAGE documents exit code 2
        expect(USAGE).toMatch(/\n\s+2\s+invalid CLI usage/);

        // Real built dist/cli.js subprocess check
        const distCli = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/cli.js');
        try {
            await access(distCli);
        } catch {
            return;
        }
        const runBuilt = (args: string[]) =>
            new Promise<{ code: number; stdout: string; stderr: string }>((res) => {
                execFile(process.execPath, [distCli, ...args], { timeout: 10_000 }, (err, stdout, stderr) => {
                    const code = err
                        ? typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
                            ? (err as unknown as { code: number }).code
                            : 1
                        : 0;
                    res({ code, stdout: String(stdout), stderr: String(stderr) });
                });
            });

        const builtUnknown = await runBuilt(['--bogus-flag']);
        expect(builtUnknown.code).toBe(2);
        expect(builtUnknown.stderr).toContain("unknown option '--bogus-flag'");

        const builtMissingOut = await runBuilt([validJsonPath, '--out']);
        expect(builtMissingOut.code).toBe(2);
        expect(builtMissingOut.stderr).toContain('--out requires a path');

        const builtVersionShort = await runBuilt(['-V']);
        expect(builtVersionShort.code).toBe(0);
        expect(builtVersionShort.stdout).toMatch(/world-forge-export-godot v\d+\.\d+\.\d+/);

        const builtMissingFile = await runBuilt([join(tmpDir, 'does-not-exist-bin.json')]);
        expect(builtMissingFile.code).toBe(1);
        expect(builtMissingFile.stderr).toContain('cannot read');
    });

    it('4c492560: bounded parallel Godot export stages, renames, copies assets, and prunes stale files cleanly across many zones', async () => {
        const makeMultiZoneProject = (zoneCount: number) => ({
            ...minimalProject,
            id: `godot-parallel-${zoneCount}`,
            map: { ...minimalProject.map, gridWidth: 100, gridHeight: 100 },
            zones: Array.from({ length: zoneCount }, (_, i) => ({
                ...minimalProject.zones[0],
                id: `zone-${String(i).padStart(2, '0')}`,
                name: `Zone ${i}`,
                gridX: (i % 6) * 12,
                gridY: Math.floor(i / 6) * 12,
                neighbors: [],
                exits: [],
                parentDistrictId: 'district-chapel',
            })),
            connections: [],
            spawnPoints: [{ ...minimalProject.spawnPoints[0], zoneId: 'zone-00', gridX: 2, gridY: 2, isDefault: true }],
            playerTemplate: { ...minimalProject.playerTemplate!, startingInventory: [] },
            entityPlacements: [],
            itemPlacements: [],
            encounterAnchors: [],
            landmarks: [],
            factionPresences: [],
            pressureHotspots: [],
            dialogues: [],
            districts: [{ ...minimalProject.districts[0], zoneIds: Array.from({ length: zoneCount }, (_, i) => `zone-${String(i).padStart(2, '0')}`) }],
        });

        const outDir = join(tmpDir, 'godot-parallel-out');
        const bigProjPath = join(tmpDir, 'godot-parallel-24.json');
        await writeFile(bigProjPath, JSON.stringify(makeMultiZoneProject(24), null, 2));

        const cap1 = capture();
        expect(await runGodotCli([bigProjPath, '--out', outDir], cap1.io), cap1.stderr.join('\n')).toBe(0);

        const zoneFiles24 = (await readdir(join(outDir, 'world_data', 'zones'))).filter((f) => f.endsWith('.tres'));
        expect(zoneFiles24).toHaveLength(24);
        const rootEntries1 = await readdir(outDir);
        expect(rootEntries1.some((f) => f.endsWith('.tmp'))).toBe(false);
        expect(rootEntries1).toContain('pack.json');
        expect(rootEntries1).toContain('project.godot');
        expect(rootEntries1).toContain('world.tscn');

        // Re-export with 8 zones to exercise parallel stale pruning across world_data/zones
        const smallProjPath = join(tmpDir, 'godot-parallel-8.json');
        await writeFile(smallProjPath, JSON.stringify(makeMultiZoneProject(8), null, 2));
        const cap2 = capture();
        expect(await runGodotCli([smallProjPath, '--out', outDir], cap2.io), cap2.stderr.join('\n')).toBe(0);

        const zoneFiles8 = (await readdir(join(outDir, 'world_data', 'zones'))).filter((f) => f.endsWith('.tres'));
        expect(zoneFiles8).toHaveLength(8);
        expect((await readdir(join(outDir, 'world_data', 'zones'))).some((f) => f.endsWith('.tmp'))).toBe(false);
    });
});
