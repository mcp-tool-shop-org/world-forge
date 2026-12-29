/**
 * resource-scripts.ts — Typed GDScript Resource classes bundled into Godot 4 exports.
 *
 * Godot 4 discards custom `.tres` properties unless the resource attaches a
 * `Script` whose `@export var` declarations match the serialized keys.
 * Every converter-emitted `.tres` file attaches its matching script from
 * `res://scripts/resources/` via `[ext_resource type="Script" ...]`.
 */

export type GodotResourceClassName =
    | 'GodotZoneResource'
    | 'GodotDistrictResource'
    | 'GodotDialogueResource'
    | 'GodotLootTableResource'
    | 'GodotItemResource';

export const RESOURCE_SCRIPT_PATHS: Record<GodotResourceClassName, string> = {
    GodotZoneResource: 'res://scripts/resources/godot_zone_resource.gd',
    GodotDistrictResource: 'res://scripts/resources/godot_district_resource.gd',
    GodotDialogueResource: 'res://scripts/resources/godot_dialogue_resource.gd',
    GodotLootTableResource: 'res://scripts/resources/godot_loot_table_resource.gd',
    GodotItemResource: 'res://scripts/resources/godot_item_resource.gd',
};

export const GODOT_ZONE_RESOURCE_SCRIPT = `class_name GodotZoneResource
extends Resource

@export var id: String = ""
@export var displayName: String = ""
@export var description: String = ""
@export var tags: Array = []
@export var position: Dictionary = {}
@export var size: Dictionary = {}
@export var gridWidth: int = 0
@export var gridHeight: int = 0
@export var light: float = 0.0
@export var noise: float = 0.0
@export var hazards: Array = []
@export var neighbors: Array = []
@export var exits: Array = []
@export var interactables: Array = []
@export var parentDistrictId: String = ""
@export var backgroundAssetId: String = ""
@export var tilesetId: String = ""
@export var elevation: float = 0.0
@export var elevationRange: Dictionary = {}
@export var collisionType: String = ""
@export var parallaxLayers: Array = []
@export var skylineRef: String = ""
@export var gravityOverride: float = 0.0
@export var gravityDirection: String = ""
@export var physicsMode: String = ""
@export var timeOfDay: String = ""
`;

export const GODOT_DISTRICT_RESOURCE_SCRIPT = `class_name GodotDistrictResource
extends Resource

@export var id: String = ""
@export var displayName: String = ""
@export var zoneIds: Array = []
@export var tags: Array = []
@export var controllingFaction: String = ""
@export var baseMetrics: Dictionary = {}
@export var economyProfile: Dictionary = {}
`;

export const GODOT_DIALOGUE_RESOURCE_SCRIPT = `class_name GodotDialogueResource
extends Resource

@export var id: String = ""
@export var speakers: Array = []
@export var entryNodeId: String = ""
@export var nodes: Dictionary = {}
@export var nodeCount: int = 0
`;

export const GODOT_LOOT_TABLE_RESOURCE_SCRIPT = `class_name GodotLootTableResource
extends Resource

@export var id: String = ""
@export var rolls: int = 1
@export var entries: Array = []
@export var totalWeight: float = 0.0
@export var tags: Array = []
`;

export const GODOT_ITEM_RESOURCE_SCRIPT = `class_name GodotItemResource
extends Resource

@export var itemId: String = ""
@export var displayName: String = ""
@export var description: String = ""
@export var zoneId: String = ""
@export var localPosition: Dictionary = {}
@export var hidden: bool = false
@export var container: String = ""
@export var slot: String = ""
@export var rarity: String = ""
@export var statModifiers: Dictionary = {}
@export var resourceModifiers: Dictionary = {}
@export var grantedTags: Array = []
@export var grantedVerbs: Array = []
@export var iconAssetId: String = ""
@export var lootTableId: String = ""
`;

/** Map of `res://scripts/resources/*.gd` → GDScript body bundled into `contentPack.files`. */
export const RESOURCE_SCRIPT_FILES: Record<string, string> = {
    [RESOURCE_SCRIPT_PATHS.GodotZoneResource]: GODOT_ZONE_RESOURCE_SCRIPT,
    [RESOURCE_SCRIPT_PATHS.GodotDistrictResource]: GODOT_DISTRICT_RESOURCE_SCRIPT,
    [RESOURCE_SCRIPT_PATHS.GodotDialogueResource]: GODOT_DIALOGUE_RESOURCE_SCRIPT,
    [RESOURCE_SCRIPT_PATHS.GodotLootTableResource]: GODOT_LOOT_TABLE_RESOURCE_SCRIPT,
    [RESOURCE_SCRIPT_PATHS.GodotItemResource]: GODOT_ITEM_RESOURCE_SCRIPT,
};
