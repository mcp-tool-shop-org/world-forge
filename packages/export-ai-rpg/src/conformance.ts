// conformance.ts — Thin, Node-only ContentPack conformance checker (F-be4e4ebc).
//
// Exposed ONLY via the `@world-forge/export-ai-rpg/conformance` subpath export.
// Intentionally NOT re-exported from `src/index.ts` so the default browser entry
// stays 100% free of `node:*` builtins and `@ai-rpg-engine/content-schema` runtime imports.
//
// Strictly thin pre-boot schema/gate/ref/hash/policy conformance:
// ZERO `new Engine()`, ZERO module instantiation, ZERO `bootContentPack` duplication
// (`ai-rpg-engine v4.2.0` owns `@ai-rpg-engine/modules/host` `bootContentPack`).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_PACK_KEYS,
  CORE_INTAKE_KEYS,
  EVALUATED_NOT_MAPPED_KEYS,
  MODULE_INTAKE_KEYS,
  SESSION_SCOPED_KEYS,
  UNROUTED_DECLARED_KEYS,
  computeContentHash as computeEngineContentHash,
  computeContentHashV2 as computeEngineContentHashV2,
  loadContent,
  runLoadGate,
  validateGameContent,
  validateRefs,
  type ContentPack as EngineContentPack,
  type GameContentRegistries,
  type GateContext,
  type GateResult,
  type LoadResult,
  type RefsResult,
} from '@ai-rpg-engine/content-schema';
import {
  computeContentHash as computeWorldForgeContentHash,
  computeContentHashV2 as computeWorldForgeContentHashV2,
} from './content-hash.js';
import type { ContentPack, ExportedManifest, ExportResult } from './export.js';
import type { FidelityReport } from './fidelity.js';

export interface ConformanceInput {
  contentPack: ContentPack;
  manifest?: ExportedManifest;
  fidelity?: FidelityReport;
}

export interface ConformanceOptions {
  /**
   * Engine version supplied to `runLoadGate`'s `engine-version` check.
   * Defaults to the installed `@ai-rpg-engine/content-schema` package version.
   */
  engineVersion?: string;
  /** Optional registered module IDs to check `manifest.modules` against in `runLoadGate`. */
  registeredModuleIds?: readonly string[];
  /** Optional external registries for `validateGameContent`. */
  registries?: GameContentRegistries;
}

export interface ConformanceHashCheck {
  ok: boolean;
  worldForgeHash: string;
  engineHash: string;
  manifestHash?: string;
  parityMatches: boolean;
  manifestMatches: boolean;
  message?: string;
}

export interface ConformanceSemanticCheck {
  ok: boolean;
  blockedCount: number;
  forbiddenKeys: string[];
  errors: string[];
}

export interface ConformanceRoutingInventory {
  presentNonEmptyKeys: string[];
  coreOrModuleKeys: string[];
  sessionScopedKeys: string[];
  evaluatedNotMappedKeys: string[];
  unroutedDeclaredKeys: string[];
  metadataKeys: string[];
  unknownKeys: string[];
}

export interface ConformanceReport {
  ok: boolean;
  engineSchemaVersion: string;
  gate: GateResult;
  load: LoadResult;
  refs: RefsResult;
  gameContent: RefsResult;
  hash: ConformanceHashCheck;
  semantic: ConformanceSemanticCheck;
  routing: ConformanceRoutingInventory;
  errors: string[];
  advisories: string[];
}

const ALLOWED_KEY_SET = new Set<string>(ALLOWED_PACK_KEYS);
const CORE_OR_MODULE_KEY_SET = new Set<string>([...CORE_INTAKE_KEYS, ...MODULE_INTAKE_KEYS]);
const SESSION_SCOPED_KEY_SET = new Set<string>(SESSION_SCOPED_KEYS);
const EVALUATED_NOT_MAPPED_KEY_SET = new Set<string>(Object.keys(EVALUATED_NOT_MAPPED_KEYS));
const UNROUTED_DECLARED_KEY_SET = new Set<string>(UNROUTED_DECLARED_KEYS.map(([key]) => key));
const METADATA_KEY_SET = new Set<string>(['schemaVersion', 'meta', 'manifest']);

let cachedContentSchemaVersion: string | undefined;

/**
 * Resolve the installed `@ai-rpg-engine/content-schema` package version by
 * walking upward from this module's directory.
 */
