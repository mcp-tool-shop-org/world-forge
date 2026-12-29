import type { WorldProject } from '@world-forge/schema';
import dustwalkProofRaw from '../../../dogfood/worlds/multi-target-proof.worldforge.json' with { type: 'json' };

export interface StarterWorldEntry {
  id: string;
  label: string;
  studioQuery: string;
  tagline: string;
  project: WorldProject;
}

const dustwalkProof = dustwalkProofRaw as unknown as WorldProject;

const chapelThreshold: WorldProject = {
  id: 'chapel-threshold',
  name: 'Chapel Threshold',
  description: 'A rich reference world with factions, encounters, items, build catalog, progression trees, and branching dialogue.',
  version: '0.1.0',
  genre: 'fantasy',
  tones: ['atmospheric', 'dark'],
  difficulty: 'intermediate',
  narratorTone: 'Dust motes drift through shafts of pale light. The chapel holds its breath.',
  mode: 'dungeon',
  map: { id: 'map-1', name: 'Chapel Threshold', description: 'A crumbling chapel complex above a haunted crypt.', gridWidth: 60, gridHeight: 40, tileSize: 32 },
  zones: [
    { id: 'chapel-entrance', name: 'Chapel Entrance', tags: ['exterior', 'safe'], description: 'Cracked flagstones lead to iron-bound doors.', gridX: 10, gridY: 10, gridWidth: 8, gridHeight: 6, neighbors: ['chapel-nave'], exits: [{ targetZoneId: 'chapel-nave', label: 'Enter Chapel' }], light: 7, noise: 2, hazards: [], interactables: [{ name: 'Stone Plaque', type: 'inspect', description: 'Words worn smooth by centuries of rain.' }], parentDistrictId: 'chapel-grounds', backgroundId: 'chapel-entrance-bg' },
    { id: 'chapel-nave', name: 'Chapel Nave', tags: ['interior', 'sacred'], description: 'Rows of pews face a shattered altar. Candlelight flickers.', gridX: 10, gridY: 20, gridWidth: 10, gridHeight: 8, neighbors: ['chapel-entrance', 'chapel-alcove', 'vestry-door'], exits: [], light: 4, noise: 1, hazards: [], interactables: [{ name: 'Altar', type: 'inspect', description: 'The altar stone is cracked but still consecrated.' }, { name: 'Candle Rack', type: 'use', description: 'Light a candle for the departed.' }], parentDistrictId: 'chapel-grounds' },
    { id: 'chapel-alcove', name: 'Chapel Alcove', tags: ['interior', 'hidden'], description: 'A side niche concealing a passage downward.', gridX: 22, gridY: 22, gridWidth: 5, gridHeight: 4, neighbors: ['chapel-nave'], exits: [{ targetZoneId: 'crypt-chamber', label: 'Descend to Crypt', condition: 'item:chapel-key' }], light: 2, noise: 0, hazards: [], interactables: [{ name: 'Hidden Lever', type: 'use', description: 'A lever disguised as a wall sconce.' }], parentDistrictId: 'chapel-grounds' },
    { id: 'vestry-door', name: 'Vestry Door', tags: ['interior', 'locked'], description: 'A heavy wooden door leading to the vestry. Locked from the inside.', gridX: 4, gridY: 22, gridWidth: 4, gridHeight: 4, neighbors: ['chapel-nave'], exits: [], light: 3, noise: 0, hazards: [], interactables: [{ name: 'Lock', type: 'use', description: 'An old but sturdy lock.' }], parentDistrictId: 'chapel-grounds' },
    { id: 'crypt-chamber', name: 'Crypt Chamber', tags: ['underground', 'danger'], description: 'Cold stone. Old bones. Something stirs in the shadows.', gridX: 30, gridY: 25, gridWidth: 10, gridHeight: 8, neighbors: [], exits: [], light: 1, noise: 3, hazards: ['undead', 'darkness'], interactables: [{ name: 'Sarcophagus', type: 'inspect', description: 'The lid is slightly ajar.' }, { name: 'Rune Circle', type: 'use', description: 'Faintly glowing glyphs etched into the floor.' }], parentDistrictId: 'crypt-depths', backgroundId: 'crypt-bg' },
  ],
  connections: [
    { fromZoneId: 'chapel-entrance', toZoneId: 'chapel-nave', bidirectional: true, kind: 'door' },
    { fromZoneId: 'chapel-nave', toZoneId: 'chapel-alcove', bidirectional: true },
    { fromZoneId: 'chapel-nave', toZoneId: 'vestry-door', bidirectional: true, kind: 'door' },
    { fromZoneId: 'chapel-alcove', toZoneId: 'crypt-chamber', bidirectional: true, kind: 'secret', condition: 'item:chapel-key' },
  ],
  districts: [
    { id: 'chapel-grounds', name: 'Chapel Grounds', zoneIds: ['chapel-entrance', 'chapel-nave', 'chapel-alcove', 'vestry-door'], tags: ['sacred', 'ancient'], baseMetrics: { commerce: 10, morale: 40, safety: 60, stability: 50 }, economyProfile: { supplyCategories: ['relics'], scarcityDefaults: {} } },
    { id: 'crypt-depths', name: 'Crypt Depths', zoneIds: ['crypt-chamber'], tags: ['underground', 'cursed'], controllingFaction: 'chapel-undead', baseMetrics: { commerce: 0, morale: 10, safety: 15, stability: 20 }, economyProfile: { supplyCategories: [], scarcityDefaults: {} } },
  ],
  landmarks: [
    { id: 'altar-of-passage', name: 'Altar of Passage', zoneId: 'chapel-entrance', gridX: 14, gridY: 13, tags: ['sacred', 'ancient'], description: 'A weathered stone altar marking the threshold between the living world and the crypt below.', interactionType: 'inspect', iconId: 'altar-icon' },
  ],
  factionPresences: [
    { factionId: 'chapel-order', districtIds: ['chapel-grounds'], influence: 0.4, alertLevel: 0.2 },
    { factionId: 'chapel-undead', districtIds: ['crypt-depths'], influence: 0.9, alertLevel: 0.8 },
  ],
  spawnPoints: [{ id: 'chapel-spawn', zoneId: 'chapel-entrance', gridX: 12, gridY: 12, isDefault: true }],
  entityPlacements: [
    { entityId: 'suspicious-pilgrim', name: 'Suspicious Pilgrim', zoneId: 'chapel-entrance', role: 'npc', dialogueId: 'pilgrim-talk', tags: ['pilgrim', 'suspicious'], portraitId: 'pilgrim-portrait' },
    { entityId: 'brother-aldric', name: 'Brother Aldric', zoneId: 'chapel-nave', role: 'companion', factionId: 'chapel-order', tags: ['clergy', 'ally'], stats: { vigor: 3, instinct: 2, will: 4 }, resources: { hp: 12, stamina: 6 }, portraitId: 'aldric-portrait' },
    { entityId: 'sister-maren', name: 'Sister Maren', zoneId: 'vestry-door', role: 'companion', factionId: 'chapel-order', tags: ['clergy', 'healer'] },
    { entityId: 'ash-ghoul', name: 'Ash Ghoul', zoneId: 'crypt-chamber', role: 'boss', factionId: 'chapel-undead', tags: ['undead', 'boss'], stats: { vigor: 6, instinct: 4, will: 3 }, resources: { hp: 25, stamina: 10 } },
  ],
  dialogues: [{
    id: 'pilgrim-talk', speakers: ['suspicious-pilgrim'], entryNodeId: 'greeting',
    nodes: {
      greeting: { id: 'greeting', speaker: 'pilgrim', text: 'This chapel... it is not what it seems. The brothers hide something beneath the altar.', choices: [
        { id: 'c1', text: 'What do you mean?', nextNodeId: 'reveal' },
        { id: 'c2', text: 'Mind your own business.', nextNodeId: 'dismiss' },
        { id: 'c3', text: 'How do you know this?', nextNodeId: 'source' },
      ]},
      reveal: { id: 'reveal', speaker: 'pilgrim', text: 'I heard chanting at midnight. Strange lights from below. And screaming — cut short.', choices: [
        { id: 'c4', text: 'I will investigate.', nextNodeId: 'farewell' },
        { id: 'c5', text: 'You are imagining things.', nextNodeId: 'farewell' },
      ]},
      source: { id: 'source', speaker: 'pilgrim', text: 'I came here seeking sanctuary. Instead I found locked doors and nervous clergy. Draw your own conclusions.', choices: [
        { id: 'c6', text: 'Thank you for the warning.', nextNodeId: 'farewell' },
      ]},
      dismiss: { id: 'dismiss', speaker: 'pilgrim', text: 'Fine. But do not say I did not warn you.', choices: [] },
      farewell: { id: 'farewell', speaker: 'pilgrim', text: 'Be careful. Not everything holy is safe.', choices: [] },
    },
  }],
  playerTemplate: {
    name: 'Wanderer', defaultArchetypeId: 'wanderer-class', defaultBackgroundId: 'outlander',
    baseStats: { vigor: 3, instinct: 3, will: 3 }, baseResources: { hp: 10, stamina: 5 },
    startingInventory: ['rusted-mace', 'chapel-lantern'], startingEquipment: { weapon: 'rusted-mace' },
    spawnPointId: 'chapel-spawn', tags: ['wanderer'], custom: {},
  },
  buildCatalog: {
    statBudget: 10, maxTraits: 3, requiredFlaws: 1,
    archetypes: [
      { id: 'wanderer-class', name: 'Wanderer', description: 'A drifter with no allegiance.', statPriorities: { instinct: 2, vigor: 1 }, startingTags: ['traveler'], progressionTreeId: 'tree-wanderer', grantedVerbs: ['explore', 'evade'] },
      { id: 'zealot', name: 'Zealot', description: 'A fanatic driven by conviction.', statPriorities: { will: 2, vigor: 1 }, startingTags: ['faithful'], progressionTreeId: 'tree-zealot', grantedVerbs: ['smite', 'pray'] },
    ],
    backgrounds: [
      { id: 'outlander', name: 'Outlander', description: 'From lands beyond the known.', statModifiers: { instinct: 1 }, startingTags: ['outsider'] },
      { id: 'acolyte', name: 'Acolyte', description: 'Trained in the rites of the chapel.', statModifiers: { will: 1 }, startingTags: ['clergy'], factionModifiers: { 'chapel-order': 10 } },
    ],
    traits: [
      { id: 'iron-stomach', name: 'Iron Stomach', description: 'Nothing makes you flinch.', category: 'perk', effects: [{ type: 'grant-tag', tag: 'resilient' }] },
      { id: 'haunted', name: 'Haunted', description: 'The dead do not leave you alone.', category: 'flaw', effects: [{ type: 'stat-modifier', stat: 'will', amount: -1 }] },
      { id: 'sharp-tongue', name: 'Sharp Tongue', description: 'Your words cut deeper than blades.', category: 'perk', effects: [{ type: 'grant-tag', tag: 'persuasive' }] },
    ],
    disciplines: [
      { id: 'holy-fire', name: 'Holy Fire', description: 'Channel sacred flame.', grantedVerb: 'ignite', passive: { type: 'grant-tag', tag: 'fire-touched' }, drawback: { type: 'resource-modifier', resource: 'stamina', amount: -2 }, requiredTags: ['faithful'] },
    ],
    crossTitles: [{ archetypeId: 'zealot', disciplineId: 'holy-fire', title: 'Flame Keeper', tags: ['fire-keeper'] }],
    entanglements: [{ id: 'zealot-fire', archetypeId: 'zealot', disciplineId: 'holy-fire', description: 'The zealot burns brighter — and burns out faster.', effects: [{ type: 'resource-modifier', resource: 'hp', amount: -2 }] }],
  },
  progressionTrees: [
    { id: 'tree-wanderer', name: 'Wanderer Path', currency: 'xp', nodes: [
      { id: 'keen-senses', name: 'Keen Senses', cost: 2, effects: [{ type: 'stat-boost', params: { stat: 'instinct', amount: 1 } }] },
      { id: 'light-step', name: 'Light Step', cost: 2, effects: [{ type: 'grant-verb', params: { verb: 'sneak' } }] },
      { id: 'pathfinder', name: 'Pathfinder', cost: 3, requires: ['keen-senses', 'light-step'], effects: [{ type: 'grant-tag', params: { tag: 'pathfinder' } }] },
    ]},
    { id: 'tree-zealot', name: 'Zealot Path', currency: 'faith', nodes: [
      { id: 'righteous-fury', name: 'Righteous Fury', cost: 2, effects: [{ type: 'stat-boost', params: { stat: 'vigor', amount: 1 } }] },
      { id: 'divine-ward', name: 'Divine Ward', cost: 3, requires: ['righteous-fury'], effects: [{ type: 'grant-verb', params: { verb: 'ward' } }] },
    ]},
  ],
  itemPlacements: [
    { itemId: 'rusted-mace', name: 'Rusted Mace', description: 'Heavy and pitted, but still serviceable.', zoneId: 'chapel-entrance', hidden: false, slot: 'weapon', rarity: 'common', statModifiers: { vigor: 1 } },
    { itemId: 'chapel-lantern', name: 'Chapel Lantern', description: 'A dim lantern that never quite goes out.', zoneId: 'chapel-entrance', hidden: false, slot: 'tool', rarity: 'uncommon', grantedTags: ['light-source'] },
    { itemId: 'bone-talisman', name: 'Bone Talisman', description: 'Carved from something that was once alive.', zoneId: 'crypt-chamber', hidden: true, container: 'sarcophagus', slot: 'trinket', rarity: 'rare', grantedTags: ['death-touched'], iconId: 'bone-talisman-icon' },
  ],
  encounterAnchors: [
    { id: 'crypt-encounter', zoneId: 'crypt-chamber', encounterType: 'boss', enemyIds: ['ash-ghoul'], probability: 1, cooldownTurns: 0, tags: ['undead', 'boss'] },
  ],
  pressureHotspots: [{ id: 'crypt-pressure', zoneId: 'crypt-chamber', pressureType: 'undead-surge', baseProbability: 0.6, tags: ['undead'] }],
  craftingStations: [], marketNodes: [], tilesets: [], tileLayers: [], props: [], propPlacements: [],
  ambientLayers: [{ id: 'crypt-fog', name: 'Crypt Fog', zoneIds: ['crypt-chamber'], type: 'fog', intensity: 0.7, color: '#2a2a3a' }],
  assets: [
    { id: 'chapel-entrance-bg', kind: 'background', label: 'Chapel Entrance', path: 'assets/backgrounds/chapel-entrance.png', tags: ['exterior', 'chapel'], packId: 'chapel-base-pack' },
    { id: 'crypt-bg', kind: 'background', label: 'Crypt Chamber', path: 'assets/backgrounds/crypt-chamber.png', tags: ['underground', 'dark'], packId: 'chapel-base-pack' },
    { id: 'pilgrim-portrait', kind: 'portrait', label: 'Suspicious Pilgrim', path: 'assets/portraits/pilgrim.png', tags: ['npc', 'pilgrim'], packId: 'chapel-base-pack' },
    { id: 'aldric-portrait', kind: 'portrait', label: 'Brother Aldric', path: 'assets/portraits/aldric.png', tags: ['npc', 'clergy'], packId: 'chapel-base-pack' },
    { id: 'bone-talisman-icon', kind: 'icon', label: 'Bone Talisman', path: 'assets/icons/bone-talisman.png', tags: ['item', 'rare'], packId: 'chapel-base-pack' },
    { id: 'altar-icon', kind: 'icon', label: 'Altar of Passage', path: 'assets/icons/altar-of-passage.png', tags: ['landmark', 'sacred'], packId: 'chapel-base-pack' },
  ],
  assetPacks: [{ id: 'chapel-base-pack', label: 'Chapel Threshold Assets', version: '1.0.0', description: 'Base visual assets for the Chapel Threshold sample.', tags: ['fantasy', 'dark', 'chapel'], theme: 'dark-fantasy', source: 'hand-drawn', license: 'CC-BY-4.0', author: 'mcp-tool-shop' }],
};

