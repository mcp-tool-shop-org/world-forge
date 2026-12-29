// project-shape.ts — empty-project factory, evidence discriminant, and deep v4/v5 normalizer
//
// These helpers live in @world-forge/schema so Studio, world-forge-mcp,
// headless export CLIs, and external consumers share one hardened, zero-dep
// project normalizer without importing React or Zustand.
// Semantic validity (dangling refs, empty loot tables, missing spawn points)
// stays in validateProject.

import type { WorldProject } from './project.js';
import { WORLD_PROJECT_REQUIRED_ARRAY_FIELDS } from './project.js';
import {
  DEFAULT_MODE,
  isValidMode,
  MODE_GRID_DEFAULTS,
  type AuthoringMode,
} from './authoring-mode.js';
import type {
  ConnectionKind,
  GravityDirection,
  Interactable,
  Landmark,
  PhysicsMode,
  TransitionEntity,
  TransitionEntityType,
  Zone,
  ZoneConnection,
  ZoneElevationRange,
  ZoneEntryGate,
  ZoneExit,
} from './spatial.js';
import type { District, FactionPresence, PatrolRoute, PressureHotspot } from './districts.js';
import type {
  CraftingStation,
  EncounterAnchor,
  EntityAI,
  EntityPlacement,
  EntityRole,
  ItemPlacement,
  ItemRarity,
  ItemSlot,
  LootTable,
  LootTableEntry,
  MarketNode,
  SpawnPoint,
} from './entities.js';
import type { Building, Hub, Stronghold } from './town.js';
import type { Stratum, StratumLink } from './stratum.js';
import type {
  HazardDefinition,
  HazardEffect,
  HazardPassability,
  HazardTrigger,
} from './hazard.js';
import type {
  DialogueChoice,
  DialogueCondition,
  DialogueDefinition,
  DialogueEffect,
  DialogueNode,
} from './dialogue.js';
import type { PlayerTemplate } from './player-template.js';
import type {
  ArchetypeDefinition,
  BackgroundDefinition,
  BuildCatalogDefinition,
  ClassEntanglement,
  CrossDisciplineTitle,
  DisciplineDefinition,
  TraitDefinition,
  TraitEffect,
  TraitEffectType,
} from './build-catalog.js';
import type {
  ProgressionEffect,
  ProgressionNode,
  ProgressionTreeDefinition,
} from './progression-tree.js';
import type {
  AmbientLayer,
  ParallaxLayer,
  PropDefinition,
  PropPlacement,
  TileDefinition,
  TileLayer,
  TilePlacement,
  Tileset,
} from './visual.js';
import type {
  AssetEntry,
  AssetKind,
  AssetPack,
  AssetProvenance,
  PackCompatibility,
} from './assets.js';
import {
  PRESENTATION_FACINGS,
  PRESENTATION_VIEWS,
  type PresentationActor,
  type PresentationCell,
  type WorldPresentation,
} from './presentation.js';
import { isPlainObject } from './shared-utils.js';

/** Upper bounds for imported map dimensions to prevent main-thread hangs or memory spikes. */
export const MAX_MAP_GRID_DIM = 4096;
export const MAX_MAP_TILE_SIZE = 512;

/** Keys strongly indicative of unrelated non-World-Forge JSON manifests (e.g. package.json, tsconfig.json). */
export const FOREIGN_MANIFEST_KEYS = [
  'scripts',
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'compilerOptions',
  'workspaces',
  'packageManager',
  'browserslist',
] as const;

/** Options controlling project shape normalization bounds and bare-object acceptance. */
export interface NormalizeProjectOptions {
  /**
   * When true, accept bare plain objects like `{}` even without positive WorldProject
   * evidence (used internally for ProjectBundle/KitBundle envelopes whose outer envelope
   * already established World Forge provenance). Defaults to false.
   */
  allowBareObject?: boolean;
  /** Maximum permitted `map.gridWidth` / `map.gridHeight`. Defaults to `MAX_MAP_GRID_DIM` (4096). */
  maxGridDim?: number;
  /** Maximum permitted `map.tileSize`. Defaults to `MAX_MAP_TILE_SIZE` (512). */
  maxTileSize?: number;
}

type PlainRecord = Record<string, unknown>;

const TRAIT_EFFECT_TYPES: readonly TraitEffectType[] = Object.values({
  'stat-modifier': 'stat-modifier',
  'resource-modifier': 'resource-modifier',
  'grant-tag': 'grant-tag',
  'verb-access': 'verb-access',
  'faction-modifier': 'faction-modifier',
} satisfies Record<TraitEffectType, TraitEffectType>);

const CONNECTION_KINDS: readonly ConnectionKind[] = Object.values({
  passage: 'passage',
  door: 'door',
  stairs: 'stairs',
  road: 'road',
  portal: 'portal',
  secret: 'secret',
  hazard: 'hazard',
  channel: 'channel',
  route: 'route',
  docking: 'docking',
  warp: 'warp',
  trail: 'trail',
} satisfies Record<ConnectionKind, ConnectionKind>);

const INTERACTABLE_TYPES: readonly Interactable['type'][] = Object.values({
  inspect: 'inspect',
  use: 'use',
  enter: 'enter',
  talk: 'talk',
  none: 'none',
} satisfies Record<Interactable['type'], Interactable['type']>);

const LANDMARK_INTERACTION_TYPES: readonly Landmark['interactionType'][] = Object.values({
  inspect: 'inspect',
  use: 'use',
  enter: 'enter',
  talk: 'talk',
  none: 'none',
} satisfies Record<Landmark['interactionType'], Landmark['interactionType']>);

const GRAVITY_DIRECTIONS: readonly GravityDirection[] = Object.values({
  down: 'down',
  up: 'up',
  none: 'none',
} satisfies Record<GravityDirection, GravityDirection>);

const PHYSICS_MODES: readonly PhysicsMode[] = Object.values({
  normal: 'normal',
  platformer: 'platformer',
  'zero-g': 'zero-g',
  aquatic: 'aquatic',
} satisfies Record<PhysicsMode, PhysicsMode>);

type ZoneCollisionType = NonNullable<Zone['collisionType']>;
const COLLISION_TYPES: readonly ZoneCollisionType[] = Object.values({
  walkable: 'walkable',
  water: 'water',
  hazard: 'hazard',
  void: 'void',
  custom: 'custom',
} satisfies Record<ZoneCollisionType, ZoneCollisionType>);

type EffectTarget = NonNullable<DialogueEffect['target']>;
const EFFECT_TARGETS: readonly EffectTarget[] = Object.values({
  actor: 'actor',
  target: 'target',
  zone: 'zone',
} satisfies Record<EffectTarget, EffectTarget>);

const ENTITY_ROLES: readonly EntityRole[] = Object.values({
  npc: 'npc',
  enemy: 'enemy',
  merchant: 'merchant',
  'quest-giver': 'quest-giver',
  companion: 'companion',
  boss: 'boss',
} satisfies Record<EntityRole, EntityRole>);

