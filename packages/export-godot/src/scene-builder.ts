/**
 * scene-builder.ts — Compose converted data into Godot .tscn text format.
 *
 * Generates valid Godot 4 scene files that can be opened directly in the editor.
 * Format reference: https://docs.godotengine.org/en/stable/contributing/development/file_formats/tscn.html
 *
 * Scene tree structure:
 *   World (Node2D, y_sort_enabled)
 *   ├── Player (CharacterBody2D) — pawn at the default spawn; Camera2D child follows
 *   │   ├── CollisionShape2D
 *   │   ├── Camera2D
 *   │   └── Body (Polygon2D)
 *   ├── <TileLayer> (TileMapLayer) — image layers bake tile_map_data; color-only emit ColorRect cells
 *   ├── <ZoneName> (Node2D) — at zone origin, y_sort_enabled, z_index from elevation
 *   │   ├── Collision (StaticBody2D) — only when collisionType is void/hazard
 *   │   │   └── CollisionShape2D — RectangleShape2D covering the zone bounds
 *   │   ├── Navigation (NavigationRegion2D) — walkable interiors only; skipped for void/hazard
 *   │   ├── Entities/ (Node2D)
 *   │   │   └── <EntityName> (Node2D) — ColorRect + Label placeholder; sceneTemplate in metadata
 *   │   ├── Items/ (Node2D)
 *   │   │   └── <ItemName> (Marker2D) — ExtResource item/loot .tres + metadata
 *   │   ├── SpawnPoints/ (Node2D)
 *   │   │   └── <SpawnName> (Marker2D) — extra spawns only; default is the pawn
 *   │   └── Transitions/ (Node2D)
 *   │       └── <TransitionName> (Area2D + CollisionShape2D trigger)
 *   └── NavigationLinks/ (Node2D)
 *
 * Wave B-1: the scene ships a playable scaffold — per-cell wall collision,
 * per-zone navigation regions, a player CharacterBody2D with a following
 * Camera2D, and 2.5D y-sort / z-index — so a world-forge export opens in Godot
 * as a navigable, collidable, visible scene rather than a metadata-only graph.
 * Walkable interiors are not filled with a zone AABB StaticBody2D (that blocked
 * CharacterBody2D while navmesh said walk).
 */

import type { GodotZoneResource } from './convert-zones.js';
import type { GodotEntityManifest } from './convert-entities.js';
import type { GodotItemResource } from './convert-items.js';
import type { GodotNavigationLink } from './convert-connections.js';
import type { GodotSpawnMarker } from './convert-spawn-points.js';
import type { GodotTransitionNode } from './convert-transitions.js';
import { encodeTileMapData, cssHexToGodotColor, type GodotTileLayer } from './convert-tile-layers.js';
import type { GodotPropNode } from './convert-props.js';
import type { GodotMarketNode, GodotCraftingStation } from './convert-economy.js';
import type { GodotBuilding, GodotHub, GodotStronghold } from './convert-structures.js';
import type { GodotStratum, GodotStratumLink } from './convert-strata.js';
import type { GodotHazardPlacement } from './convert-hazards.js';
import type { GodotZoneGate } from './convert-gates.js';
import { sanitizeNodeName, uniqueSiblingName } from './node-naming.js';
import { DEFAULT_TILE_SIZE_PX } from './coordinate-transform.js';
import type { FidelityEntry } from './fidelity.js';
import { PLAYER_SCRIPT_PATH } from './godot-project.js';

/** Root-level siblings that must not collide with zone / tile-layer node names. */
export const RESERVED_ROOT_NODE_NAMES = [
    'Player',
    'Camera2D',
    'Props',
    'Markets',
    'CraftingStations',
    'Buildings',
    'Hubs',
    'Strongholds',
    'Strata',
    'StratumLinks',
    'Hazards',
    'NavigationLinks',
] as const;

export interface SceneBuildInput {
    projectName: string;
    /** Source project.id — used to derive a per-world scene uid. */
    projectId?: string;
    /** Optional uid prefix (default `wf`). */
    sceneUidPrefix?: string;
    /** Project map.tileSize; sizes TransitionShape. Defaults to DEFAULT_TILE_SIZE_PX. */
    tileSize?: number;
    /** Sink for root-name collision fidelity (mutated when provided). */
    fidelity?: FidelityEntry[];
    zones: GodotZoneResource[];
    entities: GodotEntityManifest;
    items: GodotItemResource[];
    navigationLinks: GodotNavigationLink[];
    spawnMarkers: GodotSpawnMarker[];
    transitions: GodotTransitionNode[];
    /** Tile layers → TileMapLayer nodes. Optional for back-compat with older callers. */
    tileLayers?: GodotTileLayer[];
    /** Prop placements → Node2D placeholders under a "Props" container. Optional. */
    props?: GodotPropNode[];
    /** Market nodes → Node2D under a "Markets" container (at zone centers). Optional. */
    markets?: GodotMarketNode[];
    /** Crafting stations → Node2D under a "CraftingStations" container. Optional. */
    craftingStations?: GodotCraftingStation[];
    /** Buildings → StaticBody2D footprints under a "Buildings" container. Optional. */
    buildings?: GodotBuilding[];
    /** Hubs → Node2D under a "Hubs" container (at zone centers). Optional. */
    hubs?: GodotHub[];
    /** Strongholds → Node2D under a "Strongholds" container (at zone centers). Optional. */
    strongholds?: GodotStronghold[];
    /** Vertical strata → Node2D under a "Strata" container (metadata). Optional. */
    strata?: GodotStratum[];
    /** Inter-stratum connectors → Node2D under a "StratumLinks" container. Optional. */
    stratumLinks?: GodotStratumLink[];
    /** zoneId → its stratum (id + z band) for stratum_id metadata + z_index banding. Optional. */
    zoneStrata?: Record<string, { stratumId: string; zBand: number }>;
    /** Hazard placements → Area2D regions under a "Hazards" container. Optional. */
    hazards?: GodotHazardPlacement[];
    /** zoneId → its entry gate, emitted as metadata on the zone node. Optional. */
    zoneGates?: Record<string, GodotZoneGate>;
    /** Stamped dialogue resources — ExtResource'd onto entities that reference them. */
    dialogues?: Array<{ id: string; resourcePath: string }>;
    /** Stamped loot tables — ExtResource'd onto items that reference them. */
    lootTables?: Array<{ id: string; resourcePath: string }>;
    /** Authored playerTemplate — copied onto the pawn as metadata when present. */
    playerTemplate?: {
        name?: string;
        baseStats?: Record<string, number>;
        baseResources?: Record<string, number>;
        spawnPointId?: string;
        tags?: string[];
        startingInventory?: string[];
    };
    /**
     * Stage join graph. ai-rpg-stage instances this scene and does not ship
     * `scripts/player.gd` or `world_data/*.tres`. Omit the play pawn, its
     * script, and every stamped .tres ExtResource. Zone nodes, gate metadata,
     * and tileset textures stay. The full Godot project export leaves this
     * false and still emits the pawn.
     */
    joinGraph?: boolean;
}

/** Godot CanvasItem z_index hard limits (RenderingServer.CANVAS_ITEM_Z_MIN/MAX). */
const Z_INDEX_MIN = -4096;
const Z_INDEX_MAX = 4096;

/**
 * Build the main world .tscn file content (Godot 4 text scene format).
 * This produces a single scene file with all zones as child nodes.
 */
