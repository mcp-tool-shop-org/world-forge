/**
 * signing.ts — UE-FT-007 Pack signing (integrity hash).
 *
 * Integrity-only. Not a MAC, not a digital signature — a SHA-256 hash over a
 * canonicalized pack Meta and (for on-disk signed packs) a sorted relative-path
 * SHA-256 digest manifest covering all exported payload files so a loader or CI
 * step can detect tampering, deletion, or stale files between export and import.
 */

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, posix, relative, sep } from 'node:path';

import type { UnrealPackMeta } from './export.js';

export type SigningAlgorithm = 'sha256';

export interface PackSignature {
  algorithm: SigningAlgorithm;
  /** Hex-encoded digest. */
  value: string;
  /**
   * Meta field names covered by the hash, in the order they were hashed.
   * Excludes `Signature` itself (you cannot sign the signature). Verifiers
   * MUST re-canonicalize using this list; if a new exporter adds a field to
   * `signedFields`, an old verifier will still validate the overlap even if
   * it doesn't know the new field.
   */
  signedFields: string[];
  /**
   * Optional sorted map of pack-relative POSIX payload file paths
   * (e.g. "actors/manifest.json", "connections.json", "zones/zone-a.json")
   * to their SHA-256 hex digests. Present when an on-disk pack directory was
   * signed (e.g. CLI `--sign`); omitted on Meta-only in-memory signatures for
   * backward compatibility with v1.1–v1.3 Meta-only packs.
   */
  files?: Record<string, string>;
}

/**
 * Meta field names covered by a signature, in canonical order. Deliberately
 * excludes `Signature` (self-reference is meaningless) and `FormatVersion`
 * is INCLUDED — signing a specific format version protects against pack
 * downgrade attacks.
 */
/**
 * Core identity and downgrade-protection fields that MUST be covered by every
 * verified signature's `signedFields` list.
 */
const REQUIRED_SIGNED_FIELDS: ReadonlyArray<keyof UnrealPackMeta> = [
  'FormatVersion',
  'Id',
  'SourceProjectId',
  'TileSizeCm',
];

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

const DEFAULT_SIGNED_FIELDS: ReadonlyArray<keyof UnrealPackMeta> = [
  'Id',
  'Name',
  'Description',
  'Version',
  'Author',
  'License',
  'Category',
  'Tags',
  'SourceProjectId',
  'TileSizeCm',
  'SourceTileSizePx',
  'FormatVersion',
];

// Top-level runtime payload files covered by Signature.files. `fidelity.json`
// is intentionally excluded: it is an export diagnostic report rather than
// runtime UE5 payload data, and existing signed v1.x packs do not include it.
const TOP_LEVEL_PAYLOAD_FILES = ['connections.json', 'world-partition.json'] as const;
const PAYLOAD_SUBDIRS = ['zones', 'districts', 'actors', 'streaming', 'world-partition'] as const;

/**
 * Recursively serialize any JSON-compatible value with sorted object keys at
 * every depth, preserving array element order and normalizing top-level
 * undefined to `null`.
 */
function canonicalValue(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalValue(item)).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalValue(record[k])).join(',') + '}';
}

function sortFileDigests(files: Record<string, string>): Record<string, string> {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(files).sort()) {
    sorted[key] = files[key];
  }
  return sorted;
}

/**
 * Canonicalize a subset of Meta (and optional file-digest map) for hashing:
 *   - Only `signedFields` are included from `meta`, in `signedFields` order.
 *   - `undefined` Meta values are preserved as explicit `null` markers.
 *   - Nested objects at every depth have their keys sorted lexicographically.
 *   - When `files` is present, `"__files__"` binds the sorted payload digest
 *     manifest into the top-level signature digest so modifying `Signature.files`
 *     also invalidates `Signature.value`.
 */
export function canonicalize(
  meta: UnrealPackMeta,
  fields: ReadonlyArray<string>,
  files?: Record<string, string>,
): string {
  const record = meta as unknown as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of fields) {
    const value = Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
    parts.push(JSON.stringify(key) + ':' + canonicalValue(value ?? null));
  }
  if (files !== undefined) {
    parts.push('"__files__":' + canonicalValue(files));
  }
  return '{' + parts.join(',') + '}';
}

