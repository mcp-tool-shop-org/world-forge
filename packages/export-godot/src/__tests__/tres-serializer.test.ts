/**
 * tres-serializer.test.ts — .tres text format.
 *
 * F-12eeba99 / F-d1f450d0: serializeTres is the public contract for zone,
 * district, dialogue, loot, and item resources.
 */

import { describe, it, expect } from 'vitest';
import { serializeTres, serializeResource, objectToTresFields } from '../tres-serializer.js';
import { RESOURCE_SCRIPT_FILES, RESOURCE_SCRIPT_PATHS } from '../resource-scripts.js';
import { convertZones } from '../convert-zones.js';
import { convertDistricts } from '../convert-districts.js';
import { convertDialogues } from '../convert-dialogues.js';
import { convertLootTables } from '../convert-loot-tables.js';
import { convertItems } from '../convert-items.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import type { WorldProject } from '@world-forge/schema';

describe('serializeTres', () => {
    it('emits a Godot 4 resource header and quoted/escaped string fields', () => {
        const body = serializeTres('GodotZoneResource', [
            { key: 'id', value: 'zone-entrance' },
            { key: 'displayName', value: 'The "Hall"' },
            { key: 'light', value: 6 },
            { key: 'tags', value: ['indoor', 'safe'] },
        ]);
        expect(body).toContain('[gd_resource type="Resource" script_class="GodotZoneResource" format=3]');
        expect(body).toContain('[resource]');
        expect(body).toContain('id = "zone-entrance"');
        expect(body).toContain('displayName = "The \\"Hall\\""');
        expect(body).toContain('light = 6');
        expect(body).toContain('tags = ["indoor", "safe"]');
    });

    it('attaches a typed GDScript resource via ext_resource when scriptPath is provided (f599528e)', () => {
        const body = serializeTres(
            'GodotZoneResource',
            [{ key: 'id', value: 'zone-a' }, { key: 'displayName', value: 'Hall' }],
            RESOURCE_SCRIPT_PATHS.GodotZoneResource,
        );
        expect(body).toContain('[gd_resource type="Resource" script_class="GodotZoneResource" load_steps=2 format=3]');
        expect(body).toContain('[ext_resource type="Script" path="res://scripts/resources/godot_zone_resource.gd" id="1_script"]');
        expect(body).toContain('[resource]\nscript = ExtResource("1_script")\n');
        expect(body).toContain('id = "zone-a"');
        expect(body).toContain('displayName = "Hall"');
    });

    it('rejects empty or hostile scriptPath values', () => {
        expect(() => serializeTres('GodotZoneResource', [], '')).toThrow(/script resource path/i);
        expect(() => serializeTres('GodotZoneResource', [], '   ')).toThrow(/script resource path/i);
        expect(() => serializeTres('GodotZoneResource', [], 'res://a.gd"\n[resource]')).toThrow(/script resource path/i);
    });
});

