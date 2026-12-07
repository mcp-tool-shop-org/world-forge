#!/usr/bin/env node
// cli.ts — world-forge-export-godot CLI

import { realpathSync } from 'node:fs';
import { copyFile, readFile, readdir, rm, stat, unlink, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportToGodot, GODOT_PACK_FORMAT_VERSION } from './export.js';
import type { WorldProject } from '@world-forge/schema';
import { buildProjectGodot } from './godot-project.js';
import { nodeAssetFs, resourcePathToRel } from './copy-assets-node.js';

export const USAGE = `Usage: world-forge-export-godot <project.json> [options]

Export a WorldProject to a loadable Godot 4 project (.tscn + .tres + project.godot).

Options:
  --out <dir>              Output directory (default: ./GodotPack).
                           <dir> must be a path and must not start with '-'
  --validate-only          Validate without writing files
  --verbose                Show detailed export diagnostics (includes err.stack on failure)
  --include-world-tscn     Emit world.tscn (default)
  --no-world-tscn          Skip .tscn generation (JSON pack + .tres + project.godot)
  --help                   Show this help

Exit codes:
  0  success (or --validate-only passed)
  1  any error (bad args, unreadable input, invalid JSON, GodotExportError, write failure)

Pack format version: ${GODOT_PACK_FORMAT_VERSION}
  ${GODOT_PACK_FORMAT_VERSION} added \`files\` (resourcePath → .tres body) and \`zoneGates\`
  on the JSON pack so a data-driven loader does not need to parse the .tscn.
  Additional pack fields may be added in minor versions. Loaders should gate on
  pack format version, not a frozen field list.

Produces (under --out) a Godot 4 project root (File>Open Project):
  project.godot   — config_version=5, features 4.x, run/main_scene=res://world.tscn
  world.tscn      — playable Godot 4 scene (omit with --no-world-tscn)
  world_data/     — .tres bodies at the res://-stripped resourcePath
  assets/         — copied authored textures (tilesets / sprites / props)
  scripts/player.gd — CharacterBody2D move script
  pack.json       — GodotContentPack JSON (meta, zones, zoneGates, files, …)
  fidelity.json   — lossless / approximated / dropped report

See also: world-forge-export-unreal (Unreal Engine 5 2.5D).`;

export interface CliIo {
    log: (line: string) => void;
    error: (line: string) => void;
    stderrWrite: (line: string) => void;
}

const defaultIo: CliIo = {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    stderrWrite: (line) => process.stderr.write(line),
};

function invokedAsCli(): boolean {
    const entry = process.argv[1];
    if (!entry) return false;
    try {
        const selfPath = realpathSync(fileURLToPath(import.meta.url));
        const entryPath = realpathSync(resolve(entry));
        return pathToFileURL(selfPath).href === pathToFileURL(entryPath).href;
    } catch {
        return false;
    }
}

const KNOWN_FLAGS = [
    '--help',
    '--out',
    '--validate-only',
    '--verbose',
    '--include-world-tscn',
    '--no-world-tscn',
] as const;

function levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => {
        const row = new Array<number>(n + 1);
        row[0] = i;
        return row;
    });
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
            }
        }
    }
    return dp[m][n];
}

function suggestFlag(unknown: string): string {
    let best: (typeof KNOWN_FLAGS)[number] = KNOWN_FLAGS[0];
    let bestD = Infinity;
    for (const flag of KNOWN_FLAGS) {
        const d = levenshtein(unknown, flag);
        if (d < bestD) {
            bestD = d;
            best = flag;
        }
    }
    return best;
}

async function pruneUnreferencedFiles(dir: string, keep: Set<string>): Promise<boolean> {
    let entries;
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true;
        throw err;
    }
    let remaining = 0;
    for (const entry of entries) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
            const empty = await pruneUnreferencedFiles(full, keep);
            if (empty) {
                await rm(full, { recursive: true, force: true });
            } else {
                remaining++;
            }
        } else if (keep.has(full)) {
            remaining++;
        } else {
            await unlink(full);
        }
    }
    return remaining === 0;
}

