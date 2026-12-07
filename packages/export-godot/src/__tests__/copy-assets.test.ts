/**
 * copy-assets.test.ts — authored image file channel (F-fd38903f).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { isRemoteAssetUri, nodeAssetFs, planAuthoredAssetCopies, resourcePathToRel } from '../copy-assets-node.js';
import { exportToGodot } from '../export.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import type { WorldProject } from '@world-forge/schema';

describe('isRemoteAssetUri', () => {
    it('treats http(s)/data/file URIs as remote', () => {
        expect(isRemoteAssetUri('https://example.com/a.png')).toBe(true);
        expect(isRemoteAssetUri('http://example.com/a.png')).toBe(true);
        expect(isRemoteAssetUri('data:image/png;base64,xxx')).toBe(true);
        expect(isRemoteAssetUri('file:///C:/art/a.png')).toBe(true);
    });

    it('treats Windows drive paths and relative files as local', () => {
        expect(isRemoteAssetUri('C:\\art\\a.png')).toBe(false);
        expect(isRemoteAssetUri('art/a.png')).toBe(false);
        expect(isRemoteAssetUri('/abs/a.png')).toBe(false);
    });
});

describe('resourcePathToRel', () => {
    it('strips res:// and rejects .. segments', () => {
        expect(resourcePathToRel('res://world_data/zones/z.tres')).toBe('world_data/zones/z.tres');
        expect(resourcePathToRel('res://../secret')).toBe('secret');
    });
});

describe('planAuthoredAssetCopies', () => {
    let dir: string;

    beforeAll(async () => {
        dir = join(tmpdir(), `wf-godot-copy-${Date.now()}`);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'town.png'), Buffer.from('png'));
    });

    afterAll(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('copies a readable tileset imagePath and skips color-only tilesets', () => {
        const { copies, fidelity } = planAuthoredAssetCopies({
            assets: [],
            tilesets: [
                {
                    id: 'town', name: 'Town', tileWidth: 32, tileHeight: 32,
                    imagePath: 'town.png', tiles: [],
                },
                {
                    id: 'color', name: 'Color', tileWidth: 32, tileHeight: 32, tiles: [],
                },
            ],
            props: [],
            baseDir: dir,
        });
        expect(copies).toEqual([
            expect.objectContaining({
                destRel: 'assets/tilesets/town.png',
                godotPath: 'res://assets/tilesets/town.png',
            }),
        ]);
        expect(fidelity).toHaveLength(0);
    });

    it('warns for a URI asset and a missing local file', () => {
        const { copies, fidelity } = planAuthoredAssetCopies({
            assets: [
                {
                    id: 'remote', kind: 'sprite', label: 'R', sourcePath: 'https://example.com/x.png',
                    godotPath: 'res://assets/sprites/x.png', tags: [],
                },
                {
                    id: 'gone', kind: 'sprite', label: 'G', sourcePath: 'missing.png',
                    godotPath: 'res://assets/sprites/missing.png', tags: [],
                },
            ],
            tilesets: [],
            props: [],
            baseDir: dir,
        });
        expect(copies).toHaveLength(0);
        expect(fidelity.some((e) => e.entityId === 'remote' && e.message.includes('URI'))).toBe(true);
        expect(fidelity.some((e) => e.entityId === 'gone' && e.message.includes('missing'))).toBe(true);
    });

    it('F-2f4dd83e: rejects sourcePath resolving outside baseDir unless allowOutsideBaseDir is true', async () => {
        const parentSecret = join(dir, '..', `wf-secret-${Date.now()}.png`);
        await writeFile(parentSecret, Buffer.from('secret'));
        try {
            const blocked = planAuthoredAssetCopies({
                assets: [
                    {
                        id: 'escape-rel', kind: 'sprite', label: 'Escape',
                        sourcePath: `../${parentSecret.split(/[/\\]/).pop()}`,
                        godotPath: 'res://assets/sprites/secret.png', tags: [],
                    },
                    {
                        id: 'escape-abs', kind: 'sprite', label: 'Abs',
                        sourcePath: parentSecret,
                        godotPath: 'res://assets/sprites/abs.png', tags: [],
                    },
                ],
                tilesets: [],
                props: [],
                baseDir: dir,
            });
            expect(blocked.copies).toHaveLength(0);
            expect(blocked.fidelity.filter((f) => f.message.includes('outside baseDir'))).toHaveLength(2);

            const allowed = planAuthoredAssetCopies({
                assets: [{
                    id: 'escape-rel', kind: 'sprite', label: 'Escape',
                    sourcePath: `../${parentSecret.split(/[/\\]/).pop()}`,
                    godotPath: 'res://assets/sprites/secret.png', tags: [],
                }],
                tilesets: [],
                props: [],
                baseDir: dir,
                allowOutsideBaseDir: true,
            });
            expect(allowed.copies).toHaveLength(1);
        } finally {
            await rm(parentSecret, { force: true });
        }
    });

    it('F-79ca0cff: disambiguates distinct files with colliding destRel basenames', async () => {
        await mkdir(join(dir, 'npc'), { recursive: true });
        await mkdir(join(dir, 'boss'), { recursive: true });
        await writeFile(join(dir, 'npc', 'guard.png'), Buffer.from('npc'));
        await writeFile(join(dir, 'boss', 'guard.png'), Buffer.from('boss'));

        const { copies } = planAuthoredAssetCopies({
            assets: [
                {
                    id: 'npc-guard', kind: 'sprite', label: 'NPC Guard',
                    sourcePath: 'npc/guard.png', godotPath: 'res://assets/sprites/guard.png', tags: [],
                },
                {
                    id: 'boss-guard', kind: 'sprite', label: 'Boss Guard',
                    sourcePath: 'boss/guard.png', godotPath: 'res://assets/sprites/guard.png', tags: [],
                },
            ],
            tilesets: [],
            props: [],
            baseDir: dir,
        });
        expect(copies).toHaveLength(2);
        expect(new Set(copies.map((c) => c.destRel)).size).toBe(2);
    });

    it('F-b4eeeeca: exportToGodot keeps world.tscn Texture2D ExtResource in sync with assetCopies when AssetEntry(kind: tileset) and Tileset collide on basename', async () => {
        await mkdir(join(dir, 'cave'), { recursive: true });
        await mkdir(join(dir, 'town'), { recursive: true });
        await writeFile(join(dir, 'cave', 'atlas.png'), Buffer.from('cave-png'));
        await writeFile(join(dir, 'town', 'atlas.png'), Buffer.from('town-png'));

        const project: WorldProject = {
            ...minimalProject,
            zones: minimalProject.zones.map((z, i) => (i === 1 ? { ...z, tilesetId: 'cave-atlas' } : z)),
            assets: [
                { id: 'cave-atlas', kind: 'tileset', label: 'Cave Atlas', path: 'cave/atlas.png', tags: [] },
            ],
            tilesets: [
                {
                    id: 'town',
                    name: 'Town',
                    tileWidth: 32,
                    tileHeight: 32,
                    imagePath: 'town/atlas.png',
                    tiles: [{ id: 't-floor', tilesetId: 'town', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 }],
                },
            ],
            tileLayers: [
                { id: 'ground', name: 'Ground', zIndex: 0, tiles: [{ tileId: 't-floor', gridX: 0, gridY: 0 }] },
            ],
        };

        const result = exportToGodot(project, { assetBaseDir: dir, assetFs: nodeAssetFs });
        expect(result.success).toBe(true);
        if (!result.success) return;

        expect(result.contentPack.assets[0].godotPath).toBe('res://assets/tilesets/atlas.png');
        expect(result.contentPack.tileLayers[0].atlasSources[0].texturePath).toBe('res://assets/tilesets/atlas_town.png');
        expect(result.contentPack.worldSceneTscn).toContain(
            '[ext_resource type="Texture2D" path="res://assets/tilesets/atlas_town.png"',
        );
        expect(result.contentPack.worldSceneTscn).not.toContain(
            '[ext_resource type="Texture2D" path="res://assets/tilesets/atlas.png"',
        );
        expect(result.assetCopies).toEqual([
            expect.objectContaining({
                destRel: 'assets/tilesets/atlas.png',
                godotPath: 'res://assets/tilesets/atlas.png',
            }),
            expect.objectContaining({
                destRel: 'assets/tilesets/atlas_town.png',
                godotPath: 'res://assets/tilesets/atlas_town.png',
            }),
        ]);
    });
});
