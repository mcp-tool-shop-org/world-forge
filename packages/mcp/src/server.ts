// server.ts — Pure in-memory M8ven-compliant MCP stdio server for World Forge

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  advisoryValidation,
  AUTHORING_MODES,
  buildReviewSnapshot,
  canonicalizeJsonValue,
  classifyWorldForgeEnvelope,
  encodeUtf8Bytes,
  isValidGenre,
  presentationAdvisories,
  SCHEMA_VERSION,
  sha256Hex,
  stampProjectSchemaVersion,
  unwrapWorldProjectEnvelope,
  VALID_GENRES,
  validateProject,
  type WorldProject,
} from '@world-forge/schema';
import {
  checkAiRpgExportReadiness,
  exportToEngine,
  importFromWorldForgePack,
  SEMANTIC_MAPPING_IDS,
  SEMANTIC_POLICY_PRESETS,
  SEMANTIC_POLICY_TIERS,
  type ExportResult,
  type SemanticPolicyInput,
} from '@world-forge/export-ai-rpg';
import {
  buildProjectGodot,
  exportToGodot,
  GODOT_PACK_FORMAT_VERSION,
  PLAYER_MOVE_SCRIPT,
  WORLD_RUNTIME_SCRIPT,
  type GodotExportResult,
} from '@world-forge/export-godot';
import {
  exportToUnreal,
  isMigrationError,
  migrateUnrealPack,
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealContentPack,
  type UnrealExportResult,
} from '@world-forge/export-unreal';
import { diffPacks, formatDiff } from '@world-forge/export-unreal/diff';
import {
  createStarterWorld,
  STARTER_MODE_INPUTS,
  type StarterModeInput,
} from './starter-world.js';
import {
  createStarterWorldOutputSchema,
  diffUnrealPacksOutputSchema,
  exportWorldOutputSchema,
  importWorldForgePackOutputSchema,
  inspectWorldOutputSchema,
  listExportTargetsOutputSchema,
  migrateUnrealPackOutputSchema,
  validateWorldOutputSchema,
} from './output-schemas.js';
import {
  WorkspaceStore,
  type WorkspaceStoreLimits,
} from './workspace-store.js';
import {
  registerWorkspaceTools,
  WORLD_FORGE_WORKSPACE_TOOLS,
  type CompiledExportResult,
  type WorldForgeWorkspaceToolName,
} from './workspace-tools.js';

export const MCP_SERVER_NAME = '@world-forge/mcp';
export const MCP_SERVER_VERSION = SCHEMA_VERSION;

/**
 * Pure read-only tool annotations: zero filesystem writes, zero shell execution,
 * zero network access, and zero in-memory session state mutation.
 */
export const PURE_READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

/**
 * Mutating non-destructive annotations for opt-in `--workspace` tools that
 * create/update bounded in-memory session state (`open_world`,
 * `apply_world_operations`, `export_workspace`).
 */
export const WORKSPACE_MUTATE_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
});

/**
 * Destructive annotations reserved strictly for `close_workspace`, which evicts
 * an open in-memory workspace along with its retained history and exports.
 */
export const WORKSPACE_DESTRUCTIVE_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
});

export const WORLD_FORGE_MCP_TOOLS = [
  'validate_world',
  'inspect_world',
  'list_export_targets',
  'export_world',
  'migrate_unreal_pack',
  'diff_unreal_packs',
  'create_starter_world',
  'import_world_forge_pack',
] as const;

export type WorldForgeMcpToolName = (typeof WORLD_FORGE_MCP_TOOLS)[number];

export const WORLD_FORGE_ALL_MCP_TOOLS = [
  ...WORLD_FORGE_MCP_TOOLS,
  ...WORLD_FORGE_WORKSPACE_TOOLS,
] as const;

export type WorldForgeAnyMcpToolName = WorldForgeMcpToolName | WorldForgeWorkspaceToolName;

export const EXPORT_RESPONSE_MODES = ['full', 'files', 'pack', 'summary'] as const;
export type ExportResponseMode = (typeof EXPORT_RESPONSE_MODES)[number];

export const TARGET_ALLOWED_OPTIONS: Readonly<Record<'ai-rpg' | 'godot' | 'unreal', readonly string[]>> =
  Object.freeze({
    'ai-rpg': Object.freeze(['profile', 'emitSchemaVersion', 'semanticPolicy']),
    godot: Object.freeze(['includeWorldTscn', 'sceneUidPrefix', 'joinGraph']),
    unreal: Object.freeze(['tileSizeCm', 'hism']),
  });

export interface WorldForgeMcpServerOptions {
  /** Opt-in bounded in-memory workspace session mode (adds 6 tools -> 13 total). Default: false. */
  workspace?: boolean;
  /** Override bounded workspace limits when `workspace: true`. */
  workspaceLimits?: Partial<WorkspaceStoreLimits>;
  /** Injectable deterministic clock for workspace TTL/LRU eviction tests. */
  workspaceNow?: () => number;
  /** When true (default), evict LRU active workspace on capacity; when false, reject with WORKSPACE_CAPACITY_EXCEEDED. */
  workspaceEvictLruOnCapacity?: boolean;
  /** Pre-Zod maximum combined input elements enforced by McpServer (default: MAX_TOTAL_NODES). */
  maxToolInputElements?: number;
  /** Pretty-print JSON in text content blocks (default: true). */
  prettyJson?: boolean;
}

export interface ExportTargetDescriptor {
  id: 'ai-rpg' | 'godot' | 'unreal';
  name: string;
  packageName: string;
  packageVersion: string;
  formatVersion: string;
  summary: string;
  capabilities: string[];
  artifacts: string[];
}

function toPlainJsonValue(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const converted = toPlainJsonValue(item);
      return converted === undefined ? null : converted;
    });
  }
  if (typeof value === 'object') {
    return toPlainRecord(value);
  }
  return undefined;
}

