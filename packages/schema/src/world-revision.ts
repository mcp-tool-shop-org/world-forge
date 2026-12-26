// world-revision.ts — Pure, synchronous, zero-dep SHA-256 content revisioning & structural diff
//
// Zero `node:crypto` imports and zero async `SubtleCrypto` calls: computes identical
// SHA-256 digests in Node.js, browsers, Web Workers, and edge runtimes over canonical
// key-sorted semantic WorldProject JSON bytes.

import type { WorldProject } from './project.js';

/** Prefix for canonical SHA-256 content revision tokens. */
export const WORLD_REVISION_PREFIX = 'sha256:' as const;

// FIPS 180-4 SHA-256 initial hash values and round constants.
const SHA256_H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/**
 * Pure-TS UTF-8 encoder matching `TextEncoder` / `Buffer.from(s, 'utf8')` byte-for-byte
 * across ASCII, multi-byte BMP characters, valid UTF-16 surrogate pairs, and lone surrogates
 * (replaced with U+FFFD `0xEF 0xBF 0xBD`).
 */
export function encodeUtf8Bytes(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // High surrogate: pair with following low surrogate if valid, else emit U+FFFD.
      if (i + 1 < input.length) {
        const next = input.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          i += 1;
          bytes.push(
            0xf0 | (code >> 18),
            0x80 | ((code >> 12) & 0x3f),
            0x80 | ((code >> 6) & 0x3f),
            0x80 | (code & 0x3f),
          );
          continue;
        }
      }
      bytes.push(0xef, 0xbf, 0xbd);
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Unpaired low surrogate -> U+FFFD
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Synchronous, pure-TypeScript FIPS 180-4 SHA-256 over UTF-8 bytes of `input`,
 * returning 64 lowercase hexadecimal characters. Zero runtime dependencies.
 */