const oceanHarbor: WorldProject = {
  id: 'ocean-harbor',
  name: "Smuggler's Cove",
  description: 'A hidden cove where smugglers trade contraband under the watch of a corrupt harbor master.',
  version: '0.1.0',
  genre: 'pirate',
  tones: ['adventurous', 'lawless'],
  difficulty: 'beginner',
  narratorTone: 'Waves lap against barnacled hulls. The cove smells of salt and secrecy.',
  mode: 'ocean',
  map: { id: 'map-1', name: "Smuggler's Cove", description: 'A concealed cove ringed by cliffs and reef.', gridWidth: 60, gridHeight: 50, tileSize: 48 },
  zones: [
    { id: 'harbor', name: 'Hidden Harbor', tags: ['port', 'safe'], description: 'A narrow inlet where small ships moor beneath overhanging cliffs.', gridX: 5, gridY: 20, gridWidth: 12, gridHeight: 10, neighbors: ['smuggler-channel', 'reef-passage'], exits: [], light: 6, noise: 4, hazards: [], interactables: [{ name: 'Dock Manifest', type: 'inspect', description: 'A ledger listing cargoes in coded shorthand.' }], parentDistrictId: 'cove-waters' },
    { id: 'smuggler-channel', name: 'Smuggler Channel', tags: ['trade-lane', 'shallow'], description: 'A winding channel between the cliffs, barely wide enough for a sloop.', gridX: 22, gridY: 16, gridWidth: 14, gridHeight: 8, neighbors: ['harbor', 'open-sea'], exits: [], light: 7, noise: 2, hazards: ['shallow-draft'], interactables: [{ name: 'Signal Lantern', type: 'use', description: 'A hooded lantern used to guide ships through the narrows.' }], parentDistrictId: 'cove-waters' },
    { id: 'reef-passage', name: 'Reef Passage', tags: ['reef', 'danger'], description: 'Jagged coral formations hiding a shortcut to open water.', gridX: 10, gridY: 36, gridWidth: 10, gridHeight: 8, neighbors: ['harbor'], exits: [], light: 8, noise: 1, hazards: ['coral-scrape'], interactables: [{ name: 'Sunken Chest', type: 'inspect', description: 'A waterlogged chest wedged between coral heads.' }], parentDistrictId: 'cove-waters' },
    { id: 'open-sea', name: 'Open Sea', tags: ['deep', 'dangerous'], description: 'The open ocean beyond the cove, where patrol ships prowl.', gridX: 42, gridY: 18, gridWidth: 12, gridHeight: 12, neighbors: ['smuggler-channel'], exits: [], light: 9, noise: 1, hazards: ['storm-risk'], interactables: [{ name: 'Patrol Flags', type: 'inspect', description: "Distant sails bearing the king's colors." }], parentDistrictId: 'cove-waters' },
  ],
  connections: [
    { fromZoneId: 'harbor', toZoneId: 'smuggler-channel', bidirectional: true, kind: 'channel' },
    { fromZoneId: 'smuggler-channel', toZoneId: 'open-sea', bidirectional: true, kind: 'route' },
    { fromZoneId: 'harbor', toZoneId: 'reef-passage', bidirectional: true, kind: 'hazard' },
    { fromZoneId: 'reef-passage', toZoneId: 'open-sea', bidirectional: false, kind: 'route' },
  ],
  districts: [{
    id: 'cove-waters', name: "Smuggler's Cove", zoneIds: ['harbor', 'smuggler-channel', 'reef-passage', 'open-sea'],
    tags: ['maritime', 'criminal'], baseMetrics: { commerce: 70, morale: 50, safety: 25, stability: 30 },
    economyProfile: { supplyCategories: ['contraband', 'rum', 'sailcloth'], scarcityDefaults: {} },
  }],
  landmarks: [],
  spawnPoints: [{ id: 'ocean-harbor-spawn', zoneId: 'harbor', gridX: 8, gridY: 24, isDefault: true }],
  entityPlacements: [
    { entityId: 'fence-marlo', name: 'Fence Marlo', zoneId: 'harbor', role: 'quest-giver', dialogueId: 'marlo-talk', tags: ['smuggler', 'fence'] },
    { entityId: 'patrol-cutter', name: 'Patrol Cutter', zoneId: 'open-sea', role: 'enemy', tags: ['navy', 'hostile'] },
  ],
  dialogues: [{
    id: 'marlo-talk', speakers: ['fence-marlo'], entryNodeId: 'greeting',
    nodes: {
      greeting: { id: 'greeting', speaker: 'marlo', text: 'Keep your voice down. The patrol is circling closer every day. I need cargo moved before dawn.', choices: [
        { id: 'c1', text: 'What kind of cargo?', nextNodeId: 'details' },
        { id: 'c2', text: 'Not interested.', nextNodeId: 'farewell' },
      ]},
      details: { id: 'details', speaker: 'marlo', text: 'Spices, mostly. And a few things the crown would rather not see traded. The channel is your best bet — reef passage is faster but riskier.', choices: [
        { id: 'c3', text: 'I will take the channel.', nextNodeId: 'farewell' },
      ]},
      farewell: { id: 'farewell', speaker: 'marlo', text: 'Fair tides, captain.', choices: [] },
    },
  }],
  playerTemplate: {
    name: 'Smuggler', defaultArchetypeId: 'runner', baseStats: { vigor: 2, instinct: 4, will: 3 },
    baseResources: { hp: 8, stamina: 7 }, startingInventory: ['boarding-axe', 'compass'],
    startingEquipment: { weapon: 'boarding-axe' }, spawnPointId: 'ocean-harbor-spawn', tags: ['sailor'], custom: {},
  },
  buildCatalog: {
    statBudget: 10, maxTraits: 3, requiredFlaws: 1,
    archetypes: [
      { id: 'runner', name: 'Runner', description: 'Fast hands and a faster ship.', statPriorities: { instinct: 2, will: 1 }, startingTags: ['smuggler'], progressionTreeId: 'cove-path', grantedVerbs: ['navigate', 'evade'] },
      { id: 'corsair', name: 'Corsair', description: 'Takes what the sea offers, by force.', statPriorities: { vigor: 2, instinct: 1 }, startingTags: ['pirate'], progressionTreeId: 'cove-path', grantedVerbs: ['board', 'strike'] },
    ],
    backgrounds: [{ id: 'fisherman', name: 'Fisherman', description: 'You know these waters like your own hands.', statModifiers: { instinct: 1 }, startingTags: ['local'] }],
    traits: [
      { id: 'sea-legs', name: 'Sea Legs', description: 'Never lose your footing on a rolling deck.', category: 'perk', effects: [{ type: 'grant-tag', tag: 'steady' }] },
      { id: 'wanted', name: 'Wanted', description: 'The navy has a bounty on your head.', category: 'flaw', effects: [{ type: 'stat-modifier', stat: 'will', amount: -1 }] },
    ],
    disciplines: [], crossTitles: [], entanglements: [],
  },
  progressionTrees: [{
    id: 'cove-path', name: 'Cove Path', currency: 'fame', nodes: [
      { id: 'smuggler-sense', name: 'Smuggler Sense', cost: 2, effects: [{ type: 'grant-tag', params: { tag: 'contraband-eye' } }] },
      { id: 'blockade-runner', name: 'Blockade Runner', cost: 3, requires: ['smuggler-sense'], effects: [{ type: 'grant-verb', params: { verb: 'evade-patrol' } }] },
    ],
  }],
  itemPlacements: [
    { itemId: 'boarding-axe', name: 'Boarding Axe', description: 'Short-hafted axe for deck combat.', zoneId: 'harbor', hidden: false, slot: 'weapon', rarity: 'common', statModifiers: { vigor: 1 } },
    { itemId: 'compass', name: "Smuggler's Compass", description: 'A compass with hidden compartments for small valuables.', zoneId: 'harbor', hidden: false, slot: 'trinket', rarity: 'uncommon', grantedTags: ['navigator'] },
  ],
  encounterAnchors: [{ id: 'patrol-intercept', zoneId: 'open-sea', encounterType: 'pirate', enemyIds: ['patrol-cutter'], probability: 0.6, cooldownTurns: 3, tags: ['maritime', 'combat'] }],
  factionPresences: [{ factionId: 'smuggler-ring', districtIds: ['cove-waters'], influence: 75, alertLevel: 45 }],
  pressureHotspots: [{ id: 'navy-sweep', zoneId: 'smuggler-channel', pressureType: 'pirate-raid', baseProbability: 0.5, tags: ['maritime'] }],
  craftingStations: [], marketNodes: [], tilesets: [], tileLayers: [], props: [], propPlacements: [], ambientLayers: [], assets: [], assetPacks: [],
};