function toPlainRecord<T extends object>(payload: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const converted = toPlainJsonValue(value);
    if (converted === undefined) continue;
    Object.defineProperty(out, key, {
      value: converted,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function jsonText(payload: unknown, pretty = true): string {
  return pretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
}

function okResult<T extends object>(payload: T, opts?: { pretty?: boolean }) {
  const plain = toPlainRecord(payload);
  return {
    content: [{ type: 'text' as const, text: jsonText(plain, opts?.pretty ?? true) }],
    structuredContent: plain,
  };
}

function isUrlAuthorityTerminator(code: number): boolean {
  return (
    code <= 0x20 ||
    code === 0x2f || // '/'
    code === 0x3f || // '?'
    code === 0x23 || // '#'
    code === 0x22 || // '"'
    code === 0x27 || // "'"
    code === 0x29 || // ')'
    code === 0x3e || // '>'
    code === 0x5d || // ']'
    code === 0x2c || // ','
    code === 0x3b // ';'
  );
}

/**
 * Linear-time O(n) URL credential redactor using indexOf('://') with zero regex backtracking.
 * Redacts `userinfo@` inside any URL authority (e.g. `https://user:pass@host` -> `https://[REDACTED]@host`).
 */
function redactUrlCredentials(input: string): string {
  let sep = input.indexOf('://');
  if (sep === -1) return input;

  const parts: string[] = [];
  let cursor = 0;

  while (sep !== -1) {
    const authorityStart = sep + 3;
    let atIdx = -1;
    let i = authorityStart;
    while (i < input.length) {
      const code = input.charCodeAt(i);
      if (isUrlAuthorityTerminator(code)) break;
      if (code === 0x40) {
        // '@' — record last '@' inside authority in case credentials contain '@'
        atIdx = i;
      }
      i += 1;
    }

    if (atIdx > authorityStart) {
      parts.push(input.slice(cursor, authorityStart), '[REDACTED]@');
      cursor = atIdx + 1;
      sep = input.indexOf('://', cursor);
    } else {
      parts.push(input.slice(cursor, authorityStart));
      cursor = authorityStart;
      sep = input.indexOf('://', cursor);
    }
  }

  parts.push(input.slice(cursor));
  return parts.join('');
}

// Fixed-prefix, bounded-whitespace, non-backtracking patterns (strictly O(n), CodeQL-safe).
const HEADER_SECRET_RE =
  /\b(Authorization|x-api-key)("?[ \t]{0,8}[:=][ \t]{0,8}"?)(?:(?:Bearer|Basic|Token)[ \t]{1,8})?(\[REDACTED\]|[^\s"',;}\]]+)/gi;
const BEARER_TOKEN_RE = /\bBearer[ \t]{1,8}(\[REDACTED\]|[^\s"',;}\]]+)/gi;
const KNOWN_TOKEN_RE =
  /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{4,}|github_pat_[A-Za-z0-9_]{4,}|npm_[A-Za-z0-9]{4,}|AIza[0-9A-Za-z_-]{4,})/g;

/**
 * Linear-time O(n) secret redaction for error envelopes.
 * Redacts URL userinfo credentials, Authorization/x-api-key header values,
 * Bearer tokens, and known provider token prefixes (`ghp_`, `github_pat_`, `npm_`, `AIza`).
 */
export function redactSecrets(text: string): string {
  if (text.length === 0) return text;
  let out = redactUrlCredentials(text);
  out = out.replace(HEADER_SECRET_RE, (match, header: string, sep: string, value: string) =>
    value === '[REDACTED]' ? match : `${header}${sep}[REDACTED]`,
  );
  out = out.replace(BEARER_TOKEN_RE, (match, token: string) =>
    token === '[REDACTED]' ? match : 'Bearer [REDACTED]',
  );
  out = out.replace(KNOWN_TOKEN_RE, '[REDACTED]');
  return out;
}

function errorResult(payload: unknown, opts?: { pretty?: boolean }) {
  const space = (opts?.pretty ?? true) ? 2 : undefined;
  const text =
    JSON.stringify(
      payload,
      (_key, value: unknown) => (typeof value === 'string' ? redactSecrets(value) : value),
      space,
    ) ?? 'null';
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text }],
  };
}

function summarizeValidationErrors(
  errors: ReadonlyArray<{ path?: string; message?: string }>,
  fallback: string,
): string {
  const first = errors[0];
  if (!first) return fallback;
  const loc = first.path ? `${first.path}: ` : '';
  const detail = `${loc}${first.message ?? fallback}`;
  return errors.length > 1 ? `${detail} (+${errors.length - 1} more error(s))` : detail;
}

const WINDOWS_RESERVED_DEVICE_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const STRICT_SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const GODOT_RESERVED_OUTPUT_PATHS = [
  'project.godot',
  'world.tscn',
  'scripts/player.gd',
  'scripts/world_runtime.gd',
  'pack.json',
  'fidelity.json',
] as const;

function sanitizeVirtualSegment(raw: string, fallback: string): string {
  let cleaned = raw
    .replace(/\0/g, '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  if (!cleaned) {
    cleaned = fallback;
  }
  if (WINDOWS_RESERVED_DEVICE_RE.test(cleaned) || FORBIDDEN_OBJECT_KEYS.has(cleaned.toLowerCase())) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

function sanitizeVirtualFilename(raw: string, fallback: string, used: Set<string>): string {
  const cleaned = sanitizeVirtualSegment(raw, fallback);
  let candidate = cleaned;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${cleaned}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function sanitizeGodotRelativePath(resPath: string, usedPaths: Set<string>): string {
  const stripped = resPath
    .replace(/\0/g, '')
    .replace(/^res:\/\//i, '')
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:(?=\/|$)/, '')
    .replace(/^\/+/, '');
  const cleanSegments: string[] = [];
  for (const seg of stripped.split('/')) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') continue;
    cleanSegments.push(sanitizeVirtualSegment(trimmed, 'file'));
  }
  if (cleanSegments.length === 0) {
    cleanSegments.push('file');
  }
  const relPath = cleanSegments.join('/');
  if (!usedPaths.has(relPath.toLowerCase())) {
    usedPaths.add(relPath.toLowerCase());
    return relPath;
  }
  const lastSlash = relPath.lastIndexOf('/');
  const dir = lastSlash >= 0 ? relPath.slice(0, lastSlash + 1) : '';
  const base = lastSlash >= 0 ? relPath.slice(lastSlash + 1) : relPath;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : '';
  let suffix = 2;
  let candidate = `${dir}${stem}-${suffix}${ext}`;
  while (usedPaths.has(candidate.toLowerCase())) {
    suffix += 1;
    candidate = `${dir}${stem}-${suffix}${ext}`;
  }
  usedPaths.add(candidate.toLowerCase());
  return candidate;
}

export function buildAiRpgFileMap(result: ExportResult): Record<string, string> {
  if (!result.success) return {};
  return {
    'content-pack.json': jsonText(result.contentPack),
    'manifest.json': jsonText(result.manifest),
    'pack-meta.json': jsonText(result.packMeta),
    'fidelity.json': jsonText(result.fidelity),
    ...(result.debug ? { 'debug.json': jsonText(result.debug) } : {}),
    ...(result.assets && result.assets.length > 0 ? { 'assets.json': jsonText(result.assets) } : {}),
    ...(result.assetBindings && Object.keys(result.assetBindings).length > 0
      ? { 'asset-bindings.json': jsonText(result.assetBindings) }
      : {}),
    ...(result.assetPacks && result.assetPacks.length > 0
      ? { 'asset-packs.json': jsonText(result.assetPacks) }
      : {}),
  };
}

export function buildGodotFileMap(projectName: string, result: GodotExportResult): Record<string, string> {
  const files: Record<string, string> = Object.create(null);
  const usedPaths = new Set<string>(GODOT_RESERVED_OUTPUT_PATHS.map((p) => p.toLowerCase()));
  const hasWorldTscn = result.contentPack.worldSceneTscn.length > 0;
  files['project.godot'] = buildProjectGodot({
    name: projectName || result.contentPack.meta.name || 'World Forge',
    ...(hasWorldTscn ? { mainScene: 'res://world.tscn' } : {}),
  });
  if (hasWorldTscn) {
    files['world.tscn'] = result.contentPack.worldSceneTscn;
  }
  files['scripts/player.gd'] = PLAYER_MOVE_SCRIPT;
  files['scripts/world_runtime.gd'] = WORLD_RUNTIME_SCRIPT;
  for (const [resPath, body] of Object.entries(result.contentPack.files)) {
    const relPath = sanitizeGodotRelativePath(resPath, usedPaths);
    files[relPath] = body;
  }
  files['pack.json'] = jsonText(result.contentPack);
  files['fidelity.json'] = jsonText(result.fidelity);
  return files;
}

export function buildUnrealFileMap(result: UnrealExportResult): Record<string, string> {
  const pack = result.contentPack;
  const files: Record<string, string> = Object.assign(Object.create(null), {
    'pack.json': jsonText(pack.Meta),
    'world-partition.json': jsonText(pack.WorldPartition),
    'connections.json': jsonText(pack.Connections),
    'actors/manifest.json': jsonText(pack.Actors),
    'actors/parallax-manifest.json': jsonText(pack.Parallax),
    'actors/transitions.json': jsonText(pack.Transitions),
    'actors/spawns.json': jsonText(pack.Spawns ?? []),
    'strata/manifest.json': jsonText(pack.Strata),
    'tiles/manifest.json': jsonText(pack.Tiles),
    'props/manifest.json': jsonText(pack.Props),
    'hazards/manifest.json': jsonText(pack.Hazards),
    'fidelity.json': jsonText(result.fidelity),
  });

  const usedZones = new Set<string>();
  for (const zone of pack.Zones) {
    const stem = sanitizeVirtualFilename(zone.Id, 'zone', usedZones);
    files[`zones/${stem}.json`] = jsonText(zone);
  }
  const usedDistricts = new Set<string>();
  for (const district of pack.Districts) {
    const stem = sanitizeVirtualFilename(district.Id, 'district', usedDistricts);
    files[`districts/${stem}.json`] = jsonText(district);
  }
  return files;
}

function collectStringIds(arr: unknown, key: string): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const value = (item as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.length > 0) {
        out.push(value);
      }
    }
  }
  return out;
}

function collectConnectionIds(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const from = typeof rec.fromZoneId === 'string' ? rec.fromZoneId : '?';
      const to = typeof rec.toZoneId === 'string' ? rec.toZoneId : '?';
      const kind = typeof rec.kind === 'string' && rec.kind.length > 0 ? rec.kind : 'passage';
      out.push(`${from}->${to}:${kind}`);
    }
  }
  return out;
}

