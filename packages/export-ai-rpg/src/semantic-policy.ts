// semantic-policy.ts — Browser-safe Scoped 4-Tier Semantic Mapping Policy
// for WorldProject → ai-rpg-engine ContentPack exports (F-e6269d7d, 6015fe44, ad7d3059).
//
// Strictly browser-safe: zero `node:*` imports and zero runtime `@ai-rpg-engine/*` imports.

import type { WorldProject } from '@world-forge/schema';
import { parseSpawnCondition } from '@world-forge/schema';
import type { FidelityDomain } from './fidelity.js';

/**
 * Declarative runtime capability contract mirrored from
 * `@ai-rpg-engine/content-schema`'s `ENGINE_CAPABILITIES` (4.3.0).
 *
 * Kept strictly browser-safe here with zero runtime `@ai-rpg-engine/*` imports;
 * `__tests__/engine-deps-3x.test.ts` imports the live `ENGINE_CAPABILITIES`
 * from `@ai-rpg-engine/content-schema` and asserts exact deep equality.
 */
export type EngineCapabilities = {
  /** Minimum engine version guaranteeing these runtime capabilities. */
  readonly engineVersion: string;
  /** Per-edge traversal gates (`ZoneState.edgeGates` / `exits[].condition` / `connections[].condition`). */
  readonly directedEdgeGates: boolean;
  /** Movement-time enforcement of `hazardDefinitions[].passable` (`never` | `flying-only`). */
  readonly hazardPassability: boolean;
  /** Deferred runtime evaluation of `placements[].spawnCondition` via `world-spawns`. */
  readonly conditionalEntitySpawns: boolean;
  /** Deferred runtime reveal of hidden / conditional `itemPlacements[]` via `world-spawns`. */
  readonly hiddenItemSpawns: boolean;
  /** Load-gate advisory handling of `GameManifest.optionalModules` without blocking boot. */
  readonly optionalModules: boolean;
};

/**
 * Browser-safe static mirror of `@ai-rpg-engine/content-schema`'s
 * `ENGINE_CAPABILITIES` (engine 4.3.0). Guarded by Node-side deep-equality
 * drift test in `__tests__/engine-deps-3x.test.ts`.
 */
export const ENGINE_CAPABILITIES: EngineCapabilities = Object.freeze({
  engineVersion: '4.3.0',
  directedEdgeGates: true,
  hazardPassability: true,
  conditionalEntitySpawns: true,
  hiddenItemSpawns: true,
  optionalModules: true,
});

/** Capability map for legacy ai-rpg-engine 4.0.0/4.1.1 hosts (pre-4.3.0 un-enforced gaps). */
export const LEGACY_ENGINE_CAPABILITIES_4_0: EngineCapabilities = Object.freeze({
  engineVersion: '4.0.0',
  directedEdgeGates: false,
  hazardPassability: false,
  conditionalEntitySpawns: false,
  hiddenItemSpawns: false,
  optionalModules: false,
});

type EngineCapabilityFlag = Exclude<keyof EngineCapabilities, 'engineVersion'>;

const MAPPING_CAPABILITY_KEY: Partial<Record<SemanticMappingId, EngineCapabilityFlag>> = {
  'zone.gated-edge-in-neighbors': 'directedEdgeGates',
  'hazard.passable-uncalled-in-engine': 'hazardPassability',
  'entity.spawn-condition-ignored': 'conditionalEntitySpawns',
  'item.hidden-spawn-condition-ignored': 'hiddenItemSpawns',
};

/**
 * True when `mappingId` is natively enforced by the target `capabilities`
 * (e.g. `ai-rpg-engine@4.3.0` enforces directed edge gates, hazard passability,
 * conditional entity spawns, and hidden item spawns).
 */
export function isMappingPreservedByEngine(
  mappingId: SemanticMappingId,
  capabilities: EngineCapabilities = ENGINE_CAPABILITIES,
): boolean {
  const key = MAPPING_CAPABILITY_KEY[mappingId];
  return key !== undefined && capabilities[key] === true;
}

