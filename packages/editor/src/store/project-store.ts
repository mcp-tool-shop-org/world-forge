// project-store.ts — WorldProject state with undo/redo

import { create } from 'zustand';
import type {
  WorldProject, Zone, ZoneEntryGate, ZoneConnection, District, EntityPlacement, ItemPlacement, Landmark, SpawnPoint,
  EncounterAnchor, FactionPresence, PressureHotspot, MarketNode, CraftingStation,
  Building, Hub, Stronghold,
  Stratum, StratumLink, HazardDefinition,
  PlayerTemplate, BuildCatalogDefinition, ArchetypeDefinition, BackgroundDefinition,
  TraitDefinition, DisciplineDefinition, CrossDisciplineTitle, ClassEntanglement,
  ProgressionTreeDefinition, ProgressionNode,
  DialogueDefinition, DialogueNode, DialogueChoice,
  AssetEntry, AssetPack,
  Tileset, TileLayer, TilePlacement,
  PropDefinition, PropPlacement,
  AuthoringMode,
} from '@world-forge/schema';
import { DEFAULT_MODE, isValidMode, validateProject } from '@world-forge/schema';
import { duplicateSelected as doDuplicate } from '../duplicate.js';
import { pasteFromClipboard as doPaste } from '../paste.js';
import { alignSelected as doAlign, distributeSelected as doDistribute, type AlignAxis, type DistributeAxis } from '../layout.js';
import { useEditorStore, type SelectionSet } from './editor-store.js';
import type { ResizeResult } from '../resize-handles.js';
import type { RegionPreset, EncounterPreset } from '../presets/types.js';
import { getModeProfile } from '../mode-profiles.js';
import { nextId } from '../ids.js';
import {
  applyRegionPresetToProject,
  createEncounterFromPresetInProject,
  mergeZonesInProject,
  removeSelectedFromProject,
} from '../project-ops.js';
import { appendConnectionToProject, translateAttachedByZones, zoneContainsCell } from '../zone-attached.js';
import { clearSavedFileHandle } from '../save-project.js';
import { tileMatchesSelection } from '../hit-testing.js';
import { hasWorldProjectEvidence } from '../file-load.js';
import { getTabSessionId, isDangerousObjectKey, isQuotaExceededError } from '../storage-safety.js';

/** F-d94458a6: name the visible top-bar controls (there is no File menu). */
export const AUTOSAVE_SAVE_HINT = 'Click Save in the top bar (Ctrl+S)';
export const AUTOSAVE_EXPORT_HINT = 'Click Export, then Export Project Bundle';

export function createEmptyProject(mode?: AuthoringMode): WorldProject {
  const profile = getModeProfile(mode);
  return {
    id: 'new-project',
    name: 'Untitled World',
    description: '',
    version: '0.1.0',
    genre: 'fantasy',
    tones: ['atmospheric'],
    difficulty: 'beginner',
    narratorTone: '',
    mode: mode ?? DEFAULT_MODE,
    map: { id: 'map-1', name: 'Map', description: '', gridWidth: profile.grid.width, gridHeight: profile.grid.height, tileSize: profile.grid.tileSize },
    zones: [],
    connections: [],
    districts: [],
    landmarks: [],
    dialogues: [],
    progressionTrees: [],
    factionPresences: [],
    pressureHotspots: [],
    entityPlacements: [],
    itemPlacements: [],
    encounterAnchors: [],
    spawnPoints: [],
    craftingStations: [],
    marketNodes: [],
    buildings: [],
    hubs: [],
    strongholds: [],
    strata: [],
    stratumLinks: [],
    hazardDefinitions: [],
    tilesets: [],
    tileLayers: [],
    props: [],
    propPlacements: [],
    ambientLayers: [],
    assets: [],
    assetPacks: [],
  };
}

/**
 * F-b7d3a887: exhaustive shape-normalizer for a project about to be loaded.
 *
 * loadProject() previously backfilled only 7 hand-picked array fields via
 * `?? []` (assets, assetPacks, dialogues, progressionTrees, landmarks,
 * lootTables, transitions) — it never guarded `zones`, `connections`,
 * `districts`, `entityPlacements`, `spawnPoints`, `encounterAnchors`, or a
 * dozen other fields the rest of the app assumes exist. Canvas.tsx reads
 * `project.zones.length` unconditionally in its very first render effect, so
 * loading ANY JSON missing (or with a wrong-typed) `zones` — a legacy
 * export, a hand-edited file, a corrupted transfer — crashed the whole app
 * on the next render. Because that crash happens during React's render
 * phase (not inside loadProject's own synchronous call), the try/catch
 * App.tsx wraps around loadProject never catches it.
 *
 * This backfills EVERY array field WorldProject declares (not a hand-picked
 * subset) so nothing downstream can ever see something other than an array
 * where it expects one — `?? []` alone isn't enough for this either, since
 * `??` only replaces `null`/`undefined`, not a present-but-wrong-typed value
 * like a string or object smuggled in by a corrupted file. `map` (an object)
 * and scalar identity fields fall back to createEmptyProject()'s shape.
 * Optional-in-schema fields (author, license, playerTemplate, buildCatalog,
 * ...) are left untouched when absent — `undefined` is already their valid,
 * expected state throughout the app — but are still guarded against a
 * present-but-wrong-typed value for the array-shaped ones among them.
 *
 * Returns `null` when `raw` isn't even a plausible project object (`null`,
 * an array, a primitive) — the caller MUST treat that as a hard failure and
 * leave the current project untouched, never half-apply.
 *
 * This intentionally does NOT replace validateProject() and does NOT gate
 * the load on full semantic validity (spawn points present, no dangling
 * references, ...) — createEmptyProject() itself has zero spawn points, so
 * gating loadProject on validateProject().valid would make "New Project"
 * impossible and reject every legitimate in-progress or imported project
 * with an open issue. validateProject() stays the job of the reactive
 * Issues tab (already wired to run on every project change); this function
 * only guards the narrower, crash-causing case: a field the renderer
 * dereferences unconditionally not being an array at all.
 */
/** F-e88cd381: upper bounds for imported map dimensions to prevent main-thread hangs. */
export const MAX_MAP_GRID_DIM = 4096;
export const MAX_MAP_TILE_SIZE = 512;