const ITEM_SLOTS: readonly ItemSlot[] = Object.values({
  weapon: 'weapon',
  armor: 'armor',
  trinket: 'trinket',
  tool: 'tool',
  accessory: 'accessory',
  consumable: 'consumable',
} satisfies Record<ItemSlot, ItemSlot>);

const ITEM_RARITIES: readonly ItemRarity[] = Object.values({
  common: 'common',
  uncommon: 'uncommon',
  rare: 'rare',
  legendary: 'legendary',
} satisfies Record<ItemRarity, ItemRarity>);

const AMBIENT_LAYER_TYPES: readonly AmbientLayer['type'][] = Object.values({
  fog: 'fog',
  rain: 'rain',
  dust: 'dust',
  glow: 'glow',
  shadow: 'shadow',
  custom: 'custom',
} satisfies Record<AmbientLayer['type'], AmbientLayer['type']>);

const ASSET_KINDS: readonly AssetKind[] = Object.values({
  portrait: 'portrait',
  sprite: 'sprite',
  background: 'background',
  icon: 'icon',
  tileset: 'tileset',
} satisfies Record<AssetKind, AssetKind>);

const HAZARD_TRIGGERS: readonly HazardTrigger[] = Object.values({
  'on-enter': 'on-enter',
  'per-turn': 'per-turn',
  'on-exit': 'on-exit',
  timed: 'timed',
} satisfies Record<HazardTrigger, HazardTrigger>);

const HAZARD_PASSABILITIES: readonly HazardPassability[] = Object.values({
  yes: 'yes',
  'flying-only': 'flying-only',
  never: 'never',
} satisfies Record<HazardPassability, HazardPassability>);

type StatusStacking = Extract<HazardEffect, { kind: 'status' }>['stacking'];
const STATUS_STACKINGS: readonly StatusStacking[] = Object.values({
  refresh: 'refresh',
  stack: 'stack',
  ignore: 'ignore',
} satisfies Record<StatusStacking, StatusStacking>);

const TRANSITION_TYPES: readonly TransitionEntityType[] = Object.values({
  elevator: 'elevator',
  warp: 'warp',
  transporter: 'transporter',
  'cargo-lift': 'cargo-lift',
  stairwell: 'stairwell',
} satisfies Record<TransitionEntityType, TransitionEntityType>);

/** Check whether an object key is a reserved prototype-pollution property name. */
export function isDangerousObjectKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/** Shallowly copy own enumerable properties from an untrusted plain object while dropping dangerous keys. */
function stripDangerousKeys(raw: PlainRecord): PlainRecord {
  const out: PlainRecord = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isDangerousObjectKey(k)) continue;
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