describe('resource-scripts field parity (f599528e)', () => {
    function exportedVars(gdScript: string): Set<string> {
        const out = new Set<string>();
        for (const match of gdScript.matchAll(/^@export\s+var\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm)) {
            out.add(match[1]);
        }
        return out;
    }

    it('declares every serialized property from all five converters as @export var in its .gd script', () => {
        const richProject: WorldProject = {
            ...minimalProject,
            assets: [
                { id: 'bg-1', kind: 'background', label: 'BG', path: 'bg.png', tags: [] },
                { id: 'ts-1', kind: 'tileset', label: 'TS', path: 'ts.png', tags: [] },
                { id: 'ic-1', kind: 'icon', label: 'Icon', path: 'ic.png', tags: [] },
            ],
            zones: [{
                ...minimalProject.zones[0],
                parentDistrictId: minimalProject.districts[0].id,
                backgroundId: 'bg-1',
                tilesetId: 'ts-1',
                elevation: 4,
                elevationRange: { floor: 0, ceiling: 8 },
                collisionType: 'walkable',
                parallaxLayers: [{ id: 'p1', depth: 10, assetRef: 'bg-1', scrollFactor: 0.5 }],
                skylineRef: 'bg-1',
                gravityOverride: 400,
                gravityDirection: 'down',
                physicsMode: 'platformer',
                timeOfDay: 'dusk',
            }],
            districts: [{
                ...minimalProject.districts[0],
                controllingFaction: 'guild',
            }],
            dialogues: [{
                id: 'dlg-greet',
                speakers: ['guide'],
                entryNodeId: 'n1',
                nodes: {
                    n1: { id: 'n1', speaker: 'guide', text: 'Welcome.' },
                },
            }],
            lootTables: [{
                id: 'lt-1',
                rolls: 2,
                tags: ['chest'],
                entries: [{ itemId: 'item-torch', weight: 5, quantity: { min: 1, max: 2 }, condition: 'always', rarity: 'rare' }],
            }],
            itemPlacements: [{
                ...minimalProject.itemPlacements[0],
                zoneId: minimalProject.zones[0].id,
                description: 'Warm flame',
                container: 'crate',
                slot: 'tool',
                rarity: 'uncommon',
                statModifiers: { vigor: 1 },
                resourceModifiers: { hp: 2 },
                grantedTags: ['lit'],
                grantedVerbs: ['ignite'],
                iconId: 'ic-1',
                lootTableId: 'lt-1',
            }],
        };

        const skip = new Set(['resourcePath', 'nodeName']);
        const pairs: Array<[keyof typeof RESOURCE_SCRIPT_PATHS, object]> = [
            ['GodotZoneResource', convertZones(richProject).zones[0]],
            ['GodotDistrictResource', convertDistricts(richProject).districts[0]],
            ['GodotDialogueResource', convertDialogues(richProject).dialogues[0]],
            ['GodotLootTableResource', convertLootTables(richProject).lootTables[0]],
            ['GodotItemResource', convertItems(richProject).items[0]],
        ];

        for (const [className, obj] of pairs) {
            const scriptPath = RESOURCE_SCRIPT_PATHS[className];
            const scriptBody = RESOURCE_SCRIPT_FILES[scriptPath];
            expect(scriptBody, className).toBeDefined();
            expect(scriptBody).toContain(`class_name ${className}`);
            expect(scriptBody).toContain('extends Resource');
            const vars = exportedVars(scriptBody);
            for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
                if (value === undefined || skip.has(key)) continue;
                expect(vars.has(key), `${className} missing @export var ${key}`).toBe(true);
            }
        }
    });
});

describe('serializeResource', () => {
    it('omits resourcePath and nodeName (scene-only) from the .tres body', () => {
        const body = serializeResource('GodotItemResource', {
            resourcePath: 'res://world_data/items/i1.tres',
            nodeName: 'Torch',
            itemId: 'item-torch',
            hidden: false,
        });
        expect(body).not.toContain('resourcePath');
        expect(body).not.toContain('nodeName');
        expect(body).toContain('itemId = "item-torch"');
        expect(body).toContain('hidden = false');
    });
});

describe('objectToTresFields', () => {
    it('skips undefined values', () => {
        const fields = objectToTresFields({ a: 1, b: undefined, c: 'x' });
        expect(fields.map((f) => f.key)).toEqual(['a', 'c']);
    });
});

describe('tres-serializer safety (F-8dc522a0)', () => {
    it('escapes carriage returns in strings', () => {
        const body = serializeTres('GodotZoneResource', [
            { key: 'description', value: 'line1\r\nline2' },
        ]);
        expect(body).toContain('description = "line1\\r\\nline2"');
    });

    it('refuses non-finite numbers (NaN / Infinity) instead of emitting invalid .tres tokens', () => {
        expect(() => serializeTres('GodotZoneResource', [{ key: 'light', value: Number.NaN }])).toThrow(/non-finite/i);
        expect(() => serializeTres('GodotZoneResource', [{ key: 'light', value: Infinity }])).toThrow(/non-finite/i);
    });

    it('F-992a1bd9: rejects hostile className and field.key values and escapes C0 control characters', () => {
        expect(() => serializeTres('Evil"\n[resource]\npwned = 1\n"', [{ key: 'id', value: 'z' }])).toThrow(
            /script_class/i,
        );
        expect(() => serializeTres('GodotZoneResource', [{ key: 'id\n[evil]\nx', value: 'v' }])).toThrow(
            /field key/i,
        );
        expect(() => serializeTres('GodotZoneResource', [{ key: 'a = 1', value: 'v' }])).toThrow(
            /field key/i,
        );
        expect(() => serializeTres('GodotZoneResource', [{ key: 'nested/', value: 'v' }])).toThrow(
            /field key/i,
        );
        expect(() => serializeTres('GodotZoneResource', [{ key: 'nested//a', value: 'v' }])).toThrow(
            /field key/i,
        );

        const body = serializeTres('GodotZoneResource', [
            { key: 'metadata/description', value: 'a\x00b\x07c\x1fd\x7fe' },
        ]);
        expect(body).toContain('metadata/description = "a\\u0000b\\u0007c\\u001fd\\u007fe"');
        expect(body).not.toContain('\x00');
        expect(body).not.toContain('\x07');
        expect(body).not.toContain('\x1f');
        expect(body).not.toContain('\x7f');
    });
});
