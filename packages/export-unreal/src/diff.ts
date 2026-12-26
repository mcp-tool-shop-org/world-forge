/**
 * diff.ts — UE-FT-005 pack-to-pack structural diff.
 *
 * Compares two on-disk Unreal pack directories by id set per category. Output
 * is the shape a reviewer wants at a glance: "N added, M removed, K changed",
 * optionally with the id lists. Pure over readdir + JSON — caller prints.
 *
 * A zone/district/actor is "changed" when it appears in both packs but its
 * JSON content (sorted-key canonical form) differs. Ids that appear in only
 * one side are "added" or "removed".
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { UNREAL_PACK_FORMAT_VERSION, type UnrealContentPack, type UnrealPackMeta } from './export.js';
import { compareSemVer, parseSemVer, migrateUnrealPack, isMigrationError } from './migrations.js';

export interface CategoryDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

export interface FormatCompatibility {
  compatible: boolean;
  sameMajor: boolean;
  relation: 'identical' | 'upgrade' | 'downgrade' | 'major-mismatch' | 'malformed';
  prevSupported: boolean;
  nextSupported: boolean;
  migrationSteps?: Array<{ from: string; to: string }>;
  warning?: string;
}

export interface StrataDiff {
  strata: CategoryDiff;
  links: CategoryDiff;
}

export interface WorldPartitionDiff {
  changed: boolean;
  changedFields: string[];
}

export interface PackDiff {
  prevDir: string;
  newDir: string;
  zones: CategoryDiff;
  districts: CategoryDiff;
  actors: CategoryDiff;
  parallax: CategoryDiff;
  transitions: CategoryDiff;
  spawns: CategoryDiff;
  connections: CategoryDiff;
  strata: StrataDiff;
  tiles: CategoryDiff;
  props: CategoryDiff;
  hazards: CategoryDiff;
  worldPartition: WorldPartitionDiff;
  formatVersion: { prev: string; next: string; changed: boolean };
  formatCompatibility: FormatCompatibility;
  signature: { prev: boolean; next: boolean; changed: boolean };
  warnings?: string[];
}

export interface DiffError {
  error: string;
  hint?: string;
}

function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

async function readJson<T>(path: string): Promise<T> {
  const raw = await readFile(path, 'utf-8');
  return JSON.parse(stripUtf8Bom(raw)) as T;
}

function nullProtoRecord(): Record<string, string> {
  return Object.create(null) as Record<string, string>;
}

function isEnoent(err: unknown): boolean {
  return err !== null && typeof err === 'object' && (err as NodeJS.ErrnoException).code === 'ENOENT';
}

function recordReadWarning(warnings: string[], side: string, relPath: string, err: unknown): void {
  if (isEnoent(err)) return;
  const message = err instanceof Error ? err.message : String(err);
  warnings.push(`${side}: failed to read ${relPath}: ${message}`);
}

async function readDirSafe(
  dir: string,
  side: string,
  category: string,
  warnings: string[],
): Promise<Record<string, string>> {
  const out = nullProtoRecord();
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const full = join(dir, entry.name);
      try {
        const raw = await readFile(full, 'utf-8');
        const parsed = JSON.parse(stripUtf8Bom(raw)) as { Id?: string } | null;
        const id =
          parsed !== null && typeof parsed === 'object' && typeof parsed.Id === 'string'
            ? parsed.Id
            : entry.name.replace(/\.json$/, '');
        // Canonicalize for change-detection: sorted-key JSON.
        out[id] = canonicalStringify(parsed);
      } catch (err) {
        // Distinguish ENOENT (raced deletion) from corrupt JSON/read failures.
        recordReadWarning(warnings, side, `${category}/${entry.name}`, err);
      }
    }
  } catch (err) {
    // Missing directory is expected on minimal/legacy packs; surface other errors.
    recordReadWarning(warnings, side, category, err);
  }
  return out;
}

/**
 * Stable stringify with sorted keys at every depth. Omits `undefined`-valued
 * object properties to match signing.ts canonicalValue(). Used for
 * change-detection only; not a canonical form suitable for signing.
 */
function canonicalStringify(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalStringify(record[k]))
      .join(',') +
    '}'
  );
}