/** Safely copy finite numeric dictionaries from untrusted JSON without prototype pollution. */
function safeNumericRecord(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isPlainObject(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    if (isDangerousObjectKey(k)) continue;
    if (typeof val === 'number' && Number.isFinite(val)) {
      Object.defineProperty(out, k, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

/** Safely copy string dictionaries from untrusted JSON without prototype pollution. */
function safeStringRecord(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isPlainObject(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    if (isDangerousObjectKey(k)) continue;
    if (typeof val === 'string') {
      Object.defineProperty(out, k, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

/** Safely copy scalar (string | number | boolean) dictionaries without prototype pollution. */
function safeScalarRecord(v: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!isPlainObject(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    if (isDangerousObjectKey(k)) continue;
    if (
      typeof val === 'string' ||
      typeof val === 'boolean' ||
      (typeof val === 'number' && Number.isFinite(val))
    ) {
      Object.defineProperty(out, k, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function finiteNum(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function optFiniteNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function finitePositive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

function optBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function strArr(v: unknown, fallback: string[] = []): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : fallback;
}

function obj(v: unknown): PlainRecord | undefined {
  return isPlainObject(v) ? stripDangerousKeys(v) : undefined;
}

function objArr(v: unknown): PlainRecord[] {
  return Array.isArray(v)
    ? v.filter(isPlainObject).map((el) => stripDangerousKeys(el))
    : [];
}

function pickEnum<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  if (typeof v !== 'string') return undefined;
  for (const item of allowed) {
    if (item === v) return item;
  }
  return undefined;
}

function finiteNumberPair(v: unknown): readonly [number, number] | undefined {
  if (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    Number.isFinite(v[0]) &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[1])
  ) {
    return [v[0], v[1]];
  }
  return undefined;
}

function normalizeElevationRange(raw: unknown): ZoneElevationRange | undefined {
  const er = obj(raw);
  if (!er) return undefined;
  const floor = optFiniteNum(er.floor);
  const ceiling = optFiniteNum(er.ceiling);
  if (floor === undefined || ceiling === undefined) return undefined;
  return { floor, ceiling };
}

function normalizeZoneExit(ex: PlainRecord): ZoneExit {
  const condition = optStr(ex.condition);
  return {
    targetZoneId: str(ex.targetZoneId, ''),
    label: str(ex.label, ''),
    ...(condition !== undefined ? { condition } : {}),
  };
}

function normalizeInteractable(it: PlainRecord): Interactable {
  const description = optStr(it.description);
  return {
    name: str(it.name, ''),
    type: pickEnum(it.type, INTERACTABLE_TYPES) ?? 'none',
    ...(description !== undefined ? { description } : {}),
  };
}

function normalizeZoneEntryGate(raw: unknown): ZoneEntryGate | undefined {
  const eg = obj(raw);
  if (!eg) return undefined;
  const reason = optStr(eg.reason);
  return {
    conditions: strArr(eg.conditions),
    mode: eg.mode === 'soft' ? 'soft' : 'hard',
    ...(reason !== undefined ? { reason } : {}),
  };
}

function normalizeParallaxLayer(pl: PlainRecord): ParallaxLayer {
  return {
    id: str(pl.id, ''),
    depth: finiteNum(pl.depth, 0),
    assetRef: str(pl.assetRef, ''),
    scrollFactor: finiteNum(pl.scrollFactor, 1),
  };
}

function normalizeTraitEffect(raw: PlainRecord): TraitEffect {
  const stat = optStr(raw.stat);
  const resource = optStr(raw.resource);
  const tag = optStr(raw.tag);
  const verb = optStr(raw.verb);
  const faction = optStr(raw.faction);
  const amount = optFiniteNum(raw.amount);
  return {
    type: pickEnum(raw.type, TRAIT_EFFECT_TYPES) ?? 'stat-modifier',
    ...(stat !== undefined ? { stat } : {}),
    ...(resource !== undefined ? { resource } : {}),
    ...(tag !== undefined ? { tag } : {}),
    ...(verb !== undefined ? { verb } : {}),
    ...(faction !== undefined ? { faction } : {}),
    ...(amount !== undefined ? { amount } : {}),
  };
}

function normalizeDialogueCondition(raw: PlainRecord): DialogueCondition {
  return {
    type: str(raw.type, ''),
    params: safeScalarRecord(raw.params),
  };
}

function normalizeDialogueEffect(raw: PlainRecord): DialogueEffect {
  const target = pickEnum(raw.target, EFFECT_TARGETS);
  return {
    type: str(raw.type, ''),
    ...(target !== undefined ? { target } : {}),
    params: safeScalarRecord(raw.params),
  };
}

function normalizeDialogueChoice(raw: PlainRecord): DialogueChoice {
  const condRec = obj(raw.condition);
  return {
    id: str(raw.id, ''),
    text: str(raw.text, ''),
    nextNodeId: str(raw.nextNodeId, ''),
    ...(condRec ? { condition: normalizeDialogueCondition(condRec) } : {}),
    ...(raw.effects !== undefined
      ? { effects: objArr(raw.effects).map(normalizeDialogueEffect) }
      : {}),
  };
}

function normalizeProgressionEffect(raw: PlainRecord): ProgressionEffect {
  const target = pickEnum(raw.target, EFFECT_TARGETS);
  return {
    type: str(raw.type, ''),
    ...(target !== undefined ? { target } : {}),
    params: safeScalarRecord(raw.params),
  };
}

function normalizeEntityAI(raw: unknown): EntityAI | undefined {
  const ai = obj(raw);
  if (!ai) return undefined;
  const profileId = optStr(ai.profileId);
  return {
    ...(profileId !== undefined ? { profileId } : {}),
    ...(ai.goals !== undefined ? { goals: strArr(ai.goals) } : {}),
    ...(ai.fears !== undefined ? { fears: strArr(ai.fears) } : {}),
  };
}

function normalizeAssetProvenance(raw: unknown): AssetProvenance | undefined {
  const p = obj(raw);
  if (!p) return undefined;
  const source = optStr(p.source);
  const author = optStr(p.author);
  const license = optStr(p.license);
  const createdAt = optStr(p.createdAt);
  return {
    ...(source !== undefined ? { source } : {}),
    ...(author !== undefined ? { author } : {}),
    ...(license !== undefined ? { license } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
  };
}

function normalizePackCompatibility(raw: unknown): PackCompatibility | undefined {
  const c = obj(raw);
  if (!c) return undefined;
  const minSchemaVersion = optStr(c.minSchemaVersion);
  const engineVersion = optStr(c.engineVersion);
  return {
    ...(minSchemaVersion !== undefined ? { minSchemaVersion } : {}),
    ...(engineVersion !== undefined ? { engineVersion } : {}),
  };
}

function normalizeHazardEffect(raw: PlainRecord): HazardEffect | undefined {
  switch (raw.kind) {
    case 'damage': {
      const amountIsPercentMaxHp = optBool(raw.amountIsPercentMaxHp);
      const durationTicks = optFiniteNum(raw.durationTicks);
      return {
        kind: 'damage',
        amount: finiteNum(raw.amount, 0),
        ...(amountIsPercentMaxHp !== undefined ? { amountIsPercentMaxHp } : {}),
        tickOn: raw.tickOn === 'turn-start' ? 'turn-start' : 'turn-end',
        ...(durationTicks !== undefined ? { durationTicks } : {}),
      };
    }
    case 'status':
      return {
        kind: 'status',
        statusId: str(raw.statusId, ''),
        chance: finiteNum(raw.chance, 1),
        stacking: pickEnum(raw.stacking, STATUS_STACKINGS) ?? 'refresh',
      };
    case 'instakill':
      return { kind: 'instakill' };
    case 'ignite':
      return {
        kind: 'ignite',
        igniteChance: finiteNum(raw.igniteChance, 1),
      };
    default:
      return undefined;
  }
}

function normalizeLootTableEntry(raw: PlainRecord): LootTableEntry {
  const qtyRec = obj(raw.quantity);
  const minQty = qtyRec ? optFiniteNum(qtyRec.min) : undefined;
  const maxQty = qtyRec ? optFiniteNum(qtyRec.max) : undefined;
  const condition = optStr(raw.condition);
  const rarity = pickEnum(raw.rarity, ITEM_RARITIES);
  return {
    itemId: str(raw.itemId, ''),
    weight: finiteNum(raw.weight, 1),
    ...(minQty !== undefined && maxQty !== undefined
      ? { quantity: { min: minQty, max: maxQty } }
      : {}),
    ...(condition !== undefined ? { condition } : {}),
    ...(rarity !== undefined ? { rarity } : {}),
  };
}

function normalizePresentation(rawPres: PlainRecord): WorldPresentation {
  const rawZoneCells = obj(rawPres.zoneCells) ?? {};
  const zoneCells: Record<string, PresentationCell> = {};
  for (const [k, val] of Object.entries(rawZoneCells)) {
    if (isDangerousObjectKey(k)) continue;
    const pair = finiteNumberPair(val);
    if (pair) {
      Object.defineProperty(zoneCells, k, {
        value: pair,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }

  const occupancy: PresentationActor[] = objArr(rawPres.occupancy).map((row) => {
    const why = optStr(row.why);
    return {
      id: str(row.id, ''),
      character: str(row.character, ''),
      zone: str(row.zone, ''),
      cell: finiteNumberPair(row.cell) ?? [0, 0],
      facing: pickEnum(row.facing, PRESENTATION_FACINGS) ?? PRESENTATION_FACINGS[0],
      ...(row.y_sort_proof === 'front' ? { y_sort_proof: 'front' as const } : {}),
      ...(why !== undefined ? { why } : {}),
    };
  });

  return {
    view: pickEnum(rawPres.view, PRESENTATION_VIEWS) ?? PRESENTATION_VIEWS[0],
    tile: finiteNumberPair(rawPres.tile) ?? [256, 128],
    span: finiteNum(rawPres.span, 3),
    zoneCells,
    ...(isPlainObject(rawPres.floor) ? { floor: safeStringRecord(rawPres.floor) } : {}),
    occupancy,
  };
}

function normalizeBuildCatalog(rawCatalog: unknown): BuildCatalogDefinition | undefined {
  const c = obj(rawCatalog);
  if (!c) return undefined;
  const archetypes: ArchetypeDefinition[] = objArr(c.archetypes).map((ar) => ({
    id: str(ar.id, ''),
    name: str(ar.name, ''),
    description: str(ar.description, ''),
    statPriorities: safeNumericRecord(ar.statPriorities),
    ...(ar.resourceOverrides !== undefined
      ? { resourceOverrides: safeNumericRecord(ar.resourceOverrides) }
      : {}),
    startingTags: strArr(ar.startingTags),
    ...(ar.startingInventory !== undefined
      ? { startingInventory: strArr(ar.startingInventory) }
      : {}),
    progressionTreeId: str(ar.progressionTreeId, ''),
    ...(ar.grantedVerbs !== undefined ? { grantedVerbs: strArr(ar.grantedVerbs) } : {}),
  }));

  const backgrounds: BackgroundDefinition[] = objArr(c.backgrounds).map((br) => ({
    id: str(br.id, ''),
    name: str(br.name, ''),
    description: str(br.description, ''),
    statModifiers: safeNumericRecord(br.statModifiers),
    startingTags: strArr(br.startingTags),
    ...(br.startingInventory !== undefined
      ? { startingInventory: strArr(br.startingInventory) }
      : {}),
    ...(br.factionModifiers !== undefined
      ? { factionModifiers: safeNumericRecord(br.factionModifiers) }
      : {}),
  }));

  const traits: TraitDefinition[] = objArr(c.traits).map((tr) => ({
    id: str(tr.id, ''),
    name: str(tr.name, ''),
    description: str(tr.description, ''),
    category: tr.category === 'flaw' ? 'flaw' : 'perk',
    effects: objArr(tr.effects).map(normalizeTraitEffect),
    ...(tr.incompatibleWith !== undefined
      ? { incompatibleWith: strArr(tr.incompatibleWith) }
      : {}),
  }));

  const disciplines: DisciplineDefinition[] = objArr(c.disciplines).map((dr) => ({
    id: str(dr.id, ''),
    name: str(dr.name, ''),
    description: str(dr.description, ''),
    grantedVerb: str(dr.grantedVerb, ''),
    passive: normalizeTraitEffect(obj(dr.passive) ?? {}),
    drawback: normalizeTraitEffect(obj(dr.drawback) ?? {}),
    ...(dr.requiredTags !== undefined ? { requiredTags: strArr(dr.requiredTags) } : {}),
  }));

  const crossTitles: CrossDisciplineTitle[] = objArr(c.crossTitles).map((ctr) => ({
    archetypeId: str(ctr.archetypeId, ''),
    disciplineId: str(ctr.disciplineId, ''),
    title: str(ctr.title, ''),
    tags: strArr(ctr.tags),
  }));

  const entanglements: ClassEntanglement[] = objArr(c.entanglements).map((enr) => ({
    id: str(enr.id, ''),
    archetypeId: str(enr.archetypeId, ''),
    disciplineId: str(enr.disciplineId, ''),
    description: str(enr.description, ''),
    effects: objArr(enr.effects).map(normalizeTraitEffect),
  }));

  return {
    statBudget: finiteNum(c.statBudget, 0),
    maxTraits: finiteNum(c.maxTraits, 0),
    requiredFlaws: finiteNum(c.requiredFlaws, 0),
    archetypes,
    backgrounds,
    traits,
    disciplines,
    crossTitles,
    entanglements,
  };
}

/**
 * Positive format-discriminant check for WorldProject JSON objects.
 *
 * Accepts:
 * - Any plain object with a `zones` array (all real v4/v5 WorldProjects, samples, kits, templates).
 * - Any plain object with a plausible `map` object (`gridWidth`/`gridHeight`/`tileSize`/`id`/`name`).
 * - Legacy pre-zones WorldProject stubs carrying both non-empty string `id` AND non-empty string `name`
 *   without foreign manifest keys (`scripts`, `dependencies`, `compilerOptions`, etc.).
 *
 * Rejects `{}` and unrelated JSON such as `package.json` or `tsconfig.json`.
 */
export function hasWorldProjectEvidence(data: unknown): data is Record<string, unknown> {
  if (!isPlainObject(data)) return false;

  if (Array.isArray(data.zones)) return true;

  if (isPlainObject(data.map)) {
    const m = data.map;
    if (
      Object.hasOwn(m, 'gridWidth') ||
      Object.hasOwn(m, 'gridHeight') ||
      Object.hasOwn(m, 'tileSize') ||
      typeof m.id === 'string' ||
      typeof m.name === 'string'
    ) {
      return true;
    }
  }

  const hasNonEmptyId = typeof data.id === 'string' && data.id.trim().length > 0;
  const hasNonEmptyName = typeof data.name === 'string' && data.name.trim().length > 0;
  if (hasNonEmptyId && hasNonEmptyName) {
    const looksLikeForeignManifest = FOREIGN_MANIFEST_KEYS.some((k) => Object.hasOwn(data, k));
    if (!looksLikeForeignManifest) return true;
  }

  return false;
}

export function createEmptyProject(mode?: AuthoringMode): WorldProject {
  const gridMode = mode !== undefined && isValidMode(mode) ? mode : DEFAULT_MODE;
  const grid = MODE_GRID_DEFAULTS[gridMode];
  return {
    id: 'new-project',
    name: 'Untitled World',
    description: '',
    version: '0.1.0',
    genre: 'fantasy',
    difficulty: 'beginner',
    narratorTone: '',
    mode: gridMode,
    map: {
      id: 'map-1',
      name: 'Map',
      description: '',
      gridWidth: grid.width,
      gridHeight: grid.height,
      tileSize: grid.tileSize,
    },
    zones: [],
    connections: [],
    districts: [],
    landmarks: [],
    factionPresences: [],
    pressureHotspots: [],
    dialogues: [],
    progressionTrees: [],
    entityPlacements: [],
    itemPlacements: [],
    encounterAnchors: [],
    spawnPoints: [],
    craftingStations: [],
    marketNodes: [],
    tilesets: [],
    tileLayers: [],
    props: [],
    propPlacements: [],
    ambientLayers: [],
    assets: [],
    assetPacks: [],
    tones: ['atmospheric'],
    buildings: [],
    hubs: [],
    strongholds: [],
    strata: [],
    stratumLinks: [],
    hazardDefinitions: [],
  };
}

/**
 * Exhaustive hardened shape-normalizer for a document about to be loaded or inspected.
 *
 * - Enforces positive WorldProject evidence by default (rejecting `{}`, `package.json`,
 *   `tsconfig.json` unless `{ allowBareObject: true }` is explicitly set).
 * - Clamps `map.gridWidth` / `map.gridHeight` and `map.tileSize` to finite positive bounds.
 * - Filters non-plain-object entries from every WorldProject array and backfills required
 *   nested arrays, coordinates, and prototype-safe dictionaries (`__proto__`, `constructor`,
 *   `prototype` keys are stripped via `Object.defineProperty`).
 * - Leaves omitted optional top-level arrays `undefined`; coerces present-but-wrong-typed
 *   values safely.
 *
 * Returns `null` when `raw` is not a plausible project object.
 */
export function normalizeProjectShape(
  raw: unknown,
  options?: NormalizeProjectOptions,
): WorldProject | null {
  if (!isPlainObject(raw)) return null;
  if (!options?.allowBareObject && !hasWorldProjectEvidence(raw)) return null;

  const r = stripDangerousKeys(raw);
  const mode = typeof r.mode === 'string' && isValidMode(r.mode) ? r.mode : undefined;
  const empty = createEmptyProject(mode);

  const maxGridDim =
    typeof options?.maxGridDim === 'number' && Number.isFinite(options.maxGridDim) && options.maxGridDim >= 1
      ? Math.floor(options.maxGridDim)
      : MAX_MAP_GRID_DIM;
  const maxTileSize =
    typeof options?.maxTileSize === 'number' && Number.isFinite(options.maxTileSize) && options.maxTileSize >= 1
      ? options.maxTileSize
      : MAX_MAP_TILE_SIZE;

  function normalizeMap(rawMap: unknown): WorldProject['map'] {
    const m = obj(rawMap);
    if (!m) return empty.map;
    const rawTileSize = finitePositive(m.tileSize) ?? empty.map.tileSize;
    const rawGridW = finitePositive(m.gridWidth) ?? empty.map.gridWidth;
    const rawGridH = finitePositive(m.gridHeight) ?? empty.map.gridHeight;
    return {
      id: str(m.id, empty.map.id),
      name: str(m.name, empty.map.name),
      description: str(m.description, empty.map.description),
      tileSize: Math.min(maxTileSize, rawTileSize),
      gridWidth: Math.min(maxGridDim, Math.max(1, Math.floor(rawGridW))),
      gridHeight: Math.min(maxGridDim, Math.max(1, Math.floor(rawGridH))),
    };
  }

  const schemaVersion = optStr(r.schemaVersion);
  const author = optStr(r.author);
  const license = optStr(r.license);
  const category = optStr(r.category);

  const zones: Zone[] = objArr(r.zones).map((zr) => {
    const parentDistrictId = optStr(zr.parentDistrictId);
    const backgroundId = optStr(zr.backgroundId);
    const tilesetId = optStr(zr.tilesetId);
    const elevation = optFiniteNum(zr.elevation);
    const elevationRange = normalizeElevationRange(zr.elevationRange);
    const stratumId = optStr(zr.stratumId);
    const entryGate = normalizeZoneEntryGate(zr.entryGate);
    const skylineRef = optStr(zr.skylineRef);
    const gravityOverride = optFiniteNum(zr.gravityOverride);
    const gravityDirection = pickEnum(zr.gravityDirection, GRAVITY_DIRECTIONS);
    const physicsMode = pickEnum(zr.physicsMode, PHYSICS_MODES);
    const skyAtmosphereRef = optStr(zr.skyAtmosphereRef);
    const directionalLightYaw = optFiniteNum(zr.directionalLightYaw);
    const directionalLightPitch = optFiniteNum(zr.directionalLightPitch);
    const skyLightIntensity = optFiniteNum(zr.skyLightIntensity);
    const timeOfDay = optStr(zr.timeOfDay);
    const collisionType = pickEnum(zr.collisionType, COLLISION_TYPES);
    return {
      id: str(zr.id, ''),
      name: str(zr.name, ''),
      description: str(zr.description, ''),
      tags: strArr(zr.tags),
      gridX: finiteNum(zr.gridX, 0),
      gridY: finiteNum(zr.gridY, 0),
      gridWidth: finiteNum(zr.gridWidth, 1),
      gridHeight: finiteNum(zr.gridHeight, 1),
      light: finiteNum(zr.light, 0),
      noise: finiteNum(zr.noise, 0),
      neighbors: strArr(zr.neighbors),
      exits: objArr(zr.exits).map(normalizeZoneExit),
      hazards: strArr(zr.hazards),
      interactables: objArr(zr.interactables).map(normalizeInteractable),
      ...(parentDistrictId !== undefined ? { parentDistrictId } : {}),
      ...(backgroundId !== undefined ? { backgroundId } : {}),
      ...(tilesetId !== undefined ? { tilesetId } : {}),
      ...(elevation !== undefined ? { elevation } : {}),
      ...(elevationRange !== undefined ? { elevationRange } : {}),
      ...(stratumId !== undefined ? { stratumId } : {}),
      ...(zr.hazardRefs !== undefined ? { hazardRefs: strArr(zr.hazardRefs) } : {}),
      ...(entryGate !== undefined ? { entryGate } : {}),
      ...(zr.parallaxLayers !== undefined
        ? { parallaxLayers: objArr(zr.parallaxLayers).map(normalizeParallaxLayer) }
        : {}),
      ...(skylineRef !== undefined ? { skylineRef } : {}),
      ...(gravityOverride !== undefined ? { gravityOverride } : {}),
      ...(gravityDirection !== undefined ? { gravityDirection } : {}),
      ...(physicsMode !== undefined ? { physicsMode } : {}),
      ...(skyAtmosphereRef !== undefined ? { skyAtmosphereRef } : {}),
      ...(directionalLightYaw !== undefined ? { directionalLightYaw } : {}),
      ...(directionalLightPitch !== undefined ? { directionalLightPitch } : {}),
      ...(skyLightIntensity !== undefined ? { skyLightIntensity } : {}),
      ...(timeOfDay !== undefined ? { timeOfDay } : {}),
      ...(collisionType !== undefined ? { collisionType } : {}),
    };
  });

  const connections: ZoneConnection[] = objArr(r.connections).map((cr) => {
    const label = optStr(cr.label);
    const kind = pickEnum(cr.kind, CONNECTION_KINDS);
    const condition = optStr(cr.condition);
    return {
      fromZoneId: str(cr.fromZoneId, ''),
      toZoneId: str(cr.toZoneId, ''),
      bidirectional: Boolean(cr.bidirectional),
      ...(label !== undefined ? { label } : {}),
      ...(kind !== undefined ? { kind } : {}),
      ...(condition !== undefined ? { condition } : {}),
    };
  });

  const districts: District[] = objArr(r.districts).map((dr) => {
    const controllingFaction = optStr(dr.controllingFaction);
    const ep = isPlainObject(dr.economyProfile) ? dr.economyProfile : undefined;
    const rawMetrics = isPlainObject(dr.baseMetrics) ? dr.baseMetrics : {};
    return {
      id: str(dr.id, ''),
      name: str(dr.name, ''),
      zoneIds: strArr(dr.zoneIds),
      tags: strArr(dr.tags),
      ...(controllingFaction !== undefined ? { controllingFaction } : {}),
      baseMetrics: {
        commerce: finiteNum(rawMetrics.commerce, 50),
        morale: finiteNum(rawMetrics.morale, 50),
        safety: finiteNum(rawMetrics.safety, 50),
        stability: finiteNum(rawMetrics.stability, 50),
      },
      economyProfile: {
        supplyCategories: ep ? strArr(ep.supplyCategories) : [],
        scarcityDefaults: ep ? safeNumericRecord(ep.scarcityDefaults) : {},
      },
    };
  });

  const landmarks: Landmark[] = objArr(r.landmarks).map((lr) => {
    const iconId = optStr(lr.iconId);
    return {
      id: str(lr.id, ''),
      name: str(lr.name, ''),
      zoneId: str(lr.zoneId, ''),
      description: str(lr.description, ''),
      gridX: finiteNum(lr.gridX, 0),
      gridY: finiteNum(lr.gridY, 0),
      tags: strArr(lr.tags),
      interactionType: pickEnum(lr.interactionType, LANDMARK_INTERACTION_TYPES) ?? 'none',
      ...(iconId !== undefined ? { iconId } : {}),
    };
  });

  const factionPresences: FactionPresence[] = objArr(r.factionPresences).map((fr) => {
    const patrolRoutes: PatrolRoute[] | undefined =
      fr.patrolRoutes !== undefined
        ? objArr(fr.patrolRoutes).map((pr) => ({ zoneIds: strArr(pr.zoneIds) }))
        : undefined;
    return {
      factionId: str(fr.factionId, ''),
      districtIds: strArr(fr.districtIds),
      influence: finiteNum(fr.influence, 0),
      alertLevel: finiteNum(fr.alertLevel, 0),
      ...(patrolRoutes !== undefined ? { patrolRoutes } : {}),
    };
  });

  const pressureHotspots: PressureHotspot[] = objArr(r.pressureHotspots).map((hr) => ({
    id: str(hr.id, ''),
    zoneId: str(hr.zoneId, ''),
    pressureType: str(hr.pressureType, ''),
    baseProbability: finiteNum(hr.baseProbability, 0),
    tags: strArr(hr.tags),
  }));

  const dialogues: DialogueDefinition[] = objArr(r.dialogues).map((dlr) => {
    const rawNodes = isPlainObject(dlr.nodes) ? dlr.nodes : {};
    const nodes: Record<string, DialogueNode> = {};
    for (const [k, v] of Object.entries(rawNodes)) {
      if (isDangerousObjectKey(k) || !isPlainObject(v)) continue;
      const cleanNode = stripDangerousKeys(v);
      const nextNodeId = optStr(cleanNode.nextNodeId);
      const normalizedNode: DialogueNode = {
        id: str(cleanNode.id, k),
        speaker: str(cleanNode.speaker, ''),
        text: str(cleanNode.text, ''),
        ...(cleanNode.choices !== undefined
          ? { choices: objArr(cleanNode.choices).map(normalizeDialogueChoice) }
          : {}),
        ...(cleanNode.effects !== undefined
          ? { effects: objArr(cleanNode.effects).map(normalizeDialogueEffect) }
          : {}),
        ...(nextNodeId !== undefined ? { nextNodeId } : {}),
      };
      Object.defineProperty(nodes, k, {
        value: normalizedNode,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return {
      id: str(dlr.id, ''),
      speakers: strArr(dlr.speakers),
      entryNodeId: str(dlr.entryNodeId, ''),
      nodes,
    };
  });

  const progressionTrees: ProgressionTreeDefinition[] = objArr(r.progressionTrees).map((trr) => ({
    id: str(trr.id, ''),
    name: str(trr.name, ''),
    currency: str(trr.currency, ''),
    nodes: objArr(trr.nodes).map((nr): ProgressionNode => {
      const description = optStr(nr.description);
      return {
        id: str(nr.id, ''),
        name: str(nr.name, ''),
        ...(description !== undefined ? { description } : {}),
        cost: finiteNum(nr.cost, 0),
        ...(nr.requires !== undefined ? { requires: strArr(nr.requires) } : {}),
        effects: objArr(nr.effects).map(normalizeProgressionEffect),
      };
    }),
  }));

  const entityPlacements: EntityPlacement[] = objArr(r.entityPlacements).map((er) => {
    const name = optStr(er.name);
    const gridX = optFiniteNum(er.gridX);
    const gridY = optFiniteNum(er.gridY);
    const spawnCondition = optStr(er.spawnCondition);
    const factionId = optStr(er.factionId);
    const dialogueId = optStr(er.dialogueId);
    const ai = normalizeEntityAI(er.ai);
    const portraitId = optStr(er.portraitId);
    const spriteId = optStr(er.spriteId);
    return {
      entityId: str(er.entityId, ''),
      zoneId: str(er.zoneId, ''),
      role: pickEnum(er.role, ENTITY_ROLES) ?? 'npc',
      ...(name !== undefined ? { name } : {}),
      ...(gridX !== undefined ? { gridX } : {}),
      ...(gridY !== undefined ? { gridY } : {}),
      ...(spawnCondition !== undefined ? { spawnCondition } : {}),
      ...(factionId !== undefined ? { factionId } : {}),
      ...(dialogueId !== undefined ? { dialogueId } : {}),
      ...(isPlainObject(er.stats) ? { stats: safeNumericRecord(er.stats) } : {}),
      ...(isPlainObject(er.resources) ? { resources: safeNumericRecord(er.resources) } : {}),
      ...(ai !== undefined ? { ai } : {}),
      ...(er.tags !== undefined ? { tags: strArr(er.tags) } : {}),
      ...(isPlainObject(er.custom) ? { custom: safeStringRecord(er.custom) } : {}),
      ...(portraitId !== undefined ? { portraitId } : {}),
      ...(spriteId !== undefined ? { spriteId } : {}),
    };
  });

  const itemPlacements: ItemPlacement[] = objArr(r.itemPlacements).map((ir) => {
    const name = optStr(ir.name);
    const description = optStr(ir.description);
    const gridX = optFiniteNum(ir.gridX);
    const gridY = optFiniteNum(ir.gridY);
    const container = optStr(ir.container);
    const slot = pickEnum(ir.slot, ITEM_SLOTS);
    const rarity = pickEnum(ir.rarity, ITEM_RARITIES);
    const iconId = optStr(ir.iconId);
    const lootTableId = optStr(ir.lootTableId);
    return {
      itemId: str(ir.itemId, ''),
      zoneId: str(ir.zoneId, ''),
      hidden: Boolean(ir.hidden),
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(gridX !== undefined ? { gridX } : {}),
      ...(gridY !== undefined ? { gridY } : {}),
      ...(container !== undefined ? { container } : {}),
      ...(slot !== undefined ? { slot } : {}),
      ...(rarity !== undefined ? { rarity } : {}),
      ...(isPlainObject(ir.statModifiers) ? { statModifiers: safeNumericRecord(ir.statModifiers) } : {}),
      ...(isPlainObject(ir.resourceModifiers)
        ? { resourceModifiers: safeNumericRecord(ir.resourceModifiers) }
        : {}),
      ...(ir.grantedTags !== undefined ? { grantedTags: strArr(ir.grantedTags) } : {}),
      ...(ir.grantedVerbs !== undefined ? { grantedVerbs: strArr(ir.grantedVerbs) } : {}),
      ...(iconId !== undefined ? { iconId } : {}),
      ...(lootTableId !== undefined ? { lootTableId } : {}),
    };
  });

  const encounterAnchors: EncounterAnchor[] = objArr(r.encounterAnchors).map((er) => ({
    id: str(er.id, ''),
    zoneId: str(er.zoneId, ''),
    encounterType: str(er.encounterType, ''),
    enemyIds: strArr(er.enemyIds),
    probability: finiteNum(er.probability, 0.5),
    cooldownTurns: finiteNum(er.cooldownTurns, 0),
    tags: strArr(er.tags),
  }));

  const spawnPoints: SpawnPoint[] = objArr(r.spawnPoints).map((sr) => ({
    id: str(sr.id, ''),
    zoneId: str(sr.zoneId, ''),
    gridX: finiteNum(sr.gridX, 0),
    gridY: finiteNum(sr.gridY, 0),
    isDefault: Boolean(sr.isDefault),
  }));

  const craftingStations: CraftingStation[] = objArr(r.craftingStations).map((cr) => ({
    id: str(cr.id, ''),
    zoneId: str(cr.zoneId, ''),
    stationType: str(cr.stationType, ''),
    availableRecipes: strArr(cr.availableRecipes),
  }));

  const marketNodes: MarketNode[] = objArr(r.marketNodes).map((mr) => {
    const merchantEntityId = optStr(mr.merchantEntityId);
    return {
      id: str(mr.id, ''),
      zoneId: str(mr.zoneId, ''),
      ...(merchantEntityId !== undefined ? { merchantEntityId } : {}),
      supplyCategories: strArr(mr.supplyCategories),
      priceModifier: finiteNum(mr.priceModifier, 1),
      contrabandAvailable: Boolean(mr.contrabandAvailable),
    };
  });

  const tilesets: Tileset[] = objArr(r.tilesets).map((tsr) => {
    const tilesetId = str(tsr.id, '');
    const imagePath = optStr(tsr.imagePath);
    const imageWidth = optFiniteNum(tsr.imageWidth);
    const imageHeight = optFiniteNum(tsr.imageHeight);
    const tiles: TileDefinition[] = objArr(tsr.tiles).map((tr) => ({
      id: str(tr.id, ''),
      tilesetId: str(tr.tilesetId, tilesetId),
      row: finiteNum(tr.row, 0),
      col: finiteNum(tr.col, 0),
      tags: strArr(tr.tags),
      walkable: Boolean(tr.walkable),
      opacity: finiteNum(tr.opacity, 1),
    }));
    return {
      id: tilesetId,
      name: str(tsr.name, ''),
      tileWidth: finitePositive(tsr.tileWidth) ?? 32,
      tileHeight: finitePositive(tsr.tileHeight) ?? 32,
      ...(imagePath !== undefined ? { imagePath } : {}),
      ...(imageWidth !== undefined ? { imageWidth } : {}),
      ...(imageHeight !== undefined ? { imageHeight } : {}),
      tiles,
    };
  });

  const tileLayers: TileLayer[] = objArr(r.tileLayers).map((tlr) => {
    const tiles: TilePlacement[] = objArr(tlr.tiles).map((tpr) => {
      const id = optStr(tpr.id);
      return {
        ...(id !== undefined ? { id } : {}),
        tileId: str(tpr.tileId, ''),
        gridX: finiteNum(tpr.gridX, 0),
        gridY: finiteNum(tpr.gridY, 0),
      };
    });
    return {
      id: str(tlr.id, ''),
      name: str(tlr.name, ''),
      zIndex: finiteNum(tlr.zIndex, 0),
      tiles,
    };
  });

  const props: PropDefinition[] = objArr(r.props).map((prr) => {
    const imagePath = optStr(prr.imagePath);
    return {
      id: str(prr.id, ''),
      name: str(prr.name, ''),
      ...(imagePath !== undefined ? { imagePath } : {}),
      width: finitePositive(prr.width) ?? 1,
      height: finitePositive(prr.height) ?? 1,
      tags: strArr(prr.tags),
      walkable: Boolean(prr.walkable),
      interactable: Boolean(prr.interactable),
    };
  });

  const propPlacements: PropPlacement[] = objArr(r.propPlacements).map((ppr) => {
    const zoneId = optStr(ppr.zoneId);
    return {
      id: str(ppr.id, ''),
      propId: str(ppr.propId, ''),
      gridX: finiteNum(ppr.gridX, 0),
      gridY: finiteNum(ppr.gridY, 0),
      ...(zoneId !== undefined ? { zoneId } : {}),
    };
  });

  const ambientLayers: AmbientLayer[] = objArr(r.ambientLayers).map((alr) => {
    const color = optStr(alr.color);
    return {
      id: str(alr.id, ''),
      name: str(alr.name, ''),
      zoneIds: strArr(alr.zoneIds),
      type: pickEnum(alr.type, AMBIENT_LAYER_TYPES) ?? 'fog',
      intensity: finiteNum(alr.intensity, 0.5),
      ...(color !== undefined ? { color } : {}),
    };
  });

  const assets: AssetEntry[] = objArr(r.assets).map((ar) => {
    const version = optStr(ar.version);
    const provenance = normalizeAssetProvenance(ar.provenance);
    const packId = optStr(ar.packId);
    return {
      id: str(ar.id, ''),
      kind: pickEnum(ar.kind, ASSET_KINDS) ?? 'sprite',
      label: str(ar.label, ''),
      path: str(ar.path, ''),
      ...(version !== undefined ? { version } : {}),
      tags: strArr(ar.tags),
      ...(provenance !== undefined ? { provenance } : {}),
      ...(packId !== undefined ? { packId } : {}),
    };
  });

  const assetPacks: AssetPack[] = objArr(r.assetPacks).map((apr) => {
    const description = optStr(apr.description);
    const theme = optStr(apr.theme);
    const source = optStr(apr.source);
    const licenseField = optStr(apr.license);
    const authorField = optStr(apr.author);
    const compatibility = normalizePackCompatibility(apr.compatibility);
    return {
      id: str(apr.id, ''),
      label: str(apr.label, ''),
      version: str(apr.version, '1.0.0'),
      ...(description !== undefined ? { description } : {}),
      tags: strArr(apr.tags),
      ...(theme !== undefined ? { theme } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(licenseField !== undefined ? { license: licenseField } : {}),
      ...(authorField !== undefined ? { author: authorField } : {}),
      ...(compatibility !== undefined ? { compatibility } : {}),
    };
  });

  const next: WorldProject = {
    id: str(r.id, empty.id),
    name: str(r.name, empty.name),
    description: str(r.description, empty.description),
    version: str(r.version, empty.version),
    genre: str(r.genre, empty.genre),
    tones: strArr(r.tones, empty.tones),
    difficulty: str(r.difficulty, empty.difficulty),
    narratorTone: str(r.narratorTone, empty.narratorTone),
    ...(schemaVersion !== undefined ? { schemaVersion } : {}),
    mode: mode ?? empty.mode,
    ...(author !== undefined ? { author } : {}),
    ...(license !== undefined ? { license } : {}),
    ...(category !== undefined ? { category } : {}),
    map: normalizeMap(r.map),
    zones,
    connections,
    districts,
    landmarks,
    factionPresences,
    pressureHotspots,
    dialogues,
    progressionTrees,
    entityPlacements,
    itemPlacements,
    encounterAnchors,
    spawnPoints,
    craftingStations,
    marketNodes,
    tilesets,
    tileLayers,
    props,
    propPlacements,
    ambientLayers,
    assets,
    assetPacks,
  };

  // Optional-in-schema array fields: keep undefined when omitted, normalize when present.
  if (r.projectTags !== undefined) {
    next.projectTags = strArr(r.projectTags);
  }

  if (r.buildings !== undefined) {
    next.buildings = objArr(r.buildings).map((br): Building => {
      const zoneId = optStr(br.zoneId);
      const interiorZoneId = optStr(br.interiorZoneId);
      return {
        id: str(br.id, ''),
        name: str(br.name, ''),
        buildingType: str(br.buildingType, ''),
        gridX: finiteNum(br.gridX, 0),
        gridY: finiteNum(br.gridY, 0),
        width: finiteNum(br.width, 1),
        height: finiteNum(br.height, 1),
        ...(zoneId !== undefined ? { zoneId } : {}),
        ...(interiorZoneId !== undefined ? { interiorZoneId } : {}),
        tags: strArr(br.tags),
      };
    });
  }

  if (r.hubs !== undefined) {
    next.hubs = objArr(r.hubs).map((hr): Hub => ({
      id: str(hr.id, ''),
      name: str(hr.name, ''),
      zoneId: str(hr.zoneId, ''),
      hubType: str(hr.hubType, ''),
      serviceTypes: strArr(hr.serviceTypes),
      connectedZoneIds: strArr(hr.connectedZoneIds),
      tags: strArr(hr.tags),
    }));
  }

  if (r.strongholds !== undefined) {
    next.strongholds = objArr(r.strongholds).map((shr): Stronghold => {
      const factionId = optStr(shr.factionId);
      return {
        id: str(shr.id, ''),
        name: str(shr.name, ''),
        zoneId: str(shr.zoneId, ''),
        ...(factionId !== undefined ? { factionId } : {}),
        defenseLevel: finiteNum(shr.defenseLevel, 0),
        garrisonEntityIds: strArr(shr.garrisonEntityIds),
        tags: strArr(shr.tags),
      };
    });
  }

  if (r.strata !== undefined) {
    next.strata = objArr(r.strata).map((strRec): Stratum => {
      const zRange = normalizeElevationRange(strRec.zRange);
      return {
        id: str(strRec.id, ''),
        name: str(strRec.name, ''),
        order: finiteNum(strRec.order, 0),
        ...(zRange !== undefined ? { zRange } : {}),
        ...(strRec.visibleStrata !== undefined
          ? { visibleStrata: strArr(strRec.visibleStrata) }
          : {}),
        tags: strArr(strRec.tags),
      };
    });
  }

  if (r.stratumLinks !== undefined) {
    next.stratumLinks = objArr(r.stratumLinks).map((sl): StratumLink => {
      const fromZoneId = optStr(sl.fromZoneId);
      const toZoneId = optStr(sl.toZoneId);
      return {
        id: str(sl.id, ''),
        fromStratumId: str(sl.fromStratumId, ''),
        toStratumId: str(sl.toStratumId, ''),
        ...(fromZoneId !== undefined ? { fromZoneId } : {}),
        ...(toZoneId !== undefined ? { toZoneId } : {}),
        bidirectional: Boolean(sl.bidirectional),
        linkType: str(sl.linkType, ''),
      };
    });
  }

  if (r.hazardDefinitions !== undefined) {
    next.hazardDefinitions = objArr(r.hazardDefinitions).map((hzr): HazardDefinition => {
      const moveCostDelta = optFiniteNum(hzr.moveCostDelta);
      const passable = pickEnum(hzr.passable, HAZARD_PASSABILITIES);
      const blocksVision = optBool(hzr.blocksVision);
      const effects = objArr(hzr.effects)
        .map(normalizeHazardEffect)
        .filter((e): e is HazardEffect => e !== undefined);
      return {
        id: str(hzr.id, ''),
        name: str(hzr.name, ''),
        effects,
        trigger: pickEnum(hzr.trigger, HAZARD_TRIGGERS) ?? 'on-enter',
        ...(moveCostDelta !== undefined ? { moveCostDelta } : {}),
        ...(passable !== undefined ? { passable } : {}),
        ...(blocksVision !== undefined ? { blocksVision } : {}),
        ...(hzr.weatherConditions !== undefined
          ? { weatherConditions: strArr(hzr.weatherConditions) }
          : {}),
        ...(hzr.immuneTags !== undefined ? { immuneTags: strArr(hzr.immuneTags) } : {}),
        tags: strArr(hzr.tags),
      };
    });
  }

  if (r.lootTables !== undefined) {
    next.lootTables = objArr(r.lootTables).map((ltr): LootTable => {
      const rolls = optFiniteNum(ltr.rolls);
      return {
        id: str(ltr.id, ''),
        ...(rolls !== undefined ? { rolls } : {}),
        entries: objArr(ltr.entries).map(normalizeLootTableEntry),
        ...(ltr.tags !== undefined ? { tags: strArr(ltr.tags) } : {}),
      };
    });
  }

  if (r.transitions !== undefined) {
    next.transitions = objArr(r.transitions).map((trr): TransitionEntity => {
      const gridX = optFiniteNum(trr.gridX);
      const gridY = optFiniteNum(trr.gridY);
      const label = optStr(trr.label);
      const animation = optStr(trr.animation);
      const durationSeconds = optFiniteNum(trr.durationSeconds);
      return {
        id: str(trr.id, ''),
        zoneId: str(trr.zoneId, ''),
        targetZoneId: str(trr.targetZoneId, ''),
        type: pickEnum(trr.type, TRANSITION_TYPES) ?? 'warp',
        ...(gridX !== undefined ? { gridX } : {}),
        ...(gridY !== undefined ? { gridY } : {}),
        ...(label !== undefined ? { label } : {}),
        ...(animation !== undefined ? { animation } : {}),
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
        ...(trr.tags !== undefined ? { tags: strArr(trr.tags) } : {}),
      };
    });
  }

  // Optional singleton objects: omit if present-but-wrong-typed, sanitize nested records if present.
  const pt = obj(r.playerTemplate);
  if (pt) {
    const defaultArchetypeId = optStr(pt.defaultArchetypeId);
    const defaultBackgroundId = optStr(pt.defaultBackgroundId);
    const playerTemplate: PlayerTemplate = {
      name: str(pt.name, ''),
      ...(defaultArchetypeId !== undefined ? { defaultArchetypeId } : {}),
      ...(defaultBackgroundId !== undefined ? { defaultBackgroundId } : {}),
      baseStats: safeNumericRecord(pt.baseStats),
      baseResources: safeNumericRecord(pt.baseResources),
      startingInventory: strArr(pt.startingInventory),
      startingEquipment: safeStringRecord(pt.startingEquipment),
      spawnPointId: str(pt.spawnPointId, ''),
      tags: strArr(pt.tags),
      custom: safeScalarRecord(pt.custom),
    };
    next.playerTemplate = playerTemplate;
  }

  const catalog = normalizeBuildCatalog(r.buildCatalog);
  if (catalog) {
    next.buildCatalog = catalog;
  }

  const pres = obj(r.presentation);
  if (pres) {
    next.presentation = normalizePresentation(pres);
  }

  return next;
}

/**
 * Backfill omitted required arrays to [] without coercing present-but-wrong types.
 * Non-plain-object inputs are returned untouched so validateProject() still
 * reports a top-level `path: 'project'` error instead of throwing TypeError.
 * Used by stampProjectSchemaVersion so a v4.0 JSON becomes structurally valid
 * while validateProject still reports corrupted (non-array) fields.
 */
export function backfillOmittedRequiredArrays(project: WorldProject): WorldProject {
  if (!isPlainObject(project)) return project;
  let next: WorldProject | null = null;
  for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
    if (project[field] === undefined) {
      if (next === null) next = { ...project };
      next[field] = [];
    }
  }
  return next ?? project;
}
