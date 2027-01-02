#!/usr/bin/env node
// cli.ts — world-forge-export-godot CLI

import { constants as fsConstants, readFileSync, realpathSync } from 'node:fs';
import { lstat, open, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportToGodot, GODOT_PACK_FORMAT_VERSION, type GodotExportResult } from './export.js';
import type { FidelityEntry, FidelitySummary } from './fidelity.js';
import { unwrapWorldProjectEnvelope, type WorldProject } from '@world-forge/schema';
import { buildProjectGodot } from './godot-project.js';
import { nodeAssetFs, resourcePathToRel } from './copy-assets-node.js';
import { runWatchLoop, sleepMs, type WatchBuildOutcome } from './watch.js';

export const USAGE = `Usage: world-forge-export-godot <project.json> [options]

Export a WorldProject to a loadable Godot 4 project (.tscn + .tres + project.godot).

Options:
  --out <dir>              Output directory (default: ./GodotPack).
                           Also accepts --out=<dir>. <dir> must be a path and must not start with '-'
  --watch                  Watch <project.json> and rebuild --out atomically on changes
  --validate-only          Validate without writing files
  --verbose                Show detailed export diagnostics (includes err.stack on failure)
  --warnings-only          Show non-lossless/warning fidelity entries (hides lossless/info)
  --strict                 Exit 1 when fidelity reports dropped entries or incomplete=true
  --include-world-tscn     Emit world.tscn (default)
  --no-world-tscn          Skip .tscn generation (JSON pack + .tres + project.godot)
  -v, -V, --version        Print package and pack format versions and exit 0
  -h, --help               Show this help

Exit codes:
  0  success (or --validate-only passed, or --watch stopped cleanly)
  1  runtime/export error (unreadable input, invalid JSON, GodotExportError,
     write failure, or --strict triggered by dropped/incomplete content)
  2  invalid CLI usage (unknown option, missing/invalid option value,
     conflicting flags, missing <project.json>, or unexpected positional argument)

Pack format version: ${GODOT_PACK_FORMAT_VERSION}
  ${GODOT_PACK_FORMAT_VERSION} added \`files\` (resourcePath → .tres body) and \`zoneGates\`
  on the JSON pack so a data-driven loader does not need to parse the .tscn.
  Additional pack fields may be added in minor versions. Loaders should gate on
  pack format version, not a frozen field list.

Produces (under --out) a Godot 4 project root (File>Open Project):
  project.godot            — config_version=5, features 4.4 + GL Compatibility, run/main_scene=res://world.tscn,
                             [autoload] WorldRuntime="*res://scripts/world_runtime.gd"
  world.tscn               — playable Godot 4 scene (omit with --no-world-tscn)
  world_data/              — .tres bodies at the res://-stripped resourcePath (exporter-managed; pruned on re-export)
  assets/                  — copied authored textures (exporter-managed; unreferenced files pruned on re-export)
  scripts/player.gd        — CharacterBody2D move script
  scripts/world_runtime.gd — WorldRuntime autoload singleton (hazards & zone entry gates)
  scripts/resources/*.gd   — typed GDScript Resource classes attached to exported .tres files
  pack.json                — GodotContentPack JSON (meta, zones, zoneGates, files, …)
  fidelity.json            — lossless / approximated / dropped report

See also: world-forge-export-unreal (Unreal Engine 5 2.5D), world-forge-export (AI RPG Engine).`;

export const USAGE_ERROR = 2;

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

export interface RunGodotCliOptions {
    signal?: AbortSignal;
    debounceMs?: number;
}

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
    if (Object.hasOwn(rec, 'contentPack') || (Object.hasOwn(rec, 'packMeta') && Object.hasOwn(rec, 'manifest'))) {
        return 'AI RPG pack';
    }
    return null;
}

type CliProjectUnwrapResult =
    | { ok: true; project: WorldProject; warnings: string[] }
    | { ok: false; message: string; hint: string };

