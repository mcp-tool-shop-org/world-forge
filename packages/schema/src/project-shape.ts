// project-shape.ts — empty-project factory, evidence discriminant, and deep v4/v5 normalizer
//
// These helpers live in @world-forge/schema so Studio, world-forge-mcp,
// headless export CLIs, and external consumers share one hardened, zero-dep
// project normalizer without importing React or Zustand.
// Semantic validity (dangling refs, empty loot tables, missing spawn points)
// stays in validateProject.

import type { WorldProject } from './project.js';
import {
  WORLD_PROJECT_OPTIONAL_ARRAY_FIELDS,
  WORLD_PROJECT_REQUIRED_ARRAY_FIELDS,
} from './project.js';
import {
  DEFAULT_MODE,
  isValidMode,
  MODE_GRID_DEFAULTS,
  type AuthoringMode,
} from './authoring-mode.js';
import type { Zone, ZoneConnection, Landmark } from './spatial.js';
import type { District, FactionPresence, PressureHotspot } from './districts.js';
import type {
  EntityPlacement,
  ItemPlacement,
  EncounterAnchor,
  SpawnPoint,
  CraftingStation,
  MarketNode,
} from './entities.js';
import type { Building, Hub, Stronghold } from './town.js';
import type { Stratum, StratumLink } from './stratum.js';
import type { HazardDefinition } from './hazard.js';
import type { DialogueDefinition, DialogueNode, DialogueChoice } from './dialogue.js';
import type { PlayerTemplate } from './player-template.js';
import type { BuildCatalogDefinition } from './build-catalog.js';
import type { ProgressionTreeDefinition, ProgressionNode } from './progression-tree.js';
import type { Tileset, TileLayer, TilePlacement, PropDefinition, PropPlacement } from './visual.js';
import type { AssetEntry, AssetPack } from './assets.js';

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

/**
 * Optional arrays that a brand-new project still materializes as [].
 * lootTables / transitions / projectTags stay omitted (undefined is valid).
 */
const EMPTY_PROJECT_OPTIONAL_ARRAYS = [
  'buildings',
  'hubs',
  'strongholds',
  'strata',
  'stratumLinks',
  'hazardDefinitions',
] as const satisfies readonly (typeof WORLD_PROJECT_OPTIONAL_ARRAY_FIELDS)[number][];