/**
 * The 4 policy tiers controlling how semantic mismatches or un-enforced
 * runtime behaviors are handled during AI RPG Engine export.
 *
 * - `'preserve'` — Require faithful runtime preservation. When the target
 *   engine's {@link ENGINE_CAPABILITIES} natively supports the feature, it
 *   resolves as `'preserved'`; for active lossy mappings (e.g.
 *   `district.safety-to-surveillance`, `item.hidden-to-contraband`,
 *   `item.consumable-to-trinket`) or unsupported legacy engine targets,
 *   triggering `'preserve'` fails closed with a blocker.
 * - `'approximate-with-scoped-consent'` — Allow the lossy wire mapping ONLY
 *   when the mapping ID is explicitly listed in `allowApproximations` (or
 *   under the backward-compatible `'legacy'` preset); otherwise block export.
 * - `'drop-with-ledger'` — Omit or prune the approximated target mutation
 *   cleanly (fail-closed on the wire) and record a `'dropped'` verdict +
 *   fidelity ledger entry.
 * - `'block'` — Refuse export with a structured {@link SemanticPolicyBlocker}.
 */
export type SemanticPolicyTier =
  | 'preserve'
  | 'approximate-with-scoped-consent'
  | 'drop-with-ledger'
  | 'block';

/** Built-in policy presets. `'legacy'` preserves 100% backward-compatible wire output. */
export type SemanticPolicyPreset = 'legacy' | 'strict';

/** Alias for {@link SemanticPolicyPreset} used in CLI/readiness APIs. */
export type SemanticPolicyMode = SemanticPolicyPreset;

export const SEMANTIC_POLICY_TIERS = [
  'preserve',
  'approximate-with-scoped-consent',
  'drop-with-ledger',
  'block',
] as const;

export const SEMANTIC_POLICY_PRESETS = ['legacy', 'strict'] as const;

/**
 * Closed set of audited WorldProject → ai-rpg-engine@4.0.0/4.1.1 semantic edges.
 *
 * - `'district.safety-to-surveillance'` (F-c0812070): `districts[].baseMetrics.safety` -> `surveillance`
 * - `'item.hidden-to-contraband'` (F-00bb820e): `itemPlacements[].hidden: true` -> `provenance.flags: ['contraband']`
 * - `'item.hidden-spawn-condition-ignored'` (F-00bb820e): hidden entity-container `itemPlacements[]` granted unconditionally at boot (`intake.ts:805-845`)
 * - `'item.consumable-to-trinket'` (F-89674a94): `itemPlacements[].slot: 'consumable'` -> `'trinket'`
 * - `'zone.gated-edge-in-neighbors'` (F-6e92770a): per-edge `zones[].exits[].condition` / `connections[].condition` bypassed by flat `zones[].neighbors[]` (`traversal-core.ts:58-77`)
 * - `'hazard.passable-uncalled-in-engine'`: `hazardDefinitions[].passable: 'never' | 'flying-only'` uncalled (`hazardBlocksEntry()` has zero callers in `traversal-core.ts`)
 * - `'entity.spawn-condition-ignored'`: `entityPlacements[].spawnCondition` ignored at boot (`intake.ts:709-720`)
 */
export const SEMANTIC_MAPPING_IDS = [
  'district.safety-to-surveillance',
  'item.hidden-to-contraband',
  'item.hidden-spawn-condition-ignored',
  'item.consumable-to-trinket',
  'zone.gated-edge-in-neighbors',
  'hazard.passable-uncalled-in-engine',
  'entity.spawn-condition-ignored',
] as const;

export type SemanticMappingId = (typeof SEMANTIC_MAPPING_IDS)[number];

const MAPPING_ID_SET = new Set<string>(SEMANTIC_MAPPING_IDS);
const POLICY_TIER_SET = new Set<string>(SEMANTIC_POLICY_TIERS);
const POLICY_PRESET_SET = new Set<string>(SEMANTIC_POLICY_PRESETS);

export function isSemanticMappingId(value: string): value is SemanticMappingId {
  return MAPPING_ID_SET.has(value);
}

export function isSemanticPolicyTier(value: string): value is SemanticPolicyTier {
  return POLICY_TIER_SET.has(value);
}

export function isSemanticPolicyPreset(value: string): value is SemanticPolicyPreset {
  return POLICY_PRESET_SET.has(value);
}

