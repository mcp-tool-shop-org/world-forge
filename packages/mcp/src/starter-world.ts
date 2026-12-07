// starter-world.ts — pure in-memory schema-valid starter WorldProject builder

import {
  createEmptyProject,
  isValidGenre,
  MODE_GRID_DEFAULTS,
  SCHEMA_VERSION,
  type AuthoringMode,
  type ConnectionKind,
  type FlavorGenre,
  type WorldProject,
} from '@world-forge/schema';

export const STARTER_MODE_INPUTS = [
  'dungeon',
  'overworld',
  'world',
  'space',
  'wilderness',
  'ocean',
  'district',
  'interior',
] as const;

export type StarterModeInput = (typeof STARTER_MODE_INPUTS)[number];

export interface CreateStarterWorldOptions {
  mode: StarterModeInput;
  id?: string;
  name?: string;
  genre?: string;
}

interface ModePreset {
  defaultName: string;
  defaultGenre: FlavorGenre;
  description: string;
  narratorTone: string;
  connectionKind: ConnectionKind;
  connectionLabel: string;
  districtId: string;
  districtName: string;
  factionId: string;
  zone1: { id: string; name: string; description: string; tags: string[]; light: number; noise: number; elevation: number };
  zone2: { id: string; name: string; description: string; tags: string[]; light: number; noise: number; elevation: number };
  landmark: { id: string; name: string; description: string };
  npc: { id: string; name: string; greeting: string; reply: string };
  enemy: { id: string; name: string };
  item: { id: string; name: string };
}