const spaceStation: WorldProject = {
  id: 'space-station',
  name: 'Mining Outpost',
  description: 'An asteroid mining platform where corporate greed meets crew desperation.',
  version: '0.1.0',
  genre: 'sci-fi',
  tones: ['industrial', 'tense'],
  difficulty: 'beginner',
  narratorTone: 'The drill rumbles through the hull. Dust filters glow red with overuse.',
  mode: 'space',
  map: { id: 'map-1', name: 'Outpost Theta-7', description: 'A mining outpost bolted to a nickel-iron asteroid.', gridWidth: 100, gridHeight: 80, tileSize: 64 },
  zones: [
    { id: 'bridge', name: 'Operations Hub', tags: ['station', 'command'], description: 'The cramped nerve center tracking drill status and crew vitals.', gridX: 30, gridY: 30, gridWidth: 10, gridHeight: 8, neighbors: ['cargo-bay', 'drill-shaft'], exits: [], light: 7, noise: 4, hazards: [], interactables: [{ name: 'Status Board', type: 'inspect', description: 'Amber warnings flicker across every readout.' }], parentDistrictId: 'outpost-core' },
    { id: 'cargo-bay', name: 'Cargo Bay', tags: ['station', 'storage'], description: 'Ore crates stacked floor to ceiling, waiting for the next freighter.', gridX: 50, gridY: 25, gridWidth: 10, gridHeight: 8, neighbors: ['bridge', 'eva-platform'], exits: [], light: 5, noise: 3, hazards: [], interactables: [{ name: 'Ore Scanner', type: 'use', description: 'Handheld device for grading raw ore quality.' }], parentDistrictId: 'outpost-core' },
    { id: 'drill-shaft', name: 'Drill Shaft', tags: ['industrial', 'danger'], description: 'The main bore tunnel, vibrating with the deep-rock drill.', gridX: 20, gridY: 50, gridWidth: 12, gridHeight: 10, neighbors: ['bridge'], exits: [], light: 2, noise: 8, hazards: ['cave-in'], interactables: [{ name: 'Emergency Shutoff', type: 'use', description: 'Big red handle behind cracked safety glass.' }], parentDistrictId: 'outpost-core' },
    { id: 'eva-platform', name: 'EVA Platform', tags: ['exterior', 'danger'], description: 'An exposed platform for spacewalks and external repairs.', gridX: 60, gridY: 50, gridWidth: 8, gridHeight: 6, neighbors: ['cargo-bay'], exits: [], light: 0, noise: 0, hazards: ['vacuum'], interactables: [{ name: 'Tether Point', type: 'inspect', description: 'Magnetic clamps for EVA safety lines.' }], parentDistrictId: 'outpost-core' },
  ],
  connections: [
    { fromZoneId: 'bridge', toZoneId: 'cargo-bay', bidirectional: true, kind: 'docking' },
    { fromZoneId: 'bridge', toZoneId: 'drill-shaft', bidirectional: true, kind: 'passage' },
    { fromZoneId: 'cargo-bay', toZoneId: 'eva-platform', bidirectional: true, kind: 'docking' },
  ],
  districts: [{
    id: 'outpost-core', name: 'Outpost Theta-7', zoneIds: ['bridge', 'cargo-bay', 'drill-shaft', 'eva-platform'],
    tags: ['orbital', 'industrial'], baseMetrics: { commerce: 40, morale: 30, safety: 45, stability: 35 },
    economyProfile: { supplyCategories: ['ore', 'coolant', 'rations'], scarcityDefaults: {} },
  }],
  landmarks: [],
  spawnPoints: [{ id: 'space-station-spawn', zoneId: 'bridge', gridX: 34, gridY: 33, isDefault: true }],
  entityPlacements: [
    { entityId: 'foreman-jin', name: 'Foreman Jin', zoneId: 'bridge', role: 'quest-giver', dialogueId: 'jin-talk', tags: ['crew', 'authority'] },
    { entityId: 'haywire-drill', name: 'Haywire Drill Bot', zoneId: 'drill-shaft', role: 'enemy', tags: ['machine', 'malfunctioning'] },
  ],
  dialogues: [{
    id: 'jin-talk', speakers: ['foreman-jin'], entryNodeId: 'greeting',
    nodes: {
      greeting: { id: 'greeting', speaker: 'jin', text: 'The drill bot in shaft three went haywire. Corporate wants output, not excuses. Get down there and sort it.', choices: [
        { id: 'c1', text: 'What happened to it?', nextNodeId: 'details' },
        { id: 'c2', text: 'On my way.', nextNodeId: 'farewell' },
      ]},
      details: { id: 'details', speaker: 'jin', text: 'Firmware glitch, or so they say. Thing is swinging its cutter arm at anything that moves. Take the emergency shutoff if you can reach it.', choices: [
        { id: 'c3', text: 'Understood.', nextNodeId: 'farewell' },
      ]},
      farewell: { id: 'farewell', speaker: 'jin', text: 'Watch your head down there. Literally.', choices: [] },
    },
  }],
  playerTemplate: {
    name: 'Miner', defaultArchetypeId: 'roughneck', baseStats: { vigor: 3, instinct: 3, will: 3 },
    baseResources: { hp: 9, stamina: 7 }, startingInventory: ['rock-drill', 'ore-scanner'],
    startingEquipment: { weapon: 'rock-drill' }, spawnPointId: 'space-station-spawn', tags: ['crew'], custom: {},
  },
  buildCatalog: {
    statBudget: 10, maxTraits: 3, requiredFlaws: 1,
    archetypes: [
      { id: 'roughneck', name: 'Roughneck', description: 'Hard labor and harder fists.', statPriorities: { vigor: 2, instinct: 1 }, startingTags: ['miner'], progressionTreeId: 'outpost-path', grantedVerbs: ['mine', 'repair'] },
      { id: 'surveyor', name: 'Surveyor', description: 'Finds the veins worth drilling.', statPriorities: { instinct: 2, will: 1 }, startingTags: ['scanner'], progressionTreeId: 'outpost-path', grantedVerbs: ['scan', 'analyze'] },
    ],
    backgrounds: [{ id: 'belt-rat', name: 'Belt Rat', description: 'Born on a station, never touched dirt.', statModifiers: { instinct: 1 }, startingTags: ['spacer'] }],
    traits: [
      { id: 'zero-g-native', name: 'Zero-G Native', description: 'Weightlessness is your natural state.', category: 'perk', effects: [{ type: 'grant-tag', tag: 'eva-certified' }] },
      { id: 'dust-lung', name: 'Dust Lung', description: 'Years of mining have scarred your lungs.', category: 'flaw', effects: [{ type: 'stat-modifier', stat: 'vigor', amount: -1 }] },
    ],
    disciplines: [], crossTitles: [], entanglements: [],
  },
  progressionTrees: [{
    id: 'outpost-path', name: 'Outpost Path', currency: 'cred', nodes: [
      { id: 'hard-hat', name: 'Hard Hat', cost: 2, effects: [{ type: 'grant-tag', params: { tag: 'cave-in-resistant' } }] },
      { id: 'drill-mastery', name: 'Drill Mastery', cost: 3, requires: ['hard-hat'], effects: [{ type: 'grant-verb', params: { verb: 'precision-drill' } }] },
    ],
  }],
  itemPlacements: [
    { itemId: 'rock-drill', name: 'Rock Drill', description: 'A handheld pneumatic drill. Also hurts people.', zoneId: 'bridge', hidden: false, slot: 'weapon', rarity: 'common', statModifiers: { vigor: 1 } },
    { itemId: 'ore-scanner', name: 'Ore Scanner', description: 'Detects mineral deposits through rock walls.', zoneId: 'bridge', hidden: false, slot: 'trinket', rarity: 'common', grantedTags: ['prospector'] },
  ],
  encounterAnchors: [{ id: 'drill-malfunction', zoneId: 'drill-shaft', encounterType: 'boarding', enemyIds: ['haywire-drill'], probability: 0.7, cooldownTurns: 4, tags: ['mechanical', 'combat'] }],
  factionPresences: [{ factionId: 'mining-corp', districtIds: ['outpost-core'], influence: 80, alertLevel: 30 }],
  pressureHotspots: [{ id: 'shaft-collapse', zoneId: 'drill-shaft', pressureType: 'hull-breach', baseProbability: 0.5, tags: ['structural'] }],
  craftingStations: [], marketNodes: [], tilesets: [], tileLayers: [], props: [], propPlacements: [], ambientLayers: [], assets: [], assetPacks: [],
};