/** Fine-grained semantic policy configuration passed via `ExportOptions.semanticPolicy`. */
export interface SemanticPolicyConfig {
  /** Base preset (`'legacy'` or `'strict'`). Defaults to `'legacy'` when omitted without `defaultTier`. */
  preset?: SemanticPolicyPreset;
  /** Override the default tier for every mapping not explicitly listed in `rules`. */
  defaultTier?: SemanticPolicyTier;
  /** Per-mapping tier overrides. Explicit rules take precedence over `preset` and `defaultTier`. */
  rules?: Partial<Record<SemanticMappingId, SemanticPolicyTier>>;
  /**
   * Scoped consent list for approximations. Under `'strict'` (unless a mapping
   * is explicitly pinned in `rules` or `defaultTier`), listing a mapping ID
   * here permits that specific approximation with an audited verdict. Under
   * `'approximate-with-scoped-consent'`, only listed mapping IDs are permitted.
   */
  allowApproximations?: readonly SemanticMappingId[];
  /**
   * Override target engine capabilities (defaults to {@link ENGINE_CAPABILITIES}
   * for `ai-rpg-engine@4.3.0`). Pass {@link LEGACY_ENGINE_CAPABILITIES_4_0}
   * when explicitly targeting legacy 4.0.0/4.1.1 hosts.
   */
  capabilities?: Partial<EngineCapabilities>;
}

export type SemanticPolicyInput = SemanticPolicyPreset | SemanticPolicyConfig;

export type SemanticPolicyAction = 'preserved' | 'approximated' | 'dropped' | 'blocked';

export interface ResolvedSemanticPolicy {
  mode: SemanticPolicyPreset | 'custom';
  tiers: Record<SemanticMappingId, SemanticPolicyTier>;
  allowApproximations: ReadonlySet<SemanticMappingId>;
  /** Mappings using implicit legacy compatibility (no consent required, never blocks). */
  legacyImplicitMappings: ReadonlySet<SemanticMappingId>;
  /** Mappings whose tier came from `'strict'` preset default (so `allowApproximations` grants scoped consent). */
  strictPresetDefaultMappings: ReadonlySet<SemanticMappingId>;
  /** Target engine runtime capabilities driving preserved-vs-gap policy evaluation. */
  capabilities: EngineCapabilities;
}

export interface SemanticPolicyVerdict {
  mappingId: SemanticMappingId;
  configuredTier: SemanticPolicyTier;
  effectiveAction: SemanticPolicyAction;
  consented: boolean;
  domain: FidelityDomain;
  entityId?: string;
  fieldPath: string;
  message: string;
  runtimeImpact: string;
  remediation: string;
}

export interface SemanticPolicyBlocker {
  mappingId: SemanticMappingId;
  tier: SemanticPolicyTier;
  domain: FidelityDomain;
  entityId?: string;
  fieldPath: string;
  message: string;
  runtimeImpact: string;
  remediation: string;
}

export interface SemanticPolicySummary {
  mode: SemanticPolicyPreset | 'custom';
  total: number;
  preserved: number;
  approximated: number;
  dropped: number;
  blocked: number;
  byMapping: Partial<Record<SemanticMappingId, number>>;
}

export interface SemanticPolicyEvaluation {
  policy: ResolvedSemanticPolicy;
  verdicts: SemanticPolicyVerdict[];
  blockers: SemanticPolicyBlocker[];
  summary: SemanticPolicySummary;
}

const STRICT_DEFAULT_TIERS: Record<SemanticMappingId, SemanticPolicyTier> = {
  'district.safety-to-surveillance': 'block',
  'item.hidden-to-contraband': 'block',
  'item.consumable-to-trinket': 'block',
  'zone.gated-edge-in-neighbors': 'block',
  'hazard.passable-uncalled-in-engine': 'block',
  'item.hidden-spawn-condition-ignored': 'drop-with-ledger',
  'entity.spawn-condition-ignored': 'drop-with-ledger',
};

/**
 * Resolve a preset string or partial {@link SemanticPolicyConfig} into a
 * normalized {@link ResolvedSemanticPolicy} covering all {@link SEMANTIC_MAPPING_IDS}.
 */