export function sha256Hex(input: string | Uint8Array): string {
  const msg = typeof input === 'string' ? encodeUtf8Bytes(input) : input;
  const msgLen = msg.length;
  // Pad to 56 mod 64 bytes + 8-byte big-endian bit length.
  const paddedLen = (((msgLen + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msgLen] = 0x80;

  const bitLen = msgLen * 8;
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  let h0 = SHA256_H0[0];
  let h1 = SHA256_H0[1];
  let h2 = SHA256_H0[2];
  let h3 = SHA256_H0[3];
  let h4 = SHA256_H0[4];
  let h5 = SHA256_H0[5];
  let h6 = SHA256_H0[6];
  let h7 = SHA256_H0[7];

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = [h0, h1, h2, h3, h4, h5, h6, h7];
  return out.map((v) => v.toString(16).padStart(8, '0')).join('');
}

/**
 * Deterministic canonical JSON serializer:
 * - Recursively sorts own enumerable object keys lexicographically by UTF-16 code units.
 * - Strips `undefined`, function, and symbol object properties.
 * - Normalizes `-0` to `0` and non-finite numbers (`NaN`, `±Infinity`) to `null`.
 * - Preserves array ordering.
 */
export function canonicalizeJsonValue(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) return 'null';
    return Object.is(n, -0) ? '0' : JSON.stringify(n);
  }
  if (t === 'string') return JSON.stringify(value);
  if (t === 'undefined' || t === 'function' || t === 'symbol') return 'null';

  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    return canonicalizeJsonValue((value as { toJSON: () => unknown }).toJSON());
  }

  if (Array.isArray(value)) {
    const parts = value.map((el) => {
      if (el === undefined || typeof el === 'function' || typeof el === 'symbol') {
        return 'null';
      }
      return canonicalizeJsonValue(el);
    });
    return `[${parts.join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const entries: string[] = [];
  for (const key of keys) {
    const v = record[key];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    entries.push(`${JSON.stringify(key)}:${canonicalizeJsonValue(v)}`);
  }
  return `{${entries.join(',')}}`;
}

/**
 * Compute a deterministic, synchronous content revision token (`'sha256:<64-lower-hex>'`)
 * solely from the canonical key-sorted semantic JSON bytes of a `WorldProject`.
 * Never incorporates file paths, `exportedAt`, or wall-clock timestamps.
 */
export function computeWorldRevision(project: WorldProject): string {
  return `${WORLD_REVISION_PREFIX}${sha256Hex(canonicalizeJsonValue(project))}`;
}

/** Per-item field-level change summary inside a collection diff. */
export interface EntityFieldDelta {
  id: string;
  changedFields: string[];
}

/** Dialogue-specific change entry including per-node additions, removals, and edits. */
export interface DialogueDiffEntry extends EntityFieldDelta {
  nodesAdded: string[];
  nodesRemoved: string[];
  nodesChanged: string[];
}

/** ID-keyed added/removed/changed summary for a WorldProject collection. */
export interface CollectionDiff<TChanged extends EntityFieldDelta = EntityFieldDelta> {
  added: string[];
  removed: string[];
  changed: TChanged[];
}

/** All collection keys tracked by `diffWorldProjects`. */
export type WorldProjectDiffCollections = {
  zones: CollectionDiff;
  districts: CollectionDiff;
  connections: CollectionDiff;
  entityPlacements: CollectionDiff;
  itemPlacements: CollectionDiff;
  spawnPoints: CollectionDiff;
  landmarks: CollectionDiff;
  dialogues: CollectionDiff<DialogueDiffEntry>;
  encounterAnchors: CollectionDiff;
  assets: CollectionDiff;
  assetPacks: CollectionDiff;
  factionPresences: CollectionDiff;
  pressureHotspots: CollectionDiff;
  progressionTrees: CollectionDiff;
  craftingStations: CollectionDiff;
  marketNodes: CollectionDiff;
  tilesets: CollectionDiff;
  tileLayers: CollectionDiff;
  props: CollectionDiff;
  propPlacements: CollectionDiff;
  ambientLayers: CollectionDiff;
  buildings: CollectionDiff;
  hubs: CollectionDiff;
  strongholds: CollectionDiff;
  strata: CollectionDiff;
  stratumLinks: CollectionDiff;
  hazardDefinitions: CollectionDiff;
  lootTables: CollectionDiff;
  transitions: CollectionDiff;
};

/** Compact, deterministic structural diff between two `WorldProject` snapshots. */
export interface WorldProjectDiff {
  beforeRevision: string;
  afterRevision: string;
  identical: boolean;
  summary: {
    added: number;
    removed: number;
    changed: number;
    totalChanges: number;
  };
  metadataChangedFields: string[];
  mapChangedFields: string[];
  singletonChanges: {
    playerTemplate: boolean;
    buildCatalog: boolean;
    presentation: boolean;
  };
  collections: WorldProjectDiffCollections;
}

const METADATA_KEYS = [
  'id',
  'name',
  'description',
  'version',
  'genre',
  'tones',
  'difficulty',
  'narratorTone',
  'schemaVersion',
  'mode',
  'author',
  'license',
  'category',
  'projectTags',
] as const;

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sortLex(values: Iterable<string>): string[] {
  return [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function diffObjectFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = sortLex(new Set([...Object.keys(before), ...Object.keys(after)]));
  const changed: string[] = [];
  for (const key of keys) {
    if (canonicalizeJsonValue(before[key]) !== canonicalizeJsonValue(after[key])) {
      changed.push(key);
    }
  }
  return changed;
}

function indexByKey(
  items: readonly unknown[] | undefined,
  getKey: (item: Record<string, unknown>, index: number) => string,
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  if (!Array.isArray(items)) return map;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!isPlainObj(item)) continue;
    const baseKey = getKey(item, i);
    let key = baseKey;
    let suffix = 2;
    while (map.has(key)) {
      key = `${baseKey}#${suffix}`;
      suffix += 1;
    }
    map.set(key, item);
  }
  return map;
}

