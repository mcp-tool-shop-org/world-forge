/**
 * signing.ts — UE-FT-007 Pack signing (integrity hash).
 *
 * Integrity-only. Not a MAC, not a digital signature — a SHA-256 hash over a
 * canonicalized pack Meta and (for on-disk signed packs) a sorted relative-path
 * SHA-256 digest manifest covering all exported payload files so a loader or CI
 * step can detect tampering, deletion, or stale files between export and import.
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';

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
    const value = record[key];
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

async function walkSubdirAsync(
  absDir: string,
  relPrefix: string,
  algorithm: SigningAlgorithm,
  out: Record<string, string>,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(absDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
  for (const entry of entries) {
    const full = join(absDir, entry.name);
    const rel = posix.join(relPrefix, entry.name);
    if (entry.isDirectory()) {
      await walkSubdirAsync(full, rel, algorithm, out);
    } else if (entry.isFile()) {
      out[rel] = hashBuffer(await readFile(full), algorithm);
    }
  }
}

function walkSubdirSync(
  absDir: string,
  relPrefix: string,
  algorithm: SigningAlgorithm,
  out: Record<string, string>,
): void {
  if (!existsSync(absDir) || !statSync(absDir).isDirectory()) return;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const full = join(absDir, entry.name);
    const rel = posix.join(relPrefix, entry.name);
    if (entry.isDirectory()) {
      walkSubdirSync(full, rel, algorithm, out);
    } else if (entry.isFile()) {
      out[rel] = hashBuffer(readFileSync(full), algorithm);
    }
  }
}

/**
 * Collect sorted relative-path SHA-256 digests for all payload files in an
 * exported Unreal pack directory (`connections.json`, `world-partition.json`,
 * and files under `zones/`, `districts/`, `actors/`, `streaming/`, `world-partition/`).
 */
export async function collectPackPayloadDigests(
  packDir: string,
  algorithm: SigningAlgorithm = 'sha256',
): Promise<Record<string, string>> {
  const raw: Record<string, string> = {};
  for (const name of TOP_LEVEL_PAYLOAD_FILES) {
    const full = join(packDir, name);
    try {
      const st = await stat(full);
      if (st.isFile()) {
        raw[name] = hashBuffer(await readFile(full), algorithm);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
  for (const sub of PAYLOAD_SUBDIRS) {
    await walkSubdirAsync(join(packDir, sub), sub, algorithm, raw);
  }
  return sortFileDigests(raw);
}

export function collectPackPayloadDigestsSync(
  packDir: string,
  algorithm: SigningAlgorithm = 'sha256',
): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const name of TOP_LEVEL_PAYLOAD_FILES) {
    const full = join(packDir, name);
    if (existsSync(full) && statSync(full).isFile()) {
      raw[name] = hashBuffer(readFileSync(full), algorithm);
    }
  }
  for (const sub of PAYLOAD_SUBDIRS) {
    walkSubdirSync(join(packDir, sub), sub, algorithm, raw);
  }
  return sortFileDigests(raw);
}

/**
 * Sign a written pack directory's payload files alongside `meta`.
 */
export async function signPackDirectory(
  meta: UnrealPackMeta,
  packDir: string,
  opts: { algorithm?: SigningAlgorithm } = { algorithm: 'sha256' },
): Promise<UnrealPackMeta> {
  const algorithm = opts.algorithm ?? 'sha256';
  const files = await collectPackPayloadDigests(packDir, algorithm);
  return composeSignedMeta(meta, { algorithm, files });
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
}

function isValidRelativePayloadPath(relPath: string): boolean {
  if (relPath.length === 0 || relPath.startsWith('/') || relPath.includes('\\')) return false;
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
  options?: { packDir?: string },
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
  if (typeof sig.value !== 'string' || sig.value.length === 0) {
    return { valid: false, reason: 'Signature value is empty or not a string.' };
  }
  if (
    !Array.isArray(sig.signedFields) ||
    sig.signedFields.length === 0 ||
    !sig.signedFields.every((f): f is string => typeof f === 'string' && f.length > 0)
  ) {
    return { valid: false, reason: 'Signature.signedFields is empty or missing.' };
  }

  let validatedFiles: Record<string, string> | undefined;
  if (sig.files !== undefined) {
    if (sig.files === null || typeof sig.files !== 'object' || Array.isArray(sig.files)) {
      return { valid: false, reason: 'Signature.files manifest is malformed (expected an object).' };
    }
    const filesRecord = sig.files as Record<string, unknown>;
    validatedFiles = {};
    for (const [relPath, digest] of Object.entries(filesRecord)) {
      if (!isValidRelativePayloadPath(relPath) || typeof digest !== 'string' || !/^[0-9a-f]{64}$/i.test(digest)) {
        return { valid: false, reason: `Signature.files entry "${relPath}" is malformed.` };
      }
      validatedFiles[relPath] = digest;
    }
  }

  const canonical = canonicalize(meta, sig.signedFields, validatedFiles);
  const hash = createHash(sig.algorithm);
  hash.update(canonical);
  const expected = hash.digest('hex');
  if (expected !== sig.value) {
    return {
      valid: false,
      reason: 'Signature mismatch — a signed field has been modified since export.',
    };
  }

  if (options?.packDir !== undefined && validatedFiles !== undefined) {
    try {
      if (!existsSync(options.packDir) || !statSync(options.packDir).isDirectory()) {
        return {
          valid: false,
          reason: `Pack directory "${options.packDir}" does not exist or is not a directory.`,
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
): Promise<VerifyResult> {
  const metaCheck = verifyPackSignature(meta);
  if (!metaCheck.valid) return metaCheck;
  const files = meta.Signature?.files;
  if (files === undefined) return { valid: true };
  try {
    const st = await stat(packDir);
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
