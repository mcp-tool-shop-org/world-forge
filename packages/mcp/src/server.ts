// server.ts — Pure in-memory M8ven-compliant MCP stdio server for World Forge

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  advisoryValidation,
  AUTHORING_MODES,
  buildReviewSnapshot,
  isValidGenre,
  presentationAdvisories,
  SCHEMA_VERSION,
  stampProjectSchemaVersion,
  VALID_GENRES,
  validateProject,
  type WorldProject,
} from '@world-forge/schema';
import {
  checkAiRpgExportReadiness,
  exportToEngine,
  type ExportResult,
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

export const MCP_SERVER_NAME = '@world-forge/mcp';
export const MCP_SERVER_VERSION = SCHEMA_VERSION;

/**
 * Every tool on `@world-forge/mcp` is strictly pure and in-memory:
 * zero filesystem writes, zero shell execution, zero network access.
 */
export const PURE_READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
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
] as const;

export type WorldForgeMcpToolName = (typeof WORLD_FORGE_MCP_TOOLS)[number];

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

function jsonText(payload: unknown): string {
  return JSON.stringify(payload, null, 2);
}

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: jsonText(payload) }],
  };
}

function errorResult(payload: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: jsonText(payload) }],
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
        const keys = Object.keys(record);
        if (keys.length > limits.maxCollectionItems) {
          return {
            ok: false,
            code: 'INPUT_LIMIT_EXCEEDED',
            limit: 'maxCollectionItems',
            max: limits.maxCollectionItems,
            actual: keys.length,
            message: `Input "${label}" contains an object with ${keys.length} keys, exceeding limit (${limits.maxCollectionItems}).`,
            hint: `Reduce object key counts in "${label}" to <= ${limits.maxCollectionItems} keys and retry.`,
          };
        }
        bytes += 2 + (keys.length > 1 ? keys.length - 1 : 0);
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
        for (let i = keys.length - 1; i >= 0; i -= 1) {
          const key = keys[i];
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
          stack.push({ kind: 'visit', value: record[key], depth: depth + 1 });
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
      project: Record<string, unknown>;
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
 * or one-way export packs before WorldProject validation/inspection/export.
 */
export function unwrapProjectInput(raw: Record<string, unknown>): UnwrapProjectResult {
  const hasOwn = (key: string) => Object.hasOwn(raw, key);
  // 1. Starter Kit (.wfkit.json) / KitBundle envelope (including mixed { bundleVersion, kit, project })
  if (
    hasOwn('bundleVersion') &&
    (Array.isArray(raw.modes) ||
      hasOwn('presetRefs') ||
      hasOwn('guideHints') ||
      hasOwn('speedPanelPresets') ||
      hasOwn('kit'))
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: 'Received a Starter Kit (.wfkit.json) bundle envelope instead of a WorldProject.',
      hint: 'Pass the inner ".project" object from the kit, or provide a WorldProject / v1 .wfproject.json ProjectBundle.',
    };
  }

  // 2. ProjectBundle (.wfproject.json) envelope
  if (hasOwn('bundleVersion') && hasOwn('project')) {
    const version = raw.bundleVersion;
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > SUPPORTED_PROJECT_BUNDLE_VERSION
    ) {
      return {
        ok: false,
        code: 'UNSUPPORTED_ENVELOPE',
        message: `Unsupported ProjectBundle version: ${String(version)} (supported: 1..${SUPPORTED_PROJECT_BUNDLE_VERSION}).`,
        hint: 'Pass a v1 .wfproject.json ProjectBundle or extract and pass its inner ".project" WorldProject object directly.',
      };
    }
    if (!isPlainObject(raw.project)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_ENVELOPE',
        message: 'ProjectBundle envelope is missing a plain-object "project" field.',
        hint: 'Pass a valid .wfproject.json ProjectBundle with an object "project" field, or pass the WorldProject object directly.',
      };
    }
    return {
      ok: true,
      envelope: 'project-bundle',
      bundleVersion: version,
      project: raw.project,
    };
  }

  // 3. Unrecognized bundleVersion envelope
  if (hasOwn('bundleVersion')) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: 'Unrecognized World Forge bundle envelope (contains "bundleVersion" without a "project" object).',
      hint: 'Pass a WorldProject JSON object directly or a valid v1 .wfproject.json ProjectBundle ({ bundleVersion: 1, project: { ... } }).',
    };
  }

  // 4. One-way export pack envelopes mistakenly passed as WorldProject
  if (isPlainObject(raw.Meta) && Array.isArray(raw.Zones) && !hasOwn('zones')) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: 'Received an Unreal Engine 5 export pack instead of a WorldProject.',
      hint: 'Use migrate_unreal_pack or diff_unreal_packs for Unreal packs, or pass your original WorldProject / .wfproject.json file.',
    };
  }
  if (
    hasOwn('worldSceneTscn') ||
    (isPlainObject(raw.entities) && Object.hasOwn(raw.entities, 'byZone') && Array.isArray(raw.zones))
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: 'Received a Godot 4 export pack instead of a WorldProject.',
      hint: 'Godot export packs are one-way outputs; pass your original WorldProject / .wfproject.json file.',
    };
  }
  if (
    (hasOwn('contentPack') && !hasOwn('zones')) ||
    (hasOwn('packMeta') && hasOwn('manifest') && !hasOwn('zones'))
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_ENVELOPE',
      message: 'Received an AI RPG Engine export pack instead of a WorldProject.',
      hint: 'Pass your original WorldProject / .wfproject.json file instead of an exported content pack.',
    };
  }

  return {
    ok: true,
    envelope: 'world-project',
    project: raw,
  };
}

