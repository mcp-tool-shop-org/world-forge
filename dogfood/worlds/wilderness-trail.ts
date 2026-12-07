/**
 * wilderness-trail.ts — Multi-mode dogfood fixture for `mode: 'wilderness'` (`INF-FT-010`).
 *
 * Exercises:
 *   - `mode: 'wilderness'`, `tileSize: 48`
 *   - Multi-elevation valley / river crossing / windy ridge / high cliff zones
 *   - `skylineRef` + multi-depth `parallaxLayers` + `directionalLightYaw`/`Pitch` + `timeOfDay`
 *   - `'trail'` `ZoneConnection`s
 *   - Aquatic river crossing (`collisionType: 'water'`, `physicsMode: 'aquatic'`)
 *   - Weather-gated `HazardDefinition` (`weatherConditions`)
 *   - `landmarks` and AI-RPG-valid `encounterAnchors` (from `AI_RPG_ENCOUNTER_ANCHOR_TYPES`)
 */

import type { WorldProject } from '../../packages/schema/src/index.js';

export const wildernessTrailProject: WorldProject = {
  id: 'proof-wilderness-trail',
  name: 'Thornridge Ascent — Wilderness Trail Proof',
  description: 'A high-altitude frontier trail climbing from a pine valley across a glacial river ford to frost-swept cliffs.',
  version: '1.0.0',
  genre: 'fantasy',
  tones: ['atmospheric', 'gritty'],
  difficulty: 'intermediate',
  narratorTone: 'measured trail-guide cadence attuned to weather and terrain',
  author: 'mcp-tool-shop',
  license: 'MIT',
  category: 'wilderness',
  mode: 'wilderness',

  map: {
    id: 'wilderness-trail-map',
    name: 'Thornridge Range',
    description: 'Four-zone alpine ascent with aquatic crossing and weather hazards.',
    gridWidth: 40,
    gridHeight: 30,
    tileSize: 48,
  },

  zones: [
    {
      id: 'zone-pine-valley',
      name: 'Pine Needle Valley',
      description: 'Sheltered timberland at the base of Thornridge where trail beacons still stand.',
      tags: ['valley', 'forest', 'trailhead'],
      gridX: 0,
      gridY: 16,
      gridWidth: 10,
      gridHeight: 8,
      neighbors: ['zone-river-ford'],
      exits: [
        { targetZoneId: 'zone-river-ford', label: 'East trail to glacial river ford' },
      ],
      light: 8,
      noise: 3,
      hazards: [],
      interactables: [
        { name: 'trail-register', type: 'inspect', description: 'Weathered timber post recording past climbs.' },
      ],
      parentDistrictId: 'dist-lowlands',
      backgroundId: 'asset-valley-bg',
      skylineRef: 'asset-ridge-skyline',
      skyAtmosphereRef: 'asset-alpine-atmo',
      directionalLightYaw: 135,
      directionalLightPitch: -35,
      skyLightIntensity: 1.4,
      timeOfDay: 'dawn',
      elevation: 2,
      elevationRange: { floor: 0, ceiling: 12 },
      parallaxLayers: [
        { id: 'distant-peaks', depth: 120, assetRef: 'asset-distant-peaks', scrollFactor: 0.1 },
        { id: 'mist-gorge', depth: 60, assetRef: 'asset-mist-gorge', scrollFactor: 0.35 },
        { id: 'pine-canopy', depth: 20, assetRef: 'asset-pine-canopy', scrollFactor: 0.65 },
      ],
    },
    {
      id: 'zone-river-ford',
      name: 'Meltwater River Ford',
      description: 'Cold glacial current cutting across stepping boulders at the valley mouth.',
      tags: ['river', 'crossing', 'aquatic'],
      gridX: 11,
      gridY: 16,
      gridWidth: 8,
      gridHeight: 6,
      neighbors: ['zone-pine-valley', 'zone-windy-ridge'],
      exits: [
        { targetZoneId: 'zone-pine-valley', label: 'West bank to pine valley' },
        { targetZoneId: 'zone-windy-ridge', label: 'Switchback up to windy ridge' },
      ],
      light: 9,
      noise: 8,
      hazards: ['swift-current'],
      collisionType: 'water',
      physicsMode: 'aquatic',
      gravityOverride: 4.5,
      interactables: [
        { name: 'guide-rope', type: 'use', description: 'Hemp rope anchored to iron pitons across the ford.' },
      ],
      parentDistrictId: 'dist-lowlands',
      elevation: 0,
      directionalLightYaw: 138,
      directionalLightPitch: -38,
      timeOfDay: 'day',
      parallaxLayers: [
        { id: 'river-mist', depth: 80, assetRef: 'asset-mist-gorge', scrollFactor: 0.25 },
      ],
    },
    {
      id: 'zone-windy-ridge',
      name: 'Gale-Swept Ridge',
      description: 'Exposed granite saddle battered by freezing crosswinds during alpine storms.',
      tags: ['ridge', 'exposed', 'highland'],
      gridX: 12,
      gridY: 6,
      gridWidth: 10,
      gridHeight: 8,
      neighbors: ['zone-river-ford', 'zone-high-cliff'],
      exits: [
        { targetZoneId: 'zone-river-ford', label: 'Descend switchback to river ford' },
        { targetZoneId: 'zone-high-cliff', label: 'Scramble east up the cliff face' },
      ],
      light: 7,
      noise: 7,
      hazards: ['crosswind-frost'],
      hazardRefs: ['haz-gale-frost'],
      interactables: [
        { name: 'wind-shelter', type: 'enter' },
      ],
      parentDistrictId: 'dist-highlands',
      elevation: 18,
      elevationRange: { floor: 14, ceiling: 32 },
      directionalLightYaw: 145,
      directionalLightPitch: -42,
      skyLightIntensity: 1.3,
      timeOfDay: 'day',
    },
    {
      id: 'zone-high-cliff',
      name: 'Thornridge High Cliff',
      description: 'Sheer limestone overlook crowning the mountain pass above the timberline.',
      tags: ['cliff', 'summit', 'overlook'],
      gridX: 23,
      gridY: 2,
      gridWidth: 9,
      gridHeight: 8,
      neighbors: ['zone-windy-ridge'],
      exits: [
        { targetZoneId: 'zone-windy-ridge', label: 'Cliff descent to windy ridge' },
      ],
      light: 10,
      noise: 5,
      hazards: [],
      interactables: [
        { name: 'summit-spyglass', type: 'inspect' },
      ],
      parentDistrictId: 'dist-highlands',
      skylineRef: 'asset-ridge-skyline',
      elevation: 36,
      elevationRange: { floor: 30, ceiling: 55 },
      directionalLightYaw: 150,
      directionalLightPitch: -45,
      skyLightIntensity: 1.6,
      timeOfDay: 'dusk',
      parallaxLayers: [
        { id: 'summit-horizon', depth: 140, assetRef: 'asset-distant-peaks', scrollFactor: 0.08 },
        { id: 'cloud-deck', depth: 50, assetRef: 'asset-mist-gorge', scrollFactor: 0.4 },
      ],
    },
  ],

  connections: [
    { fromZoneId: 'zone-pine-valley', toZoneId: 'zone-river-ford', kind: 'trail', bidirectional: true, label: 'Valley Timber Trail' },
    { fromZoneId: 'zone-river-ford', toZoneId: 'zone-windy-ridge', kind: 'trail', bidirectional: true, label: 'Granite Switchback Trail' },
    { fromZoneId: 'zone-windy-ridge', toZoneId: 'zone-high-cliff', kind: 'trail', bidirectional: true, label: 'Summit Cliff Trail' },
  ],

  districts: [
    {
      id: 'dist-lowlands',
      name: 'Thornridge Lowlands',
      zoneIds: ['zone-pine-valley', 'zone-river-ford'],
      tags: ['valley', 'timberline'],
      controllingFaction: 'faction-trail-wardens',
      baseMetrics: { commerce: 35, morale: 65, safety: 60, stability: 60 },
      economyProfile: { supplyCategories: ['rations', 'rope', 'pelts'], scarcityDefaults: {} },
    },
    {
      id: 'dist-highlands',
      name: 'Frostcrest Highlands',
      zoneIds: ['zone-windy-ridge', 'zone-high-cliff'],
      tags: ['alpine', 'exposed'],
      controllingFaction: 'faction-crag-clans',
      baseMetrics: { commerce: 15, morale: 40, safety: 20, stability: 35 },
      economyProfile: { supplyCategories: ['furs', 'herbs'], scarcityDefaults: {} },
    },
  ],

  landmarks: [
    {
      id: 'lm-trail-waystone',
      name: 'Carved Trail Waystone',
      zoneId: 'zone-pine-valley',
      gridX: 4,
      gridY: 19,
      tags: ['landmark', 'navigation'],
      description: 'Moss-covered mile marker pointing toward the glacial ford.',
      interactionType: 'inspect',
    },
    {
      id: 'lm-summit-cairn',
      name: 'Watcher Cairn',
      zoneId: 'zone-high-cliff',
      gridX: 27,
      gridY: 5,
      tags: ['landmark', 'summit'],
      description: 'Stacked slate stones marking the crest of Thornridge Pass.',
      interactionType: 'use',
    },
  ],

  factionPresences: [
    { factionId: 'faction-trail-wardens', districtIds: ['dist-lowlands'], influence: 70, alertLevel: 15 },
    { factionId: 'faction-crag-clans', districtIds: ['dist-highlands'], influence: 60, alertLevel: 45 },
  ],

  pressureHotspots: [
    { id: 'ph-ridge-squall', zoneId: 'zone-windy-ridge', pressureType: 'blizzard-front', baseProbability: 0.5, tags: ['weather'] },
  ],

  dialogues: [
    {
      id: 'dlg-ranger',
      speakers: ['npc-ranger'],
      entryNodeId: 'warn',
      nodes: {
        warn: {
          id: 'warn',
          speaker: 'Warden Sol',
          text: 'The river ford is running high today, and gales are rising on the upper ridge.',
          choices: [
            { id: 'ch-gear', text: 'What gear keeps the frost off?', nextNodeId: 'gear-advice' },
            { id: 'ch-go', text: 'Thanks for the warning.', nextNodeId: 'farewell' },
          ],
        },
        'gear-advice': {
          id: 'gear-advice',
          speaker: 'Warden Sol',
          text: 'Check the pack mule cache for a fur cloak and climbing pitons before you cross.',
          nextNodeId: 'farewell',
        },
        farewell: {
          id: 'farewell',
          speaker: 'Warden Sol',
          text: 'Stay near the cairns if the clouds drop.',
        },
      },
    },
  ],

  entityPlacements: [
    {
      entityId: 'npc-ranger',
      name: 'Warden Sol',
      zoneId: 'zone-pine-valley',
      role: 'npc',
      gridX: 3,
      gridY: 19,
      dialogueId: 'dlg-ranger',
      stats: { vigor: 5, instinct: 7, will: 6 },
      resources: { hp: 35 },
      tags: ['warden', 'guide'],
      spriteId: 'asset-ranger-sprite',
    },
    {
      entityId: 'npc-muleteer',
      name: 'Bram the Muleteer',
      zoneId: 'zone-pine-valley',
      role: 'merchant',
      gridX: 6,
      gridY: 20,
      stats: { vigor: 6, instinct: 4, will: 5 },
      resources: { hp: 30, gold: 180 },
      tags: ['merchant', 'supplies'],
    },
    {
      entityId: 'mob-timber-wolf',
      name: 'Ridge Timber Wolf',
      zoneId: 'zone-windy-ridge',
      role: 'enemy',
      gridX: 16,
      gridY: 10,
      stats: { vigor: 4, instinct: 8, will: 3 },
      resources: { hp: 20 },
      tags: ['wildlife', 'pack'],
    },
    {
      entityId: 'mob-crag-wyvern',
      name: 'Frostcrest Wyvern',
      zoneId: 'zone-high-cliff',
      role: 'boss',
      gridX: 28,
      gridY: 6,
      stats: { vigor: 9, instinct: 7, will: 6 },
      resources: { hp: 65 },
      tags: ['apex', 'alpine'],
    },
  ],

  itemPlacements: [
    {
      itemId: 'item-climbing-piton',
      name: 'Iron Climbing Piton',
      description: 'Forged anchor spike for securing cliff ropes.',
      zoneId: 'zone-pine-valley',
      gridX: 5,
      gridY: 18,
      hidden: false,
      slot: 'tool',
      rarity: 'common',
      grantedVerbs: ['anchor-rope'],
    },
    {
      itemId: 'item-fur-cloak',
      name: 'Wolf-Lined Ridge Cloak',
      description: 'Heavy weatherproof cloak stitched for high-pass gales.',
      zoneId: 'zone-river-ford',
      gridX: 13,
      gridY: 18,
      hidden: false,
      slot: 'armor',
      rarity: 'uncommon',
      grantedTags: ['cold-gear'],
    },
    {
      itemId: 'item-trail-jerky',
      name: 'Smoked Trail Rations',
      description: 'Calorie-dense travel provisions.',
      zoneId: 'zone-windy-ridge',
      gridX: 14,
      gridY: 9,
      hidden: false,
      slot: 'consumable',
      rarity: 'common',
      resourceModifiers: { hp: 8 },
    },
  ],

  encounterAnchors: [
    {
      id: 'enc-valley-patrol',
      zoneId: 'zone-pine-valley',
      encounterType: 'patrol',
      enemyIds: ['mob-timber-wolf'],
      probability: 0.45,
      cooldownTurns: 3,
      tags: ['wildlife', 'valley'],
    },
    {
      id: 'enc-ridge-ambush',
      zoneId: 'zone-windy-ridge',
      encounterType: 'ambush',
      enemyIds: ['mob-timber-wolf', 'mob-crag-wyvern'],
      probability: 0.6,
      cooldownTurns: 4,
      tags: ['alpine', 'hazard'],
    },
  ],

  spawnPoints: [
    { id: 'sp-trailhead', zoneId: 'zone-pine-valley', gridX: 2, gridY: 20, isDefault: true },
    { id: 'sp-ridge-camp', zoneId: 'zone-windy-ridge', gridX: 15, gridY: 11, isDefault: false },
  ],

  hazardDefinitions: [
    {
      id: 'haz-gale-frost',
      name: 'Ridge Gale & Frostbite',
      effects: [
        { kind: 'damage', amount: 3, tickOn: 'turn-end' },
        { kind: 'status', statusId: 'chilled', chance: 0.6, stacking: 'refresh' },
      ],
      trigger: 'per-turn',
      moveCostDelta: 1,
      passable: 'yes',
      blocksVision: false,
      weatherConditions: ['blizzard', 'high-wind'],
      immuneTags: ['cold-gear'],
      tags: ['weather', 'cold', 'alpine'],
    },
  ],

  progressionTrees: [],
  craftingStations: [],
  marketNodes: [],

  tilesets: [
    {
      id: 'ts-wilderness',
      name: 'Thornridge Terrain Tiles',
      tileWidth: 48,
      tileHeight: 48,
      tiles: [
        { id: 'wt-grass', tilesetId: 'ts-wilderness', row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 },
        { id: 'wt-water', tilesetId: 'ts-wilderness', row: 0, col: 1, tags: ['water'], walkable: true, opacity: 0.9 },
        { id: 'wt-cliff', tilesetId: 'ts-wilderness', row: 0, col: 2, tags: ['wall'], walkable: false, opacity: 1 },
      ],
    },
  ],

  tileLayers: [
    {
      id: 'tl-trail-surface',
      name: 'Trail Surface',
      zIndex: 0,
      tiles: [
        { tileId: 'wt-grass', gridX: 2, gridY: 19 },
        { tileId: 'wt-grass', gridX: 3, gridY: 19 },
        { tileId: 'wt-water', gridX: 12, gridY: 18 },
        { tileId: 'wt-water', gridX: 13, gridY: 18 },
        { tileId: 'wt-cliff', gridX: 24, gridY: 4 },
      ],
    },
  ],

  props: [
    { id: 'prop-pine-tree', name: 'Alpine Pine', width: 1, height: 1, tags: ['tree', 'flora'], walkable: false, interactable: false },
    { id: 'prop-boulder', name: 'Granite Boulder', width: 1, height: 1, tags: ['rock'], walkable: false, interactable: false },
  ],

  propPlacements: [
    { id: 'pp-pine-1', propId: 'prop-pine-tree', gridX: 1, gridY: 17, zoneId: 'zone-pine-valley' },
    { id: 'pp-pine-2', propId: 'prop-pine-tree', gridX: 7, gridY: 17, zoneId: 'zone-pine-valley' },
    { id: 'pp-boulder-1', propId: 'prop-boulder', gridX: 14, gridY: 17, zoneId: 'zone-river-ford' },
  ],

  ambientLayers: [],

  assets: [
    { id: 'asset-valley-bg', kind: 'background', label: 'Pine Valley Trail Backdrop', path: 'assets/backgrounds/pine-valley.png', tags: ['forest', 'dawn'] },
    { id: 'asset-ridge-skyline', kind: 'background', label: 'Thornridge Alpine Skyline', path: 'assets/backgrounds/ridge-skyline.png', tags: ['alpine', 'skyline'] },
    { id: 'asset-alpine-atmo', kind: 'background', label: 'Alpine Morning Sky Dome', path: 'assets/backgrounds/alpine-atmo.png', tags: ['atmosphere', 'dawn'] },
    { id: 'asset-distant-peaks', kind: 'background', label: 'Distant Snow Peaks Layer', path: 'assets/backgrounds/distant-peaks.png', tags: ['parallax', 'mountains'] },
    { id: 'asset-mist-gorge', kind: 'background', label: 'Gorge Morning Mist Layer', path: 'assets/backgrounds/mist-gorge.png', tags: ['parallax', 'mist'] },
    { id: 'asset-pine-canopy', kind: 'background', label: 'Foreground Pine Canopy', path: 'assets/backgrounds/pine-canopy.png', tags: ['parallax', 'trees'] },
    { id: 'asset-ranger-sprite', kind: 'sprite', label: 'Trail Warden Sol Sprite', path: 'assets/sprites/warden-sol.png', tags: ['warden', 'npc'] },
  ],

  assetPacks: [],
};
