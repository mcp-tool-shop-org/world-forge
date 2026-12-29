/**
 * fidelity-report.test.ts — Wave B-1.5 Godot-export fidelity honesty.
 *
 * Locks the corrected fidelity reporting: parallax is no longer claimed as a
 * lossless ParallaxBackground mapping, position-default fallbacks warn instead
 * of whispering info, and the unknown-role generic fallback is guarded (it was
 * flagged as "falls back to nothing" — it does not).
 */

import { describe, it, expect } from 'vitest';
import { convertZones } from '../convert-zones.js';
import { convertTransitions } from '../convert-transitions.js';
import { convertItems } from '../convert-items.js';
import { convertEntities } from '../convert-entities.js';
import { summarizeFidelity, buildFidelityReport, type FidelityEntry } from '../fidelity.js';
import { exportToGodot } from '../export.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import type { WorldProject } from '@world-forge/schema';

function makeZone(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 'z1', name: 'Z1', description: '', tags: [],
        gridX: 0, gridY: 0, gridWidth: 5, gridHeight: 3,
        light: 1, noise: 0, hazards: [], neighbors: [], exits: [], interactables: [],
        ...over,
    };
}

function makeProject(over: Record<string, unknown> = {}): WorldProject {
    return {
        map: { tileSize: 32, gridWidth: 100, gridHeight: 100 },
        zones: [makeZone()],
        entityPlacements: [],
        itemPlacements: [],
        transitions: [],
        connections: [],
        ...over,
    } as unknown as WorldProject;
}

describe('Godot fidelity reporting (Wave B-1.5)', () => {
    it('reports parallax as lossless ParallaxBackground node emission', () => {
        const layers = [{ id: 'far', depth: 100, assetRef: 'a', scrollFactor: 0.5 }];
        const project = makeProject({
            zones: [makeZone({ parallaxLayers: layers, skylineRef: 'sky', physicsMode: 'platformer', timeOfDay: 'dusk' })],
        });
        const { zones, fidelity } = convertZones(project);
        const parallax = fidelity.find((f) => f.fieldPath?.endsWith('.parallaxLayers'));
        expect(parallax).toBeDefined();
        expect(parallax!.level).toBe('lossless');
        expect(parallax!.reason).toBe('lossless-parallax-nodes');
        expect(zones[0].parallaxLayers).toEqual(layers);
        expect(zones[0].skylineRef).toBe('sky');
        expect(zones[0].physicsMode).toBe('platformer');
        expect(zones[0].timeOfDay).toBe('dusk');
    });

    it('warns (not info) when a transition position defaults to the zone origin', () => {
        const project = makeProject({
            transitions: [{ id: 't1', zoneId: 'z1', targetZoneId: 'z1', type: 'stairwell' }],
        });
        const { fidelity } = convertTransitions(project);
        const pos = fidelity.find((f) => f.fieldPath === 'transitions.t1.position');
        expect(pos?.severity).toBe('warning');
    });

    it('warns (not info) when an item position defaults to the zone origin', () => {
        const project = makeProject({
            itemPlacements: [{ itemId: 'i1', zoneId: 'z1', hidden: false }],
        });
        const { fidelity } = convertItems(project);
        const pos = fidelity.find((f) => f.fieldPath === 'itemPlacements.i1.position');
        expect(pos?.severity).toBe('warning');
    });

    it('warns (not info) when an entity position defaults to the zone origin', () => {
        const project = makeProject({
            entityPlacements: [{ entityId: 'e1', zoneId: 'z1', role: 'npc', name: 'E1' }],
        });
        const { fidelity } = convertEntities(project);
        const pos = fidelity.find((f) => f.fieldPath === 'entityPlacements.e1.position');
        expect(pos?.severity).toBe('warning');
    });

    it('maps a known entity role to its Godot scene template', () => {
        const project = makeProject({
            entityPlacements: [{ entityId: 'e1', zoneId: 'z1', role: 'merchant', gridX: 1, gridY: 1, name: 'M' }],
        });
        const { manifest } = convertEntities(project);
        expect(manifest.all[0].sceneTemplate).toBe('res://entities/merchant/merchant.tscn');
    });

    it('falls back to the generic scene WITH a warning for an unknown role — not to nothing', () => {
        const project = makeProject({
            entityPlacements: [{ entityId: 'e1', zoneId: 'z1', role: 'unknown-role', gridX: 1, gridY: 1, name: 'U' }],
        });
        const { manifest, fidelity } = convertEntities(project);
        expect(manifest.all[0].sceneTemplate).toBe('res://entities/npc/npc_generic.tscn');
        const roleWarn = fidelity.find((f) => f.fieldPath === 'entityPlacements.e1.role');
        expect(roleWarn?.severity).toBe('warning');
    });
});

