/**
 * import-world-forge-pack.ts — Native Storyboard OS `world-forge-pack` v1.1.0 importer.
 *
 * Converts compiled Storyboard OS `world-forge-pack` envelopes into schema-valid
 * `WorldProject` objects with structured `FidelityReport` entries for narrative-only
 * fields that `WorldProject` does not represent.
 */

import type {
  WorldProject,
  Zone,
  ZoneConnection,
  ConnectionKind,
  AuthoringMode,
  AiRpgEncounterAnchorType,
  EntityPlacement,
  ItemPlacement,
  EncounterAnchor,
  SpawnPoint,
  PlayerTemplate,
  Stratum,
  StratumLink,
} from '@world-forge/schema';
import {
  validateProject,
  normalizeProjectShape,
  isValidMode,
  MODE_GRID_DEFAULTS,
  SCHEMA_VERSION,
  validateSpawnCondition,
} from '@world-forge/schema';
import type { FidelityEntry } from './fidelity.js';
import { buildFidelityReport } from './fidelity.js';
import type { ImportResult, ImportError } from './import.js';
import { inferMode } from './import.js';

export const WORLD_FORGE_PACK_FORMAT = 'world-forge-pack' as const;
export const SUPPORTED_WORLD_FORGE_PACK_VERSION = 1 as const;
export const SUPPORTED_WORLD_FORGE_PACK_MAJOR = 1 as const;
export const SUPPORTED_WORLD_FORGE_PACK_MINOR = 1 as const;

/**
 * Storyboard OS default encounter types mapped to native AI RPG Engine anchor
 * types on import so imported packs do not block AI RPG export.
 *
 * Non-combat Storyboard OS types (`social`, `puzzle`, `hazard`) remain verbatim
 * on `WorldProject.encounterAnchors` and are omitted on AI RPG export via
 * `AI_RPG_DROPPED_ENCOUNTER_TYPES`; `boss` remains verbatim and translates to
 * `duel` via `AI_RPG_ENCOUNTER_TYPE_MAP`; `ambush` is already native.
 */
const STORYBOARD_ENCOUNTER_TYPE_MAP: Readonly<Record<string, AiRpgEncounterAnchorType>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, AiRpgEncounterAnchorType>, {
    combat: 'patrol',
  }),
);

export interface WorldForgePackEntityPlacement {
  placementId: string;
  entityKind: 'player_spawn' | 'npc' | 'enemy' | 'merchant' | 'item';
  templateId: string;
  sourceFrameId?: string;
  localTile: { x: number; y: number };
}

export interface WorldForgePackZoneBinding {
  zoneId: string;
  label?: string;
  mode?: string;
  sourceFrameIds?: readonly string[];
  gridBounds: { x: number; y: number; width: number; height: number };
  spatial25D?: {
    stratumZIndex?: number;
    elevationMeters?: number;
    parallaxFactor?: number;
  };
  entityPlacements?: readonly WorldForgePackEntityPlacement[];
}

export interface WorldForgePackEncounterBinding {
  encounterId: string;
  zoneId: string;
  sourceFrameId?: string;
  encounterType: string;
  difficultyTier?: string;
  participantTemplateIds?: readonly string[];
  victoryEmitsFlags?: readonly string[];
  defeatFallbackZoneId?: string;
}

export interface WorldForgePackGateBinding {
  gateId: string;
  sourceFrameId?: string;
  sourceConnectionId?: string;
  fromZoneId: string;
  toZoneId: string;
  gateKind?: string;
  guardExpr?: string;
  requiredFlags?: readonly string[];
  requiredItemIds?: readonly string[];
  unlockHint?: string;
  bidirectional?: boolean;
}

export interface WorldForgePackSource {
  kind?: string;
  schema?: string;
  id?: string;
  title?: string;
  formatVersion?: number;
  projectId?: string;
  storyboardId?: string;
}