const INTERNAL_ERROR_MESSAGE = 'Unexpected internal error while executing tool.';

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!firstLine || /^at\s+/.test(firstLine)) {
    return INTERNAL_ERROR_MESSAGE;
  }
  return firstLine.length > 240 ? `${firstLine.slice(0, 237)}...` : firstLine;
}

/**
 * Wrap an MCP tool handler so unexpected runtime exceptions (including RangeError)
 * return a structured `isError: true` payload without leaking stack traces or large inputs.
 */
export async function runToolSafely<T>(
  toolName: WorldForgeMcpToolName,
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

export function inspectWorldProject(rawProject: Record<string, unknown>) {
  const project = rawProject as unknown as WorldProject;
  const snapshot = buildReviewSnapshot(project, { suppressUnknownPrefixWarnings: true });
  const aiRpgReadiness = checkAiRpgExportReadiness(project);
  const godotCheck = snapshot.validation.valid ? exportToGodot(project) : null;
  const unrealCheck = snapshot.validation.valid ? exportToUnreal(project) : null;
  const godotExporterErrors = godotCheck && !godotCheck.success ? godotCheck.errors : [];
  const unrealExporterErrors = unrealCheck && !unrealCheck.success ? unrealCheck.errors : [];
  const declaredSchemaVersion =
    typeof rawProject.schemaVersion === 'string' && rawProject.schemaVersion.trim().length > 0
      ? rawProject.schemaVersion.trim()
      : snapshot.schemaVersion;

  const ids = {
    zones: collectStringIds(rawProject.zones, 'id'),
    districts: collectStringIds(rawProject.districts, 'id'),
    regions: snapshot.regions.map((r) => r.id),
    connections: collectConnectionIds(rawProject.connections),
    entities: collectStringIds(rawProject.entityPlacements, 'entityId'),
    items: collectStringIds(rawProject.itemPlacements, 'itemId'),
    encounters: collectStringIds(rawProject.encounterAnchors, 'id'),
    dialogues: collectStringIds(rawProject.dialogues, 'id'),
    landmarks: collectStringIds(rawProject.landmarks, 'id'),
    spawns: collectStringIds(rawProject.spawnPoints, 'id'),
    strata: collectStringIds(rawProject.strata, 'id'),
    hazards: collectStringIds(rawProject.hazardDefinitions, 'id'),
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

/**
 * Create a configured World Forge MCP server instance with all 7 pure in-memory tools.
 */
export function createWorldForgeMcpServer(): McpServer {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });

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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, normalize, includeAdvisories, verbose }) =>
      runToolSafely('validate_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return errorResult({
            ok: false,
            tool: 'validate_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return errorResult({
            ok: false,
            tool: 'validate_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const target = normalize
          ? stampProjectSchemaVersion(unwrapped.project as unknown as WorldProject)
          : (unwrapped.project as unknown as WorldProject);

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

        return okResult({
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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, normalize }) =>
      runToolSafely('inspect_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return errorResult({
            ok: false,
            tool: 'inspect_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return errorResult({
            ok: false,
            tool: 'inspect_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const target = normalize
          ? (stampProjectSchemaVersion(unwrapped.project as unknown as WorldProject) as unknown as Record<string, unknown>)
          : unwrapped.project;
        return okResult({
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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async () => {
      return okResult(listExportTargets());
    },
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
        options: z
          .object({
            profile: z.enum(['release', 'debug']).optional().describe('AI RPG export profile (default: release).'),
            emitSchemaVersion: z.boolean().optional().describe('AI RPG: include schemaVersion on ContentPack (default: true).'),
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
          .optional()
          .describe('Optional target-specific exporter configuration.'),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, target, normalize, options }) =>
      runToolSafely('export_world', () => {
        const bounds = checkJsonPayloadBounds(project, 'project');
        if (!bounds.ok) {
          return errorResult({
            ok: false,
            tool: 'export_world',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        const unwrapped = unwrapProjectInput(project);
        if (!unwrapped.ok) {
          return errorResult({
            ok: false,
            tool: 'export_world',
            code: unwrapped.code,
            message: unwrapped.message,
            hint: unwrapped.hint,
          });
        }
        const worldProject = normalize
          ? stampProjectSchemaVersion(unwrapped.project as unknown as WorldProject)
          : (unwrapped.project as unknown as WorldProject);
        const envelopeMeta = {
          envelope: unwrapped.envelope,
          ...(unwrapped.bundleVersion !== undefined ? { bundleVersion: unwrapped.bundleVersion } : {}),
        };

        if (target === 'ai-rpg') {
          const result = exportToEngine(worldProject, {
            profile: options?.profile,
            emitSchemaVersion: options?.emitSchemaVersion,
          });
          if (!result.success) {
            return errorResult({
              ok: false,
              success: false,
              tool: 'export_world',
              code: 'EXPORT_FAILED',
              message: summarizeValidationErrors(
                result.errors,
                `AI RPG export failed with ${result.errors.length} error(s).`,
              ),
              hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and resolve all reported errors, encounterBlockers, and speakerBlockers before retrying export_world.',
              target,
              ...envelopeMeta,
              errors: result.errors,
              ...(result.encounterBlockers ? { encounterBlockers: result.encounterBlockers } : {}),
              ...(result.speakerBlockers ? { speakerBlockers: result.speakerBlockers } : {}),
            });
          }
          const files = buildAiRpgFileMap(result);
          return okResult({
            success: true,
            target,
            ...envelopeMeta,
            formatVersion: result.manifest.engineVersion,
            pack: result.contentPack,
            manifest: result.manifest,
            packMeta: result.packMeta,
            ...(result.debug ? { debug: result.debug } : {}),
            files,
            warnings: result.warnings,
            diagnostics: {
              contentHash: result.manifest.contentHash,
              fileCount: Object.keys(files).length,
              fidelity: result.fidelity,
            },
          });
        }

        if (target === 'godot') {
          const result = exportToGodot(worldProject, {
            includeWorldTscn: options?.includeWorldTscn,
            sceneUidPrefix: options?.sceneUidPrefix,
            joinGraph: options?.joinGraph,
          });
          if (!result.success) {
            return errorResult({
              ok: false,
              success: false,
              tool: 'export_world',
              code: 'EXPORT_FAILED',
              message: summarizeValidationErrors(
                result.errors,
                `Godot export failed with ${result.errors.length} error(s).`,
              ),
              hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and fix the reported errors before retrying Godot export.',
              target,
              ...envelopeMeta,
              errors: result.errors,
            });
          }
          const projectName = typeof unwrapped.project.name === 'string' ? unwrapped.project.name : '';
          const files = buildGodotFileMap(projectName, result);
          return okResult({
            success: true,
            target,
            ...envelopeMeta,
            formatVersion: GODOT_PACK_FORMAT_VERSION,
            pack: result.contentPack,
            files,
            warnings: result.warnings,
            diagnostics: {
              fileCount: Object.keys(files).length,
              hasWorldTscn: result.contentPack.worldSceneTscn.length > 0,
              fidelity: result.fidelity,
            },
          });
        }

        const result = exportToUnreal(worldProject, {
          tileSizeCm: options?.tileSizeCm,
          hism: options?.hism,
        });
        if (!result.success) {
          return errorResult({
            ok: false,
            success: false,
            tool: 'export_world',
            code: 'EXPORT_FAILED',
            message: summarizeValidationErrors(
              result.errors,
              `Unreal export failed with ${result.errors.length} error(s).`,
            ),
            hint: 'Run validate_world (or pass normalize: true for pre-v4.x projects) and fix the reported errors before retrying Unreal export.',
            target,
            ...envelopeMeta,
            errors: result.errors,
          });
        }
        const files = buildUnrealFileMap(result);
        return okResult({
          success: true,
          target,
          ...envelopeMeta,
          formatVersion: UNREAL_PACK_FORMAT_VERSION,
          pack: result.contentPack,
          files,
          warnings: result.warnings,
          diagnostics: {
            fileCount: Object.keys(files).length,
            tileSizeCm: result.contentPack.Meta.TileSizeCm,
            fidelity: result.fidelity,
          },
        });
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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ pack, targetVersion }) =>
      runToolSafely('migrate_unreal_pack', () => {
        const bounds = checkJsonPayloadBounds(pack, 'pack');
        if (!bounds.ok) {
          return errorResult({
            ok: false,
            tool: 'migrate_unreal_pack',
            code: bounds.code,
            message: bounds.message,
            hint: bounds.hint,
          });
        }
        if (!pack.Meta || typeof pack.Meta !== 'object' || Array.isArray(pack.Meta)) {
          const message = 'Unreal pack must contain a Meta object with a valid FormatVersion string.';
          return errorResult({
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
        const rawMeta = pack.Meta as Record<string, unknown>;
        const fromVersion = typeof rawMeta.FormatVersion === 'string' ? rawMeta.FormatVersion : '';
        const result = migrateUnrealPack(
          pack as unknown as UnrealContentPack,
          targetVersion ?? UNREAL_PACK_FORMAT_VERSION,
        );
        if (isMigrationError(result)) {
          return errorResult({
            ok: false,
            tool: 'migrate_unreal_pack',
            code: result.code || 'MIGRATION_FAILED',
            message: result.message,
            hint: `Ensure Meta.FormatVersion is a supported semver in the same major version as ${targetVersion ?? UNREAL_PACK_FORMAT_VERSION}, or re-export from WorldProject using export_world.`,
            error: result,
          });
        }
        return okResult({
          ok: true,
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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ prevPack, nextPack, detailed }) =>
      runToolSafely('diff_unreal_packs', async () => {
        const prevBounds = checkJsonPayloadBounds(prevPack, 'prevPack');
        if (!prevBounds.ok) {
          return errorResult({
            ok: false,
            tool: 'diff_unreal_packs',
            code: prevBounds.code,
            message: prevBounds.message,
            hint: prevBounds.hint,
          });
        }
        const nextBounds = checkJsonPayloadBounds(nextPack, 'nextPack');
        if (!nextBounds.ok) {
          return errorResult({
            ok: false,
            tool: 'diff_unreal_packs',
            code: nextBounds.code,
            message: nextBounds.message,
            hint: nextBounds.hint,
          });
        }
        if (prevBounds.bytes + nextBounds.bytes > MAX_INPUT_BYTES) {
          return errorResult({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'INPUT_LIMIT_EXCEEDED',
            message: `Combined input size for "prevPack" and "nextPack" exceeds maximum serialized size (${MAX_INPUT_BYTES} bytes).`,
            hint: `Reduce the combined size of "prevPack" and "nextPack" to <= ${MAX_INPUT_BYTES} bytes and retry.`,
          });
        }
        if (prevBounds.nodes + nextBounds.nodes > MAX_TOTAL_NODES) {
          return errorResult({
            ok: false,
            tool: 'diff_unreal_packs',
            code: 'INPUT_LIMIT_EXCEEDED',
            message: `Combined node count for "prevPack" and "nextPack" exceeds maximum (${MAX_TOTAL_NODES}).`,
            hint: `Reduce the combined node count of "prevPack" and "nextPack" to <= ${MAX_TOTAL_NODES} and retry.`,
          });
        }
        const diff = await diffPacks(
          prevPack as unknown as UnrealContentPack,
          nextPack as unknown as UnrealContentPack,
        );
        if ('error' in diff) {
          return errorResult({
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
        return okResult({
          ok: true,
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
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ mode, id, name, genre }) =>
      runToolSafely('create_starter_world', () => {
        if (genre !== undefined && !isValidGenre(genre.trim())) {
          const message = `Unsupported genre "${genre}". Supported genres: ${VALID_GENRES.join(', ')}.`;
          return errorResult({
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
        return okResult({
          project,
          mode: project.mode,
          requestedMode: mode,
          schemaVersion: SCHEMA_VERSION,
          validation,
        });
      }),
  );

  return server;
}
