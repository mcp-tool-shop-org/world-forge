#!/usr/bin/env node
// cli.ts — world-forge-export-godot CLI

import { readFileSync, realpathSync } from 'node:fs';
import { copyFile, readFile, readdir, rm, stat, unlink, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportToGodot, GODOT_PACK_FORMAT_VERSION } from './export.js';
import type { FidelityEntry, FidelitySummary } from './fidelity.js';
import type { WorldProject } from '@world-forge/schema';
import { buildProjectGodot } from './godot-project.js';
import { nodeAssetFs, resourcePathToRel } from './copy-assets-node.js';

export const USAGE = `Usage: world-forge-export-godot <project.json> [options]

Export a WorldProject to a loadable Godot 4 project (.tscn + .tres + project.godot).

Options:
  --out <dir>              Output directory (default: ./GodotPack).
                           Also accepts --out=<dir>. <dir> must be a path and must not start with '-'
  --validate-only          Validate without writing files
  --verbose                Show detailed export diagnostics (includes err.stack on failure)
  --warnings-only          Show non-lossless/warning fidelity entries (hides lossless/info)
  --strict                 Exit 1 when fidelity reports dropped entries or incomplete=true
  --include-world-tscn     Emit world.tscn (default)
  --no-world-tscn          Skip .tscn generation (JSON pack + .tres + project.godot)
  -v, -V, --version        Print package and pack format versions and exit 0
  -h, --help               Show this help

Exit codes:
  0  success (or --validate-only passed)
  1  any error (bad args, unreadable input, invalid JSON, GodotExportError,
     write failure, or --strict triggered by dropped/incomplete content)

Pack format version: ${GODOT_PACK_FORMAT_VERSION}
  ${GODOT_PACK_FORMAT_VERSION} added \`files\` (resourcePath → .tres body) and \`zoneGates\`
  on the JSON pack so a data-driven loader does not need to parse the .tscn.
  Additional pack fields may be added in minor versions. Loaders should gate on
  pack format version, not a frozen field list.

Produces (under --out) a Godot 4 project root (File>Open Project):
  project.godot            — config_version=5, features 4.x, run/main_scene=res://world.tscn,
                             [autoload] WorldRuntime="*res://scripts/world_runtime.gd"
  world.tscn               — playable Godot 4 scene (omit with --no-world-tscn)
  world_data/              — .tres bodies at the res://-stripped resourcePath (exporter-managed; pruned on re-export)
  assets/                  — copied authored textures (exporter-managed; unreferenced files pruned on re-export)
  scripts/player.gd        — CharacterBody2D move script
  scripts/world_runtime.gd — WorldRuntime autoload singleton (hazards & zone entry gates)
  pack.json                — GodotContentPack JSON (meta, zones, zoneGates, files, …)
  fidelity.json            — lossless / approximated / dropped report

See also: world-forge-export-unreal (Unreal Engine 5 2.5D), world-forge-export (AI RPG Engine).`;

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

function getPackageVersion(): string {
    try {
        const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), '../package.json');
        const parsed = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: unknown };
        return typeof parsed.version === 'string' && parsed.version.length > 0 ? parsed.version : '0.0.0';
    } catch {
        return '0.0.0';
    }
}