export interface WorldForgePackV1_1 {
  format: typeof WORLD_FORGE_PACK_FORMAT;
  version: number;
  schemaVersion: string;
  projectId: string;
  canonicalBoardDigest?: string;
  source: WorldForgePackSource;
  quest?: {
    id?: string;
    title?: string;
    description?: string;
    beatOrder?: string[];
  };
  nodes?: Record<string, unknown>;
  combat?: Record<string, unknown>;
  zones: WorldForgePackZoneBinding[];
  triggers?: unknown[];
  encounters: WorldForgePackEncounterBinding[];
  gates: WorldForgePackGateBinding[];
  playerStart: { zoneId: string; templateId?: string };
  traceability?: Record<string, unknown>;
  advisories?: unknown[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function describeType(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function parseSemver(raw: unknown): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function fail(path: string, message: string): ImportError {
  return {
    success: false,
    message,
    errors: [{ path, message }],
  };
}

/**
 * Structural check for `detectImportFormat`. Returns true only when `obj`
 * carries `format === 'world-forge-pack'` and all required top-level fields
 * with expected container types.
 */
export function isWorldForgePackShape(obj: Record<string, unknown>): boolean {
  return (
    obj.format === WORLD_FORGE_PACK_FORMAT
    && typeof obj.version === 'number'
    && Number.isFinite(obj.version)
    && isNonEmptyString(obj.schemaVersion)
    && isNonEmptyString(obj.projectId)
    && isPlainObject(obj.source)
    && Array.isArray(obj.zones)
    && Array.isArray(obj.encounters)
    && Array.isArray(obj.gates)
    && isPlainObject(obj.playerStart)
    && isNonEmptyString(obj.playerStart.zoneId)
  );
}

/**
 * Produce an actionable ImportError when an object declares
 * `format: "world-forge-pack"` but fails `isWorldForgePackShape` (e.g.
 * incompatible major version or truncated required fields).
 */
export function describeInvalidWorldForgePack(obj: Record<string, unknown>): ImportError {
  if (obj.version !== undefined && obj.version !== SUPPORTED_WORLD_FORGE_PACK_VERSION) {
    const msg =
      `Unsupported world-forge-pack version ${String(obj.version)} ` +
      `(supported version is ${SUPPORTED_WORLD_FORGE_PACK_VERSION}, schemaVersion ${SUPPORTED_WORLD_FORGE_PACK_MAJOR}.x). ` +
      `Upgrade World Forge or export a v1.x pack from Storyboard OS.`;
    return fail('version', msg);
  }
  const semver = parseSemver(obj.schemaVersion);
  if (semver && semver[0] !== SUPPORTED_WORLD_FORGE_PACK_MAJOR) {
    const msg =
      `Unsupported world-forge-pack major schemaVersion '${String(obj.schemaVersion)}' ` +
      `(supported major version is ${SUPPORTED_WORLD_FORGE_PACK_MAJOR}.x). ` +
      `Upgrade World Forge or export a v1.x pack from Storyboard OS.`;
    return fail('schemaVersion', msg);
  }

  const issues: string[] = [];
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version)) {
    issues.push(`missing or invalid .version (expected ${SUPPORTED_WORLD_FORGE_PACK_VERSION}, got ${describeType(obj.version)})`);
  }
  if (!isNonEmptyString(obj.schemaVersion)) {
    issues.push(`missing or invalid .schemaVersion (expected semver string, got ${describeType(obj.schemaVersion)})`);
  }
  if (!isNonEmptyString(obj.projectId)) {
    issues.push(`missing or invalid .projectId (expected non-empty string, got ${describeType(obj.projectId)})`);
  }
  if (!isPlainObject(obj.source)) {
    issues.push(`missing or invalid .source (expected object, got ${describeType(obj.source)})`);
  }
  if (!Array.isArray(obj.zones)) {
    issues.push(`missing or invalid .zones (expected array, got ${describeType(obj.zones)})`);
  }
  if (!Array.isArray(obj.encounters)) {
    issues.push(`missing or invalid .encounters (expected array, got ${describeType(obj.encounters)})`);
  }
  if (!Array.isArray(obj.gates)) {
    issues.push(`missing or invalid .gates (expected array, got ${describeType(obj.gates)})`);
  }
  if (!isPlainObject(obj.playerStart)) {
    issues.push(`missing or invalid .playerStart (expected object, got ${describeType(obj.playerStart)})`);
  } else if (!isNonEmptyString(obj.playerStart.zoneId)) {
    issues.push(`missing or invalid .playerStart.zoneId (expected non-empty string, got ${describeType(obj.playerStart.zoneId)})`);
  }

  const msg = `Invalid world-forge-pack: ${issues.length > 0 ? issues.join('; ') : 'malformed envelope'}.`;
  return fail('world-forge-pack', msg);
}

function stratumIdForOrder(order: number): string {
  if (order === 0) return 'stratum-surface';
  return order > 0 ? `stratum-upper-${order}` : `stratum-lower-${Math.abs(order)}`;
}

function stratumNameForOrder(order: number): string {
  if (order === 0) return 'Surface';
  return order > 0 ? `Upper Stratum (+${order})` : `Lower Stratum (${order})`;
}

function mapGateKindToConnectionKind(gateKind: unknown): ConnectionKind {
  switch (gateKind) {
    case 'stratum_link':
      return 'stairs';
    case 'key_item':
    case 'flag_lock':
      return 'door';
    case 'quest_stage':
    case 'faction_rep':
    default:
      return 'passage';
  }
}

function toSpawnCondition(
  prefix: 'item' | 'flag',
  rawToken: string,
): { condition: string; sanitized: boolean } | null {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;
  const sanitized = trimmed.includes(':');
  const clean = sanitized ? trimmed.replace(/:/g, '_') : trimmed;
  const candidate = `${prefix}:${clean}`;
  if (validateSpawnCondition(candidate) !== null) return null;
  return { condition: candidate, sanitized };
}

function uniqueId(seen: Set<string>, base: string, fallback: string): string {
  const stem = base.trim() || fallback;
  let candidate = stem;
  let n = 2;
  while (seen.has(candidate)) {
    candidate = `${stem}-${n}`;
    n++;
  }
  seen.add(candidate);
  return candidate;
}

/**
 * Convert a Storyboard OS `world-forge-pack` v1.1.0 payload into a schema-valid
 * `WorldProject` with a structured `FidelityReport`.
 */
export function importFromWorldForgePack(raw: unknown): ImportResult | ImportError {
  if (!isPlainObject(raw)) {
    return fail('world-forge-pack', `Invalid world-forge-pack: expected a JSON object, got ${describeType(raw)}.`);
  }
  if (raw.format !== WORLD_FORGE_PACK_FORMAT) {
    return fail('format', `Invalid world-forge-pack: expected format '${WORLD_FORGE_PACK_FORMAT}', got '${String(raw.format)}'.`);
  }
  if (!isWorldForgePackShape(raw)) {
    return describeInvalidWorldForgePack(raw);
  }

  // Version checks — fail closed on incompatible major versions.
  if (raw.version !== SUPPORTED_WORLD_FORGE_PACK_VERSION) {
    return fail(
      'version',
      `Unsupported world-forge-pack version ${String(raw.version)} (supported version is ${SUPPORTED_WORLD_FORGE_PACK_VERSION}). Upgrade World Forge or export a v1.x pack.`,
    );
  }
  const semver = parseSemver(raw.schemaVersion);
  if (!semver) {
    return fail(
      'schemaVersion',
      `Invalid world-forge-pack schemaVersion '${String(raw.schemaVersion)}' (expected semver 'major.minor.patch').`,
    );
  }
  const [major, minor] = semver;
  if (major !== SUPPORTED_WORLD_FORGE_PACK_MAJOR) {
    return fail(
      'schemaVersion',
      `Unsupported world-forge-pack major schemaVersion '${String(raw.schemaVersion)}' (supported major version is ${SUPPORTED_WORLD_FORGE_PACK_MAJOR}.x). Upgrade World Forge or export a v1.x pack.`,
    );
  }

  const pack = raw as unknown as WorldForgePackV1_1;
  const fidelity: FidelityEntry[] = [];
  const warnings: string[] = [];

  if (minor > SUPPORTED_WORLD_FORGE_PACK_MINOR) {
    const msg = `world-forge-pack schemaVersion '${pack.schemaVersion}' is ahead of supported 1.${SUPPORTED_WORLD_FORGE_PACK_MINOR}.0 — newer additive fields may be ignored.`;
    warnings.push(msg);
    fidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'warning',
      fieldPath: 'schemaVersion',
      message: msg,
      reason: 'world-forge-pack-minor-ahead',
    });
  } else if (minor < SUPPORTED_WORLD_FORGE_PACK_MINOR) {
    const msg = `world-forge-pack schemaVersion '${pack.schemaVersion}' is older than 1.${SUPPORTED_WORLD_FORGE_PACK_MINOR}.0.`;
    warnings.push(msg);
    fidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'info',
      fieldPath: 'schemaVersion',
      message: msg,
      reason: 'world-forge-pack-minor-behind',
    });
  }

  if (pack.zones.length === 0) {
    return fail('zones', 'Invalid world-forge-pack: .zones must contain at least one zone.');
  }

  // 1. Validate & convert zones + collect strata
  const zoneById = new Map<string, Zone>();
  const zones: Zone[] = [];
  const stratumOrders = new Set<number>();
  const modeCounts = new Map<AuthoringMode, number>();
  const modeByZoneId = new Map<string, AuthoringMode>();

  const entityPlacements: EntityPlacement[] = [];
  const itemPlacements: ItemPlacement[] = [];
  const spawnPoints: SpawnPoint[] = [];
  const seenEntityIds = new Set<string>();
  const seenItemIds = new Set<string>();
  const seenSpawnIds = new Set<string>();

  for (let zi = 0; zi < pack.zones.length; zi++) {
    const rawZone: unknown = pack.zones[zi];
    if (!isPlainObject(rawZone)) {
      return fail(`zones[${zi}]`, `Invalid world-forge-pack: zones[${zi}] must be an object (got ${describeType(rawZone)}).`);
    }
    if (!isNonEmptyString(rawZone.zoneId)) {
      return fail(`zones[${zi}].zoneId`, `Invalid world-forge-pack: zones[${zi}].zoneId must be a non-empty string.`);
    }
    const zoneId = rawZone.zoneId.trim();
    if (zoneById.has(zoneId)) {
      return fail(`zones[${zi}].zoneId`, `Invalid world-forge-pack: duplicate zoneId '${zoneId}'.`);
    }
    const rawBounds = rawZone.gridBounds;
    if (!isPlainObject(rawBounds)) {
      return fail(`zones[${zi}].gridBounds`, `Invalid world-forge-pack: zones[${zi}].gridBounds must be an object.`);
    }
    const gx = rawBounds.x;
    const gy = rawBounds.y;
    const gw = rawBounds.width;
    const gh = rawBounds.height;
    if (
      typeof gx !== 'number' || !Number.isFinite(gx)
      || typeof gy !== 'number' || !Number.isFinite(gy)
      || typeof gw !== 'number' || !Number.isFinite(gw) || gw <= 0
      || typeof gh !== 'number' || !Number.isFinite(gh) || gh <= 0
    ) {
      return fail(
        `zones[${zi}].gridBounds`,
        `Invalid world-forge-pack: zones[${zi}].gridBounds must have finite x, y and positive width, height.`,
      );
    }

    let stratumId: string | undefined;
    let elevation: number | undefined;
    if (rawZone.spatial25D !== undefined) {
      if (!isPlainObject(rawZone.spatial25D)) {
        return fail(`zones[${zi}].spatial25D`, `Invalid world-forge-pack: zones[${zi}].spatial25D must be an object when present.`);
      }
      const s25 = rawZone.spatial25D;
      if (s25.stratumZIndex !== undefined) {
        if (typeof s25.stratumZIndex !== 'number' || !Number.isFinite(s25.stratumZIndex)) {
          return fail(`zones[${zi}].spatial25D.stratumZIndex`, `Invalid world-forge-pack: zones[${zi}].spatial25D.stratumZIndex must be a finite number.`);
        }
        const order = Math.trunc(s25.stratumZIndex);
        stratumOrders.add(order);
        stratumId = stratumIdForOrder(order);
      }
      if (s25.elevationMeters !== undefined) {
        if (typeof s25.elevationMeters !== 'number' || !Number.isFinite(s25.elevationMeters)) {
          return fail(`zones[${zi}].spatial25D.elevationMeters`, `Invalid world-forge-pack: zones[${zi}].spatial25D.elevationMeters must be a finite number.`);
        }
        elevation = s25.elevationMeters;
      }
      if (typeof s25.parallaxFactor === 'number' && Number.isFinite(s25.parallaxFactor) && s25.parallaxFactor !== 1) {
        fidelity.push({
          level: 'approximated',
          domain: 'zones',
          severity: 'info',
          entityId: zoneId,
          fieldPath: `zones.${zoneId}.spatial25D.parallaxFactor`,
          message: `Zone '${zoneId}' scalar parallaxFactor (${s25.parallaxFactor}) has no asset-free equivalent on WorldProject.Zone.parallaxLayers.`,
          reason: 'parallax-factor-approximated',
        });
      }
    }

    const rawMode = rawZone.mode;
    const zoneTags: string[] = [];
    if (typeof rawMode === 'string' && isValidMode(rawMode)) {
      modeCounts.set(rawMode, (modeCounts.get(rawMode) ?? 0) + 1);
      modeByZoneId.set(zoneId, rawMode);
      zoneTags.push(rawMode);
    }

    const zoneName = isNonEmptyString(rawZone.label) ? rawZone.label.trim() : zoneId;
    const zone: Zone = {
      id: zoneId,
      name: zoneName,
      tags: zoneTags,
      description: '',
      gridX: gx,
      gridY: gy,
      gridWidth: gw,
      gridHeight: gh,
      neighbors: [],
      exits: [],
      light: 5,
      noise: 0,
      hazards: [],
      interactables: [],
      ...(elevation !== undefined ? { elevation } : {}),
      ...(stratumId !== undefined ? { stratumId } : {}),
    };
    zones.push(zone);
    zoneById.set(zoneId, zone);

    // Flatten nested entityPlacements into entityPlacements[], itemPlacements[], spawnPoints[]
    if (rawZone.entityPlacements !== undefined) {
      if (!Array.isArray(rawZone.entityPlacements)) {
        return fail(
          `zones[${zi}].entityPlacements`,
          `Invalid world-forge-pack: zones[${zi}].entityPlacements must be an array when present.`,
        );
      }
      for (let pi = 0; pi < rawZone.entityPlacements.length; pi++) {
        const rawP: unknown = rawZone.entityPlacements[pi];
        if (!isPlainObject(rawP)) {
          return fail(
            `zones[${zi}].entityPlacements[${pi}]`,
            `Invalid world-forge-pack: placement must be an object (got ${describeType(rawP)}).`,
          );
        }
        if (!isNonEmptyString(rawP.placementId)) {
          return fail(
            `zones[${zi}].entityPlacements[${pi}].placementId`,
            `Invalid world-forge-pack: placementId must be a non-empty string.`,
          );
        }
        if (!isNonEmptyString(rawP.templateId)) {
          return fail(
            `zones[${zi}].entityPlacements[${pi}].templateId`,
            `Invalid world-forge-pack: templateId must be a non-empty string.`,
          );
        }
        if (!isPlainObject(rawP.localTile)
          || typeof rawP.localTile.x !== 'number' || !Number.isFinite(rawP.localTile.x)
          || typeof rawP.localTile.y !== 'number' || !Number.isFinite(rawP.localTile.y)) {
          return fail(
            `zones[${zi}].entityPlacements[${pi}].localTile`,
            `Invalid world-forge-pack: localTile must have finite x and y coordinates.`,
          );
        }

        const worldX = gx + rawP.localTile.x;
        const worldY = gy + rawP.localTile.y;
        const kind = rawP.entityKind;
        const placementId = rawP.placementId.trim();
        const templateId = rawP.templateId.trim();
        const sourceFrameId = isNonEmptyString(rawP.sourceFrameId) ? rawP.sourceFrameId.trim() : undefined;

        if (kind === 'player_spawn') {
          spawnPoints.push({
            id: uniqueId(seenSpawnIds, placementId, `spawn-${zoneId}`),
            zoneId,
            gridX: worldX,
            gridY: worldY,
            isDefault: false,
          });
        } else if (kind === 'item') {
          itemPlacements.push({
            itemId: uniqueId(seenItemIds, placementId, `item-${zoneId}`),
            name: templateId,
            zoneId,
            gridX: worldX,
            gridY: worldY,
            hidden: false,
          });
        } else if (kind === 'npc' || kind === 'enemy' || kind === 'merchant') {
          const tags = [`template:${templateId}`];
          if (sourceFrameId) tags.push(`frame:${sourceFrameId}`);
          entityPlacements.push({
            entityId: uniqueId(seenEntityIds, placementId, `entity-${zoneId}`),
            name: templateId,
            zoneId,
            gridX: worldX,
            gridY: worldY,
            role: kind,
            tags,
          });
        } else {
          return fail(
            `zones[${zi}].entityPlacements[${pi}].entityKind`,
            `Invalid world-forge-pack: unsupported entityKind '${String(kind)}' (expected player_spawn, npc, enemy, merchant, or item).`,
          );
        }
      }
    }
  }

  // Build sorted strata list
  const strata: Stratum[] = [...stratumOrders]
    .sort((a, b) => a - b)
    .map((order) => ({
      id: stratumIdForOrder(order),
      name: stratumNameForOrder(order),
      order,
      tags: [],
    }));

  // 2. Validate playerStart -> default spawnPoint & playerTemplate
  const startZoneId = pack.playerStart.zoneId.trim();
  const startZone = zoneById.get(startZoneId);
  if (!startZone) {
    return fail(
      'playerStart.zoneId',
      `Invalid world-forge-pack: playerStart.zoneId '${startZoneId}' does not match any zone in zones[].`,
    );
  }

  let defaultSpawn = spawnPoints.find((sp) => sp.zoneId === startZoneId);
  if (defaultSpawn) {
    defaultSpawn.isDefault = true;
  } else {
    defaultSpawn = {
      id: uniqueId(seenSpawnIds, `spawn-${startZoneId}`, 'spawn-start'),
      zoneId: startZoneId,
      gridX: startZone.gridX + 1,
      gridY: startZone.gridY + 1,
      isDefault: true,
    };
    spawnPoints.unshift(defaultSpawn);
    fidelity.push({
      level: 'approximated',
      domain: 'player',
      severity: 'info',
      entityId: defaultSpawn.id,
      fieldPath: 'playerStart',
      message: `Synthesized default spawn point '${defaultSpawn.id}' in playerStart zone '${startZoneId}'.`,
      reason: 'player-spawn-synthesized',
    });
  }

  const playerTemplateId = isNonEmptyString(pack.playerStart.templateId)
    ? pack.playerStart.templateId.trim()
    : 'tpl-player-default';
  const playerTemplate: PlayerTemplate = {
    name: playerTemplateId,
    baseStats: { vigor: 5, instinct: 5, will: 5 },
    baseResources: { hp: 20, stamina: 10 },
    startingInventory: [],
    startingEquipment: {},
    spawnPointId: defaultSpawn.id,
    tags: ['player', `template:${playerTemplateId}`],
    custom: {},
  };

  // 3. Convert encounters -> encounterAnchors[]
  const encounterAnchors: EncounterAnchor[] = [];
  const seenEncounterIds = new Set<string>();
  let translatedEncounterCount = 0;
  for (let ei = 0; ei < pack.encounters.length; ei++) {
    const rawEnc: unknown = pack.encounters[ei];
    if (!isPlainObject(rawEnc)) {
      return fail(`encounters[${ei}]`, `Invalid world-forge-pack: encounters[${ei}] must be an object (got ${describeType(rawEnc)}).`);
    }
    if (!isNonEmptyString(rawEnc.encounterId)) {
      return fail(`encounters[${ei}].encounterId`, `Invalid world-forge-pack: encounters[${ei}].encounterId must be a non-empty string.`);
    }
    if (!isNonEmptyString(rawEnc.zoneId) || !zoneById.has(rawEnc.zoneId.trim())) {
      return fail(
        `encounters[${ei}].zoneId`,
        `Invalid world-forge-pack: encounters[${ei}].zoneId '${String(rawEnc.zoneId)}' does not match any zone in zones[].`,
      );
    }
    if (!isNonEmptyString(rawEnc.encounterType)) {
      return fail(`encounters[${ei}].encounterType`, `Invalid world-forge-pack: encounters[${ei}].encounterType must be a non-empty string.`);
    }

    const encId = uniqueId(seenEncounterIds, rawEnc.encounterId.trim(), `enc-${ei + 1}`);
    const rawEncounterType = rawEnc.encounterType.trim();
    const mappedEncounterType = Object.hasOwn(STORYBOARD_ENCOUNTER_TYPE_MAP, rawEncounterType)
      ? STORYBOARD_ENCOUNTER_TYPE_MAP[rawEncounterType]
      : undefined;
    const encounterType = mappedEncounterType ?? rawEncounterType;
    const enemyIds = Array.isArray(rawEnc.participantTemplateIds)
      ? rawEnc.participantTemplateIds.filter((x): x is string => isNonEmptyString(x)).map((x) => x.trim())
      : [];
    const tags: string[] = [];
    if (isNonEmptyString(rawEnc.difficultyTier)) tags.push(`difficulty:${rawEnc.difficultyTier.trim()}`);
    if (isNonEmptyString(rawEnc.sourceFrameId)) tags.push(`frame:${rawEnc.sourceFrameId.trim()}`);
    if (Array.isArray(rawEnc.victoryEmitsFlags)) {
      for (const flag of rawEnc.victoryEmitsFlags) {
        if (isNonEmptyString(flag)) tags.push(`emits:${flag.trim()}`);
      }
    }
    if (isNonEmptyString(rawEnc.defeatFallbackZoneId)) {
      tags.push(`fallback:${rawEnc.defeatFallbackZoneId.trim()}`);
    }
    if (mappedEncounterType !== undefined) {
      const originTag = `storyboard-type:${rawEncounterType}`;
      if (!tags.includes(originTag)) tags.push(originTag);
      translatedEncounterCount++;
      const msg = `Encounter '${encId}' type '${rawEncounterType}' translated to '${mappedEncounterType}' for AI RPG compatibility (tagged ${originTag}).`;
      warnings.push(msg);
      fidelity.push({
        level: 'approximated',
        domain: 'world',
        severity: 'warning',
        entityId: encId,
        fieldPath: `encounterAnchors.${encId}.encounterType`,
        message: msg,
        reason: 'world-forge-pack-encounter-type-translated',
      });
    }

    encounterAnchors.push({
      id: encId,
      zoneId: rawEnc.zoneId.trim(),
      encounterType,
      enemyIds,
      probability: 1,
      cooldownTurns: 0,
      tags,
    });
  }

  // 4. Convert gates -> connections[], Zone.entryGate, Zone.neighbors/exits, stratumLinks[]
  const connections: ZoneConnection[] = [];
  const stratumLinks: StratumLink[] = [];
  const seenStratumLinkIds = new Set<string>();
  const neighborPairs = new Map<string, Set<string>>(zones.map((z) => [z.id, new Set<string>()]));

  for (let gi = 0; gi < pack.gates.length; gi++) {
    const rawGate: unknown = pack.gates[gi];
    if (!isPlainObject(rawGate)) {
      return fail(`gates[${gi}]`, `Invalid world-forge-pack: gates[${gi}] must be an object (got ${describeType(rawGate)}).`);
    }
    if (!isNonEmptyString(rawGate.gateId)) {
      return fail(`gates[${gi}].gateId`, `Invalid world-forge-pack: gates[${gi}].gateId must be a non-empty string.`);
    }
    if (!isNonEmptyString(rawGate.fromZoneId) || !zoneById.has(rawGate.fromZoneId.trim())) {
      return fail(
        `gates[${gi}].fromZoneId`,
        `Invalid world-forge-pack: gates[${gi}].fromZoneId '${String(rawGate.fromZoneId)}' does not match any zone in zones[].`,
      );
    }
    if (!isNonEmptyString(rawGate.toZoneId) || !zoneById.has(rawGate.toZoneId.trim())) {
      return fail(
        `gates[${gi}].toZoneId`,
        `Invalid world-forge-pack: gates[${gi}].toZoneId '${String(rawGate.toZoneId)}' does not match any zone in zones[].`,
      );
    }

    const gateId = rawGate.gateId.trim();
    const fromZoneId = rawGate.fromZoneId.trim();
    const toZoneId = rawGate.toZoneId.trim();

    // Self-loop (intra-zone) beat gates model narrative beat transitions within a single zone,
    // not zone-entry locks — skip attaching entryGate conditions or creating connections.
    if (fromZoneId === toZoneId) {
      fidelity.push({
        level: 'dropped',
        domain: 'zones',
        severity: 'info',
        entityId: gateId,
        fieldPath: `gates.${gateId}`,
        message: `Intra-zone self-loop gate '${gateId}' on zone '${toZoneId}' does not represent a zone-entry lock and was skipped.`,
        reason: 'world-forge-pack-self-loop-gate-skipped',
      });
      continue;
    }

    const fromZone = zoneById.get(fromZoneId)!;
    const toZone = zoneById.get(toZoneId)!;
    const bidirectional = rawGate.bidirectional === true;
    const label = isNonEmptyString(rawGate.unlockHint) ? rawGate.unlockHint.trim() : gateId;

    const gateConditions: string[] = [];
    const seenConds = new Set<string>();
    const addCondition = (cond: string) => {
      if (!seenConds.has(cond)) {
        seenConds.add(cond);
        gateConditions.push(cond);
      }
    };

    if (Array.isArray(rawGate.requiredItemIds)) {
      for (const itemId of rawGate.requiredItemIds) {
        if (!isNonEmptyString(itemId)) continue;
        const parsed = toSpawnCondition('item', itemId);
        if (parsed) {
          addCondition(parsed.condition);
        }
      }
    }
    if (Array.isArray(rawGate.requiredFlags)) {
      for (const flag of rawGate.requiredFlags) {
        if (!isNonEmptyString(flag)) continue;
        const parsed = toSpawnCondition('flag', flag);
        if (parsed) {
          addCondition(parsed.condition);
          if (parsed.sanitized) {
            fidelity.push({
              level: 'approximated',
              domain: 'zones',
              severity: 'info',
              entityId: gateId,
              fieldPath: `gates.${gateId}.requiredFlags`,
              message: `Gate '${gateId}' flag '${flag}' normalized to '${parsed.condition}' for SpawnCondition grammar.`,
              reason: 'gate-flag-normalized',
            });
          }
        }
      }
    }

    if (gateConditions.length === 0 && isNonEmptyString(rawGate.guardExpr)) {
      const expr = rawGate.guardExpr.trim();
      if (expr !== 'true') {
        if (validateSpawnCondition(expr) === null) {
          addCondition(expr);
        } else {
          fidelity.push({
            level: 'approximated',
            domain: 'zones',
            severity: 'warning',
            entityId: gateId,
            fieldPath: `gates.${gateId}.guardExpr`,
            message: `Gate '${gateId}' guardExpr '${expr}' cannot be expressed in SpawnCondition grammar and was not applied as an entryGate condition.`,
            reason: 'gate-guard-expr-untranslatable',
          });
        }
      }
    }

    // Attach or merge entryGate onto target zone when conditions exist
    if (gateConditions.length > 0) {
      if (!toZone.entryGate) {
        toZone.entryGate = {
          conditions: [...gateConditions],
          mode: 'hard',
          ...(isNonEmptyString(rawGate.unlockHint) ? { reason: rawGate.unlockHint.trim() } : {}),
        };
      } else {
        for (const c of gateConditions) {
          if (!toZone.entryGate.conditions.includes(c)) {
            toZone.entryGate.conditions.push(c);
          }
        }
        if (!toZone.entryGate.reason && isNonEmptyString(rawGate.unlockHint)) {
          toZone.entryGate.reason = rawGate.unlockHint.trim();
        }
      }
    }

    const kind = mapGateKindToConnectionKind(rawGate.gateKind);
    const firstCondition = gateConditions[0];

    connections.push({
      fromZoneId,
      toZoneId,
      label,
      kind,
      bidirectional,
      ...(firstCondition ? { condition: firstCondition } : {}),
    });

    if (!fromZone.exits.some((e) => e.targetZoneId === toZoneId && e.label === label)) {
      fromZone.exits.push({
        targetZoneId: toZoneId,
        label,
        ...(firstCondition ? { condition: firstCondition } : {}),
      });
    }

    if (bidirectional) {
      neighborPairs.get(fromZoneId)!.add(toZoneId);
      neighborPairs.get(toZoneId)!.add(fromZoneId);
    }

    if (fromZone.stratumId && toZone.stratumId && fromZone.stratumId !== toZone.stratumId) {
      stratumLinks.push({
        id: uniqueId(seenStratumLinkIds, `slink-${gateId}`, `slink-${gi + 1}`),
        fromStratumId: fromZone.stratumId,
        toStratumId: toZone.stratumId,
        fromZoneId,
        toZoneId,
        bidirectional,
        linkType: 'stairs',
      });
    }
  }

  for (const zone of zones) {
    zone.neighbors = [...neighborPairs.get(zone.id)!];
  }

  // 5. Select mode from zones[].mode (fallback to inferMode) and derive WorldMap bounding box
  let selectedMode: AuthoringMode | undefined;
  let bestCount = 0;
  for (const [m, count] of modeCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      selectedMode = m;
    } else if (count === bestCount && modeByZoneId.get(startZoneId) === m) {
      selectedMode = m;
    }
  }

  let maxRight = 0;
  let maxBottom = 0;
  for (const z of zones) {
    maxRight = Math.max(maxRight, z.gridX + z.gridWidth);
    maxBottom = Math.max(maxBottom, z.gridY + z.gridHeight);
  }
  const mapWidth = Math.max(1, Math.ceil(maxRight));
  const mapHeight = Math.max(1, Math.ceil(maxBottom));

  const projectId = pack.projectId.trim();
  const projectName = isNonEmptyString(pack.source.title)
    ? pack.source.title.trim()
    : isNonEmptyString(pack.quest?.title)
      ? pack.quest.title.trim()
      : projectId;
  const projectDescription = isNonEmptyString(pack.quest?.description)
    ? pack.quest.description.trim()
    : `Imported from Storyboard OS world-forge-pack (${pack.source.kind ?? 'storyboard'}).`;

  const tileSize = selectedMode ? MODE_GRID_DEFAULTS[selectedMode].tileSize : 32;

  const rawProject: WorldProject = {
    id: projectId,
    name: projectName,
    description: projectDescription,
    version: '1.0.0',
    schemaVersion: SCHEMA_VERSION,
    ...(selectedMode ? { mode: selectedMode } : {}),

    genre: 'fantasy',
    tones: ['atmospheric'],
    difficulty: 'intermediate',
    narratorTone: '',

    map: {
      id: `map-${projectId}`,
      name: projectName,
      description: '',
      gridWidth: mapWidth,
      gridHeight: mapHeight,
      tileSize,
    },
    zones,
    connections,
    districts: [],
    landmarks: [],

    factionPresences: [],
    pressureHotspots: [],
    dialogues: [],

    playerTemplate,
    progressionTrees: [],

    entityPlacements,
    itemPlacements,
    encounterAnchors,
    spawnPoints,
    craftingStations: [],
    marketNodes: [],

    ...(strata.length > 0 ? { strata } : {}),
    ...(stratumLinks.length > 0 ? { stratumLinks } : {}),

    tilesets: [],
    tileLayers: [],
    props: [],
    propPlacements: [],
    ambientLayers: [],
    assets: [],
    assetPacks: [],
  };

  if (!rawProject.mode) {
    const inferred = inferMode(rawProject);
    rawProject.mode = inferred;
    rawProject.map.tileSize = MODE_GRID_DEFAULTS[inferred].tileSize;
    fidelity.push({
      level: 'approximated',
      domain: 'world',
      severity: 'info',
      fieldPath: 'mode',
      message: `Authoring mode inferred as '${inferred}' (no valid zone mode found in world-forge-pack).`,
      reason: 'mode-inferred',
    });
  }

  // 6. Record lossless spatial mappings + dropped narrative-only fields
  fidelity.push({
    level: 'lossless',
    domain: 'zones',
    severity: 'info',
    fieldPath: 'zones',
    message: `Imported ${zones.length} zone(s)${strata.length > 0 ? ` across ${strata.length} stratum/strata` : ''} from world-forge-pack.`,
    reason: 'world-forge-pack-zones-imported',
  });
  if (entityPlacements.length > 0) {
    fidelity.push({
      level: 'lossless',
      domain: 'entities',
      severity: 'info',
      fieldPath: 'entityPlacements',
      message: `Imported ${entityPlacements.length} entity placement(s) from world-forge-pack.`,
      reason: 'world-forge-pack-entities-imported',
    });
  }
  if (itemPlacements.length > 0) {
    fidelity.push({
      level: 'lossless',
      domain: 'items',
      severity: 'info',
      fieldPath: 'itemPlacements',
      message: `Imported ${itemPlacements.length} item placement(s) from world-forge-pack.`,
      reason: 'world-forge-pack-items-imported',
    });
  }
  const verbatimEncounterCount = encounterAnchors.length - translatedEncounterCount;
  if (verbatimEncounterCount > 0) {
    fidelity.push({
      level: 'lossless',
      domain: 'world',
      severity: 'info',
      fieldPath: 'encounterAnchors',
      message: `Imported ${verbatimEncounterCount} encounter anchor(s) from world-forge-pack.`,
      reason: 'world-forge-pack-encounters-imported',
    });
  }
  if (connections.length > 0 || stratumLinks.length > 0) {
    fidelity.push({
      level: 'lossless',
      domain: 'world',
      severity: 'info',
      fieldPath: 'gates',
      message: `Imported ${connections.length} connection(s) and ${stratumLinks.length} stratum link(s) from world-forge-pack gates.`,
      reason: 'world-forge-pack-gates-imported',
    });
  }

  // Dropped narrative-only fields not represented on WorldProject
  const recordDroppedNarrative = (fieldPath: string, message: string, reason: string) => {
    warnings.push(message);
    fidelity.push({
      level: 'dropped',
      domain: 'world',
      severity: 'warning',
      fieldPath,
      message,
      reason,
    });
  };

  if (isPlainObject(pack.quest)) {
    const beatCount = Array.isArray(pack.quest.beatOrder) ? pack.quest.beatOrder.length : 0;
    recordDroppedNarrative(
      'quest',
      `Narrative-only field 'quest' (${beatCount} beat(s) in beatOrder) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-quest-dropped',
    );
  }
  if (isPlainObject(pack.nodes) && Object.keys(pack.nodes).length > 0) {
    recordDroppedNarrative(
      'nodes',
      `Narrative-only field 'nodes' (${Object.keys(pack.nodes).length} storyboard beat node(s)) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-nodes-dropped',
    );
  }
  if (isPlainObject(pack.combat) && Object.keys(pack.combat).length > 0) {
    recordDroppedNarrative(
      'combat',
      `Narrative-only field 'combat' (${Object.keys(pack.combat).length} combat timing spec(s)) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-combat-dropped',
    );
  }
  if (Array.isArray(pack.triggers) && pack.triggers.length > 0) {
    recordDroppedNarrative(
      'triggers',
      `Narrative-only field 'triggers' (${pack.triggers.length} beat trigger(s)) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-triggers-dropped',
    );
  }
  if (isPlainObject(pack.traceability) && Object.keys(pack.traceability).length > 0) {
    recordDroppedNarrative(
      'traceability',
      `Narrative-only field 'traceability' (${Object.keys(pack.traceability).length} frame trace record(s)) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-traceability-dropped',
    );
  }
  if (Array.isArray(pack.advisories) && pack.advisories.length > 0) {
    recordDroppedNarrative(
      'advisories',
      `Narrative-only field 'advisories' (${pack.advisories.length} compiler advisor${pack.advisories.length === 1 ? 'y' : 'ies'}) is not represented on WorldProject and was dropped.`,
      'world-forge-pack-advisories-dropped',
    );
  }

  // 7. Normalize & validate assembled WorldProject (fail closed if invalid)
  const project = normalizeProjectShape(rawProject) ?? rawProject;
  const validation = validateProject(project);
  if (!validation.valid) {
    return {
      success: false,
      message: `Converted world-forge-pack failed WorldProject schema validation (${validation.errors.length} error(s)).`,
      errors: validation.errors,
    };
  }

  const fidelityReport = buildFidelityReport(fidelity);
  const lossless = fidelityReport.summary.approximated === 0 && fidelityReport.summary.dropped === 0;

  return {
    success: true,
    project,
    format: WORLD_FORGE_PACK_FORMAT,
    warnings,
    lossless,
    fidelityReport,
    isValid: true,
    validationErrors: [],
  };
}