function unwrapCliProjectInput(
    parsedJson: unknown,
    projectPath: string,
    projectAbs: string,
): CliProjectUnwrapResult {
    const exportedPackKind = detectExportedPackKind(parsedJson);
    // Let unwrapWorldProjectEnvelope classify wrapped Unreal/Godot contentPack envelopes accurately.
    if (exportedPackKind && exportedPackKind !== 'AI RPG pack') {
        return {
            ok: false,
            message: `"${projectPath}" looks like an exported ${exportedPackKind}, not an authored WorldProject JSON file.`,
            hint: '<project.json> expects an authored WorldProject document, not an already-exported pack.json.',
        };
    }

    const unwrapped = unwrapWorldProjectEnvelope(parsedJson, {
        normalize: false,
        fileName: basename(projectAbs),
    });
    if (!unwrapped.ok) {
        return {
            ok: false,
            message: `"${projectPath}": ${unwrapped.message}`,
            hint: unwrapped.hint,
        };
    }

    return { ok: true, project: unwrapped.project, warnings: unwrapped.warnings };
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
    '--watch',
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
const INCOMPATIBLE_WITH_WATCH = new Set<string>([
    '--dry-run',
    '--summary',
    '--verify',
    '--diff',
    '--detailed',
]);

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

function formatStrictFailure(summary: FidelitySummary): { error: string; hint: string } | null {
    if (summary.incomplete || summary.dropped > 0) {
        return {
            error: `Error: --strict failed — fidelity reported ${summary.dropped} dropped entr${summary.dropped === 1 ? 'y' : 'ies'} (incomplete=${summary.incomplete}).`,
            hint: 'Hint: inspect --warnings-only or fidelity.json to resolve dropped fields/references in the source project, or omit --strict.',
        };
    }
    return null;
}

function checkStrictExitCode(summary: FidelitySummary, strict: boolean, io: CliIo): number {
    if (!strict) return 0;
    const fail = formatStrictFailure(summary);
    if (fail) {
        io.error(fail.error);
        io.error(fail.hint);
        return 1;
    }
    return 0;
}

function isPathContained(baseDir: string, targetPath: string): boolean {
    const rel = relative(baseDir, targetPath);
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
}

async function assertNotSymlink(targetPath: string, label: string): Promise<void> {
    try {
        const st = await lstat(targetPath);
        if (st.isSymbolicLink()) {
            throw new Error(`refusing to traverse symlink at ${label} ("${targetPath}")`);
        }
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw err;
    }
}

const IO_CONCURRENCY = 16;

async function runBounded<T>(
    items: readonly T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
    if (items.length === 0) return;
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let nextIndex = 0;
    let firstError: unknown;
    let hasError = false;
    const workers = Array.from({ length: limit }, async () => {
        while (!hasError) {
            const idx = nextIndex++;
            if (idx >= items.length) return;
            try {
                await worker(items[idx], idx);
            } catch (err) {
                if (!hasError) {
                    hasError = true;
                    firstError = err;
                }
                return;
            }
        }
    });
    await Promise.all(workers);
    if (hasError) throw firstError;
}

async function ensureContainedDir(
    realOut: string,
    targetDir: string,
    label: string,
    dirCache?: Map<string, Promise<string>>,
): Promise<string> {
    const resolvedTarget = resolve(targetDir);
    const cached = dirCache?.get(resolvedTarget);
    if (cached) return cached;

    const promise = (async () => {
        if (!isPathContained(realOut, resolvedTarget)) {
            throw new Error(`target directory "${label}" escapes output root ("${realOut}")`);
        }
        const rel = relative(realOut, resolvedTarget);
        const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : [];
        let current = realOut;
        for (const part of parts) {
            current = join(current, part);
            const stepCached = current !== resolvedTarget ? dirCache?.get(current) : undefined;
            if (stepCached) {
                current = await stepCached;
                continue;
            }
            const stepTarget = current;
            const stepPromise = (async () => {
                try {
                    const st = await lstat(stepTarget);
                    if (st.isSymbolicLink()) {
                        throw new Error(`refusing to traverse symlink at "${stepTarget}" (inside ${label})`);
                    }
                    if (!st.isDirectory()) {
                        throw new Error(`path "${stepTarget}" exists and is not a directory`);
                    }
                } catch (err) {
                    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
                        try {
                            await mkdir(stepTarget);
                        } catch (mkErr) {
                            if ((mkErr as NodeJS.ErrnoException).code !== 'EEXIST') throw mkErr;
                            const st2 = await lstat(stepTarget);
                            if (st2.isSymbolicLink()) {
                                throw new Error(`refusing to traverse symlink at "${stepTarget}" (inside ${label})`);
                            }
                            if (!st2.isDirectory()) {
                                throw new Error(`path "${stepTarget}" exists and is not a directory`);
                            }
                        }
                    } else {
                        throw err;
                    }
                }
                const realStep = await realpath(stepTarget);
                if (!isPathContained(realOut, realStep)) {
                    throw new Error(`resolved directory "${stepTarget}" escapes output root ("${realOut}")`);
                }
                return realStep;
            })();
            dirCache?.set(stepTarget, stepPromise);
            current = await stepPromise;
        }
        if (parts.length === 0) {
            const realTarget = await realpath(current);
            if (!isPathContained(realOut, realTarget)) {
                throw new Error(`resolved directory "${current}" escapes output root ("${realOut}")`);
            }
            return realTarget;
        }
        return current;
    })();
    dirCache?.set(resolvedTarget, promise);
    return promise;
}

