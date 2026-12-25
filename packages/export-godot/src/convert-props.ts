/**
 * convert-props.ts — WorldProject prop placements → Godot scene nodes.
 *
 * Each PropPlacement resolves against its PropDefinition and becomes a Node2D
 * (parented under a root "Props" container) carrying its definition data as
 * metadata. Like the entity scaffold, these are textureless placeholders: the
 * runtime/game binds the actual sprite from `image_path` + the content pack, so
 * the exported scene loads in Godot with zero external texture dependencies.
 *
 * Orphan placements (propId not in any definition) are dropped with a warning.
 */

import type { WorldProject } from '@world-forge/schema';
import { formatDroppedIdentities, type FidelityEntry } from './fidelity.js';
import { gridToGodot2D, resolveTileSize, type GodotVec2 } from './coordinate-transform.js';
import { uniqueSiblingName } from './node-naming.js';
import { deriveGodotFilename, disambiguateAssetPath, type GodotAssetBinding } from './convert-assets.js';

/** Godot dest for a prop image — copied under --out when the authored file is local. */
export function propTexturePath(propId: string, imagePath: string): string {
    return `res://assets/props/${deriveGodotFilename(propId, imagePath)}`;
}

export interface GodotPropNode {
    /** Sanitized, unique node name. */
    nodeName: string;
    /** Placement instance id. */
    id: string;
    /** Definition id. */
    propId: string;
    displayName: string;
    /** Position in pixels (grid × tileSize). */
    position: GodotVec2;
    /** Footprint in tiles. */
    width: number;
    height: number;
    walkable: boolean;
    interactable: boolean;
    imagePath?: string;
    /** Stamped res:// dest when imagePath is authored (file channel copies here). */
    godotPath?: string;
    zoneId?: string;
}

export interface ConvertPropsResult {
    props: GodotPropNode[];
    fidelity: FidelityEntry[];
}

export function convertProps(
    project: WorldProject,
    claimedAssets?: readonly GodotAssetBinding[],
): ConvertPropsResult {
    const tileSize = resolveTileSize(project);
    const fidelity: FidelityEntry[] = [];
    const defs = new Map((project.props ?? []).map((p) => [p.id, p]));
    const claimedPropPaths = new Map<string, string>();
    if (claimedAssets) {
        for (const a of claimedAssets) {
            if (a.godotPath.toLowerCase().startsWith('res://assets/props/')) {
                claimedPropPaths.set(a.godotPath.toLowerCase(), a.sourcePath);
            }
        }
    }
    const texPathByPropId = new Map<string, string>();
    for (const p of project.props ?? []) {
        if (!p.imagePath) continue;
        texPathByPropId.set(
            p.id,
            disambiguateAssetPath('res://assets/props', p.id, p.imagePath, claimedPropPaths),
        );
    }

    const props: GodotPropNode[] = [];
    const seenNames = new Map<string, number>();
    const droppedIds: string[] = [];

    for (const pl of project.propPlacements ?? []) {
        const def = defs.get(pl.propId);
        if (!def) {
            droppedIds.push(`placement "${pl.id}" (propId "${pl.propId}")`);
            continue;
        }
        // Unique sibling node name within the Props container.
        const nodeName = uniqueSiblingName(seenNames, def.name || pl.propId, 'Prop');

        props.push({
            nodeName,
            id: pl.id,
            propId: pl.propId,
            displayName: def.name,
            position: gridToGodot2D(pl.gridX, pl.gridY, tileSize),
            width: def.width,
            height: def.height,
            walkable: def.walkable,
            interactable: def.interactable,
            imagePath: def.imagePath,
            godotPath: def.imagePath ? (texPathByPropId.get(pl.propId) ?? propTexturePath(pl.propId, def.imagePath)) : undefined,
            zoneId: pl.zoneId,
        });
    }

    if (droppedIds.length > 0) {
        const listed = formatDroppedIdentities(droppedIds);
        const message = droppedIds.length === 1
            ? `Prop ${droppedIds[0]} dropped — no PropDefinition.`
            : `${droppedIds.length} prop placement(s) dropped — no PropDefinition: ${listed}.`;
        fidelity.push({
            level: 'dropped',
            domain: 'props',
            severity: 'warning',
            fieldPath: 'propPlacements',
            message,
            reason: 'A PropPlacement.propId did not resolve to a PropDefinition; the node cannot be emitted.',
        });
    }
    if (props.length > 0) {
        fidelity.push({
            level: 'approximated',
            domain: 'props',
            severity: 'info',
            fieldPath: 'propPlacements',
            message: `${props.length} prop(s) exported as Node2D placeholders + metadata; the runtime binds sprites from image_path + the content pack.`,
            reason: 'Props ship as textureless scaffold nodes (like entities); sprite/collision binding is a runtime/enhancement step.',
        });
    }

    return { props, fidelity };
}