export async function runGodotCli(args: string[], io: CliIo = defaultIo): Promise<number> {
    if (args.includes('--help') || args.length === 0) {
        io.log(USAGE);
        return 0;
    }

    const known = new Set<string>(KNOWN_FLAGS);
    let validateOnly = false;
    let verbose = false;
    let includeWorldTscn = true;
    let outDir = './GodotPack';
    let seenOut = false;

    for (let i = 0; i < args.length; i++) {
        const tok = args[i];
        if (!tok.startsWith('-')) continue;
        if (!known.has(tok)) {
            io.error(`Error: unknown option '${tok}'. Did you mean ${suggestFlag(tok)}?`);
            if (args[0]?.startsWith('-')) {
                io.error('Hint: project.json must be the first argument; flags follow.');
            }
            return 1;
        }
        if (tok === '--validate-only') {
            validateOnly = true;
        } else if (tok === '--verbose') {
            verbose = true;
        } else if (tok === '--no-world-tscn') {
            includeWorldTscn = false;
        } else if (tok === '--include-world-tscn') {
            includeWorldTscn = true;
        } else if (tok === '--out') {
            if (seenOut) {
                io.error('Error: duplicate --out option — pass --out only once.');
                io.error('Hint: world-forge-export-godot <project.json> [--out ./GodotPack]');
                return 1;
            }
            seenOut = true;
            const outVal = args[i + 1];
            if (!outVal || outVal.startsWith('-')) {
                io.error(
                    `Error: --out requires a path value that does not start with '-' (got '${outVal ?? '(missing)'}')` +
                        (outVal?.startsWith('-')
                            ? ` — '${outVal}' looks like a swallowed flag, not a directory`
                            : ' (e.g., --out ./GodotPack)'),
                );
                return 1;
            }
            outDir = outVal;
            i += 1;
        }
    }

    const projectPath = args[0];
    if (!projectPath || projectPath.startsWith('-')) {
        io.error(`Error: expected a project.json path as the first argument (got '${projectPath ?? '(missing)'}')`);
        io.error('Hint: project.json must be the first argument; flags follow (world-forge-export-godot <project.json> [--out ./GodotPack]).');
        return 1;
    }

    for (let i = 1; i < args.length; i++) {
        const tok = args[i];
        if (tok === '--out') {
            i += 1;
            continue;
        }
        if (!tok.startsWith('-')) {
            io.error(`Error: unexpected argument '${tok}'.`);
            io.error('Hint: world-forge-export-godot <project.json> [--out ./GodotPack]');
            return 1;
        }
    }

    let raw: string;
    try {
        raw = await readFile(resolve(projectPath), 'utf-8');
    } catch (err) {
        io.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
        io.error('Hint: pass a readable WorldProject JSON path as the first argument.');
        return 1;
    }

    let project: WorldProject;
    try {
        project = JSON.parse(raw) as WorldProject;
    } catch {
        io.error(`Error: "${projectPath}" is not valid JSON`);
        io.error('Hint: the input must be a WorldProject JSON document.');
        return 1;
    }

    const projectAbs = resolve(projectPath);
    const result = exportToGodot(project, {
        includeWorldTscn,
        assetBaseDir: dirname(projectAbs),
        assetFs: nodeAssetFs,
    });

    if (!result.success) {
        io.error('Godot export failed:');
        for (const e of result.errors) {
            io.error(`  [${e.path}] ${e.message}`);
        }
        io.error(
            'Hint: fix the listed validation/converter errors in the source project, then re-run. Use --validate-only to check without writing.',
        );
        return 1;
    }

    if (validateOnly) {
        io.log('Validation passed.');
        for (const w of result.warnings) io.log(`  - ${w}`);
        io.log(
            `Fidelity: ${result.fidelity.summary.losslessPercent}% lossless (${result.fidelity.summary.total} entries); incomplete=${result.fidelity.summary.incomplete}`,
        );
        return 0;
    }

    const resolvedOut = resolve(outDir);
    try {
        const existing = await stat(resolvedOut);
        if (!existing.isDirectory()) {
            io.error(`Error: --out path "${resolvedOut}" already exists and is not a directory.`);
            io.error(`Hint: pass a writable directory path to --out (or remove the existing file at ${resolvedOut}) and retry.`);
            return 1;
        }
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            const message = err instanceof Error ? err.message : String(err);
            io.error(`Error: cannot access --out path "${resolvedOut}": ${message}`);
            io.error(`Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`);
            return 1;
        }
    }

    const packForJson = { ...result.contentPack, worldSceneTscn: '' };

    try {
        await mkdir(resolvedOut, { recursive: true });
        io.stderrWrite(
            `Converting Godot pack: ${result.contentPack.zones.length} zones, ${Object.keys(result.contentPack.files).length} files — writing to disk...\n`,
        );
        await writeFile(join(resolvedOut, 'pack.json'), JSON.stringify(packForJson, null, 2));
        await writeFile(join(resolvedOut, 'fidelity.json'), JSON.stringify(result.fidelity, null, 2));
        await writeFile(
            join(resolvedOut, 'project.godot'),
            buildProjectGodot({
                name: result.contentPack.meta.name,
                mainScene: includeWorldTscn && result.contentPack.worldSceneTscn ? 'res://world.tscn' : undefined,
            }),
        );
        if (includeWorldTscn && result.contentPack.worldSceneTscn) {
            await writeFile(join(resolvedOut, 'world.tscn'), result.contentPack.worldSceneTscn);
        } else {
            await rm(join(resolvedOut, 'world.tscn'), { force: true });
        }

        const writtenManagedFiles = new Set<string>();

        // Write stamped resources at the project root so res://world_data/... resolves.
        for (const [resourcePath, body] of Object.entries(result.contentPack.files)) {
            const rel = resourcePathToRel(resourcePath);
            if (!rel) {
                io.error(`Error: cannot write file for resourcePath "${resourcePath}": empty relative path`);
                io.error(`Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`);
                return 1;
            }
            const dest = join(resolvedOut, rel);
            await mkdir(dirname(dest), { recursive: true });
            await writeFile(dest, body);
            writtenManagedFiles.add(resolve(dest));
        }

        for (const copy of result.assetCopies) {
            const dest = join(resolvedOut, copy.destRel);
            await mkdir(dirname(dest), { recursive: true });
            await copyFile(copy.sourceAbs, dest);
            writtenManagedFiles.add(resolve(dest));
        }

        await pruneUnreferencedFiles(join(resolvedOut, 'world_data'), writtenManagedFiles);
        await pruneUnreferencedFiles(join(resolvedOut, 'assets'), writtenManagedFiles);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        io.error(`Error: cannot write Godot pack under "${resolvedOut}": ${message}`);
        io.error(`Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`);
        return 1;
    }

    io.log(`Exported to ${resolvedOut}/`);
    io.log(
        `  ${result.contentPack.zones.length} zones, ${result.contentPack.dialogues.length} dialogues, ${Object.keys(result.contentPack.files).length} files, ${result.contentPack.zoneGates.length} zoneGates`,
    );
    io.log(
        `  Fidelity: ${result.fidelity.summary.losslessPercent}% lossless (${result.fidelity.summary.total} entries); incomplete=${result.fidelity.summary.incomplete}`,
    );
    for (const w of result.warnings) io.log(`  - ${w}`);

    if (verbose) {
        io.log('\n--- Fidelity entries ---');
        for (const e of result.fidelity.entries) {
            io.log(`  [${e.level}/${e.severity}] ${e.domain}: ${e.message}`);
        }
    }

    return 0;
}

if (invokedAsCli()) {
    process.stdout.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EPIPE') process.exit(0);
        throw err;
    });
    runGodotCli(process.argv.slice(2)).then((code) => process.exit(code)).catch((err: Error) => {
        console.error(`Fatal: ${err.message}`);
        if (process.argv.includes('--verbose') && err.stack) {
            console.error(err.stack);
        }
        process.exit(1);
    });
}