export function resolveInstalledContentSchemaVersion(): string {
  if (cachedContentSchemaVersion) return cachedContentSchemaVersion;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i++) {
    const candidate = join(dir, 'node_modules', '@ai-rpg-engine', 'content-schema', 'package.json');
    if (existsSync(candidate)) {
      const pkg = JSON.parse(readFileSync(candidate, 'utf-8')) as { version?: unknown };
      if (typeof pkg.version === 'string' && pkg.version.length > 0) {
        cachedContentSchemaVersion = pkg.version;
        return pkg.version;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Unable to locate installed @ai-rpg-engine/content-schema/package.json');
}

function buildRoutingInventory(pack: Record<string, unknown>): ConformanceRoutingInventory {
  const presentNonEmptyKeys: string[] = [];
  const coreOrModuleKeys: string[] = [];
  const sessionScopedKeys: string[] = [];
  const evaluatedNotMappedKeys: string[] = [];
  const unroutedDeclaredKeys: string[] = [];
  const metadataKeys: string[] = [];
  const unknownKeys: string[] = [];

  for (const key of Object.keys(pack).sort()) {
    const val = pack[key];
    if (val === undefined) continue;
    if (Array.isArray(val) && val.length === 0) continue;
    presentNonEmptyKeys.push(key);

    if (!ALLOWED_KEY_SET.has(key)) {
      unknownKeys.push(key);
    } else if (CORE_OR_MODULE_KEY_SET.has(key)) {
      coreOrModuleKeys.push(key);
    } else if (SESSION_SCOPED_KEY_SET.has(key)) {
      sessionScopedKeys.push(key);
    } else if (EVALUATED_NOT_MAPPED_KEY_SET.has(key)) {
      evaluatedNotMappedKeys.push(key);
    } else if (UNROUTED_DECLARED_KEY_SET.has(key)) {
      unroutedDeclaredKeys.push(key);
    } else if (METADATA_KEY_SET.has(key)) {
      metadataKeys.push(key);
    } else {
      unroutedDeclaredKeys.push(key);
    }
  }

  return {
    presentNonEmptyKeys,
    coreOrModuleKeys,
    sessionScopedKeys,
    evaluatedNotMappedKeys,
    unroutedDeclaredKeys,
    metadataKeys,
    unknownKeys,
  };
}

/**
 * Verify an exported `ContentPack` (or full `ExportResult`) against
 * `@ai-rpg-engine/content-schema` (`runLoadGate`, `loadContent`, `validateRefs`,
 * `validateGameContent`), byte-exact `computeContentHash` parity, semantic-policy
 * invariants, and key-routing classification.
 *
 * Pre-boot schema conformance ONLY — does NOT construct `Engine` or boot a
 * simulation runtime (`ai-rpg-engine v4.2.0` owns `@ai-rpg-engine/modules/host`
 * `bootContentPack`).
 */
export function checkContentPackConformance(
  input: ExportResult | ConformanceInput,
  options?: ConformanceOptions,
): ConformanceReport {
  const engineSchemaVersion = options?.engineVersion ?? resolveInstalledContentSchemaVersion();
  const packRecord = (input.contentPack ?? {}) as unknown as Record<string, unknown>;
  const enginePack = input.contentPack as unknown as EngineContentPack;

  // (a) Load gate: ALLOWED_PACK_KEYS, engine-version, content-hash, optional module-ids
  const gateCtx: GateContext = {
    engineVersion: engineSchemaVersion,
    ...(options?.registeredModuleIds ? { registeredModuleIds: options.registeredModuleIds } : {}),
    ...(input.manifest ? { manifest: input.manifest } : {}),
  };
  const gate = runLoadGate(enginePack, gateCtx);

  // (b) Structural / per-element content validation
  const load = loadContent(enginePack);

  // (c) Cross-reference validation (separate errors vs advisories)
  const refs = validateRefs(enginePack);
  const gameContent = validateGameContent(enginePack, options?.registries);

  // (d) Byte-exact contentHash parity across World Forge hasher, engine hasher, and manifest
  const manifestHash = typeof input.manifest?.contentHash === 'string' ? input.manifest.contentHash : undefined;
  const isLegacyV1Manifest = manifestHash !== undefined && manifestHash.startsWith('sha256:');
  const worldForgeHash = isLegacyV1Manifest
    ? computeWorldForgeContentHash(input.contentPack)
    : computeWorldForgeContentHashV2(input.contentPack);
  const engineHash = isLegacyV1Manifest
    ? computeEngineContentHash(enginePack)
    : computeEngineContentHashV2(enginePack);
  const parityMatches = worldForgeHash === engineHash;
  const manifestMatches = manifestHash === undefined ? true : manifestHash === engineHash;
  const hashMessages: string[] = [];
  if (!parityMatches) {
    hashMessages.push(
      `Content hash divergence: World Forge computed '${worldForgeHash}', but @ai-rpg-engine/content-schema computed '${engineHash}'.`,
    );
  }
  if (!manifestMatches) {
    hashMessages.push(
      `Manifest contentHash mismatch: manifest declares '${manifestHash}', but @ai-rpg-engine/content-schema computed '${engineHash}'.`,
    );
  }
  const hash: ConformanceHashCheck = {
    ok: parityMatches && manifestMatches,
    worldForgeHash,
    engineHash,
    ...(manifestHash !== undefined ? { manifestHash } : {}),
    parityMatches,
    manifestMatches,
    ...(hashMessages.length > 0 ? { message: hashMessages.join(' ') } : {}),
  };

  // (e) Semantic-policy & forbidden-key invariants
  const forbiddenKeys = Object.keys(packRecord)
    .filter((k) => !ALLOWED_KEY_SET.has(k))
    .sort();
  const verdictBlockedCount = (input.fidelity?.policyVerdicts ?? []).filter(
    (v) => v.effectiveAction === 'blocked',
  ).length;
  const summaryBlockedCount = input.fidelity?.policySummary?.blocked ?? 0;
  const blockedCount = Math.max(verdictBlockedCount, summaryBlockedCount);
  const semanticErrors: string[] = [];
  if (forbiddenKeys.length > 0) {
    semanticErrors.push(
      `ContentPack carries top-level key(s) outside ALLOWED_PACK_KEYS: ${forbiddenKeys.map((k) => `'${k}'`).join(', ')}.`,
    );
  }
  if (blockedCount > 0) {
    semanticErrors.push(
      `FidelityReport contains ${blockedCount} unconsented blocked semantic-policy verdict(s).`,
    );
  }
  const semantic: ConformanceSemanticCheck = {
    ok: semanticErrors.length === 0,
    blockedCount,
    forbiddenKeys,
    errors: semanticErrors,
  };

  // (f) Key-routing inventory
  const routing = buildRoutingInventory(packRecord);

  // Aggregate unique error & advisory messages
  const errors: string[] = [];
  const seenErrors = new Set<string>();
  const addError = (msg: string) => {
    if (!seenErrors.has(msg)) {
      seenErrors.add(msg);
      errors.push(msg);
    }
  };

  for (const e of gate.errors) addError(`[gate:${e.path}] ${e.message}`);
  for (const e of load.errors) addError(`[load:${e.path}] ${e.message}`);
  for (const e of refs.errors) addError(`[refs:${e.path}] ${e.message}`);
  for (const e of gameContent.errors) addError(`[gameContent:${e.path}] ${e.message}`);
  for (const msg of hashMessages) addError(`[hash] ${msg}`);
  for (const msg of semanticErrors) addError(`[semantic] ${msg}`);

  const advisories: string[] = [];
  const seenAdvisories = new Set<string>();
  const addAdvisory = (msg: string) => {
    if (!seenAdvisories.has(msg)) {
      seenAdvisories.add(msg);
      advisories.push(msg);
    }
  };
  for (const a of gate.advisories) addAdvisory(`[gate:${a.path}] ${a.message}`);
  for (const a of refs.advisories) addAdvisory(`[refs:${a.path}] ${a.message}`);
  for (const a of gameContent.advisories) addAdvisory(`[gameContent:${a.path}] ${a.message}`);

  const ok =
    gate.ok &&
    load.ok &&
    refs.ok &&
    gameContent.ok &&
    hash.ok &&
    semantic.ok;

  return {
    ok,
    engineSchemaVersion,
    gate,
    load,
    refs,
    gameContent,
    hash,
    semantic,
    routing,
    errors,
    advisories,
  };
}

/** Format a human-readable summary of a {@link ConformanceReport} for CLI output. */
export function formatConformanceReport(report: ConformanceReport): string {
  const lines: string[] = [];
  lines.push(
    `Conformance (${report.ok ? 'PASS' : 'FAIL'}, @ai-rpg-engine/content-schema ${report.engineSchemaVersion}):`,
  );
  lines.push(`  Load gate: ${report.gate.ok ? 'ok' : `FAILED (${report.gate.errors.length} error(s))`}`);
  lines.push(`  Schema load: ${report.load.ok ? 'ok' : `FAILED (${report.load.errors.length} error(s))`}`);
  lines.push(
    `  Cross-refs: ${report.refs.ok && report.gameContent.ok ? 'ok' : `FAILED (${report.refs.errors.length + report.gameContent.errors.length} error(s))`}` +
      (report.advisories.length > 0 ? ` (${report.advisories.length} advisory/advisories)` : ''),
  );
  lines.push(`  Hash parity: ${report.hash.ok ? `ok (${report.hash.engineHash})` : `FAILED — ${report.hash.message}`}`);
  lines.push(
    `  Semantic invariants: ${report.semantic.ok ? 'ok' : `FAILED (${report.semantic.errors.length} error(s))`}`,
  );
  lines.push('  Key routing inventory (present non-empty keys):');
  lines.push(`    core/module intake (${report.routing.coreOrModuleKeys.length}): ${report.routing.coreOrModuleKeys.join(', ') || '(none)'}`);
  lines.push(`    session-scoped (${report.routing.sessionScopedKeys.length}): ${report.routing.sessionScopedKeys.join(', ') || '(none)'}`);
  lines.push(`    evaluated-not-mapped (${report.routing.evaluatedNotMappedKeys.length}): ${report.routing.evaluatedNotMappedKeys.join(', ') || '(none)'}`);
  lines.push(`    unrouted-declared (${report.routing.unroutedDeclaredKeys.length}): ${report.routing.unroutedDeclaredKeys.join(', ') || '(none)'}`);
  if (report.routing.unknownKeys.length > 0) {
    lines.push(`    unknown/forbidden (${report.routing.unknownKeys.length}): ${report.routing.unknownKeys.join(', ')}`);
  }
  return lines.join('\n');
}