const wildernessTrail: WorldProject = {
  id: 'wilderness-trail',
  name: 'Thornwood Path',
  description: 'A haunted forest trail where old magic lingers and predators stalk the unwary.',
  version: '0.1.0',
  genre: 'fantasy',
  tones: ['eerie', 'primal'],
  difficulty: 'beginner',
  narratorTone: 'Thorns snag your cloak. The canopy blocks the sky like a closing fist.',
  mode: 'wilderness',
  map: { id: 'map-1', name: 'Thornwood Path', description: 'A dark forest trail with ancient ruins.', gridWidth: 60, gridHeight: 50, tileSize: 48 },
  zones: [
    { id: 'camp', name: 'Ranger Camp', tags: ['camp', 'safe'], description: 'A small clearing where rangers maintain a watch fire.', gridX: 5, gridY: 20, gridWidth: 10, gridHeight: 8, neighbors: ['deep-wood', 'thorn-hollow'], exits: [], light: 6, noise: 2, hazards: [], interactables: [{ name: 'Watch Fire', type: 'use', description: 'A carefully banked fire that keeps the darkness at bay.' }], parentDistrictId: 'thornwood' },
    { id: 'deep-wood', name: 'Deep Wood', tags: ['forest', 'danger'], description: 'Ancient trees grow so close together that you must turn sideways to pass.', gridX: 22, gridY: 14, gridWidth: 12, gridHeight: 8, neighbors: ['camp', 'ruin-glade'], exits: [], light: 2, noise: 1, hazards: ['wildlife'], interactables: [{ name: 'Claw Marks', type: 'inspect', description: 'Deep gouges in the bark, far too high for any wolf.' }], parentDistrictId: 'thornwood' },
    { id: 'thorn-hollow', name: 'Thorn Hollow', tags: ['clearing', 'eerie'], description: 'A sunken hollow choked with thorny brambles and strange mushrooms.', gridX: 10, gridY: 36, gridWidth: 10, gridHeight: 8, neighbors: ['camp'], exits: [], light: 4, noise: 0, hazards: ['poison'], interactables: [{ name: 'Glowing Mushrooms', type: 'inspect', description: 'Pale fungi that pulse with a faint inner light.' }], parentDistrictId: 'thornwood' },
    { id: 'ruin-glade', name: 'Ruin Glade', tags: ['ruins', 'danger'], description: 'Crumbling stone pillars overgrown with vines — remains of something older than the forest.', gridX: 40, gridY: 20, gridWidth: 10, gridHeight: 10, neighbors: ['deep-wood'], exits: [], light: 5, noise: 1, hazards: ['unstable-ground'], interactables: [{ name: 'Rune Stone', type: 'inspect', description: 'Weathered glyphs that still hum when touched.' }], parentDistrictId: 'thornwood' },
  ],
  connections: [
    { fromZoneId: 'camp', toZoneId: 'deep-wood', bidirectional: true, kind: 'trail' },
    { fromZoneId: 'camp', toZoneId: 'thorn-hollow', bidirectional: true, kind: 'trail' },
    { fromZoneId: 'deep-wood', toZoneId: 'ruin-glade', bidirectional: true, kind: 'hazard' },
    { fromZoneId: 'thorn-hollow', toZoneId: 'ruin-glade', bidirectional: false, kind: 'passage' },
  ],
  districts: [{
    id: 'thornwood', name: 'Thornwood', zoneIds: ['camp', 'deep-wood', 'thorn-hollow', 'ruin-glade'],
    tags: ['wilderness', 'haunted'], baseMetrics: { commerce: 5, morale: 30, safety: 20, stability: 25 },
    economyProfile: { supplyCategories: ['herbs', 'pelts', 'firewood'], scarcityDefaults: {} },
  }],
  landmarks: [],
  spawnPoints: [{ id: 'wilderness-trail-spawn', zoneId: 'camp', gridX: 8, gridY: 23, isDefault: true }],
  entityPlacements: [
    { entityId: 'warden-tess', name: 'Warden Tess', zoneId: 'camp', role: 'quest-giver', dialogueId: 'tess-talk', tags: ['ranger', 'guide'] },
    { entityId: 'thornback-bear', name: 'Thornback Bear', zoneId: 'ruin-glade', role: 'enemy', tags: ['beast', 'territorial'] },
  ],
  dialogues: [{
    id: 'tess-talk', speakers: ['warden-tess'], entryNodeId: 'greeting',
    nodes: {
      greeting: { id: 'greeting', speaker: 'tess', text: 'Something in the deep wood is driving the animals out. The thornback bear has been seen near the ruins — far from its usual range.', choices: [
        { id: 'c1', text: 'What could be causing it?', nextNodeId: 'details' },
        { id: 'c2', text: 'I will check the ruins.', nextNodeId: 'farewell' },
      ]},
      details: { id: 'details', speaker: 'tess', text: 'Could be the old magic stirring again. The rune stones in the glade have been glowing at night. Be careful — the hollow is full of poisonous growth.', choices: [
        { id: 'c3', text: 'I will stay on the trails.', nextNodeId: 'farewell' },
      ]},
      farewell: { id: 'farewell', speaker: 'tess', text: 'Keep your blade close and your fire closer.', choices: [] },
    },
  }],
  playerTemplate: {
    name: 'Woodwalker', defaultArchetypeId: 'scout', baseStats: { vigor: 3, instinct: 4, will: 2 },
    baseResources: { hp: 9, stamina: 7 }, startingInventory: ['hatchet', 'herb-bundle'],
    startingEquipment: { weapon: 'hatchet' }, spawnPointId: 'wilderness-trail-spawn', tags: ['ranger'], custom: {},
  },
  buildCatalog: {
    statBudget: 10, maxTraits: 3, requiredFlaws: 1,
    archetypes: [
      { id: 'scout', name: 'Scout', description: 'Moves unseen through dense terrain.', statPriorities: { instinct: 2, vigor: 1 }, startingTags: ['stealthy'], progressionTreeId: 'wood-path', grantedVerbs: ['track', 'sneak'] },
      { id: 'herbalist', name: 'Herbalist', description: 'Knows every plant that heals or kills.', statPriorities: { will: 2, instinct: 1 }, startingTags: ['healer'], progressionTreeId: 'wood-path', grantedVerbs: ['forage', 'brew'] },
    ],
    backgrounds: [{ id: 'forester', name: 'Forester', description: 'You grew up among these trees.', statModifiers: { instinct: 1 }, startingTags: ['local'] }],
    traits: [
      { id: 'beast-sense', name: 'Beast Sense', description: 'You smell predators before they smell you.', category: 'perk', effects: [{ type: 'grant-tag', tag: 'alert' }] },
      { id: 'thorn-shy', name: 'Thorn-Shy', description: 'Brambles and thorns slow you to a crawl.', category: 'flaw', effects: [{ type: 'stat-modifier', stat: 'vigor', amount: -1 }] },
    ],
    disciplines: [], crossTitles: [], entanglements: [],
  },
  progressionTrees: [{
    id: 'wood-path', name: 'Wood Path', currency: 'xp', nodes: [
      { id: 'forest-eye', name: 'Forest Eye', cost: 2, effects: [{ type: 'grant-tag', params: { tag: 'trailblazer' } }] },
      { id: 'beast-caller', name: 'Beast Caller', cost: 3, requires: ['forest-eye'], effects: [{ type: 'grant-verb', params: { verb: 'calm-beast' } }] },
    ],
  }],
  itemPlacements: [
    { itemId: 'hatchet', name: 'Ranger Hatchet', description: 'A short axe for chopping wood and fending off wildlife.', zoneId: 'camp', hidden: false, slot: 'weapon', rarity: 'common', statModifiers: { vigor: 1 } },
    { itemId: 'herb-bundle', name: 'Herb Bundle', description: 'A pouch of medicinal leaves and bark.', zoneId: 'camp', hidden: false, slot: 'trinket', rarity: 'common', grantedTags: ['herbalist'] },
  ],
  encounterAnchors: [{ id: 'bear-territory', zoneId: 'ruin-glade', encounterType: 'beast', enemyIds: ['thornback-bear'], probability: 0.7, cooldownTurns: 3, tags: ['wildlife', 'combat'] }],
  factionPresences: [{ factionId: 'forest-wardens', districtIds: ['thornwood'], influence: 45, alertLevel: 55 }],
  pressureHotspots: [{ id: 'predator-surge', zoneId: 'deep-wood', pressureType: 'predator-attack', baseProbability: 0.6, tags: ['wildlife'] }],
  craftingStations: [], marketNodes: [], tilesets: [], tileLayers: [], props: [], propPlacements: [], ambientLayers: [], assets: [], assetPacks: [],
};

