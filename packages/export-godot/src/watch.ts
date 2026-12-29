/**
 * watch.ts — zero-dependency node:fs --watch helper (CLI-only).
 *
 * NEVER re-export this file from src/index.ts or src/export.ts so browser
 * bundles stay completely free of node:fs imports.
 */

import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';

export const DEFAULT_WATCH_DEBOUNCE_MS = 120;

export interface WatchIo {
    log: (line: string) => void;
    error: (line: string) => void;
}

export type WatchBuildOutcome =
    | {
          ok: true;
          summary: string;
          warnings?: string[];
          strictDiagnostic?: string;
      }
    | {
          ok: false;
          transient?: boolean;
          diagnostics: string[];
      };

export interface WatchLoopOptions {
    projectPath: string;
    projectAbs: string;
    outDir: string;
    debounceMs?: number;
    signal?: AbortSignal;
    io: WatchIo;
    buildOnce: () => Promise<WatchBuildOutcome>;
    /** Optional fs.watch override for deterministic debounce testing (defaults to node:fs watch). */
    watchDir?: typeof fsWatch;
}

export function formatWatchTimestamp(date: Date = new Date()): string {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `[${hh}:${mm}:${ss}]`;
}

export function isMatchingWatchedBasename(
    eventFilename: string | Buffer | null | undefined,
    targetBasename: string,
): boolean {
    if (eventFilename === null || eventFilename === undefined) return true;
    const changed = basename(String(eventFilename));
    if (!changed) return true;
    if (changed === targetBasename) return true;
    if (process.platform === 'win32') {
        return changed.toLowerCase() === targetBasename.toLowerCase();
    }
    return false;
}

export function sleepMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run an initial export and then watch `dirname(projectAbs)` (filtered to
 * `basename(projectAbs)`) with debounced, single-flight serialized rebuilds.
 * Exits cleanly with code 0 on SIGINT, SIGTERM, or `options.signal` abort.
 */
export async function runWatchLoop(options: WatchLoopOptions): Promise<number> {
    const {
        projectPath,
        projectAbs,
        outDir,
        io,
        buildOnce,
        signal,
        watchDir = fsWatch,
    } = options;
    const rawDebounce = options.debounceMs;
    const debounceMs =
        typeof rawDebounce === 'number' && Number.isFinite(rawDebounce) && rawDebounce >= 0
            ? rawDebounce
            : DEFAULT_WATCH_DEBOUNCE_MS;

    let closed = false;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let inFlight: Promise<void> | null = null;
    let pending = false;

    const executeBuild = async (isInitial: boolean): Promise<void> => {
        const started = Date.now();
        try {
            const outcome = await buildOnce();
            const elapsedMs = Math.max(0, Date.now() - started);
            const ts = formatWatchTimestamp();
            if (outcome.ok) {
                const verb = isInitial ? 'Built' : 'Rebuilt';
                io.log(`${ts} ${verb} in ${elapsedMs}ms -> ${outDir}/ (${outcome.summary})`);
                if (outcome.warnings) {
                    for (const w of outcome.warnings) {
                        io.log(`  - ${w}`);
                    }
                }
                if (outcome.strictDiagnostic) {
                    io.error(`${ts} ${outcome.strictDiagnostic}`);
                }
            } else {
                for (const line of outcome.diagnostics) {
                    io.error(`${ts} ${line}`);
                }
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            io.error(`${formatWatchTimestamp()} Rebuild failed: ${msg}`);
        }
    };

    const enqueueRebuild = (): Promise<void> => {
        if (closed) return Promise.resolve();
        if (inFlight !== null) {
            pending = true;
            return inFlight;
        }
        inFlight = (async () => {
            try {
                do {
                    pending = false;
                    if (closed) break;
                    await executeBuild(false);
                } while (pending && !closed);
            } finally {
                inFlight = null;
            }
        })();
        return inFlight;
    };

    let signalAborted = Boolean(signal?.aborted);
    let triggerShutdown: (() => void) | undefined;
    const onSigInt = () => {
        signalAborted = true;
        triggerShutdown?.();
    };
    const onSigTerm = () => {
        signalAborted = true;
        triggerShutdown?.();
    };
    const onAbort = () => {
        signalAborted = true;
        triggerShutdown?.();
    };

    process.on('SIGINT', onSigInt);
    process.on('SIGTERM', onSigTerm);
    if (signal && !signal.aborted) {
        signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
        await executeBuild(true);

        if (signalAborted || signal?.aborted) {
            io.log(`${formatWatchTimestamp()} Watch stopped.`);
            return 0;
        }

        const parentDir = dirname(projectAbs);
        const targetName = basename(projectAbs);
        let watcher: FSWatcher | undefined;

        try {
            watcher = watchDir(parentDir, { persistent: true }, (_eventType, filename) => {
                if (closed || signalAborted) return;
                if (!isMatchingWatchedBasename(filename, targetName)) return;
                if (debounceTimer !== undefined) {
                    clearTimeout(debounceTimer);
                }
                debounceTimer = setTimeout(() => {
                    debounceTimer = undefined;
                    void enqueueRebuild();
                }, debounceMs);
            });

            watcher.on('error', (err) => {
                if (closed || signalAborted) return;
                const msg = err instanceof Error ? err.message : String(err);
                io.error(`${formatWatchTimestamp()} Watch error on "${parentDir}": ${msg}`);
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            io.error(`Error: cannot watch "${projectPath}": ${msg}`);
            io.error('Hint: verify the parent directory exists and is readable.');
            return 1;
        }

        await new Promise<void>((resolveShutdown) => {
            let settled = false;
            const shutdown = async () => {
                if (settled) return;
                settled = true;
                closed = true;
                pending = false;
                if (debounceTimer !== undefined) {
                    clearTimeout(debounceTimer);
                    debounceTimer = undefined;
                }
                try {
                    watcher?.close();
                } catch {
                    // Ignore close errors during teardown.
                }
                if (inFlight !== null) {
                    try {
                        await inFlight;
                    } catch {
                        // Already logged inside executeBuild.
                    }
                }
                io.log(`${formatWatchTimestamp()} Watch stopped.`);
                resolveShutdown();
            };

            triggerShutdown = () => {
                void shutdown();
            };

            if (signalAborted || signal?.aborted) {
                void shutdown();
                return;
            }

            // Emit "Watching ..." only after OS signal handlers and triggerShutdown are armed.
            io.log(`${formatWatchTimestamp()} Watching ${projectPath} -> ${outDir}/ (Ctrl+C to stop)`);
        });

        return 0;
    } finally {
        process.removeListener('SIGINT', onSigInt);
        process.removeListener('SIGTERM', onSigTerm);
        signal?.removeEventListener('abort', onAbort);
    }
}
