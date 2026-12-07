/**
 * migrations.ts — UE-FT-008 Schema versioning + migration framework.
 *
 * As the Unreal content pack structure evolves, older packs on disk must still
 * load cleanly. This module owns two jobs:
 *   1. Parse/compare pack format versions (semver major.minor.patch).
 *   2. Walk a migration chain to bring an older pack (or Meta) up to the
 *      target format version, applying each step's pure transform in order.
 *
 * Versioning rules (keep in sync with README):
 *   - **Major bump** — required field added/removed, or field semantics change
 *     in a way that a loader must see to handle correctly.
 *   - **Minor bump** — optional field added. Old loaders can ignore it; new
 *     loaders may read it if present.
 *   - **Patch bump** — clarifications, doc-only changes.
 *
 * Migration edges:
 *   `1.0.0 → 1.1.0` — optional `Signature` (UE-FT-007).
 *   `1.1.0 → 1.2.0` — additive Strata / Tiles / Props / Hazards manifests.
 *   `1.2.0 → 1.3.0` — additive Spawns[] PlayerStart locations.
 *   `1.3.0 → 1.4.0` — additive HISM InstancingHints on Props / Tiles (UE-FT-006).
 */

import {
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealContentPack,
  type UnrealPackMeta,
} from './export.js';
import type { UnrealInstancingHint } from './convert-tile-layers.js';
import type { UnrealVec3 } from './coordinate-transform.js';

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

export interface VersionCompareResult {
  /** Signed comparison: < 0 means `a` older than `b`; 0 equal; > 0 newer. */
  cmp: number;
  sameMajor: boolean;
}

/**
 * Parse a semver string into components. Returns `undefined` on malformed
 * input (missing, non-string, doesn't match `N.N.N`). Pre-release and build
 * metadata are intentionally rejected — the pack format is strict semver.
 */
export function parseSemVer(value: unknown): SemVer | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) return undefined;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return undefined;
  return { major, minor, patch };
}

/** Compare two semver tuples. */
export function compareSemVer(a: SemVer, b: SemVer): VersionCompareResult {
  if (a.major !== b.major) return { cmp: a.major - b.major, sameMajor: false };
  if (a.minor !== b.minor) return { cmp: a.minor - b.minor, sameMajor: true };
  return { cmp: a.patch - b.patch, sameMajor: true };
}

/**
 * A single Meta migration step (legacy wrapper contract). Steps MUST be pure.
 */
export interface Migration {
  from: string;
  to: string;
  migrate: (meta: UnrealPackMeta) => UnrealPackMeta;
}

/**
 * A single full-pack migration step. Steps MUST be pure — no I/O, no time,
 * no randomness, and no mutation of the input pack.
 */
export interface PackMigration {
  from: string;
  to: string;
  migrate: (pack: UnrealContentPack) => UnrealContentPack;
}

function cloneInstancingHints(
  hints: ReadonlyArray<UnrealInstancingHint> | undefined,
): UnrealInstancingHint[] {
  if (!Array.isArray(hints)) return [];
  return hints.map((h) => ({
    ...h,
    InstanceTransforms: Array.isArray(h.InstanceTransforms)
      ? h.InstanceTransforms.map((t: UnrealVec3) => ({ ...t }))
      : [],
  }));
}

/**
 * Legacy Meta-only migration chain (retained for `migratePack` callers).
 */
export const MIGRATIONS: ReadonlyArray<Migration> = [
  {
    from: '1.0.0',
    to: '1.1.0',
    migrate: (meta) => ({ ...meta, FormatVersion: '1.1.0' }),
  },
  {
    from: '1.1.0',
    to: '1.2.0',
    migrate: (meta) => ({ ...meta, FormatVersion: '1.2.0' }),
  },
  {
    from: '1.2.0',
    to: '1.3.0',
    migrate: (meta) => ({ ...meta, FormatVersion: '1.3.0' }),
  },
  {
    from: '1.3.0',
    to: '1.4.0',
    migrate: (meta) => ({ ...meta, FormatVersion: '1.4.0' }),
  },
];