function categoryDiff(prev: Record<string, string>, next: Record<string, string>): CategoryDiff {
  const prevIds = new Set(Object.keys(prev));
  const nextIds = new Set(Object.keys(next));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const id of nextIds) {
    if (!prevIds.has(id)) {
      added.push(id);
    } else if (
      Object.hasOwn(prev, id) &&
      Object.hasOwn(next, id) &&
      prev[id] !== next[id]
    ) {
      changed.push(id);
    }
  }
  for (const id of prevIds) {
    if (!nextIds.has(id)) removed.push(id);
  }
  added.sort();
  removed.sort();
  changed.sort();
  return { added, removed, changed };
}

function collectActorsFromManifest(manifest: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return out;
  const list = (manifest as { All?: unknown[] }).All;
  if (!Array.isArray(list)) return out;
  for (const actor of list) {
    if (actor !== null && typeof actor === 'object' && typeof (actor as { ActorId?: unknown }).ActorId === 'string') {
      out[(actor as { ActorId: string }).ActorId] = canonicalStringify(actor);
    }
  }
  return out;
}

async function collectActors(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const manifest = await readJson<{ All?: unknown[] } | null>(join(dir, 'actors', 'manifest.json'));
    return collectActorsFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/manifest.json', err);
    return nullProtoRecord();
  }
}

function collectParallaxFromManifest(manifest: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return out;
  const list = (manifest as { Actors?: unknown[] }).Actors;
  if (!Array.isArray(list)) return out;
  for (const actor of list) {
    if (
      actor !== null &&
      typeof actor === 'object' &&
      typeof (actor as { ZoneId?: unknown }).ZoneId === 'string' &&
      typeof (actor as { LayerId?: unknown }).LayerId === 'string'
    ) {
      const rec = actor as { ZoneId: string; LayerId: string };
      out[`${rec.ZoneId}+${rec.LayerId}`] = canonicalStringify(actor);
    }
  }
  return out;
}

async function collectParallax(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const manifest = await readJson<{ Actors?: unknown[] } | null>(join(dir, 'actors', 'parallax-manifest.json'));
    return collectParallaxFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/parallax-manifest.json', err);
    return nullProtoRecord();
  }
}

async function collectTransitions(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const list = await readJson<unknown[]>(join(dir, 'actors', 'transitions.json'));
    return collectIdArray(list);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/transitions.json', err);
    return nullProtoRecord();
  }
}

async function collectSpawns(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const list = await readJson<unknown[]>(join(dir, 'actors', 'spawns.json'));
    return collectIdArray(list);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/spawns.json', err);
    return nullProtoRecord();
  }
}

function collectIdArray(items: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    if (item !== null && typeof item === 'object' && typeof (item as { Id?: unknown }).Id === 'string') {
      out[(item as { Id: string }).Id] = canonicalStringify(item);
    }
  }
  return out;
}

function collectConnectionsFromValue(items: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (!Array.isArray(items)) return out;
  const counts = Object.create(null) as Record<string, number>;
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue;
    const rec = item as { FromZoneId?: unknown; ToZoneId?: unknown; Kind?: unknown };
    const from = typeof rec.FromZoneId === 'string' ? rec.FromZoneId : '';
    const to = typeof rec.ToZoneId === 'string' ? rec.ToZoneId : '';
    const kind = typeof rec.Kind === 'string' ? rec.Kind : '';
    const base = `${from}->${to}:${kind}`;
    const seen = (Object.hasOwn(counts, base) ? counts[base] : 0) + 1;
    counts[base] = seen;
    const key = seen === 1 ? base : `${base}#${seen}`;
    out[key] = canonicalStringify(item);
  }
  return out;
}

async function collectConnections(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const list = await readJson<unknown[]>(join(dir, 'connections.json'));
    return collectConnectionsFromValue(list);
  } catch (err) {
    recordReadWarning(warnings, side, 'connections.json', err);
    return nullProtoRecord();
  }
}

function collectStrataFromManifest(manifest: unknown): {
  strata: Record<string, string>;
  links: Record<string, string>;
} {
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { strata: nullProtoRecord(), links: nullProtoRecord() };
  }
  const rec = manifest as { Strata?: unknown; Links?: unknown };
  return {
    strata: collectIdArray(rec.Strata),
    links: collectIdArray(rec.Links),
  };
}

