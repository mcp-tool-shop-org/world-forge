/**
 * stage-b-robustness.test.ts — Wave 9 Stage B regression suite for @world-forge/export-godot.
 *
 * Covers: F-049b231c, F-4326ba83, F-556da0cc, F-6f816356, F-7a772350, F-b015df2a, F-f1015640.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldProject } from '@world-forge/schema';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import {
    buildWorldScene,
    convertEconomy,
    convertEntities,
    convertHazards,
    convertItems,
    convertProps,
    convertStrata,
    convertStructures,
    convertZones,
    DEFAULT_TILE_SIZE_PX,
    exportToGodot,
    extentToGodot2D,
    gridToGodot2D,
    gridToGodot3D,
    isMigrationError,
    migrateGodotPack,
    serializeTres,
    uniqueSiblingName,
    type FidelityEntry,
    type GodotContentPack,
    type GodotZoneResource,
    type SceneBuildInput,
} from '../index.js';
import { runGodotCli } from '../cli.js';

function captureIo() {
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

async function pathExists(p: string): Promise<boolean> {
    try {
        await access(p);
        return true;
    } catch {
        return false;
    }
}

let tmpDir: string;
let validJsonPath: string;

beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'wf-godot-stage-b-'));
    validJsonPath = join(tmpDir, 'valid.json');
    await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
    await rm(tmpDir, { recursive: true, force: true });
});

describe('F-049b231c: migrateGodotPack guards null and partial pack metadata', () => {
    it('returns MALFORMED_VERSION without throwing on null, undefined, or missing meta', () => {
        for (const bad of [
            null,
            undefined,
            'not-an-object',
            [],
            {},
            { meta: null },
            { meta: [] },
            { Meta: { FormatVersion: '1.3.0' } },
        ]) {
            const res = migrateGodotPack(bad as unknown as GodotContentPack);
            expect(isMigrationError(res)).toBe(true);
            if (isMigrationError(res)) {
                expect(res.code).toBe('MALFORMED_VERSION');
            }
        }
    });
});

describe('F-f1015640: finite tileSize validation in coordinate-transform and scene-builder', () => {
    it('rejects NaN and Infinity in gridToGodot2D, gridToGodot3D, and extentToGodot2D', () => {
        for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -32]) {
            expect(() => gridToGodot2D(1, 2, bad)).toThrow(RangeError);
            expect(() => gridToGodot3D(1, 2, bad, 0)).toThrow(RangeError);
            expect(() => extentToGodot2D(3, 4, bad)).toThrow(RangeError);
        }
    });

    it('falls back to DEFAULT_TILE_SIZE_PX in buildWorldScene when input.tileSize is Infinity or NaN', () => {
        const zone: GodotZoneResource = {
            resourcePath: 'res://world_data/zones/z.tres',
            id: 'z1',
            displayName: 'Zone 1',
            description: 'desc',
            tags: [],
            position: { x: 0, y: 0 },
            size: { x: 64, y: 64 },
            gridWidth: 2,
            gridHeight: 2,
            light: 5,
            noise: 0,
            hazards: [],
            neighbors: [],
            exits: [],
            interactables: [],
            nodeName: 'Zone1',
        };
        const entity = {
            nodeName: 'Guard',
            sceneTemplate: 'res://entities/npc/npc_generic.tscn' as const,
            entityId: 'e1',
            displayName: 'Guard',
            zoneId: 'z1',
            localPosition: { x: 0, y: 0 },
            role: 'npc' as const,
            tags: [],
        };
        const input: SceneBuildInput = {
            projectName: 'FiniteTileProbe',
            tileSize: Number.POSITIVE_INFINITY,
            zones: [zone],
            entities: { byZone: { z1: [entity] }, all: [entity], dropped: [], incomplete: false },
            items: [],
            navigationLinks: [],
            spawnMarkers: [],
            transitions: [{
                id: 'tr1',
                zoneId: 'z1',
                targetZoneId: 'z1',
                type: 'warp',
                localPosition: { x: 0, y: 0 },
                sceneTemplate: 'res://transitions/warp.tscn',
                nodeName: 'Transition_tr1',
            }],
        };
        const tscn = buildWorldScene(input);
        expect(tscn).toContain(`size = Vector2(${DEFAULT_TILE_SIZE_PX}, ${DEFAULT_TILE_SIZE_PX})`);
        expect(tscn).toContain(`offset_right = ${DEFAULT_TILE_SIZE_PX}`);
        expect(tscn).not.toContain('Infinity');
        expect(tscn).not.toContain('NaN');
    });
});

describe('F-7a772350: uniqueSiblingName collision loop across node-naming, converters, and TileMapLayers', () => {
    it('never emits duplicate sibling names for ["Guard", "Guard", "Guard 2"] in any order', () => {
        const seenA = new Map<string, number>();
        const namesA = ['Guard', 'Guard', 'Guard 2'].map((raw) => uniqueSiblingName(seenA, raw, 'Entity'));
        expect(new Set(namesA).size).toBe(3);
        expect(namesA).toEqual(['Guard', 'Guard_2', 'Guard_2_2']);

        const seenB = new Map<string, number>();
        const namesB = ['Guard 2', 'Guard', 'Guard'].map((raw) => uniqueSiblingName(seenB, raw, 'Entity'));
        expect(new Set(namesB).size).toBe(3);
        expect(namesB).toEqual(['Guard_2', 'Guard', 'Guard_3']);
    });

    it('deduplicates colliding suffixed names across all converters and emitTileMapLayers', () => {
        const project: WorldProject = {
            ...minimalProject,
            zones: [
                { ...minimalProject.zones[0], id: 'z1', name: 'Hall', neighbors: [], exits: [], hazardRefs: ['h_1', 'h 1'] },
                { ...minimalProject.zones[0], id: 'z2', name: 'Hall', neighbors: [], exits: [] },
                { ...minimalProject.zones[0], id: 'z3', name: 'Hall 2', neighbors: [], exits: [] },
            ],
            connections: [],
            spawnPoints: [{ id: 'sp1', zoneId: 'z1', gridX: 0, gridY: 0, isDefault: true }],
            entityPlacements: [
                { entityId: 'e1', name: 'Guard', zoneId: 'z1', role: 'npc', gridX: 0, gridY: 0 },
                { entityId: 'e2', name: 'Guard', zoneId: 'z1', role: 'npc', gridX: 1, gridY: 0 },
                { entityId: 'e3', name: 'Guard 2', zoneId: 'z1', role: 'npc', gridX: 2, gridY: 0 },
            ],
            itemPlacements: [
                { itemId: 'i1', name: 'Potion', zoneId: 'z1', hidden: false, gridX: 0, gridY: 0 },
                { itemId: 'i2', name: 'Potion', zoneId: 'z1', hidden: false, gridX: 1, gridY: 0 },
                { itemId: 'i3', name: 'Potion 2', zoneId: 'z1', hidden: false, gridX: 2, gridY: 0 },
            ],
            props: [
                { id: 'p1', name: 'Crate', width: 1, height: 1, walkable: false, interactable: false, tags: [] },
                { id: 'p2', name: 'Crate 2', width: 1, height: 1, walkable: false, interactable: false, tags: [] },
            ],
            propPlacements: [
                { id: 'pp1', propId: 'p1', gridX: 0, gridY: 0, zoneId: 'z1' },
                { id: 'pp2', propId: 'p1', gridX: 1, gridY: 0, zoneId: 'z1' },
                { id: 'pp3', propId: 'p2', gridX: 2, gridY: 0, zoneId: 'z1' },
            ],
            marketNodes: [
                { id: 'm-1', zoneId: 'z1', supplyCategories: [], priceModifier: 1, contrabandAvailable: false },
                { id: 'm/1', zoneId: 'z1', supplyCategories: [], priceModifier: 1, contrabandAvailable: false },
                { id: 'm_1_2', zoneId: 'z1', supplyCategories: [], priceModifier: 1, contrabandAvailable: false },
            ],
            buildings: [
                { id: 'b-1', name: 'B1', buildingType: 'inn', gridX: 0, gridY: 0, width: 1, height: 1, tags: [] },
                { id: 'b/1', name: 'B2', buildingType: 'inn', gridX: 2, gridY: 0, width: 1, height: 1, tags: [] },
                { id: 'b_1_2', name: 'B3', buildingType: 'inn', gridX: 4, gridY: 0, width: 1, height: 1, tags: [] },
            ],
            strata: [
                { id: 's-1', name: 'S1', order: 0, tags: [] },
                { id: 's/1', name: 'S2', order: 1, tags: [] },
                { id: 's_1_2', name: 'S3', order: 2, tags: [] },
            ],
            hazardDefinitions: [
                { id: 'h_1', name: 'H1', trigger: 'on-enter', effects: [{ kind: 'instakill' }], tags: [] },
                { id: 'h 1', name: 'H2', trigger: 'on-enter', effects: [{ kind: 'instakill' }], tags: [] },
            ],
        };

        expect(new Set(convertZones(project).zones.map((z) => z.nodeName)).size).toBe(3);
        expect(new Set(convertEntities(project).manifest.all.map((e) => e.nodeName)).size).toBe(3);
        expect(new Set(convertItems(project).items.map((i) => i.nodeName)).size).toBe(3);
        expect(new Set(convertProps(project).props.map((p) => p.nodeName)).size).toBe(3);
        expect(new Set(convertEconomy(project).markets.map((m) => m.nodeName)).size).toBe(3);
        expect(new Set(convertStructures(project).buildings.map((b) => b.nodeName)).size).toBe(3);
        expect(new Set(convertStrata(project).strata.map((s) => s.nodeName)).size).toBe(3);
        expect(new Set(convertHazards(project).placements.map((h) => h.nodeName)).size).toBe(2);
    });
});

describe('F-b015df2a: deterministic sorted-key serialization in .tres and world.tscn', () => {
    it('sorts dictionary keys recursively in serializeTres', () => {
        const a = serializeTres('GodotItemResource', [
            { key: 'mods', value: { strength: 2, agility: 5, nested: { z: 'last', a: 'first' } } },
        ]);
        const b = serializeTres('GodotItemResource', [
            { key: 'mods', value: { nested: { a: 'first', z: 'last' }, agility: 5, strength: 2 } },
        ]);
        expect(a).toBe(b);
        expect(a).toContain('"agility": 5, "nested": {"a": "first", "z": "last"}, "strength": 2');
    });

    it('sorts playerTemplate.baseStats and baseResources keys in buildWorldScene', () => {
        const mk = (baseStats: Record<string, number>, baseResources: Record<string, number>) =>
            exportToGodot({
                ...minimalProject,
                playerTemplate: {
                    name: 'Hero',
                    baseStats,
                    baseResources,
                    spawnPointId: minimalProject.spawnPoints[0].id,
                    tags: [],
                    startingInventory: [],
                    startingEquipment: {},
                    custom: {},
                },
            });
        const resA = mk({ vigor: 4, agility: 2 }, { stamina: 8, hp: 12 });
        const resB = mk({ agility: 2, vigor: 4 }, { hp: 12, stamina: 8 });
        expect(resA.success && resB.success).toBe(true);
        if (!resA.success || !resB.success) return;
        expect(resA.contentPack.worldSceneTscn).toBe(resB.contentPack.worldSceneTscn);
        expect(resA.contentPack.worldSceneTscn).toContain('{\\"agility\\":2,\\"vigor\\":4}');
        expect(resA.contentPack.worldSceneTscn).toContain('{\\"hp\\":12,\\"stamina\\":8}');
    });
});

describe('F-6f816356: non-mutating buildWorldScene and consistent nodeName/fidelity under --no-world-tscn', () => {
    it('does not mutate caller zone/tileLayer nodeNames and produces idempotent repeat builds', () => {
        const zone: GodotZoneResource = {
            resourcePath: 'res://world_data/zones/player.tres',
            id: 'z-player',
            displayName: 'Player',
            description: 'Collides with reserved Player node',
            tags: [],
            position: { x: 0, y: 0 },
            size: { x: 64, y: 64 },
            gridWidth: 2,
            gridHeight: 2,
            light: 5,
            noise: 0,
            hazards: [],
            neighbors: [],
            exits: [],
            interactables: [],
            nodeName: 'Player',
        };
        const fidelity1: FidelityEntry[] = [];
        const fidelity2: FidelityEntry[] = [];
        const input: SceneBuildInput = {
            projectName: 'IdempotenceProbe',
            zones: [zone],
            entities: { byZone: {}, all: [], dropped: [], incomplete: false },
            items: [],
            navigationLinks: [],
            spawnMarkers: [],
            transitions: [],
        };
        const first = buildWorldScene({ ...input, fidelity: fidelity1 });
        expect(zone.nodeName).toBe('Player');
        const second = buildWorldScene({ ...input, fidelity: fidelity2 });
        expect(zone.nodeName).toBe('Player');
        expect(first).toBe(second);
        expect(fidelity1).toEqual(fidelity2);
        expect(fidelity1).toHaveLength(1);
    });

    it('keeps pack zones[].nodeName and fidelity identical when includeWorldTscn is false', () => {
        const project: WorldProject = {
            ...minimalProject,
            zones: minimalProject.zones.map((z, i) => (i === 0 ? { ...z, name: 'Player' } : z)),
        };
        const withScene = exportToGodot(project, { includeWorldTscn: true });
        const withoutScene = exportToGodot(project, { includeWorldTscn: false });
        expect(withScene.success && withoutScene.success).toBe(true);
        if (!withScene.success || !withoutScene.success) return;
        expect(withoutScene.contentPack.zones.map((z) => z.nodeName)).toEqual(
            withScene.contentPack.zones.map((z) => z.nodeName),
        );
        expect(withoutScene.contentPack.zones[0].nodeName).toBe('Player_2');
        expect(withoutScene.fidelity).toEqual(withScene.fidelity);
        expect(withoutScene.warnings).toEqual(withScene.warnings);
    });
});

describe('F-4326ba83 & F-556da0cc: Godot CLI strict flags, stale cleanup, file --out precheck, and EPIPE', () => {
    it('rejects unknown flags, duplicate --out, and flags-first invocations with exit 1', async () => {
        const capUnknown = captureIo();
        expect(await runGodotCli([validJsonPath, '--no-world-tsc'], capUnknown.io)).toBe(1);
        expect(capUnknown.stderr.join('\n')).toContain("unknown option '--no-world-tsc'");
        expect(capUnknown.stderr.join('\n')).toContain('Did you mean --no-world-tscn?');

        const capDup = captureIo();
        expect(
            await runGodotCli([validJsonPath, '--out', join(tmpDir, 'a'), '--out', join(tmpDir, 'b')], capDup.io),
        ).toBe(1);
        expect(capDup.stderr.join('\n')).toContain('duplicate --out');

        const capLeading = captureIo();
        expect(await runGodotCli(['--out', join(tmpDir, 'c'), validJsonPath], capLeading.io)).toBe(1);
        expect(capLeading.stderr.join('\n')).toContain('first argument');
    });

    it('fails cleanly when --out points at an existing regular file', async () => {
        const regularFile = join(tmpDir, 'not-a-dir.txt');
        await writeFile(regularFile, 'plain file');
        const cap = captureIo();
        const code = await runGodotCli([validJsonPath, '--out', regularFile], cap.io);
        expect(code).toBe(1);
        const err = cap.stderr.join('\n');
        expect(err).toContain('not a directory');
        expect(err).toContain('Hint:');
    });

    it('prunes stale world_data/*.tres, assets/*, and world.tscn (under --no-world-tscn) on re-export', async () => {
        const png = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64',
        );
        const srcDir = join(tmpDir, 'reexport-src');
        const outDir = join(tmpDir, 'reexport-out');
        await mkdir(srcDir, { recursive: true });
        await writeFile(join(srcDir, 'town.png'), png);

        const fullProject: WorldProject = {
            ...minimalProject,
            tilesets: [{
                id: 'town',
                name: 'Town',
                tileWidth: 32,
                tileHeight: 32,
                imagePath: 'town.png',
                tiles: [{ id: 'floor', tilesetId: 'town', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 }],
            }],
            tileLayers: [{
                id: 'ground',
                name: 'Ground',
                zIndex: 0,
                tiles: [{ tileId: 'floor', gridX: 0, gridY: 0 }],
            }],
        };
        const fullPath = join(srcDir, 'full.json');
        await writeFile(fullPath, JSON.stringify(fullProject, null, 2));

        expect(await runGodotCli([fullPath, '--out', outDir], captureIo().io)).toBe(0);
        expect(await pathExists(join(outDir, 'world.tscn'))).toBe(true);
        expect(await pathExists(join(outDir, 'assets', 'tilesets', 'town.png'))).toBe(true);
        expect(await pathExists(join(outDir, 'world_data', 'items', 'item-torch.tres'))).toBe(true);
        expect(await pathExists(join(outDir, 'world_data', 'zones', 'zone-cellar.tres'))).toBe(true);

        // Shrink project: keep only zone-entrance, drop items, drop tileset/assets, and pass --no-world-tscn.
        const shrunkProject: WorldProject = {
            ...minimalProject,
            zones: [
                {
                    ...minimalProject.zones[0],
                    neighbors: [],
                    exits: [],
                },
            ],
            districts: [{ ...minimalProject.districts[0], zoneIds: [minimalProject.zones[0].id] }],
            connections: [],
            itemPlacements: [],
            playerTemplate: minimalProject.playerTemplate
                ? { ...minimalProject.playerTemplate, startingInventory: [] }
                : undefined,
            entityPlacements: minimalProject.entityPlacements.filter((e) => e.zoneId === minimalProject.zones[0].id),
            spawnPoints: minimalProject.spawnPoints.filter((s) => s.zoneId === minimalProject.zones[0].id),
            encounterAnchors: minimalProject.encounterAnchors.filter((a) => a.zoneId === minimalProject.zones[0].id),
            landmarks: minimalProject.landmarks.filter((l) => l.zoneId === minimalProject.zones[0].id),
            pressureHotspots: minimalProject.pressureHotspots.filter((p) => p.zoneId === minimalProject.zones[0].id),
        };
        const shrunkPath = join(srcDir, 'shrunk.json');
        await writeFile(shrunkPath, JSON.stringify(shrunkProject, null, 2));

        expect(await runGodotCli([shrunkPath, '--out', outDir, '--no-world-tscn'], captureIo().io)).toBe(0);
        expect(await pathExists(join(outDir, 'world.tscn'))).toBe(false);
        expect(await pathExists(join(outDir, 'assets', 'tilesets', 'town.png'))).toBe(false);
        expect(await pathExists(join(outDir, 'world_data', 'items', 'item-torch.tres'))).toBe(false);
        expect(await pathExists(join(outDir, 'world_data', 'zones', 'zone-cellar.tres'))).toBe(false);
        expect(await pathExists(join(outDir, 'world_data', 'zones', 'zone-entrance.tres'))).toBe(true);
    });

    it('exits 0 without uncaught EPIPE when piped stdout closes early', async () => {
        const distCli = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/cli.js');
        if (!(await pathExists(distCli))) return;
        const res = await new Promise<{ code: number | null; stderr: string }>((resolvePromise) => {
            const child = spawn(process.execPath, [distCli, '--help'], {
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true,
            });
            let stderr = '';
            child.stderr.on('data', (chunk: Buffer) => {
                stderr += chunk.toString('utf-8');
            });
            child.stdout.once('data', () => {
                child.stdout.destroy();
            });
            child.on('close', (code) => {
                resolvePromise({ code, stderr });
            });
        });
        expect(res.code).toBe(0);
        expect(res.stderr).not.toContain('EPIPE');
    });
});