export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_OBJECT_DEPTH = 64;
export const MAX_TOTAL_NODES = 100_000;
export const MAX_COLLECTION_ITEMS = 100_000;
export const MAX_STRING_ARG_LENGTH = 256;
export const SUPPORTED_PROJECT_BUNDLE_VERSION = 1;

export interface JsonPayloadLimits {
  maxBytes: number;
  maxDepth: number;
  maxNodes: number;
  maxCollectionItems: number;
}

export const DEFAULT_JSON_PAYLOAD_LIMITS: Readonly<JsonPayloadLimits> = Object.freeze({
  maxBytes: MAX_INPUT_BYTES,
  maxDepth: MAX_OBJECT_DEPTH,
  maxNodes: MAX_TOTAL_NODES,
  maxCollectionItems: MAX_COLLECTION_ITEMS,
});

export type JsonPayloadBoundsResult =
  | {
      ok: true;
      bytes: number;
      nodes: number;
      maxDepth: number;
    }
  | {
      ok: false;
      code: 'INPUT_LIMIT_EXCEEDED';
      limit: keyof JsonPayloadLimits | 'circular';
      max: number;
      actual?: number;
      message: string;
      hint: string;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Runtime boundary guard for WorldProject inputs accepted by schema validators
 * and exporters (plain JSON objects; downstream `validateProject` reports exact
 * field-level schema errors for partial or malformed objects).
 */
export function isWorldProjectBoundaryCandidate(value: unknown): value is WorldProject {
  return isPlainObject(value);
}

/**
 * Runtime boundary guard for UnrealContentPack inputs accepted by
 * `migrateUnrealPack` and `diffPacks` (plain JSON object with a plain-object `Meta`).
 */
export function isUnrealContentPackCandidate(value: unknown): value is UnrealContentPack {
  return isPlainObject(value) && isPlainObject(value.Meta);
}

function estimateJsonStringBytes(str: string, remainingBudget: number, overhead: number): number {
  let total = overhead;
  if (total > remainingBudget || str.length + overhead > remainingBudget) {
    return remainingBudget + 1;
  }
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      if (
        code === 0x22 ||
        code === 0x5c ||
        code === 0x08 ||
        code === 0x09 ||
        code === 0x0a ||
        code === 0x0c ||
        code === 0x0d
      ) {
        total += 2;
      } else if (code < 0x20) {
        total += 6;
      } else {
        total += 1;
      }
    } else if (code < 0x800) {
      total += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          total += 4;
          i += 1;
        } else {
          total += 6;
        }
      } else {
        total += 6;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      total += 6;
    } else {
      total += 3;
    }
    if (total > remainingBudget) {
      return remainingBudget + 1;
    }
  }
  return total;
}

function estimateScalarJsonBytes(value: unknown, remainingBudget: number): number {
  if (typeof value === 'string') {
    return estimateJsonStringBytes(value, remainingBudget, 2);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value).length : 4;
  }
  if (typeof value === 'boolean') {
    return value ? 4 : 5;
  }
  if (value === null || value === undefined) {
    return 4;
  }
  return 8;
}

/**
 * Deterministic, iterative (non-recursive, stack-safe) payload bounds checker.
 * Guards against deep nesting (RangeError), wide collections, oversized payloads,
 * excessive total node counts, and circular references before schema/exporter traversal.
 */
export function checkJsonPayloadBounds(
  value: unknown,
  label: string = 'payload',
  overrides?: Partial<JsonPayloadLimits>,
): JsonPayloadBoundsResult {
  const limits: JsonPayloadLimits = {
    maxBytes: overrides?.maxBytes ?? DEFAULT_JSON_PAYLOAD_LIMITS.maxBytes,
    maxDepth: overrides?.maxDepth ?? DEFAULT_JSON_PAYLOAD_LIMITS.maxDepth,
    maxNodes: overrides?.maxNodes ?? DEFAULT_JSON_PAYLOAD_LIMITS.maxNodes,
    maxCollectionItems: overrides?.maxCollectionItems ?? DEFAULT_JSON_PAYLOAD_LIMITS.maxCollectionItems,
  };

  type StackEntry =
    | { kind: 'visit'; value: unknown; depth: number }
    | { kind: 'exit'; obj: object };

  const stack: StackEntry[] = [{ kind: 'visit', value, depth: 0 }];
  const ancestors = new Set<object>();
  let nodes = 0;
  let bytes = 0;
  let maxDepth = 0;

  while (stack.length > 0) {
    const entry = stack.pop()!;
    if (entry.kind === 'exit') {
      ancestors.delete(entry.obj);
      continue;
    }

    const { value: current, depth } = entry;
    nodes += 1;
    if (nodes > limits.maxNodes) {
      return {
        ok: false,
        code: 'INPUT_LIMIT_EXCEEDED',
        limit: 'maxNodes',
        max: limits.maxNodes,
        actual: nodes,
        message: `Input "${label}" exceeds maximum total node count (${limits.maxNodes}).`,
        hint: `Reduce the number of objects, array entries, or fields in "${label}" and retry.`,
      };
    }

    if (depth > maxDepth) maxDepth = depth;
    if (depth > limits.maxDepth) {
      return {
        ok: false,
        code: 'INPUT_LIMIT_EXCEEDED',
        limit: 'maxDepth',
        max: limits.maxDepth,
        actual: depth,
        message: `Input "${label}" exceeds maximum nesting depth (${limits.maxDepth}).`,
        hint: `Flatten nested structures in "${label}" to depth <= ${limits.maxDepth} and retry.`,
      };
    }

    if (current !== null && typeof current === 'object') {
      if (ancestors.has(current)) {
        return {
          ok: false,
          code: 'INPUT_LIMIT_EXCEEDED',
          limit: 'circular',
          max: 0,
          message: `Input "${label}" contains a circular object reference.`,
          hint: `Provide strictly acyclic JSON data for "${label}".`,
        };
      }

      if (Array.isArray(current)) {
        if (current.length > limits.maxCollectionItems) {
          return {
            ok: false,
            code: 'INPUT_LIMIT_EXCEEDED',
            limit: 'maxCollectionItems',
            max: limits.maxCollectionItems,
            actual: current.length,
            message: `Input "${label}" contains an array with ${current.length} items, exceeding limit (${limits.maxCollectionItems}).`,
            hint: `Reduce array lengths in "${label}" to <= ${limits.maxCollectionItems} items and retry.`,
          };
        }
        bytes += 2 + (current.length > 1 ? current.length - 1 : 0);
        if (bytes > limits.maxBytes) {
          return {
            ok: false,
            code: 'INPUT_LIMIT_EXCEEDED',
            limit: 'maxBytes',
            max: limits.maxBytes,
            actual: bytes,
            message: `Input "${label}" exceeds maximum serialized size (${limits.maxBytes} bytes).`,
            hint: `Reduce the payload size of "${label}" to <= ${limits.maxBytes} bytes and retry.`,
          };
        }
        ancestors.add(current);
        stack.push({ kind: 'exit', obj: current });
        for (let i = current.length - 1; i >= 0; i -= 1) {
          stack.push({ kind: 'visit', value: current[i], depth: depth + 1 });
        }
      } else {
        const record = current as Record<string, unknown>;
        bytes += 2;
        if (bytes > limits.maxBytes) {
          return {
            ok: false,
            code: 'INPUT_LIMIT_EXCEEDED',
            limit: 'maxBytes',
            max: limits.maxBytes,
            actual: bytes,
            message: `Input "${label}" exceeds maximum serialized size (${limits.maxBytes} bytes).`,
            hint: `Reduce the payload size of "${label}" to <= ${limits.maxBytes} bytes and retry.`,
          };
        }
        const collectedKeys: string[] = [];
        let keyCount = 0;
        for (const key in record) {
          if (!Object.hasOwn(record, key)) continue;
          keyCount += 1;
          if (keyCount > limits.maxCollectionItems) {
            return {
              ok: false,
              code: 'INPUT_LIMIT_EXCEEDED',
              limit: 'maxCollectionItems',
              max: limits.maxCollectionItems,
              actual: keyCount,
              message: `Input "${label}" contains an object exceeding maximum key limit (${limits.maxCollectionItems}).`,
              hint: `Reduce object key counts in "${label}" to <= ${limits.maxCollectionItems} keys and retry.`,
            };
          }
          if (keyCount > 1) {
            bytes += 1;
          }
          const remaining = limits.maxBytes - bytes;
          bytes += estimateJsonStringBytes(key, remaining, 3);
          if (bytes > limits.maxBytes) {
            return {
              ok: false,
              code: 'INPUT_LIMIT_EXCEEDED',
              limit: 'maxBytes',
              max: limits.maxBytes,
              actual: bytes,
              message: `Input "${label}" exceeds maximum serialized size (${limits.maxBytes} bytes).`,
              hint: `Reduce the payload size of "${label}" to <= ${limits.maxBytes} bytes and retry.`,
            };
          }
          collectedKeys.push(key);
        }
        ancestors.add(current);
        stack.push({ kind: 'exit', obj: current });
        for (let i = collectedKeys.length - 1; i >= 0; i -= 1) {
          stack.push({ kind: 'visit', value: record[collectedKeys[i]], depth: depth + 1 });
        }
      }
    } else {
      bytes += estimateScalarJsonBytes(current, limits.maxBytes - bytes);
      if (bytes > limits.maxBytes) {
        return {
          ok: false,
          code: 'INPUT_LIMIT_EXCEEDED',
          limit: 'maxBytes',
          max: limits.maxBytes,
          actual: bytes,
          message: `Input "${label}" exceeds maximum serialized size (${limits.maxBytes} bytes).`,
          hint: `Reduce the payload size of "${label}" to <= ${limits.maxBytes} bytes and retry.`,
        };
      }
    }
  }

  return { ok: true, bytes, nodes, maxDepth };
}