export function resolveSemanticPolicy(input?: SemanticPolicyInput): ResolvedSemanticPolicy {
  const tiers = {} as Record<SemanticMappingId, SemanticPolicyTier>;
  const legacyImplicitMappings = new Set<SemanticMappingId>();
  const strictPresetDefaultMappings = new Set<SemanticMappingId>();

  if (input === undefined || input === 'legacy') {
    for (const id of SEMANTIC_MAPPING_IDS) {
      tiers[id] = 'approximate-with-scoped-consent';
      legacyImplicitMappings.add(id);
    }
    return {
      mode: 'legacy',
      tiers,
      allowApproximations: new Set(),
      legacyImplicitMappings,
      strictPresetDefaultMappings,
      capabilities: ENGINE_CAPABILITIES,
    };
  }

  if (input === 'strict') {
    for (const id of SEMANTIC_MAPPING_IDS) {
      tiers[id] = STRICT_DEFAULT_TIERS[id];
      strictPresetDefaultMappings.add(id);
    }
    return {
      mode: 'strict',
      tiers,
      allowApproximations: new Set(),
      legacyImplicitMappings,
      strictPresetDefaultMappings,
      capabilities: ENGINE_CAPABILITIES,
    };
  }

  const preset = input.preset;
  const defaultTier = input.defaultTier;
  const rules = input.rules ?? {};
  const allowApproximations = new Set<SemanticMappingId>(input.allowApproximations ?? []);
  const capabilities: EngineCapabilities = input.capabilities
    ? Object.freeze({ ...ENGINE_CAPABILITIES, ...input.capabilities })
    : ENGINE_CAPABILITIES;

  const hasExplicitRules = Object.keys(rules).length > 0;
  const mode: SemanticPolicyPreset | 'custom' =
    defaultTier !== undefined
      ? 'custom'
      : preset === 'strict'
        ? hasExplicitRules || allowApproximations.size > 0
          ? 'strict'
          : 'strict'
        : preset === 'legacy' && !hasExplicitRules
          ? 'legacy'
          : hasExplicitRules || allowApproximations.size > 0
            ? 'custom'
            : 'legacy';

  for (const id of SEMANTIC_MAPPING_IDS) {
    const ruleTier = rules[id];
    if (ruleTier !== undefined) {
      tiers[id] = ruleTier;
      continue;
    }
    if (defaultTier !== undefined) {
      tiers[id] = defaultTier;
      continue;
    }
    if (preset === 'strict') {
      tiers[id] = STRICT_DEFAULT_TIERS[id];
      strictPresetDefaultMappings.add(id);
      continue;
    }
    tiers[id] = 'approximate-with-scoped-consent';
    legacyImplicitMappings.add(id);
  }

  return {
    mode,
    tiers,
    allowApproximations,
    legacyImplicitMappings,
    strictPresetDefaultMappings,
    capabilities,
  };
}

/**
 * Determine the effective action for a triggered semantic mapping under a
 * resolved policy.
 */
export function resolveMappingAction(
  policy: ResolvedSemanticPolicy,
  mappingId: SemanticMappingId,
): { configuredTier: SemanticPolicyTier; effectiveAction: SemanticPolicyAction; consented: boolean } {
  const configuredTier = policy.tiers[mappingId];
  if (isMappingPreservedByEngine(mappingId, policy.capabilities)) {
    return { configuredTier, effectiveAction: 'preserved', consented: false };
  }
  const explicitConsent = policy.allowApproximations.has(mappingId);

  if (configuredTier === 'preserve') {
    return { configuredTier, effectiveAction: 'blocked', consented: false };
  }
  if (configuredTier === 'block') {
    if (explicitConsent && policy.strictPresetDefaultMappings.has(mappingId)) {
      return { configuredTier, effectiveAction: 'approximated', consented: true };
    }
    return { configuredTier, effectiveAction: 'blocked', consented: false };
  }
  if (configuredTier === 'drop-with-ledger') {
    if (explicitConsent && policy.strictPresetDefaultMappings.has(mappingId)) {
      return { configuredTier, effectiveAction: 'approximated', consented: true };
    }
    return { configuredTier, effectiveAction: 'dropped', consented: false };
  }
  // configuredTier === 'approximate-with-scoped-consent'
  if (explicitConsent) {
    return { configuredTier, effectiveAction: 'approximated', consented: true };
  }
  if (policy.legacyImplicitMappings.has(mappingId)) {
    return { configuredTier, effectiveAction: 'approximated', consented: false };
  }
  return { configuredTier, effectiveAction: 'blocked', consented: false };
}