async function collectStrata(
  dir: string,
  side: string,
  warnings: string[],
): Promise<{ strata: Record<string, string>; links: Record<string, string> }> {
  try {
    const manifest = await readJson<unknown>(join(dir, 'actors', 'strata.json'));
    return collectStrataFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/strata.json', err);
    return { strata: nullProtoRecord(), links: nullProtoRecord() };
  }
}

function collectTilesFromManifest(manifest: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return out;
  const rec = manifest as {
    Layers?: unknown;
    HismClusters?: unknown;
    InstancingHints?: unknown;
    CollisionBoxes?: unknown;
  };
  if (Array.isArray(rec.Layers)) {
    for (const layer of rec.Layers) {
      if (layer !== null && typeof layer === 'object' && typeof (layer as { Id?: unknown }).Id === 'string') {
        out[(layer as { Id: string }).Id] = canonicalStringify(layer);
      }
    }
  }
  if (Array.isArray(rec.HismClusters)) {
    for (const cluster of rec.HismClusters) {
      if (
        cluster !== null &&
        typeof cluster === 'object' &&
        typeof (cluster as { ZoneId?: unknown }).ZoneId === 'string' &&
        typeof (cluster as { TileId?: unknown }).TileId === 'string'
      ) {
        const c = cluster as { ZoneId: string; TileId: string };
        out[`hism:${c.ZoneId}+${c.TileId}`] = canonicalStringify(cluster);
      }
    }
  }
  if (Array.isArray(rec.InstancingHints)) {
    for (const hint of rec.InstancingHints) {
      if (hint !== null && typeof hint === 'object' && typeof (hint as { BatchKey?: unknown }).BatchKey === 'string') {
        out[`hint:${(hint as { BatchKey: string }).BatchKey}`] = canonicalStringify(hint);
      }
    }
  }
  if (Array.isArray(rec.CollisionBoxes) && rec.CollisionBoxes.length > 0) {
    out['collisionBoxes'] = canonicalStringify(rec.CollisionBoxes);
  }
  return out;
}

async function collectTiles(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const manifest = await readJson<unknown>(join(dir, 'actors', 'tiles.json'));
    return collectTilesFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/tiles.json', err);
    return nullProtoRecord();
  }
}

function collectPropsFromManifest(manifest: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return out;
  const rec = manifest as {
    Actors?: unknown;
    InstancingHints?: unknown;
    CollisionBoxes?: unknown;
  };
  if (Array.isArray(rec.Actors)) {
    for (const actor of rec.Actors) {
      if (actor !== null && typeof actor === 'object' && typeof (actor as { Id?: unknown }).Id === 'string') {
        out[(actor as { Id: string }).Id] = canonicalStringify(actor);
      }
    }
  }
  if (Array.isArray(rec.InstancingHints)) {
    for (const hint of rec.InstancingHints) {
      if (hint !== null && typeof hint === 'object' && typeof (hint as { BatchKey?: unknown }).BatchKey === 'string') {
        out[`hint:${(hint as { BatchKey: string }).BatchKey}`] = canonicalStringify(hint);
      }
    }
  }
  if (Array.isArray(rec.CollisionBoxes) && rec.CollisionBoxes.length > 0) {
    out['collisionBoxes'] = canonicalStringify(rec.CollisionBoxes);
  }
  return out;
}

async function collectProps(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const manifest = await readJson<unknown>(join(dir, 'actors', 'props.json'));
    return collectPropsFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/props.json', err);
    return nullProtoRecord();
  }
}

function collectHazardsFromManifest(manifest: unknown): Record<string, string> {
  const out = nullProtoRecord();
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return out;
  const rec = manifest as { Definitions?: unknown; Volumes?: unknown };
  if (Array.isArray(rec.Definitions)) {
    for (const def of rec.Definitions) {
      if (def !== null && typeof def === 'object' && typeof (def as { Id?: unknown }).Id === 'string') {
        out[`def:${(def as { Id: string }).Id}`] = canonicalStringify(def);
      }
    }
  }
  if (Array.isArray(rec.Volumes)) {
    for (const vol of rec.Volumes) {
      if (vol !== null && typeof vol === 'object' && typeof (vol as { Id?: unknown }).Id === 'string') {
        out[`vol:${(vol as { Id: string }).Id}`] = canonicalStringify(vol);
      }
    }
  }
  return out;
}