export type ProjectEnvelopeKind = 'world-project' | 'project-bundle';

export type UnwrapProjectResult =
  | {
      ok: true;
      envelope: ProjectEnvelopeKind;
      project: WorldProject;
      bundleVersion?: number;
    }
  | {
      ok: false;
      code: 'UNSUPPORTED_ENVELOPE';
      message: string;
      hint: string;
    };

/**
 * Detect and unwrap `.wfproject.json` ProjectBundle envelopes (`{ bundleVersion, project }`),
 * and explicitly reject `.wfkit.json` KitBundle envelopes, unsupported bundle versions,
 * or one-way export packs by delegating to `@world-forge/schema`'s canonical wire-envelope
 * classifier and unwrapper.
 */
export function unwrapProjectInput(raw: Record<string, unknown>): UnwrapProjectResult {
  const classification = classifyWorldForgeEnvelope(raw);

  // Preserve partial/incomplete WorldProject objects (no own `bundleVersion` and not a kit/pack)
  // so stateless `validate_world` can report detailed field-level schema errors.
  if (classification.kind === 'unknown' && !Object.hasOwn(raw, 'bundleVersion')) {
    if (!isWorldProjectBoundaryCandidate(raw)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_ENVELOPE',
        message: 'Expected a plain JSON object containing a WorldProject or .wfproject.json ProjectBundle.',
        hint: 'Pass a WorldProject JSON object or a v1 .wfproject.json ProjectBundle.',
      };
    }
    return {
      ok: true,
      envelope: 'world-project',
      project: raw,
    };
  }

  const unwrapped = unwrapWorldProjectEnvelope(raw, {
    normalize: false,
    maxBundleVersion: SUPPORTED_PROJECT_BUNDLE_VERSION,
  });
  if (!unwrapped.ok) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: unwrapped.message,
      hint:
        unwrapped.envelope === 'world-forge-pack'
          ? 'Use import_world_forge_pack to convert a Storyboard OS world-forge-pack into a WorldProject (with a fidelity report) first.'
          : unwrapped.hint,
    };
  }

  return {
    ok: true,
    envelope: unwrapped.envelope,
    ...(unwrapped.bundleVersion !== undefined ? { bundleVersion: unwrapped.bundleVersion } : {}),
    project: unwrapped.project,
  };
}

const INTERNAL_ERROR_MESSAGE = 'Unexpected internal error while executing tool.';

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!firstLine || /^at\s+/.test(firstLine)) {
    return INTERNAL_ERROR_MESSAGE;
  }
  const redacted = redactSecrets(firstLine);
  return redacted.length > 240 ? `${redacted.slice(0, 237)}...` : redacted;
}

/**
 * Wrap an MCP tool handler so unexpected runtime exceptions (including RangeError)
 * return a structured `isError: true` payload without leaking stack traces or large inputs.
 */
export async function runToolSafely<T>(
  toolName: WorldForgeAnyMcpToolName,
  fn: () => Promise<T> | T,
) {
  try {
    return await fn();
  } catch (err) {
    const isRange = err instanceof RangeError;
    return errorResult({
      ok: false,
      tool: toolName,
      code: isRange ? 'INPUT_LIMIT_EXCEEDED' : 'INTERNAL_ERROR',
      message: isRange
        ? 'Input exceeded runtime recursion or memory bounds during processing.'
        : sanitizeErrorMessage(err),
      hint: isRange
        ? 'Reduce nesting depth, array size, or payload size and retry.'
        : `Verify the arguments passed to ${toolName} match the expected schema and retry.`,
    });
  }
}

export function listExportTargets(): {
  schemaVersion: string;
  authoringModes: readonly string[];
  targets: ExportTargetDescriptor[];
} {
  return {
    schemaVersion: SCHEMA_VERSION,
    authoringModes: AUTHORING_MODES,
    targets: [
      {
        id: 'ai-rpg',
        name: 'AI RPG Engine 4.x',
        packageName: '@world-forge/export-ai-rpg',
        packageVersion: SCHEMA_VERSION,
        formatVersion: '>=4.0.0 <5.0.0',
        summary: 'Compiles a WorldProject into an ai-rpg-engine 4.x ContentPack, GameManifest, and PackMetadata with deterministic SHA-256 contentHash.',
        capabilities: [
          'zones',
          'districts',
          'entities',
          'items',
          'dialogues',
          'encounters',
          'factions',
          'hotspots',
          'builds',
          'progression-trees',
          'fidelity-report',
          'debug-and-release-profiles',
        ],
        artifacts: [
          'content-pack.json',
          'manifest.json',
          'pack-meta.json',
          'fidelity.json',
          'debug.json (optional, profile: debug)',
          'assets.json (optional, when assets present)',
          'asset-bindings.json (optional, when asset bindings present)',
          'asset-packs.json (optional, when asset packs present)',
        ],
      },
      {
        id: 'godot',
        name: 'Godot 4',
        packageName: '@world-forge/export-godot',
        packageVersion: SCHEMA_VERSION,
        formatVersion: GODOT_PACK_FORMAT_VERSION,
        summary: 'Compiles a WorldProject into a loadable Godot 4 project file map (project.godot, playable world.tscn, .tres resources, GDScript runtime, and pack.json).',
        capabilities: [
          'project-godot',
          'playable-world-tscn',
          'stage-join-graph',
          'tile-layers',
          'props',
          'town-economy-and-structures',
          'vertical-strata',
          'typed-hazards',
          'zone-entry-gates',
          'presentation-advisories',
          'fidelity-report',
        ],
        artifacts: ['project.godot', 'world.tscn', 'scripts/player.gd', 'scripts/world_runtime.gd', 'world_data/*.tres', 'pack.json', 'fidelity.json'],
      },
      {
        id: 'unreal',
        name: 'Unreal Engine 5 (2.5D)',
        packageName: '@world-forge/export-unreal',
        packageVersion: SCHEMA_VERSION,
        formatVersion: UNREAL_PACK_FORMAT_VERSION,
        summary: 'Compiles a WorldProject into a 2.5D-aware Unreal Engine 5 Z-up centimeter JSON pack with DataAssets, HISM instancing hints, World Partition hints, and migrations.',
        capabilities: [
          'z-up-cm-coordinates',
          'zone-and-district-data-assets',
          'actor-and-spawn-manifests',
          'parallax-layers',
          'world-partition-hints',
          'level-streaming-hints',
          'hism-instancing-hints',
          'vertical-strata',
          'typed-hazards',
          `pack-migrations-1.0-to-${UNREAL_PACK_FORMAT_VERSION}`,
          'in-memory-pack-diff',
          'fidelity-report',
        ],
        artifacts: [
          'pack.json',
          'zones/*.json',
          'districts/*.json',
          'actors/manifest.json',
          'actors/spawns.json',
          'actors/parallax-manifest.json',
          'actors/transitions.json',
          'world-partition.json',
          'connections.json',
          'strata/manifest.json',
          'tiles/manifest.json',
          'props/manifest.json',
          'hazards/manifest.json',
          'fidelity.json',
        ],
      },
    ],
  };
}