/**
 * Compute per-edge gated-neighbor findings for a project. Shared between
 * `evaluateSemanticPolicy` and `convertZones` so both agree on exact edges
 * and fail-open neighbor pruning under `'drop-with-ledger'`.
 */
export interface GatedEdgeFinding {
  fromZoneId: string;
  targetZoneId: string;
  fieldPath: string;
  sourceKind: 'exit' | 'connection';
  condition: string;
  inNeighbors: boolean;
  targetHasEntryGate: boolean;
  /** True when `targetZoneId` appears in `fromZone.neighbors[]` with NO unconditional edge and NO target `entryGate`. */
  failOpenBypass: boolean;
  /** True when `targetZoneId` is missing from `fromZone.neighbors[]` (unreachable in `traversal-core.ts`). */
  unreachableFromNeighbors: boolean;
  /** True when every edge from `fromZoneId` to `targetZoneId` is gated (safe to prune from `neighbors[]` under `drop-with-ledger`). */
  gatedOnly: boolean;
}

function isNonTrivialCondition(raw: string | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  const parsed = parseSpawnCondition(trimmed);
  if (!parsed) return false;
  return parsed.type !== 'always';
}

export function findGatedEdgeFindings(project: WorldProject): GatedEdgeFinding[] {
  const zonesById = new Map(project.zones.map((z) => [z.id, z]));
  const unconditionalPairs = new Set<string>();
  const explicitExits = new Set<string>();

  for (const z of project.zones) {
    for (const e of z.exits ?? []) {
      explicitExits.add(`${z.id}\0${e.targetZoneId}`);
      if (!isNonTrivialCondition(e.condition)) {
        unconditionalPairs.add(`${z.id}\0${e.targetZoneId}`);
      }
    }
  }
  for (const c of project.connections ?? []) {
    if (!isNonTrivialCondition(c.condition)) {
      unconditionalPairs.add(`${c.fromZoneId}\0${c.toZoneId}`);
      if (c.bidirectional) {
        unconditionalPairs.add(`${c.toZoneId}\0${c.fromZoneId}`);
      }
    }
  }

  const findings: GatedEdgeFinding[] = [];
  const seenKey = new Set<string>();

  const pushFinding = (
    fromZoneId: string,
    targetZoneId: string,
    fieldPath: string,
    sourceKind: 'exit' | 'connection',
    condition: string,
  ) => {
    const dedupe = `${sourceKind}\0${fromZoneId}\0${targetZoneId}`;
    if (seenKey.has(dedupe)) return;
    seenKey.add(dedupe);

    const fromZone = zonesById.get(fromZoneId);
    if (!fromZone) return;
    const targetZone = zonesById.get(targetZoneId);
    const inNeighbors = fromZone.neighbors.includes(targetZoneId);
    const targetHasEntryGate = Boolean(
      targetZone?.entryGate &&
        Array.isArray(targetZone.entryGate.conditions) &&
        targetZone.entryGate.conditions.some((cond) => parseSpawnCondition(cond) !== null),
    );
    const failOpenBypass = inNeighbors && !targetHasEntryGate;
    const unreachableFromNeighbors = !inNeighbors;

    if (!failOpenBypass && !unreachableFromNeighbors) {
      return;
    }

    findings.push({
      fromZoneId,
      targetZoneId,
      fieldPath,
      sourceKind,
      condition,
      inNeighbors,
      targetHasEntryGate,
      failOpenBypass,
      unreachableFromNeighbors,
      gatedOnly: !unconditionalPairs.has(`${fromZoneId}\0${targetZoneId}`),
    });
  };

  for (const z of project.zones) {
    for (const e of z.exits ?? []) {
      if (isNonTrivialCondition(e.condition)) {
        pushFinding(
          z.id,
          e.targetZoneId,
          `zones.${z.id}.exits.${e.targetZoneId}.condition`,
          'exit',
          e.condition,
        );
      }
    }
  }

  for (const c of project.connections ?? []) {
    if (isNonTrivialCondition(c.condition)) {
      pushFinding(
        c.fromZoneId,
        c.toZoneId,
        `connections.${c.fromZoneId}->${c.toZoneId}.condition`,
        'connection',
        c.condition,
      );
      // ad7d3059: skip leaking a bidirectional connection's forward condition onto
      // a reverse edge that already declares an explicit zone exit.
      if (c.bidirectional && !explicitExits.has(`${c.toZoneId}\0${c.fromZoneId}`)) {
        pushFinding(
          c.toZoneId,
          c.fromZoneId,
          `connections.${c.fromZoneId}->${c.toZoneId}.condition`,
          'connection',
          c.condition,
        );
      }
    }
  }

  return findings;
}

