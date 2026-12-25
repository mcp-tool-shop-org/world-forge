/**
 * copy-assets-node.ts — Node-only filesystem adapter for planning authored asset copies.
 *
 * Lives on the `@world-forge/export-godot/copy-assets` subpath so browser
 * bundles importing `@world-forge/export-godot` never pull in `node:fs` or `node:path`.
 */

import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { WorldProject } from '@world-forge/schema';
import type { GodotAssetBinding } from './convert-assets.js';
import type { FidelityEntry } from './fidelity.js';
import {
    planAuthoredAssetCopies as planCopiesPure,
    resourcePathToRel,
    isRemoteAssetUri,
    type AssetFsAdapter,
    type GodotAssetCopy,
    type PlannedAssetPaths,
} from './copy-assets.js';

export { resourcePathToRel, isRemoteAssetUri, type AssetFsAdapter, type GodotAssetCopy, type PlannedAssetPaths };

function isWithinBaseDir(baseDir: string, absPath: string): boolean {
    try {
        const resolvedBase = resolve(baseDir);
        const resolvedTarget = resolve(absPath);
        const realBase = existsSync(resolvedBase) ? realpathSync(resolvedBase) : resolvedBase;
        const realTarget = existsSync(resolvedTarget) ? realpathSync(resolvedTarget) : resolvedTarget;
        const rel = relative(realBase, realTarget);
        if (
            rel === '..'
            || rel.startsWith('..' + sep)
            || rel.startsWith('../')
            || rel.startsWith('..\\')
            || isAbsolute(rel)
        ) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
}

export const nodeAssetFs: AssetFsAdapter = {
    resolvePath(baseDir: string, sourcePath: string): string {
        return isAbsolute(sourcePath) ? resolve(sourcePath) : resolve(baseDir, sourcePath);
    },
    isWithinBase(baseDir: string, absPath: string): boolean {
        return isWithinBaseDir(baseDir, absPath);
    },
    isReadableFile(absPath: string): boolean {
        try {
            return existsSync(absPath) && statSync(absPath).isFile();
        } catch {
            return false;
        }
    },
};

export function planAuthoredAssetCopies(args: {
    assets: GodotAssetBinding[];
    tilesets: NonNullable<WorldProject['tilesets']>;
    props: NonNullable<WorldProject['props']>;
    baseDir: string;
    fs?: AssetFsAdapter;
    allowOutsideBaseDir?: boolean;
}): { copies: GodotAssetCopy[]; fidelity: FidelityEntry[]; resolvedPaths: PlannedAssetPaths } {
    return planCopiesPure({ ...args, fs: args.fs ?? nodeAssetFs });
}
