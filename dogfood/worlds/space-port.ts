/**
 * space-port.ts — Multi-mode dogfood fixture for `mode: 'space'` (`INF-FT-010`).
 *
 * Exercises:
 *   - `mode: 'space'`, `genre: 'sci-fi'`, `tileSize: 64`
 *   - Station-tagged docking hub (`physicsMode: 'normal'`)
 *   - Zero-G EVA gantry (`physicsMode: 'zero-g'`, `gravityDirection: 'none'`, `gravityOverride: 0`, `elevation` + `elevationRange`)
 *   - Orbital ring + lower deck vertical strata with `stratumLinks` and elevator/warp `TransitionEntity`s
 *   - `'docking'` and `'warp'` `ZoneConnection`s
 *   - `skylineRef` + `parallaxLayers` + `skyAtmosphereRef`
 *   - Typed vacuum/radiation `HazardDefinition`s + gated airlock (`entryGate`)
 *   - Repeated prop placements (for `Props.InstancingHints`) + 64-tile zone floor (for `Tiles.HismClusters` & `Tiles.InstancingHints`)
 */

import type { WorldProject } from '../../packages/schema/src/index.js';

const dockingDeckTiles = Array.from({ length: 64 }, (_, idx) => {
  const gridX = idx % 8;
  const gridY = Math.floor(idx / 8);
  const isPerimeter = gridX === 0 || gridY === 0 || gridX === 7 || gridY === 7;
  return {
    tileId: isPerimeter ? 'st-bulkhead' : 'st-deck',
    gridX,
    gridY,
  };
});