export const STARTER_WORLDS: readonly StarterWorldEntry[] = [
  {
    id: 'dustwalk',
    label: 'Dustwalk Proof',
    studioQuery: '',
    tagline: '2.5D strata, typed hazards, party entry gate, town economy & full 3-engine proof',
    project: dustwalkProof,
  },
  {
    id: 'chapel-threshold',
    label: 'Chapel Threshold',
    studioQuery: '?sample=chapel-threshold',
    tagline: 'Secret item-gated crypt, build catalog, 2 progression trees & 6 bound assets',
    project: chapelThreshold,
  },
  {
    id: 'ocean-harbor',
    label: "Smuggler's Cove",
    studioQuery: '?sample=ocean-harbor',
    tagline: 'Ocean authoring mode with channel, route & one-way hazard maritime edges',
    project: oceanHarbor,
  },
  {
    id: 'space-station',
    label: 'Mining Outpost',
    studioQuery: '?sample=space-station',
    tagline: 'Space authoring mode with docking conduits, vacuum & drill-shaft hazards',
    project: spaceStation,
  },
  {
    id: 'wilderness-trail',
    label: 'Thornwood Path',
    studioQuery: '?sample=wilderness-trail',
    tagline: 'Wilderness authoring mode with trail networks, poison hollows & ruins',
    project: wildernessTrail,
  },
];
