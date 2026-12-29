// convert-pack.ts — WorldProject metadata → engine GameManifest + PackMetadata

import {
  VALID_GENRES as SCHEMA_GENRES,
  VALID_TONES as SCHEMA_TONES,
  VALID_DIFFICULTIES as SCHEMA_DIFFICULTIES,
  GENRE_ALIASES,
  DIFFICULTY_ALIASES,
  type WorldProject,
} from '@world-forge/schema';
import type { GameManifest } from '@ai-rpg-engine/core';
import type { PackMetadata, PackGenre, PackDifficulty, PackTone } from '@ai-rpg-engine/pack-registry';
import type { FidelityEntry } from './fidelity.js';
import { safeLookup } from './safe-lookup.js';

// F-1fbf61d2: schema owns the flavor lists. map-drift.test.ts still imports
// VALID_GENRES from the engine and asserts identity overlap with this table.
const VALID_GENRES = SCHEMA_GENRES as readonly PackGenre[];
const VALID_TONES = SCHEMA_TONES as readonly PackTone[];
const VALID_DIFFICULTIES = SCHEMA_DIFFICULTIES as readonly PackDifficulty[];

/**
 * F-0fdda22c: identity targets are DERIVED from the schema/engine VALID_GENRES so
 * a newly added engine genre (mercantile / pursuit at 3.x, and whatever 4.x
 * adds) cannot sit unmapped and silently fall back to 'fantasy'. Editor-side
 * aliases (detective→mystery, zombie→post-apocalyptic) overlay the identity
 * table; they are not VALID_GENRES members.
 */
/** @internal Exported for drift-guard tests only (AIR-A-005/006). */
export const GENRE_MAP: Record<string, PackGenre> = {
  ...(Object.fromEntries(VALID_GENRES.map((g) => [g, g])) as Record<string, PackGenre>),
  ...(GENRE_ALIASES as Record<string, PackGenre>),
};

/** @internal Exported for drift-guard tests only (AIR-A-005/006). */
export const TONE_MAP: Record<string, PackTone> = {
  ...(Object.fromEntries(VALID_TONES.map((t) => [t, t])) as Record<string, PackTone>),
};

/** @internal Exported for drift-guard tests only (AIR-A-005/006). */
export const DIFFICULTY_MAP: Record<string, PackDifficulty> = {
  ...(Object.fromEntries(VALID_DIFFICULTIES.map((d) => [d, d])) as Record<string, PackDifficulty>),
  ...(DIFFICULTY_ALIASES as Record<string, PackDifficulty>),
};

// EB-011 said "DEFAULT_MODULES must stay in sync with the engine module
// registry. When the engine adds or removes core modules, update this list to
// match." A comment asking a human to remember is not a synchronisation
// mechanism, and C0 measured what it cost: NINE of the eighteen ids below did
// not exist in the engine, and rode along in every manifest this exporter ever
// wrote, because manifest validation checked that `modules` was an array of
// strings and never resolved an id (ai-rpg-engine/docs/c0-alignment/REPORT.md §5).
//
// C1/P2 repairs the list and replaces the comment with a TEST
// (`c1-manifest-truth.test.ts`) that resolves every id against the engine.
//
// The repair, itemised:
//   - six phantoms DROPPED — faction-core, leverage-core, pressure-core,
//     relationship-core, arc-core, endgame-core. None exists under any name;
//     `pressure` in particular has no module id at all (pressure-system.ts
//     registers none).
//   - three NEAR-MISSES remapped to their real counterparts:
//       movement-core → traversal-core
//       npc-ai-core   → cognition-core
//       rumor-core    → rumor-propagation
//     These are why the old list read plausible: each named a real capability
//     under a name the engine does not use.
//   - nine were already correct and are unchanged.
/**
 * Core modules registered by `bootContentPack` in `@ai-rpg-engine/modules/host`
 * (and by shipped starters).
 *
 * `equipment-core` lives in `@ai-rpg-engine/equipment` (outside
 * `@ai-rpg-engine/modules`'s minimal install boundary) and is emitted in
 * `manifest.optionalModules` when the project defines items (`15766e51`), so
 * exported worlds boot cleanly on bare `bootContentPack` and automatically
 * activate `equip`/`unequip` when a host passes `createEquipmentModuleRegistry`.
 *
 * @internal Exported for drift-guard tests only (AIR-A-005/006, C1-MANIFEST-1).
 */