async function ensureContainedDestination(
    realOut: string,
    destPath: string,
    label: string,
    dirCache?: Map<string, Promise<string>>,
): Promise<string> {
    const resolvedDest = resolve(destPath);
    if (!isPathContained(realOut, resolvedDest)) {
        throw new Error(`destination "${label}" escapes output root ("${realOut}")`);
    }
    const realParent = await ensureContainedDir(realOut, dirname(resolvedDest), label, dirCache);
    const candidateDest = join(realParent, basename(resolvedDest));
    await assertNotSymlink(candidateDest, label);
    return candidateDest;
}

async function pruneUnreferencedFiles(
    dir: string,
    keep: Set<string>,
    realOut: string,
    normalizedKeep?: Set<string>,
): Promise<boolean> {
    const keepLower = normalizedKeep ?? new Set(Array.from(keep, (p) => resolve(p).toLowerCase()));
    const resolvedDir = resolve(dir);
    if (!isPathContained(realOut, resolvedDir)) {
        throw new Error(`refusing to prune directory "${dir}" outside output root ("${realOut}")`);
    }
    try {
        const dirStat = await lstat(resolvedDir);
        if (dirStat.isSymbolicLink()) {
            throw new Error(`refusing to traverse symlink directory "${resolvedDir}" during pruning`);
        }
        if (!dirStat.isDirectory()) {
            throw new Error(`refusing to prune non-directory path "${resolvedDir}"`);
        }
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true;
        throw err;
    }
    const realDir = await realpath(resolvedDir);
    if (!isPathContained(realOut, realDir)) {
        throw new Error(`refusing to prune directory "${dir}" whose realpath escapes output root ("${realOut}")`);
    }
    let entries;
    try {
        entries = await readdir(realDir, { withFileTypes: true });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true;
        throw err;
    }
    let remaining = 0;
    await runBounded(entries, IO_CONCURRENCY, async (entry) => {
        const full = join(realDir, entry.name);
        const st = await lstat(full);
        if (st.isSymbolicLink()) {
            throw new Error(`refusing to traverse or delete symlink "${full}" during pruning`);
        }
        if (st.isDirectory()) {
            const empty = await pruneUnreferencedFiles(full, keep, realOut, keepLower);
            if (empty) {
                await rm(full, { recursive: true, force: true });
            } else {
                remaining++;
            }
        } else if (keepLower.has(resolve(full).toLowerCase())) {
            remaining++;
        } else {
            if (!isPathContained(realOut, full)) {
                throw new Error(`refusing to delete "${full}" outside output root ("${realOut}")`);
            }
            await unlink(full);
        }
    });
    return remaining === 0;
}