function stripUtf8Bom(raw: string): string {
    return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

async function fileExists(path: string): Promise<boolean> {
    try {
        const st = await stat(path);
        return st.isFile();
    } catch {
        return false;
    }
}

function detectExportedPackKind(parsed: unknown): string | null {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if ('zones' in rec && 'map' in rec) return null;
    if (typeof rec.FormatVersion === 'string' && typeof rec.SourceProjectId === 'string') {
        return 'Unreal pack.json';
    }
    if (
        rec.Meta !== null &&
        typeof rec.Meta === 'object' &&
        !Array.isArray(rec.Meta) &&
        typeof (rec.Meta as Record<string, unknown>).FormatVersion === 'string'
    ) {
        return 'Unreal content pack';
    }
    if (
        rec.meta !== null &&
        typeof rec.meta === 'object' &&
        !Array.isArray(rec.meta) &&
        typeof (rec.meta as Record<string, unknown>).formatVersion === 'string'
    ) {
        return 'Godot pack.json';
    }
    return null;
}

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

const LONG_FLAGS = [
    '--help',
    '--version',
    '--out',
    '--validate-only',
    '--verbose',
    '--warnings-only',
    '--strict',
    '--include-world-tscn',
    '--no-world-tscn',
] as const;

const KNOWN_FLAGS = new Set<string>([...LONG_FLAGS, '-h', '-v', '-V']);
const STANDALONE_FLAGS = new Set<string>(['--help', '-h', '--version', '-v', '-V']);
const VALUE_FLAGS = new Set<string>(['--out']);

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

function suggestFlag(unknown: string): string | undefined {
    const uStem = unknown.replace(/^-+/, '');
    if (uStem.length < 2) return undefined;
    let best: string | undefined;
    let bestD = Infinity;
    for (const flag of LONG_FLAGS) {
        const fStem = flag.replace(/^-+/, '');
        const maxAllowed = Math.min(3, Math.floor(Math.min(uStem.length, fStem.length) / 2));
        if (maxAllowed < 1) continue;
        const d = levenshtein(uStem, fStem);
        if (d <= maxAllowed && d < bestD) {
            bestD = d;
            best = flag;
        }
    }
    return best;
}

function formatFidelitySummaryLine(summary: FidelitySummary, indent = ''): string {
    return `${indent}Fidelity: ${summary.losslessPercent}% lossless (${summary.total} entries, ${summary.dropped} dropped, ${summary.approximated} approximated); incomplete=${summary.incomplete}`;
}

function printFidelityEntries(
    entries: FidelityEntry[],
    verbose: boolean,
    warningsOnly: boolean,
    io: CliIo,
): void {
    if (!verbose && !warningsOnly) return;
    const filtered = warningsOnly
        ? entries.filter((e) => e.level !== 'lossless' || e.severity !== 'info')
        : entries;
    const header = warningsOnly
        ? `\n--- Fidelity entries (warnings only: ${filtered.length}/${entries.length}) ---`
        : '\n--- Fidelity entries ---';
    io.log(header);
    for (const e of filtered) {
        io.log(`  [${e.level}/${e.severity}] ${e.domain}: ${e.message}`);
    }
}

function checkStrictExitCode(summary: FidelitySummary, strict: boolean, io: CliIo): number {
    if (strict && (summary.incomplete || summary.dropped > 0)) {
        io.error(
            `Error: --strict failed — fidelity reported ${summary.dropped} dropped entr${summary.dropped === 1 ? 'y' : 'ies'} (incomplete=${summary.incomplete}).`,
        );
        io.error(
            'Hint: inspect --warnings-only or fidelity.json to resolve dropped fields/references in the source project, or omit --strict.',
        );
        return 1;
    }
    return 0;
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
    if (args.length === 0) {
        io.log(USAGE);
        return 0;
    }

    let wantHelp = false;
    let wantVersion = false;
    let validateOnly = false;
    let verbose = false;
    let warningsOnly = false;
    let strict = false;
    let includeWorldTscn = true;
    let outDir = './GodotPack';
    let seenOut = false;
    let seenNonStandaloneArg = false;

    for (let i = 0; i < args.length; i++) {
        const tok = args[i];
        if (!tok.startsWith('-')) {
            seenNonStandaloneArg = true;
            continue;
        }
        const eqIdx = tok.startsWith('--') ? tok.indexOf('=') : -1;
        const flagName = eqIdx !== -1 ? tok.slice(0, eqIdx) : tok;
        const inlineVal = eqIdx !== -1 ? tok.slice(eqIdx + 1) : undefined;

        if (!KNOWN_FLAGS.has(flagName)) {
            const suggestion = suggestFlag(flagName);
            io.error(`Error: unknown option '${tok}'.` + (suggestion ? ` Did you mean ${suggestion}?` : ''));
            if (args[0]?.startsWith('-') && suggestion && !STANDALONE_FLAGS.has(suggestion)) {
                io.error('Hint: project.json must be the first argument; flags follow.');
            } else if (!suggestion) {
                io.error('Hint: run world-forge-export-godot --help to see valid options.');
            }
            return 1;
        }

        if (inlineVal !== undefined && !VALUE_FLAGS.has(flagName)) {
            io.error(`Error: option '${flagName}' does not take a value (got '${tok}').`);
            return 1;
        }

        if (flagName === '--help' || flagName === '-h') {
            wantHelp = true;
        } else if (flagName === '--version' || flagName === '-v' || flagName === '-V') {
            wantVersion = true;
        } else if (flagName === '--validate-only') {
            validateOnly = true;
            seenNonStandaloneArg = true;
        } else if (flagName === '--verbose') {
            verbose = true;
            seenNonStandaloneArg = true;
        } else if (flagName === '--warnings-only') {
            warningsOnly = true;
            seenNonStandaloneArg = true;
        } else if (flagName === '--strict') {
            strict = true;
            seenNonStandaloneArg = true;
        } else if (flagName === '--no-world-tscn') {
            includeWorldTscn = false;
            seenNonStandaloneArg = true;
        } else if (flagName === '--include-world-tscn') {
            includeWorldTscn = true;
            seenNonStandaloneArg = true;
        } else if (flagName === '--out') {
            if (seenOut) {
                io.error('Error: duplicate --out option — pass --out only once.');
                io.error('Hint: world-forge-export-godot <project.json> [--out ./GodotPack]');
                return 1;
            }
            seenOut = true;
            seenNonStandaloneArg = true;
            const outVal = inlineVal !== undefined ? inlineVal : args[i + 1];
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
            if (inlineVal === undefined) {
                i += 1;
            }
        }
    }

    if (wantHelp) {
        io.log(USAGE);
        return 0;
    }

    if (wantVersion) {
        if (seenNonStandaloneArg) {
            io.error('Error: --version cannot be combined with export arguments.');
            return 1;
        }
        io.log(`world-forge-export-godot v${getPackageVersion()} (pack format ${GODOT_PACK_FORMAT_VERSION})`);
        return 0;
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
        if (tok.startsWith('--out=')) {
            continue;
        }
        if (!tok.startsWith('-')) {
            io.error(`Error: unexpected argument '${tok}'.`);
            io.error(`Hint: pass --out <dir> to set the output directory (e.g., world-forge-export-godot ${projectPath} --out ${tok}).`);
            return 1;
        }
    }

    const projectAbs = resolve(projectPath);
    let projectStat;
    try {
        projectStat = await stat(projectAbs);
    } catch (err) {
        io.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
        io.error('Hint: pass a readable WorldProject JSON path as the first argument.');
        return 1;
    }

    if (projectStat.isDirectory()) {
        const isExportedDir =
            (await fileExists(join(projectAbs, 'pack.json'))) ||
            (await fileExists(join(projectAbs, 'project.godot')));
        if (isExportedDir) {
            io.error(`Error: "${projectPath}" is an exported Godot pack/project directory, not a WorldProject JSON file.`);
            io.error('Hint: pass an authored WorldProject .json file as the first argument (e.g., world-forge-export-godot ./my-world.json --out ./GodotPack).');
        } else {
            io.error(`Error: "${projectPath}" is a directory, not a WorldProject JSON file.`);
            io.error(`Hint: pass an authored WorldProject .json file path (e.g., ${join(projectPath, 'project.json')}) as the first argument.`);
        }
        return 1;
    }

    let raw: string;
    try {
        raw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
    } catch (err) {
        io.error(`Error: cannot read "${projectPath}": ${(err as Error).message}`);
        io.error('Hint: pass a readable WorldProject JSON path as the first argument.');
        return 1;
    }

    let parsedJson: unknown;
    try {
        parsedJson = JSON.parse(raw);
    } catch (err) {
        io.error(`Error: "${projectPath}" is not valid JSON: ${(err as Error).message}`);
        io.error('Hint: check for syntax errors (trailing commas, unquoted keys, or truncated text) in the WorldProject JSON file.');
        return 1;
    }

    const exportedPackKind = detectExportedPackKind(parsedJson);
    if (exportedPackKind) {
        io.error(`Error: "${projectPath}" looks like an exported ${exportedPackKind}, not an authored WorldProject JSON file.`);
        io.error('Hint: <project.json> expects an authored WorldProject document, not an already-exported pack.json.');
        return 1;
    }

    const project = parsedJson as WorldProject;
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
        io.log(formatFidelitySummaryLine(result.fidelity.summary));
        printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);
        return checkStrictExitCode(result.fidelity.summary, strict, io);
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
    io.log(formatFidelitySummaryLine(result.fidelity.summary, '  '));
    for (const w of result.warnings) io.log(`  - ${w}`);

    printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);

    return checkStrictExitCode(result.fidelity.summary, strict, io);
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