export function summarizePolicyVerdicts(
  mode: SemanticPolicyPreset | 'custom',
  verdicts: readonly SemanticPolicyVerdict[],
): SemanticPolicySummary {
  let preserved = 0;
  let approximated = 0;
  let dropped = 0;
  let blocked = 0;
  const byMapping: Partial<Record<SemanticMappingId, number>> = {};

  for (const v of verdicts) {
    if (v.effectiveAction === 'preserved') preserved++;
    else if (v.effectiveAction === 'approximated') approximated++;
    else if (v.effectiveAction === 'dropped') dropped++;
    else blocked++;
    byMapping[v.mappingId] = (byMapping[v.mappingId] ?? 0) + 1;
  }

  return {
    mode,
    total: verdicts.length,
    preserved,
    approximated,
    dropped,
    blocked,
    byMapping,
  };
}

/**
 * Inspect a {@link WorldProject} against the Scoped 4-Tier Semantic Mapping Policy
 * without running full pack assembly. Used by both `checkAiRpgExportReadiness`
 * and `exportToEngine` so readiness checks and actual exports always agree.
 */
export function evaluateSemanticPolicy(
  project: WorldProject,
  input?: SemanticPolicyInput,
): SemanticPolicyEvaluation {
  const policy = resolveSemanticPolicy(input);
  const verdicts: SemanticPolicyVerdict[] = [];
  const blockers: SemanticPolicyBlocker[] = [];

  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    return {
      policy,
      verdicts,
      blockers,
      summary: summarizePolicyVerdicts(policy.mode, verdicts),
    };
  }

  const record = (args: {
    mappingId: SemanticMappingId;
    domain: FidelityDomain;
    entityId?: string;
    fieldPath: string;
    message: string;
    runtimeImpact: string;
    remediation: string;
  }) => {
    const { configuredTier, effectiveAction, consented } = resolveMappingAction(policy, args.mappingId);
    const verdict: SemanticPolicyVerdict = {
      mappingId: args.mappingId,
      configuredTier,
      effectiveAction,
      consented,
      domain: args.domain,
      ...(args.entityId !== undefined ? { entityId: args.entityId } : {}),
      fieldPath: args.fieldPath,
      message: args.message,
      runtimeImpact: args.runtimeImpact,
      remediation: args.remediation,
    };
    verdicts.push(verdict);
    if (effectiveAction === 'blocked') {
      blockers.push({
        mappingId: args.mappingId,
        tier: configuredTier,
        domain: args.domain,
        ...(args.entityId !== undefined ? { entityId: args.entityId } : {}),
        fieldPath: args.fieldPath,
        message: `${args.message} ${args.remediation}`,
        runtimeImpact: args.runtimeImpact,
        remediation: args.remediation,
      });
    }
  };

  // 1. district.safety-to-surveillance (F-c0812070)
  for (const d of project.districts ?? []) {
    if (d.baseMetrics && typeof d.baseMetrics.safety === 'number') {
      record({
        mappingId: 'district.safety-to-surveillance',
        domain: 'districts',
        entityId: d.id,
        fieldPath: `districts.${d.id}.baseMetrics.safety`,
        message: `District "${d.id}" (${d.name}) authors baseMetrics.safety=${d.baseMetrics.safety}, which maps to engine baseMetrics.surveillance.`,
        runtimeImpact:
          'High surveillance drives heat/pursuit in ai-rpg-engine district-core — the inverse of authored district safety.',
        remediation:
          'Pass --allow-approximation district.safety-to-surveillance to consent, or configure rules["district.safety-to-surveillance"] = "drop-with-ledger" to omit surveillance.',
      });
    }
  }

  // 2 & 3 & 4. Item mappings (deduplicated catalog for contraband/consumable + container placements for hidden boot-grant)
  const seenItemIds = new Set<string>();
  const entityIds = new Set((project.entityPlacements ?? []).map((ep) => ep.entityId));
  for (const ip of project.itemPlacements ?? []) {
    const label = ip.name || ip.itemId;
    if (!seenItemIds.has(ip.itemId)) {
      seenItemIds.add(ip.itemId);
      if (ip.hidden) {
        record({
          mappingId: 'item.hidden-to-contraband',
          domain: 'items',
          entityId: ip.itemId,
          fieldPath: `itemPlacements.${ip.itemId}.hidden`,
          message: `Item "${ip.itemId}" (${label}) has hidden:true, which re-encodes as provenance.flags: ['contraband'].`,
          runtimeImpact:
            'Map visibility becomes an economic legality flag; ai-rpg-engine treats the item as illegal contraband goods.',
          remediation:
            'Pass --allow-approximation item.hidden-to-contraband to consent, or configure rules["item.hidden-to-contraband"] = "drop-with-ledger" to omit contraband provenance.',
        });
      }
      if (ip.slot === 'consumable') {
        record({
          mappingId: 'item.consumable-to-trinket',
          domain: 'items',
          entityId: ip.itemId,
          fieldPath: `itemPlacements.${ip.itemId}.slot`,
          message: `Item "${ip.itemId}" (${label}) authors slot 'consumable', which narrows to engine EquipmentSlot 'trinket'.`,
          runtimeImpact:
            '@ai-rpg-engine/equipment has no consumable slot; the item will equip as a trinket and will not function as a consumable.',
          remediation:
            'Pass --allow-approximation item.consumable-to-trinket to consent, or configure rules["item.consumable-to-trinket"] = "drop-with-ledger" to omit consumable items.',
        });
      }
    }

    const containerEntityId =
      typeof ip.container === 'string' && ip.container.length > 0 && entityIds.has(ip.container)
        ? ip.container
        : undefined;
    if (ip.hidden && containerEntityId) {
      const preserved = isMappingPreservedByEngine('item.hidden-spawn-condition-ignored', policy.capabilities);
      record({
        mappingId: 'item.hidden-spawn-condition-ignored',
        domain: 'items',
        entityId: ip.itemId,
        fieldPath: `itemPlacements.${ip.itemId}.hidden`,
        message: preserved
          ? `Hidden item "${ip.itemId}" (${label}) on entity container "${containerEntityId}" exports hidden:true without a synthetic 'never' condition for deferred world-spawns reveal.`
          : `Hidden item "${ip.itemId}" (${label}) on entity container "${containerEntityId}" emits spawnCondition:{type:'never'}, which ai-rpg-engine ignores at intake.`,
        runtimeImpact: preserved
          ? `ai-rpg-engine@${policy.capabilities.engineVersion} stages hidden itemPlacements[] in world-spawns and reveals them once on zone entry.`
          : 'ai-rpg-engine@4.0.0/4.1.1 intake.ts:805-845 unconditionally grants itemPlacements[] to the container entity at boot.',
        remediation: preserved
          ? 'No action needed — natively enforced by ai-rpg-engine.'
          : 'Pass --allow-approximation item.hidden-spawn-condition-ignored to consent, or use drop-with-ledger to omit the hidden container placement.',
      });
    }
  }

  // 5. zone.gated-edge-in-neighbors (F-6e92770a / 6015fe44)
  const directedGatesPreserved = isMappingPreservedByEngine('zone.gated-edge-in-neighbors', policy.capabilities);
  for (const edge of findGatedEdgeFindings(project)) {
    const detail = directedGatesPreserved
      ? `Zone "${edge.fromZoneId}" has gated ${edge.sourceKind} condition "${edge.condition}" to "${edge.targetZoneId}" — natively enforced via directed ZoneState.edgeGates.`
      : edge.failOpenBypass
        ? `Zone "${edge.fromZoneId}" has gated ${edge.sourceKind} condition "${edge.condition}" to "${edge.targetZoneId}" while "${edge.targetZoneId}" is also in unconditional neighbors[] with no target entryGate (fail-open bypass).`
        : `Zone "${edge.fromZoneId}" has gated ${edge.sourceKind} condition "${edge.condition}" to "${edge.targetZoneId}" which is absent from neighbors[] (unreachable in traversal-core).`;
    record({
      mappingId: 'zone.gated-edge-in-neighbors',
      domain: 'zones',
      entityId: edge.fromZoneId,
      fieldPath: edge.fieldPath,
      message: detail,
      runtimeImpact: directedGatesPreserved
        ? `ai-rpg-engine@${policy.capabilities.engineVersion} hydrates per-edge exits[].condition and connections[].condition into ZoneState.edgeGates and enforces them in movement-gate.ts.`
        : 'ai-rpg-engine@4.0.0/4.1.1 traversal-core.ts:58-77 enforces only flat zones[].neighbors[] plus target ZoneState.entryGate, never per-edge exits[].condition or connections[].condition.',
      remediation: directedGatesPreserved
        ? 'No action needed — natively enforced by ai-rpg-engine.'
        : 'Add a zone-wide entryGate on the target zone, use drop-with-ledger to prune unguarded gated-only neighbors, or pass --allow-approximation zone.gated-edge-in-neighbors.',
    });
  }

  // 6. hazard.passable-uncalled-in-engine (6015fe44)
  const hazardPassabilityPreserved = isMappingPreservedByEngine('hazard.passable-uncalled-in-engine', policy.capabilities);
  for (const h of project.hazardDefinitions ?? []) {
    if (h.passable === 'never' || h.passable === 'flying-only') {
      record({
        mappingId: 'hazard.passable-uncalled-in-engine',
        domain: 'zones',
        entityId: h.id,
        fieldPath: `hazardDefinitions.${h.id}.passable`,
        message: hazardPassabilityPreserved
          ? `Hazard "${h.id}" (${h.name}) declares passable:'${h.passable}', which is natively enforced during movement in ai-rpg-engine@${policy.capabilities.engineVersion}.`
          : `Hazard "${h.id}" (${h.name}) declares passable:'${h.passable}', which is NOT enforced during movement in ai-rpg-engine@4.0.0/4.1.1.`,
        runtimeImpact: hazardPassabilityPreserved
          ? `ai-rpg-engine@${policy.capabilities.engineVersion} enforces hazardBlocksEntry() during movement via checkZoneEntry() and bootContentPack's createTraversalCore({ enforceHazardPassability: true }).`
          : 'hazardBlocksEntry() in @ai-rpg-engine/modules (hazard-interpreter.ts:204) has zero production callers in traversal-core.ts; moveHandler checks only neighbors[] and entryGate.',
        remediation: hazardPassabilityPreserved
          ? 'No action needed — natively enforced by ai-rpg-engine.'
          : 'Mirror blocking movement with a Zone.entryGate, use drop-with-ledger to strip un-enforced passable, or pass --allow-approximation hazard.passable-uncalled-in-engine.',
      });
    }
  }

  // 7. entity.spawn-condition-ignored (6015fe44)
  const conditionalSpawnsPreserved = isMappingPreservedByEngine('entity.spawn-condition-ignored', policy.capabilities);
  for (const ep of project.entityPlacements ?? []) {
    if (isNonTrivialCondition(ep.spawnCondition)) {
      const label = ep.name || ep.entityId;
      record({
        mappingId: 'entity.spawn-condition-ignored',
        domain: 'entities',
        entityId: ep.entityId,
        fieldPath: `entityPlacements.${ep.entityId}.spawnCondition`,
        message: conditionalSpawnsPreserved
          ? `Entity "${ep.entityId}" (${label}) authors spawnCondition "${ep.spawnCondition}", which is natively staged for deferred world-spawns evaluation.`
          : `Entity "${ep.entityId}" (${label}) authors spawnCondition "${ep.spawnCondition}", which ai-rpg-engine ignores at boot.`,
        runtimeImpact: conditionalSpawnsPreserved
          ? `ai-rpg-engine@${policy.capabilities.engineVersion} defers conditional placements[] into world.modules['world-spawns'] and spawns entities when conditions are met.`
          : 'ai-rpg-engine@4.0.0/4.1.1 intake.ts:709-720 places every ContentPack.placements[] record unconditionally at boot without evaluating spawnCondition.',
        remediation: conditionalSpawnsPreserved
          ? 'No action needed — natively enforced by ai-rpg-engine.'
          : 'Use drop-with-ledger to omit conditionally gated placements from boot intake, or pass --allow-approximation entity.spawn-condition-ignored.',
      });
    }
  }

  return {
    policy,
    verdicts,
    blockers,
    summary: summarizePolicyVerdicts(policy.mode, verdicts),
  };
}