export const DEFAULT_MODULES = [
  'combat-core',
  'traversal-core',
  'cognition-core',
  'dialogue-core',
  'perception-filter',
  'district-core',
  'rumor-propagation',
  'companion-core',
  'economy-core',
  'opportunity-core',
  'crafting-core',
];

/** Optional equipment module id emitted in `manifest.optionalModules` when items are exported (`15766e51`). */
export const OPTIONAL_EQUIPMENT_MODULE = 'equipment-core';

/**
 * Module ids this exporter used to emit that do not exist in the engine.
 *
 * Kept as data, not deleted, for two reasons: the drift test asserts none of
 * them is back in {@link DEFAULT_MODULES}, and an importer reading an old
 * manifest can recognise them and say something useful instead of failing
 * mysteriously.
 */
export const RETIRED_PHANTOM_MODULES: Readonly<Record<string, string | null>> = {
  'movement-core': 'traversal-core',
  'npc-ai-core': 'cognition-core',
  'rumor-core': 'rumor-propagation',
  'faction-core': null,
  'leverage-core': null,
  'pressure-core': null,
  'relationship-core': null,
  'arc-core': null,
  'endgame-core': null,
};

/**
 * The engine versions a pack this exporter writes is compatible with.
 *
 * A RANGE, not a point. C0 found `engineVersion: '2.0.0'` hardcoded here and
 * read by nothing, so eight minor releases of drift went unnoticed; Minecraft
 * learned the same lesson the same way and replaced its single dismissible
 * `pack_format` int with a supported range. The engine's load gate now enforces
 * this, so it is a checked claim rather than a comment.
 */
export const ENGINE_VERSION_RANGE = '>=4.3.0 <5.0.0';

export interface ConvertManifestOptions {
  /** Override whether exported items exist (defaults to `(project.itemPlacements?.length ?? 0) > 0`). */
  hasItems?: boolean;
}

/**
 * Convert project metadata → engine `GameManifest`.
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 *
 * **F-f216da1a (swarm wave-4):** `crafting-core` is gated on
 * `project.craftingStations.length > 0`.
 *
 * **15766e51 (4.3.0):** `equipment-core` is NOT in required `modules` (because
 * `@ai-rpg-engine/modules` intentionally omits `@ai-rpg-engine/equipment` from
 * its minimal install boundary). Instead, when the project defines items,
 * `equipment-core` is emitted in `optionalModules` so bare `bootContentPack`
 * succeeds with an advisory and equipment-enabled hosts activate it via
 * `createEquipmentModuleRegistry`.
 */
export function convertManifest(
  project: WorldProject,
  options?: ConvertManifestOptions,
): GameManifest {
  const modules = project.craftingStations.length > 0
    ? [...DEFAULT_MODULES]
    : DEFAULT_MODULES.filter((m) => m !== 'crafting-core');
  const hasItems = options?.hasItems ?? ((project.itemPlacements?.length ?? 0) > 0);
  const optionalModules = hasItems ? [OPTIONAL_EQUIPMENT_MODULE] : undefined;
  return {
    id: project.id,
    title: project.name,
    version: project.version,
    engineVersion: ENGINE_VERSION_RANGE,
    ruleset: 'standard-v1',
    modules,
    ...(optionalModules ? { optionalModules } : {}),
    contentPacks: [project.id],
  };
}

/**
 * Convert project metadata → engine `PackMetadata`.
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 *
 * **AIR-B-008:** Pass a `warnings` array to surface invalid-tone and
 * tone-fallback messages in the top-level {@link ExportResult.warnings} list
 * (the CLI prints those in its `Warnings:` block). Without it, warnings are
 * still written to `console.warn` but will be invisible to programmatic
 * consumers.
 */