async function copyContainedAsset(
    sourceAbs: string,
    tmpPath: string,
    realBaseDir: string | undefined,
    label: string,
): Promise<void> {
    const srcStat = await lstat(sourceAbs);
    if (srcStat.isSymbolicLink()) {
        throw new Error(`refusing to copy symlink asset "${label}" ("${sourceAbs}")`);
    }
    if (!srcStat.isFile()) {
        throw new Error(`refusing to copy non-file asset "${label}" ("${sourceAbs}")`);
    }
    const realSource = await realpath(sourceAbs);
    if (realBaseDir !== undefined && !isPathContained(realBaseDir, realSource)) {
        throw new Error(
            `refusing to copy asset "${label}": resolved source "${realSource}" escapes base directory "${realBaseDir}"`,
        );
    }
    const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    const fh = await open(realSource, openFlags);
    try {
        const fdStat = await fh.stat();
        if (!fdStat.isFile()) {
            throw new Error(`refusing to copy non-file asset "${label}" ("${sourceAbs}")`);
        }
        const data = await fh.readFile();
        await writeFile(tmpPath, data);
    } finally {
        await fh.close();
    }
}

function stagePathFor(finalPath: string, nonce: string): string {
    return join(dirname(finalPath), `.${basename(finalPath)}${nonce}`);
}