/**
 * Full-pack migration chain, oldest to newest (UE-FT-008 v1.4.0).
 * Each step stamps `Meta.FormatVersion` and backfills/normalizes additive fields
 * without mutating the caller's pack.
 */
export const PACK_MIGRATIONS: ReadonlyArray<PackMigration> = [
  {
    from: '1.0.0',
    to: '1.1.0',
    migrate: (pack) => ({
      ...pack,
      Meta: { ...pack.Meta, FormatVersion: '1.1.0' },
    }),
  },
  {
    from: '1.1.0',
    to: '1.2.0',
    migrate: (pack) => ({
      ...pack,
      Strata: pack.Strata ?? { Strata: [], Links: [] },
      Tiles: pack.Tiles ?? { Layers: [], CollisionBoxes: [], HismClusters: [] },
      Props: pack.Props ?? { Actors: [], CollisionBoxes: [] },
      Hazards: pack.Hazards ?? { Volumes: [], Definitions: [] },
      Meta: { ...pack.Meta, FormatVersion: '1.2.0' },
    }),
  },
  {
    from: '1.2.0',
    to: '1.3.0',
    migrate: (pack) => ({
      ...pack,
      Spawns: pack.Spawns ?? [],
      Meta: { ...pack.Meta, FormatVersion: '1.3.0' },
    }),
  },
  {
    from: '1.3.0',
    to: '1.4.0',
    migrate: (pack) => {
      const baseTiles = pack.Tiles ?? { Layers: [], CollisionBoxes: [], HismClusters: [] };
      const baseProps = pack.Props ?? { Actors: [], CollisionBoxes: [] };
      return {
        ...pack,
        Tiles: {
          ...baseTiles,
          InstancingHints: cloneInstancingHints(baseTiles.InstancingHints),
        },
        Props: {
          ...baseProps,
          InstancingHints: cloneInstancingHints(baseProps.InstancingHints),
        },
        Meta: { ...pack.Meta, FormatVersion: '1.4.0' },
      };
    },
  },
];

export interface MigrationWarning {
  kind: 'forward-compat';
  fromVersion: string;
  toVersion: string;
  message: string;
}

export interface MigrationResult {
  meta: UnrealPackMeta;
  appliedSteps: Array<{ from: string; to: string }>;
  warnings: MigrationWarning[];
}

export interface PackMigrationResult {
  pack: UnrealContentPack;
  appliedSteps: Array<{ from: string; to: string }>;
  warnings: MigrationWarning[];
}

export interface MigrationError {
  code: 'UNKNOWN_MAJOR' | 'MALFORMED_VERSION' | 'NO_PATH';
  fromVersion: string;
  toVersion: string;
  message: string;
}

interface VersionedStep<T> {
  from: string;
  to: string;
  migrate: (value: T) => T;
}