export interface SignMetaOptions {
  algorithm?: SigningAlgorithm;
  files?: Record<string, string>;
}

/**
 * Compute a signature over the given meta (and optional payload file digests).
 */
export function signMeta(
  meta: UnrealPackMeta,
  opts: SignMetaOptions = { algorithm: 'sha256' },
): PackSignature {
  const algorithm = opts.algorithm ?? 'sha256';
  const signedFields = DEFAULT_SIGNED_FIELDS.slice();
  const sortedFiles = opts.files !== undefined ? sortFileDigests(opts.files) : undefined;
  const canonical = canonicalize(meta, signedFields, sortedFiles);
  const hash = createHash(algorithm);
  hash.update(canonical);
  return {
    algorithm,
    value: hash.digest('hex'),
    signedFields,
    ...(sortedFiles !== undefined ? { files: sortedFiles } : {}),
  };
}

/**
 * A MetaStep-compatible composer. Slots into `buildMeta` as the LAST step so
 * the signature covers every earlier-composed field.
 */
export function composeSignedMeta(
  meta: UnrealPackMeta,
  opts: SignMetaOptions = { algorithm: 'sha256' },
): UnrealPackMeta {
  const signature = signMeta(meta, opts);
  return { ...meta, Signature: signature };
}

function hashBuffer(buf: Buffer, algorithm: SigningAlgorithm): string {
  return createHash(algorithm).update(buf).digest('hex');
}

function isPathContained(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  if (
    rel === '..'
    || rel.startsWith('..' + sep)
    || rel.startsWith('../')
    || rel.startsWith('..\\')
    || isAbsolute(rel)
  ) {
    return false;
  }
  return true;
}

const IO_CONCURRENCY = 16;

async function runBounded<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;
  let firstError: unknown;
  let hasError = false;
  const workers = Array.from({ length: limit }, async () => {
    while (!hasError) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      try {
        await worker(items[idx], idx);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        return;
      }
    }
  });
  await Promise.all(workers);
  if (hasError) throw firstError;
}