export function buildWorldScene(input: SceneBuildInput): string {
    const lines: string[] = [];
    const zones = input.zones.map((z) => ({ ...z }));
    const tileLayers = (input.tileLayers ?? []).map((l) => ({ ...l }));
    uniquifyRootNodeNames(zones, tileLayers, input.fidelity);
    const resolvedTileSize =
        typeof input.tileSize === 'number' && Number.isFinite(input.tileSize) && input.tileSize > 0
            ? input.tileSize
            : DEFAULT_TILE_SIZE_PX;
    const effectiveInput: SceneBuildInput = { ...input, zones, tileLayers, tileSize: resolvedTileSize };
    // Tile resources — TileSet/TileSetAtlasSource sub-resources + tileset textures.
    // Entities are Node2D + ColorRect/Label; items/props are Marker2D; transitions
    // are Area2D placeholders (scene templates live in metadata) so a clean Godot
    // project does not need the PackedScenes this pack does not ship. Stamped
    // .tres paths (zones/items/dialogues/loot) ARE ExtResource'd — dual-channel.
    const joinGraph = input.joinGraph === true;
    const tileResources = collectTileResources(tileLayers);
    // A join graph must not declare .tres paths. Empty maps also stop the
    // zone/item loops from emitting ExtResource() lines for those paths.
    const dataResources = joinGraph ? emptyDataExtResources() : collectDataExtResources(effectiveInput);
    const playerScriptId = 'player_gd';
    const playerShapeId = 'PlayerShape';
    // Sub-resources (per-zone navigation polygons + optional void/hazard hulls).
    const subResources = collectSubResources(zones);
    // Building footprint collision shapes (one RectangleShape2D per building).
    const buildingShapes = collectBuildingShapes(input.buildings ?? []);
    // Hazard region collision shapes (one RectangleShape2D per hazard placement).
    const hazardShapes = collectHazardShapes(input.hazards ?? []);
    // Zone gravity override Area2D shapes (one RectangleShape2D per gravity zone).
    const gravityShapes = collectGravityShapes(zones);
    // Zone entry gate trigger Area2D shapes (one RectangleShape2D per gated zone; omitted on joinGraph).
    const gateShapes = joinGraph ? { blocks: [] as string[], shapeIdByZone: new Map<string, string>() } : collectGateShapes(zones, input.zoneGates);
    // Shared Area2D trigger shape so fallback transitions fire body_entered.
    const transitionShapes = collectTransitionShapes(
        input.transitions,
        resolvedTileSize,
    );
    const playerShape = joinGraph
        ? ''
        : collectPlayerShape(resolvedTileSize, playerShapeId);

    // Header — load_steps counts every ext + sub resource plus the implicit scene step.
    // Join graph: no player.gd, no .tres ExtResources, no PlayerShape.
    const pawnSteps = joinGraph ? 0 : dataResources.ext.length + 2;
    const loadSteps = tileResources.textures.length
        + pawnSteps
        + subResources.blocks.length + tileResources.subBlocks.length
        + buildingShapes.blocks.length + hazardShapes.length + gravityShapes.blocks.length
        + gateShapes.blocks.length
        + transitionShapes.length
        + 1;
    lines.push(`[gd_scene load_steps=${loadSteps} format=3${sceneUidAttribute(input.projectId, input.sceneUidPrefix)}]`);
    lines.push('');

    // External resource declarations — player script, stamped .tres Resources,
    // then tileset textures. PackedScene templates stay metadata (F-e17190f1).
    // The stage join graph keeps textures only.
    if (!joinGraph) {
        lines.push(`[ext_resource type="Script" path=${quoted(PLAYER_SCRIPT_PATH)} id="${playerScriptId}"]`);
        for (const res of dataResources.ext) {
            lines.push(`[ext_resource type="Resource" path=${quoted(res.path)} id="${res.id}"]`);
        }
    }
    for (const tex of tileResources.textures) {
        lines.push(`[ext_resource type="Texture2D" path=${quoted(tex.path)} id="${tex.id}"]`);
    }
    lines.push('');

    // Sub-resource declarations (must precede the nodes that reference them).
    for (const block of subResources.blocks) {
        lines.push(block);
        lines.push('');
    }
    for (const block of tileResources.subBlocks) {
        lines.push(block);
        lines.push('');
    }
    for (const block of buildingShapes.blocks) {
        lines.push(block);
        lines.push('');
    }
    for (const block of hazardShapes) {
        lines.push(block);
        lines.push('');
    }
    for (const block of gravityShapes.blocks) {
        lines.push(block);
        lines.push('');
    }
    for (const block of gateShapes.blocks) {
        lines.push(block);
        lines.push('');
    }
    for (const block of transitionShapes) {
        lines.push(block);
        lines.push('');
    }
    if (!joinGraph) {
        lines.push(playerShape);
        lines.push('');
    }

    // Root node — y-sort enabled so 2.5D depth ordering works out of the box.
    // F-00cf78db: the identical gap convert-zones.ts:116 had — a project name
    // that sanitizes to '' used to produce a scene root itself named "".
    lines.push(`[node name="${sanitizeNodeName(input.projectName) || 'World'}" type="Node2D"]`);
    lines.push('y_sort_enabled = true');
    lines.push('');

    const defaultSpawn = pickDefaultSpawn(input.spawnMarkers);
    if (!joinGraph) {
        emitPlayerPawn(lines, effectiveInput, playerScriptId, playerShapeId, defaultSpawn);
    }

    // Tile layers — TileMapLayer nodes (ground art) parented to the root. Image-
    // backed layers carry baked tile_map_data cells; color-only layers emit
    // ColorRect children from the same cells that land on pack.json.
    lines.push(...emitTileMapLayers(tileLayers, tileResources.tileSetIdByLayer, tileResources.wallRectIdByLayer));

    // Zone nodes
    for (const zone of zones) {
        const ids = subResources.idsByZone.get(zone.id);
        const { w, h } = zoneExtent(zone);

        const gate = input.zoneGates && Object.prototype.hasOwnProperty.call(input.zoneGates, zone.id)
            ? input.zoneGates[zone.id]
            : undefined;
        const zoneGroupAttr = gate ? ' groups=["wf_gated_zones"]' : '';
        lines.push(`[node name="${zone.nodeName}" type="Node2D" parent="."${zoneGroupAttr}]`);
        lines.push(`position = Vector2(${zone.position.x}, ${zone.position.y})`);
        lines.push('y_sort_enabled = true');
        // z_index: a stratum (if any) sets the coarse absolute band so cross-level
        // draw order is correct; elevation refines within the band. Without a
        // stratum we keep the legacy elevation-only behaviour untouched.
        const zoneStratum = input.zoneStrata && Object.prototype.hasOwnProperty.call(input.zoneStrata, zone.id)
            ? input.zoneStrata[zone.id]
            : undefined;
        const elevZ = zone.elevation !== undefined ? Math.round(zone.elevation) : 0;
        if (zoneStratum) {
            lines.push(`z_index = ${clampZ(zoneStratum.zBand + elevZ)}`);
            lines.push('z_as_relative = false');
        } else if (zone.elevation !== undefined) {
            lines.push(`z_index = ${clampZ(elevZ)}`);
        }
        lines.push(`metadata/zone_id = ${quoted(zone.id)}`);
        const zoneResId = dataResources.zoneId.get(zone.id);
        if (zoneResId) lines.push(`metadata/zone_resource = ExtResource("${zoneResId}")`);
        if (zoneStratum) lines.push(`metadata/stratum_id = ${quoted(zoneStratum.stratumId)}`);
        lines.push(`metadata/description = ${quoted(zone.description)}`);
        lines.push(`metadata/light = ${zone.light}`);
        lines.push(`metadata/noise = ${zone.noise}`);
        if (zone.elevation !== undefined) lines.push(`metadata/elevation = ${zone.elevation}`);
        if (zone.parentDistrictId) lines.push(`metadata/district_id = ${quoted(zone.parentDistrictId)}`);
        if (zone.collisionType) lines.push(`metadata/collision_type = ${quoted(zone.collisionType)}`);
        if (zone.skylineRef) lines.push(`metadata/skyline_ref = ${quoted(zone.skylineRef)}`);
        if (zone.physicsMode) lines.push(`metadata/physics_mode = ${quoted(zone.physicsMode)}`);
        if (zone.timeOfDay) lines.push(`metadata/time_of_day = ${quoted(zone.timeOfDay)}`);
        if (zone.gravityOverride !== undefined) lines.push(`metadata/gravity_override = ${zone.gravityOverride}`);
        if (zone.gravityDirection) lines.push(`metadata/gravity_direction = ${quoted(zone.gravityDirection)}`);
        if (zone.parallaxLayers && zone.parallaxLayers.length > 0) {
            lines.push(`metadata/parallax_count = ${zone.parallaxLayers.length}`);
            lines.push(`metadata/parallax_layers = ${quoted(JSON.stringify(zone.parallaxLayers))}`);
        }
        // Gate metadata belongs on THIS node. emitZoneVisualRuntime opens a
        // Light child; a property line after that header sticks to the light,
        // and the stage then reads an empty reason off the zone.
        if (gate) {
            lines.push(`metadata/entry_gate = ${quoted(gate.conditions.join(';'))}`);
            lines.push(`metadata/entry_gate_mode = ${quoted(gate.mode)}`);
            if (gate.reason) lines.push(`metadata/entry_gate_reason = ${quoted(gate.reason)}`);
        }
        lines.push('');
        emitZoneVisualRuntime(lines, zone, w, h, gravityShapes.shapeIdByZone.get(zone.id));

        const gateShapeId = gateShapes.shapeIdByZone.get(zone.id);
        if (gate && gateShapeId) {
            lines.push(`[node name="EntryGate" type="Area2D" parent="${zone.nodeName}" groups=["wf_gate_areas"]]`);
            lines.push(`metadata/zone_id = ${quoted(zone.id)}`);
            lines.push(`metadata/entry_gate = ${quoted(gate.conditions.join(';'))}`);
            lines.push(`metadata/entry_gate_mode = ${quoted(gate.mode)}`);
            if (gate.reason) lines.push(`metadata/entry_gate_reason = ${quoted(gate.reason)}`);
            lines.push('');
            lines.push(`[node name="Region" type="CollisionShape2D" parent="${zone.nodeName}/EntryGate"]`);
            lines.push(`position = Vector2(${w / 2}, ${h / 2})`);
            lines.push(`shape = SubResource("${gateShapeId}")`);
            lines.push('');
        }

        // Collision — top-down walkable interiors must NOT get a filled AABB
        // StaticBody2D (default layer/mask 1 blocked CharacterBody2D from the
        // walkable interior while NavigationRegion2D said walk). Walls come
        // from per-cell tile collision. Void/hazard honour collisionType with
        // a solid hull covering the extent — not "zone edges".
        if (ids?.rect) {
            lines.push(`[node name="Collision" type="StaticBody2D" parent="${zone.nodeName}"]`);
            lines.push('');
            lines.push(`[node name="CollisionShape2D" type="CollisionShape2D" parent="${zone.nodeName}/Collision"]`);
            lines.push(`position = Vector2(${w / 2}, ${h / 2})`);
            lines.push(`shape = SubResource("${ids.rect}")`);
            lines.push('');
        }

        if (ids?.nav) {
            // Navigation — a rectangular navmesh so NPCs/the player can path
            // within the zone. Void/hazard hulls skip this: a covering
            // NavigationRegion2D would say walk while physics says solid.
            lines.push(`[node name="Navigation" type="NavigationRegion2D" parent="${zone.nodeName}"]`);
            lines.push(`navigation_polygon = SubResource("${ids.nav}")`);
            lines.push('');
        }

        // Entities container
        const zoneEntities = Object.prototype.hasOwnProperty.call(input.entities.byZone, zone.id)
            ? input.entities.byZone[zone.id]
            : [];
        if (zoneEntities.length > 0) {
            lines.push(`[node name="Entities" type="Node2D" parent="${zone.nodeName}"]`);
            lines.push('');
            const entityTileSize = resolvedTileSize;
            for (const entity of zoneEntities) {
                // Node2D placeholder — sceneTemplate is metadata, not an
                // ExtResource this pack does not ship (F-e17190f1). A ColorRect
                // + Label child make F6 / the 2D editor show the actor.
                const parentPath = `${zone.nodeName}/Entities`;
                lines.push(`[node name="${entity.nodeName}" type="Node2D" parent="${parentPath}"]`);
                lines.push(`position = Vector2(${entity.localPosition.x}, ${entity.localPosition.y})`);
                lines.push(`metadata/entity_id = ${quoted(entity.entityId)}`);
                lines.push(`metadata/role = ${quoted(entity.role)}`);
                if (entity.sceneTemplate) lines.push(`metadata/scene_template = ${quoted(entity.sceneTemplate)}`);
                if (entity.displayName) lines.push(`metadata/display_name = ${quoted(entity.displayName)}`);
                if (entity.factionId) lines.push(`metadata/faction_id = ${quoted(entity.factionId)}`);
                if (entity.dialogueId) {
                    lines.push(`metadata/dialogue_id = ${quoted(entity.dialogueId)}`);
                    const dlgResId = dataResources.dialogueId.get(entity.dialogueId);
                    if (dlgResId) lines.push(`metadata/dialogue_resource = ExtResource("${dlgResId}")`);
                }
                if (entity.spawnCondition) lines.push(`metadata/spawn_condition = ${quoted(entity.spawnCondition)}`);
                if (entity.spriteAssetId) lines.push(`metadata/sprite_asset_id = ${quoted(entity.spriteAssetId)}`);
                if (entity.portraitAssetId) lines.push(`metadata/portrait_asset_id = ${quoted(entity.portraitAssetId)}`);
                lines.push('');
                emitEntityPlaceholder(lines, `${parentPath}/${entity.nodeName}`, entity.role, entity.displayName, entityTileSize);
            }
        }

        // Items container
        const zoneItems = input.items.filter((i) => i.zoneId === zone.id);
        if (zoneItems.length > 0) {
            lines.push(`[node name="Items" type="Node2D" parent="${zone.nodeName}"]`);
            lines.push('');
            for (const item of zoneItems) {
                lines.push(`[node name="${item.nodeName}" type="Marker2D" parent="${zone.nodeName}/Items"]`);
                lines.push(`position = Vector2(${item.localPosition.x}, ${item.localPosition.y})`);
                lines.push(`metadata/item_id = ${quoted(item.itemId)}`);
                const itemResId = item.resourcePath ? dataResources.itemByPath.get(item.resourcePath) : undefined;
                if (itemResId) lines.push(`metadata/item_resource = ExtResource("${itemResId}")`);
                if (item.displayName) lines.push(`metadata/display_name = ${quoted(item.displayName)}`);
                lines.push(`metadata/hidden = ${item.hidden}`);
                // slot/rarity/container all route through escapeGodot(), matching
                // display_name two lines above — item.container in particular is
                // authored free text (packages/schema/src/entities.ts declares it
                // `container?: string`, not a closed union like slot/rarity), and a
                // literal '"' in it used to reach this line unescaped.
                if (item.slot) lines.push(`metadata/slot = ${quoted(item.slot)}`);
                if (item.rarity) lines.push(`metadata/rarity = ${quoted(item.rarity)}`);
                if (item.container) lines.push(`metadata/container = ${quoted(item.container)}`);
                if (item.lootTableId) {
                    lines.push(`metadata/loot_table_id = ${quoted(item.lootTableId)}`);
                    const lootResId = dataResources.lootId.get(item.lootTableId);
                    if (lootResId) lines.push(`metadata/loot_resource = ExtResource("${lootResId}")`);
                }
                lines.push('');
            }
        }

        // Spawn points — extra markers only. The default spawn is the player pawn.
        const zoneSpawns = input.spawnMarkers.filter(
            (s) => s.zoneId === zone.id && s.id !== defaultSpawn?.id,
        );
        if (zoneSpawns.length > 0) {
            lines.push(`[node name="SpawnPoints" type="Node2D" parent="${zone.nodeName}"]`);
            lines.push('');
            for (const sp of zoneSpawns) {
                lines.push(`[node name="${sp.nodeName}" type="Marker2D" parent="${zone.nodeName}/SpawnPoints"]`);
                lines.push(`position = Vector2(${sp.localPosition.x}, ${sp.localPosition.y})`);
                lines.push(`metadata/spawn_id = ${quoted(sp.id)}`);
                lines.push(`metadata/is_default = ${sp.isDefault}`);
                lines.push('');
            }
        }

        // Transitions
        const zoneTransitions = input.transitions.filter((t) => t.zoneId === zone.id);
        if (zoneTransitions.length > 0) {
            lines.push(`[node name="Transitions" type="Node2D" parent="${zone.nodeName}"]`);
            lines.push('');
            for (const tr of zoneTransitions) {
                // Textureless Area2D placeholder with an inline trigger shape so
                // body_entered fires without a PackedScene this pack does not ship.
                lines.push(`[node name="${tr.nodeName}" type="Area2D" parent="${zone.nodeName}/Transitions"]`);
                lines.push(`position = Vector2(${tr.localPosition.x}, ${tr.localPosition.y})`);
                lines.push(`metadata/transition_id = ${quoted(tr.id)}`);
                lines.push(`metadata/target_zone = ${quoted(tr.targetZoneId)}`);
                lines.push(`metadata/type = ${quoted(tr.type)}`);
                if (tr.sceneTemplate) lines.push(`metadata/scene_template = ${quoted(tr.sceneTemplate)}`);
                if (tr.label) lines.push(`metadata/label = ${quoted(tr.label)}`);
                if (tr.animation) lines.push(`metadata/animation = ${quoted(tr.animation)}`);
                if (tr.durationSeconds !== undefined) lines.push(`metadata/duration = ${tr.durationSeconds}`);
                lines.push('');
                lines.push(`[node name="Trigger" type="CollisionShape2D" parent="${zone.nodeName}/Transitions/${tr.nodeName}"]`);
                lines.push(`shape = SubResource("TransitionShape")`);
                lines.push('');
            }
        }
    }

    // Props — placed furniture/objects as Marker2D gizmos under a root
    // "Props" container, carrying definition data as metadata (no PackedScene
    // ExtResource — the runtime binds the sprite from image_path).
    const props = input.props ?? [];
    if (props.length > 0) {
        lines.push(`[node name="Props" type="Node2D" parent="."]`);
        lines.push('');
        for (const p of props) {
            lines.push(`[node name="${p.nodeName}" type="Marker2D" parent="Props"]`);
            lines.push(`position = Vector2(${p.position.x}, ${p.position.y})`);
            lines.push(`metadata/prop_id = ${quoted(p.id)}`);
            lines.push(`metadata/prop_def = ${quoted(p.propId)}`);
            if (p.displayName) lines.push(`metadata/display_name = ${quoted(p.displayName)}`);
            lines.push(`metadata/walkable = ${p.walkable}`);
            lines.push(`metadata/interactable = ${p.interactable}`);
            lines.push(`metadata/width = ${p.width}`);
            lines.push(`metadata/height = ${p.height}`);
            if (p.imagePath) lines.push(`metadata/image_path = ${quoted(p.imagePath)}`);
            if (p.godotPath) lines.push(`metadata/godot_path = ${quoted(p.godotPath)}`);
            if (p.zoneId) lines.push(`metadata/zone_id = ${quoted(p.zoneId)}`);
            lines.push('');
        }
    }

    // Town economy — market nodes + crafting stations as Node2D placeholders at
    // their zone centers, with economic data as metadata (the runtime drives
    // shop/crafting behavior from these + the content pack).
    const markets = input.markets ?? [];
    if (markets.length > 0) {
        lines.push(`[node name="Markets" type="Node2D" parent="."]`);
        lines.push('');
        for (const m of markets) {
            lines.push(`[node name="${m.nodeName}" type="Marker2D" parent="Markets"]`);
            lines.push(`position = Vector2(${m.position.x}, ${m.position.y})`);
            lines.push(`metadata/market_id = ${quoted(m.id)}`);
            lines.push(`metadata/zone_id = ${quoted(m.zoneId)}`);
            lines.push(`metadata/supply_categories = ${quoted(m.supplyCategories.join(','))}`);
            lines.push(`metadata/price_modifier = ${m.priceModifier}`);
            lines.push(`metadata/contraband = ${m.contrabandAvailable}`);
            if (m.merchantEntityId) lines.push(`metadata/merchant_entity_id = ${quoted(m.merchantEntityId)}`);
            lines.push('');
        }
    }

    const craftingStations = input.craftingStations ?? [];
    if (craftingStations.length > 0) {
        lines.push(`[node name="CraftingStations" type="Node2D" parent="."]`);
        lines.push('');
        for (const c of craftingStations) {
            lines.push(`[node name="${c.nodeName}" type="Marker2D" parent="CraftingStations"]`);
            lines.push(`position = Vector2(${c.position.x}, ${c.position.y})`);
            lines.push(`metadata/station_id = ${quoted(c.id)}`);
            lines.push(`metadata/zone_id = ${quoted(c.zoneId)}`);
            lines.push(`metadata/station_type = ${quoted(c.stationType)}`);
            lines.push(`metadata/recipes = ${quoted(c.availableRecipes.join(','))}`);
            lines.push('');
        }
    }

    // Town structures — buildings export as StaticBody2D footprints (tile-sized
    // collision rect) at their footprint origin; hubs + strongholds export as
    // Node2D placeholders at their zone centers. All carry their data as metadata.
    const buildings = input.buildings ?? [];
    if (buildings.length > 0) {
        lines.push(`[node name="Buildings" type="Node2D" parent="."]`);
        lines.push('');
        for (const b of buildings) {
            const rectId = buildingShapes.rectIdByBuilding.get(b.id);
            lines.push(`[node name="${b.nodeName}" type="StaticBody2D" parent="Buildings"]`);
            lines.push(`position = Vector2(${b.position.x}, ${b.position.y})`);
            lines.push(`metadata/building_id = ${quoted(b.id)}`);
            lines.push(`metadata/name = ${quoted(b.name)}`);
            lines.push(`metadata/building_type = ${quoted(b.buildingType)}`);
            lines.push(`metadata/footprint_tiles = ${quoted(`${b.widthTiles}x${b.heightTiles}`)}`);
            if (b.zoneId) lines.push(`metadata/zone_id = ${quoted(b.zoneId)}`);
            if (b.interiorZoneId) lines.push(`metadata/interior_zone_id = ${quoted(b.interiorZoneId)}`);
            lines.push('');
            if (rectId) {
                lines.push(`[node name="Footprint" type="CollisionShape2D" parent="Buildings/${b.nodeName}"]`);
                lines.push(`position = Vector2(${b.footprint.w / 2}, ${b.footprint.h / 2})`);
                lines.push(`shape = SubResource("${rectId}")`);
                lines.push('');
            }
        }
    }

    const hubs = input.hubs ?? [];
    if (hubs.length > 0) {
        lines.push(`[node name="Hubs" type="Node2D" parent="."]`);
        lines.push('');
        for (const h of hubs) {
            lines.push(`[node name="${h.nodeName}" type="Marker2D" parent="Hubs"]`);
            lines.push(`position = Vector2(${h.position.x}, ${h.position.y})`);
            lines.push(`metadata/hub_id = ${quoted(h.id)}`);
            lines.push(`metadata/name = ${quoted(h.name)}`);
            lines.push(`metadata/zone_id = ${quoted(h.zoneId)}`);
            lines.push(`metadata/hub_type = ${quoted(h.hubType)}`);
            lines.push(`metadata/services = ${quoted(h.serviceTypes.join(','))}`);
            lines.push(`metadata/connected_zones = ${quoted(h.connectedZoneIds.join(','))}`);
            lines.push('');
        }
    }

    const strongholds = input.strongholds ?? [];
    if (strongholds.length > 0) {
        lines.push(`[node name="Strongholds" type="Node2D" parent="."]`);
        lines.push('');
        for (const s of strongholds) {
            lines.push(`[node name="${s.nodeName}" type="Marker2D" parent="Strongholds"]`);
            lines.push(`position = Vector2(${s.position.x}, ${s.position.y})`);
            lines.push(`metadata/stronghold_id = ${quoted(s.id)}`);
            lines.push(`metadata/name = ${quoted(s.name)}`);
            lines.push(`metadata/zone_id = ${quoted(s.zoneId)}`);
            if (s.factionId) lines.push(`metadata/faction_id = ${quoted(s.factionId)}`);
            lines.push(`metadata/defense_level = ${s.defenseLevel}`);
            lines.push(`metadata/garrison = ${quoted(s.garrisonEntityIds.join(','))}`);
            lines.push('');
        }
    }

    // World modeling — vertical strata + their connectors as Node2D placeholders
    // with metadata. Zones carry stratum_id + a z_index band (emitted above); the
    // runtime drives per-level visibility/navigation from this metadata.
    const strata = input.strata ?? [];
    if (strata.length > 0) {
        lines.push(`[node name="Strata" type="Node2D" parent="."]`);
        lines.push('');
        for (const s of strata) {
            lines.push(`[node name="${s.nodeName}" type="Marker2D" parent="Strata"]`);
            lines.push(`metadata/stratum_id = ${quoted(s.id)}`);
            lines.push(`metadata/name = ${quoted(s.name)}`);
            lines.push(`metadata/order = ${s.order}`);
            lines.push(`metadata/z_band = ${s.zBand}`);
            if (s.zRange) {
                lines.push(`metadata/z_floor = ${s.zRange.floor}`);
                lines.push(`metadata/z_ceiling = ${s.zRange.ceiling}`);
            }
            lines.push(`metadata/visible_strata = ${quoted(s.visibleStrata.join(','))}`);
            lines.push('');
        }
    }

    const stratumLinks = input.stratumLinks ?? [];
    if (stratumLinks.length > 0) {
        lines.push(`[node name="StratumLinks" type="Node2D" parent="."]`);
        lines.push('');
        for (const l of stratumLinks) {
            lines.push(`[node name="${l.nodeName}" type="Marker2D" parent="StratumLinks"]`);
            lines.push(`position = Vector2(${l.position.x}, ${l.position.y})`);
            lines.push(`metadata/link_id = ${quoted(l.id)}`);
            lines.push(`metadata/from_stratum = ${quoted(l.fromStratumId)}`);
            lines.push(`metadata/to_stratum = ${quoted(l.toStratumId)}`);
            if (l.fromZoneId) lines.push(`metadata/from_zone = ${quoted(l.fromZoneId)}`);
            if (l.toZoneId) lines.push(`metadata/to_zone = ${quoted(l.toZoneId)}`);
            lines.push(`metadata/bidirectional = ${l.bidirectional}`);
            lines.push(`metadata/link_type = ${quoted(l.linkType)}`);
            lines.push('');
        }
    }

    // Typed hazards — one Area2D per (zone, hazard) covering the zone, with an
    // inline zone-sized CollisionShape2D and the hazard data as metadata. The
    // runtime applies effects on body_entered from the metadata.
    const hazards = input.hazards ?? [];
    if (hazards.length > 0) {
        lines.push(`[node name="Hazards" type="Node2D" parent="."]`);
        lines.push('');
        for (let i = 0; i < hazards.length; i++) {
            const hz = hazards[i];
            lines.push(`[node name="${hz.nodeName}" type="Area2D" parent="Hazards" groups=["wf_hazards"]]`);
            lines.push(`position = Vector2(${hz.position.x}, ${hz.position.y})`);
            lines.push(`metadata/hazard_id = ${quoted(hz.hazardId)}`);
            lines.push(`metadata/zone_id = ${quoted(hz.zoneId)}`);
            lines.push(`metadata/trigger = ${quoted(hz.trigger)}`);
            lines.push(`metadata/move_cost_delta = ${hz.moveCostDelta}`);
            lines.push(`metadata/passable = ${quoted(hz.passable)}`);
            lines.push(`metadata/blocks_vision = ${hz.blocksVision}`);
            lines.push(`metadata/effect_count = ${hz.effectCount}`);
            lines.push(`metadata/effects = ${quoted(hz.effects)}`);
            if (hz.name) lines.push(`metadata/name = ${quoted(hz.name)}`);
            if (hz.tags && hz.tags.length > 0) lines.push(`metadata/tags = ${quoted(hz.tags.join(','))}`);
            if (hz.weatherConditions && hz.weatherConditions.length > 0) {
                lines.push(`metadata/weather_conditions = ${quoted(hz.weatherConditions.join(','))}`);
            }
            if (hz.immuneTags && hz.immuneTags.length > 0) {
                lines.push(`metadata/immune_tags = ${quoted(hz.immuneTags.join(','))}`);
            }
            lines.push('');
            lines.push(`[node name="Region" type="CollisionShape2D" parent="Hazards/${hz.nodeName}"]`);
            lines.push(`shape = SubResource("HazardShape_${i}")`);
            lines.push('');
        }
    }

    // Navigation links as metadata on root. Skip links whose from/to zone is a
    // filled hull — a door into a pit must not stay a walkable NavigationLink2D.
    const solidZoneIds = new Set(zones.filter(zoneFillsCollision).map((z) => z.id));
    const walkableLinks = input.navigationLinks.filter(
        (link) => !solidZoneIds.has(link.fromZoneId) && !solidZoneIds.has(link.toZoneId),
    );
    if (walkableLinks.length > 0) {
        lines.push(`[node name="NavigationLinks" type="Node2D" parent="."]`);
        lines.push('');
        for (let i = 0; i < walkableLinks.length; i++) {
            const link = walkableLinks[i];
            lines.push(`[node name="Link_${i}" type="NavigationLink2D" parent="NavigationLinks"]`);
            lines.push(`start_position = Vector2(${link.startPosition.x}, ${link.startPosition.y})`);
            lines.push(`end_position = Vector2(${link.endPosition.x}, ${link.endPosition.y})`);
            lines.push(`bidirectional = ${link.bidirectional}`);
            lines.push(`metadata/from_zone = ${quoted(link.fromZoneId)}`);
            lines.push(`metadata/to_zone = ${quoted(link.toZoneId)}`);
            lines.push(`metadata/kind = ${quoted(link.kind)}`);
            lines.push(`metadata/transition_mode = ${quoted(link.transitionMode)}`);
            if (link.label) lines.push(`metadata/label = ${quoted(link.label)}`);
            if (link.condition) lines.push(`metadata/condition = ${quoted(link.condition)}`);
            lines.push('');
        }
    }

    return assertParseable(lines.join('\n'));
}