export function normalizeProjectShape(
  raw: unknown,
  options?: { allowBareObject?: boolean },
): WorldProject | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!options?.allowBareObject && !hasWorldProjectEvidence(raw)) return null;
  const r = raw as Record<string, unknown>;
  const mode = typeof r.mode === 'string' && isValidMode(r.mode) ? r.mode : undefined;
  const empty = createEmptyProject(mode);

  function isPlainObj(v: unknown): v is Record<string, unknown> {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }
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
    return Array.isArray(v) ? (v.filter(isPlainObj) as unknown as T[]) : fallback;
  }
  // F-ecf96761: safely copy finite numeric dictionaries from untrusted JSON without prototype pollution.
  function safeNumericRecord(v: unknown): Record<string, number> {
    const out: Record<string, number> = {};
    if (!isPlainObj(v)) return out;
    for (const [k, val] of Object.entries(v)) {
      if (isDangerousObjectKey(k)) continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        Object.defineProperty(out, k, { value: val, enumerable: true, writable: true, configurable: true });
      }
    }
    return out;
  }
  // F-d3c285f0 / F-e88cd381: require finite positives and clamp grid dimensions
  // to MAX_MAP_GRID_DIM so extreme imported dimensions cannot hang the UI thread.
  function normalizeMap(rawMap: unknown): WorldProject['map'] {
    if (!isPlainObj(rawMap)) return empty.map;
    const rawTileSize = finitePositive(rawMap.tileSize) ?? empty.map.tileSize;
    const rawGridW = finitePositive(rawMap.gridWidth) ?? empty.map.gridWidth;
    const rawGridH = finitePositive(rawMap.gridHeight) ?? empty.map.gridHeight;
    const tileSize = Math.min(MAX_MAP_TILE_SIZE, rawTileSize);
    const gridWidth = Math.min(MAX_MAP_GRID_DIM, Math.max(1, Math.floor(rawGridW)));
    const gridHeight = Math.min(MAX_MAP_GRID_DIM, Math.max(1, Math.floor(rawGridH)));
    return {
      ...empty.map,
      ...(rawMap as unknown as WorldProject['map']),
      id: str(rawMap.id, empty.map.id),
      name: str(rawMap.name, empty.map.name),
      description: str(rawMap.description, empty.map.description),
      tileSize,
      gridWidth,
      gridHeight,
    };
  }

  return {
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
    // F-dfc0fcf0: filter non-plain-object elements and backfill required nested arrays / finite coords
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
        neighbors: strArr(zr.neighbors),
        exits: objArr(zr.exits) as Zone['exits'],
        hazards: strArr(zr.hazards),
        interactables: objArr(zr.interactables) as Zone['interactables'],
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
      const ep = isPlainObj(dr.economyProfile) ? dr.economyProfile : undefined;
      const rawMetrics = isPlainObj(dr.baseMetrics) ? dr.baseMetrics : {};
      // F-cac67acf + F-ecf96761: always backfill baseMetrics and economyProfile safely.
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
        } as District['baseMetrics'],
        economyProfile: {
          supplyCategories: ep ? strArr(ep.supplyCategories) : [],
          scarcityDefaults: ep ? safeNumericRecord(ep.scarcityDefaults) : {},
        } as District['economyProfile'],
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
      };
    }),
    pressureHotspots: objArr<PressureHotspot>(r.pressureHotspots, empty.pressureHotspots).map((h) => {
      const hr = h as unknown as Record<string, unknown>;
      return {
        ...h,
        id: str(hr.id, ''),
        zoneId: str(hr.zoneId, ''),
        pressureType: str(hr.pressureType, ''),
        tags: strArr(hr.tags),
      };
    }),
    dialogues: objArr<DialogueDefinition>(r.dialogues, empty.dialogues).map((dl) => {
      const dlr = dl as unknown as Record<string, unknown>;
      const rawNodes = isPlainObj(dlr.nodes) ? dlr.nodes : {};
      const nodes: Record<string, DialogueNode> = {};
      for (const [k, v] of Object.entries(rawNodes)) {
        // F-ecf96761: reject reserved prototype keys so JSON.parse'd "__proto__" cannot mutate prototype chain.
        if (isDangerousObjectKey(k) || !isPlainObj(v)) continue;
        const normalizedNode: DialogueNode = {
          ...(v as unknown as DialogueNode),
          id: str(v.id, k),
          speaker: str(v.speaker, ''),
          text: str(v.text, ''),
          choices: objArr<DialogueChoice>(v.choices),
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
      };
    }),
    itemPlacements: objArr<ItemPlacement>(r.itemPlacements, empty.itemPlacements).map((it) => {
      const ir = it as unknown as Record<string, unknown>;
      return {
        ...it,
        itemId: str(ir.itemId, ''),
        zoneId: str(ir.zoneId, ''),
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
        name: str(cr.name, ''),
        tags: strArr(cr.tags),
      };
    }),
    marketNodes: objArr<MarketNode>(r.marketNodes, empty.marketNodes).map((mn) => {
      const mr = mn as unknown as Record<string, unknown>;
      return {
        ...mn,
        id: str(mr.id, ''),
        zoneId: str(mr.zoneId, ''),
        name: str(mr.name, ''),
        tags: strArr(mr.tags),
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
    // Optional-in-schema array fields: undefined is valid when the field was
    // never present, but a present-and-wrong-typed value (e.g. a string)
    // must still be coerced — `?? []` alone would let it through unguarded.
    projectTags: r.projectTags === undefined ? undefined : strArr(r.projectTags),
    buildings: r.buildings === undefined ? undefined : objArr<Building>(r.buildings).map((b) => {
      const br = b as unknown as Record<string, unknown>;
      return { ...b, id: str(br.id, ''), name: str(br.name, ''), zoneId: str(br.zoneId, ''), tags: strArr(br.tags) };
    }),
    hubs: r.hubs === undefined ? undefined : objArr<Hub>(r.hubs).map((h) => {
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
    }),
    strongholds: r.strongholds === undefined ? undefined : objArr<Stronghold>(r.strongholds).map((sh) => {
      const shr = sh as unknown as Record<string, unknown>;
      return {
        ...sh,
        id: str(shr.id, ''),
        name: str(shr.name, ''),
        zoneId: str(shr.zoneId, ''),
        tags: strArr(shr.tags),
        ...(shr.facilities !== undefined ? { facilities: strArr(shr.facilities) } : {}),
      };
    }),
    strata: r.strata === undefined ? undefined : objArr<Stratum>(r.strata).map((st) => {
      const strRec = st as unknown as Record<string, unknown>;
      return {
        ...st,
        id: str(strRec.id, ''),
        name: str(strRec.name, ''),
        zoneIds: strArr(strRec.zoneIds),
        ...(strRec.tags !== undefined ? { tags: strArr(strRec.tags) } : {}),
      };
    }),
    stratumLinks: r.stratumLinks === undefined ? undefined : objArr<StratumLink>(r.stratumLinks),
    hazardDefinitions: r.hazardDefinitions === undefined ? undefined : objArr<HazardDefinition>(r.hazardDefinitions).map((hz) => {
      const hzr = hz as unknown as Record<string, unknown>;
      return { ...hz, id: str(hzr.id, ''), name: str(hzr.name, ''), ...(hzr.tags !== undefined ? { tags: strArr(hzr.tags) } : {}) };
    }),
    lootTables: r.lootTables === undefined ? undefined : (objArr(r.lootTables).map((lt) => {
      const ltr = lt as Record<string, unknown>;
      return { ...ltr, id: str(ltr.id, ''), entries: objArr(ltr.entries) };
    }) as WorldProject['lootTables']),
    transitions: r.transitions === undefined ? undefined : (objArr(r.transitions).map((tr) => {
      const trr = tr as Record<string, unknown>;
      return { ...trr, id: str(trr.id, ''), zoneId: str(trr.zoneId, ''), targetZoneId: str(trr.targetZoneId, '') };
    }) as WorldProject['transitions']),
    ...(isPlainObj(r.playerTemplate) ? {
      playerTemplate: {
        ...(r.playerTemplate as unknown as PlayerTemplate),
        ...(isPlainObj(r.playerTemplate.baseStats) ? { baseStats: safeNumericRecord(r.playerTemplate.baseStats) } : {}),
        ...(isPlainObj(r.playerTemplate.baseResources) ? { baseResources: safeNumericRecord(r.playerTemplate.baseResources) } : {}),
      },
    } : {}),
  };
}

/** Entry in the undo/redo stack: snapshot + human-readable label. */
export interface UndoEntry {
  project: WorldProject;
  label: string;
}

interface ProjectState {
  project: WorldProject;
  dirty: boolean;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  loadGeneration: number;
  /** Monotonically increases whenever the current project snapshot changes. */
  revision: number;

  // Actions
  /**
   * F-b7d3a887: normalizes `p` (see normalizeProjectShape) before committing
   * it to the store. Returns `false` and leaves the CURRENT project
   * untouched — never half-applies — when `p` isn't even a plausible
   * project object; returns `true` once the (possibly repaired) project has
   * replaced the store's project.
   */
  loadProject: (p: WorldProject, options?: { recovery?: boolean }) => boolean;
  newProject: () => void;
  updateProject: (updater: (p: WorldProject) => WorldProject, label?: string) => void;
  /**
   * Mark the project as clean after a confirmed save and drop its autosave.
   * When `revision` is supplied, a newer edit/load returns false so an async
   * save cannot mark a different, unsaved snapshot clean.
   */
  markClean: (revision?: number) => boolean;
  undo: () => void;
  redo: () => void;

  // Undo/redo label accessors
  getUndoLabel: () => string | null;
  getRedoLabel: () => string | null;
  getUndoCount: () => number;
  getRedoCount: () => number;

  // Zone helpers
  addZone: (z: Zone) => void;
  updateZone: (id: string, updates: Partial<Zone>) => void;
  removeZone: (id: string) => void;
  resizeZone: (zoneId: string, result: ResizeResult) => void;

  // Connection helpers
  addConnection: (c: ZoneConnection) => void;
  updateConnection: (fromId: string, toId: string, updates: Partial<Pick<ZoneConnection, 'label' | 'kind' | 'bidirectional' | 'condition'>>) => void;
  removeConnection: (fromId: string, toId: string) => void;
  /** F-c8fa9fb6: reverse from/to in a single undoable mutation. */
  swapConnection: (fromId: string, toId: string) => void;

  // District helpers
  addDistrict: (d: District) => void;
  updateDistrict: (id: string, updates: Partial<District>) => void;
  removeDistrict: (id: string) => void;

  // Encounter helpers
  addEncounter: (e: EncounterAnchor) => void;
  updateEncounter: (id: string, updates: Partial<EncounterAnchor>) => void;
  removeEncounter: (id: string) => void;

  // Faction helpers
  addFaction: (f: FactionPresence) => void;
  updateFaction: (factionId: string, updates: Partial<FactionPresence>) => void;
  removeFaction: (factionId: string) => void;

  // Pressure hotspot helpers
  addPressureHotspot: (h: PressureHotspot) => void;
  updatePressureHotspot: (id: string, updates: Partial<PressureHotspot>) => void;
  removePressureHotspot: (id: string) => void;

  // Entity helpers
  addEntity: (e: EntityPlacement) => void;
  updateEntity: (entityId: string, updates: Partial<EntityPlacement>) => void;
  removeEntity: (entityId: string) => void;

  // Item placement helpers
  addItemPlacement: (i: ItemPlacement) => void;
  updateItemPlacement: (itemId: string, updates: Partial<ItemPlacement>) => void;
  removeItemPlacement: (itemId: string) => void;

  // Landmark helpers
  addLandmark: (l: Landmark) => void;
  updateLandmark: (id: string, updates: Partial<Landmark>) => void;
  removeLandmark: (id: string) => void;

  // Spawn helpers
  addSpawnPoint: (s: SpawnPoint) => void;
  updateSpawnPoint: (id: string, updates: Partial<SpawnPoint>) => void;
  removeSpawnPoint: (id: string) => void;
  /** Mark one spawn as default and clear isDefault on every other spawn. */
  setDefaultSpawnPoint: (id: string) => void;

  // Tile helpers
  addTileset: (t: Tileset) => void;
  updateTileset: (id: string, updates: Partial<Tileset>) => void;
  removeTileset: (id: string) => void;
  addTileLayer: (layer: TileLayer) => void;
  updateTileLayer: (id: string, updates: Partial<TileLayer>) => void;
  removeTileLayer: (id: string) => void;
  /** Paint a tile at a grid cell — replaces any existing placement at that cell in the layer. */
  addTilePlacement: (layerId: string, placement: TilePlacement) => void;
  /** Erase the tile at a grid cell in the given layer (no-op if empty). */
  removeTilePlacement: (layerId: string, gridX: number, gridY: number) => void;

  // Prop helpers — definitions (catalog) + placements (instances).
  addProp: (p: PropDefinition) => void;
  updateProp: (id: string, updates: Partial<PropDefinition>) => void;
  /** Remove a prop definition AND its placements (cascade — a placement is meaningless without its definition). */
  removeProp: (id: string) => void;
  addPropPlacement: (placement: PropPlacement) => void;
  updatePropPlacement: (id: string, updates: Partial<PropPlacement>) => void;
  removePropPlacement: (id: string) => void;

  // Town economy helpers — market nodes + crafting stations (zone-attached).
  addMarketNode: (m: MarketNode) => void;
  updateMarketNode: (id: string, updates: Partial<MarketNode>) => void;
  removeMarketNode: (id: string) => void;
  addCraftingStation: (c: CraftingStation) => void;
  updateCraftingStation: (id: string, updates: Partial<CraftingStation>) => void;
  removeCraftingStation: (id: string) => void;

  // Town structures — buildings, hubs, strongholds (placed town content).
  addBuilding: (b: Building) => void;
  updateBuilding: (id: string, updates: Partial<Building>) => void;
  removeBuilding: (id: string) => void;
  addHub: (h: Hub) => void;
  updateHub: (id: string, updates: Partial<Hub>) => void;
  removeHub: (id: string) => void;
  addStronghold: (s: Stronghold) => void;
  updateStronghold: (id: string, updates: Partial<Stronghold>) => void;
  removeStronghold: (id: string) => void;

  // World modeling — vertical strata + inter-stratum links.
  addStratum: (s: Stratum) => void;
  updateStratum: (id: string, updates: Partial<Stratum>) => void;
  /** Remove a stratum + cascade: drop its links and clear stratumId on its zones. */
  removeStratum: (id: string) => void;
  addStratumLink: (l: StratumLink) => void;
  updateStratumLink: (id: string, updates: Partial<StratumLink>) => void;
  removeStratumLink: (id: string) => void;
  /** Assign (or clear, with undefined) a zone's stratum. */
  setZoneStratum: (zoneId: string, stratumId: string | undefined) => void;

  // World modeling — typed hazard definitions.
  addHazardDefinition: (h: HazardDefinition) => void;
  updateHazardDefinition: (id: string, updates: Partial<HazardDefinition>) => void;
  /** Remove a hazard definition + cascade: drop its id from every zone's hazardRefs. */
  removeHazardDefinition: (id: string) => void;
  /** Set the typed hazard refs on a zone. */
  setZoneHazardRefs: (zoneId: string, hazardRefs: string[]) => void;
  /** Set (or clear, with undefined) a zone's entry gate. */
  setZoneEntryGate: (zoneId: string, gate: ZoneEntryGate | undefined) => void;
  /**
   * Apply a batch of tile edits to a layer in ONE undo step (a brush stroke).
   * Each edit paints (tileId set) or erases (tileId null) the cell at
   * (gridX,gridY). Used by the drag-paint brush so a stroke is a single undo.
   */
  applyTileEdits: (layerId: string, edits: { gridX: number; gridY: number; tileId: string | null }[]) => void;

  // Batch helpers (multi-select operations)
  moveSelected: (selection: SelectionSet, dx: number, dy: number) => void;
  removeSelected: (selection: SelectionSet) => void;
  duplicateSelected: (selection: { zones: string[]; entities: string[]; landmarks: string[]; spawns: string[]; encounters: string[] }) => { zones: string[]; entities: string[]; landmarks: string[]; spawns: string[]; encounters: string[] };
  /**
   * F-6c8800aa: paste the current clipboard (from useEditorStore) into the
   * project as a single undoable action. Self-contained (reads the clipboard
   * itself) so it matches HotkeyContext.pasteClipboard's zero-arg shape.
   * Returns null when there is nothing to paste (no clipboard, or an empty
   * one) so callers can skip selecting/history-pushing on a no-op — mirrors
   * duplicateSelected's own "nothing changed" early return.
   */
  pasteClipboard: (offset?: { dx: number; dy: number }) => SelectionSet | null;
  alignSelected: (selection: { zones: string[]; entities: string[]; landmarks: string[]; spawns: string[]; encounters: string[] }, axis: AlignAxis) => void;
  distributeSelected: (selection: { zones: string[]; entities: string[]; landmarks: string[]; spawns: string[]; encounters: string[] }, axis: DistributeAxis) => void;

  // Player template helpers
  setPlayerTemplate: (t: PlayerTemplate) => void;
  updatePlayerTemplate: (updates: Partial<PlayerTemplate>) => void;

  // Build catalog helpers
  setBuildCatalog: (c: BuildCatalogDefinition) => void;
  updateBuildCatalogConfig: (updates: Partial<Pick<BuildCatalogDefinition, 'statBudget' | 'maxTraits' | 'requiredFlaws'>>) => void;
  addArchetype: (a: ArchetypeDefinition) => void;
  updateArchetype: (id: string, updates: Partial<ArchetypeDefinition>) => void;
  removeArchetype: (id: string) => void;
  addBackground: (b: BackgroundDefinition) => void;
  updateBackground: (id: string, updates: Partial<BackgroundDefinition>) => void;
  removeBackground: (id: string) => void;
  addTrait: (t: TraitDefinition) => void;
  updateTrait: (id: string, updates: Partial<TraitDefinition>) => void;
  removeTrait: (id: string) => void;
  addDiscipline: (d: DisciplineDefinition) => void;
  updateDiscipline: (id: string, updates: Partial<DisciplineDefinition>) => void;
  removeDiscipline: (id: string) => void;
  addCrossTitle: (ct: CrossDisciplineTitle) => void;
  updateCrossTitle: (archetypeId: string, disciplineId: string, updates: Partial<CrossDisciplineTitle>) => void;
  removeCrossTitle: (archetypeId: string, disciplineId: string) => void;
  addEntanglement: (e: ClassEntanglement) => void;
  updateEntanglement: (id: string, updates: Partial<ClassEntanglement>) => void;
  removeEntanglement: (id: string) => void;

  // Progression tree helpers
  addProgressionTree: (t: ProgressionTreeDefinition) => void;
  updateProgressionTree: (id: string, updates: Partial<ProgressionTreeDefinition>) => void;
  removeProgressionTree: (id: string) => void;
  addProgressionNode: (treeId: string, node: ProgressionNode) => void;
  updateProgressionNode: (treeId: string, nodeId: string, updates: Partial<ProgressionNode>) => void;
  removeProgressionNode: (treeId: string, nodeId: string) => void;

  // Asset helpers
  addAsset: (a: AssetEntry) => void;
  updateAsset: (id: string, updates: Partial<AssetEntry>) => void;
  removeAsset: (id: string) => void;

  // Asset pack helpers
  addAssetPack: (p: AssetPack) => void;
  updateAssetPack: (id: string, updates: Partial<AssetPack>) => void;
  removeAssetPack: (id: string) => void;

  // Dialogue helpers
  addDialogue: (d: DialogueDefinition) => void;
  updateDialogue: (id: string, updates: Partial<DialogueDefinition>) => void;
  removeDialogue: (id: string) => void;
  addDialogueNode: (dialogueId: string, node: DialogueNode) => void;
  updateDialogueNode: (dialogueId: string, nodeId: string, updates: Partial<DialogueNode>) => void;
  removeDialogueNode: (dialogueId: string, nodeId: string) => void;

  // Preset apply helpers
  applyRegionPreset: (districtId: string, preset: RegionPreset, mode: 'merge' | 'overwrite', undoLabel?: string) => void;
  createEncounterFromPreset: (zoneId: string, preset: EncounterPreset, undoLabel?: string) => string;

  // Zone merge (FT-008)
  mergeZones: (zoneIds: string[], undoLabel?: string) => string | null;

  // Bulk entity spawner (FT-015)
  batchPlaceEntities: (config: { role: string; count: number; zoneId: string; pattern: 'grid' | 'random' | 'circle'; spacing: number }) => void;
}

/**
 * Maximum number of undo snapshots retained. When a new snapshot is pushed,
 * the oldest entries beyond this limit are silently discarded (truncated from
 * the front of the stack). Keeping this bounded prevents unbounded memory
 * growth in long editing sessions.
 */
const UNDO_DEPTH_LIMIT = 100;

function ensureBuildCatalog(p: WorldProject): BuildCatalogDefinition {
  return p.buildCatalog ?? {
    statBudget: 10, maxTraits: 3, requiredFlaws: 0,
    archetypes: [], backgrounds: [], traits: [],
    disciplines: [], crossTitles: [], entanglements: [],
  };
}

// ── Auto-save constants ──────────────────────────────────────
const AUTOSAVE_KEY = 'wf-autosave';
const AUTOSAVE_HISTORY_KEY = 'wf-autosave-history';
const AUTOSAVE_TAB_PREFIX = 'wf-autosave-tab-';
const AUTOSAVE_TAB_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const AUTOSAVE_CHANNEL_NAME = 'world-forge-autosave';
const AUTOSAVE_MAX_HISTORY = 3;
const AUTOSAVE_INTERVAL_MS = 30_000;
/**
 * ED-A-014: practical per-key localStorage limit. Most browsers cap the entire
 * origin at ~5 MB. A single project pushed past ~4.5 MB is a sign the shape has
 * grown beyond what auto-save can sustain; we skip the write and log once so
 * the failure is observable rather than silent.
 */
const AUTOSAVE_MAX_BYTES = 4.5 * 1024 * 1024;

interface AutoSaveEntry {
  project: WorldProject;
  timestamp: number;
  tabId?: string;
}

/** F-9bab7410: user-inspectable entry from the 3-slot auto-save history ring. */
export interface AutoSaveHistorySlot {
  /** 0-based index matching `getAutoSaveHistory()` (0 = most recent). */
  index: number;
  timestamp: number;
  projectId: string;
  projectName: string;
  zoneCount: number;
  tabId?: string;
  project: WorldProject;
}

/** F-c4dc0d85: detected external auto-save write from another Studio tab. */
export interface CrossTabConflict {
  otherTabId: string;
  projectId: string;
  projectName: string;
  timestamp: number;
  detectedAt: number;
}

/** F-b9f8aa6d: inspectable per-tab conflict backup entry from `wf-autosave-tab-<tabId>`. */
export interface TabAutoSaveBackup {
  key: string;
  tabId: string;
  timestamp: number;
  projectId: string;
  projectName: string;
  zoneCount: number;
  project: WorldProject;
}

function getTabAutoSaveKey(): string {
  return `${AUTOSAVE_TAB_PREFIX}${getTabSessionId()}`;
}

function removeOwnTabAutoSave(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(getTabAutoSaveKey());
    }
  } catch {
    // Ignore storage errors
  }
}

