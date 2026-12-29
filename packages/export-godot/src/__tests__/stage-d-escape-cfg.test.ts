// stage-d-escape-cfg.test.ts — Wave 11 Stage D regression test for F-a8e6acb6

import { describe, it, expect } from 'vitest';
import { buildProjectGodot } from '../godot-project.js';

describe('buildProjectGodot escapeCfg & features (F-a8e6acb6 / 4acee214)', () => {
    it('escapes tabs and C0/DEL control characters matching escapeGodot()', () => {
        const cfg = buildProjectGodot({
            name: 'Line1\tTabbed\x00Null\x07Bell\x0bVT\x1bEsc\x7fDel\r\nLine2',
            mainScene: 'res://world\tmain\x01.tscn',
        });

        expect(cfg).toContain(
            'config/name="Line1\\tTabbed\\u0000Null\\u0007Bell\\u000bVT\\u001bEsc\\u007fDel Line2"',
        );
        expect(cfg).toContain('run/main_scene="res://world\\tmain\\u0001.tscn"');
    });

    it('emits numeric 4.4 and GL Compatibility features by default and validates custom godotVersion', () => {
        const def = buildProjectGodot({ name: 'World' });
        expect(def).toContain('config/features=PackedStringArray("4.4", "GL Compatibility")');
        expect(def).not.toContain('"4.x"');

        const custom = buildProjectGodot({ name: 'World', godotVersion: '4.5' });
        expect(custom).toContain('config/features=PackedStringArray("4.5", "GL Compatibility")');

        for (const bad of ['4.x', '4.4"\n[evil]', '', '   ', 'four']) {
            const fallback = buildProjectGodot({ name: 'World', godotVersion: bad });
            expect(fallback).toContain('config/features=PackedStringArray("4.4", "GL Compatibility")');
        }
    });
});