async function collectHazards(dir: string, side: string, warnings: string[]): Promise<Record<string, string>> {
  try {
    const manifest = await readJson<unknown>(join(dir, 'actors', 'hazards.json'));
    return collectHazardsFromManifest(manifest);
  } catch (err) {
    recordReadWarning(warnings, side, 'actors/hazards.json', err);
    return nullProtoRecord();
  }
}

async function collectWorldPartition(dir: string, side: string, warnings: string[]): Promise<unknown> {
  try {
    return await readJson<unknown>(join(dir, 'world-partition.json'));
  } catch (err) {
    recordReadWarning(warnings, side, 'world-partition.json', err);
    return null;
  }
}

function diffWorldPartition(prev: unknown, next: unknown): WorldPartitionDiff {
  const prevObj = prev !== null && typeof prev === 'object' && !Array.isArray(prev)
    ? (prev as Record<string, unknown>)
    : null;
  const nextObj = next !== null && typeof next === 'object' && !Array.isArray(next)
    ? (next as Record<string, unknown>)
    : null;
  if (!prevObj && !nextObj) return { changed: false, changedFields: [] };
  if (!prevObj || !nextObj) {
    const present = prevObj ?? nextObj!;
    const fields = Object.keys(present)
      .filter((k) => present[k] !== undefined)
      .sort();
    return { changed: true, changedFields: fields };
  }
  const keys = new Set<string>([
    ...Object.keys(prevObj).filter((k) => prevObj[k] !== undefined),
    ...Object.keys(nextObj).filter((k) => nextObj[k] !== undefined),
  ]);
  const changedFields: string[] = [];
  for (const key of keys) {
    const pv = Object.hasOwn(prevObj, key) ? prevObj[key] : undefined;
    const nv = Object.hasOwn(nextObj, key) ? nextObj[key] : undefined;
    if (canonicalStringify(pv) !== canonicalStringify(nv)) {
      changedFields.push(key);
    }
  }
  changedFields.sort();
  return { changed: changedFields.length > 0, changedFields };
}

function collectActorsFromPack(pack: UnrealContentPack): Record<string, string> {
  return collectActorsFromManifest(pack.Actors);
}

function collectParallaxFromPack(pack: UnrealContentPack): Record<string, string> {
  return collectParallaxFromManifest(pack.Parallax);
}

/**
 * Pure in-memory structural diff between two UnrealContentPack JSON objects.
 * Performs zero filesystem I/O.
 */