function listTabAutoSaveKeys(): string[] {
  const keys: string[] = [];
  try {
    if (typeof localStorage === 'undefined') return keys;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(AUTOSAVE_TAB_PREFIX)) keys.push(k);
    }
  } catch {
    // Ignore storage enumeration errors
  }
  return keys;
}

/** F-b9f8aa6d: list all valid `wf-autosave-tab-*` conflict backups, ordered newest-first. */
export function getTabAutoSaveBackups(): TabAutoSaveBackup[] {
  const backups: TabAutoSaveBackup[] = [];
  for (const key of listTabAutoSaveKeys()) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      continue;
    }
    const entry = parseAutoSaveEntry(raw);
    if (!entry) continue;
    const normalized = normalizeProjectShape(entry.project);
    if (!normalized) continue;
    const tabId = typeof entry.tabId === 'string' && entry.tabId
      ? entry.tabId
      : key.slice(AUTOSAVE_TAB_PREFIX.length);
    backups.push({
      key,
      tabId,
      timestamp: entry.timestamp,
      projectId: normalized.id,
      projectName: normalized.name || normalized.id || 'Untitled World',
      zoneCount: normalized.zones.length,
      project: normalized,
    });
  }
  backups.sort((a, b) => b.timestamp - a.timestamp);
  return backups;
}

/** F-b9f8aa6d: recover a specific tab's conflict backup (defaults to this tab's slot). */
export function recoverTabAutoSave(tabId?: string): WorldProject | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const key = tabId ? `${AUTOSAVE_TAB_PREFIX}${tabId}` : getTabAutoSaveKey();
    const entry = parseAutoSaveEntry(localStorage.getItem(key));
    return entry ? normalizeProjectShape(entry.project) : null;
  } catch {
    return null;
  }
}

/**
 * F-b9f8aa6d: sweep corrupt or expired `wf-autosave-tab-*` conflict backup slots
 * so abandoned conflicted tabs cannot permanently exhaust localStorage quota.
 * Returns the number of removed entries.
 */
export function pruneStaleTabAutoSaves(
  nowMs = Date.now(),
  maxAgeMs = AUTOSAVE_TAB_MAX_AGE_MS,
  options?: { includeCurrentTab?: boolean },
): number {
  const ownKey = getTabAutoSaveKey();
  let removed = 0;
  for (const key of listTabAutoSaveKeys()) {
    if (!options?.includeCurrentTab && key === ownKey) continue;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      continue;
    }
    const entry = parseAutoSaveEntry(raw);
    const isStale = !entry || nowMs - entry.timestamp > maxAgeMs;
    if (isStale) {
      try {
        localStorage.removeItem(key);
        removed += 1;
      } catch {
        // Ignore removal errors
      }
    }
  }
  return removed;
}

// Store-driven writes carry a revision so recovery and repeated lifecycle
// flushes do not rewrite an unchanged snapshot. Project identity also keeps a
// reused/reset revision from leaking across tests or manually reset stores.
let _lastAutoSavedRevision: number | null = null;
let _lastAutoSavedProject: WorldProject | null = null;

function isAutoSaveSnapshotUnchanged(project: WorldProject, revision: number | undefined): boolean {
  return revision !== undefined
    && revision === _lastAutoSavedRevision
    && project === _lastAutoSavedProject;
}

function rememberAutoSaveSnapshot(project: WorldProject, revision: number): void {
  _lastAutoSavedRevision = revision;
  _lastAutoSavedProject = project;
}

function resetAutoSaveSnapshotGuard(): void {
  _lastAutoSavedRevision = null;
  _lastAutoSavedProject = null;
}

/** F-2a538feb / F-c4dc0d85 / F-9bab7410: reactive auto-save state listeners (replaces 3s polling). */
const _autoSaveListeners = new Set<() => void>();

function emitAutoSaveState(): void {
  for (const listener of _autoSaveListeners) {
    try { listener(); } catch { /* ignore listener errors */ }
  }
}

/** Subscribe to immediate auto-save error, health, history, and cross-tab conflict changes. */
export function subscribeAutoSaveState(listener: () => void): () => void {
  _autoSaveListeners.add(listener);
  return () => { _autoSaveListeners.delete(listener); };
}

/**
 * ED-A-007: last non-quota auto-save error message, exposed so the UI (modal or
 * future toast) can surface persistent failures. `null` when the latest attempt
 * succeeded or hasn't run yet.
 */
let _lastAutoSaveError: string | null = null;

/** Accessor for the last auto-save error (ED-A-007). */
export function getLastAutoSaveError(): string | null {
  return _lastAutoSaveError;
}

/** Clear the last auto-save error — call after the user acknowledges it. */
export function clearLastAutoSaveError(): void {
  _lastAutoSaveError = null;
  emitAutoSaveState();
}

/** F-c4dc0d85: active cross-tab autosave conflict, or null if this tab owns the slot. */
let _crossTabConflict: CrossTabConflict | null = null;

export function getCrossTabConflict(): CrossTabConflict | null {
  return _crossTabConflict;
}

export function clearCrossTabConflict(): void {
  if (_crossTabConflict !== null) {
    _crossTabConflict = null;
    emitAutoSaveState();
  }
}

let _broadcastChannel: BroadcastChannel | null = null;
let _storageListener: ((e: StorageEvent) => void) | null = null;

function broadcastAutoSaveEvent(type: 'autosave-written' | 'autosave-takeover', project: WorldProject, timestamp: number): void {
  try {
    if (_broadcastChannel) {
      _broadcastChannel.postMessage({
        type,
        tabId: getTabSessionId(),
        projectId: project.id,
        projectName: project.name,
        timestamp,
      });
    }
  } catch { /* ignore closed/unsupported BroadcastChannel */ }
}

/** F-c4dc0d85: start cross-tab collision detection via window 'storage' events + BroadcastChannel. */
export function startCrossTabAutoSaveSync(): void {
  if (typeof window !== 'undefined' && !_storageListener) {
    _storageListener = (e: StorageEvent) => {
      if (e.key !== AUTOSAVE_KEY || !e.newValue) return;
      const entry = parseAutoSaveEntry(e.newValue);
      if (!entry?.tabId || entry.tabId === getTabSessionId()) return;
      _crossTabConflict = {
        otherTabId: entry.tabId,
        projectId: entry.project.id ?? 'unknown',
        projectName: entry.project.name || entry.project.id || 'Untitled World',
        timestamp: entry.timestamp,
        detectedAt: Date.now(),
      };
      emitAutoSaveState();
    };
    window.addEventListener('storage', _storageListener);
  }
  if (typeof BroadcastChannel !== 'undefined' && !_broadcastChannel) {
    try {
      const ch = new BroadcastChannel(AUTOSAVE_CHANNEL_NAME);
      ch.onmessage = (ev: MessageEvent) => {
        const data = ev.data as { type?: unknown; tabId?: unknown; projectId?: unknown; projectName?: unknown; timestamp?: unknown } | null;
        if (!data || typeof data !== 'object') return;
        if (data.type !== 'autosave-written' && data.type !== 'autosave-takeover') return;
        if (typeof data.tabId !== 'string' || !data.tabId || data.tabId === getTabSessionId()) return;
        _crossTabConflict = {
          otherTabId: data.tabId,
          projectId: typeof data.projectId === 'string' ? data.projectId : 'unknown',
          projectName: typeof data.projectName === 'string' && data.projectName ? data.projectName : 'Untitled World',
          timestamp: typeof data.timestamp === 'number' && Number.isFinite(data.timestamp) ? data.timestamp : Date.now(),
          detectedAt: Date.now(),
        };
        emitAutoSaveState();
      };
      _broadcastChannel = ch;
    } catch { /* ignore environments where BroadcastChannel throws */ }
  }
}

/** Stop cross-tab collision listeners. */
export function stopCrossTabAutoSaveSync(): void {
  if (typeof window !== 'undefined' && _storageListener) {
    window.removeEventListener('storage', _storageListener);
    _storageListener = null;
  }
  if (_broadcastChannel) {
    try { _broadcastChannel.close(); } catch { /* ignore */ }
    _broadcastChannel = null;
  }
}