export async function writeGodotPackToDisk(
    resolvedOut: string,
    result: GodotExportResult,
    includeWorldTscn: boolean,
    io: CliIo,
    emitProgress: boolean,
    assetBaseDir?: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
    const packForJson = { ...result.contentPack, worldSceneTscn: '' };
    const nonce = `.wf-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
    const stagedPayload: Array<{ tmpPath: string; finalPath: string }> = [];
    const stagedCommitLast: Array<{ tmpPath: string; finalPath: string }> = [];

    try {
        await assertNotSymlink(resolvedOut, '--out');
        await mkdir(resolvedOut, { recursive: true });
        await assertNotSymlink(resolvedOut, '--out');
        const realOut = await realpath(resolvedOut);
        const dirCache = new Map<string, Promise<string>>([[realOut, Promise.resolve(realOut)]]);

        if (emitProgress) {
            io.stderrWrite(
                `Converting Godot pack: ${result.contentPack.zones.length} zones, ${Object.keys(result.contentPack.files).length} files — writing to disk...\n`,
            );
        }

        const writtenManagedFiles = new Set<string>();
        const plannedTextWrites: Array<{ rel: string; body: string; label: string; managed: boolean }> = [];

        for (const [resourcePath, body] of Object.entries(result.contentPack.files)) {
            const rel = resourcePathToRel(resourcePath);
            if (!rel) {
                return {
                    ok: false,
                    message: `cannot write file for resourcePath "${resourcePath}": empty relative path`,
                };
            }
            plannedTextWrites.push({ rel, body, label: resourcePath, managed: true });
        }
        plannedTextWrites.push({
            rel: 'fidelity.json',
            body: JSON.stringify(result.fidelity, null, 2),
            label: 'fidelity.json',
            managed: false,
        });

        const plannedAssetCopies: Array<{ copy: (typeof result.assetCopies)[number]; rel: string }> = [];
        for (const copy of result.assetCopies) {
            const rel = resourcePathToRel(copy.destRel);
            if (!rel) {
                return {
                    ok: false,
                    message: `cannot copy asset "${copy.destRel}": empty relative path`,
                };
            }
            plannedAssetCopies.push({ copy, rel });
        }

        const packJsonBody = JSON.stringify(packForJson, null, 2);
        const projectGodotBody = buildProjectGodot({
            name: result.contentPack.meta.name,
            mainScene: includeWorldTscn && result.contentPack.worldSceneTscn ? 'res://world.tscn' : undefined,
        });

        // Stage all payload .tres / .gd / fidelity / asset copies to temp files with bounded concurrency.
        await runBounded(plannedTextWrites, IO_CONCURRENCY, async ({ rel, body, label, managed }) => {
            const dest = await ensureContainedDestination(realOut, join(realOut, rel), label, dirCache);
            if (managed) {
                writtenManagedFiles.add(resolve(dest));
            }
            const tmpPath = stagePathFor(dest, nonce);
            stagedPayload.push({ tmpPath, finalPath: dest });
            await writeFile(tmpPath, body);
        });

        const realBaseDir = assetBaseDir !== undefined && plannedAssetCopies.length > 0
            ? await realpath(assetBaseDir)
            : undefined;
        await runBounded(plannedAssetCopies, IO_CONCURRENCY, async ({ copy, rel }) => {
            const dest = await ensureContainedDestination(realOut, join(realOut, rel), copy.destRel, dirCache);
            const tmpPath = stagePathFor(dest, nonce);
            stagedPayload.push({ tmpPath, finalPath: dest });
            await copyContainedAsset(copy.sourceAbs, tmpPath, realBaseDir, copy.destRel);
            writtenManagedFiles.add(resolve(dest));
        });

        // Stage top-level entry files (world.tscn, project.godot, pack.json) last.
        const topLevelWrites: Array<{ rel: string; body: string }> = [];
        if (includeWorldTscn && result.contentPack.worldSceneTscn) {
            topLevelWrites.push({ rel: 'world.tscn', body: result.contentPack.worldSceneTscn });
        }
        topLevelWrites.push({ rel: 'project.godot', body: projectGodotBody });
        topLevelWrites.push({ rel: 'pack.json', body: packJsonBody });

        await runBounded(topLevelWrites, IO_CONCURRENCY, async ({ rel, body }) => {
            const dest = await ensureContainedDestination(realOut, join(realOut, rel), rel, dirCache);
            const tmpPath = stagePathFor(dest, nonce);
            stagedCommitLast.push({ tmpPath, finalPath: dest });
            await writeFile(tmpPath, body);
        });

        // Verify managed dirs before committing/pruning so a symlinked world_data/ or assets/ aborts cleanly.
        await Promise.all(
            ['world_data', 'assets'].map((managed) =>
                assertNotSymlink(join(realOut, managed), `${managed}/`),
            ),
        );

        // Commit payload files, prune stale managed dirs, then commit world.tscn / project.godot / pack.json.
        await runBounded(stagedPayload, IO_CONCURRENCY, async (s) => {
            await rename(s.tmpPath, s.finalPath);
        });
        await Promise.all([
            pruneUnreferencedFiles(join(realOut, 'world_data'), writtenManagedFiles, realOut),
            pruneUnreferencedFiles(join(realOut, 'assets'), writtenManagedFiles, realOut),
        ]);

        if (!(includeWorldTscn && result.contentPack.worldSceneTscn)) {
            const worldPath = join(realOut, 'world.tscn');
            await assertNotSymlink(worldPath, 'world.tscn');
            await rm(worldPath, { force: true });
        }
        await runBounded(stagedCommitLast, IO_CONCURRENCY, async (s) => {
            await rename(s.tmpPath, s.finalPath);
        });

        return { ok: true };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, message };
    } finally {
        await Promise.all([
            ...stagedPayload.map((s) => rm(s.tmpPath, { force: true }).catch(() => {})),
            ...stagedCommitLast.map((s) => rm(s.tmpPath, { force: true }).catch(() => {})),
        ]);
    }
}

function requirePathArg(flag: string, value: string | undefined, example: string, io: CliIo): string | null {
    if (!value || value.trim().length === 0 || value.startsWith('-')) {
        const got = value ?? '(missing)';
        const extra = value?.startsWith('-')
            ? ` — '${value}' looks like a swallowed flag, not a directory`
            : ` (e.g., ${flag} ${example})`;
        io.error(
            `Error: ${flag} requires a path value that does not start with '-' (got '${got}')${extra}`,
        );
        return null;
    }
    return value;
}

export async function runGodotCli(
    args: string[],
    io: CliIo = defaultIo,
    options?: RunGodotCliOptions,
): Promise<number> {
    if (args.length === 0) {
        io.log(USAGE);
        return 0;
    }

    let wantHelp = false;
    let wantVersion = false;
    let watch = false;
    let validateOnly = false;
    let verbose = false;
    let warningsOnly = false;
    let strict = false;
    let includeWorldTscn = true;
    let outDir = './GodotPack';
    let seenOut = false;
    let seenNonStandaloneArg = false;

    const hasWatchInArgs = args.some((a) => a === '--watch' || a.startsWith('--watch='));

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
            if (hasWatchInArgs && INCOMPATIBLE_WITH_WATCH.has(flagName)) {
                io.error(`Error: --watch cannot be combined with '${flagName}' (unknown option for world-forge-export-godot).`);
                io.error('Hint: remove incompatible flags when using --watch, or run world-forge-export-godot --help.');
                return USAGE_ERROR;
            }
            const suggestion = suggestFlag(flagName);
            io.error(`Error: unknown option '${tok}'.` + (suggestion ? ` Did you mean ${suggestion}?` : ''));
            if (args[0]?.startsWith('-') && suggestion && !STANDALONE_FLAGS.has(suggestion)) {
                io.error('Hint: project.json must be the first argument; flags follow.');
            } else if (!suggestion) {
                io.error('Hint: run world-forge-export-godot --help to see valid options.');
            }
            return USAGE_ERROR;
        }

        if (inlineVal !== undefined && !VALUE_FLAGS.has(flagName)) {
            io.error(`Error: option '${flagName}' does not take a value (got '${tok}').`);
            return USAGE_ERROR;
        }

        if (flagName === '--help' || flagName === '-h') {
            wantHelp = true;
        } else if (flagName === '--version' || flagName === '-v' || flagName === '-V') {
            wantVersion = true;
        } else if (flagName === '--watch') {
            watch = true;
            seenNonStandaloneArg = true;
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
                return USAGE_ERROR;
            }
            seenOut = true;
            seenNonStandaloneArg = true;
            const outVal = inlineVal !== undefined ? inlineVal : args[i + 1];
            const parsedOut = requirePathArg('--out', outVal, './GodotPack', io);
            if (parsedOut === null) return USAGE_ERROR;
            outDir = parsedOut;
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
            io.error('Hint: run `world-forge-export-godot --version` on its own.');
            return USAGE_ERROR;
        }
        io.log(`world-forge-export-godot v${getPackageVersion()} (pack format ${GODOT_PACK_FORMAT_VERSION})`);
        return 0;
    }

    if (watch && validateOnly) {
        io.error('Error: --watch cannot be combined with --validate-only.');
        io.error('Hint: remove --validate-only to watch and write --out on changes, or omit --watch for a one-shot validation.');
        return USAGE_ERROR;
    }

    const projectPath = args[0];
    if (!projectPath || projectPath.startsWith('-')) {
        io.error(`Error: expected a project.json path as the first argument (got '${projectPath ?? '(missing)'}')`);
        io.error('Hint: project.json must be the first argument; flags follow (world-forge-export-godot <project.json> [--out ./GodotPack]).');
        return USAGE_ERROR;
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
            return USAGE_ERROR;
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

    const resolvedOut = resolve(outDir);
    if (!validateOnly) {
        try {
            const existing = await lstat(resolvedOut);
            if (existing.isSymbolicLink()) {
                io.error(`Error: --out path "${resolvedOut}" is a symlink; refusing to write through a symlink.`);
                io.error('Hint: pass a real writable directory path to --out and retry.');
                return 1;
            }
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

        const realProjectAbs = await realpath(projectAbs).catch(() => projectAbs);
        let realOutForCheck = resolvedOut;
        try {
            realOutForCheck = await realpath(resolvedOut);
        } catch {
            // --out does not exist yet; lexical resolvedOut check applies.
        }
        if (
            isPathContained(resolvedOut, projectAbs)
            || isPathContained(realOutForCheck, realProjectAbs)
        ) {
            io.error(`Error: --out path "${resolvedOut}" cannot match or contain the input project "${projectAbs}".`);
            io.error('Hint: pass a dedicated output subdirectory to --out (e.g., --out ./GodotPack) so source files cannot be overwritten or pruned.');
            return 1;
        }
    }

    if (watch) {
        // Preflight: reject exported packs, Starter Kits (.wfkit.json), and unsupported bundle envelopes.
        try {
            const initialRaw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
            const initialParsed = JSON.parse(initialRaw) as unknown;
            const initialUnwrap = unwrapCliProjectInput(initialParsed, projectPath, projectAbs);
            if (!initialUnwrap.ok) {
                io.error(`Error: ${initialUnwrap.message}`);
                io.error(`Hint: ${initialUnwrap.hint}`);
                return 1;
            }
        } catch {
            // Syntax/transient read errors are handled gracefully inside the watch loop.
        }

        try {
            await mkdir(resolvedOut, { recursive: true });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            io.error(`Error: cannot create --out directory "${resolvedOut}": ${message}`);
            io.error(`Hint: check disk space, directory permissions on ${resolvedOut}, and retry with --out pointing at a writable path.`);
            return 1;
        }

        const buildOnce = async (): Promise<WatchBuildOutcome> => {
            let raw: string | undefined;
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    raw = stripUtf8Bom(await readFile(projectAbs, 'utf-8'));
                    if (raw.trim().length === 0 && attempt === 0) {
                        await sleepMs(25);
                        continue;
                    }
                    break;
                } catch (err) {
                    const code = (err as NodeJS.ErrnoException).code;
                    if ((code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY') && attempt === 0) {
                        await sleepMs(25);
                        continue;
                    }
                    const msg = err instanceof Error ? err.message : String(err);
                    return {
                        ok: false,
                        transient: code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY',
                        diagnostics: [
                            `Waiting for "${projectPath}" (${code ?? msg}) — keeping last-known-good output.`,
                        ],
                    };
                }
            }

            if (raw === undefined || raw.trim().length === 0) {
                return {
                    ok: false,
                    transient: true,
                    diagnostics: [`"${projectPath}" is empty mid-save — keeping last-known-good output.`],
                };
            }

            let parsedJson: unknown;
            try {
                parsedJson = JSON.parse(raw);
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                return {
                    ok: false,
                    diagnostics: [
                        `Error: "${projectPath}" is not valid JSON: ${msg} — keeping last-known-good output.`,
                    ],
                };
            }

            const unwrapped = unwrapCliProjectInput(parsedJson, projectPath, projectAbs);
            if (!unwrapped.ok) {
                return {
                    ok: false,
                    diagnostics: [
                        `Error: ${unwrapped.message} — keeping last-known-good output.`,
                        `Hint: ${unwrapped.hint}`,
                    ],
                };
            }

            const result = exportToGodot(unwrapped.project, {
                includeWorldTscn,
                assetBaseDir: dirname(projectAbs),
                assetFs: nodeAssetFs,
            });
            if (!result.success) {
                return {
                    ok: false,
                    diagnostics: [
                        'Godot export failed — keeping last-known-good output:',
                        ...result.errors.map((e) => `  [${e.path}] ${e.message}`),
                    ],
                };
            }

            const writeRes = await writeGodotPackToDisk(
                resolvedOut,
                result,
                includeWorldTscn,
                io,
                false,
                dirname(projectAbs),
            );
            if (!writeRes.ok) {
                return {
                    ok: false,
                    diagnostics: [
                        `Error: cannot write Godot pack under "${resolvedOut}": ${writeRes.message}`,
                    ],
                };
            }

            printFidelityEntries(result.fidelity.entries, verbose, warningsOnly, io);
            const strictMsg = strict ? formatStrictFailure(result.fidelity.summary)?.error : undefined;
            const summary = `${result.contentPack.zones.length} zones, ${Object.keys(result.contentPack.files).length} files`;

            return {
                ok: true,
                summary,
                warnings: result.warnings,
                strictDiagnostic: strictMsg,
            };
        };

        return runWatchLoop({
            projectPath,
            projectAbs,
            outDir: resolvedOut,
            debounceMs: options?.debounceMs,
            signal: options?.signal,
            io,
            buildOnce,
        });
    }

    // Standard one-shot export / --validate-only path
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

    const unwrapped = unwrapCliProjectInput(parsedJson, projectPath, projectAbs);
    if (!unwrapped.ok) {
        io.error(`Error: ${unwrapped.message}`);
        io.error(`Hint: ${unwrapped.hint}`);
        return 1;
    }

    for (const w of unwrapped.warnings) {
        io.error(`Warning: ${w}`);
    }

    const project = unwrapped.project;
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

    const writeRes = await writeGodotPackToDisk(
        resolvedOut,
        result,
        includeWorldTscn,
        io,
        true,
        dirname(projectAbs),
    );
    if (!writeRes.ok) {
        io.error(`Error: cannot write Godot pack under "${resolvedOut}": ${writeRes.message}`);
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
