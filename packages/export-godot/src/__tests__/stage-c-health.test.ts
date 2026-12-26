/**
 * stage-c-health.test.ts — Wave 7 Stage C regression tests for @world-forge/export-godot.
 *
 * Covers: F-00e46840, F-562573eb, F-800ccb22, F-b7a1f260, F-ea77ed36.
 */

import { describe, it, expect } from 'vitest';
import type { WorldProject, Zone, AssetEntry } from '@world-forge/schema';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { cssHexToGodotColor } from '../convert-tile-layers.js';
import { planAuthoredAssetCopies, type AssetFsAdapter } from '../copy-assets.js';
import { convertEntities } from '../convert-entities.js';
import { convertDialogues } from '../convert-dialogues.js';
import { convertGates } from '../convert-gates.js';
import { convertStrata, STRATUM_Z_BAND } from '../convert-strata.js';
import { convertAssets, FALLBACK_ASSET_DIR } from '../convert-assets.js';
import { convertConnections } from '../convert-connections.js';
import { convertTransitions } from '../convert-transitions.js';
import { buildWorldScene } from '../scene-builder.js';
import { exportToGodot } from '../export.js';

describe('F-00e46840: strict hex parsing in cssHexToGodotColor()', () => {
    it('falls back to [0.2, 0.2, 0.2] on partial, negative, or wrong-length hex strings', () => {
        for (const bad of ['#ffzzz', 'ffzzz', '-ff', '#-ff', '#12', '#12345', '#1234567', '#123456789', '', '#ggg']) {
            expect(cssHexToGodotColor(bad, 1)).toBe('Color(0.2, 0.2, 0.2, 1)');
        }
        expect(cssHexToGodotColor('#ffzzz', 0.5)).toBe('Color(0.2, 0.2, 0.2, 0.5)');
    });

    it('supports 3-, 4-, 6-, and 8-digit hex strings without dropping channels', () => {
        expect(cssHexToGodotColor('#f00', 1)).toBe('Color(1, 0, 0, 1)');
        expect(cssHexToGodotColor('#f000', 1)).toBe('Color(1, 0, 0, 0)');
        expect(cssHexToGodotColor('#ff0000', 1)).toBe('Color(1, 0, 0, 1)');
        expect(cssHexToGodotColor('#ff000000', 1)).toBe('Color(1, 0, 0, 0)');
        expect(cssHexToGodotColor('#ff000080', 1)).toMatch(/^Color\(1, 0, 0, 0\.50196/);
        expect(cssHexToGodotColor('#ff000080', 0.5)).toMatch(/^Color\(1, 0, 0, 0\.25098/);
    });
});

describe('F-562573eb: null-prototype resolvedPaths and guarded lookups', () => {
    it('handles prototype-key asset/tileset/prop IDs without returning inherited functions', () => {
        const fakeFs: AssetFsAdapter = {
            resolvePath: (_base, p) => `/proj/${p}`,
            isWithinBase: () => true,
            isReadableFile: () => true,
        };
        const protoIds = ['toString', 'constructor', '__proto__'];
        const planned = planAuthoredAssetCopies({
            assets: protoIds.map((id) => ({
                id,
                kind: 'sprite',
                label: id,
                sourcePath: `a/${id}.png`,
                godotPath: `res://assets/sprites/${id}.png`,
                tags: [],
            })),
            tilesets: protoIds.map((id) => ({
                id,
                name: id,
                tileWidth: 32,
                tileHeight: 32,
                imagePath: `t/${id}.png`,
                tiles: [],
            })),
            props: protoIds.map((id) => ({
                id,
                name: id,
                width: 1,
                height: 1,
                walkable: true,
                interactable: false,
                tags: [],
                imagePath: `p/${id}.png`,
            })),
            baseDir: '/proj',
            fs: fakeFs,
        });

        expect(Object.getPrototypeOf(planned.resolvedPaths.assets)).toBeNull();
        expect(Object.getPrototypeOf(planned.resolvedPaths.tilesets)).toBeNull();
        expect(Object.getPrototypeOf(planned.resolvedPaths.props)).toBeNull();
        for (const id of protoIds) {
            expect(planned.resolvedPaths.assets[id]).toBe(`res://assets/sprites/${id}.png`);
            expect(planned.resolvedPaths.tilesets[id]).toBe(`res://assets/tilesets/${id}.png`);
            expect(planned.resolvedPaths.props[id]).toBe(`res://assets/props/${id}.png`);
        }

        // Uncopied prototype-key ID must remain undefined (not Object.prototype Function).
        const empty = planAuthoredAssetCopies({
            assets: [],
            tilesets: [],
            props: [],
            baseDir: '/proj',
            fs: fakeFs,
        });
        expect(empty.resolvedPaths.assets.toString).toBeUndefined();
        expect(empty.resolvedPaths.tilesets.constructor).toBeUndefined();
        expect(empty.resolvedPaths.props['__proto__']).toBeUndefined();
    });

    it('exportToGodot does not overwrite godotPath with inherited functions when asset copy is skipped', () => {
        const protoAsset: AssetEntry = {
            id: 'constructor',
            kind: 'sprite',
            label: 'Proto Sprite',
            path: 'https://example.com/missing.png',
            tags: [],
        };
        const project: WorldProject = {
            ...minimalProject,
            assets: [protoAsset],
            entityPlacements: minimalProject.entityPlacements.map((e, i) =>
                i === 0 ? { ...e, spriteId: 'constructor' } : e,
            ),
        };
        const res = exportToGodot(project, { assetBaseDir: '/proj' });
        expect(res.success).toBe(true);
        if (!res.success) return;
        const asset = res.contentPack.assets.find((a) => a.id === 'constructor');
        expect(typeof asset?.godotPath).toBe('string');
        expect(asset?.godotPath).toBe('res://assets/sprites/missing.png');
    });
});

describe('F-800ccb22 & F-ea77ed36: null-prototype zone/entity/dialogue/gate/strata maps and guarded scene-builder reads', () => {
    const protoZoneIds = ['__proto__', 'constructor', 'toString'];

    it('convertEntities groups prototype-key zone IDs safely without throwing', () => {
        const zones = protoZoneIds.map((id, i) => ({
            ...minimalProject.zones[0],
            id,
            name: `Zone_${i}`,
            neighbors: [],
            exits: [],
        })) as Zone[];
        const project: WorldProject = {
            ...minimalProject,
            zones,
            connections: [],
            entityPlacements: protoZoneIds.map((zoneId, i) => ({
                entityId: `e-${i}`,
                name: `Actor ${i}`,
                zoneId,
                gridX: 0,
                gridY: 0,
                role: 'npc',
            })),
        };
        const { manifest } = convertEntities(project);
        expect(Object.getPrototypeOf(manifest.byZone)).toBeNull();
        for (const zoneId of protoZoneIds) {
            expect(manifest.byZone[zoneId]).toHaveLength(1);
        }
        expect(manifest.byZone.valueOf).toBeUndefined();
    });

    it('convertDialogues rejects prototype-key entryNodeId and uses null-prototype nodes map', () => {
        const dropped = convertDialogues({
            dialogues: [{
                id: 'dlg-proto',
                speakers: ['npc'],
                entryNodeId: 'toString',
                nodes: { greet: { id: 'greet', speaker: 'NPC', text: 'Hi' } },
            }],
        } as unknown as WorldProject);
        expect(dropped.dialogues).toHaveLength(0);
        expect(dropped.fidelity.some((f) => f.level === 'dropped' && f.entityId === 'dlg-proto')).toBe(true);

        const valid = convertDialogues({
            dialogues: [{
                id: 'dlg-ok',
                speakers: ['npc'],
                entryNodeId: 'greet',
                nodes: { greet: { id: 'greet', speaker: 'NPC', text: 'Hi' } },
            }],
        } as unknown as WorldProject);
        expect(Object.getPrototypeOf(valid.dialogues[0].nodes)).toBeNull();
    });

    it('convertGates and convertStrata use null-prototype maps and scene-builder guards plain-object reads', () => {
        const zones = protoZoneIds.map((id, i) => ({
            ...minimalProject.zones[0],
            id,
            name: `Z${i}`,
            neighbors: [],
            exits: [],
            stratumId: 'surface',
            entryGate: { conditions: ['has-key'], mode: 'hard' as const, reason: 'Locked' },
        })) as Zone[];
        const project = {
            ...minimalProject,
            zones,
            strata: [{ id: 'surface', name: 'Surface', order: 1, tags: [] }],
            stratumLinks: [],
        } as unknown as WorldProject;

        const { zoneGates } = convertGates(project);
        const { zoneStrata } = convertStrata(project);
        expect(Object.getPrototypeOf(zoneGates)).toBeNull();
        expect(Object.getPrototypeOf(zoneStrata)).toBeNull();
        for (const id of protoZoneIds) {
            expect(zoneGates[id].conditions).toEqual(['has-key']);
            expect(zoneStrata[id]).toEqual({ stratumId: 'surface', zBand: STRATUM_Z_BAND });
        }

        // Even when a caller passes plain {} maps to buildWorldScene, prototype zone IDs must not crash.
        const tscn = buildWorldScene({
            projectName: 'ProtoScene',
            zones: [{
                resourcePath: 'res://world_data/zones/constructor.tres',
                id: 'constructor',
                displayName: 'CtorZone',
                description: '',
                tags: [],
                position: { x: 0, y: 0 },
                size: { x: 64, y: 64 },
                gridWidth: 2,
                gridHeight: 2,
                light: 1,
                noise: 0,
                hazards: [],
                neighbors: [],
                exits: [],
                interactables: [],
                nodeName: 'CtorZone',
            }],
            entities: { byZone: {}, all: [], dropped: [], incomplete: false },
            items: [],
            navigationLinks: [],
            spawnMarkers: [],
            transitions: [],
            zoneGates: {},
            zoneStrata: {},
        });
        expect(tscn).toContain('name="CtorZone"');
        expect(tscn).not.toContain('metadata/entry_gate');
        expect(tscn).not.toContain('metadata/stratum_id');
    });
});

describe('F-b7a1f260: guarded own-property lookups for prototype keys', () => {
    const protoKeys = ['constructor', 'toString', '__proto__'];

    it('falls back safely in convertAssets, convertEntities, convertConnections, convertTransitions, and scene-builder', () => {
        for (const key of protoKeys) {
            const assets = convertAssets({
                assets: [{ id: 'a1', kind: key, label: 'A1', path: 'foo.png', tags: [] }],
            } as unknown as WorldProject);
            expect(assets.assets[0].godotPath).toBe(`${FALLBACK_ASSET_DIR}/foo.png`);
            expect(assets.fidelity.some((f) => f.level === 'approximated' && f.severity === 'warning')).toBe(true);

            const entities = convertEntities({
                ...minimalProject,
                entityPlacements: [{
                    entityId: 'e1',
                    zoneId: minimalProject.zones[0].id,
                    gridX: 0,
                    gridY: 0,
                    role: key as never,
                }],
            });
            expect(entities.manifest.all[0].sceneTemplate).toBe('res://entities/npc/npc_generic.tscn');
            expect(entities.fidelity.some((f) => f.fieldPath === 'entityPlacements.e1.role')).toBe(true);

            const conns = convertConnections({
                ...minimalProject,
                connections: [{
                    fromZoneId: minimalProject.zones[0].id,
                    toZoneId: minimalProject.zones[1].id,
                    bidirectional: true,
                    kind: key as never,
                }],
            });
            expect(conns.links[0].transitionMode).toBe('walk');

            const trans = convertTransitions({
                ...minimalProject,
                transitions: [{
                    id: 'tr1',
                    zoneId: minimalProject.zones[0].id,
                    targetZoneId: minimalProject.zones[1].id,
                    type: key as never,
                    gridX: 0,
                    gridY: 0,
                }],
            });
            expect(trans.transitions[0].sceneTemplate).toBe('res://transitions/warp.tscn');
            expect(trans.fidelity.some((f) => f.fieldPath === 'transitions.tr1.type' && f.level === 'approximated')).toBe(true);

            const tscn = buildWorldScene({
                projectName: 'RoleColorProto',
                zones: [{
                    resourcePath: 'res://world_data/zones/z.tres',
                    id: 'z1',
                    displayName: 'Z1',
                    description: '',
                    tags: [],
                    position: { x: 0, y: 0 },
                    size: { x: 64, y: 64 },
                    gridWidth: 2,
                    gridHeight: 2,
                    light: 1,
                    noise: 0,
                    hazards: [],
                    neighbors: [],
                    exits: [],
                    interactables: [],
                    nodeName: 'Z1',
                }],
                entities: {
                    byZone: {
                        z1: [{
                            nodeName: 'ProtoActor',
                            sceneTemplate: 'res://entities/npc/npc_generic.tscn',
                            entityId: 'e1',
                            displayName: 'ProtoActor',
                            zoneId: 'z1',
                            localPosition: { x: 0, y: 0 },
                            role: key as never,
                            tags: [],
                        }],
                    },
                    all: [],
                    dropped: [],
                    incomplete: false,
                },
                items: [],
                navigationLinks: [],
                spawnMarkers: [],
                transitions: [],
            });
            // Falls back to NPC color #4a90d9 rather than passing Function to cssHexToGodotColor.
            expect(tscn).toContain('color = Color(0.290196, 0.564706, 0.85098, 1)');
        }
    });
});