/**
 * F-c4dc0d85: explicit user override ("Save / Take Over in This Tab").
 * Claims primary `wf-autosave` ownership for this tab and writes the current project.
 */
export function takeOverAutoSaveInThisTab(): void {
  _crossTabConflict = null;
  resetAutoSaveSnapshotGuard();
  removeOwnTabAutoSave();
  const state = useProjectStore.getState();
  writeAutoSave(state.project, state.revision, { force: true });
  emitAutoSaveState();
}

/**
 * ED-B-008: tracks whether the most recent auto-save attempt was rejected by
 * the oversize guard. `true` means the project is too large for localStorage
 * and auto-save is currently suspended.
 */
let _oversize = false;
/**
 * ED-B-008: size (bytes) of the last successful serialization attempt. Useful
 * for surfacing "2.1 MB of 4.5 MB" or "4.8 MB — over limit" hints.
 */
let _lastSerializedBytes = 0;

/** ED-B-008: Auto-save health snapshot for the UI banner. */
export interface AutoSaveHealth {
  /** Last non-null error message, or null if the latest attempt was fine. */
  lastError: string | null;
  /** True when the oversize guard is actively suppressing auto-save. */
  oversize: boolean;
  /** Size of the last serialized payload (bytes). 0 if no attempt has run. */
  lastBytes: number;
  /** Fixed upper bound — the oversize threshold. */
  limitBytes: number;
}

/** ED-B-008: Snapshot auto-save health. Safe to call every render. */
export function getAutoSaveHealth(): AutoSaveHealth {
  return {
    lastError: _lastAutoSaveError,
    oversize: _oversize,
    lastBytes: _lastSerializedBytes,
    limitBytes: AUTOSAVE_MAX_BYTES,
  };
}

// ED-A-007 + ED-A-014: track single-emission console warnings so the log isn't
// flooded across 30s tick cycles.
let _warnedQuota = false;
let _warnedOversize = false;

export type AutoSaveRecoveryStatus = 'none' | 'recoverable' | 'needs-rescue';

function parseAutoSaveEntry(raw: string | null): AutoSaveEntry | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const entry = parsed as Partial<AutoSaveEntry>;
    if (entry.project == null || typeof entry.timestamp !== 'number' || !Number.isFinite(entry.timestamp)) {
      return null;
    }
    return entry as AutoSaveEntry;
  } catch {
    return null;
  }
}

function readRawAutoSave(): string | null {
  try {
    return localStorage.getItem(AUTOSAVE_KEY);
  } catch {
    return null;
  }
}

/**
 * F-9bab7410: read valid snapshots from `wf-autosave-history`, ordered newest-first.
 * Each slot's `index` can be passed directly to `restoreAutoSaveHistorySlot(index)`.
 */
export function getAutoSaveHistory(): AutoSaveHistorySlot[] {
  let raw: string | null = null;
  try {
    if (typeof localStorage === 'undefined') return [];
    raw = localStorage.getItem(AUTOSAVE_HISTORY_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: AutoSaveEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const entry = item as Partial<AutoSaveEntry>;
      if (typeof entry.timestamp !== 'number' || !Number.isFinite(entry.timestamp)) continue;
      const normalized = normalizeProjectShape(entry.project);
      if (!normalized) continue;
      valid.push({
        project: normalized,
        timestamp: entry.timestamp,
        ...(typeof entry.tabId === 'string' ? { tabId: entry.tabId } : {}),
      });
    }
    // Newest-first for UI display and 0-indexed latest access.
    return valid.reverse().map((e, i) => ({
      index: i,
      timestamp: e.timestamp,
      projectId: e.project.id,
      projectName: e.project.name || e.project.id || 'Untitled World',
      zoneCount: e.project.zones.length,
      ...(e.tabId ? { tabId: e.tabId } : {}),
      project: e.project,
    }));
  } catch {
    return [];
  }
}

/**
 * F-9bab7410: restore one of the up-to-3 snapshots from `wf-autosave-history`
 * (using the 0-based newest-first index from `getAutoSaveHistory()`).
 * Keeps recovered state `dirty: true` and preserves autosave/history slots.
 */
export function restoreAutoSaveHistorySlot(index: number): boolean {
  if (!Number.isInteger(index) || index < 0) return false;
  const slots = getAutoSaveHistory();
  const slot = slots[index];
  if (!slot) return false;
  const loaded = useProjectStore.getState().loadProject(structuredClone(slot.project), { recovery: true });
  if (!loaded) return false;
  emitAutoSaveState();
  return true;
}

function readOwnTabAutoSave(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(getTabAutoSaveKey());
  } catch {
    return null;
  }
}

/**
 * Classify the raw autosave without destroying or hiding malformed data.
 * `needs-rescue` means a non-empty raw value exists but is not a valid
 * autosave envelope; callers must preserve it and offer the raw-download UX.
 * F-b9f8aa6d: falls back to this tab's conflict backup only when primary is absent.
 */
export function getAutoSaveRecoveryStatus(): AutoSaveRecoveryStatus {
  const raw = readRawAutoSave();
  if (!raw) {
    const tabRaw = readOwnTabAutoSave();
    return tabRaw && parseAutoSaveEntry(tabRaw) ? 'recoverable' : 'none';
  }
  return parseAutoSaveEntry(raw) ? 'recoverable' : 'needs-rescue';
}

/** Check whether a valid, automatically recoverable autosave envelope exists. */
export function hasAutoSaveRecovery(): boolean {
  return getAutoSaveRecoveryStatus() === 'recoverable';
}

/** Load the most recent valid auto-saved project (falling back to this tab's backup if primary is absent). */
export function recoverAutoSave(): WorldProject | null {
  const raw = readRawAutoSave();
  if (raw) {
    return parseAutoSaveEntry(raw)?.project ?? null;
  }
  return parseAutoSaveEntry(readOwnTabAutoSave())?.project ?? null;
}

/**
 * Remove auto-save data from localStorage after save or explicit discard.
 * F-c4dc0d85: when another Studio tab owns `wf-autosave` (different `tabId`)
 * and `options.force` is not set, preserve the other tab's `wf-autosave` and
 * `wf-autosave-history` while clearing only this tab's fallback slot.
 */
export function clearAutoSave(options?: { force?: boolean }): void {
  resetAutoSaveSnapshotGuard();
  try {
    if (typeof localStorage === 'undefined') return;
    removeOwnTabAutoSave();
    if (!options?.force) {
      const existing = parseAutoSaveEntry(localStorage.getItem(AUTOSAVE_KEY));
      if (existing?.tabId && existing.tabId !== getTabSessionId()) {
        emitAutoSaveState();
        return;
      }
    }
    localStorage.removeItem(AUTOSAVE_KEY);
    localStorage.removeItem(AUTOSAVE_HISTORY_KEY);
    _crossTabConflict = null;
    emitAutoSaveState();
  } catch {
    // Ignore storage errors
  }
}

/** Outcome of a boot-time crash-recovery attempt — see attemptCrashRecovery(). */
export type CrashRecoveryOutcome =
  /** No raw autosave was present — nothing to do. */
  | { attempted: false; status: 'none' }
  /** A valid autosave loaded as dirty, with the original slots retained. */
  | { attempted: true; loaded: true; status: 'recoverable' }
  /** Raw data exists but could not be loaded; preserve it for manual rescue. */
  | { attempted: true; loaded: false; status: 'needs-rescue' };

/**
 * Crash-recovery-at-boot is deliberately different from loading a clean file.
 * A recovered project is unsaved work: it remains dirty, and BOTH the original
 * autosave and history slots remain intact until a confirmed save or explicit
 * New/Load discard. This keeps dirty guards active and makes recover → reload
 * (without another edit) recoverable again.
 *
 * Malformed JSON and invalid envelopes are `needs-rescue`, not `none`. Their
 * raw bytes are never cleared here, allowing App.tsx's existing rescue banner
 * and raw download to make the failure visible.
 */
export function attemptCrashRecovery(): CrashRecoveryOutcome {
  // F-b9f8aa6d: sweep corrupt or expired conflict backup slots from abandoned tabs at boot.
  pruneStaleTabAutoSaves();
  const status = getAutoSaveRecoveryStatus();
  if (status === 'none') {
    resetAutoSaveSnapshotGuard();
    return { attempted: false, status };
  }

  const recovered = recoverAutoSave();
  if (!recovered) return { attempted: true, loaded: false, status: 'needs-rescue' };

  // Recovery mode commits the normalized project as dirty and does not clear
  // either recovery slot. A rejected load leaves the current project untouched.
  const loaded = useProjectStore.getState().loadProject(recovered, { recovery: true });
  if (!loaded) return { attempted: true, loaded: false, status: 'needs-rescue' };
  // The raw slot already contains this exact recovered revision. Treat it as
  // persisted for autosave dedupe WITHOUT writing it again or appending history.
  const state = useProjectStore.getState();
  rememberAutoSaveSnapshot(state.project, state.revision);
  return { attempted: true, loaded: true, status: 'recoverable' };
}

/**
 * Save the current project to localStorage auto-save slot.
 *
 * ED-A-007 / F-2a538feb: Quota-exceeded errors are detected cross-realm safely
 * and surfaced immediately to reactive listeners.
 * F-c4dc0d85: If another open Studio tab owns a newer `wf-autosave`, refuse to
 * silently clobber it (unless `options.force` is true), save to this tab's own
 * backup slot instead, and surface a cross-tab conflict banner.
 * F-9bab7410: Primary `wf-autosave` is decoupled from `wf-autosave-history`
 * quota errors — if primary succeeds and only history overflows quota, trim or
 * drop history instead of rolling back primary crash recovery.
 */