function runVersionChain<T>(
  value: T,
  readFormatVersion: (item: T) => string,
  steps: ReadonlyArray<VersionedStep<T>>,
  targetVersion: string,
): { value: T; appliedSteps: Array<{ from: string; to: string }>; warnings: MigrationWarning[] } | MigrationError {
  const fromRaw = readFormatVersion(value);
  const target = parseSemVer(targetVersion);
  if (!target) {
    return {
      code: 'MALFORMED_VERSION',
      fromVersion: String(fromRaw),
      toVersion: targetVersion,
      message: `Target version "${targetVersion}" is not valid semver (expected N.N.N).`,
    };
  }

  const current = parseSemVer(fromRaw);
  if (!current) {
    return {
      code: 'MALFORMED_VERSION',
      fromVersion: String(fromRaw),
      toVersion: targetVersion,
      message: `Pack FormatVersion "${String(fromRaw)}" is not valid semver (expected N.N.N).`,
    };
  }

  const cmp = compareSemVer(current, target);
  if (cmp.cmp === 0) {
    return { value, appliedSteps: [], warnings: [] };
  }

  if (!cmp.sameMajor) {
    return {
      code: 'UNKNOWN_MAJOR',
      fromVersion: fromRaw,
      toVersion: targetVersion,
      message:
        `Pack FormatVersion ${fromRaw} has a different major than supported ${targetVersion}. ` +
        `Loader cannot safely read across major boundaries — re-export the pack with a compatible exporter.`,
    };
  }

  if (cmp.cmp > 0) {
    return {
      value,
      appliedSteps: [],
      warnings: [
        {
          kind: 'forward-compat',
          fromVersion: fromRaw,
          toVersion: targetVersion,
          message:
            `Pack FormatVersion ${fromRaw} is newer than loader target ${targetVersion}. ` +
            `Loading on a best-effort basis — fields added in the newer version may be ignored.`,
        },
      ],
    };
  }

  const applicable = steps.filter((m) => {
    const from = parseSemVer(m.from);
    const to = parseSemVer(m.to);
    if (!from || !to) return false;
    if (from.major !== current.major) return false;
    return compareSemVer(from, current).cmp >= 0 && compareSemVer(to, target).cmp <= 0;
  });

  let working: T = value;
  const appliedSteps: Array<{ from: string; to: string }> = [];
  for (const step of applicable) {
    const stepFrom = parseSemVer(step.from);
    const workingCurrent = parseSemVer(readFormatVersion(working));
    if (!stepFrom || !workingCurrent) continue;
    if (compareSemVer(workingCurrent, stepFrom).cmp !== 0) continue;
    working = step.migrate(working);
    appliedSteps.push({ from: step.from, to: step.to });
  }

  const endedVersion = readFormatVersion(working);
  const finalVersion = parseSemVer(endedVersion);
  if (!finalVersion || compareSemVer(finalVersion, target).cmp !== 0) {
    return {
      code: 'NO_PATH',
      fromVersion: fromRaw,
      toVersion: targetVersion,
      message:
        `No migration path from ${fromRaw} to ${targetVersion}. ` +
        `Ended at ${String(endedVersion)} after ${appliedSteps.length} step(s).`,
    };
  }

  return { value: working, appliedSteps, warnings: [] };
}

/**
 * Migrate a full UnrealContentPack from its declared `Meta.FormatVersion` to
 * `targetVersion` (defaults to `UNREAL_PACK_FORMAT_VERSION`).
 */
export function migrateUnrealPack(
  pack: UnrealContentPack,
  targetVersion: string = UNREAL_PACK_FORMAT_VERSION,
): PackMigrationResult | MigrationError {
  if (
    !pack ||
    typeof pack !== 'object' ||
    Array.isArray(pack) ||
    !pack.Meta ||
    typeof pack.Meta !== 'object' ||
    Array.isArray(pack.Meta)
  ) {
    return {
      code: 'MALFORMED_VERSION',
      fromVersion: String(
        (pack as { Meta?: { FormatVersion?: unknown } } | null | undefined)?.Meta?.FormatVersion,
      ),
      toVersion: String(targetVersion),
      message: 'Pack metadata is missing or not an object.',
    };
  }

  const out = runVersionChain(
    pack,
    (p) => p.Meta.FormatVersion,
    PACK_MIGRATIONS,
    targetVersion,
  );
  if ('code' in out) return out;
  return {
    pack: out.value,
    appliedSteps: out.appliedSteps,
    warnings: out.warnings,
  };
}

/**
 * Legacy Meta-only migration wrapper. Retained for backward compatibility;
 * prefer `migrateUnrealPack(pack, targetVersion)` for full-pack normalization.
 */
export function migratePack(
  meta: UnrealPackMeta,
  targetVersion: string = UNREAL_PACK_FORMAT_VERSION,
): MigrationResult | MigrationError {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return {
      code: 'MALFORMED_VERSION',
      fromVersion: String((meta as { FormatVersion?: unknown } | null | undefined)?.FormatVersion),
      toVersion: String(targetVersion),
      message: 'Pack Meta is missing or not an object.',
    };
  }

  const out = runVersionChain(
    meta,
    (m) => m.FormatVersion,
    MIGRATIONS,
    targetVersion,
  );
  if ('code' in out) return out;
  return {
    meta: out.value,
    appliedSteps: out.appliedSteps,
    warnings: out.warnings,
  };
}

/** Type guard distinguishing a successful migration from an error. */
export function isMigrationError(
  value: MigrationResult | PackMigrationResult | MigrationError,
): value is MigrationError {
  return (value as MigrationError).code !== undefined;
}