export function diffPackObjects(
  prevPack: UnrealContentPack,
  nextPack: UnrealContentPack,
  labels?: { prevLabel?: string; nextLabel?: string },
): PackDiff | DiffError {
  if (!prevPack || typeof prevPack !== 'object' || Array.isArray(prevPack)) {
    return {
      error: 'Previous Unreal pack must be a JSON object.',
      hint: 'Pass an UnrealContentPack object containing Meta, Zones, Districts, and Actors.',
    };
  }
  if (!nextPack || typeof nextPack !== 'object' || Array.isArray(nextPack)) {
    return {
      error: 'Next Unreal pack must be a JSON object.',
      hint: 'Pass an UnrealContentPack object containing Meta, Zones, Districts, and Actors.',
    };
  }
  const prevMeta = prevPack.Meta;
  const nextMeta = nextPack.Meta;
  if (!prevMeta || typeof prevMeta !== 'object' || Array.isArray(prevMeta)) {
    return {
      error: 'Previous Unreal pack is missing a valid Meta object.',
      hint: 'Re-export the previous pack or verify Meta.FormatVersion is present.',
    };
  }
  if (!nextMeta || typeof nextMeta !== 'object' || Array.isArray(nextMeta)) {
    return {
      error: 'Next Unreal pack is missing a valid Meta object.',
      hint: 'Re-export the next pack or verify Meta.FormatVersion is present.',
    };
  }

  const prevFmt = prevMeta.FormatVersion;
  const nextFmt = nextMeta.FormatVersion;
  const prevSigned = !!prevMeta.Signature;
  const nextSigned = !!nextMeta.Signature;
  const formatCompatibility = evaluateFormatCompatibility(prevMeta, nextMeta);

  const prevDir =
    labels?.prevLabel ??
    (typeof prevMeta.Id === 'string' && prevMeta.Id.length > 0 ? `pack:${prevMeta.Id}` : '<in-memory:prev>');
  const newDir =
    labels?.nextLabel ??
    (typeof nextMeta.Id === 'string' && nextMeta.Id.length > 0 ? `pack:${nextMeta.Id}` : '<in-memory:next>');

  const prevStrata = collectStrataFromManifest(prevPack.Strata);
  const nextStrata = collectStrataFromManifest(nextPack.Strata);

  return {
    prevDir,
    newDir,
    zones: categoryDiff(collectIdArray(prevPack.Zones), collectIdArray(nextPack.Zones)),
    districts: categoryDiff(collectIdArray(prevPack.Districts), collectIdArray(nextPack.Districts)),
    actors: categoryDiff(collectActorsFromPack(prevPack), collectActorsFromPack(nextPack)),
    parallax: categoryDiff(collectParallaxFromPack(prevPack), collectParallaxFromPack(nextPack)),
    transitions: categoryDiff(collectIdArray(prevPack.Transitions), collectIdArray(nextPack.Transitions)),
    spawns: categoryDiff(collectIdArray(prevPack.Spawns), collectIdArray(nextPack.Spawns)),
    connections: categoryDiff(
      collectConnectionsFromValue(prevPack.Connections),
      collectConnectionsFromValue(nextPack.Connections),
    ),
    strata: {
      strata: categoryDiff(prevStrata.strata, nextStrata.strata),
      links: categoryDiff(prevStrata.links, nextStrata.links),
    },
    tiles: categoryDiff(collectTilesFromManifest(prevPack.Tiles), collectTilesFromManifest(nextPack.Tiles)),
    props: categoryDiff(collectPropsFromManifest(prevPack.Props), collectPropsFromManifest(nextPack.Props)),
    hazards: categoryDiff(collectHazardsFromManifest(prevPack.Hazards), collectHazardsFromManifest(nextPack.Hazards)),
    worldPartition: diffWorldPartition(prevPack.WorldPartition, nextPack.WorldPartition),
    formatVersion: { prev: prevFmt, next: nextFmt, changed: prevFmt !== nextFmt },
    formatCompatibility,
    signature: { prev: prevSigned, next: nextSigned, changed: prevSigned !== nextSigned },
  };
}