export function inspectWorldProject(rawProject: WorldProject | Record<string, unknown>) {
  if (!isWorldProjectBoundaryCandidate(rawProject)) {
    throw new Error('World project input must be a plain JSON object.');
  }
  const project = rawProject;
  const snapshot = buildReviewSnapshot(project, { suppressUnknownPrefixWarnings: true });
  const aiRpgReadiness = checkAiRpgExportReadiness(project);
  const godotCheck = snapshot.validation.valid ? exportToGodot(project) : null;
  const unrealCheck = snapshot.validation.valid ? exportToUnreal(project) : null;
  const godotExporterErrors = godotCheck && !godotCheck.success ? godotCheck.errors : [];
  const unrealExporterErrors = unrealCheck && !unrealCheck.success ? unrealCheck.errors : [];
  const declaredSchemaVersion =
    typeof project.schemaVersion === 'string' && project.schemaVersion.trim().length > 0
      ? project.schemaVersion.trim()
      : snapshot.schemaVersion;

  const ids = {
    zones: collectStringIds(project.zones, 'id'),
    districts: collectStringIds(project.districts, 'id'),
    regions: snapshot.regions.map((r) => r.id),
    connections: collectConnectionIds(project.connections),
    entities: collectStringIds(project.entityPlacements, 'entityId'),
    items: collectStringIds(project.itemPlacements, 'itemId'),
    encounters: collectStringIds(project.encounterAnchors, 'id'),
    dialogues: collectStringIds(project.dialogues, 'id'),
    landmarks: collectStringIds(project.landmarks, 'id'),
    spawns: collectStringIds(project.spawnPoints, 'id'),
    strata: collectStringIds(project.strata, 'id'),
    hazards: collectStringIds(project.hazardDefinitions, 'id'),
  };

  return {
    schemaVersion: declaredSchemaVersion,
    validatorSchemaVersion: SCHEMA_VERSION,
    projectId: snapshot.projectId,
    projectName: snapshot.projectName,
    version: snapshot.version,
    genre: snapshot.genre,
    mode: snapshot.mode,
    modeLabel: snapshot.modeLabel,
    counts: {
      ...snapshot.counts,
      regions: snapshot.regions.length,
    },
    ids,
    systems: snapshot.systems,
    regions: snapshot.regions,
    encounters: snapshot.encounters,
    connections: snapshot.connections,
    readiness: {
      health: snapshot.health,
      healthLabel: snapshot.healthLabel,
      valid: snapshot.validation.valid,
      errorCount: snapshot.validation.errorCount,
      advisoryCount: snapshot.advisory.suggestionCount,
      dependencyIssues: snapshot.dependencies.totalIssues,
      targets: {
        aiRpg: {
          ready: aiRpgReadiness.ready,
          validationErrorCount: aiRpgReadiness.validationErrors.length,
          encounterBlockerCount: aiRpgReadiness.encounterBlockers.length,
          speakerBlockerCount: aiRpgReadiness.speakerBlockers.length,
          encounterAdjustmentCount: aiRpgReadiness.encounterAdjustments.length,
        },
        godot: {
          ready: godotCheck ? godotCheck.success : false,
          validationErrorCount: snapshot.validation.errorCount,
          exporterErrorCount: godotExporterErrors.length,
          ...(godotExporterErrors.length > 0 ? { errors: godotExporterErrors } : {}),
        },
        unreal: {
          ready: unrealCheck ? unrealCheck.success : false,
          validationErrorCount: snapshot.validation.errorCount,
          exporterErrorCount: unrealExporterErrors.length,
          ...(unrealExporterErrors.length > 0 ? { errors: unrealExporterErrors } : {}),
        },
      },
    },
  };
}

const semanticMappingIdSchema = z.enum(SEMANTIC_MAPPING_IDS);
const semanticPolicyTierSchema = z.enum(SEMANTIC_POLICY_TIERS);
const semanticPolicyPresetSchema = z.enum(SEMANTIC_POLICY_PRESETS);

const semanticPolicyRulesShape = Object.fromEntries(
  SEMANTIC_MAPPING_IDS.map((id) => [id, semanticPolicyTierSchema.optional()]),
) as Record<(typeof SEMANTIC_MAPPING_IDS)[number], z.ZodOptional<typeof semanticPolicyTierSchema>>;

const semanticPolicyInputSchema = z.union([
  semanticPolicyPresetSchema,
  z
    .object({
      preset: semanticPolicyPresetSchema.optional(),
      defaultTier: semanticPolicyTierSchema.optional(),
      rules: z.object(semanticPolicyRulesShape).strict().optional(),
      allowApproximations: z.array(semanticMappingIdSchema).optional(),
    })
    .strict(),
]);

const exportOptionsInputSchema = z
  .object({
    profile: z.enum(['release', 'debug']).optional().describe('AI RPG export profile (default: release).'),
    emitSchemaVersion: z.boolean().optional().describe('AI RPG: include schemaVersion on ContentPack (default: true).'),
    semanticPolicy: semanticPolicyInputSchema
      .optional()
      .describe('AI RPG: scoped 4-tier semantic mapping policy (legacy, strict, or fine-grained config).'),
    includeWorldTscn: z.boolean().optional().describe('Godot: emit playable world.tscn text (default: true).'),
    sceneUidPrefix: z
      .string()
      .min(1)
      .max(32)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional()
      .describe('Godot: uid prefix for generated scenes (default: wf).'),
    joinGraph: z.boolean().optional().describe('Godot: emit stage join graph instead of pawn scene (default: false).'),
    tileSizeCm: z
      .number()
      .finite()
      .min(1)
      .max(100_000)
      .optional()
      .describe('Unreal: tile size in centimeters (default: 100).'),
    hism: z
      .object({
        enabled: z.boolean().optional(),
        propThreshold: z.number().int().finite().min(1).max(1_000_000).optional(),
        tileThreshold: z.number().int().finite().min(1).max(1_000_000).optional(),
      })
      .optional()
      .describe('Unreal: HISM instancing hint options.'),
  })
  .strict();