export function writeAutoSave(
  project: WorldProject,
  revision?: number,
  options?: { force?: boolean },
): void {
  if (!options?.force && isAutoSaveSnapshotUnchanged(project, revision)) return;
  const now = Date.now();
  const tabId = getTabSessionId();
  const entry: AutoSaveEntry = { project, timestamp: now, tabId };
  let serialized: string;
  try {
    serialized = JSON.stringify(entry);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    _lastAutoSaveError = `Auto-save skipped: could not serialize project (${msg}).`;
    emitAutoSaveState();
    return;
  }

  _lastSerializedBytes = serialized.length;

  // ED-A-014: oversize guard — don't even attempt the write. localStorage would
  // reject it with QuotaExceededError and we'd lose the history entry anyway.
  if (serialized.length > AUTOSAVE_MAX_BYTES) {
    if (!_warnedOversize) {
      console.warn(
        `[auto-save] project exceeds ${Math.round(AUTOSAVE_MAX_BYTES / 1024 / 1024)} MB ` +
        `(${Math.round(serialized.length / 1024 / 1024 * 10) / 10} MB); skipping auto-save. ` +
        `${AUTOSAVE_SAVE_HINT}.`,
      );
      _warnedOversize = true;
    }
    _lastAutoSaveError = `Auto-save skipped: project is too large for local storage. ${AUTOSAVE_SAVE_HINT}.`;
    _oversize = true;
    emitAutoSaveState();
    return;
  }

  let priorProject: string | null = null;
  let priorHistoryRaw: string | null = null;
  try {
    priorProject = localStorage.getItem(AUTOSAVE_KEY);
    priorHistoryRaw = localStorage.getItem(AUTOSAVE_HISTORY_KEY);
  } catch { /* ignore — we'll fail on the write below with a better message */ }

  // F-c4dc0d85: Detect external write from another open Studio tab before overwriting.
  if (!options?.force) {
    const existingEntry = parseAutoSaveEntry(priorProject);
    if (existingEntry?.tabId && existingEntry.tabId !== tabId) {
      _crossTabConflict = {
        otherTabId: existingEntry.tabId,
        projectId: existingEntry.project.id ?? 'unknown',
        projectName: existingEntry.project.name || existingEntry.project.id || 'Untitled World',
        timestamp: existingEntry.timestamp,
        detectedAt: now,
      };
      // Keep a best-effort tab-scoped backup so this tab's edits still survive a crash.
      // F-b9f8aa6d: on quota failure, prune stale abandoned tab slots and retry once; surface failures instead of swallowing.
      try {
        localStorage.setItem(getTabAutoSaveKey(), serialized);
      } catch (err) {
        let retryErr: unknown = err;
        let savedBackup = false;
        if (isQuotaExceededError(err) && pruneStaleTabAutoSaves(now) > 0) {
          try {
            localStorage.setItem(getTabAutoSaveKey(), serialized);
            savedBackup = true;
          } catch (nextErr) {
            retryErr = nextErr;
          }
        }
        if (!savedBackup) {
          surfaceAutoSaveFailure(retryErr, 'tab conflict backup');
        }
      }
      emitAutoSaveState();
      return;
    }
  }

  // 1. Primary project snapshot write
  try {
    localStorage.setItem(AUTOSAVE_KEY, serialized);
  } catch (err) {
    let finalErr: unknown = err;
    let primarySaved = false;
    if (isQuotaExceededError(err) && pruneStaleTabAutoSaves(now) > 0) {
      try {
        localStorage.setItem(AUTOSAVE_KEY, serialized);
        primarySaved = true;
      } catch (retryErr) {
        finalErr = retryErr;
      }
    }
    if (!primarySaved) {
      surfaceAutoSaveFailure(finalErr, 'project snapshot');
      emitAutoSaveState();
      return;
    }
  }

  // Primary succeeded! Remove any obsolete conflict backup owned by this tab.
  removeOwnTabAutoSave();

  // Primary succeeded! Record snapshot immediately and broadcast ownership.
  _oversize = false;
  _warnedOversize = false;
  if (options?.force) _crossTabConflict = null;
  if (revision !== undefined) rememberAutoSaveSnapshot(project, revision);
  broadcastAutoSaveEvent(options?.force ? 'autosave-takeover' : 'autosave-written', project, now);

  // 2. History ring write (F-9bab7410): decoupled from primary rollback.
  // If history exceeds quota, trim older entries or drop history instead of
  // rolling back the already-succeeded primary `wf-autosave`.
  let history: AutoSaveEntry[] = [];
  if (priorHistoryRaw) {
    try {
      const parsed = JSON.parse(priorHistoryRaw);
      if (Array.isArray(parsed)) history = parsed;
    } catch { /* ignore malformed prior history */ }
  }
  history.push(entry);
  if (history.length > AUTOSAVE_MAX_HISTORY) {
    history = history.slice(history.length - AUTOSAVE_MAX_HISTORY);
  }

  let historyWritten = false;
  let lastHistoryErr: unknown = null;
  for (let start = 0; start < history.length; start++) {
    const candidate = history.slice(start);
    let serializedHistory: string;
    try {
      serializedHistory = JSON.stringify(candidate);
    } catch (err) {
      lastHistoryErr = err;
      break;
    }
    try {
      localStorage.setItem(AUTOSAVE_HISTORY_KEY, serializedHistory);
      historyWritten = true;
      break;
    } catch (err) {
      lastHistoryErr = err;
      // Only retry with fewer entries on quota errors; other errors won't be fixed by trimming.
      if (!isQuotaExceededError(err)) break;
    }
  }

  if (!historyWritten && lastHistoryErr !== null) {
    // Free stale history space on quota failure so future primary auto-saves keep succeeding.
    if (isQuotaExceededError(lastHistoryErr)) {
      try { localStorage.removeItem(AUTOSAVE_HISTORY_KEY); } catch { /* ignore */ }
    }
    surfaceAutoSaveFailure(lastHistoryErr, 'autosave history', /* primaryPreserved */ true);
    emitAutoSaveState();
    return;
  }

  // Full success: clear prior error + reset warn flags.
  _lastAutoSaveError = null;
  _warnedQuota = false;
  emitAutoSaveState();
}

/**
 * ED-B-001 / F-2a538feb / F-9bab7410: shared error surface for auto-save writes.
 * Uses cross-realm `isQuotaExceededError(err)` instead of strict `instanceof Error`.
 * When `primaryPreserved` is true (history-only failure), confirms the latest
 * primary auto-save succeeded and was NOT rolled back.
 */
function surfaceAutoSaveFailure(err: unknown, stage: string, primaryPreserved = false): void {
  const msg = err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
    ? (err as { message: string }).message
    : String(err);
  const isQuota = isQuotaExceededError(err);
  if (isQuota && !_warnedQuota) {
    console.warn(
      `[auto-save] localStorage quota exceeded while writing ${stage}; ` +
      (primaryPreserved
        ? 'primary auto-save was kept, history ring trimmed/skipped. '
        : 'auto-save suspended until space is freed. ') +
      `${AUTOSAVE_EXPORT_HINT}.`,
    );
    _warnedQuota = true;
  } else if (!isQuota) {
    console.warn(`[auto-save] localStorage write failed on ${stage}: ${msg}`);
  }
  const safetyNote = primaryPreserved
    ? ' Your latest primary auto-save is still intact.'
    : '';
  _lastAutoSaveError = isQuota
    ? `Auto-save ${primaryPreserved ? 'history skipped' : 'paused'} — local storage is full (${stage}). ${AUTOSAVE_EXPORT_HINT}.${safetyNote}`
    : `Auto-save failed on ${stage}: ${msg}. ${AUTOSAVE_EXPORT_HINT}.${safetyNote}`;
}

/**
 * ED-A-004: `_autoSaveTimer` is module-scoped so `startAutoSave` /
 * `stopAutoSave` can be called from anywhere (App mount, tests, teardown).
 *
 * Lifecycle contract:
 *   - Exactly one interval per process — `startAutoSave` is idempotent.
 *   - `stopAutoSave` MUST be called on app teardown (or between tests) to
 *     release the interval handle.
 *   - Calling `loadProject` / `newProject` resets the in-memory project but
 *     does NOT touch the timer; callers that reinitialize the store in-place
 *     should pair that with `stopAutoSave()` + `startAutoSave()` if they want
 *     a clean tick cadence. They DO clear the crash-recovery autosave slot
 *     after a successful commit (F-9e54f408) so an abandoned project does
 *     not resurrect on next boot.
 */
let _autoSaveTimer: ReturnType<typeof setInterval> | null = null;

/** Start the auto-save interval and cross-tab collision sync. Safe to call multiple times. */
export function startAutoSave(): void {
  startCrossTabAutoSaveSync();
  if (_autoSaveTimer != null) return;
  _autoSaveTimer = setInterval(() => {
    const state = useProjectStore.getState();
    if (state.dirty) {
      writeAutoSave(state.project, state.revision);
    }
  }, AUTOSAVE_INTERVAL_MS);
}

/** Stop the auto-save interval and cross-tab listeners. Also used as the store/app teardown hook (ED-A-004). */
export function stopAutoSave(): void {
  stopCrossTabAutoSaveSync();
  if (_autoSaveTimer != null) {
    clearInterval(_autoSaveTimer);
    _autoSaveTimer = null;
  }
}

/**
 * F-e6f1b71a: synchronous crash-recovery flush for pagehide / visibilitychange.
 * beforeunload stays the unsaved-changes prompt and does not write.
 * Returns true when a write was attempted; false for clean or unchanged state.
 */