const MODE_PRESETS: Record<AuthoringMode, ModePreset> = {
  dungeon: {
    defaultName: 'Starter Dungeon',
    defaultGenre: 'fantasy',
    description: 'A two-chamber stone crypt connected by an iron door.',
    narratorTone: 'Cold drafts whisper down carved masonry.',
    connectionKind: 'door',
    connectionLabel: 'iron door',
    districtId: 'district-crypt',
    districtName: 'Upper Crypt',
    factionId: 'wardens',
    zone1: {
      id: 'zone-vestibule',
      name: 'Torchlit Vestibule',
      description: 'An entry chamber lit by sputtering wall sconces.',
      tags: ['indoor', 'safe'],
      light: 6,
      noise: 2,
      elevation: 0,
    },
    zone2: {
      id: 'zone-sanctum',
      name: 'Sunken Sanctum',
      description: 'A shadowed hall patrolled by ancient guardians.',
      tags: ['indoor', 'dark'],
      light: 2,
      noise: 3,
      elevation: -1,
    },
    landmark: {
      id: 'lm-brazier',
      name: 'Bronze Brazier',
      description: 'A shallow dish still warm with dying embers.',
    },
    npc: {
      id: 'npc-keeper',
      name: 'Gate Keeper',
      greeting: 'Keep your torch close beyond the iron door.',
      reply: 'The sanctum sentry patrols without rest.',
    },
    enemy: {
      id: 'enemy-sentry',
      name: 'Crypt Sentry',
    },
    item: {
      id: 'item-lantern',
      name: 'Oil Lantern',
    },
  },
  world: {
    defaultName: 'Starter Overworld',
    defaultGenre: 'fantasy',
    description: 'A frontier valley road linking a wayside crossing to a highland watchtower.',
    narratorTone: 'Wind sweeps across open stone and meadow.',
    connectionKind: 'road',
    connectionLabel: 'king road',
    districtId: 'district-valley',
    districtName: 'Highland Reach',
    factionId: 'rangers',
    zone1: {
      id: 'zone-crossing',
      name: 'Wayside Crossing',
      description: 'A stone bridge and crossroads milestone.',
      tags: ['outdoor', 'safe'],
      light: 9,
      noise: 3,
      elevation: 0,
    },
    zone2: {
      id: 'zone-watchtower',
      name: 'Ridge Watchtower',
      description: 'A weathered beacon tower overlooking the pass.',
      tags: ['outdoor', 'highland'],
      light: 8,
      noise: 4,
      elevation: 2,
    },
    landmark: {
      id: 'lm-milestone',
      name: 'Carved Milestone',
      description: 'Faded distance markers point north and east.',
    },
    npc: {
      id: 'npc-scout',
      name: 'Road Scout',
      greeting: 'The highland road is clear up to the ridge.',
      reply: 'Watch the treeline near the tower at dusk.',
    },
    enemy: {
      id: 'enemy-raider',
      name: 'Pass Raider',
    },
    item: {
      id: 'item-compass',
      name: 'Brass Compass',
    },
  },
  space: {
    defaultName: 'Starter Space Sector',
    defaultGenre: 'sci-fi',
    description: 'An orbital docking bay linked to a deep-space relay concourse.',
    narratorTone: 'Bulkheads hum with reactor cadence.',
    connectionKind: 'docking',
    connectionLabel: 'airlock umbilical',
    districtId: 'district-orbital',
    districtName: 'Docking Ring Alpha',
    factionId: 'station-authority',
    zone1: {
      id: 'zone-dock-bay',
      name: 'Docking Bay 01',
      description: 'Pressurized gantry deck with cargo clamps and beacon strobes.',
      tags: ['station', 'safe'],
      light: 8,
      noise: 5,
      elevation: 0,
    },
    zone2: {
      id: 'zone-relay-deck',
      name: 'Relay Concourse',
      description: 'Sensor array corridor patrolled by security drones.',
      tags: ['station', 'restricted'],
      light: 5,
      noise: 4,
      elevation: 1,
    },
    landmark: {
      id: 'lm-beacon',
      name: 'Navigational Terminal',
      description: 'Displays active docking vectors and hull pressure.',
    },
    npc: {
      id: 'npc-dispatcher',
      name: 'Deck Dispatcher',
      greeting: 'Docking clamps are locked. Keep your transponder visible.',
      reply: 'Automated patrol drones sweep the relay concourse every cycle.',
    },
    enemy: {
      id: 'enemy-drone',
      name: 'Security Drone',
    },
    item: {
      id: 'item-transponder',
      name: 'Dock Transponder',
    },
  },
  wilderness: {
    defaultName: 'Starter Wilderness',
    defaultGenre: 'fantasy',
    description: 'A sheltered timberline camp connected by trail to a misty ravine.',
    narratorTone: 'Pine resin and damp earth scent the air.',
    connectionKind: 'trail',
    connectionLabel: 'ridge trail',
    districtId: 'district-timberline',
    districtName: 'Mistwood Border',
    factionId: 'trailwardens',
    zone1: {
      id: 'zone-camp',
      name: 'Timberline Camp',
      description: 'A dry clearing ringed by windbreak boulders and a fire pit.',
      tags: ['outdoor', 'safe'],
      light: 8,
      noise: 2,
      elevation: 1,
    },
    zone2: {
      id: 'zone-ravine',
      name: 'Misty Ravine',
      description: 'A moss-slick gorge cut by a narrow mountain stream.',
      tags: ['outdoor', 'wild'],
      light: 5,
      noise: 4,
      elevation: 0,
    },
    landmark: {
      id: 'lm-cairn',
      name: 'Trail Cairn',
      description: 'Stacked river stones marking safe footing.',
    },
    npc: {
      id: 'npc-tracker',
      name: 'Trail Tracker',
      greeting: 'Stay on the blazed stones when descending into the ravine.',
      reply: 'Fresh tracks cross the lower creek at dawn.',
    },
    enemy: {
      id: 'enemy-stalker',
      name: 'Ravine Stalker',
    },
    item: {
      id: 'item-flint',
      name: 'Flint Striker',
    },
  },
  ocean: {
    defaultName: 'Starter Ocean',
    defaultGenre: 'pirate',
    description: 'A sheltered harbor anchorage linked by channel to an outer reef.',
    narratorTone: 'Salt spray breaks across weathered pilings.',
    connectionKind: 'channel',
    connectionLabel: 'harbor channel',
    districtId: 'district-archipelago',
    districtName: 'Lantern Shoals',
    factionId: 'harbor-guild',
    zone1: {
      id: 'zone-harbor',
      name: 'Lantern Anchorage',
      description: 'Calm mooring berths behind a stone breakwater.',
      tags: ['maritime', 'safe'],
      light: 9,
      noise: 5,
      elevation: 0,
    },
    zone2: {
      id: 'zone-reef',
      name: 'Outer Shoals',
      description: 'Open swell around jagged basalt spires and patrol cutters.',
      tags: ['maritime', 'open-water'],
      light: 8,
      noise: 6,
      elevation: 0,
    },
    landmark: {
      id: 'lm-lighthouse',
      name: 'Harbor Signal Bell',
      description: 'Tolls at low tide to warn approaching vessels.',
    },
    npc: {
      id: 'npc-harbormaster',
      name: 'Harbor Pilot',
      greeting: 'Mind the tide markers on your way out through the channel.',
      reply: 'Privateer patrols skirt the outer shoals after noon.',
    },
    enemy: {
      id: 'enemy-corsair',
      name: 'Shoal Corsair',
    },
    item: {
      id: 'item-spyglass',
      name: 'Brass Spyglass',
    },
  },
  district: {
    defaultName: 'Starter District',
    defaultGenre: 'mercantile',
    description: 'A cobblestone market square linked by lane to a canal warehouse.',
    narratorTone: 'Cart wheels rattle over damp paving stones.',
    connectionKind: 'road',
    connectionLabel: 'merchant lane',
    districtId: 'district-market',
    districtName: 'Bellwether Ward',
    factionId: 'merchants-guild',
    zone1: {
      id: 'zone-square',
      name: 'Market Square',
      description: 'Canvas stalls surround a stone fountain and notice board.',
      tags: ['urban', 'safe'],
      light: 8,
      noise: 7,
      elevation: 0,
    },
    zone2: {
      id: 'zone-wharf',
      name: 'Canal Warehouse',
      description: 'Brick loading sheds along a quiet backwater slip.',
      tags: ['urban', 'backstreet'],
      light: 4,
      noise: 3,
      elevation: 0,
    },
    landmark: {
      id: 'lm-fountain',
      name: 'Ward Fountain',
      description: 'An octagonal basin engraved with guild crests.',
    },
    npc: {
      id: 'npc-factor',
      name: 'Guild Factor',
      greeting: 'Ledger tallies close before sundown.',
      reply: 'Night watch patrols the canal sheds once the gates shut.',
    },
    enemy: {
      id: 'enemy-cutpurse',
      name: 'Alley Watchman',
    },
    item: {
      id: 'item-seal',
      name: 'Guild Pass',
    },
  },
  interior: {
    defaultName: 'Starter Interior',
    defaultGenre: 'mystery',
    description: 'A lamplit manor foyer opening onto a quiet private study.',
    narratorTone: 'Floorboards creak beneath shuttered windows.',
    connectionKind: 'door',
    connectionLabel: 'oak door',
    districtId: 'district-manor',
    districtName: 'Ground Floor',
    factionId: 'household',
    zone1: {
      id: 'zone-foyer',
      name: 'Entry Foyer',
      description: 'Checkered marble tiles beneath a brass coat stand.',
      tags: ['indoor', 'safe'],
      light: 6,
      noise: 1,
      elevation: 0,
    },
    zone2: {
      id: 'zone-study',
      name: 'Oak Study',
      description: 'Tall bookshelves and a locked writing desk.',
      tags: ['indoor', 'quiet'],
      light: 4,
      noise: 1,
      elevation: 0,
    },
    landmark: {
      id: 'lm-clock',
      name: 'Hallway Grandfather Clock',
      description: 'Its pendulum stopped at a quarter past nine.',
    },
    npc: {
      id: 'npc-steward',
      name: 'House Steward',
      greeting: 'Please leave your coat by the door.',
      reply: 'The study watchman checks the hearth every hour.',
    },
    enemy: {
      id: 'enemy-guard',
      name: 'House Guard',
    },
    item: {
      id: 'item-key',
      name: 'Desk Key',
    },
  },
};

