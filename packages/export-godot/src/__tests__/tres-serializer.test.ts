/**
 * tres-serializer.test.ts — .tres text format.
 *
 * F-12eeba99 / F-d1f450d0: serializeTres is the public contract for zone,
 * district, dialogue, loot, and item resources.
 */

import { describe, it, expect } from 'vitest';
import { serializeTres, serializeResource, objectToTresFields } from '../tres-serializer.js';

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