/** Compute a structural diff between two pack directories or two in-memory UnrealContentPack objects. */
export async function diffPacks(prevDir: string, newDir: string): Promise<PackDiff | DiffError>;
export async function diffPacks(
  prevPack: UnrealContentPack,
  nextPack: UnrealContentPack,
  labels?: { prevLabel?: string; nextLabel?: string },
): Promise<PackDiff | DiffError>;
export async function diffPacks(
  prev: string | UnrealContentPack,
  next: string | UnrealContentPack,
  labels?: { prevLabel?: string; nextLabel?: string },
): Promise<PackDiff | DiffError> {
  if (typeof prev !== 'string' || typeof next !== 'string') {
    if (typeof prev === 'string' || typeof next === 'string') {
      return {
        error: 'diffPacks requires both arguments to be directory paths or both to be UnrealContentPack objects.',
      };
    }
    return diffPackObjects(prev, next, labels);
  }
  const prevDir = prev;
  const newDir = next;
  let prevMeta: UnrealPackMeta;
  let nextMeta: UnrealPackMeta;
  try {
    prevMeta = await readJson<UnrealPackMeta>(join(prevDir, 'pack.json'));
  } catch (err) {
    return {
      error: `Cannot read pack.json at ${prevDir}: ${err instanceof Error ? err.message : String(err)}`,
      hint: `Check that ${prevDir} is a pack directory (contains pack.json).`,
    };
  }
  if (!prevMeta || typeof prevMeta !== 'object' || Array.isArray(prevMeta)) {
    return {
      error: `pack.json at ${prevDir} is not a JSON object — is this a world-forge Unreal pack?`,
      hint: `Re-export ${prevDir} from the editor or CLI to regenerate a well-formed pack.`,
    };
  }
  try {
    nextMeta = await readJson<UnrealPackMeta>(join(newDir, 'pack.json'));
  } catch (err) {
    return {
      error: `Cannot read pack.json at ${newDir}: ${err instanceof Error ? err.message : String(err)}`,
      hint: `Check that ${newDir} is a pack directory (contains pack.json).`,
    };
  }
  if (!nextMeta || typeof nextMeta !== 'object' || Array.isArray(nextMeta)) {
    return {
      error: `pack.json at ${newDir} is not a JSON object — is this a world-forge Unreal pack?`,
      hint: `Re-export ${newDir} from the editor or CLI to regenerate a well-formed pack.`,
    };
  }

  const warnings: string[] = [];
  const [prevZones, nextZones] = await Promise.all([
    readDirSafe(join(prevDir, 'zones'), 'prev', 'zones', warnings),
    readDirSafe(join(newDir, 'zones'), 'next', 'zones', warnings),
  ]);
  const [prevDistricts, nextDistricts] = await Promise.all([
    readDirSafe(join(prevDir, 'districts'), 'prev', 'districts', warnings),
    readDirSafe(join(newDir, 'districts'), 'next', 'districts', warnings),
  ]);
  const [prevActors, nextActors] = await Promise.all([
    collectActors(prevDir, 'prev', warnings),
    collectActors(newDir, 'next', warnings),
  ]);
  const [prevParallax, nextParallax] = await Promise.all([
    collectParallax(prevDir, 'prev', warnings),
    collectParallax(newDir, 'next', warnings),
  ]);
  const [prevTransitions, nextTransitions] = await Promise.all([
    collectTransitions(prevDir, 'prev', warnings),
    collectTransitions(newDir, 'next', warnings),
  ]);
  const [prevSpawns, nextSpawns] = await Promise.all([
    collectSpawns(prevDir, 'prev', warnings),
    collectSpawns(newDir, 'next', warnings),
  ]);
  const [prevConnections, nextConnections] = await Promise.all([
    collectConnections(prevDir, 'prev', warnings),
    collectConnections(newDir, 'next', warnings),
  ]);
  const [prevStrata, nextStrata] = await Promise.all([
    collectStrata(prevDir, 'prev', warnings),
    collectStrata(newDir, 'next', warnings),
  ]);
  const [prevTiles, nextTiles] = await Promise.all([
    collectTiles(prevDir, 'prev', warnings),
    collectTiles(newDir, 'next', warnings),
  ]);
  const [prevProps, nextProps] = await Promise.all([
    collectProps(prevDir, 'prev', warnings),
    collectProps(newDir, 'next', warnings),
  ]);
  const [prevHazards, nextHazards] = await Promise.all([
    collectHazards(prevDir, 'prev', warnings),
    collectHazards(newDir, 'next', warnings),
  ]);
  const [prevWorldPartition, nextWorldPartition] = await Promise.all([
    collectWorldPartition(prevDir, 'prev', warnings),
    collectWorldPartition(newDir, 'next', warnings),
  ]);

  const prevFmt = prevMeta.FormatVersion;
  const nextFmt = nextMeta.FormatVersion;
  const prevSigned = !!prevMeta.Signature;
  const nextSigned = !!nextMeta.Signature;
  const formatCompatibility = evaluateFormatCompatibility(prevMeta, nextMeta);

  return {
    prevDir,
    newDir,
    zones: categoryDiff(prevZones, nextZones),
    districts: categoryDiff(prevDistricts, nextDistricts),
    actors: categoryDiff(prevActors, nextActors),
    parallax: categoryDiff(prevParallax, nextParallax),
    transitions: categoryDiff(prevTransitions, nextTransitions),
    spawns: categoryDiff(prevSpawns, nextSpawns),
    connections: categoryDiff(prevConnections, nextConnections),
    strata: {
      strata: categoryDiff(prevStrata.strata, nextStrata.strata),
      links: categoryDiff(prevStrata.links, nextStrata.links),
    },
    tiles: categoryDiff(prevTiles, nextTiles),
    props: categoryDiff(prevProps, nextProps),
    hazards: categoryDiff(prevHazards, nextHazards),
    worldPartition: diffWorldPartition(prevWorldPartition, nextWorldPartition),
    formatVersion: { prev: prevFmt, next: nextFmt, changed: prevFmt !== nextFmt },
    formatCompatibility,
    signature: { prev: prevSigned, next: nextSigned, changed: prevSigned !== nextSigned },
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

function minimalEnvelopeForDiff(meta: UnrealPackMeta): UnrealContentPack {
  return {
    Meta: meta,
    Zones: [],
    Districts: [],
    Actors: { ByZone: {}, All: [], Dropped: [], Incomplete: false },
    Connections: [],
    WorldPartition: {
      CellSizeCm: 12800,
      CellsX: 1,
      CellsY: 1,
      ExtentCm: { WidthCm: 100, DepthCm: 100 },
      SourceMode: 'dungeon',
      TileSizeCm: meta.TileSizeCm ?? 100,
    },
    Parallax: { Actors: [] },
    Transitions: [],
    Strata: { Strata: [], Links: [] },
    Tiles: { Layers: [], CollisionBoxes: [], HismClusters: [] },
    Props: { Actors: [], CollisionBoxes: [] },
    Hazards: { Volumes: [], Definitions: [] },
    Spawns: [],
  };
}

function evaluateFormatCompatibility(prevMeta: UnrealPackMeta, nextMeta: UnrealPackMeta): FormatCompatibility {
  const prevFmt = prevMeta.FormatVersion;
  const nextFmt = nextMeta.FormatVersion;
  const prevSem = parseSemVer(prevFmt);
  const nextSem = parseSemVer(nextFmt);

  const prevCheck = migrateUnrealPack(minimalEnvelopeForDiff(prevMeta), UNREAL_PACK_FORMAT_VERSION);
  const nextCheck = migrateUnrealPack(minimalEnvelopeForDiff(nextMeta), UNREAL_PACK_FORMAT_VERSION);
  const prevSupported = !isMigrationError(prevCheck);
  const nextSupported = !isMigrationError(nextCheck);

  if (!prevSem || !nextSem) {
    return {
      compatible: false,
      sameMajor: false,
      relation: 'malformed',
      prevSupported,
      nextSupported,
      warning: `Malformed FormatVersion detected (prev="${String(prevFmt)}", next="${String(nextFmt)}").`,
    };
  }

  const cmp = compareSemVer(prevSem, nextSem);
  if (!cmp.sameMajor) {
    return {
      compatible: false,
      sameMajor: false,
      relation: 'major-mismatch',
      prevSupported,
      nextSupported,
      warning: `Incompatible major FormatVersion change: ${prevFmt} -> ${nextFmt} (cross-major packs cannot be compared or migrated safely).`,
    };
  }

  const unsupportedNotes: string[] = [];
  if (!prevSupported) unsupportedNotes.push(`prev ${prevFmt} is an unsupported major`);
  if (!nextSupported) unsupportedNotes.push(`next ${nextFmt} is an unsupported major`);

  if (cmp.cmp === 0) {
    return {
      compatible: prevSupported && nextSupported,
      sameMajor: true,
      relation: 'identical',
      prevSupported,
      nextSupported,
      ...(unsupportedNotes.length > 0
        ? { warning: `Unsupported major FormatVersion (${unsupportedNotes.join('; ')}; loader supports ${UNREAL_PACK_FORMAT_VERSION}).` }
        : {}),
    };
  }

  if (cmp.cmp < 0) {
    const crossMig = migrateUnrealPack(minimalEnvelopeForDiff(prevMeta), nextFmt);
    const migrationSteps = !isMigrationError(crossMig) ? crossMig.appliedSteps : undefined;
    return {
      compatible: prevSupported && nextSupported,
      sameMajor: true,
      relation: 'upgrade',
      prevSupported,
      nextSupported,
      ...(migrationSteps && migrationSteps.length > 0 ? { migrationSteps } : {}),
      ...(unsupportedNotes.length > 0
        ? { warning: `Unsupported major FormatVersion (${unsupportedNotes.join('; ')}; loader supports ${UNREAL_PACK_FORMAT_VERSION}).` }
        : {}),
    };
  }

  return {
    compatible: prevSupported && nextSupported,
    sameMajor: true,
    relation: 'downgrade',
    prevSupported,
    nextSupported,
    warning:
      unsupportedNotes.length > 0
        ? `Incompatible FormatVersion downgrade ${prevFmt} -> ${nextFmt} (${unsupportedNotes.join('; ')}).`
        : `FormatVersion downgraded from ${prevFmt} to ${nextFmt} — newer fields may be absent in target pack.`,
  };
}

/** Format a diff for stdout. `detailed` includes the id lists under each line. */
export function formatDiff(diff: PackDiff, detailed = false): string {
  const lines: string[] = [];
  const categoryLine = (label: string, cat: CategoryDiff): string =>
    `${label.padEnd(14)} ${cat.added.length} added, ${cat.removed.length} removed, ${cat.changed.length} changed`;

  lines.push(`Diff: ${diff.prevDir} -> ${diff.newDir}`);
  lines.push(categoryLine('Zones:', diff.zones));
  if (detailed) lines.push(...detailLines(diff.zones));
  lines.push(categoryLine('Districts:', diff.districts));
  if (detailed) lines.push(...detailLines(diff.districts));
  lines.push(categoryLine('Actors:', diff.actors));
  if (detailed) lines.push(...detailLines(diff.actors));
  lines.push(categoryLine('Parallax:', diff.parallax));
  if (detailed) lines.push(...detailLines(diff.parallax));
  lines.push(categoryLine('Transitions:', diff.transitions));
  if (detailed) lines.push(...detailLines(diff.transitions));
  lines.push(categoryLine('Spawns:', diff.spawns));
  if (detailed) lines.push(...detailLines(diff.spawns));
  lines.push(categoryLine('Connections:', diff.connections));
  if (detailed) lines.push(...detailLines(diff.connections));
  lines.push(categoryLine('Strata:', diff.strata.strata));
  if (detailed) lines.push(...detailLines(diff.strata.strata));
  lines.push(categoryLine('StratumLinks:', diff.strata.links));
  if (detailed) lines.push(...detailLines(diff.strata.links));
  lines.push(categoryLine('Tiles:', diff.tiles));
  if (detailed) lines.push(...detailLines(diff.tiles));
  lines.push(categoryLine('Props:', diff.props));
  if (detailed) lines.push(...detailLines(diff.props));
  lines.push(categoryLine('Hazards:', diff.hazards));
  if (detailed) lines.push(...detailLines(diff.hazards));
  if (diff.worldPartition.changed) {
    lines.push(`WorldPartition: changed (${diff.worldPartition.changedFields.join(', ')})`);
    if (detailed) {
      for (const field of diff.worldPartition.changedFields) {
        lines.push(`  ~ ${field}`);
      }
    }
  } else {
    lines.push('WorldPartition: unchanged');
  }

  if (diff.formatVersion.changed) {
    lines.push(`FormatVersion: ${diff.formatVersion.prev} -> ${diff.formatVersion.next}`);
  } else {
    lines.push(`FormatVersion: ${diff.formatVersion.next} (unchanged)`);
  }
  if (diff.formatCompatibility.migrationSteps && diff.formatCompatibility.migrationSteps.length > 0) {
    const chain = [
      diff.formatCompatibility.migrationSteps[0].from,
      ...diff.formatCompatibility.migrationSteps.map((s) => s.to),
    ].join(' -> ');
    lines.push(`FormatMigration: ${chain}`);
  }
  if (diff.formatCompatibility.warning) {
    lines.push(`FormatWarning: ${diff.formatCompatibility.warning}`);
  }

  if (diff.signature.changed) {
    const verb = diff.signature.next ? 'added' : 'removed';
    lines.push(`Signature: ${verb}`);
  } else if (diff.signature.next) {
    lines.push(`Signature: present (unchanged)`);
  }

  if (diff.warnings && diff.warnings.length > 0) {
    lines.push(`Warnings: ${diff.warnings.length}`);
    for (const warning of diff.warnings) {
      lines.push(`  ! ${warning}`);
    }
  }

  return lines.join('\n');
}

function detailLines(cat: CategoryDiff): string[] {
  const out: string[] = [];
  for (const id of cat.added) out.push(`  + ${id}`);
  for (const id of cat.removed) out.push(`  - ${id}`);
  for (const id of cat.changed) out.push(`  ~ ${id}`);
  return out;
}
