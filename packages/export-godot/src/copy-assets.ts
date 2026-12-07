/**
 * copy-assets.ts — browser-safe planning for copying authored image bytes into a Godot project.
 *
 * Pure path/planning logic only (zero node:fs / node:path imports so Vite / browser
 * bundles never pull Node built-ins into their graph). Node callers pass an
 * `AssetFsAdapter` from `@world-forge/export-godot/copy-assets` (copy-assets-node.ts).
 */

import type { WorldProject } from '@world-forge/schema';
import { disambiguateAssetPath, type GodotAssetBinding } from './convert-assets.js';
import type { FidelityEntry } from './fidelity.js';

export interface GodotAssetCopy {
    /** Absolute path of the readable authored file. */
    sourceAbs: string;
    /** Destination relative to the Godot project root (res:// stripped). */
    destRel: string;
    /** Stamped res:// path, matching Texture2D ExtResource / asset godotPath. */
    godotPath: string;
}

/** Filesystem + path adapter injected by Node callers (browser callers omit it). */
export interface AssetFsAdapter {
    resolvePath(baseDir: string, sourcePath: string): string;
    isWithinBase(baseDir: string, absPath: string): boolean;
    isReadableFile(absPath: string): boolean;
}

/** Convert a `res://...` path into a project-relative path; reject `..`. */
export function resourcePathToRel(resourcePath: string): string {
    const stripped = resourcePath.replace(/^res:\/\//, '');
    const parts = stripped.split(/[/\\]/).filter((p) => p.length > 0 && p !== '.' && p !== '..');
    return parts.join('/');
}

/** True for http(s)/data/file/other scheme:// URIs. Windows `C:\` is local. */
export function isRemoteAssetUri(path: string): boolean {
    const p = path.trim();
    if (/^(https?|data|file|ftp):/i.test(p)) return true;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return true;
    return false;
}

interface PlannedSource {
    id: string;
    domain: FidelityEntry['domain'];
    fieldPath: string;
    sourcePath: string;
    godotPath: string;
}

function dedupeDestRel(destRel: string, id: string, abs: string, seenDest: Map<string, string>): string {
    const slash = destRel.lastIndexOf('/');
    const dir = slash >= 0 ? destRel.slice(0, slash + 1) : '';
    const file = slash >= 0 ? destRel.slice(slash + 1) : destRel;
    const dot = file.lastIndexOf('.');
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const ext = dot > 0 ? file.slice(dot) : '';
    const safeId = id.replace(/[^a-zA-Z0-9._-]/g, '_') || 'asset';
    let candidate = `${dir}${stem}_${safeId}${ext}`;
    let suffix = 2;
    while (seenDest.has(candidate) && seenDest.get(candidate) !== abs) {
        candidate = `${dir}${stem}_${safeId}_${suffix++}${ext}`;
    }
    return candidate;
}

export function planAuthoredAssetCopies(args: {
    assets: GodotAssetBinding[];
    tilesets: NonNullable<WorldProject['tilesets']>;
    props: NonNullable<WorldProject['props']>;
    baseDir: string;
    fs?: AssetFsAdapter;
    allowOutsideBaseDir?: boolean;
}): { copies: GodotAssetCopy[]; fidelity: FidelityEntry[] } {
    const copies: GodotAssetCopy[] = [];
    const fidelity: FidelityEntry[] = [];
    const seenDest = new Map<string, string>();

    const sources: PlannedSource[] = [];

    for (const a of args.assets) {
        sources.push({
            id: a.id,
            domain: 'assets',
            fieldPath: `assets.${a.id}.path`,
            sourcePath: a.sourcePath,
            godotPath: a.godotPath,
        });
    }
    const claimedTilesetPaths = new Map<string, string>();
    for (const a of args.assets) {
        if (a.godotPath.startsWith('res://assets/tilesets/')) {
            claimedTilesetPaths.set(a.godotPath, a.sourcePath);
        }
    }
    for (const ts of args.tilesets) {
        // Color-only tilesets have no imagePath — do not invent a texture file.
        if (!ts.imagePath) continue;
        sources.push({
            id: ts.id,
            domain: 'tiles',
            fieldPath: `tilesets.${ts.id}.imagePath`,
            sourcePath: ts.imagePath,
            godotPath: disambiguateAssetPath('res://assets/tilesets', ts.id, ts.imagePath, claimedTilesetPaths),
        });
    }
    const claimedPropPaths = new Map<string, string>();
    for (const a of args.assets) {
        if (a.godotPath.startsWith('res://assets/props/')) {
            claimedPropPaths.set(a.godotPath, a.sourcePath);
        }
    }
    for (const p of args.props) {
        if (!p.imagePath) continue;
        sources.push({
            id: p.id,
            domain: 'props',
            fieldPath: `props.${p.id}.imagePath`,
            sourcePath: p.imagePath,
            godotPath: disambiguateAssetPath('res://assets/props', p.id, p.imagePath, claimedPropPaths),
        });
    }

    for (const src of sources) {
        let destRel = resourcePathToRel(src.godotPath);
        let godotPath = src.godotPath;
        if (!destRel) {
            fidelity.push({
                level: 'approximated',
                domain: src.domain,
                severity: 'warning',
                entityId: src.id,
                fieldPath: src.fieldPath,
                message: `Asset "${src.id}" dest path ${src.godotPath} is not a copyable project-relative path.`,
                reason: 'res:// dest collapsed to empty after stripping; refusing to write outside the project root.',
            });
            continue;
        }
        if (isRemoteAssetUri(src.sourcePath)) {
            fidelity.push({
                level: 'approximated',
                domain: src.domain,
                severity: 'warning',
                entityId: src.id,
                fieldPath: src.fieldPath,
                message: `Asset "${src.id}" image was not copied — path is a URI (${src.sourcePath}), not a local file.`,
                reason: 'Remote/URI textures cannot be materialized into --out; Godot Texture2D ExtResources need bytes on disk.',
            });
            continue;
        }
        if (!args.fs) {
            fidelity.push({
                level: 'approximated',
                domain: src.domain,
                severity: 'warning',
                entityId: src.id,
                fieldPath: src.fieldPath,
                message: `Asset "${src.id}" image was not copied — no filesystem adapter provided in browser context.`,
                reason: 'Local file probing requires the Node copy-assets adapter.',
            });
            continue;
        }
        const abs = args.fs.resolvePath(args.baseDir, src.sourcePath);
        if (!args.allowOutsideBaseDir && !args.fs.isWithinBase(args.baseDir, abs)) {
            fidelity.push({
                level: 'approximated',
                domain: src.domain,
                severity: 'warning',
                entityId: src.id,
                fieldPath: src.fieldPath,
                message: `Asset "${src.id}" image was not copied — local path "${src.sourcePath}" resolves outside baseDir.`,
                reason: 'Refusing to copy files outside the project directory unless allowOutsideBaseDir is explicitly enabled.',
            });
            continue;
        }
        if (!args.fs.isReadableFile(abs)) {
            fidelity.push({
                level: 'approximated',
                domain: src.domain,
                severity: 'warning',
                entityId: src.id,
                fieldPath: src.fieldPath,
                message: `Asset "${src.id}" image was not copied — local path "${src.sourcePath}" is missing or unreadable.`,
                reason: 'Authored path did not resolve to a readable file relative to the project JSON (or as an absolute path).',
            });
            continue;
        }
        const prevAbs = seenDest.get(destRel);
        if (prevAbs !== undefined) {
            if (prevAbs === abs) continue;
            destRel = dedupeDestRel(destRel, src.id, abs, seenDest);
            godotPath = `res://${destRel}`;
        }
        seenDest.set(destRel, abs);
        copies.push({ sourceAbs: abs, destRel, godotPath });
    }

    return { copies, fidelity };
}