/** Normalize user-supplied starter mode (`overworld` aliases canonical `world`). */
export function normalizeStarterMode(mode: StarterModeInput): AuthoringMode {
  return mode === 'overworld' ? 'world' : mode;
}

/**
 * Scaffold a complete, schema-valid, three-exporter-ready starter WorldProject
 * purely in memory.
 */
export function createStarterWorld(options: CreateStarterWorldOptions): WorldProject {
  const canonicalMode = normalizeStarterMode(options.mode);
  const preset = MODE_PRESETS[canonicalMode];
  const grid = MODE_GRID_DEFAULTS[canonicalMode];
  const base = createEmptyProject(canonicalMode);

  const id = options.id?.trim() || `starter-${options.mode}`;
  const name = options.name?.trim() || preset.defaultName;
  const genre = options.genre?.trim() || preset.defaultGenre;

  if (!isValidGenre(genre)) {
    throw new Error(`Unsupported genre "${genre}".`);
  }

  // Size two non-overlapping zones safely within the mode's grid bounds.
  const zoneW = Math.max(4, Math.min(12, Math.floor(grid.width / 3)));
  const zoneH = Math.max(4, Math.min(10, Math.floor(grid.height / 3)));
  const z1X = 1;
  const z1Y = 1;
  const z2X = Math.min(grid.width - zoneW - 1, z1X + zoneW + 2);
  const z2Y = z1Y;

  const dialogueId = 'dlg-starter-guide';

  return {
    ...base,
    id,
    name,
    description: preset.description,
    version: '0.1.0',
    schemaVersion: SCHEMA_VERSION,
    genre,
    tones: ['atmospheric'],
    difficulty: 'beginner',
    narratorTone: preset.narratorTone,
    mode: canonicalMode,
    map: {
      id: `map-${id}`,
      name: `${name} Map`,
      description: preset.description,
      gridWidth: grid.width,
      gridHeight: grid.height,
      tileSize: grid.tileSize,
    },
    zones: [
      {
        id: preset.zone1.id,
        name: preset.zone1.name,
        tags: [...preset.zone1.tags],
        description: preset.zone1.description,
        gridX: z1X,
        gridY: z1Y,
        gridWidth: zoneW,
        gridHeight: zoneH,
        neighbors: [preset.zone2.id],
        exits: [{ targetZoneId: preset.zone2.id, label: preset.connectionLabel }],
        light: preset.zone1.light,
        noise: preset.zone1.noise,
        hazards: [],
        interactables: [{ name: preset.landmark.name, type: 'inspect' }],
        parentDistrictId: preset.districtId,
        elevation: preset.zone1.elevation,
        elevationRange: { floor: preset.zone1.elevation, ceiling: preset.zone1.elevation + 2 },
      },
      {
        id: preset.zone2.id,
        name: preset.zone2.name,
        tags: [...preset.zone2.tags],
        description: preset.zone2.description,
        gridX: z2X,
        gridY: z2Y,
        gridWidth: zoneW,
        gridHeight: zoneH,
        neighbors: [preset.zone1.id],
        exits: [{ targetZoneId: preset.zone1.id, label: preset.connectionLabel }],
        light: preset.zone2.light,
        noise: preset.zone2.noise,
        hazards: [],
        interactables: [],
        parentDistrictId: preset.districtId,
        elevation: preset.zone2.elevation,
        elevationRange: { floor: preset.zone2.elevation, ceiling: preset.zone2.elevation + 2 },
      },
    ],
    connections: [
      {
        fromZoneId: preset.zone1.id,
        toZoneId: preset.zone2.id,
        label: preset.connectionLabel,
        bidirectional: true,
        kind: preset.connectionKind,
      },
    ],
    districts: [
      {
        id: preset.districtId,
        name: preset.districtName,
        zoneIds: [preset.zone1.id, preset.zone2.id],
        tags: [canonicalMode, 'starter'],
        controllingFaction: preset.factionId,
        baseMetrics: { commerce: 40, morale: 60, safety: 65, stability: 60 },
        economyProfile: {
          supplyCategories: ['provisions'],
          scarcityDefaults: { provisions: 0.25 },
        },
      },
    ],
    landmarks: [
      {
        id: preset.landmark.id,
        name: preset.landmark.name,
        zoneId: preset.zone1.id,
        gridX: z1X + Math.floor(zoneW / 2),
        gridY: z1Y + Math.floor(zoneH / 2),
        tags: ['landmark'],
        description: preset.landmark.description,
        interactionType: 'inspect',
      },
    ],
    factionPresences: [
      {
        factionId: preset.factionId,
        districtIds: [preset.districtId],
        influence: 60,
        alertLevel: 15,
      },
    ],
    pressureHotspots: [],
    playerTemplate: {
      name: 'Traveler',
      baseStats: { vigor: 3, instinct: 3, will: 3 },
      baseResources: { hp: 12, stamina: 6 },
      startingInventory: [preset.item.id],
      startingEquipment: {},
      spawnPointId: 'sp-start',
      tags: ['player'],
      custom: {},
    },
    progressionTrees: [],
    dialogues: [
      {
        id: dialogueId,
        speakers: [preset.npc.id],
        entryNodeId: 'greet',
        nodes: {
          greet: {
            id: 'greet',
            speaker: preset.npc.id,
            text: preset.npc.greeting,
            choices: [
              { id: 'ask', text: 'What lies ahead?', nextNodeId: 'details' },
              { id: 'leave', text: 'Understood.', nextNodeId: 'farewell' },
            ],
          },
          details: {
            id: 'details',
            speaker: preset.npc.id,
            text: preset.npc.reply,
            nextNodeId: 'farewell',
          },
          farewell: {
            id: 'farewell',
            speaker: preset.npc.id,
            text: 'Safe travels.',
          },
        },
      },
    ],
    entityPlacements: [
      {
        entityId: preset.npc.id,
        name: preset.npc.name,
        zoneId: preset.zone1.id,
        gridX: z1X + 1,
        gridY: z1Y + 1,
        role: 'npc',
        factionId: preset.factionId,
        dialogueId,
      },
      {
        entityId: preset.enemy.id,
        name: preset.enemy.name,
        zoneId: preset.zone2.id,
        gridX: z2X + 1,
        gridY: z2Y + 1,
        role: 'enemy',
      },
    ],
    itemPlacements: [
      {
        itemId: preset.item.id,
        name: preset.item.name,
        zoneId: preset.zone1.id,
        container: preset.npc.id,
        hidden: false,
      },
    ],
    encounterAnchors: [
      {
        id: 'enc-starter-patrol',
        zoneId: preset.zone2.id,
        encounterType: 'patrol',
        enemyIds: [preset.enemy.id],
        probability: 0.5,
        cooldownTurns: 3,
        tags: ['patrol'],
      },
    ],
    spawnPoints: [
      {
        id: 'sp-start',
        zoneId: preset.zone1.id,
        gridX: z1X + 2,
        gridY: z1Y + 2,
        isDefault: true,
      },
    ],
  };
}