/** Check whether an object key is a reserved prototype-pollution property name. */
export function isDangerousObjectKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Shallowly copy own enumerable properties from an untrusted plain object while dropping dangerous keys. */
function stripDangerousKeys<T extends Record<string, unknown>>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isDangerousObjectKey(k)) continue;
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out as T;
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
  const requiredArrays = {} as { [K in typeof WORLD_PROJECT_REQUIRED_ARRAY_FIELDS[number]]: [] };
  for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
    requiredArrays[field] = [];
  }
  const optionalArrays = {} as { [K in typeof EMPTY_PROJECT_OPTIONAL_ARRAYS[number]]: [] };
  for (const field of EMPTY_PROJECT_OPTIONAL_ARRAYS) {
    optionalArrays[field] = [];
  }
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
    ...requiredArrays,
    tones: ['atmospheric'],
    ...optionalArrays,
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

  const r = stripDangerousKeys<Record<string, unknown>>(raw);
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

  function str(v: unknown, fallback: string): string {
    return typeof v === 'string' ? v : fallback;
  }
  function finiteNum(v: unknown, fallback: number): number {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }
  function finitePositive(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }
  function strArr(v: unknown, fallback: string[] = []): string[] {
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : fallback;
  }
  function objArr<T>(v: unknown, fallback: T[] = []): T[] {
    return Array.isArray(v)
      ? (v.filter(isPlainObject).map((el) => stripDangerousKeys(el)) as unknown as T[])
      : fallback;
  }

  function normalizeMap(rawMap: unknown): WorldProject['map'] {
    if (!isPlainObject(rawMap)) return empty.map;
    const m = stripDangerousKeys<Record<string, unknown>>(rawMap);
    const rawTileSize = finitePositive(m.tileSize) ?? empty.map.tileSize;
    const rawGridW = finitePositive(m.gridWidth) ?? empty.map.gridWidth;
    const rawGridH = finitePositive(m.gridHeight) ?? empty.map.gridHeight;
    const tileSize = Math.min(maxTileSize, rawTileSize);
    const gridWidth = Math.min(maxGridDim, Math.max(1, Math.floor(rawGridW)));
    const gridHeight = Math.min(maxGridDim, Math.max(1, Math.floor(rawGridH)));
    return {
      ...empty.map,
      ...(m as unknown as WorldProject['map']),
      id: str(m.id, empty.map.id),
      name: str(m.name, empty.map.name),
      description: str(m.description, empty.map.description),
      tileSize,
      gridWidth,
      gridHeight,
    };
  }

  function normalizeBuildCatalog(rawCatalog: unknown): BuildCatalogDefinition | undefined {
    if (!isPlainObject(rawCatalog)) return undefined;
    const c = stripDangerousKeys<Record<string, unknown>>(rawCatalog);
    return {
      ...(c as unknown as BuildCatalogDefinition),
      statBudget: finiteNum(c.statBudget, 0),
      maxTraits: finiteNum(c.maxTraits, 0),
      requiredFlaws: finiteNum(c.requiredFlaws, 0),
      archetypes: objArr<BuildCatalogDefinition['archetypes'][number]>(c.archetypes).map((a) => {
        const ar = a as unknown as Record<string, unknown>;
        return {
          ...a,
          id: str(ar.id, ''),
          name: str(ar.name, ''),
          description: str(ar.description, ''),
          statPriorities: safeNumericRecord(ar.statPriorities),
          ...(ar.resourceOverrides !== undefined
            ? { resourceOverrides: safeNumericRecord(ar.resourceOverrides) }
            : {}),
          startingTags: strArr(ar.startingTags),
          ...(ar.startingInventory !== undefined ? { startingInventory: strArr(ar.startingInventory) } : {}),
          progressionTreeId: str(ar.progressionTreeId, ''),
          ...(ar.grantedVerbs !== undefined ? { grantedVerbs: strArr(ar.grantedVerbs) } : {}),
        };
      }),
      backgrounds: objArr<BuildCatalogDefinition['backgrounds'][number]>(c.backgrounds).map((b) => {
        const br = b as unknown as Record<string, unknown>;
        return {
          ...b,
          id: str(br.id, ''),
          name: str(br.name, ''),
          description: str(br.description, ''),
          statModifiers: safeNumericRecord(br.statModifiers),
          startingTags: strArr(br.startingTags),
          ...(br.startingInventory !== undefined ? { startingInventory: strArr(br.startingInventory) } : {}),
          ...(br.factionModifiers !== undefined ? { factionModifiers: safeNumericRecord(br.factionModifiers) } : {}),
        };
      }),
      traits: objArr<BuildCatalogDefinition['traits'][number]>(c.traits).map((t) => {
        const tr = t as unknown as Record<string, unknown>;
        return {
          ...t,
          id: str(tr.id, ''),
          name: str(tr.name, ''),
          description: str(tr.description, ''),
          category: tr.category === 'flaw' ? 'flaw' : 'perk',
          effects: objArr(tr.effects) as BuildCatalogDefinition['traits'][number]['effects'],
          ...(tr.incompatibleWith !== undefined ? { incompatibleWith: strArr(tr.incompatibleWith) } : {}),
        };
      }),
      disciplines: objArr<BuildCatalogDefinition['disciplines'][number]>(c.disciplines).map((d) => {
        const dr = d as unknown as Record<string, unknown>;
        return {
          ...d,
          id: str(dr.id, ''),
          name: str(dr.name, ''),
          description: str(dr.description, ''),
          grantedVerb: str(dr.grantedVerb, ''),
          ...(dr.requiredTags !== undefined ? { requiredTags: strArr(dr.requiredTags) } : {}),
        };
      }),
      crossTitles: objArr<BuildCatalogDefinition['crossTitles'][number]>(c.crossTitles).map((ct) => {
        const ctr = ct as unknown as Record<string, unknown>;
        return {
          ...ct,
          archetypeId: str(ctr.archetypeId, ''),
          disciplineId: str(ctr.disciplineId, ''),
          title: str(ctr.title, ''),
          tags: strArr(ctr.tags),
        };
      }),
      entanglements: objArr<BuildCatalogDefinition['entanglements'][number]>(c.entanglements).map((en) => {
        const enr = en as unknown as Record<string, unknown>;
        return {
          ...en,
          id: str(enr.id, ''),
          archetypeId: str(enr.archetypeId, ''),
          disciplineId: str(enr.disciplineId, ''),
          description: str(enr.description, ''),
          effects: objArr(enr.effects) as BuildCatalogDefinition['entanglements'][number]['effects'],
        };
      }),
    };
  }

  const next: WorldProject = {
    ...empty,
    ...(r as unknown as WorldProject),
    mode: mode ?? empty.mode,
    id: str(r.id, empty.id),
    name: str(r.name, empty.name),
    description: str(r.description, empty.description),
    version: str(r.version, empty.version),
    genre: str(r.genre, empty.genre),
    difficulty: str(r.difficulty, empty.difficulty),
    narratorTone: str(r.narratorTone, empty.narratorTone),
    map: normalizeMap(r.map),
    tones: strArr(r.tones, empty.tones),
    zones: objArr<Zone>(r.zones, empty.zones).map((z) => {
      const zr = z as unknown as Record<string, unknown>;
      return {
        ...z,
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
        exits: objArr(zr.exits) as Zone['exits'],
        hazards: strArr(zr.hazards),
        interactables: objArr(zr.interactables) as Zone['interactables'],
        ...(zr.hazardRefs !== undefined ? { hazardRefs: strArr(zr.hazardRefs) } : {}),
        ...(zr.parallaxLayers !== undefined ? { parallaxLayers: objArr(zr.parallaxLayers) as Zone['parallaxLayers'] } : {}),
      };
    }),
    connections: objArr<ZoneConnection>(r.connections, empty.connections).map((c) => {
      const cr = c as unknown as Record<string, unknown>;
      return {
        ...c,
        fromZoneId: str(cr.fromZoneId, ''),
        toZoneId: str(cr.toZoneId, ''),
        bidirectional: Boolean(cr.bidirectional),
      };
    }),
    districts: objArr<District>(r.districts, empty.districts).map((d) => {
      const dr = d as unknown as Record<string, unknown>;
      const ep = isPlainObject(dr.economyProfile) ? dr.economyProfile : undefined;
      const rawMetrics = isPlainObject(dr.baseMetrics) ? dr.baseMetrics : {};
      return {
        ...d,
        id: str(dr.id, ''),
        name: str(dr.name, ''),
        zoneIds: strArr(dr.zoneIds),
        tags: strArr(dr.tags),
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
    }),
    landmarks: objArr<Landmark>(r.landmarks, empty.landmarks).map((l) => {
      const lr = l as unknown as Record<string, unknown>;
      return {
        ...l,
        id: str(lr.id, ''),
        name: str(lr.name, ''),
        zoneId: str(lr.zoneId, ''),
        description: str(lr.description, ''),
        gridX: finiteNum(lr.gridX, 0),
        gridY: finiteNum(lr.gridY, 0),
        tags: strArr(lr.tags),
      };
    }),
    factionPresences: objArr<FactionPresence>(r.factionPresences, empty.factionPresences).map((f) => {
      const fr = f as unknown as Record<string, unknown>;
      return {
        ...f,
        factionId: str(fr.factionId, ''),
        districtIds: strArr(fr.districtIds),
        influence: finiteNum(fr.influence, 0),
        alertLevel: finiteNum(fr.alertLevel, 0),
      };
    }),
    pressureHotspots: objArr<PressureHotspot>(r.pressureHotspots, empty.pressureHotspots).map((h) => {
      const hr = h as unknown as Record<string, unknown>;
      return {
        ...h,
        id: str(hr.id, ''),
        zoneId: str(hr.zoneId, ''),
        pressureType: str(hr.pressureType, ''),
        baseProbability: finiteNum(hr.baseProbability, 0),
        tags: strArr(hr.tags),
      };
    }),
    dialogues: objArr<DialogueDefinition>(r.dialogues, empty.dialogues).map((dl) => {
      const dlr = dl as unknown as Record<string, unknown>;
      const rawNodes = isPlainObject(dlr.nodes) ? dlr.nodes : {};
      const nodes: Record<string, DialogueNode> = {};
      for (const [k, v] of Object.entries(rawNodes)) {
        if (isDangerousObjectKey(k) || !isPlainObject(v)) continue;
        const cleanNode = stripDangerousKeys<Record<string, unknown>>(v);
        const normalizedNode: DialogueNode = {
          ...(cleanNode as unknown as DialogueNode),
          id: str(cleanNode.id, k),
          speaker: str(cleanNode.speaker, ''),
          text: str(cleanNode.text, ''),
          ...(cleanNode.choices !== undefined ? { choices: objArr<DialogueChoice>(cleanNode.choices) } : {}),
          ...(cleanNode.effects !== undefined ? { effects: objArr(cleanNode.effects) as DialogueNode['effects'] } : {}),
        };
        Object.defineProperty(nodes, k, {
          value: normalizedNode,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return {
        ...dl,
        id: str(dlr.id, ''),
        speakers: strArr(dlr.speakers),
        entryNodeId: str(dlr.entryNodeId, ''),
        nodes,
      };
    }),
    progressionTrees: objArr<ProgressionTreeDefinition>(r.progressionTrees, empty.progressionTrees).map((tr) => {
      const trr = tr as unknown as Record<string, unknown>;
      return {
        ...tr,
        id: str(trr.id, ''),
        name: str(trr.name, ''),
        currency: str(trr.currency, ''),
        nodes: objArr<ProgressionNode>(trr.nodes).map((n) => {
          const nr = n as unknown as Record<string, unknown>;
          return {
            ...n,
            id: str(nr.id, ''),
            name: str(nr.name, ''),
            ...(nr.requires !== undefined ? { requires: strArr(nr.requires) } : {}),
            effects: (Array.isArray(nr.effects) ? objArr(nr.effects) : []) as ProgressionNode['effects'],
          };
        }),
      };
    }),
    entityPlacements: objArr<EntityPlacement>(r.entityPlacements, empty.entityPlacements).map((e) => {
      const er = e as unknown as Record<string, unknown>;
      return {
        ...e,
        entityId: str(er.entityId, ''),
        zoneId: str(er.zoneId, ''),
        role: str(er.role, 'npc') as EntityPlacement['role'],
        ...(er.tags !== undefined ? { tags: strArr(er.tags) } : {}),
        ...(isPlainObject(er.stats) ? { stats: safeNumericRecord(er.stats) } : {}),
        ...(isPlainObject(er.resources) ? { resources: safeNumericRecord(er.resources) } : {}),
        ...(isPlainObject(er.custom) ? { custom: safeStringRecord(er.custom) } : {}),
      };
    }),
    itemPlacements: objArr<ItemPlacement>(r.itemPlacements, empty.itemPlacements).map((it) => {
      const ir = it as unknown as Record<string, unknown>;
      return {
        ...it,
        itemId: str(ir.itemId, ''),
        zoneId: str(ir.zoneId, ''),
        hidden: Boolean(ir.hidden),
        ...(isPlainObject(ir.statModifiers) ? { statModifiers: safeNumericRecord(ir.statModifiers) } : {}),
        ...(isPlainObject(ir.resourceModifiers) ? { resourceModifiers: safeNumericRecord(ir.resourceModifiers) } : {}),
        ...(ir.grantedTags !== undefined ? { grantedTags: strArr(ir.grantedTags) } : {}),
        ...(ir.grantedVerbs !== undefined ? { grantedVerbs: strArr(ir.grantedVerbs) } : {}),
      };
    }),
    encounterAnchors: objArr<EncounterAnchor>(r.encounterAnchors, empty.encounterAnchors).map((enc) => {
      const er = enc as unknown as Record<string, unknown>;
      return {
        ...enc,
        id: str(er.id, ''),
        zoneId: str(er.zoneId, ''),
        encounterType: str(er.encounterType, ''),
        enemyIds: strArr(er.enemyIds),
        probability: finiteNum(er.probability, 0.5),
        cooldownTurns: finiteNum(er.cooldownTurns, 0),
        tags: strArr(er.tags),
      };
    }),
    spawnPoints: objArr<SpawnPoint>(r.spawnPoints, empty.spawnPoints).map((sp) => {
      const sr = sp as unknown as Record<string, unknown>;
      return {
        ...sp,
        id: str(sr.id, ''),
        zoneId: str(sr.zoneId, ''),
        gridX: finiteNum(sr.gridX, 0),
        gridY: finiteNum(sr.gridY, 0),
        isDefault: Boolean(sr.isDefault),
      };
    }),
    craftingStations: objArr<CraftingStation>(r.craftingStations, empty.craftingStations).map((cs) => {
      const cr = cs as unknown as Record<string, unknown>;
      return {
        ...cs,
        id: str(cr.id, ''),
        zoneId: str(cr.zoneId, ''),
        stationType: str(cr.stationType, ''),
        availableRecipes: strArr(cr.availableRecipes),
      };
    }),
    marketNodes: objArr<MarketNode>(r.marketNodes, empty.marketNodes).map((mn) => {
      const mr = mn as unknown as Record<string, unknown>;
      return {
        ...mn,
        id: str(mr.id, ''),
        zoneId: str(mr.zoneId, ''),
        supplyCategories: strArr(mr.supplyCategories),
        priceModifier: finiteNum(mr.priceModifier, 1),
        contrabandAvailable: Boolean(mr.contrabandAvailable),
      };
    }),
    tilesets: objArr<Tileset>(r.tilesets, empty.tilesets).map((ts) => {
      const tsr = ts as unknown as Record<string, unknown>;
      return {
        ...ts,
        id: str(tsr.id, ''),
        name: str(tsr.name, ''),
        tileWidth: finitePositive(tsr.tileWidth) ?? 32,
        tileHeight: finitePositive(tsr.tileHeight) ?? 32,
        tiles: objArr(tsr.tiles).map((t) => {
          const tr = t as Record<string, unknown>;
          return {
            ...tr,
            id: str(tr.id, ''),
            row: finiteNum(tr.row, 0),
            col: finiteNum(tr.col, 0),
            opacity: finiteNum(tr.opacity, 1),
            tags: strArr(tr.tags),
          };
        }) as Tileset['tiles'],
      };
    }),
    tileLayers: objArr<TileLayer>(r.tileLayers, empty.tileLayers).map((tl) => {
      const tlr = tl as unknown as Record<string, unknown>;
      return {
        ...tl,
        id: str(tlr.id, ''),
        name: str(tlr.name, ''),
        zIndex: finiteNum(tlr.zIndex, 0),
        tiles: objArr<TilePlacement>(tlr.tiles).map((tp) => {
          const tpr = tp as unknown as Record<string, unknown>;
          return {
            ...tp,
            tileId: str(tpr.tileId, ''),
            gridX: finiteNum(tpr.gridX, 0),
            gridY: finiteNum(tpr.gridY, 0),
          };
        }),
      };
    }),
    props: objArr<PropDefinition>(r.props, empty.props).map((pr) => {
      const prr = pr as unknown as Record<string, unknown>;
      return {
        ...pr,
        id: str(prr.id, ''),
        name: str(prr.name, ''),
        width: finitePositive(prr.width) ?? 1,
        height: finitePositive(prr.height) ?? 1,
        tags: strArr(prr.tags),
        walkable: Boolean(prr.walkable),
        interactable: Boolean(prr.interactable),
      };
    }),
    propPlacements: objArr<PropPlacement>(r.propPlacements, empty.propPlacements).map((pp) => {
      const ppr = pp as unknown as Record<string, unknown>;
      return {
        ...pp,
        id: str(ppr.id, ''),
        propId: str(ppr.propId, ''),
        zoneId: str(ppr.zoneId, ''),
        gridX: finiteNum(ppr.gridX, 0),
        gridY: finiteNum(ppr.gridY, 0),
      };
    }),
    ambientLayers: objArr(r.ambientLayers, empty.ambientLayers).map((al) => {
      const alr = al as unknown as Record<string, unknown>;
      return {
        ...al,
        id: str(alr.id, ''),
        name: str(alr.name, ''),
        zoneIds: strArr(alr.zoneIds),
      };
    }) as WorldProject['ambientLayers'],
    assets: objArr<AssetEntry>(r.assets, empty.assets).map((a) => {
      const ar = a as unknown as Record<string, unknown>;
      return {
        ...a,
        id: str(ar.id, ''),
        label: str(ar.label, ''),
        path: str(ar.path, ''),
        tags: strArr(ar.tags),
      };
    }),
    assetPacks: objArr<AssetPack>(r.assetPacks, empty.assetPacks).map((ap) => {
      const apr = ap as unknown as Record<string, unknown>;
      return {
        ...ap,
        id: str(apr.id, ''),
        label: str(apr.label, ''),
        version: str(apr.version, '1.0.0'),
        tags: strArr(apr.tags),
      };
    }),
  };

  // Optional-in-schema array fields: keep undefined when omitted, normalize when present.
  if (r.projectTags === undefined) {
    delete next.projectTags;
  } else {
    next.projectTags = strArr(r.projectTags);
  }

  if (r.buildings === undefined) {
    delete next.buildings;
  } else {
    next.buildings = objArr<Building>(r.buildings).map((b) => {
      const br = b as unknown as Record<string, unknown>;
      return { ...b, id: str(br.id, ''), name: str(br.name, ''), zoneId: str(br.zoneId, ''), tags: strArr(br.tags) };
    });
  }

  if (r.hubs === undefined) {
    delete next.hubs;
  } else {
    next.hubs = objArr<Hub>(r.hubs).map((h) => {
      const hr = h as unknown as Record<string, unknown>;
      return {
        ...h,
        id: str(hr.id, ''),
        name: str(hr.name, ''),
        zoneId: str(hr.zoneId, ''),
        tags: strArr(hr.tags),
        ...(hr.buildingIds !== undefined ? { buildingIds: strArr(hr.buildingIds) } : {}),
        ...(hr.services !== undefined ? { services: strArr(hr.services) } : {}),
      };
    });
  }

  if (r.strongholds === undefined) {
    delete next.strongholds;
  } else {
    next.strongholds = objArr<Stronghold>(r.strongholds).map((sh) => {
      const shr = sh as unknown as Record<string, unknown>;
      return {
        ...sh,
        id: str(shr.id, ''),
        name: str(shr.name, ''),
        zoneId: str(shr.zoneId, ''),
        tags: strArr(shr.tags),
        ...(shr.facilities !== undefined ? { facilities: strArr(shr.facilities) } : {}),
      };
    });
  }

  if (r.strata === undefined) {
    delete next.strata;
  } else {
    next.strata = objArr<Stratum>(r.strata).map((st) => {
      const strRec = st as unknown as Record<string, unknown>;
      return {
        ...st,
        id: str(strRec.id, ''),
        name: str(strRec.name, ''),
        order: finiteNum(strRec.order, 0),
        tags: strArr(strRec.tags),
        ...(strRec.visibleStrata !== undefined ? { visibleStrata: strArr(strRec.visibleStrata) } : {}),
      };
    });
  }

  if (r.stratumLinks === undefined) {
    delete next.stratumLinks;
  } else {
    next.stratumLinks = objArr<StratumLink>(r.stratumLinks);
  }

  if (r.hazardDefinitions === undefined) {
    delete next.hazardDefinitions;
  } else {
    next.hazardDefinitions = objArr<HazardDefinition>(r.hazardDefinitions).map((hz) => {
      const hzr = hz as unknown as Record<string, unknown>;
      return { ...hz, id: str(hzr.id, ''), name: str(hzr.name, ''), ...(hzr.tags !== undefined ? { tags: strArr(hzr.tags) } : {}) };
    });
  }

  if (r.lootTables === undefined) {
    delete next.lootTables;
  } else {
    next.lootTables = objArr(r.lootTables).map((lt) => {
      const ltr = lt as Record<string, unknown>;
      return { ...ltr, id: str(ltr.id, ''), entries: objArr(ltr.entries) };
    }) as WorldProject['lootTables'];
  }

  if (r.transitions === undefined) {
    delete next.transitions;
  } else {
    next.transitions = objArr(r.transitions).map((tr) => {
      const trr = tr as Record<string, unknown>;
      return { ...trr, id: str(trr.id, ''), zoneId: str(trr.zoneId, ''), targetZoneId: str(trr.targetZoneId, '') };
    }) as WorldProject['transitions'];
  }

  // Optional singleton objects: delete if present-but-wrong-typed, sanitize nested records if present.
  if (r.playerTemplate === undefined || !isPlainObject(r.playerTemplate)) {
    delete next.playerTemplate;
  } else {
    const pt = stripDangerousKeys<Record<string, unknown>>(r.playerTemplate);
    next.playerTemplate = {
      ...(pt as unknown as PlayerTemplate),
      name: str(pt.name, ''),
      baseStats: safeNumericRecord(pt.baseStats),
      baseResources: safeNumericRecord(pt.baseResources),
      startingInventory: strArr(pt.startingInventory),
      startingEquipment: safeStringRecord(pt.startingEquipment),
      spawnPointId: str(pt.spawnPointId, ''),
      tags: strArr(pt.tags),
      custom: safeScalarRecord(pt.custom),
    };
  }

  if (r.buildCatalog === undefined || !isPlainObject(r.buildCatalog)) {
    delete next.buildCatalog;
  } else {
    next.buildCatalog = normalizeBuildCatalog(r.buildCatalog);
  }

  if (r.presentation !== undefined && !isPlainObject(r.presentation)) {
    delete next.presentation;
  } else if (isPlainObject(r.presentation)) {
    next.presentation = stripDangerousKeys<Record<string, unknown>>(r.presentation) as unknown as WorldProject['presentation'];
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
  const patches: Partial<WorldProject> = {};
  let missing = false;
  for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
    if (project[field] === undefined) {
      (patches as Record<string, unknown>)[field] = [];
      missing = true;
    }
  }
  return missing ? { ...project, ...patches } : project;
}
