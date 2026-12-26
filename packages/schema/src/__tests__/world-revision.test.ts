// world-revision.test.ts — F-444a841a: Pure synchronous SHA-256 revisioning & structural diff
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORLD_REVISION_PREFIX,
  sha256Hex,
  canonicalizeJsonValue,
  computeWorldRevision,
  diffWorldProjects,
} from '../index.js';
import type { WorldProject } from '../project.js';
import { minimalProject } from './fixtures/minimal.js';

function nodeSha256(str: string): string {
  return createHash('sha256').update(str, 'utf8').digest('hex');
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('F-444a841a: Pure-TS synchronous SHA-256 parity against node:crypto', () => {
  it('matches node:crypto createHash("sha256") byte-for-byte across ASCII, block boundaries, multi-byte UTF-8, surrogate pairs, and lone surrogates', () => {
    const vectors = [
      '',
      'abc',
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'a'.repeat(128),
      'a'.repeat(1000),
      'Café naïve résumé — über Straße',
      '日本語テスト・世界鍛冶場・한국어・Кириллица',
      '🏰⚔️🧙‍♂️🐉✨ surrogate pairs in world-forge!',
      `lone high \uD800 and lone low \uDC00 and reversed \uDC00\uD800`,
      canonicalizeJsonValue(minimalProject),
    ];

    for (const input of vectors) {
      expect(sha256Hex(input), `vector length=${input.length}`).toBe(nodeSha256(input));
    }
  });

  it('produces synchronous sha256:<64-lower-hex> tokens invariant to object key order and -0', () => {
    const rev = computeWorldRevision(minimalProject);
    expect(typeof rev).toBe('string');
    expect(rev.startsWith(WORLD_REVISION_PREFIX)).toBe(true);
    expect(rev).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(rev).toBe(`sha256:${nodeSha256(canonicalizeJsonValue(minimalProject))}`);

    // Reordered keys produce identical revision
    const reordered = {
      assetPacks: minimalProject.assetPacks,
      assets: minimalProject.assets,
      ambientLayers: minimalProject.ambientLayers,
      propPlacements: minimalProject.propPlacements,
      props: minimalProject.props,
      tileLayers: minimalProject.tileLayers,
      tilesets: minimalProject.tilesets,
      marketNodes: minimalProject.marketNodes,
      craftingStations: minimalProject.craftingStations,
      spawnPoints: minimalProject.spawnPoints,
      encounterAnchors: minimalProject.encounterAnchors,
      itemPlacements: minimalProject.itemPlacements,
      entityPlacements: minimalProject.entityPlacements,
      dialogues: minimalProject.dialogues,
      progressionTrees: minimalProject.progressionTrees,
      playerTemplate: minimalProject.playerTemplate,
      pressureHotspots: minimalProject.pressureHotspots,
      factionPresences: minimalProject.factionPresences,
      landmarks: minimalProject.landmarks,
      districts: minimalProject.districts,
      connections: minimalProject.connections,
      zones: minimalProject.zones,
      map: { ...minimalProject.map, gridWidth: minimalProject.map.gridWidth },
      narratorTone: minimalProject.narratorTone,
      difficulty: minimalProject.difficulty,
      tones: minimalProject.tones,
      genre: minimalProject.genre,
      version: minimalProject.version,
      description: minimalProject.description,
      name: minimalProject.name,
      id: minimalProject.id,
      author: undefined,
    } as WorldProject;

    expect(computeWorldRevision(reordered)).toBe(rev);

    // -0 normalizes to 0
    expect(canonicalizeJsonValue({ x: -0, y: undefined, a: 1 })).toBe('{"a":1,"x":0}');
  });

  it('has zero node:* runtime imports anywhere in packages/schema/src/*.ts', () => {
    const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const sourceFiles = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    for (const file of sourceFiles) {
      const content = readFileSync(join(srcDir, file), 'utf8');
      expect(content, `${file} must not import node:* built-ins`).not.toMatch(/from\s+['"]node:/);
    }
  });
});

describe('F-444a841a: diffWorldProjects', () => {
  it('reports identical: true with zero changes for equivalent snapshots', () => {
    const diff = diffWorldProjects(minimalProject, clone(minimalProject));
    expect(diff.identical).toBe(true);
    expect(diff.beforeRevision).toBe(diff.afterRevision);
    expect(diff.summary).toEqual({ added: 0, removed: 0, changed: 0, totalChanges: 0 });
    expect(diff.metadataChangedFields).toEqual([]);
    expect(diff.mapChangedFields).toEqual([]);
  });

  it('tracks metadata, map, singleton, collection, and per-node dialogue changes deterministically', () => {
    const next = clone(minimalProject);
    next.name = 'Renamed Chapel';
    next.map.gridWidth = 30;
    next.zones.push({
      ...clone(next.zones[0]),
      id: 'zone-crypt',
      name: 'Crypt',
      neighbors: [],
      exits: [],
    });
    next.zones[0].name = 'Grand Entrance';
    next.itemPlacements = [];
    next.dialogues[0].nodes.secret = { id: 'secret', speaker: 'Keeper', text: 'Shh.' };
    next.dialogues[0].nodes.greet.text = 'Greetings again.';
    delete next.dialogues[0].nodes.end;

    const diff = diffWorldProjects(minimalProject, next);
    expect(diff.identical).toBe(false);
    expect(diff.beforeRevision).not.toBe(diff.afterRevision);
    expect(diff.metadataChangedFields).toEqual(['name']);
    expect(diff.mapChangedFields).toEqual(['gridWidth']);
    expect(diff.collections.zones.added).toEqual(['zone-crypt']);
    expect(diff.collections.zones.changed).toEqual([{ id: 'zone-entrance', changedFields: ['name'] }]);
    expect(diff.collections.itemPlacements.removed).toEqual(['item-torch']);
    expect(diff.collections.dialogues.changed).toEqual([
      {
        id: 'dlg-keeper',
        changedFields: ['nodes'],
        nodesAdded: ['secret'],
        nodesRemoved: ['end'],
        nodesChanged: ['greet'],
      },
    ]);
    expect(diff.summary.added).toBe(1);
    expect(diff.summary.removed).toBe(1);
    expect(diff.summary.changed).toBe(2);
  });
});
