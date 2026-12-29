// semver.ts — strict N.N.N semver parser/comparator and pack migration error guard

import { isPlainObject } from './shared-utils.js';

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

export type MigrationErrorCode = 'UNKNOWN_MAJOR' | 'MALFORMED_VERSION' | 'NO_PATH';

export interface MigrationError {
  code: MigrationErrorCode;
  fromVersion: string;
  toVersion: string;
  message: string;
}

export interface MigrationWarning {
  kind: 'forward-compat';
  fromVersion: string;
  toVersion: string;
  message: string;
}

/**
 * Parse a strict `N.N.N` semver string into numeric components.
 * Returns `undefined` on malformed input (non-string, missing segments,
 * pre-release/build metadata, or non-safe integers).
 */
export function parseSemVer(value: unknown): SemVer | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) return undefined;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return undefined;
  }
  return { major, minor, patch };
}

/** Compare two semver tuples. */
export function compareSemVer(a: SemVer, b: SemVer): VersionCompareResult {
  if (a.major !== b.major) return { cmp: a.major - b.major, sameMajor: false };
  if (a.minor !== b.minor) return { cmp: a.minor - b.minor, sameMajor: true };
  return { cmp: a.patch - b.patch, sameMajor: true };
}

const MIGRATION_ERROR_CODES: ReadonlySet<string> = new Set<MigrationErrorCode>([
  'UNKNOWN_MAJOR',
  'MALFORMED_VERSION',
  'NO_PATH',
]);

/** Type guard distinguishing a migration failure from a successful migration result. */
export function isMigrationError<T = unknown>(
  value: T | MigrationError,
): value is MigrationError {
  return (
    isPlainObject(value) &&
    typeof value.code === 'string' &&
    MIGRATION_ERROR_CODES.has(value.code)
  );
}