function buildFileManifest(files: Record<string, string>): {
  fileManifest: Record<string, number>;
  fileNames: string[];
  totalBytes: number;
  plainFiles: Record<string, string>;
} {
  const fileNames = Object.keys(files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const fileManifest: Record<string, number> = {};
  const plainFiles: Record<string, string> = {};
  let totalBytes = 0;
  for (const name of fileNames) {
    const body = files[name];
    const bytes = encodeUtf8Bytes(body).length;
    totalBytes += bytes;
    Object.defineProperty(fileManifest, name, {
      value: bytes,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(plainFiles, name, {
      value: body,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { fileManifest, fileNames, totalBytes, plainFiles };
}

function validateTargetOptions(
  target: 'ai-rpg' | 'godot' | 'unreal',
  options?: Record<string, unknown>,
): { ok: true } | { ok: false; invalidOptions: string[]; allowedOptions: readonly string[] } {
  if (!options) return { ok: true };
  const allowed = TARGET_ALLOWED_OPTIONS[target];
  const allowedSet = new Set(allowed);
  const invalidOptions: string[] = [];
  for (const key in options) {
    if (!Object.hasOwn(options, key)) continue;
    if (options[key] === undefined) continue;
    if (!allowedSet.has(key)) {
      invalidOptions.push(key);
    }
  }
  if (invalidOptions.length > 0) {
    return { ok: false, invalidOptions, allowedOptions: allowed };
  }
  return { ok: true };
}

function compileWorldExport(
  worldProject: WorldProject,
  target: 'ai-rpg' | 'godot' | 'unreal',
  options?: Record<string, unknown>,
): CompiledExportResult {
  const optCheck = validateTargetOptions(target, options);
  if (!optCheck.ok) {
    return {
      ok: false,
      code: 'INVALID_TARGET_OPTION',
      message: `Option(s) [${optCheck.invalidOptions.join(', ')}] are not valid for target "${target}".`,
      hint: `Allowed options for "${target}": ${optCheck.allowedOptions.join(', ')}.`,
      extra: {
        invalidOptions: optCheck.invalidOptions,
        allowedOptions: [...optCheck.allowedOptions],
      },
    };
  }

  if (target === 'ai-rpg') {
    const result = exportToEngine(worldProject, {
      profile: options?.profile as 'release' | 'debug' | undefined,
      emitSchemaVersion: options?.emitSchemaVersion as boolean | undefined,
      semanticPolicy: options?.semanticPolicy as SemanticPolicyInput | undefined,
    });
    if (!result.success) {
      return {
        ok: false,
        code: 'EXPORT_FAILED',
        message: summarizeValidationErrors(
          result.errors,
          `AI RPG export failed with ${result.errors.length} error(s).`,
        ),
        hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and resolve all reported errors, encounterBlockers, speakerBlockers, and semanticBlockers before retrying export.',
        extra: {
          errors: result.errors,
          ...(result.encounterBlockers ? { encounterBlockers: result.encounterBlockers } : {}),
          ...(result.speakerBlockers ? { speakerBlockers: result.speakerBlockers } : {}),
          ...(result.semanticBlockers ? { semanticBlockers: result.semanticBlockers } : {}),
        },
      };
    }
    const rawFiles = buildAiRpgFileMap(result);
    const { fileManifest, fileNames, totalBytes, plainFiles } = buildFileManifest(rawFiles);
    const contentHash =
      result.manifest.contentHash ?? `sha256:${sha256Hex(canonicalizeJsonValue(plainFiles))}`;
    return {
      ok: true,
      data: {
        target,
        formatVersion: result.manifest.engineVersion,
        contentHash,
        pack: toPlainRecord(result.contentPack),
        manifest: toPlainRecord(result.manifest),
        packMeta: toPlainRecord(result.packMeta),
        ...(result.debug ? { debug: toPlainRecord(result.debug) } : {}),
        files: plainFiles,
        fileManifest,
        fileNames,
        totalBytes,
        warnings: result.warnings,
        diagnostics: {
          contentHash,
          fileCount: fileNames.length,
          totalBytes,
          fidelity: toPlainJsonValue(result.fidelity),
        },
        artifactSummary: {
          target,
          formatVersion: result.manifest.engineVersion,
          fileCount: fileNames.length,
          totalBytes,
          warningCount: result.warnings.length,
          hasDebug: Boolean(result.debug),
          fidelitySummary: toPlainJsonValue(result.fidelity.summary),
        },
      },
    };
  }

  if (target === 'godot') {
    const result = exportToGodot(worldProject, {
      includeWorldTscn: options?.includeWorldTscn as boolean | undefined,
      sceneUidPrefix: options?.sceneUidPrefix as string | undefined,
      joinGraph: options?.joinGraph as boolean | undefined,
    });
    if (!result.success) {
      return {
        ok: false,
        code: 'EXPORT_FAILED',
        message: summarizeValidationErrors(
          result.errors,
          `Godot export failed with ${result.errors.length} error(s).`,
        ),
        hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and fix the reported errors before retrying Godot export.',
        extra: { errors: result.errors },
      };
    }
    const projectName = typeof worldProject.name === 'string' ? worldProject.name : '';
    const rawFiles = buildGodotFileMap(projectName, result);
    const { fileManifest, fileNames, totalBytes, plainFiles } = buildFileManifest(rawFiles);
    const contentHash = `sha256:${sha256Hex(canonicalizeJsonValue(plainFiles))}`;
    const hasWorldTscn = result.contentPack.worldSceneTscn.length > 0;
    return {
      ok: true,
      data: {
        target,
        formatVersion: GODOT_PACK_FORMAT_VERSION,
        contentHash,
        pack: toPlainRecord(result.contentPack),
        files: plainFiles,
        fileManifest,
        fileNames,
        totalBytes,
        warnings: result.warnings,
        diagnostics: {
          contentHash,
          fileCount: fileNames.length,
          totalBytes,
          hasWorldTscn,
          fidelity: toPlainJsonValue(result.fidelity),
        },
        artifactSummary: {
          target,
          formatVersion: GODOT_PACK_FORMAT_VERSION,
          fileCount: fileNames.length,
          totalBytes,
          warningCount: result.warnings.length,
          hasWorldTscn,
          fidelitySummary: toPlainJsonValue(result.fidelity.summary),
        },
      },
    };
  }

  const result = exportToUnreal(worldProject, {
    tileSizeCm: options?.tileSizeCm as number | undefined,
    hism: options?.hism as { enabled?: boolean; propThreshold?: number; tileThreshold?: number } | undefined,
  });
  if (!result.success) {
    return {
      ok: false,
      code: 'EXPORT_FAILED',
      message: summarizeValidationErrors(
        result.errors,
        `Unreal export failed with ${result.errors.length} error(s).`,
      ),
      hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and fix the reported errors before retrying Unreal export.',
      extra: { errors: result.errors },
    };
  }
  const rawFiles = buildUnrealFileMap(result);
  const { fileManifest, fileNames, totalBytes, plainFiles } = buildFileManifest(rawFiles);
  const contentHash = `sha256:${sha256Hex(canonicalizeJsonValue(plainFiles))}`;
  return {
    ok: true,
    data: {
      target,
      formatVersion: UNREAL_PACK_FORMAT_VERSION,
      contentHash,
      pack: toPlainRecord(result.contentPack),
      files: plainFiles,
      fileManifest,
      fileNames,
      totalBytes,
      warnings: result.warnings,
      diagnostics: {
        contentHash,
        fileCount: fileNames.length,
        totalBytes,
        tileSizeCm: result.contentPack.Meta.TileSizeCm,
        fidelity: toPlainJsonValue(result.fidelity),
      },
      artifactSummary: {
        target,
        formatVersion: UNREAL_PACK_FORMAT_VERSION,
        fileCount: fileNames.length,
        totalBytes,
        warningCount: result.warnings.length,
        tileSizeCm: result.contentPack.Meta.TileSizeCm,
        fidelitySummary: toPlainJsonValue(result.fidelity.summary),
      },
    },
  };
}

/**
 * Create a configured World Forge MCP server instance.
 * By default (`options?.workspace` falsy/omitted), registers the exact 7 stateless
 * pure tools with zero session memory allocated. Pass `{ workspace: true }` to
 * opt into the 6 bounded in-memory workspace session tools (13 tools total).
 */
export function createWorldForgeMcpServer(options?: WorldForgeMcpServerOptions): McpServer {
  const defaultPretty = options?.prettyJson ?? true;
  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
    },
    {
      maxToolInputElements: options?.maxToolInputElements ?? MAX_TOTAL_NODES,
    },
  );

  const ok = <T extends object>(payload: T, opts?: { pretty?: boolean }) =>
    okResult(payload, { pretty: opts?.pretty ?? defaultPretty });
  const err = (payload: unknown) => errorResult(payload, { pretty: defaultPretty });

  // 1. validate_world
  server.registerTool(
    'validate_world',
    {
      title: 'Validate World',
      description:
        'Validate a WorldProject JSON object in-memory using @world-forge/schema and return structured errors, advisory/presentation warnings, and a health summary.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject or v1 .wfproject.json ProjectBundle JSON object to validate.'),
        normalize: z
          .boolean()
          .optional()
          .describe('When true, backfill omitted post-v4.0 required arrays and stamp schemaVersion before validating (default: false).'),
        includeAdvisories: z
          .boolean()
          .optional()
          .describe('Include advisory validation and presentation advisories in warnings (default: true).'),
        verbose: z
          .boolean()
          .optional()
          .describe('Include verbose path:message diagnostic lines from validateProject (default: false).'),
      },
      outputSchema: validateWorldOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, normalize, includeAdvisories, verbose }) =>
      runToolSafely('validate_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return err({
            ok: false,
            tool: 'validate_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return err({
            ok: false,
            tool: 'validate_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const target = normalize
          ? stampProjectSchemaVersion(unwrapped.project)
          : unwrapped.project;

        const validation = validateProject(target, { verbose: verbose ?? false });
        const snapshot = buildReviewSnapshot(target, { suppressUnknownPrefixWarnings: true });

        const warnings: Array<{ path: string; message: string; source: 'advisory' | 'presentation' }> = [];
        if (includeAdvisories !== false) {
          const advisory = advisoryValidation(target);
          for (const item of advisory.items) {
            warnings.push({ path: item.path, message: item.message, source: 'advisory' });
          }
          if (target.presentation !== undefined) {
            for (const msg of presentationAdvisories(target)) {
              warnings.push({ path: 'presentation', message: msg, source: 'presentation' });
            }
          }
        }

        return ok({
          valid: validation.valid,
          envelope: unwrapped.envelope,
          ...(unwrapped.bundleVersion !== undefined ? { bundleVersion: unwrapped.bundleVersion } : {}),
          schemaVersion: validation.schemaVersion,
          errorCount: validation.errorCount,
          warningCount: warnings.length,
          errors: validation.errors,
          warnings,
          ...(validation.diagnostics ? { diagnostics: validation.diagnostics } : {}),
          summary: {
            projectId: snapshot.projectId,
            projectName: snapshot.projectName,
            mode: snapshot.mode,
            health: snapshot.health,
            healthLabel: snapshot.healthLabel,
            dependencyIssues: snapshot.dependencies.totalIssues,
          },
        });
      }),
  );

  // 2. inspect_world
  server.registerTool(
    'inspect_world',
    {
      title: 'Inspect World',
      description:
        'Inspect a WorldProject JSON object in-memory and return schemaVersion, authoring mode, counts and IDs across zones/districts/connections/entities/encounters/dialogues/regions, and per-target export readiness.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject or v1 .wfproject.json ProjectBundle JSON object to inspect.'),
        normalize: z
          .boolean()
          .optional()
          .describe('When true, backfill omitted post-v4.0 required arrays and stamp schemaVersion before inspecting (default: false).'),
      },
      outputSchema: inspectWorldOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, normalize }) =>
      runToolSafely('inspect_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return err({
            ok: false,
            tool: 'inspect_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return err({
            ok: false,
            tool: 'inspect_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const target = normalize
          ? stampProjectSchemaVersion(unwrapped.project)
          : unwrapped.project;
        return ok({
          envelope: unwrapped.envelope,
          ...(unwrapped.bundleVersion !== undefined ? { bundleVersion: unwrapped.bundleVersion } : {}),
          ...inspectWorldProject(target),
        });
      }),
  );

  // 3. list_export_targets
  server.registerTool(
    'list_export_targets',
    {
      title: 'List Export Targets',
      description:
        'List supported World Forge export targets (ai-rpg, godot, unreal), their package and pack format versions, capabilities, and emitted artifact shapes.',
      inputSchema: {},
      outputSchema: listExportTargetsOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async () =>
      runToolSafely('list_export_targets', () => ok(listExportTargets())),
  );

  // 4. export_world
  server.registerTool(
    'export_world',
    {
      title: 'Export World',
      description:
        'Compile a WorldProject JSON object purely in-memory to ai-rpg, godot, or unreal and return the generated file map, pack JSON, warnings, and fidelity diagnostics without touching disk.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject or v1 .wfproject.json ProjectBundle JSON object to export.'),
        target: z.enum(['ai-rpg', 'godot', 'unreal']).describe('Target engine exporter lane.'),
        normalize: z
          .boolean()
          .optional()
          .describe('When true, backfill omitted post-v4.0 required arrays and stamp schemaVersion before exporting (default: false).'),
        responseMode: z
          .enum(EXPORT_RESPONSE_MODES)
          .optional()
          .describe('Response payload mode: full (default), files (omit duplicated pack/manifest), pack (omit duplicated files), or summary (manifest + diagnostics only).'),
        compact: z
          .boolean()
          .optional()
          .describe('When true, emit compact single-line JSON in the text content block while keeping file contents formatted (default: false).'),
        options: exportOptionsInputSchema
          .optional()
          .describe('Optional target-specific exporter configuration (must match the chosen target).'),
      },
      outputSchema: exportWorldOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, target, normalize, responseMode, compact, options }) =>
      runToolSafely('export_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return err({
            ok: false,
            tool: 'export_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return err({
            ok: false,
            tool: 'export_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const worldProject = normalize
          ? stampProjectSchemaVersion(unwrapped.project)
          : unwrapped.project;
        const envelopeMeta = {
          envelope: unwrapped.envelope,
          ...(unwrapped.bundleVersion !== undefined ? { bundleVersion: unwrapped.bundleVersion } : {}),
        };

        const compiled = compileWorldExport(
          worldProject,
          target,
          options as Record<string, unknown> | undefined,
        );
        if (!compiled.ok) {
          return err({
            ok: false,
            success: false,
            tool: 'export_world',
            code: compiled.code,
            message: compiled.message,
            hint: compiled.hint,
            target,
            ...envelopeMeta,
            ...(compiled.extra ?? {}),
          });
        }

        const art = compiled.data;
        const mode: ExportResponseMode = responseMode ?? 'full';
        const includePack = mode === 'full' || mode === 'pack';
        const includeFiles = mode === 'full' || mode === 'files';
        const includeFileManifest = mode !== 'full';

        return ok(
          {
            success: true as const,
            target,
            responseMode: mode,
            ...envelopeMeta,
            formatVersion: art.formatVersion,
            ...(includePack ? { pack: art.pack } : {}),
            ...(includePack && art.manifest !== undefined ? { manifest: art.manifest } : {}),
            ...(includePack && art.packMeta !== undefined ? { packMeta: art.packMeta } : {}),
            ...(includePack && art.debug !== undefined ? { debug: art.debug } : {}),
            ...(includeFiles ? { files: art.files } : {}),
            ...(includeFileManifest ? { fileManifest: art.fileManifest } : {}),
            warnings: art.warnings,
            diagnostics: art.diagnostics,
          },
          compact ? { pretty: false } : undefined,
        );
      }),
  );

  // 5. migrate_unreal_pack
  server.registerTool(
    'migrate_unreal_pack',
    {
      title: 'Migrate Unreal Pack',
      description:
        `Migrate an UnrealContentPack JSON object forward in-memory (default target ${UNREAL_PACK_FORMAT_VERSION}) via migrateUnrealPack.`,
      inputSchema: {
        pack: z.record(z.string(), z.unknown()).describe('UnrealContentPack JSON object to migrate forward.'),
        targetVersion: z
          .string()
          .min(1)
          .max(32)
          .regex(STRICT_SEMVER_RE)
          .optional()
          .describe(`Target Unreal pack FormatVersion semver (default: ${UNREAL_PACK_FORMAT_VERSION}).`),
      },
      outputSchema: migrateUnrealPackOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ pack, targetVersion }) =>
      runToolSafely('migrate_unreal_pack', () => {
        const bounds = checkJsonPayloadBounds(pack, 'pack');
        if (!bounds.ok) {
          return err({
            ok: false,
            tool: 'migrate_unreal_pack',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        if (!isUnrealContentPackCandidate(pack)) {
          const message = 'Unreal pack must contain a Meta object with a valid FormatVersion string.';
          return err({
            ok: false,
            tool: 'migrate_unreal_pack',
            code: 'INVALID_PACK',
            message,
            hint: 'Pass a valid UnrealContentPack JSON object containing a "Meta" object with a semver "FormatVersion" field (e.g. "1.0.0").',
            error: {
              code: 'invalid-pack',
              message,
            },
          });
        }
        const fromVersion = typeof pack.Meta.FormatVersion === 'string' ? pack.Meta.FormatVersion : '';
        const result = migrateUnrealPack(
          pack,
          targetVersion ?? UNREAL_PACK_FORMAT_VERSION,
        );
        if (isMigrationError(result)) {
          return err({
            ok: false,
            tool: 'migrate_unreal_pack',
            code: result.code || 'MIGRATION_FAILED',
            message: result.message,
            hint: `Ensure Meta.FormatVersion is a supported semver in the same major version as ${targetVersion ?? UNREAL_PACK_FORMAT_VERSION}, or re-export from WorldProject using export_world.`,
            error: result,
          });
        }
        return ok({
          ok: true as const,
          fromVersion,
          toVersion: result.pack.Meta.FormatVersion,
          appliedSteps: result.appliedSteps,
          warnings: result.warnings,
          pack: result.pack,
        });
      }),
  );

  // 6. diff_unreal_packs
  server.registerTool(
    'diff_unreal_packs',
    {
      title: 'Diff Unreal Packs',
      description:
        'Compute a structural in-memory diff between two UnrealContentPack JSON objects via diffPacks (zones, districts, actors, parallax, transitions, spawns, format compatibility, signature).',
      inputSchema: {
        prevPack: z.record(z.string(), z.unknown()).describe('Baseline UnrealContentPack JSON object.'),
        nextPack: z.record(z.string(), z.unknown()).describe('Updated UnrealContentPack JSON object.'),
        detailed: z
          .boolean()
          .optional()
          .describe('Include per-ID added/removed/changed lists in the formatted summary (default: true).'),
      },
      outputSchema: diffUnrealPacksOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ prevPack, nextPack, detailed }) =>
      runToolSafely('diff_unreal_packs', async () => {
        const prevBounds = checkJsonPayloadBounds(prevPack, 'prevPack');
        if (!prevBounds.ok) {
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: prevBounds.code,
            message: prevBounds.message,
            hint: prevBounds.hint,
          });
        }
        const nextBounds = checkJsonPayloadBounds(nextPack, 'nextPack');
        if (!nextBounds.ok) {
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: nextBounds.code,
            message: nextBounds.message,
            hint: nextBounds.hint,
          });
        }
        if (prevBounds.bytes + nextBounds.bytes > MAX_INPUT_BYTES) {
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'INPUT_LIMIT_EXCEEDED',
            message: `Combined input size for "prevPack" and "nextPack" exceeds maximum serialized size (${MAX_INPUT_BYTES} bytes).`,
            hint: `Reduce the combined size of "prevPack" and "nextPack" to <= ${MAX_INPUT_BYTES} bytes and retry.`,
          });
        }
        if (prevBounds.nodes + nextBounds.nodes > MAX_TOTAL_NODES) {
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'INPUT_LIMIT_EXCEEDED',
            message: `Combined node count for "prevPack" and "nextPack" exceeds maximum (${MAX_TOTAL_NODES}).`,
            hint: `Reduce the combined node count of "prevPack" and "nextPack" to <= ${MAX_TOTAL_NODES} and retry.`,
          });
        }
        if (!isUnrealContentPackCandidate(prevPack)) {
          const message = 'Previous Unreal pack is missing a valid Meta object.';
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'DIFF_FAILED',
            message,
            hint: 'Re-export the previous pack or verify Meta.FormatVersion is present.',
            error: message,
          });
        }
        if (!isUnrealContentPackCandidate(nextPack)) {
          const message = 'Next Unreal pack is missing a valid Meta object.';
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'DIFF_FAILED',
            message,
            hint: 'Re-export the next pack or verify Meta.FormatVersion is present.',
            error: message,
          });
        }
        const diff = await diffPacks(prevPack, nextPack);
        if ('error' in diff) {
          return err({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'DIFF_FAILED',
            message: diff.error,
            hint:
              diff.hint ??
              'Pass two valid UnrealContentPack JSON objects containing Meta.FormatVersion (use migrate_unreal_pack first if versions differ).',
            error: diff.error,
          });
        }
        return ok({
          ok: true as const,
          diff,
          formatted: formatDiff(diff, detailed ?? true),
        });
      }),
  );

  // 7. create_starter_world
  server.registerTool(
    'create_starter_world',
    {
      title: 'Create Starter World',
      description:
        'Scaffold a schema-valid, three-exporter-ready starter WorldProject JSON object in-memory for a chosen authoring mode (dungeon, overworld/world, space, wilderness, ocean, district, interior).',
      inputSchema: {
        mode: z
          .enum(STARTER_MODE_INPUTS)
          .describe('Authoring scale mode (overworld is accepted as an alias for canonical world mode).'),
        id: z.string().min(1).max(MAX_STRING_ARG_LENGTH).optional().describe('Custom project ID (default: starter-<mode>).'),
        name: z.string().min(1).max(MAX_STRING_ARG_LENGTH).optional().describe('Custom project display name.'),
        genre: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe(`Optional genre override (supported: ${VALID_GENRES.join(', ')}).`),
      },
      outputSchema: createStarterWorldOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ mode, id, name, genre }) =>
      runToolSafely('create_starter_world', () => {
        if (genre !== undefined && !isValidGenre(genre.trim())) {
          const message = `Unsupported genre "${genre}". Supported genres: ${VALID_GENRES.join(', ')}.`;
          return err({
            ok: false,
            tool: 'create_starter_world',
            code: 'INVALID_GENRE',
            message,
            hint: `Choose one of the supported genres (${VALID_GENRES.join(', ')}) or omit "genre" to use the mode default.`,
            error: message,
          });
        }
        const project = createStarterWorld({
          mode: mode as StarterModeInput,
          id,
          name,
          genre,
        });
        const validation = validateProject(project);
        return ok({
          project,
          mode: project.mode,
          requestedMode: mode,
          schemaVersion: SCHEMA_VERSION,
          validation,
        });
      }),
  );

  // 8. import_world_forge_pack
  server.registerTool(
    'import_world_forge_pack',
    {
      title: 'Import Storyboard World Forge Pack',
      description:
        'Convert a Storyboard OS world-forge-pack (v1.x) JSON object purely in-memory into a schema-valid WorldProject with a structured FidelityReport and warnings for downstream validate_world, inspect_world, export_world, or open_world calls.',
      inputSchema: {
        pack: z
          .record(z.string(), z.unknown())
          .describe('Storyboard OS world-forge-pack v1.x JSON object to import into a WorldProject.'),
      },
      outputSchema: importWorldForgePackOutputSchema,
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ pack }) =>
      runToolSafely('import_world_forge_pack', () => {
        const bounds = checkJsonPayloadBounds(pack, 'pack');
        if (!bounds.ok) {
          return err({
            ok: false,
            tool: 'import_world_forge_pack',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const imported = importFromWorldForgePack(pack);
        if (!imported.success) {
          return err({
            ok: false,
            tool: 'import_world_forge_pack',
            code: 'INVALID_PACK',
            message: imported.message,
            hint: 'Pass a valid Storyboard OS world-forge-pack v1.x JSON object (format: "world-forge-pack", version: 1, schemaVersion: "1.x.y", projectId, source, zones, encounters, gates, playerStart).',
            errors: imported.errors,
          });
        }
        return ok({
          ok: true as const,
          format: 'world-forge-pack' as const,
          project: imported.project,
          schemaVersion: imported.project.schemaVersion ?? SCHEMA_VERSION,
          lossless: imported.lossless,
          warnings: imported.warnings,
          fidelityReport: imported.fidelityReport,
          validation: {
            valid: imported.isValid,
            errorCount: imported.validationErrors.length,
            errors: imported.validationErrors,
          },
        });
      }),
  );

  if (options?.workspace) {
    const store = new WorkspaceStore({
      limits: options.workspaceLimits,
      now: options.workspaceNow,
      evictLruOnCapacity: options.workspaceEvictLruOnCapacity,
    });
    registerWorkspaceTools(server, store, {
      pureReadOnlyAnnotations: PURE_READ_ONLY_ANNOTATIONS,
      mutateAnnotations: WORKSPACE_MUTATE_ANNOTATIONS,
      destructiveAnnotations: WORKSPACE_DESTRUCTIVE_ANNOTATIONS,
      maxInputBytes: MAX_INPUT_BYTES,
      maxStringArgLength: MAX_STRING_ARG_LENGTH,
      supportedProjectBundleVersion: SUPPORTED_PROJECT_BUNDLE_VERSION,
      exportOptionsSchema: exportOptionsInputSchema,
      okResult: ok,
      errorResult: err,
      runToolSafely,
      checkJsonPayloadBounds,
      inspectWorldProject,
      compileWorldExport,
    });

    const originalClose = server.close.bind(server);
    server.close = async () => {
      try {
        await originalClose();
      } finally {
        store.clear();
      }
    };
  }

  return server;
}