function diffCollection(
  beforeItems: readonly unknown[] | undefined,
  afterItems: readonly unknown[] | undefined,
  getKey: (item: Record<string, unknown>, index: number) => string,
): CollectionDiff {
  const beforeMap = indexByKey(beforeItems, getKey);
  const afterMap = indexByKey(afterItems, getKey);
  const added: string[] = [];
  const removed: string[] = [];
  const changed: EntityFieldDelta[] = [];

  for (const id of sortLex(afterMap.keys())) {
    if (!beforeMap.has(id)) added.push(id);
  }
  for (const id of sortLex(beforeMap.keys())) {
    if (!afterMap.has(id)) {
      removed.push(id);
      continue;
    }
    const prev = beforeMap.get(id)!;
    const next = afterMap.get(id)!;
    if (canonicalizeJsonValue(prev) !== canonicalizeJsonValue(next)) {
      changed.push({ id, changedFields: diffObjectFields(prev, next) });
    }
  }

  return { added, removed, changed };
}

function diffDialogues(
  beforeItems: readonly unknown[] | undefined,
  afterItems: readonly unknown[] | undefined,
): CollectionDiff<DialogueDiffEntry> {
  const beforeMap = indexByKey(beforeItems, (item, i) =>
    typeof item.id === 'string' && item.id.length > 0 ? item.id : `[${i}]`,
  );
  const afterMap = indexByKey(afterItems, (item, i) =>
    typeof item.id === 'string' && item.id.length > 0 ? item.id : `[${i}]`,
  );
  const added: string[] = [];
  const removed: string[] = [];
  const changed: DialogueDiffEntry[] = [];

  for (const id of sortLex(afterMap.keys())) {
    if (!beforeMap.has(id)) added.push(id);
  }
  for (const id of sortLex(beforeMap.keys())) {
    if (!afterMap.has(id)) {
      removed.push(id);
      continue;
    }
    const prev = beforeMap.get(id)!;
    const next = afterMap.get(id)!;
    if (canonicalizeJsonValue(prev) !== canonicalizeJsonValue(next)) {
      const prevNodes = isPlainObj(prev.nodes) ? prev.nodes : {};
      const nextNodes = isPlainObj(next.nodes) ? next.nodes : {};
      const prevKeys = new Set(Object.keys(prevNodes));
      const nextKeys = new Set(Object.keys(nextNodes));
      const nodesAdded = sortLex([...nextKeys].filter((k) => !prevKeys.has(k)));
      const nodesRemoved = sortLex([...prevKeys].filter((k) => !nextKeys.has(k)));
      const nodesChanged = sortLex(
        [...prevKeys].filter(
          (k) => nextKeys.has(k) && canonicalizeJsonValue(prevNodes[k]) !== canonicalizeJsonValue(nextNodes[k]),
        ),
      );
      changed.push({
        id,
        changedFields: diffObjectFields(prev, next),
        nodesAdded,
        nodesRemoved,
        nodesChanged,
      });
    }
  }

  return { added, removed, changed };
}

const byId = (item: Record<string, unknown>, i: number) =>
  typeof item.id === 'string' && item.id.length > 0 ? item.id : `[${i}]`;

const byEntityId = (item: Record<string, unknown>, i: number) =>
  typeof item.entityId === 'string' && item.entityId.length > 0 ? item.entityId : `[${i}]`;

const byItemId = (item: Record<string, unknown>, i: number) =>
  typeof item.itemId === 'string' && item.itemId.length > 0 ? item.itemId : `[${i}]`;

const byFactionId = (item: Record<string, unknown>, i: number) =>
  typeof item.factionId === 'string' && item.factionId.length > 0 ? item.factionId : `[${i}]`;

const byConnectionKey = (item: Record<string, unknown>, i: number) => {
  const from = typeof item.fromZoneId === 'string' ? item.fromZoneId : '';
  const to = typeof item.toZoneId === 'string' ? item.toZoneId : '';
  return from || to ? `${from}->${to}` : `[${i}]`;
};

/**
 * Compute a deterministic, ID-keyed structural diff between two `WorldProject` snapshots,
 * paired with their canonical `beforeRevision` and `afterRevision` SHA-256 tokens.
 */