describe('UE-B-003 (d134ab9a): incomplete-pack fidelity distinguishes lossy drops from missing entities', () => {
    it('does not flag summary.incomplete for expected lossy-projection drops when droppedEntityCount is 0', () => {
        const entries: FidelityEntry[] = [
            {
                level: 'lossless',
                domain: 'zones',
                severity: 'info',
                fieldPath: 'zones.z1',
                message: 'Zone preserved.',
                reason: 'Direct mapping.',
            },
            {
                level: 'dropped',
                domain: 'world',
                severity: 'warning',
                fieldPath: 'landmarks',
                message: 'WorldProject.landmarks is authored but not carried into the Godot pack.',
                reason: 'No Godot converter.',
            },
        ];

        const summary = summarizeFidelity(entries);
        expect(summary.total).toBe(2);
        expect(summary.lossless).toBe(1);
        expect(summary.dropped).toBe(1);
        expect(summary.losslessPercent).toBe(50);
        expect(summary.droppedEntityCount).toBe(0);
        expect(summary.incomplete).toBe(false);
    });

    it('keeps exportToGodot(minimalProject) incomplete=false despite expected KNOWN_DROPPED world fields', () => {
        const result = exportToGodot(minimalProject);
        expect(result.success).toBe(true);
        if (!result.success) return;

        expect(result.contentPack.entities.dropped).toEqual([]);
        expect(result.contentPack.entities.incomplete).toBe(false);
        expect(result.fidelity.summary.dropped).toBeGreaterThan(0);
        expect(result.fidelity.summary.losslessPercent).toBeLessThan(100);
        expect(result.fidelity.summary.droppedEntityCount).toBe(0);
        expect(result.fidelity.summary.incomplete).toBe(false);
    });

    it('marks summary.incomplete=true when entities are genuinely dropped due to orphan zone refs', () => {
        const orphan = makeProject({
            entityPlacements: [
                { entityId: 'e-ok', zoneId: 'z1', role: 'npc', gridX: 1, gridY: 1, name: 'Valid' },
                { entityId: 'e-ghost', zoneId: 'zone-missing', role: 'enemy', gridX: 1, gridY: 1, name: 'Ghost' },
                { entityId: 'e-phantom', zoneId: 'zone-also-missing', role: 'npc', gridX: 2, gridY: 2, name: 'Phantom' },
            ],
        });

        const { manifest, fidelity } = convertEntities(orphan);
        expect(manifest.dropped).toHaveLength(2);
        expect(manifest.incomplete).toBe(true);

        const report = buildFidelityReport(fidelity, {
            droppedEntityCount: manifest.dropped.length,
            incomplete: manifest.incomplete,
        });
        expect(report.summary.droppedEntityCount).toBe(2);
        expect(report.summary.incomplete).toBe(true);
        expect(report.summary.dropped).toBe(2);
    });

    it('honors explicit options.incomplete=true for genuine missing/corrupt outputs even when droppedEntityCount is 0', () => {
        const report = buildFidelityReport([], { incomplete: true });
        expect(report.summary.total).toBe(0);
        expect(report.summary.losslessPercent).toBe(100);
        expect(report.summary.droppedEntityCount).toBe(0);
        expect(report.summary.incomplete).toBe(true);

        const clean = buildFidelityReport([]);
        expect(clean.summary.losslessPercent).toBe(100);
        expect(clean.summary.droppedEntityCount).toBe(0);
        expect(clean.summary.incomplete).toBe(false);
    });
});
