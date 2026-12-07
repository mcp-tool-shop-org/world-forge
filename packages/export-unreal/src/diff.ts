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

export interface PackDiff {
  prevDir: string;
  newDir: string;
  zones: CategoryDiff;
  districts: CategoryDiff;
  actors: CategoryDiff;
  parallax: CategoryDiff;
  transitions: CategoryDiff;
  spawns: CategoryDiff;
  formatVersion: { prev: string; next: string; changed: boolean };
  formatCompatibility: FormatCompatibility;
  signature: { prev: boolean; next: boolean; changed: boolean };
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

async function readDirSafe(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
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
      } catch {
        // Unreadable file → skip; ids not in both sides will show as added/removed.
      }
    }
  } catch {
    // Missing directory → empty map; the category diff will report the shape.
  }
  return out;
}

/**
 * Stable stringify with sorted keys at every depth. Used for change-detection
 * only; not a canonical form suitable for signing (that lives in signing.ts).
 */
function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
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
    if (!prevIds.has(id)) added.push(id);
    else if (prev[id] !== next[id]) changed.push(id);
  }
  for (const id of prevIds) {
    if (!nextIds.has(id)) removed.push(id);
  }
  added.sort();
  removed.sort();
  changed.sort();
  return { added, removed, changed };
}

async function collectActors(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const manifest = await readJson<{ All?: unknown[] } | null>(
      join(dir, 'actors', 'manifest.json'),
    );
    if (manifest && typeof manifest === 'object' && Array.isArray(manifest.All)) {
      for (const actor of manifest.All) {
        if (actor !== null && typeof actor === 'object' && typeof (actor as { ActorId?: unknown }).ActorId === 'string') {
          out[(actor as { ActorId: string }).ActorId] = canonicalStringify(actor);
        }
      }
    }
  } catch {
    // Missing actors/manifest.json → no actor diff entries.
  }
  return out;
}

async function collectParallax(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const manifest = await readJson<{ Actors?: unknown[] } | null>(
      join(dir, 'actors', 'parallax-manifest.json'),
    );
    if (manifest && typeof manifest === 'object' && Array.isArray(manifest.Actors)) {
      for (const actor of manifest.Actors) {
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
    }
  } catch {
    // Missing actors/parallax-manifest.json → no parallax diff entries.
  }
  return out;
}

async function collectTransitions(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const list = await readJson<unknown[]>(
      join(dir, 'actors', 'transitions.json'),
    );
    if (Array.isArray(list)) {
      for (const t of list) {
        if (t !== null && typeof t === 'object' && typeof (t as { Id?: unknown }).Id === 'string') {
          out[(t as { Id: string }).Id] = canonicalStringify(t);
        }
      }
    }
  } catch {
    // Missing actors/transitions.json → no transition diff entries.
  }
  return out;
}

async function collectSpawns(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const list = await readJson<unknown[]>(
      join(dir, 'actors', 'spawns.json'),
    );
    if (Array.isArray(list)) {
      for (const s of list) {
        if (s !== null && typeof s === 'object' && typeof (s as { Id?: unknown }).Id === 'string') {
          out[(s as { Id: string }).Id] = canonicalStringify(s);
        }
      }
    }
  } catch {
    // Missing actors/spawns.json (pre-1.3 pack) → no spawn diff entries.
  }
  return out;
}

function collectIdArray(items: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    if (item !== null && typeof item === 'object' && typeof (item as { Id?: unknown }).Id === 'string') {
      out[(item as { Id: string }).Id] = canonicalStringify(item);
    }
  }
  return out;
}

function collectActorsFromPack(pack: UnrealContentPack): Record<string, string> {
  const out: Record<string, string> = {};
  const list = pack.Actors && typeof pack.Actors === 'object' ? pack.Actors.All : undefined;
  if (!Array.isArray(list)) return out;
  for (const actor of list) {
    if (actor !== null && typeof actor === 'object' && typeof (actor as { ActorId?: unknown }).ActorId === 'string') {
      out[(actor as { ActorId: string }).ActorId] = canonicalStringify(actor);
    }
  }
  return out;
}

function collectParallaxFromPack(pack: UnrealContentPack): Record<string, string> {
  const out: Record<string, string> = {};
  const list = pack.Parallax && typeof pack.Parallax === 'object' ? pack.Parallax.Actors : undefined;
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

  return {
    prevDir,
    newDir,
    zones: categoryDiff(collectIdArray(prevPack.Zones), collectIdArray(nextPack.Zones)),
    districts: categoryDiff(collectIdArray(prevPack.Districts), collectIdArray(nextPack.Districts)),
    actors: categoryDiff(collectActorsFromPack(prevPack), collectActorsFromPack(nextPack)),
    parallax: categoryDiff(collectParallaxFromPack(prevPack), collectParallaxFromPack(nextPack)),
    transitions: categoryDiff(collectIdArray(prevPack.Transitions), collectIdArray(nextPack.Transitions)),
    spawns: categoryDiff(collectIdArray(prevPack.Spawns), collectIdArray(nextPack.Spawns)),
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

  const [prevZones, nextZones] = await Promise.all([
    readDirSafe(join(prevDir, 'zones')),
    readDirSafe(join(newDir, 'zones')),
  ]);
  const [prevDistricts, nextDistricts] = await Promise.all([
    readDirSafe(join(prevDir, 'districts')),
    readDirSafe(join(newDir, 'districts')),
  ]);
  const [prevActors, nextActors] = await Promise.all([
    collectActors(prevDir),
    collectActors(newDir),
  ]);
  const [prevParallax, nextParallax] = await Promise.all([
    collectParallax(prevDir),
    collectParallax(newDir),
  ]);
  const [prevTransitions, nextTransitions] = await Promise.all([
    collectTransitions(prevDir),
    collectTransitions(newDir),
  ]);
  const [prevSpawns, nextSpawns] = await Promise.all([
    collectSpawns(prevDir),
    collectSpawns(newDir),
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
    formatVersion: { prev: prevFmt, next: nextFmt, changed: prevFmt !== nextFmt },
    formatCompatibility,
    signature: { prev: prevSigned, next: nextSigned, changed: prevSigned !== nextSigned },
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
    `${label.padEnd(12)} ${cat.added.length} added, ${cat.removed.length} removed, ${cat.changed.length} changed`;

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

  return lines.join('\n');
}

function detailLines(cat: CategoryDiff): string[] {
  const out: string[] = [];
  for (const id of cat.added) out.push(`  + ${id}`);
  for (const id of cat.removed) out.push(`  - ${id}`);
  for (const id of cat.changed) out.push(`  ~ ${id}`);
  return out;
}