export const spacePortProject: WorldProject = {
  id: 'proof-space-port',
  name: 'Kepler Relay — Space Port Proof',
  description: 'An orbital docking ring suspended above a sealed reactor deck with zero-G EVA gantries and warp lanes.',
  version: '1.0.0',
  genre: 'sci-fi',
  tones: ['tense', 'atmospheric'],
  difficulty: 'intermediate',
  narratorTone: 'crisp telemetry log with dry orbital-crew candor',
  author: 'mcp-tool-shop',
  license: 'MIT',
  category: 'sci-fi',
  mode: 'space',

  map: {
    id: 'space-port-map',
    name: 'Kepler Relay Orbital Sector',
    description: 'Orbital station hub, EVA gantry, lower cargo/reactor deck, and warp beacon.',
    gridWidth: 40,
    gridHeight: 30,
    tileSize: 64,
  },

  zones: [
    {
      id: 'zone-docking-hub',
      name: 'Kepler Docking Hub',
      description: 'Pressurized central concourse where freighters clamp onto rotating berths.',
      tags: ['station', 'docking', 'safe'],
      gridX: 0,
      gridY: 0,
      gridWidth: 10,
      gridHeight: 10,
      neighbors: ['zone-eva-gantry', 'zone-cargo-deck'],
      exits: [
        { targetZoneId: 'zone-eva-gantry', label: 'EVA airlock to outer gantry' },
        { targetZoneId: 'zone-cargo-deck', label: 'Lift down to lower reactor deck' },
      ],
      light: 8,
      noise: 5,
      hazards: [],
      interactables: [
        { name: 'berth-console', type: 'use', description: 'Tracks inbound freighter telemetry.' },
        { name: 'station-manifest', type: 'inspect', description: 'Crew roster and docking bay status.' },
      ],
      parentDistrictId: 'dist-station-core',
      backgroundId: 'asset-docking-bg',
      skylineRef: 'asset-nebula-skyline',
      skyAtmosphereRef: 'asset-station-atmo',
      directionalLightYaw: 115,
      directionalLightPitch: -25,
      skyLightIntensity: 1.2,
      timeOfDay: 'night',
      physicsMode: 'normal',
      elevation: 0,
      elevationRange: { floor: 0, ceiling: 12 },
      stratumId: 'orbital-ring',
      parallaxLayers: [
        { id: 'nebula-far', depth: 100, assetRef: 'asset-nebula-skyline', scrollFactor: 0.1 },
        { id: 'ring-truss-mid', depth: 40, assetRef: 'asset-orbital-truss', scrollFactor: 0.45 },
      ],
    },
    {
      id: 'zone-eva-gantry',
      name: 'Zero-G EVA Gantry',
      description: 'Unpressurized magnetic catwalk spanning the outer ring toward the jump pylon.',
      tags: ['eva', 'exterior', 'zero-g'],
      gridX: 12,
      gridY: 0,
      gridWidth: 10,
      gridHeight: 8,
      neighbors: ['zone-docking-hub', 'zone-warp-sector'],
      exits: [
        { targetZoneId: 'zone-docking-hub', label: 'Cycle airlock back to hub' },
        { targetZoneId: 'zone-warp-sector', label: 'Launch tether to warp pylon' },
      ],
      light: 4,
      noise: 1,
      hazards: ['micro-meteorites'],
      hazardRefs: ['haz-vacuum-leak'],
      interactables: [
        { name: 'mag-tether-winch', type: 'use' },
      ],
      parentDistrictId: 'dist-outer-gantry',
      skylineRef: 'asset-nebula-skyline',
      physicsMode: 'zero-g',
      gravityDirection: 'none',
      gravityOverride: 0,
      elevation: 15,
      elevationRange: { floor: 12, ceiling: 28 },
      stratumId: 'orbital-ring',
      parallaxLayers: [
        { id: 'eva-deep-starfield', depth: 120, assetRef: 'asset-nebula-skyline', scrollFactor: 0.05 },
      ],
    },
    {
      id: 'zone-cargo-deck',
      name: 'Lower Cargo & Reactor Deck',
      description: 'Shielded lower deck housing coolant manifolds and sealed freight containers.',
      tags: ['station', 'lower-deck', 'restricted'],
      gridX: 0,
      gridY: 12,
      gridWidth: 10,
      gridHeight: 8,
      neighbors: ['zone-docking-hub'],
      exits: [
        { targetZoneId: 'zone-docking-hub', label: 'Cargo lift to docking hub' },
      ],
      light: 3,
      noise: 6,
      hazards: ['coolant-leak'],
      hazardRefs: ['haz-radiation'],
      collisionType: 'hazard',
      interactables: [
        { name: 'coolant-valve', type: 'use' },
      ],
      parentDistrictId: 'dist-station-core',
      physicsMode: 'normal',
      elevation: -8,
      elevationRange: { floor: -12, ceiling: -2 },
      stratumId: 'lower-deck',
      entryGate: {
        mode: 'hard',
        conditions: ['item:item-eva-pass', 'party-level:>=2'],
        reason: 'Sealed airlock bulkheads require an EVA clearance pass and level 2 crew.',
      },
    },
    {
      id: 'zone-warp-sector',
      name: 'Kepler Warp Beacon',
      description: 'Free-floating subspace relay buoy orbiting beyond the outer docking ring.',
      tags: ['orbital', 'warp', 'beacon'],
      gridX: 24,
      gridY: 2,
      gridWidth: 8,
      gridHeight: 8,
      neighbors: ['zone-eva-gantry'],
      exits: [
        { targetZoneId: 'zone-eva-gantry', label: 'Return tether to EVA gantry' },
      ],
      light: 6,
      noise: 2,
      hazards: [],
      interactables: [
        { name: 'subspace-transponder', type: 'inspect' },
      ],
      parentDistrictId: 'dist-outer-gantry',
      skylineRef: 'asset-nebula-skyline',
      physicsMode: 'zero-g',
      gravityDirection: 'none',
      gravityOverride: 0,
      elevation: 4,
      elevationRange: { floor: 0, ceiling: 20 },
      stratumId: 'orbital-ring',
      parallaxLayers: [
        { id: 'warp-horizon', depth: 90, assetRef: 'asset-nebula-skyline', scrollFactor: 0.15 },
      ],
    },
  ],

  connections: [
    { fromZoneId: 'zone-docking-hub', toZoneId: 'zone-eva-gantry', kind: 'docking', bidirectional: true, label: 'EVA Airlock' },
    { fromZoneId: 'zone-eva-gantry', toZoneId: 'zone-warp-sector', kind: 'warp', bidirectional: true, label: 'Subspace Jump Tether' },
    { fromZoneId: 'zone-docking-hub', toZoneId: 'zone-cargo-deck', kind: 'stairs', bidirectional: true, label: 'Deck Lift Shaft' },
  ],

  districts: [
    {
      id: 'dist-station-core',
      name: 'Kepler Core Ring',
      zoneIds: ['zone-docking-hub', 'zone-cargo-deck'],
      tags: ['station', 'pressurized'],
      controllingFaction: 'faction-kepler-authority',
      baseMetrics: { commerce: 75, morale: 60, safety: 65, stability: 70 },
      economyProfile: { supplyCategories: ['fuel', 'rations', 'parts'], scarcityDefaults: {} },
    },
    {
      id: 'dist-outer-gantry',
      name: 'Outer Orbital Array',
      zoneIds: ['zone-eva-gantry', 'zone-warp-sector'],
      tags: ['zero-g', 'frontier'],
      controllingFaction: 'faction-salvagers',
      baseMetrics: { commerce: 35, morale: 45, safety: 25, stability: 40 },
      economyProfile: { supplyCategories: ['salvage', 'cells'], scarcityDefaults: {} },
    },
  ],

  landmarks: [
    {
      id: 'lm-docking-beacon',
      name: 'Central Docking Pylon',
      zoneId: 'zone-docking-hub',
      gridX: 4,
      gridY: 4,
      tags: ['navigation', 'station'],
      description: 'Rotating optical beacon guiding inbound ore haulers.',
      interactionType: 'inspect',
    },
  ],

  factionPresences: [
    { factionId: 'faction-kepler-authority', districtIds: ['dist-station-core'], influence: 80, alertLevel: 15 },
    { factionId: 'faction-salvagers', districtIds: ['dist-outer-gantry'], influence: 55, alertLevel: 40 },
  ],

  pressureHotspots: [
    { id: 'ph-gantry-breach', zoneId: 'zone-eva-gantry', pressureType: 'hull-breach', baseProbability: 0.45, tags: ['vacuum'] },
  ],

  dialogues: [
    {
      id: 'dlg-dockmaster',
      speakers: ['npc-dockmaster'],
      entryNodeId: 'briefing',
      nodes: {
        briefing: {
          id: 'briefing',
          speaker: 'Dockmaster Kess',
          text: 'Bay 4 is clear, but the reactor lift is locked behind EVA clearance.',
          choices: [
            { id: 'ch-pass', text: 'Where do I get an EVA pass?', nextNodeId: 'pass-info' },
            { id: 'ch-leave', text: 'Understood.', nextNodeId: 'signoff' },
          ],
        },
        'pass-info': {
          id: 'pass-info',
          speaker: 'Dockmaster Kess',
          text: 'Check the logistics locker near the berth before stepping onto the gantry.',
          nextNodeId: 'signoff',
        },
        signoff: {
          id: 'signoff',
          speaker: 'Dockmaster Kess',
          text: 'Keep your mag-boots charged out there.',
        },
      },
    },
  ],

  entityPlacements: [
    {
      entityId: 'npc-dockmaster',
      name: 'Dockmaster Kess',
      zoneId: 'zone-docking-hub',
      role: 'merchant',
      gridX: 3,
      gridY: 3,
      dialogueId: 'dlg-dockmaster',
      stats: { vigor: 3, instinct: 5, will: 6 },
      resources: { hp: 30, credits: 500 },
      tags: ['station-crew', 'merchant'],
      ai: { profileId: 'stationary', goals: ['manage-berths'] },
    },
    {
      entityId: 'npc-eva-tech',
      name: 'Technician Varn',
      zoneId: 'zone-docking-hub',
      role: 'npc',
      gridX: 6,
      gridY: 4,
      stats: { vigor: 4, instinct: 6, will: 4 },
      resources: { hp: 25 },
      tags: ['engineer'],
      spriteId: 'asset-eva-sprite',
    },
    {
      entityId: 'mob-salvage-drone',
      name: 'Rogue Salvage Drone',
      zoneId: 'zone-eva-gantry',
      role: 'enemy',
      gridX: 16,
      gridY: 4,
      stats: { vigor: 5, instinct: 7, will: 2 },
      resources: { hp: 22 },
      tags: ['drone', 'zero-g'],
      factionId: 'faction-salvagers',
    },
    {
      entityId: 'mob-reactor-mite',
      name: 'Coolant Mite',
      zoneId: 'zone-cargo-deck',
      role: 'enemy',
      gridX: 4,
      gridY: 15,
      stats: { vigor: 4, instinct: 5, will: 3 },
      resources: { hp: 18 },
      tags: ['vermin', 'radiation'],
    },
  ],

  itemPlacements: [
    {
      itemId: 'item-eva-pass',
      name: 'EVA Clearance Pass',
      description: 'Encrypted magnetic transponder unlocking lower reactor decks.',
      zoneId: 'zone-docking-hub',
      gridX: 2,
      gridY: 2,
      hidden: false,
      slot: 'tool',
      rarity: 'uncommon',
      grantedVerbs: ['unlock-airlock'],
    },
    {
      itemId: 'item-plasma-cutter',
      name: 'Industrial Plasma Cutter',
      description: 'Short-range welding arc repurposed for hull salvage.',
      zoneId: 'zone-eva-gantry',
      gridX: 15,
      gridY: 2,
      hidden: false,
      slot: 'weapon',
      rarity: 'common',
      statModifiers: { vigor: 2 },
      grantedVerbs: ['weld'],
    },
    {
      itemId: 'item-rad-stabilizer',
      name: 'Chelator Injector',
      description: 'Single-dose anti-radiation stabilizer.',
      zoneId: 'zone-cargo-deck',
      gridX: 3,
      gridY: 14,
      hidden: false,
      slot: 'consumable',
      rarity: 'common',
      resourceModifiers: { hp: 12 },
    },
  ],

  encounterAnchors: [
    {
      id: 'enc-gantry-patrol',
      zoneId: 'zone-eva-gantry',
      encounterType: 'patrol',
      enemyIds: ['mob-salvage-drone'],
      probability: 0.55,
      cooldownTurns: 4,
      tags: ['drone', 'eva'],
    },
  ],

  spawnPoints: [
    { id: 'sp-docking-hub', zoneId: 'zone-docking-hub', gridX: 4, gridY: 5, isDefault: true },
    { id: 'sp-eva-gantry', zoneId: 'zone-eva-gantry', gridX: 13, gridY: 3, isDefault: false },
  ],

  transitions: [
    {
      id: 'tr-cargo-elevator',
      zoneId: 'zone-docking-hub',
      targetZoneId: 'zone-cargo-deck',
      type: 'elevator',
      gridX: 5,
      gridY: 8,
      label: 'Orbital Ring -> Lower Deck Lift',
      animation: 'lift_descend',
      durationSeconds: 2.0,
      tags: ['vertical', 'pressurized'],
    },
    {
      id: 'tr-warp-beacon',
      zoneId: 'zone-eva-gantry',
      targetZoneId: 'zone-warp-sector',
      type: 'warp',
      gridX: 20,
      gridY: 4,
      label: 'Jump Tether -> Warp Beacon',
      animation: 'warp_flash',
      durationSeconds: 0.8,
      tags: ['subspace'],
    },
  ],

  strata: [
    { id: 'orbital-ring', name: 'Orbital Ring', order: 1, zRange: { floor: 0, ceiling: 30 }, visibleStrata: ['lower-deck'], tags: ['orbital'] },
    { id: 'lower-deck', name: 'Lower Reactor Deck', order: -1, zRange: { floor: -15, ceiling: 0 }, tags: ['interior'] },
  ],

  stratumLinks: [
    {
      id: 'slink-ring-to-deck',
      fromStratumId: 'orbital-ring',
      toStratumId: 'lower-deck',
      fromZoneId: 'zone-docking-hub',
      toZoneId: 'zone-cargo-deck',
      bidirectional: true,
      linkType: 'elevator',
    },
  ],

  hazardDefinitions: [
    {
      id: 'haz-vacuum-leak',
      name: 'Hard Vacuum Breach',
      effects: [{ kind: 'damage', amount: 6, tickOn: 'turn-end' }],
      trigger: 'per-turn',
      moveCostDelta: 1,
      passable: 'yes',
      blocksVision: false,
      immuneTags: ['eva-suit'],
      tags: ['vacuum', 'space'],
    },
    {
      id: 'haz-radiation',
      name: 'Reactor Coolant Radiation',
      effects: [{ kind: 'status', statusId: 'irradiated', chance: 0.75, stacking: 'refresh' }],
      trigger: 'on-enter',
      moveCostDelta: 1,
      passable: 'yes',
      blocksVision: true,
      immuneTags: ['rad-shield'],
      tags: ['radiation'],
    },
  ],

  progressionTrees: [],
  craftingStations: [],
  marketNodes: [],

  tilesets: [
    {
      id: 'ts-station',
      name: 'Kepler Station Plating',
      tileWidth: 64,
      tileHeight: 64,
      tiles: [
        { id: 'st-deck', tilesetId: 'ts-station', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 },
        { id: 'st-bulkhead', tilesetId: 'ts-station', row: 0, col: 1, tags: ['wall'], walkable: false, opacity: 1 },
      ],
    },
  ],

  tileLayers: [
    {
      id: 'tl-station-deck',
      name: 'Station Decking',
      zIndex: 0,
      tiles: dockingDeckTiles,
    },
  ],

  props: [
    { id: 'prop-cargo-pod', name: 'Orbital Cargo Pod', width: 1, height: 1, tags: ['storage', 'metal'], walkable: false, interactable: true },
    { id: 'prop-beacon-pylon', name: 'Nav Beacon Pylon', width: 1, height: 1, tags: ['light', 'nav'], walkable: false, interactable: false },
    { id: 'prop-floor-grate', name: 'Maintenance Grate', width: 1, height: 1, tags: ['decor'], walkable: true, interactable: false },
  ],

  propPlacements: [
    { id: 'pp-pod-1', propId: 'prop-cargo-pod', gridX: 1, gridY: 2, zoneId: 'zone-docking-hub' },
    { id: 'pp-pod-2', propId: 'prop-cargo-pod', gridX: 2, gridY: 2, zoneId: 'zone-docking-hub' },
    { id: 'pp-pod-3', propId: 'prop-cargo-pod', gridX: 3, gridY: 2, zoneId: 'zone-docking-hub' },
    { id: 'pp-pod-4', propId: 'prop-cargo-pod', gridX: 4, gridY: 2, zoneId: 'zone-docking-hub' },
    { id: 'pp-pylon-1', propId: 'prop-beacon-pylon', gridX: 13, gridY: 1, zoneId: 'zone-eva-gantry' },
    { id: 'pp-pylon-2', propId: 'prop-beacon-pylon', gridX: 16, gridY: 1, zoneId: 'zone-eva-gantry' },
    { id: 'pp-pylon-3', propId: 'prop-beacon-pylon', gridX: 19, gridY: 1, zoneId: 'zone-eva-gantry' },
    { id: 'pp-grate-1', propId: 'prop-floor-grate', gridX: 3, gridY: 15, zoneId: 'zone-cargo-deck' },
  ],

  ambientLayers: [],

  assets: [
    { id: 'asset-docking-bg', kind: 'background', label: 'Kepler Docking Bay Interior', path: 'assets/backgrounds/kepler-docking.png', tags: ['station', 'sci-fi'] },
    { id: 'asset-nebula-skyline', kind: 'background', label: 'Orbital Nebula Horizon', path: 'assets/backgrounds/nebula-skyline.png', tags: ['space', 'skyline'] },
    { id: 'asset-station-atmo', kind: 'background', label: 'Kepler Orbital Starfield Dome', path: 'assets/backgrounds/station-atmosphere.png', tags: ['space', 'atmosphere'] },
    { id: 'asset-orbital-truss', kind: 'background', label: 'Rotating Docking Truss', path: 'assets/backgrounds/orbital-truss.png', tags: ['parallax', 'station'] },
    { id: 'asset-eva-sprite', kind: 'sprite', label: 'EVA Deck Technician', path: 'assets/sprites/eva-tech.png', tags: ['crew', 'eva'] },
  ],

  assetPacks: [],
};