export function flushAutoSaveIfDirty(): boolean {
  const state = useProjectStore.getState();
  if (!state.dirty || isAutoSaveSnapshotUnchanged(state.project, state.revision)) return false;
  writeAutoSave(state.project, state.revision);
  return true;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: createEmptyProject(),
  dirty: false,
  undoStack: [],
  redoStack: [],
  loadGeneration: 0,
  revision: 0,

  loadProject: (p, options) => {
    // F-b7d3a887: normalize FIRST, commit ONCE. If normalization rejects the
    // input (not even a plausible project object), bail out before touching
    // `set()` at all — the current project is left completely untouched,
    // never half-applied.
    const normalized = normalizeProjectShape(p);
    if (!normalized) {
      console.error(
        '[project-store] loadProject: input is not a loadable project (expected a JSON object) — load rejected, previous project kept.',
      );
      return false;
    }
    // F-dfc0fcf0: reject fundamentally corrupt snapshots where a non-empty
    // `zones` array contained zero valid zone objects (e.g. `{ zones: [null] }`)
    // or where `validateProject` throws on malformed nested data — never wipe
    // the current project or autosave slot for an unrenderable payload.
    const rawZones = (p as unknown as Record<string, unknown>).zones;
    if (Array.isArray(rawZones) && rawZones.length > 0 && normalized.zones.length === 0) {
      console.error(
        '[project-store] loadProject: zones array contained no valid zone objects — load rejected, previous project kept.',
      );
      return false;
    }
    try {
      validateProject(normalized);
    } catch (err) {
      console.error(
        '[project-store] loadProject: project failed structural validation check — load rejected, previous project kept.',
        err,
      );
      return false;
    }
    const prevProjectId = get().project.id;
    set((s) => ({
      project: normalized,
      dirty: options?.recovery === true, undoStack: [], redoStack: [],
      loadGeneration: s.loadGeneration + 1,
      revision: s.revision + 1,
    }));
    // F-4573e19d: central workspace-boundary reset clears stale tools, tiles,
    // props, connections, kit provenance, import snapshots, speed panel, and
    // hidden IDs across every load path.
    useEditorStore.getState().resetWorkspaceForProjectSwitch({
      isEmptyProject: normalized.zones.length === 0,
      sameProjectSurvivingZoneIds:
        normalized.id === prevProjectId ? new Set(normalized.zones.map((z) => z.id)) : undefined,
    });
    // F-9e54f408: an explicit file/sample load discards the previous recovery.
    // Boot recovery is different: its original snapshot/history must survive
    // until a confirmed save or an explicit New/Load discard.
    if (options?.recovery !== true) clearAutoSave();
    // F-8680d2f9: a loaded or recovered project is not the previous Save handle.
    clearSavedFileHandle();
    return true;
  },
  newProject: () => {
    set((s) => ({
      project: createEmptyProject(), dirty: false, undoStack: [], redoStack: [],
      loadGeneration: s.loadGeneration + 1,
      revision: s.revision + 1,
    }));
    useEditorStore.getState().resetWorkspaceForProjectSwitch({ isEmptyProject: true });
    // F-9e54f408: New abandons the previous in-memory project; drop its slot.
    clearAutoSave();
    clearSavedFileHandle();
  },

  markClean: (savedRevision) => {
    // An async File System Access write may finish after another edit/load.
    // Only the exact snapshot handed to that write may become clean or clear
    // recovery. No argument retains compatibility for synchronous callers.
    if (savedRevision !== undefined && savedRevision !== get().revision) return false;
    // F-9e54f408: successful Save — the disk copy is the source of truth, so
    // the crash-recovery slot for this (now-saved) project must not linger.
    clearAutoSave();
    set({ dirty: false });
    return true;
  },

  updateProject: (updater, label) => {
    const { project, undoStack } = get();
    const next = updater(project);
    // F-1f67a7ce: applyRegionPreset / align / distribute return the same
    // reference when they no-op — don't push an undo entry or flip dirty.
    if (next === project) return;
    const entry: UndoEntry = { project, label: label ?? 'Edit' };
    const newStack = [...undoStack.slice(-UNDO_DEPTH_LIMIT), entry];
    set((s) => ({
      project: next, dirty: true, undoStack: newStack, redoStack: [],
      revision: s.revision + 1,
    }));
  },

  undo: () => {
    const { project, undoStack, redoStack } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    // The current project becomes a redo entry; use the label from the undo entry being restored
    const redoEntry: UndoEntry = { project, label: prev.label };
    set((s) => ({
      project: prev.project,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, redoEntry],
      dirty: true,
      revision: s.revision + 1,
    }));
    useEditorStore.getState().clearSpeedPanelPick();
  },

  redo: () => {
    const { project, undoStack, redoStack } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const undoEntry: UndoEntry = { project, label: next.label };
    set((s) => ({
      project: next.project,
      undoStack: [...undoStack, undoEntry],
      redoStack: redoStack.slice(0, -1),
      dirty: true,
      revision: s.revision + 1,
    }));
    useEditorStore.getState().clearSpeedPanelPick();
  },

  // Undo/redo label accessors
  getUndoLabel: () => {
    const { undoStack } = get();
    return undoStack.length > 0 ? undoStack[undoStack.length - 1].label : null;
  },
  getRedoLabel: () => {
    const { redoStack } = get();
    return redoStack.length > 0 ? redoStack[redoStack.length - 1].label : null;
  },
  getUndoCount: () => get().undoStack.length,
  getRedoCount: () => get().redoStack.length,

  // Zone helpers
  addZone: (z) => get().updateProject((p) => ({ ...p, zones: [...p.zones, z] }), 'Add zone'),
  updateZone: (id, updates) => get().updateProject((p) => ({
    ...p, zones: p.zones.map((z) => z.id === id ? { ...z, ...updates } : z),
  }), 'Update zone'),
  removeZone: (id) => get().updateProject((p) => ({
    ...p,
    zones: p.zones
      .filter((z) => z.id !== id)
      .map((z) => ({
        ...z,
        neighbors: (z.neighbors ?? []).filter((n) => n !== id),
        exits: (z.exits ?? []).filter((e) => e.targetZoneId !== id),
      })),
    connections: p.connections.filter((c) => c.fromZoneId !== id && c.toZoneId !== id),
    districts: p.districts.map((d) => ({ ...d, zoneIds: d.zoneIds.filter((zid) => zid !== id) })),
  }), 'Delete zone'),
  resizeZone: (zoneId, result) => get().updateProject((p) => ({
    ...p, zones: p.zones.map((z) => z.id === zoneId ? { ...z, ...result } : z),
  }), 'Resize zone'),

  // Connection helpers
  addConnection: (c) => get().updateProject((p) => appendConnectionToProject(p, c), 'Add connection'),
  updateConnection: (fromId, toId, updates) => get().updateProject((p) => {
    const prev = p.connections.find((c) => c.fromZoneId === fromId && c.toZoneId === toId);
    if (!prev) return p;
    const connections = p.connections.map((c) =>
      c.fromZoneId === fromId && c.toZoneId === toId ? { ...c, ...updates } : c,
    );
    if (updates.bidirectional === undefined || updates.bidirectional === prev.bidirectional) {
      return { ...p, connections };
    }
    const stillHasReverse = connections.some(
      (c) =>
        (c.fromZoneId === toId && c.toZoneId === fromId) ||
        (c.bidirectional && c.fromZoneId === fromId && c.toZoneId === toId),
    );
    const zones = p.zones.map((z) => {
      if (z.id === fromId && !z.neighbors.includes(toId)) {
        return { ...z, neighbors: [...z.neighbors, toId] };
      }
      if (z.id === toId) {
        if (updates.bidirectional) {
          return z.neighbors.includes(fromId) ? z : { ...z, neighbors: [...z.neighbors, fromId] };
        }
        if (!stillHasReverse) {
          return { ...z, neighbors: z.neighbors.filter((n) => n !== fromId) };
        }
      }
      return z;
    });
    return { ...p, connections, zones };
  }, 'Update connection'),
  removeConnection: (fromId, toId) => get().updateProject((p) => {
    // F-9ed42a51: inverse of addConnection — strip neighbor entries on both
    // ends when the connection was bidirectional.
    const conn = p.connections.find((c) => c.fromZoneId === fromId && c.toZoneId === toId);
    return {
      ...p,
      connections: p.connections.filter((c) => !(c.fromZoneId === fromId && c.toZoneId === toId)),
      zones: p.zones.map((z) => {
        if (z.id === fromId) {
          return { ...z, neighbors: z.neighbors.filter((n) => n !== toId) };
        }
        if (conn?.bidirectional && z.id === toId) {
          return { ...z, neighbors: z.neighbors.filter((n) => n !== fromId) };
        }
        return z;
      }),
    };
  }, 'Delete connection'),
  swapConnection: (fromId, toId) => get().updateProject((p) => {
    // F-c8fa9fb6: one undo entry labeled for the swap, not delete+add.
    const conn = p.connections.find((c) => c.fromZoneId === fromId && c.toZoneId === toId);
    if (!conn) return p;
    const connections = p.connections.map((c) =>
      c.fromZoneId === fromId && c.toZoneId === toId
        ? { ...c, fromZoneId: toId, toZoneId: fromId }
        : c,
    );
    if (conn.bidirectional) return { ...p, connections };
    const zones = p.zones.map((z) => {
      if (z.id === fromId) {
        return { ...z, neighbors: z.neighbors.filter((n) => n !== toId) };
      }
      if (z.id === toId && !z.neighbors.includes(fromId)) {
        return { ...z, neighbors: [...z.neighbors, fromId] };
      }
      return z;
    });
    return { ...p, connections, zones };
  }, 'Swap connection direction'),

  // District helpers
  addDistrict: (d) => get().updateProject((p) => ({ ...p, districts: [...p.districts, d] }), 'Add district'),
  updateDistrict: (id, updates) => get().updateProject((p) => ({
    ...p, districts: p.districts.map((d) => d.id === id ? { ...d, ...updates } : d),
  }), 'Update district'),
  removeDistrict: (id) => get().updateProject((p) => ({
    ...p,
    districts: p.districts.filter((d) => d.id !== id),
    zones: p.zones.map((z) => z.parentDistrictId === id ? { ...z, parentDistrictId: undefined } : z),
  }), 'Delete district'),

  // Encounter helpers
  addEncounter: (e) => get().updateProject((p) => ({ ...p, encounterAnchors: [...p.encounterAnchors, e] }), 'Add encounter'),
  updateEncounter: (id, updates) => get().updateProject((p) => ({
    ...p, encounterAnchors: p.encounterAnchors.map((e) => e.id === id ? { ...e, ...updates } : e),
  }), 'Update encounter'),
  removeEncounter: (id) => get().updateProject((p) => ({
    ...p, encounterAnchors: p.encounterAnchors.filter((e) => e.id !== id),
  }), 'Delete encounter'),

  // Faction helpers
  addFaction: (f) => get().updateProject((p) => ({ ...p, factionPresences: [...p.factionPresences, f] }), 'Add faction'),
  updateFaction: (factionId, updates) => get().updateProject((p) => ({
    ...p, factionPresences: p.factionPresences.map((f) => f.factionId === factionId ? { ...f, ...updates } : f),
  }), 'Update faction'),
  removeFaction: (factionId) => get().updateProject((p) => ({
    ...p, factionPresences: p.factionPresences.filter((f) => f.factionId !== factionId),
  }), 'Delete faction'),

  // Pressure hotspot helpers
  addPressureHotspot: (h) => get().updateProject((p) => ({ ...p, pressureHotspots: [...p.pressureHotspots, h] }), 'Add hotspot'),
  updatePressureHotspot: (id, updates) => get().updateProject((p) => ({
    ...p, pressureHotspots: p.pressureHotspots.map((h) => h.id === id ? { ...h, ...updates } : h),
  }), 'Update hotspot'),
  removePressureHotspot: (id) => get().updateProject((p) => ({
    ...p, pressureHotspots: p.pressureHotspots.filter((h) => h.id !== id),
  }), 'Delete hotspot'),

  // Entity helpers
  addEntity: (e) => get().updateProject((p) => ({ ...p, entityPlacements: [...p.entityPlacements, e] }), 'Add entity'),
  updateEntity: (entityId, updates) => get().updateProject((p) => ({
    ...p, entityPlacements: p.entityPlacements.map((e) => e.entityId === entityId ? { ...e, ...updates } : e),
  }), 'Update entity'),
  removeEntity: (entityId) => get().updateProject((p) => ({
    ...p, entityPlacements: p.entityPlacements.filter((e) => e.entityId !== entityId),
  }), 'Delete entity'),

  addItemPlacement: (i) => get().updateProject((p) => ({ ...p, itemPlacements: [...(p.itemPlacements ?? []), i] }), 'Add item'),
  updateItemPlacement: (itemId, updates) => get().updateProject((p) => ({
    ...p, itemPlacements: (p.itemPlacements ?? []).map((it) => it.itemId === itemId ? { ...it, ...updates } : it),
  }), 'Update item'),
  removeItemPlacement: (itemId) => get().updateProject((p) => ({
    ...p, itemPlacements: (p.itemPlacements ?? []).filter((it) => it.itemId !== itemId),
  }), 'Delete item'),

  // Landmark helpers
  addLandmark: (l) => get().updateProject((p) => ({ ...p, landmarks: [...p.landmarks, l] }), 'Add landmark'),
  updateLandmark: (id, updates) => get().updateProject((p) => ({
    ...p, landmarks: p.landmarks.map((l) => l.id === id ? { ...l, ...updates } : l),
  }), 'Update landmark'),
  removeLandmark: (id) => get().updateProject((p) => ({
    ...p, landmarks: p.landmarks.filter((l) => l.id !== id),
  }), 'Delete landmark'),

  // Spawn helpers
  addSpawnPoint: (s) => get().updateProject((p) => ({ ...p, spawnPoints: [...p.spawnPoints, s] }), 'Add spawn point'),
  updateSpawnPoint: (id, updates) => get().updateProject((p) => ({
    ...p, spawnPoints: p.spawnPoints.map((s) => s.id === id ? { ...s, ...updates } : s),
  }), 'Update spawn point'),
  removeSpawnPoint: (id) => get().updateProject((p) => ({
    ...p, spawnPoints: p.spawnPoints.filter((s) => s.id !== id),
  }), 'Delete spawn point'),
  setDefaultSpawnPoint: (id) => get().updateProject((p) => ({
    ...p, spawnPoints: p.spawnPoints.map((s) => ({ ...s, isDefault: s.id === id })),
  }), 'Set default spawn'),

  // Tile helpers — tilesets, layers, and placements. The `?? []` guards keep
  // these robust against projects saved before these arrays existed (the type
  // marks them required, but loadProject does not back-fill them).
  addTileset: (t) => get().updateProject((p) => ({ ...p, tilesets: [...(p.tilesets ?? []), t] }), 'Add tileset'),
  updateTileset: (id, updates) => get().updateProject((p) => ({
    ...p, tilesets: (p.tilesets ?? []).map((t) => t.id === id ? { ...t, ...updates } : t),
  }), 'Update tileset'),
  removeTileset: (id) => get().updateProject((p) => ({
    ...p, tilesets: (p.tilesets ?? []).filter((t) => t.id !== id),
  }), 'Delete tileset'),

  addTileLayer: (layer) => get().updateProject((p) => ({ ...p, tileLayers: [...(p.tileLayers ?? []), layer] }), 'Add tile layer'),
  updateTileLayer: (id, updates) => get().updateProject((p) => ({
    ...p, tileLayers: (p.tileLayers ?? []).map((l) => l.id === id ? { ...l, ...updates } : l),
  }), 'Update tile layer'),
  removeTileLayer: (id) => get().updateProject((p) => ({
    ...p, tileLayers: (p.tileLayers ?? []).filter((l) => l.id !== id),
  }), 'Delete tile layer'),

  // A layer holds at most one tile per (gridX,gridY): painting replaces any
  // existing placement at that cell, so dragging across a cell is idempotent
  // and painting over an existing tile overwrites it.
  addTilePlacement: (layerId, placement) => get().updateProject((p) => {
    const stamped = { ...placement, id: placement.id ?? nextId('tile') };
    return {
      ...p, tileLayers: (p.tileLayers ?? []).map((l) =>
        l.id === layerId
          ? { ...l, tiles: [...l.tiles.filter((t) => !(t.gridX === stamped.gridX && t.gridY === stamped.gridY)), stamped] }
          : l),
    };
  }, 'Paint tile'),
  removeTilePlacement: (layerId, gridX, gridY) => get().updateProject((p) => ({
    ...p, tileLayers: (p.tileLayers ?? []).map((l) =>
      l.id === layerId
        ? { ...l, tiles: l.tiles.filter((t) => !(t.gridX === gridX && t.gridY === gridY)) }
        : l),
  }), 'Erase tile'),
  applyTileEdits: (layerId, edits) => get().updateProject((p) => ({
    ...p, tileLayers: (p.tileLayers ?? []).map((l) => {
      if (l.id !== layerId) return l;
      // Drop every edited cell, then re-add only the painted ones. This makes a
      // stroke idempotent and lets paint + erase share one batch (one undo).
      const editedKeys = new Set(edits.map((e) => `${e.gridX},${e.gridY}`));
      const kept = l.tiles.filter((t) => !editedKeys.has(`${t.gridX},${t.gridY}`));
      const painted = edits
        .filter((e) => e.tileId != null)
        .map((e) => ({ id: nextId('tile'), tileId: e.tileId as string, gridX: e.gridX, gridY: e.gridY }));
      return { ...l, tiles: [...kept, ...painted] };
    }),
  }), edits.every((e) => e.tileId == null) ? 'Erase tiles' : 'Paint tiles'),

  // Prop helpers — definitions + placements. `?? []` guards keep these robust
  // against projects saved before these arrays existed.
  addProp: (p) => get().updateProject((pr) => ({ ...pr, props: [...(pr.props ?? []), p] }), 'Add prop'),
  updateProp: (id, updates) => get().updateProject((pr) => ({
    ...pr, props: (pr.props ?? []).map((p) => p.id === id ? { ...p, ...updates } : p),
  }), 'Update prop'),
  // Cascade: removing a definition also drops its placements (matches removeZone/
  // removeAsset referential cleanup — an orphan placement can't render at all).
  removeProp: (id) => get().updateProject((pr) => ({
    ...pr,
    props: (pr.props ?? []).filter((p) => p.id !== id),
    propPlacements: (pr.propPlacements ?? []).filter((pl) => pl.propId !== id),
  }), 'Delete prop'),
  addPropPlacement: (placement) => get().updateProject((pr) => ({
    ...pr, propPlacements: [...(pr.propPlacements ?? []), placement],
  }), 'Place prop'),
  updatePropPlacement: (id, updates) => get().updateProject((pr) => ({
    ...pr, propPlacements: (pr.propPlacements ?? []).map((pl) => pl.id === id ? { ...pl, ...updates } : pl),
  }), 'Update prop placement'),
  removePropPlacement: (id) => get().updateProject((pr) => ({
    ...pr, propPlacements: (pr.propPlacements ?? []).filter((pl) => pl.id !== id),
  }), 'Remove prop placement'),

  // Town economy helpers — market nodes + crafting stations (id-keyed, zone-attached).
  addMarketNode: (m) => get().updateProject((p) => ({ ...p, marketNodes: [...(p.marketNodes ?? []), m] }), 'Add market node'),
  updateMarketNode: (id, updates) => get().updateProject((p) => ({
    ...p, marketNodes: (p.marketNodes ?? []).map((m) => m.id === id ? { ...m, ...updates } : m),
  }), 'Update market node'),
  removeMarketNode: (id) => get().updateProject((p) => ({
    ...p, marketNodes: (p.marketNodes ?? []).filter((m) => m.id !== id),
  }), 'Delete market node'),
  addCraftingStation: (c) => get().updateProject((p) => ({ ...p, craftingStations: [...(p.craftingStations ?? []), c] }), 'Add crafting station'),
  updateCraftingStation: (id, updates) => get().updateProject((p) => ({
    ...p, craftingStations: (p.craftingStations ?? []).map((c) => c.id === id ? { ...c, ...updates } : c),
  }), 'Update crafting station'),
  removeCraftingStation: (id) => get().updateProject((p) => ({
    ...p, craftingStations: (p.craftingStations ?? []).filter((c) => c.id !== id),
  }), 'Delete crafting station'),

  // Town structures — buildings, hubs, strongholds.
  addBuilding: (b) => get().updateProject((p) => ({ ...p, buildings: [...(p.buildings ?? []), b] }), 'Add building'),
  updateBuilding: (id, updates) => get().updateProject((p) => ({
    ...p, buildings: (p.buildings ?? []).map((b) => b.id === id ? { ...b, ...updates } : b),
  }), 'Update building'),
  removeBuilding: (id) => get().updateProject((p) => ({
    ...p, buildings: (p.buildings ?? []).filter((b) => b.id !== id),
  }), 'Delete building'),
  addHub: (h) => get().updateProject((p) => ({ ...p, hubs: [...(p.hubs ?? []), h] }), 'Add hub'),
  updateHub: (id, updates) => get().updateProject((p) => ({
    ...p, hubs: (p.hubs ?? []).map((h) => h.id === id ? { ...h, ...updates } : h),
  }), 'Update hub'),
  removeHub: (id) => get().updateProject((p) => ({
    ...p, hubs: (p.hubs ?? []).filter((h) => h.id !== id),
  }), 'Delete hub'),
  addStronghold: (s) => get().updateProject((p) => ({ ...p, strongholds: [...(p.strongholds ?? []), s] }), 'Add stronghold'),
  updateStronghold: (id, updates) => get().updateProject((p) => ({
    ...p, strongholds: (p.strongholds ?? []).map((s) => s.id === id ? { ...s, ...updates } : s),
  }), 'Update stronghold'),
  removeStronghold: (id) => get().updateProject((p) => ({
    ...p, strongholds: (p.strongholds ?? []).filter((s) => s.id !== id),
  }), 'Delete stronghold'),

  // World modeling — vertical strata + inter-stratum links.
  addStratum: (s) => get().updateProject((p) => ({ ...p, strata: [...(p.strata ?? []), s] }), 'Add stratum'),
  updateStratum: (id, updates) => get().updateProject((p) => ({
    ...p, strata: (p.strata ?? []).map((s) => s.id === id ? { ...s, ...updates } : s),
  }), 'Update stratum'),
  removeStratum: (id) => get().updateProject((p) => ({
    ...p,
    strata: (p.strata ?? []).filter((s) => s.id !== id),
    // Cascade: drop links touching this stratum + clear stratumId on its zones.
    stratumLinks: (p.stratumLinks ?? []).filter((l) => l.fromStratumId !== id && l.toStratumId !== id),
    zones: p.zones.map((z) => z.stratumId === id ? { ...z, stratumId: undefined } : z),
  }), 'Delete stratum'),
  addStratumLink: (l) => get().updateProject((p) => ({ ...p, stratumLinks: [...(p.stratumLinks ?? []), l] }), 'Add stratum link'),
  updateStratumLink: (id, updates) => get().updateProject((p) => ({
    ...p, stratumLinks: (p.stratumLinks ?? []).map((l) => l.id === id ? { ...l, ...updates } : l),
  }), 'Update stratum link'),
  removeStratumLink: (id) => get().updateProject((p) => ({
    ...p, stratumLinks: (p.stratumLinks ?? []).filter((l) => l.id !== id),
  }), 'Delete stratum link'),
  setZoneStratum: (zoneId, stratumId) => get().updateProject((p) => ({
    ...p, zones: p.zones.map((z) => z.id === zoneId ? { ...z, stratumId } : z),
  }), stratumId ? 'Assign zone stratum' : 'Clear zone stratum'),

  // World modeling — typed hazard definitions.
  addHazardDefinition: (h) => get().updateProject((p) => ({ ...p, hazardDefinitions: [...(p.hazardDefinitions ?? []), h] }), 'Add hazard'),
  updateHazardDefinition: (id, updates) => get().updateProject((p) => ({
    ...p, hazardDefinitions: (p.hazardDefinitions ?? []).map((h) => h.id === id ? { ...h, ...updates } : h),
  }), 'Update hazard'),
  removeHazardDefinition: (id) => get().updateProject((p) => ({
    ...p,
    hazardDefinitions: (p.hazardDefinitions ?? []).filter((h) => h.id !== id),
    // Cascade: drop the removed hazard id from every zone's hazardRefs.
    zones: p.zones.map((z) => z.hazardRefs?.includes(id) ? { ...z, hazardRefs: z.hazardRefs.filter((r) => r !== id) } : z),
  }), 'Delete hazard'),
  setZoneHazardRefs: (zoneId, hazardRefs) => get().updateProject((p) => ({
    ...p, zones: p.zones.map((z) => z.id === zoneId ? { ...z, hazardRefs } : z),
  }), 'Update zone hazards'),
  setZoneEntryGate: (zoneId, gate) => get().updateProject((p) => ({
    ...p, zones: p.zones.map((z) => z.id === zoneId ? { ...z, entryGate: gate } : z),
  }), gate ? 'Set zone entry gate' : 'Clear zone entry gate'),

  // Batch helpers — single updateProject call for atomic undo
  moveSelected: (sel, dx, dy) => {
    const iSet = new Set(sel.items ?? []);
    const bSet = new Set(sel.buildings ?? []);
    const pSet = new Set(sel.props ?? []);
    const tSet = new Set(sel.tiles ?? []);
    const count = sel.zones.length + sel.entities.length + sel.landmarks.length + sel.spawns.length
      + iSet.size + bSet.size + pSet.size + tSet.size;
    if (count === 0) return;
    const label = `Move ${count} ${count === 1 ? 'object' : 'objects'}`;
    get().updateProject((p) => {
      const zSet = new Set(sel.zones);
      const eSet = new Set(sel.entities);
      const lSet = new Set(sel.landmarks);
      const sSet = new Set(sel.spawns);
      // Translate zones first conceptually; attached children use original
      // zone bounds (translateAttachedByZones reads p.zones before we replace).
      const attached = zSet.size > 0
        ? translateAttachedByZones(p, zSet, dx, dy, { entities: eSet, landmarks: lSet, spawns: sSet })
        : null;
      const movedZones = attached ? p.zones.filter((z) => zSet.has(z.id)) : [];
      const shiftItems = (list: typeof p.itemPlacements, skipZoneMoved: boolean) =>
        (list ?? []).map((it) => {
          if (!iSet.has(it.itemId) || it.gridX == null || it.gridY == null) return it;
          if (skipZoneMoved && zSet.has(it.zoneId)) return it;
          return { ...it, gridX: it.gridX + dx, gridY: it.gridY + dy };
        });
      const shiftBuildings = (list: typeof p.buildings, skipZoneMoved: boolean) =>
        (list ?? []).map((b) => {
          if (!bSet.has(b.id)) return b;
          if (skipZoneMoved && b.zoneId && zSet.has(b.zoneId)) return b;
          return { ...b, gridX: b.gridX + dx, gridY: b.gridY + dy };
        });
      const shiftTileLayers = () => (p.tileLayers ?? []).map((l, li) => {
        if (!attached && tSet.size === 0) return l;
        const attachedLayer = attached?.tileLayers?.[li];
        if (tSet.size === 0) return attachedLayer ?? l;
        const baseTiles = attachedLayer ? attachedLayer.tiles : l.tiles;
        return {
          ...l,
          tiles: l.tiles.map((origTile, ti) => {
            if (attached && movedZones.some((z) => zoneContainsCell(z, origTile.gridX, origTile.gridY))) {
              return baseTiles[ti] ?? origTile;
            }
            return tileMatchesSelection(l.id, origTile, tSet)
              ? { ...origTile, id: origTile.id ?? nextId('tile'), gridX: origTile.gridX + dx, gridY: origTile.gridY + dy }
              : (baseTiles[ti] ?? origTile);
          }),
        };
      });
      return {
        ...p,
        zones: p.zones.map((z) => zSet.has(z.id) ? { ...z, gridX: z.gridX + dx, gridY: z.gridY + dy } : z),
        entityPlacements: attached
          ? attached.entityPlacements
          : p.entityPlacements.map((e) => eSet.has(e.entityId) && e.gridX != null && e.gridY != null
            ? { ...e, gridX: e.gridX + dx, gridY: e.gridY + dy } : e),
        landmarks: attached
          ? attached.landmarks
          : p.landmarks.map((l) => lSet.has(l.id) ? { ...l, gridX: l.gridX + dx, gridY: l.gridY + dy } : l),
        spawnPoints: attached
          ? attached.spawnPoints
          : p.spawnPoints.map((s) => sSet.has(s.id) ? { ...s, gridX: s.gridX + dx, gridY: s.gridY + dy } : s),
        itemPlacements: attached ? shiftItems(attached.itemPlacements, true) : shiftItems(p.itemPlacements, false),
        buildings: attached ? shiftBuildings(attached.buildings, true) : shiftBuildings(p.buildings, false),
        propPlacements: attached
          ? attached.propPlacements
          : (p.propPlacements ?? []).map((pl) => pSet.has(pl.id)
            ? { ...pl, gridX: pl.gridX + dx, gridY: pl.gridY + dy }
            : pl),
        tileLayers: shiftTileLayers(),
      };
    }, label);
  },
  removeSelected: (sel) => {
    const iSet = new Set(sel.items ?? []);
    const mSet = new Set(sel.markets ?? []);
    const stSet = new Set(sel.stations ?? []);
    const bSet = new Set(sel.buildings ?? []);
    const hSet = new Set(sel.hubs ?? []);
    const shSet = new Set(sel.strongholds ?? []);
    const pSet = new Set(sel.props ?? []);
    const tSet = new Set(sel.tiles ?? []);
    const count = sel.zones.length + sel.entities.length + sel.landmarks.length + sel.spawns.length + sel.encounters.length
      + iSet.size + mSet.size + stSet.size + bSet.size + hSet.size + shSet.size + pSet.size + tSet.size;
    const label = `Delete ${count} ${count === 1 ? 'object' : 'objects'}`;
    get().updateProject((p) => removeSelectedFromProject(p, sel), label);
  },
  duplicateSelected: (sel) => {
    const { project } = get();
    const { project: newProject, newSelection } = doDuplicate(project, sel);
    if (newProject === project) return { zones: [], entities: [], landmarks: [], spawns: [], encounters: [] };
    const count = sel.zones.length + sel.entities.length + sel.landmarks.length + sel.spawns.length + sel.encounters.length;
    const label = `Duplicate ${count} ${count === 1 ? 'object' : 'objects'}`;
    get().updateProject(() => newProject, label);
    return newSelection;
  },
  pasteClipboard: (offset) => {
    const clipboard = useEditorStore.getState().getClipboard();
    if (!clipboard) return null;
    const copiedZoneIds = new Set(clipboard.zones.map((z) => z.id));
    const standaloneItems = (clipboard.itemPlacements ?? []).filter((i) => !copiedZoneIds.has(i.zoneId));
    const count = clipboard.zones.length + clipboard.entities.length + clipboard.landmarks.length
      + clipboard.spawns.length + clipboard.encounters.length + standaloneItems.length;
    if (count === 0) return null;
    const { project } = get();
    const { project: newProject, newSelection } = doPaste(clipboard, project, offset);
    const label = `Paste ${count} ${count === 1 ? 'object' : 'objects'}`;
    get().updateProject(() => newProject, label);
    return newSelection;
  },
  alignSelected: (sel, axis) => get().updateProject((p) => doAlign(p, sel, axis), `Align ${axis}`),
  distributeSelected: (sel, axis) => get().updateProject((p) => doDistribute(p, sel, axis), `Distribute ${axis}`),

  // Player template helpers
  setPlayerTemplate: (t) => get().updateProject((p) => ({ ...p, playerTemplate: t }), 'Set player template'),
  updatePlayerTemplate: (updates) => get().updateProject((p) => ({
    ...p, playerTemplate: p.playerTemplate ? { ...p.playerTemplate, ...updates } : undefined,
  }), 'Update player template'),

  // Build catalog helpers
  setBuildCatalog: (c) => get().updateProject((p) => ({ ...p, buildCatalog: c }), 'Set build catalog'),
  updateBuildCatalogConfig: (updates) => get().updateProject((p) => ({
    ...p, buildCatalog: { ...ensureBuildCatalog(p), ...updates },
  }), 'Update build catalog'),
  addArchetype: (a) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, archetypes: [...cat.archetypes, a] } };
  }, 'Add archetype'),
  updateArchetype: (id, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, archetypes: cat.archetypes.map((a) => a.id === id ? { ...a, ...updates } : a) } };
  }, 'Update archetype'),
  removeArchetype: (id) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, archetypes: cat.archetypes.filter((a) => a.id !== id) } };
  }, 'Delete archetype'),
  addBackground: (b) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, backgrounds: [...cat.backgrounds, b] } };
  }, 'Add background'),
  updateBackground: (id, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, backgrounds: cat.backgrounds.map((b) => b.id === id ? { ...b, ...updates } : b) } };
  }, 'Update background'),
  removeBackground: (id) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, backgrounds: cat.backgrounds.filter((b) => b.id !== id) } };
  }, 'Delete background'),
  addTrait: (t) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, traits: [...cat.traits, t] } };
  }, 'Add trait'),
  updateTrait: (id, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, traits: cat.traits.map((t) => t.id === id ? { ...t, ...updates } : t) } };
  }, 'Update trait'),
  removeTrait: (id) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, traits: cat.traits.filter((t) => t.id !== id) } };
  }, 'Delete trait'),
  addDiscipline: (d) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, disciplines: [...cat.disciplines, d] } };
  }, 'Add discipline'),
  updateDiscipline: (id, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, disciplines: cat.disciplines.map((d) => d.id === id ? { ...d, ...updates } : d) } };
  }, 'Update discipline'),
  removeDiscipline: (id) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, disciplines: cat.disciplines.filter((d) => d.id !== id) } };
  }, 'Delete discipline'),
  addCrossTitle: (ct) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, crossTitles: [...cat.crossTitles, ct] } };
  }, 'Add cross-title'),
  updateCrossTitle: (archetypeId, disciplineId, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return {
      ...p,
      buildCatalog: {
        ...cat,
        crossTitles: cat.crossTitles.map((ct) =>
          ct.archetypeId === archetypeId && ct.disciplineId === disciplineId ? { ...ct, ...updates } : ct),
      },
    };
  }, 'Update cross-title'),
  removeCrossTitle: (archetypeId, disciplineId) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, crossTitles: cat.crossTitles.filter((ct) => !(ct.archetypeId === archetypeId && ct.disciplineId === disciplineId)) } };
  }, 'Delete cross-title'),
  addEntanglement: (e) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, entanglements: [...cat.entanglements, e] } };
  }, 'Add entanglement'),
  updateEntanglement: (id, updates) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return {
      ...p,
      buildCatalog: {
        ...cat,
        entanglements: cat.entanglements.map((e) => e.id === id ? { ...e, ...updates } : e),
      },
    };
  }, 'Update entanglement'),
  removeEntanglement: (id) => get().updateProject((p) => {
    const cat = ensureBuildCatalog(p);
    return { ...p, buildCatalog: { ...cat, entanglements: cat.entanglements.filter((e) => e.id !== id) } };
  }, 'Delete entanglement'),

  // Progression tree helpers
  addProgressionTree: (t) => get().updateProject((p) => ({ ...p, progressionTrees: [...p.progressionTrees, t] }), 'Add progression tree'),
  updateProgressionTree: (id, updates) => get().updateProject((p) => ({
    ...p, progressionTrees: p.progressionTrees.map((t) => t.id === id ? { ...t, ...updates } : t),
  }), 'Update progression tree'),
  removeProgressionTree: (id) => get().updateProject((p) => ({
    ...p, progressionTrees: p.progressionTrees.filter((t) => t.id !== id),
  }), 'Delete progression tree'),
  addProgressionNode: (treeId, node) => get().updateProject((p) => ({
    ...p, progressionTrees: p.progressionTrees.map((t) =>
      t.id === treeId ? { ...t, nodes: [...t.nodes, node] } : t),
  }), 'Add progression node'),
  updateProgressionNode: (treeId, nodeId, updates) => get().updateProject((p) => ({
    ...p, progressionTrees: p.progressionTrees.map((t) =>
      t.id === treeId ? { ...t, nodes: t.nodes.map((n) => n.id === nodeId ? { ...n, ...updates } : n) } : t),
  }), 'Update progression node'),
  removeProgressionNode: (treeId, nodeId) => get().updateProject((p) => ({
    ...p, progressionTrees: p.progressionTrees.map((t) =>
      t.id === treeId ? { ...t, nodes: t.nodes.filter((n) => n.id !== nodeId) } : t),
  }), 'Delete progression node'),

  // Asset helpers
  addAsset: (a) => get().updateProject((p) => ({ ...p, assets: [...p.assets, a] }), 'Add asset'),
  updateAsset: (id, updates) => get().updateProject((p) => ({
    ...p, assets: p.assets.map((a) => a.id === id ? { ...a, ...updates } : a),
  }), 'Update asset'),
  removeAsset: (id) => get().updateProject((p) => ({
    ...p,
    assets: p.assets.filter((a) => a.id !== id),
    zones: p.zones.map((z) => ({
      ...z,
      backgroundId: z.backgroundId === id ? undefined : z.backgroundId,
      tilesetId: z.tilesetId === id ? undefined : z.tilesetId,
    })),
    entityPlacements: p.entityPlacements.map((e) => ({
      ...e,
      portraitId: e.portraitId === id ? undefined : e.portraitId,
      spriteId: e.spriteId === id ? undefined : e.spriteId,
    })),
    itemPlacements: (p.itemPlacements ?? []).map((i) => ({
      ...i,
      iconId: i.iconId === id ? undefined : i.iconId,
    })),
    landmarks: p.landmarks.map((l) => ({
      ...l,
      iconId: l.iconId === id ? undefined : l.iconId,
    })),
  }), 'Delete asset'),

  // Asset pack helpers
  addAssetPack: (pack) => get().updateProject((p) => ({ ...p, assetPacks: [...p.assetPacks, pack] }), 'Add asset pack'),
  updateAssetPack: (id, updates) => get().updateProject((p) => ({
    ...p, assetPacks: p.assetPacks.map((pk) => pk.id === id ? { ...pk, ...updates } : pk),
  }), 'Update asset pack'),
  removeAssetPack: (id) => get().updateProject((p) => ({
    ...p,
    assetPacks: p.assetPacks.filter((pk) => pk.id !== id),
    assets: p.assets.map((a) => a.packId === id ? { ...a, packId: undefined } : a),
  }), 'Delete asset pack'),

  // Dialogue helpers
  addDialogue: (d) => get().updateProject((p) => ({ ...p, dialogues: [...p.dialogues, d] }), 'Add dialogue'),
  updateDialogue: (id, updates) => get().updateProject((p) => ({
    ...p, dialogues: p.dialogues.map((d) => d.id === id ? { ...d, ...updates } : d),
  }), 'Update dialogue'),
  removeDialogue: (id) => get().updateProject((p) => ({
    ...p, dialogues: p.dialogues.filter((d) => d.id !== id),
  }), 'Delete dialogue'),
  addDialogueNode: (dialogueId, node) => get().updateProject((p) => ({
    ...p, dialogues: p.dialogues.map((d) =>
      d.id === dialogueId ? { ...d, nodes: { ...d.nodes, [node.id]: node } } : d),
  }), 'Add dialogue node'),
  updateDialogueNode: (dialogueId, nodeId, updates) => get().updateProject((p) => ({
    ...p, dialogues: p.dialogues.map((d) =>
      d.id === dialogueId ? { ...d, nodes: { ...d.nodes, [nodeId]: { ...d.nodes[nodeId], ...updates } } } : d),
  }), 'Update dialogue node'),
  removeDialogueNode: (dialogueId, nodeId) => get().updateProject((p) => ({
    ...p, dialogues: p.dialogues.map((d) => {
      if (d.id !== dialogueId) return d;
      const { [nodeId]: _, ...rest } = d.nodes;
      return { ...d, nodes: rest };
    }),
  }), 'Delete dialogue node'),

  // ── Preset apply helpers ──────────────────────────────────────

  applyRegionPreset: (districtId, preset, mode, undoLabel) => get().updateProject((p) => {
    const res = applyRegionPresetToProject(p, districtId, preset, mode);
    if (!res.applied) {
      console.warn(`applyRegionPreset: district "${districtId}" not found in project — preset was not applied.`);
    }
    return res.project;
  }, undoLabel ?? 'Apply region preset'),

  createEncounterFromPreset: (zoneId, preset, undoLabel) => {
    const id = nextId('enc');
    get().updateProject(
      (p) => createEncounterFromPresetInProject(p, zoneId, preset, id).project,
      undoLabel ?? 'Add encounter from preset',
    );
    return id;
  },

  // ── FT-008: Zone Merge ─────────────────────────────────────────
  mergeZones: (zoneIds, undoLabel) => {
    const { project } = get();
    const preview = mergeZonesInProject(project, zoneIds);
    if (!preview.mergedId) return null;

    get().updateProject(
      () => preview.project,
      undoLabel ?? `Merge ${zoneIds.length} zones`,
    );

    return preview.mergedId;
  },

  // ── FT-015: Bulk Entity Spawner ────────────────────────────────
  batchPlaceEntities: (config) => {
    const { project } = get();
    const zone = project.zones.find((z) => z.id === config.zoneId);
    if (!zone) return;

    const entities: EntityPlacement[] = [];
    for (let i = 0; i < config.count; i++) {
      let gx = zone.gridX;
      let gy = zone.gridY;

      if (config.pattern === 'grid') {
        const cols = Math.max(1, Math.floor(zone.gridWidth / Math.max(1, config.spacing)));
        const col = i % cols;
        const row = Math.floor(i / cols);
        gx = zone.gridX + col * config.spacing;
        gy = zone.gridY + row * config.spacing;
      } else if (config.pattern === 'random') {
        gx = zone.gridX + Math.floor(Math.random() * zone.gridWidth);
        gy = zone.gridY + Math.floor(Math.random() * zone.gridHeight);
      } else if (config.pattern === 'circle') {
        const cx = zone.gridX + zone.gridWidth / 2;
        const cy = zone.gridY + zone.gridHeight / 2;
        const radius = Math.min(zone.gridWidth, zone.gridHeight) / 2 - 1;
        const angle = (2 * Math.PI * i) / config.count;
        gx = Math.round(cx + radius * Math.cos(angle));
        gy = Math.round(cy + radius * Math.sin(angle));
      }

      entities.push({
        entityId: nextId('entity-batch'),
        name: `${config.role} ${i + 1}`,
        zoneId: config.zoneId,
        gridX: gx,
        gridY: gy,
        role: config.role as EntityPlacement['role'],
      });
    }

    get().updateProject((p) => ({
      ...p,
      entityPlacements: [...p.entityPlacements, ...entities],
    }), `Place ${config.count} entities`);
  },
}));