export function convertPackMeta(
  project: WorldProject,
  warnings?: string[],
  fidelity?: FidelityEntry[],
): PackMetadata {
  // F-3dab95a4 (swarm wave-2): safeLookup only resolves OWN keys, so a
  // prototype-name value ('__proto__', 'constructor', 'toString', ...) misses
  // exactly like any other unrecognized string, instead of silently resolving
  // to an inherited Object.prototype member and defeating the `?? 'fantasy'`
  // fallback below. See safe-lookup.ts for the full reproduction.
  // F-0fdda22c: unmapped genre/difficulty now warn the same way tones already
  // do (AIR-B-008) — name the authored value and the fallback. Identity
  // targets come from VALID_GENRES so mercantile/pursuit cannot stay silent.
  // F-1ccde3cd: emit console.warn only when no warnings/fidelity collector was passed,
  // and record approximations on fidelity.
  const emitConsoleWarn = !warnings && !fidelity;
  const mappedGenre = safeLookup(GENRE_MAP, project.genre);
  if (!mappedGenre) {
    const msg = `Unrecognized genre '${project.genre}' — falling back to 'fantasy'. Mapped genres: ${Object.keys(GENRE_MAP).join(', ')}`;
    if (emitConsoleWarn) console.warn(`[convert-pack] ${msg}`);
    warnings?.push(msg);
    fidelity?.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'genre',
      message: msg,
      reason: 'genre-unrecognized-fallback',
    });
  }
  const genre = mappedGenre ?? 'fantasy';
  const invalidTones: string[] = [];
  const tones = project.tones
    .map((t) => {
      const mapped = safeLookup(TONE_MAP, t);
      if (!mapped) invalidTones.push(t);
      return mapped;
    })
    .filter((t): t is PackTone => t !== undefined);
  if (invalidTones.length > 0) {
    const msg = `Unrecognized tone values skipped: ${invalidTones.map((t) => `'${t}'`).join(', ')}. Valid tones: ${Object.keys(TONE_MAP).join(', ')}`;
    if (emitConsoleWarn) console.warn(`[convert-pack] ${msg}`);
    warnings?.push(msg);
    fidelity?.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'tones',
      message: msg,
      reason: 'tones-unrecognized-skipped',
    });
  }
  if (tones.length === 0) {
    const msg = `No valid tones mapped from project tones [${project.tones.join(', ')}] — falling back to 'atmospheric'`;
    if (emitConsoleWarn) console.warn(`[convert-pack] ${msg}`);
    warnings?.push(msg);
    fidelity?.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'tones',
      message: msg,
      reason: 'tones-fallback-default',
    });
  }
  const mappedDifficulty = safeLookup(DIFFICULTY_MAP, project.difficulty);
  if (!mappedDifficulty) {
    const msg = `Unrecognized difficulty '${project.difficulty}' — falling back to 'intermediate'. Mapped difficulties: ${Object.keys(DIFFICULTY_MAP).join(', ')}`;
    if (emitConsoleWarn) console.warn(`[convert-pack] ${msg}`);
    warnings?.push(msg);
    fidelity?.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'difficulty',
      message: msg,
      reason: 'difficulty-unrecognized-fallback',
    });
  }
  const difficulty = mappedDifficulty ?? 'intermediate';

  if (project.description.length > 100) {
    fidelity?.push({
      level: 'approximated',
      domain: 'world',
      severity: 'info',
      fieldPath: 'tagline',
      message: `PackMetadata.tagline truncated from ${project.description.length} characters to 100 characters (full text preserved in PackMetadata.description).`,
      reason: 'tagline-truncated',
    });
  }

  const tags: string[] = [];
  if (project.mode) tags.push(`mode:${project.mode}`);

  return {
    id: project.id,
    name: project.name,
    tagline: project.description.slice(0, 100),
    genres: [genre],
    difficulty,
    tones: tones.length > 0 ? tones : ['atmospheric'],
    tags,
    // Same repair as the manifest's: the pack metadata carried the identical
    // stale literal, in a second place, read by nothing.
    engineVersion: ENGINE_VERSION_RANGE,
    version: project.version,
    description: project.description,
    narratorTone: project.narratorTone,
  };
}