async function walkSubdirAsync(
  absDir: string,
  relPrefix: string,
  realPackDir: string,
  algorithm: SigningAlgorithm,
  out: Record<string, string>,
  precomputedDigests?: Readonly<Record<string, string>>,
): Promise<void> {
  let dirSt;
  try {
    dirSt = await lstat(absDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  if (dirSt.isSymbolicLink()) {
    throw new Error(`Refusing to traverse symlink directory "${relPrefix}" inside pack directory.`);
  }
  if (!dirSt.isDirectory()) return;
  const realDir = await realpath(absDir);
  if (!isPathContained(realPackDir, realDir)) {
    throw new Error(`Payload directory "${relPrefix}" escapes pack directory.`);
  }
  const entries = await readdir(realDir, { withFileTypes: true });
  await runBounded(entries, IO_CONCURRENCY, async (entry) => {
    const full = join(realDir, entry.name);
    const rel = posix.join(relPrefix, entry.name);
    const st = await lstat(full);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to follow symlink "${rel}" inside pack directory.`);
    }
    if (st.isDirectory()) {
      await walkSubdirAsync(full, rel, realPackDir, algorithm, out, precomputedDigests);
    } else if (st.isFile()) {
      const realFile = await realpath(full);
      if (!isPathContained(realPackDir, realFile)) {
        throw new Error(`Payload file "${rel}" escapes pack directory.`);
      }
      if (precomputedDigests && Object.prototype.hasOwnProperty.call(precomputedDigests, rel)) {
        out[rel] = precomputedDigests[rel];
      } else {
        out[rel] = hashBuffer(await readFile(realFile), algorithm);
      }
    }
  });
}

function walkSubdirSync(
  absDir: string,
  relPrefix: string,
  realPackDir: string,
  algorithm: SigningAlgorithm,
  out: Record<string, string>,
): void {
  let dirSt;
  try {
    dirSt = lstatSync(absDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  if (dirSt.isSymbolicLink()) {
    throw new Error(`Refusing to traverse symlink directory "${relPrefix}" inside pack directory.`);
  }
  if (!dirSt.isDirectory()) return;
  const realDir = realpathSync(absDir);
  if (!isPathContained(realPackDir, realDir)) {
    throw new Error(`Payload directory "${relPrefix}" escapes pack directory.`);
  }
  for (const entry of readdirSync(realDir, { withFileTypes: true })) {
    const full = join(realDir, entry.name);
    const rel = posix.join(relPrefix, entry.name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to follow symlink "${rel}" inside pack directory.`);
    }
    if (st.isDirectory()) {
      walkSubdirSync(full, rel, realPackDir, algorithm, out);
    } else if (st.isFile()) {
      const realFile = realpathSync(full);
      if (!isPathContained(realPackDir, realFile)) {
        throw new Error(`Payload file "${rel}" escapes pack directory.`);
      }
      out[rel] = hashBuffer(readFileSync(realFile), algorithm);
    }
  }
}

/**
 * Collect sorted relative-path SHA-256 digests for all payload files in an
 * exported Unreal pack directory (`connections.json`, `world-partition.json`,
 * and files under `zones/`, `districts/`, `actors/`, `streaming/`, `world-partition/`).
 * Fails closed on any symlink encountered inside the pack directory.
 */
export async function collectPackPayloadDigests(
  packDir: string,
  algorithm: SigningAlgorithm = 'sha256',
  precomputedDigests?: Readonly<Record<string, string>>,
): Promise<Record<string, string>> {
  const rootSt = await lstat(packDir);
  if (rootSt.isSymbolicLink()) {
    throw new Error(`Refusing to follow symlink pack directory "${packDir}".`);
  }
  if (!rootSt.isDirectory()) {
    throw new Error(`Pack directory "${packDir}" is not a directory.`);
  }
  const realPackDir = await realpath(packDir);
  const raw: Record<string, string> = {};
  await Promise.all([
    ...TOP_LEVEL_PAYLOAD_FILES.map(async (name) => {
      const full = join(realPackDir, name);
      try {
        const st = await lstat(full);
        if (st.isSymbolicLink()) {
          throw new Error(`Refusing to follow symlink payload file "${name}" inside pack directory.`);
        }
        if (st.isFile()) {
          const realFile = await realpath(full);
          if (!isPathContained(realPackDir, realFile)) {
            throw new Error(`Payload file "${name}" escapes pack directory.`);
          }
          if (precomputedDigests && Object.prototype.hasOwnProperty.call(precomputedDigests, name)) {
            raw[name] = precomputedDigests[name];
          } else {
            raw[name] = hashBuffer(await readFile(realFile), algorithm);
          }
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }),
    ...PAYLOAD_SUBDIRS.map((sub) =>
      walkSubdirAsync(join(realPackDir, sub), sub, realPackDir, algorithm, raw, precomputedDigests),
    ),
  ]);
  return sortFileDigests(raw);
}

export function collectPackPayloadDigestsSync(
  packDir: string,
  algorithm: SigningAlgorithm = 'sha256',
): Record<string, string> {
  const rootSt = lstatSync(packDir);
  if (rootSt.isSymbolicLink()) {
    throw new Error(`Refusing to follow symlink pack directory "${packDir}".`);
  }
  if (!rootSt.isDirectory()) {
    throw new Error(`Pack directory "${packDir}" is not a directory.`);
  }
  const realPackDir = realpathSync(packDir);
  const raw: Record<string, string> = {};
  for (const name of TOP_LEVEL_PAYLOAD_FILES) {
    const full = join(realPackDir, name);
    let st;
    try {
      st = lstatSync(full);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw err;
    }
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to follow symlink payload file "${name}" inside pack directory.`);
    }
    if (st.isFile()) {
      const realFile = realpathSync(full);
      if (!isPathContained(realPackDir, realFile)) {
        throw new Error(`Payload file "${name}" escapes pack directory.`);
      }
      raw[name] = hashBuffer(readFileSync(realFile), algorithm);
    }
  }
  for (const sub of PAYLOAD_SUBDIRS) {
    walkSubdirSync(join(realPackDir, sub), sub, realPackDir, algorithm, raw);
  }
  return sortFileDigests(raw);
}

/**
 * Sign a written pack directory's payload files alongside `meta`.
 */
export async function signPackDirectory(
  meta: UnrealPackMeta,
  packDir: string,
  opts: {
    algorithm?: SigningAlgorithm;
    precomputedDigests?: Readonly<Record<string, string>>;
  } = { algorithm: 'sha256' },
): Promise<UnrealPackMeta> {
  const algorithm = opts.algorithm ?? 'sha256';
  const files = await collectPackPayloadDigests(packDir, algorithm, opts.precomputedDigests);
  return composeSignedMeta(meta, { algorithm, files });
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
}

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function isValidRelativePayloadPath(relPath: string): boolean {
  if (
    relPath.length === 0
    || relPath.startsWith('/')
    || relPath.includes('\\')
    || relPath.includes(':')
    || CONTROL_CHAR_RE.test(relPath)
  ) {
    return false;
  }
  const segments = relPath.split('/');
  return segments.every((s) => s.length > 0 && s !== '.' && s !== '..');
}

function compareFileDigestMaps(
  expectedFiles: Record<string, string>,
  actualFiles: Record<string, string>,
): VerifyResult {
  for (const relPath of Object.keys(expectedFiles).sort()) {
    if (!Object.prototype.hasOwnProperty.call(actualFiles, relPath)) {
      return {
        valid: false,
        reason: `Signature mismatch — signed payload file "${relPath}" is missing.`,
      };
    }
    if (actualFiles[relPath].toLowerCase() !== expectedFiles[relPath].toLowerCase()) {
      return {
        valid: false,
        reason: `Signature mismatch — payload file "${relPath}" has been modified since export.`,
      };
    }
  }
  for (const relPath of Object.keys(actualFiles).sort()) {
    if (!Object.prototype.hasOwnProperty.call(expectedFiles, relPath)) {
      return {
        valid: false,
        reason: `Signature mismatch — unexpected unsigned payload file "${relPath}" present in pack directory.`,
      };
    }
  }
  return { valid: true };
}

/**
 * Recompute the signature over the claimed `signedFields` (and optional `files`
 * manifest; when `options.packDir` is given and `Signature.files` is present,
 * also verifies every payload file on disk).
 *
 * Does NOT throw on malformed input or unreadable/missing files — returns
 * `{ valid: false, reason }` so the loader can decide how to proceed.
 */
export function verifyPackSignature(
  meta: UnrealPackMeta,
  options?: { packDir?: string; allowMetaOnly?: boolean },
): VerifyResult {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return { valid: false, reason: 'Pack Meta is missing or not an object.' };
  }
  const sigRaw = (meta as unknown as { Signature?: unknown }).Signature;
  if (sigRaw === undefined || sigRaw === null) {
    return { valid: false, reason: 'Pack has no Signature field.' };
  }
  if (typeof sigRaw !== 'object' || Array.isArray(sigRaw)) {
    return { valid: false, reason: 'Pack Signature field is malformed (expected an object).' };
  }
  const sig = sigRaw as Partial<PackSignature>;
  if (sig.algorithm !== 'sha256') {
    return { valid: false, reason: `Unsupported signature algorithm "${String(sig.algorithm)}".` };
  }
  if (typeof sig.value !== 'string' || !SHA256_HEX_RE.test(sig.value)) {
    return {
      valid: false,
      reason: 'Signature value is malformed (expected a 64-character hex SHA-256 digest).',
    };
  }
  if (
    !Array.isArray(sig.signedFields) ||
    sig.signedFields.length === 0 ||
    !sig.signedFields.every((f): f is string => typeof f === 'string' && f.length > 0)
  ) {
    return { valid: false, reason: 'Signature.signedFields is empty or missing.' };
  }
  const seenFields = new Set<string>();
  for (const field of sig.signedFields) {
    if (field === 'Signature') {
      return {
        valid: false,
        reason: 'Signature.signedFields must not include "Signature".',
      };
    }
    if (seenFields.has(field)) {
      return {
        valid: false,
        reason: `Signature.signedFields contains duplicate field "${field}".`,
      };
    }
    seenFields.add(field);
  }
  const missingRequired = REQUIRED_SIGNED_FIELDS.filter((f) => !seenFields.has(f));
  if (missingRequired.length > 0) {
    return {
      valid: false,
      reason: `Signature.signedFields is missing required field(s): ${missingRequired.join(', ')}.`,
    };
  }

  let validatedFiles: Record<string, string> | undefined;
  if (sig.files !== undefined) {
    if (sig.files === null || typeof sig.files !== 'object' || Array.isArray(sig.files)) {
      return { valid: false, reason: 'Signature.files manifest is malformed (expected an object).' };
    }
    const filesRecord = sig.files as Record<string, unknown>;
    const map: Record<string, string> = Object.create(null);
    for (const [relPath, digest] of Object.entries(filesRecord)) {
      if (!isValidRelativePayloadPath(relPath) || typeof digest !== 'string' || !/^[0-9a-f]{64}$/i.test(digest)) {
        return { valid: false, reason: `Signature.files entry "${relPath}" is malformed.` };
      }
      map[relPath] = digest;
    }
    validatedFiles = map;
  }

  const canonical = canonicalize(meta, sig.signedFields, validatedFiles);
  const hash = createHash(sig.algorithm);
  hash.update(canonical);
  const expected = hash.digest('hex');
  if (expected !== sig.value.toLowerCase()) {
    return {
      valid: false,
      reason: 'Signature mismatch — a signed field has been modified since export.',
    };
  }

  if (options?.packDir !== undefined) {
    if (validatedFiles === undefined) {
      if (options.allowMetaOnly === true) {
        return { valid: true };
      }
      return {
        valid: false,
        reason: 'Pack has a Meta-only signature without a Signature.files payload manifest; cannot verify payload files on disk.',
      };
    }
    try {
      if (!existsSync(options.packDir)) {
        return {
          valid: false,
          reason: `Pack directory "${options.packDir}" does not exist or is not a directory.`,
        };
      }
      const rootSt = lstatSync(options.packDir);
      if (rootSt.isSymbolicLink() || !rootSt.isDirectory()) {
        return {
          valid: false,
          reason: rootSt.isSymbolicLink()
            ? `Refusing to follow symlink pack directory "${options.packDir}".`
            : `Pack directory "${options.packDir}" does not exist or is not a directory.`,
        };
      }
      const actualFiles = collectPackPayloadDigestsSync(options.packDir, sig.algorithm);
      return compareFileDigestMaps(validatedFiles, actualFiles);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        valid: false,
        reason: `Cannot verify payload files in "${options.packDir}": ${msg}`,
      };
    }
  }

  return { valid: true };
}

/**
 * Async counterpart to `verifyPackSignature(meta, { packDir })` for async CLI
 * commands (`--verify`, `--summary`). Never throws.
 */
export async function verifyPackPayloadOnDisk(
  meta: UnrealPackMeta,
  packDir: string,
  options?: { allowMetaOnly?: boolean },
): Promise<VerifyResult> {
  const metaCheck = verifyPackSignature(meta);
  if (!metaCheck.valid) return metaCheck;
  const files = meta.Signature?.files;
  if (files === undefined) {
    if (options?.allowMetaOnly === true) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: 'Pack has a Meta-only signature without a Signature.files payload manifest; cannot verify payload files on disk.',
    };
  }
  try {
    const st = await lstat(packDir);
    if (st.isSymbolicLink()) {
      return {
        valid: false,
        reason: `Refusing to follow symlink pack directory "${packDir}".`,
      };
    }
    if (!st.isDirectory()) {
      return {
        valid: false,
        reason: `Pack directory "${packDir}" is not a directory.`,
      };
    }
    const actualFiles = await collectPackPayloadDigests(packDir, meta.Signature!.algorithm);
    return compareFileDigestMaps(files, actualFiles);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      valid: false,
      reason: `Cannot verify payload files in "${packDir}": ${msg}`,
    };
  }
}