export function diffWorldProjects(before: WorldProject, after: WorldProject): WorldProjectDiff {
  const beforeRevision = computeWorldRevision(before);
  const afterRevision = computeWorldRevision(after);
  const identical = beforeRevision === afterRevision;

  const beforeRec = isPlainObj(before) ? (before as unknown as Record<string, unknown>) : {};
  const afterRec = isPlainObj(after) ? (after as unknown as Record<string, unknown>) : {};

  const metadataChangedFields: string[] = [];
  for (const key of METADATA_KEYS) {
    if (canonicalizeJsonValue(beforeRec[key]) !== canonicalizeJsonValue(afterRec[key])) {
      metadataChangedFields.push(key);
    }
  }

  const beforeMapObj = isPlainObj(beforeRec.map) ? beforeRec.map : {};
  const afterMapObj = isPlainObj(afterRec.map) ? afterRec.map : {};
  const mapChangedFields = diffObjectFields(beforeMapObj, afterMapObj);

  const singletonChanges = {
    playerTemplate: canonicalizeJsonValue(beforeRec.playerTemplate) !== canonicalizeJsonValue(afterRec.playerTemplate),
    buildCatalog: canonicalizeJsonValue(beforeRec.buildCatalog) !== canonicalizeJsonValue(afterRec.buildCatalog),
    presentation: canonicalizeJsonValue(beforeRec.presentation) !== canonicalizeJsonValue(afterRec.presentation),
  };

  const collections: WorldProjectDiffCollections = {
    zones: diffCollection(before.zones, after.zones, byId),
    districts: diffCollection(before.districts, after.districts, byId),
    connections: diffCollection(before.connections, after.connections, byConnectionKey),
    entityPlacements: diffCollection(before.entityPlacements, after.entityPlacements, byEntityId),
    itemPlacements: diffCollection(before.itemPlacements, after.itemPlacements, byItemId),
    spawnPoints: diffCollection(before.spawnPoints, after.spawnPoints, byId),
    landmarks: diffCollection(before.landmarks, after.landmarks, byId),
    dialogues: diffDialogues(before.dialogues, after.dialogues),
    encounterAnchors: diffCollection(before.encounterAnchors, after.encounterAnchors, byId),
    assets: diffCollection(before.assets, after.assets, byId),
    assetPacks: diffCollection(before.assetPacks, after.assetPacks, byId),
    factionPresences: diffCollection(before.factionPresences, after.factionPresences, byFactionId),
    pressureHotspots: diffCollection(before.pressureHotspots, after.pressureHotspots, byId),
    progressionTrees: diffCollection(before.progressionTrees, after.progressionTrees, byId),
    craftingStations: diffCollection(before.craftingStations, after.craftingStations, byId),
    marketNodes: diffCollection(before.marketNodes, after.marketNodes, byId),
    tilesets: diffCollection(before.tilesets, after.tilesets, byId),
    tileLayers: diffCollection(before.tileLayers, after.tileLayers, byId),
    props: diffCollection(before.props, after.props, byId),
    propPlacements: diffCollection(before.propPlacements, after.propPlacements, byId),
    ambientLayers: diffCollection(before.ambientLayers, after.ambientLayers, byId),
    buildings: diffCollection(before.buildings, after.buildings, byId),
    hubs: diffCollection(before.hubs, after.hubs, byId),
    strongholds: diffCollection(before.strongholds, after.strongholds, byId),
    strata: diffCollection(before.strata, after.strata, byId),
    stratumLinks: diffCollection(before.stratumLinks, after.stratumLinks, byId),
    hazardDefinitions: diffCollection(before.hazardDefinitions, after.hazardDefinitions, byId),
    lootTables: diffCollection(before.lootTables, after.lootTables, byId),
    transitions: diffCollection(before.transitions, after.transitions, byId),
  };

  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const diff of Object.values(collections)) {
    added += diff.added.length;
    removed += diff.removed.length;
    changed += diff.changed.length;
  }

  const singletonCount =
    (singletonChanges.playerTemplate ? 1 : 0) +
    (singletonChanges.buildCatalog ? 1 : 0) +
    (singletonChanges.presentation ? 1 : 0);

  const totalChanges =
    added + removed + changed + metadataChangedFields.length + mapChangedFields.length + singletonCount;

  return {
    beforeRevision,
    afterRevision,
    identical,
    summary: { added, removed, changed, totalChanges },
    metadataChangedFields,
    mapChangedFields,
    singletonChanges,
    collections,
  };
}