/**
 * A `[node ...]` header must fully tokenize as `[node` + one-or-more
 * space-separated `key="value"` / `key=Bareword(args)` attributes + `]`.
 * Godot's tag-header parser shares the same string-literal grammar as an
 * ordinary `key = value` property line, so a value cannot itself contain a
 * raw, unescaped `"` — that would end the string early and desync the rest
 * of the tag. This regex is deliberately a full-line, anchored tokenizer
 * (not a substring search): `[node name="Big_"Boss"_Tony" type="Node2D"
 * parent="."]` has six quotes, evenly balanced, and would pass any check
 * that merely counts them — it does NOT pass this one, because after the
 * `name=` value is forced to close at the first unescaped `"` (matching
 * only `"Big_"`), the remaining `Boss"_Tony" type="Node2D" parent="."`
 * cannot tokenize as further ` key="value"` attributes followed by `]`.
 */
const NODE_HEADER_RE = /^\[node(?: [A-Za-z_][A-Za-z0-9_]*=(?:"(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_]*\([^()]*\)|\[(?:"(?:[^"\\]|\\.)*"(?:,\s*"(?:[^"\\]|\\.)*")*)?\]))+\]$/;
const GD_SCENE_HEADER_RE = /^\[gd_scene(?: [A-Za-z_][A-Za-z0-9_]*=(?:"(?:[^"\\]|\\.)*"|\d+))+\]$/;
const EXT_RESOURCE_HEADER_RE = /^\[ext_resource(?: [A-Za-z_][A-Za-z0-9_]*=(?:"(?:[^"\\]|\\.)*"|\d+))+\]$/;
const SUB_RESOURCE_HEADER_RE = /^\[sub_resource(?: [A-Za-z_][A-Za-z0-9_]*=(?:"(?:[^"\\]|\\.)*"|\d+))+\]$/;

/**
 * Matches one `key="value"` attribute inside a `[node ...]` header line. Used
 * ONLY after NODE_HEADER_RE has already accepted the line as well-formed — it
 * narrows *which* well-formed headers are still unsafe to load, it does not
 * re-decide well-formedness. See the THIRD defect class in assertParseable's
 * doc comment below (F-00cf78db): a zero-length quoted value is syntactically
 * legal to NODE_HEADER_RE but semantically catastrophic to the real engine.
 */
const NODE_ATTR_RE = /([A-Za-z_][A-Za-z0-9_]*)="((?:[^"\\]|\\.)*)"/g;

/**
 * Refuse to return a scene Godot cannot parse.
 *
 * ⚠ MEASURED, not defensive programming. `metadata/hidden = ${item.hidden}` was
 * emitted unguarded, and for a world that omitted that field the exporter produced
 * a `.tscn` containing the literal token `undefined`. Godot's answer is
 * `Parse Error ... [Resource file res://…world.tscn:85]` and a total refusal to load
 * the scene — so an export that reported `success: true` produced a file no engine
 * could open. The 36-assertion engine smoke never caught it because its proof world
 * happens to author every field it touches.
 *
 * A JS template literal turns `undefined`, `null`, `NaN`, `Infinity` and
 * `-Infinity` into tokens that look like values, and there is no shape of
 * authored input for which any of them is a correct thing to write. So
 * rather than guard the sites one at a time and miss one — which is exactly
 * what happened here, and again in the fixture generator's own count — the
 * assembled text is checked once at the only place it can escape.
 *
 * A SECOND, structurally different defect class lives one level up: an
 * unescaped `"` inside a node NAME (as opposed to a bare token as a property
 * VALUE) corrupts a `[node name="..."]` tag header without ever producing a
 * bare undefined/null/NaN/Infinity token — the bare-token regex above cannot
 * see it, by construction, no matter how it is extended. Every node name
 * reaching this function is expected to have already gone through
 * `sanitizeNodeName()` (node-naming.ts), which strips the character that
 * causes this; the check here is the backstop for anything that reaches
 * `buildWorldScene` without going through that sanitizer.
 *
 * A THIRD defect class (F-00cf78db) is a well-formed header that is still
 * unsafe: `name=""` / `parent=""` — a zero-length quoted attribute value —
 * tokenizes as perfectly legal to NODE_HEADER_RE (it never claimed to reject
 * an empty string, only an unescaped one), so neither check above fires.
 * Godot's response to it is not a parse error: `parent=""` crashes the real
 * engine outright (`CrashHandlerException: Program crashed with signal 11`,
 * verified against the real, installed Godot 4.7.stable engine) inside its
 * own resource loader, before any script runs — strictly worse than the
 * "refuses to load" failure mode the other two checks guard against. Every
 * name/parent value reaching this function is expected to have already gone
 * through a sanitizer with a non-empty fallback (e.g. `sanitizeNodeName(x) ||
 * 'Node'`, the pattern every converter in this package uses); this is the
 * backstop for anything that reaches `buildWorldScene` without one.
 *
 * Throwing is the right failure: `exportToGodot` catches converter throws and returns
 * a structured `{ success: false, errors }`, so the caller gets a named refusal
 * instead of a broken file.
 */
const BARE_JS_VALUE_TOKENS = new Set(['undefined', 'null', 'NaN', 'Infinity', '-Infinity']);
const GODOT_VALUE_CONSTRUCTORS = new Set([
    'Vector2',
    'Vector2i',
    'Color',
    'PackedVector2Array',
    'PackedInt32Array',
    'PackedByteArray',
]);
const BARE_TOKEN_IN_ARGS_RE = /\b(?:undefined|null|NaN|Infinity)\b/;

function hasBareJsValueToken(line: string): boolean {
    if (line.startsWith('[')) return false;
    const eqIdx = line.indexOf('=');
    if (eqIdx < 0) return false;
    const rhs = line.slice(eqIdx + 1).trim();
    if (!rhs || rhs.startsWith('"')) return false;
    if (BARE_JS_VALUE_TOKENS.has(rhs)) return true;
    const openParen = rhs.indexOf('(');
    if (openParen <= 0) return false;
    const ctor = rhs.slice(0, openParen).trim();
    if (!GODOT_VALUE_CONSTRUCTORS.has(ctor)) return false;
    const closeParen = rhs.indexOf(')', openParen + 1);
    const args = closeParen >= 0 ? rhs.slice(openParen + 1, closeParen) : rhs.slice(openParen + 1);
    return BARE_TOKEN_IN_ARGS_RE.test(args);
}

function assertParseable(scene: string): string {
    const bareTokenOffenders: string[] = [];
    const malformedHeaderOffenders: string[] = [];
    const malformedTagHeaderOffenders: string[] = [];
    const emptyAttrOffenders: string[] = [];
    const malformedQuotedOffenders: string[] = [];
    const lines = scene.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Only the VALUE side: the words are legal inside a quoted string, and a zone
        // legitimately named "The Undefined Berth" must not trip this.
        if (hasBareJsValueToken(line)) {
            bareTokenOffenders.push(`line ${i + 1}: ${line}`);
            continue;
        }
        // Property lines whose first value token is a quoted string must be a
        // well-formed Godot string literal (escapes allowed; raw " is not).
        if (/^[A-Za-z_][\w/]*\s*=\s*"/.test(line) && !/^[A-Za-z_][\w/]*\s*=\s*"(?:[^"\\]|\\.)*"\s*$/.test(line)) {
            malformedQuotedOffenders.push(`line ${i + 1}: ${line}`);
            continue;
        }
        if (line.startsWith('[gd_scene ')) {
            if (!GD_SCENE_HEADER_RE.test(line)) {
                malformedTagHeaderOffenders.push(`line ${i + 1}: [gd_scene ...] — ${line}`);
            }
            continue;
        }
        if (line.startsWith('[ext_resource ')) {
            if (!EXT_RESOURCE_HEADER_RE.test(line)) {
                malformedTagHeaderOffenders.push(`line ${i + 1}: [ext_resource ...] — ${line}`);
            }
            continue;
        }
        if (line.startsWith('[sub_resource ')) {
            if (!SUB_RESOURCE_HEADER_RE.test(line)) {
                malformedTagHeaderOffenders.push(`line ${i + 1}: [sub_resource ...] — ${line}`);
            }
            continue;
        }
        if (line.startsWith('[node ')) {
            if (!NODE_HEADER_RE.test(line)) {
                malformedHeaderOffenders.push(`line ${i + 1}: ${line}`);
            } else {
                // Well-formed per NODE_HEADER_RE, but name="" / parent="" is a
                // distinct, semantically fatal defect that tokenizer accepts
                // (see the THIRD defect class above) — check each attribute
                // value the header actually carries.
                NODE_ATTR_RE.lastIndex = 0;
                let attr: RegExpExecArray | null;
                while ((attr = NODE_ATTR_RE.exec(line))) {
                    if ((attr[1] === 'name' || attr[1] === 'parent') && attr[2] === '') {
                        emptyAttrOffenders.push(`line ${i + 1}: ${attr[1]}="" — ${line}`);
                    }
                }
            }
        }
    }
    if (bareTokenOffenders.length > 0) {
        throw new Error(
            `refusing to emit an unparseable scene: ${bareTokenOffenders.length} propert`
            + `${bareTokenOffenders.length === 1 ? 'y' : 'ies'} would be written as a bare `
            + `undefined/null/NaN/Infinity/-Infinity, which Godot rejects with a parse error and a total `
            + `refusal to load the scene.\n  ${bareTokenOffenders.join('\n  ')}\n`
            + '  Fix: author the missing field, or omit the metadata line entirely — '
            + 'a scene missing a key loads fine, a scene containing `undefined` does not.',
        );
    }
    if (malformedTagHeaderOffenders.length > 0) {
        throw new Error(
            `refusing to emit an unparseable scene: ${malformedTagHeaderOffenders.length} `
            + `resource/scene header${malformedTagHeaderOffenders.length === 1 ? '' : 's'} ([gd_scene]/[ext_resource]/[sub_resource]) `
            + `would not parse as a well-formed tag — almost always an unescaped '"' or injected whitespace/newline `
            + `inside a header attribute.\n  ${malformedTagHeaderOffenders.join('\n  ')}\n`
            + '  Fix: sanitize header attributes via sanitizeNodeName() (node-naming.ts) or quoted() before they '
            + 'reach buildWorldScene.',
        );
    }
    if (malformedHeaderOffenders.length > 0) {
        throw new Error(
            `refusing to emit an unparseable scene: ${malformedHeaderOffenders.length} `
            + `[node ...] header${malformedHeaderOffenders.length === 1 ? '' : 's'} would not parse as a `
            + `well-formed tag — almost always an unescaped '"' inside a node name, which Godot's tag-header `
            + `tokenizer reads as ending the name's value early, desyncing the rest of the tag. Godot rejects `
            + `this with a parse error and a total refusal to load the scene.\n  ${malformedHeaderOffenders.join('\n  ')}\n`
            + '  Fix: the offending name must be produced by sanitizeNodeName() (node-naming.ts) before it '
            + 'reaches buildWorldScene.',
        );
    }
    if (emptyAttrOffenders.length > 0) {
        throw new Error(
            `refusing to emit an unparseable scene: ${emptyAttrOffenders.length} `
            + `[node ...] header${emptyAttrOffenders.length === 1 ? '' : 's'} would carry an empty `
            + `name="" or parent="" value. This is syntactically well-formed — a zero-length quoted `
            + `string is a legal attribute value — so it will NOT be caught as a parse error. Instead, `
            + `Godot's real engine crashes outright loading a parent="" NodePath (CrashHandlerException, `
            + `signal 11, inside its own resource loader, before any script runs) — verified against the `
            + `real, installed Godot 4.7.stable engine — and an empty name="" silently collides two `
            + `sibling nodes into one unreachable pair with zero warning. Both are worse than a parse `
            + `error, which is at least a loud refusal.\n  ${emptyAttrOffenders.join('\n  ')}\n`
            + '  Fix: the offending value must come from a sanitizer with a non-empty fallback '
            + "(sanitizeNodeName(x) || 'Node' or similar, the pattern every converter in this package "
            + 'uses) before it reaches buildWorldScene.',
        );
    }
    if (malformedQuotedOffenders.length > 0) {
        throw new Error(
            `refusing to emit an unparseable scene: ${malformedQuotedOffenders.length} propert`
            + `${malformedQuotedOffenders.length === 1 ? 'y' : 'ies'} would be written as a quoted `
            + `string that is not a well-formed Godot string literal — almost always a raw '"' inside `
            + `metadata (spawn_condition, faction_id, item ids, connection condition) that terminates `
            + `the value early. Godot rejects this with a parse error and a total refusal to load the scene.`
            + `\n  ${malformedQuotedOffenders.join('\n  ')}\n`
            + '  Fix: every quoted property interpolation must go through escapeGodot() (quoted()) '
            + 'before it reaches the assembled .tscn text.',
        );
    }
    return scene;
}

interface TileResourceSet {
    /** Tileset texture ext_resources (deduped by path). */
    textures: { path: string; id: string }[];
    /** TileSetAtlasSource + TileSet (+ wall-collision Rect) sub-resource blocks, in declaration order. */
    subBlocks: string[];
    /** Map of tile layer id → its TileSet sub-resource id. */
    tileSetIdByLayer: Map<string, string>;
    /** Map of tile layer id → its shared wall-collision RectangleShape2D id (layers with solid cells only). */
    wallRectIdByLayer: Map<string, string>;
}

/**
 * Build the TileSet (and, for image-backed layers, TileSetAtlasSource)
 * sub-resources plus the tileset-texture ext_resources. Atlas-source blocks are
 * pushed before the TileSet that references them, satisfying .tscn ordering.
 */
function collectTileResources(tileLayers: GodotTileLayer[]): TileResourceSet {
    const textures: { path: string; id: string }[] = [];
    const textureIdByPath = new Map<string, string>();
    const subBlocks: string[] = [];
    const tileSetIdByLayer = new Map<string, string>();
    const wallRectIdByLayer = new Map<string, string>();

    for (let li = 0; li < tileLayers.length; li++) {
        const layer = tileLayers[li];
        const tileSetId = `TileSet_${li}`;
        tileSetIdByLayer.set(layer.id, tileSetId);

        // Shared tile-sized collision rect for this layer's non-walkable cells.
        if (layer.solidCells.length > 0) {
            const wallRectId = `WallRect_${li}`;
            wallRectIdByLayer.set(layer.id, wallRectId);
            subBlocks.push(
                `[sub_resource type="RectangleShape2D" id="${wallRectId}"]\n` +
                `size = Vector2(${layer.tileSize}, ${layer.tileSize})`,
            );
        }

        const sourceLines: string[] = [];
        for (const src of layer.atlasSources) {
            let texId = textureIdByPath.get(src.texturePath);
            if (!texId) {
                texId = `tiletex_${textures.length}`;
                textureIdByPath.set(src.texturePath, texId);
                textures.push({ path: src.texturePath, id: texId });
            }
            const atlasId = `TileAtlas_${li}_${src.sourceId}`;
            const tileDefs = src.atlasCoords.map((c) => `${c.atlasX}:${c.atlasY}/0 = 0`).join('\n');
            subBlocks.push(
                `[sub_resource type="TileSetAtlasSource" id="${atlasId}"]\n` +
                `texture = ExtResource("${texId}")\n` +
                `texture_region_size = Vector2i(${src.tileWidth}, ${src.tileHeight})` +
                (tileDefs ? '\n' + tileDefs : ''),
            );
            sourceLines.push(`sources/${src.sourceId} = SubResource("${atlasId}")`);
        }

        subBlocks.push(
            `[sub_resource type="TileSet" id="${tileSetId}"]\n` +
            `tile_size = Vector2i(${layer.tileSize}, ${layer.tileSize})` +
            (sourceLines.length > 0 ? '\n' + sourceLines.join('\n') : ''),
        );
    }

    return { textures, subBlocks, tileSetIdByLayer, wallRectIdByLayer };
}

/** Emit TileMapLayer node blocks (parented to root). Sibling names are deduped. */
function emitTileMapLayers(
    tileLayers: GodotTileLayer[],
    tileSetIdByLayer: Map<string, string>,
    wallRectIdByLayer: Map<string, string>,
): string[] {
    const lines: string[] = [];
    const seen = new Map<string, number>();
    for (const layer of tileLayers) {
        const nodeName = uniqueSiblingName(seen, layer.nodeName, 'TileLayer');

        lines.push(`[node name="${nodeName}" type="TileMapLayer" parent="."]`);
        const tsId = tileSetIdByLayer.get(layer.id);
        if (tsId) lines.push(`tile_set = SubResource("${tsId}")`);
        lines.push(`z_index = ${clampZ(Math.round(layer.zIndex))}`);
        // Atlas cells bake into tile_map_data. Color-only cells cannot — there
        // is no TileSetAtlasSource — so they paint as ColorRect children.
        const atlasCells = layer.cells.filter((c) => c.color === undefined);
        const colorCells = layer.cells.filter((c) => c.color !== undefined);
        if (atlasCells.length > 0) {
            lines.push(`tile_map_data = PackedByteArray(${encodeTileMapData(atlasCells).join(', ')})`);
        }
        lines.push(`metadata/layer_id = ${quoted(layer.id)}`);
        lines.push(`metadata/tile_count = ${layer.tileCount}`);
        lines.push(`metadata/image_backed = ${layer.imageBacked}`);
        lines.push(`metadata/solid_count = ${layer.solidCells.length}`);
        lines.push(`metadata/color_cell_count = ${colorCells.length}`);
        lines.push('');

        const seenCells = new Map<string, number>();
        for (const c of colorCells) {
            const cellName = uniqueSiblingName(seenCells, `Cell_${c.gridX}_${c.gridY}`, 'Cell');
            const x = c.gridX * layer.tileSize;
            const y = c.gridY * layer.tileSize;
            const ts = layer.tileSize;
            lines.push(`[node name="${cellName}" type="ColorRect" parent="${nodeName}"]`);
            lines.push(`offset_left = ${x}`);
            lines.push(`offset_top = ${y}`);
            lines.push(`offset_right = ${x + ts}`);
            lines.push(`offset_bottom = ${y + ts}`);
            lines.push(`color = ${cssHexToGodotColor(c.color ?? '#333333', c.opacity ?? 1)}`);
            lines.push(`mouse_filter = 2`);
            lines.push('');
        }

        // Wall collision — a StaticBody2D with one tile-sized CollisionShape2D per
        // non-walkable cell (TileSetAtlasSource physics layers need a texture, so
        // this works for color-only tilesets too). Centered on each cell.
        const wallRectId = wallRectIdByLayer.get(layer.id);
        if (wallRectId && layer.solidCells.length > 0) {
            lines.push(`[node name="Collision" type="StaticBody2D" parent="${nodeName}"]`);
            lines.push('');
            for (let i = 0; i < layer.solidCells.length; i++) {
                const c = layer.solidCells[i];
                const cx = c.gridX * layer.tileSize + layer.tileSize / 2;
                const cy = c.gridY * layer.tileSize + layer.tileSize / 2;
                lines.push(`[node name="WallShape_${i}" type="CollisionShape2D" parent="${nodeName}/Collision"]`);
                lines.push(`position = Vector2(${cx}, ${cy})`);
                lines.push(`shape = SubResource("${wallRectId}")`);
                lines.push('');
            }
        }
    }
    return lines;
}

/** F-d3ef8fd3: native Godot nodes for parallax, light, and gravity. */
function emitZoneVisualRuntime(
    lines: string[],
    zone: GodotZoneResource,
    w: number,
    h: number,
    gravityShapeId?: string,
): void {
    if (zone.parallaxLayers && zone.parallaxLayers.length > 0) {
        lines.push(`[node name="Parallax" type="ParallaxBackground" parent="${zone.nodeName}"]`);
        lines.push('');
        const seenParallax = new Map<string, number>();
        for (const layer of zone.parallaxLayers) {
            const baseName = `Layer_${sanitizeNodeName(layer.id) || 'layer'}`;
            const layerName = uniqueSiblingName(seenParallax, baseName, 'Layer');
            const scale = Number.isFinite(layer.scrollFactor) ? layer.scrollFactor : 1;
            lines.push(`[node name="${layerName}" type="ParallaxLayer" parent="${zone.nodeName}/Parallax"]`);
            lines.push(`motion_scale = Vector2(${scale}, ${scale})`);
            lines.push(`metadata/asset_ref = ${quoted(layer.assetRef)}`);
            lines.push(`metadata/depth = ${layer.depth}`);
            lines.push('');
            lines.push(`[node name="Sprite" type="Sprite2D" parent="${zone.nodeName}/Parallax/${layerName}"]`);
            lines.push(`metadata/asset_ref = ${quoted(layer.assetRef)}`);
            lines.push('');
        }
    }

    const energy = Math.max(0, Math.min(16, zone.light));
    lines.push(`[node name="Light" type="PointLight2D" parent="${zone.nodeName}"]`);
    lines.push(`position = Vector2(${w / 2}, ${h / 2})`);
    lines.push(`energy = ${energy / 5}`);
    lines.push(`texture_scale = ${Math.max(w, h) / 64}`);
    lines.push('');

    if (zoneNeedsGravity(zone)) {
        const g = zone.gravityDirection === 'none' ? 0 : (zone.gravityOverride ?? 980);
        lines.push(`[node name="Gravity" type="Area2D" parent="${zone.nodeName}"]`);
        lines.push('gravity_space_override = 3');
        lines.push(`gravity = ${g}`);
        if (zone.gravityDirection === 'up') lines.push('gravity_direction = Vector2(0, -1)');
        lines.push(`metadata/physics_mode = ${quoted(zone.physicsMode ?? 'normal')}`);
        lines.push('');
        if (gravityShapeId) {
            lines.push(`[node name="Region" type="CollisionShape2D" parent="${zone.nodeName}/Gravity"]`);
            lines.push(`position = Vector2(${w / 2}, ${h / 2})`);
            lines.push(`shape = SubResource("${gravityShapeId}")`);
            lines.push('');
        }
    }
}

function zoneNeedsGravity(zone: GodotZoneResource): boolean {
    return (zone.physicsMode !== undefined && zone.physicsMode !== 'normal')
        || zone.gravityOverride !== undefined
        || (zone.gravityDirection !== undefined && zone.gravityDirection !== 'down');
}

function collectGravityShapes(zones: GodotZoneResource[]): { blocks: string[]; shapeIdByZone: Map<string, string> } {
    const blocks: string[] = [];
    const shapeIdByZone = new Map<string, string>();
    for (let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        if (!zoneNeedsGravity(zone)) continue;
        const { w, h } = zoneExtent(zone);
        const id = `GravityShape_${i}`;
        blocks.push(
            `[sub_resource type="RectangleShape2D" id="${id}"]\n` +
            `size = Vector2(${w}, ${h})`,
        );
        shapeIdByZone.set(zone.id, id);
    }
    return { blocks, shapeIdByZone };
}

function collectGateShapes(
    zones: GodotZoneResource[],
    zoneGates?: Record<string, GodotZoneGate>,
): { blocks: string[]; shapeIdByZone: Map<string, string> } {
    const blocks: string[] = [];
    const shapeIdByZone = new Map<string, string>();
    if (!zoneGates) return { blocks, shapeIdByZone };
    for (let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        if (!Object.prototype.hasOwnProperty.call(zoneGates, zone.id)) continue;
        const { w, h } = zoneExtent(zone);
        const id = `GateShape_${i}`;
        blocks.push(
            `[sub_resource type="RectangleShape2D" id="${id}"]\n` +
            `size = Vector2(${w}, ${h})`,
        );
        shapeIdByZone.set(zone.id, id);
    }
    return { blocks, shapeIdByZone };
}

interface BuildingShapeSet {
    /** RectangleShape2D sub-resource declaration blocks, in declaration order. */
    blocks: string[];
    /** Map of building id → its footprint RectangleShape2D sub-resource id. */
    rectIdByBuilding: Map<string, string>;
}

/**
 * Build one RectangleShape2D sub-resource per building, sized to its pixel
 * footprint. Ids are index-based (BuildingShape_N) so they are always valid
 * Godot SubResource ids regardless of building naming.
 */
function collectBuildingShapes(buildings: GodotBuilding[]): BuildingShapeSet {
    const blocks: string[] = [];
    const rectIdByBuilding = new Map<string, string>();
    for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const id = `BuildingShape_${i}`;
        blocks.push(
            `[sub_resource type="RectangleShape2D" id="${id}"]\n` +
            `size = Vector2(${Math.round(b.footprint.w)}, ${Math.round(b.footprint.h)})`,
        );
        rectIdByBuilding.set(b.id, id);
    }
    return { blocks, rectIdByBuilding };
}

/**
 * Build one RectangleShape2D sub-resource per hazard placement, sized to the
 * zone's extent. Ids are index-based (HazardShape_N), matching the index used
 * when emitting the Area2D regions, so references always line up.
 */
function collectHazardShapes(hazards: GodotHazardPlacement[]): string[] {
    const blocks: string[] = [];
    for (let i = 0; i < hazards.length; i++) {
        const hz = hazards[i];
        blocks.push(
            `[sub_resource type="RectangleShape2D" id="HazardShape_${i}"]\n` +
            `size = Vector2(${Math.round(hz.size.w)}, ${Math.round(hz.size.h)})`,
        );
    }
    return blocks;
}

interface SubResourceSet {
    /** Sub-resource declaration blocks, in declaration order. */
    blocks: string[];
    /** Map of zone id → the sub-resource ids that zone's nodes reference. */
    idsByZone: Map<string, { rect?: string; nav?: string }>;
}

/** Void/hazard zones are solid; walkable/water/custom interiors stay open. */
function zoneFillsCollision(zone: GodotZoneResource): boolean {
    return zone.collisionType === 'void' || zone.collisionType === 'hazard';
}

/**
 * Build per-zone sub-resources. Walkable interiors get a NavigationPolygon;
 * void/hazard get a filled-hull RectangleShape2D and no navmesh (physics
 * already says solid). Ids are index-based (RectShape_N / NavPoly_N).
 */
function collectSubResources(zones: GodotZoneResource[]): SubResourceSet {
    const blocks: string[] = [];
    const idsByZone = new Map<string, { rect?: string; nav?: string }>();

    for (let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        const { w, h } = zoneExtent(zone);
        const ids: { rect?: string; nav?: string } = {};

        if (zoneFillsCollision(zone)) {
            const rect = `RectShape_${i}`;
            blocks.push(
                `[sub_resource type="RectangleShape2D" id="${rect}"]\n` +
                `size = Vector2(${w}, ${h})`,
            );
            ids.rect = rect;
            // No covering navmesh — that would say walk over the solid hull.
        } else {
            const nav = `NavPoly_${i}`;
            // Rectangular navmesh in zone-local space: (0,0) (w,0) (w,h) (0,h).
            blocks.push(
                `[sub_resource type="NavigationPolygon" id="${nav}"]\n` +
                `vertices = PackedVector2Array(0, 0, ${w}, 0, ${w}, ${h}, 0, ${h})\n` +
                `polygons = [PackedInt32Array(0, 1, 2, 3)]`,
            );
            ids.nav = nav;
        }

        idsByZone.set(zone.id, ids);
    }

    return { blocks, idsByZone };
}

/**
 * One shared tile-sized RectangleShape2D for every transition Area2D trigger.
 * Without a CollisionShape2D, Godot Area2D never fires body_entered.
 */
function collectTransitionShapes(transitions: GodotTransitionNode[], tileSize: number = DEFAULT_TILE_SIZE_PX): string[] {
    if (transitions.length === 0) return [];
    const size = Number.isFinite(tileSize) && tileSize > 0 ? tileSize : DEFAULT_TILE_SIZE_PX;
    return [
        `[sub_resource type="RectangleShape2D" id="TransitionShape"]\n` +
        `size = Vector2(${size}, ${size})`,
    ];
}

/** Zone pixel extent, rounded and clamped to a minimum of 1px to avoid degenerate shapes. */
function zoneExtent(zone: GodotZoneResource): { w: number; h: number } {
    return {
        w: Math.max(1, Math.round(zone.size.x)),
        h: Math.max(1, Math.round(zone.size.y)),
    };
}

interface DataExtResourceSet {
    ext: { path: string; id: string }[];
    zoneId: Map<string, string>;
    itemByPath: Map<string, string>;
    dialogueId: Map<string, string>;
    lootId: Map<string, string>;
}

/**
 * ExtResource every stamped .tres path onto the matching node (zone, item,
 * dialogue on entities, loot on items that reference a table). Dual-channel:
 * metadata string copies stay for loaders that do not parse ExtResource.
 */
function emptyDataExtResources(): DataExtResourceSet {
    return {
        ext: [],
        zoneId: new Map(),
        itemByPath: new Map(),
        dialogueId: new Map(),
        lootId: new Map(),
    };
}

function collectDataExtResources(input: SceneBuildInput): DataExtResourceSet {
    const ext: { path: string; id: string }[] = [];
    const byPath = new Map<string, string>();
    const take = (path: string): string => {
        let id = byPath.get(path);
        if (id) return id;
        id = `data_${ext.length}`;
        byPath.set(path, id);
        ext.push({ path, id });
        return id;
    };

    const zoneId = new Map<string, string>();
    for (const z of input.zones) {
        if (z.resourcePath) zoneId.set(z.id, take(z.resourcePath));
    }
    const itemByPath = new Map<string, string>();
    for (const i of input.items) {
        if (i.resourcePath) itemByPath.set(i.resourcePath, take(i.resourcePath));
    }
    const dialogueById = new Map((input.dialogues ?? []).map((d) => [d.id, d.resourcePath]));
    const dialogueId = new Map<string, string>();
    for (const e of input.entities.all) {
        if (!e.dialogueId) continue;
        const path = dialogueById.get(e.dialogueId);
        if (!path) continue;
        dialogueId.set(e.dialogueId, take(path));
    }
    const lootById = new Map((input.lootTables ?? []).map((t) => [t.id, t.resourcePath]));
    const lootId = new Map<string, string>();
    for (const i of input.items) {
        if (!i.lootTableId) continue;
        const path = lootById.get(i.lootTableId);
        if (!path) continue;
        lootId.set(i.lootTableId, take(path));
    }
    return { ext, zoneId, itemByPath, dialogueId, lootId };
}

function pickDefaultSpawn(markers: GodotSpawnMarker[]): GodotSpawnMarker | undefined {
    return markers.find((s) => s.isDefault) ?? markers[0];
}

function collectPlayerShape(tileSize: number, id: string): string {
    const size = Number.isFinite(tileSize) && tileSize > 0 ? tileSize : DEFAULT_TILE_SIZE_PX;
    return `[sub_resource type="RectangleShape2D" id="${id}"]\nsize = Vector2(${size}, ${size})`;
}

function sortRecord<T>(rec: Record<string, T>): Record<string, T> {
    const out: Record<string, T> = {};
    for (const k of Object.keys(rec).sort()) {
        out[k] = rec[k];
    }
    return out;
}

function emitPlayerPawn(
    lines: string[],
    input: SceneBuildInput,
    scriptId: string,
    shapeId: string,
    spawn: GodotSpawnMarker | undefined,
): void {
    const tileSize = input.tileSize ?? DEFAULT_TILE_SIZE_PX;
    const size = Number.isFinite(tileSize) && tileSize > 0 ? tileSize : DEFAULT_TILE_SIZE_PX;
    const pos = spawn ? spawn.globalPosition : worldCenter(input.zones);
    const half = size / 2;

    lines.push(`[node name="Player" type="CharacterBody2D" parent="."]`);
    lines.push(`position = Vector2(${pos.x}, ${pos.y})`);
    lines.push(`script = ExtResource("${scriptId}")`);
    lines.push('metadata/is_player = true');
    if (spawn) {
        lines.push(`metadata/spawn_id = ${quoted(spawn.id)}`);
        lines.push(`metadata/zone_id = ${quoted(spawn.zoneId)}`);
    }
    const pt = input.playerTemplate;
    if (pt) {
        if (pt.name) lines.push(`metadata/player_name = ${quoted(pt.name)}`);
        if (pt.spawnPointId) lines.push(`metadata/spawn_point_id = ${quoted(pt.spawnPointId)}`);
        if (pt.baseStats && Object.keys(pt.baseStats).length > 0) {
            lines.push(`metadata/base_stats = ${quoted(JSON.stringify(sortRecord(pt.baseStats)))}`);
        }
        if (pt.baseResources && Object.keys(pt.baseResources).length > 0) {
            lines.push(`metadata/base_resources = ${quoted(JSON.stringify(sortRecord(pt.baseResources)))}`);
        }
        if (pt.tags && pt.tags.length > 0) {
            lines.push(`metadata/tags = ${quoted(pt.tags.join(','))}`);
        }
        if (pt.startingInventory && pt.startingInventory.length > 0) {
            lines.push(`metadata/starting_inventory = ${quoted(pt.startingInventory.join(','))}`);
        }
    }
    lines.push('');

    lines.push(`[node name="CollisionShape2D" type="CollisionShape2D" parent="Player"]`);
    lines.push(`position = Vector2(${half}, ${half})`);
    lines.push(`shape = SubResource("${shapeId}")`);
    lines.push('');

    lines.push(`[node name="Camera2D" type="Camera2D" parent="Player"]`);
    lines.push('enabled = true');
    lines.push('');

    // Grid-aligned within [0, size] so the visual body matches CollisionShape2D and
    // TileMapLayer cells; warm ivory clearly distinguishes Player from NPC #4a90d9.
    lines.push(`[node name="Body" type="Polygon2D" parent="Player"]`);
    lines.push(`polygon = PackedVector2Array(0, 0, ${size}, 0, ${size}, ${size}, 0, ${size})`);
    lines.push('color = Color(1, 0.96, 0.84, 1)');
    lines.push('');
}

/** Center of the bounding box over all zones — fallback pawn position when no spawn. */
function worldCenter(zones: GodotZoneResource[]): { x: number; y: number } {
    if (zones.length === 0) return { x: 0, y: 0 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const z of zones) {
        const { w, h } = zoneExtent(z);
        minX = Math.min(minX, z.position.x);
        minY = Math.min(minY, z.position.y);
        maxX = Math.max(maxX, z.position.x + w);
        maxY = Math.max(maxY, z.position.y + h);
    }
    return { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) };
}

function clampZ(z: number): number {
    return Math.max(Z_INDEX_MIN, Math.min(Z_INDEX_MAX, z));
}

/** Role → ColorRect fill. Distinct hues so F6/2D editor can tell NPC from enemy. */
const ENTITY_ROLE_COLOR: Record<string, string> = {
    npc: '#4a90d9',
    enemy: '#c0392b',
    merchant: '#d4a017',
    'quest-giver': '#27ae60',
    companion: '#1abc9c',
    boss: '#8e44ad',
};

/**
 * Visible placeholder under a textureless entity Node2D. ColorRect is tile-sized
 * and tinted by role; Label carries displayName. No PackedScene ExtResource.
 */
function emitEntityPlaceholder(
    lines: string[],
    parentPath: string,
    role: string,
    displayName: string | undefined,
    tileSize: number,
): void {
    const hex = Object.prototype.hasOwnProperty.call(ENTITY_ROLE_COLOR, role)
        ? ENTITY_ROLE_COLOR[role]
        : ENTITY_ROLE_COLOR.npc;
    const size = Number.isFinite(tileSize) && tileSize > 0 ? tileSize : DEFAULT_TILE_SIZE_PX;
    lines.push(`[node name="Placeholder" type="ColorRect" parent="${parentPath}"]`);
    lines.push(`offset_right = ${size}`);
    lines.push(`offset_bottom = ${size}`);
    lines.push(`color = ${cssHexToGodotColor(hex, 1)}`);
    lines.push('mouse_filter = 2');
    lines.push('');
    if (displayName) {
        lines.push(`[node name="Label" type="Label" parent="${parentPath}"]`);
        lines.push(`offset_left = ${-size}`);
        lines.push(`offset_top = ${size}`);
        lines.push(`offset_right = ${size * 2}`);
        lines.push('horizontal_alignment = 1');
        lines.push('z_index = 1');
        lines.push('mouse_filter = 2');
        lines.push('theme_override_colors/font_color = Color(1, 1, 1, 1)');
        lines.push('theme_override_colors/font_outline_color = Color(0, 0, 0, 0.9)');
        lines.push('theme_override_constants/outline_size = 3');
        lines.push(`text = ${quoted(displayName)}`);
        lines.push('');
    }
}

function escapeGodot(s: string): string {
    return s
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\t/g, '\\t')
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (ch) =>
            `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
        );
}

/** Quoted Godot string literal; every property interpolation must go through this. */
function quoted(s: string): string {
    return `"${escapeGodot(s)}"`;
}

const GODOT_UID_ALPHABET = 'abcdefghijklmnopqrstuvwxy012345678';
const FNV64_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const UINT64_MASK = 0xffffffffffffffffn;
const INT63_MASK = 0x7fffffffffffffffn;

/**
 * Deterministic 63-bit hash encoded in Godot 4's ResourceUID base-34 alphabet
 * (`a`-`y`, `0`-`8`, 1..13 characters). Pure JS — browser-safe without `node:crypto`.
 */
export function encodeGodotSceneUid(input: string): string {
    let hash = FNV64_OFFSET_BASIS;
    for (let i = 0; i < input.length; i++) {
        const code = input.charCodeAt(i);
        hash ^= BigInt(code & 0xff);
        hash = (hash * FNV64_PRIME) & UINT64_MASK;
        if (code > 0xff) {
            hash ^= BigInt((code >>> 8) & 0xff);
            hash = (hash * FNV64_PRIME) & UINT64_MASK;
        }
    }
    let id = hash & INT63_MASK;
    if (id === 0n) id = 1n;

    const chars: string[] = [];
    let rem = id;
    while (rem > 0n) {
        chars.push(GODOT_UID_ALPHABET[Number(rem % 34n)]);
        rem /= 34n;
    }
    chars.reverse();
    return chars.join('');
}

function sceneUidAttribute(projectId: string | undefined, prefix: string | undefined): string {
    const id = (projectId ?? '').trim();
    if (!id) return '';
    const safePrefix = sanitizeNodeName((prefix ?? '').trim()).toLowerCase() || 'wf';
    const token = encodeGodotSceneUid(`${safePrefix}:${id}`);
    return ` uid="uid://${token}"`;
}

/**
 * De-dupe tile-layer and zone node names against each other and the reserved
 * root containers (Camera2D, Props, Hazards, …). Mutates `nodeName` in place.
 */
export function uniquifyRootNodeNames(
    zones: GodotZoneResource[],
    tileLayers: GodotTileLayer[],
    fidelity?: FidelityEntry[],
): void {
    const seen = new Map<string, number>();
    const owner = new Map<string, string>();
    for (const name of RESERVED_ROOT_NODE_NAMES) {
        seen.set(name, 1);
        owner.set(name, `reserved:${name}`);
    }

    const take = (base: string, fallback: string, kind: 'tile-layer' | 'zone', id: string): string => {
        // Empty string is an explicit caller-supplied defect (F-00cf78db RED
        // control). Do not invent a fallback here — assertParseable must still
        // refuse name="" / parent="". convertZones always supplies a non-empty
        // name before this runs on the production path.
        if (base === '') return '';
        // Do not re-sanitize here: converters already ran sanitizeNodeName.
        // Re-sanitizing would swallow the F-18d722e0 RED control (a raw quote
        // in nodeName) before assertParseable can refuse the malformed header.
        const safe = base || fallback;
        let candidate = safe;
        let suffix = 1;
        while ((seen.get(candidate) ?? 0) > 0) {
            suffix++;
            candidate = `${safe}_${suffix}`;
        }
        seen.set(candidate, 1);
        if (candidate !== safe) {
            const collidedWith = owner.get(safe) ?? safe;
            fidelity?.push({
                level: 'approximated',
                domain: kind === 'tile-layer' ? 'tiles' : 'zones',
                severity: 'warning',
                entityId: id,
                fieldPath: kind === 'tile-layer' ? `tileLayers.${id}.name` : `zones.${id}.name`,
                message: `${kind} "${id}" node name "${safe}" collided with ${collidedWith} — renamed to "${candidate}" so both remain reachable in the scene tree.`,
                reason: 'Root-level Godot siblings (zones, tile layers, and reserved containers) share one name namespace; scene deserialization does not auto-uniquify colliding names.',
            });
        }
        owner.set(candidate, `${kind}:${id}`);
        return candidate;
    };

    for (const layer of tileLayers) {
        layer.nodeName = take(layer.nodeName || layer.name || layer.id, 'TileLayer', 'tile-layer', layer.id);
    }
    for (const zone of zones) {
        zone.nodeName = take(
            zone.nodeName === '' ? '' : (zone.nodeName || zone.displayName || zone.id),
            'Zone',
            'zone',
            zone.id,
        );
    }
}
