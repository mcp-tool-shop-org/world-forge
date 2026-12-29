/**
 * watch.test.ts — Real node:fs --watch tests for world-forge-export-godot
 * plus browser-safe barrel import graph guard (no node:fs/node:crypto in index.ts).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, type FSWatcher } from 'node:fs';
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { runGodotCli, USAGE, type CliIo } from '../cli.js';
import { runWatchLoop } from '../watch.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(__dirname, '..');

function captureIo(): {
    stdout: string[];
    stderr: string[];
    waitFor: (predicate: () => boolean, timeoutMs?: number) => Promise<void>;
    io: CliIo;
} {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const listeners: Array<() => void> = [];
    const notify = () => {
        for (const fn of listeners.slice()) fn();
    };
    const waitFor = (predicate: () => boolean, timeoutMs = 5000): Promise<void> => {
        if (predicate()) return Promise.resolve();
        return new Promise<void>((resolveWait, rejectWait) => {
            const timer = setTimeout(() => {
                const idx = listeners.indexOf(check);
                if (idx !== -1) listeners.splice(idx, 1);
                rejectWait(new Error(`Timed out after ${timeoutMs}ms waiting for condition`));
            }, timeoutMs);
            const check = () => {
                if (!predicate()) return;
                clearTimeout(timer);
                const idx = listeners.indexOf(check);
                if (idx !== -1) listeners.splice(idx, 1);
                resolveWait();
            };
            listeners.push(check);
        });
    };
    return {
        stdout,
        stderr,
        waitFor,
        io: {
            log: (line: string) => {
                stdout.push(line);
                notify();
            },
            error: (line: string) => {
                stderr.push(line);
                notify();
            },
            stderrWrite: (line: string) => {
                stderr.push(line);
                notify();
            },
        },
    };
}

const STATIC_FROM_RE =
    /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[\s\S]*?from\s+['"]([^'"]+)['"]/g;

function staticImportSpecifiers(source: string): string[] {
    const out: string[] = [];
    const re = new RegExp(STATIC_FROM_RE.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
        out.push(match[1]);
    }
    return out;
}

function walkStaticGraph(entry: string): string[] {
    const seen = new Set<string>();
    const files: string[] = [];
    const queue = [entry];
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        files.push(file);
        const src = readFileSync(file, 'utf8');
        for (const spec of staticImportSpecifiers(src)) {
            if (!spec.startsWith('.')) continue;
            const resolved = spec.endsWith('.js') ? spec.slice(0, -3) + '.ts' : spec;
            queue.push(join(dirname(file), resolved));
        }
    }
    return files;
}

let tmpDir: string;
let validJsonPath: string;

beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'wf-godot-watch-'));
    validJsonPath = join(tmpDir, 'valid.json');
    await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
    if (tmpDir) {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

describe('Godot browser-safe barrel guard', () => {
    it('index.ts static import graph excludes watch.ts, cli.ts, copy-assets-node.ts, and node:fs', () => {
        const files = walkStaticGraph(join(srcDir, 'index.ts'));
        expect(files.some((f) => f.endsWith('watch.ts'))).toBe(false);
        expect(files.some((f) => f.endsWith('cli.ts'))).toBe(false);
        expect(files.some((f) => f.endsWith('copy-assets-node.ts'))).toBe(false);
        for (const file of files) {
            const src = readFileSync(file, 'utf8');
            expect(src, file).not.toMatch(/from\s+['"]node:fs(?:\/promises)?['"]/);
            expect(src, file).not.toMatch(/from\s+['"]node:crypto['"]/);
        }
    });
});

describe('world-forge-export-godot --watch', () => {
    it('documents --watch in USAGE and rejects incompatible flags (exit 2) and non-project inputs (exit 1) with Hint', async () => {
        expect(USAGE).toContain('--watch');

        const exportedDir = join(tmpDir, 'exported-pack');
        expect(await runGodotCli([validJsonPath, '--out', exportedDir], captureIo().io)).toBe(0);

        const incompatibleFlagCases: string[][] = [
            [validJsonPath, '--watch', '--validate-only'],
            [validJsonPath, '--watch', '--dry-run'],
            [validJsonPath, '--watch', '--version'],
            [validJsonPath, '--watch', '-v'],
            [validJsonPath, '--watch', '--summary', exportedDir],
            [validJsonPath, '--watch', '--verify', exportedDir],
            [validJsonPath, '--watch', '--diff', exportedDir, exportedDir],
            [validJsonPath, '--watch', '--detailed'],
            ['--watch'],
        ];

        for (const args of incompatibleFlagCases) {
            const cap = captureIo();
            const code = await runGodotCli(args, cap.io);
            expect(code, `expected exit 2 for ${args.join(' ')}`).toBe(2);
            expect(cap.stderr.join('\n'), `expected Hint in ${args.join(' ')}`).toContain('Hint:');
        }

        const nonProjectInputCases: string[][] = [
            [exportedDir, '--watch'],
            [join(exportedDir, 'pack.json'), '--watch'],
        ];

        for (const args of nonProjectInputCases) {
            const cap = captureIo();
            const code = await runGodotCli(args, cap.io);
            expect(code, `expected exit 1 for ${args.join(' ')}`).toBe(1);
            expect(cap.stderr.join('\n'), `expected Hint in ${args.join(' ')}`).toContain('Hint:');
        }
    });

    it('coalesces rapid burst events with exact trailing debounce (deterministic fake timers)', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const cap = captureIo();
            const ac = new AbortController();
            let emitFsChange: ((eventType: 'rename' | 'change', filename: string) => void) | null = null;
            let watcherClosed = false;
            let buildCalls = 0;

            const fakeWatchDir = ((
                _dir: unknown,
                _opts: unknown,
                listener?: (eventType: 'rename' | 'change', filename: string) => void,
            ) => {
                emitFsChange = listener ?? null;
                return {
                    close: () => {
                        watcherClosed = true;
                    },
                    on: () => {},
                } as unknown as FSWatcher;
            }) as unknown as typeof import('node:fs').watch;

            const loopPromise = runWatchLoop({
                projectPath: 'world.json',
                projectAbs: join(tmpDir, 'world.json'),
                outDir: join(tmpDir, 'fake-godot-watch-out'),
                debounceMs: 120,
                signal: ac.signal,
                io: cap.io,
                watchDir: fakeWatchDir,
                buildOnce: async () => {
                    buildCalls += 1;
                    return { ok: true, summary: `build-${buildCalls}` };
                },
            });

            await cap.waitFor(() => cap.stdout.some((l) => l.includes('Watching ')));
            expect(buildCalls).toBe(1);
            expect(emitFsChange).not.toBeNull();

            // 5 rapid change notifications spaced below debounceMs reset the trailing timer each time.
            for (let i = 0; i < 5; i++) {
                emitFsChange!('change', 'world.json');
                if (i < 4) vi.advanceTimersByTime(60);
            }

            // 119ms after final burst event: still no rebuild.
            vi.advanceTimersByTime(119);
            await Promise.resolve();
            expect(buildCalls).toBe(1);

            // +1ms reaches 120ms trailing debounce -> single coalesced rebuild.
            vi.advanceTimersByTime(1);
            await cap.waitFor(() => cap.stdout.filter((l) => l.includes('Rebuilt in ')).length === 1);
            expect(buildCalls).toBe(2);

            // Advance well beyond another debounce window -> no stray extra rebuilds.
            vi.advanceTimersByTime(500);
            await Promise.resolve();
            expect(buildCalls).toBe(2);

            ac.abort();
            expect(await loopPromise).toBe(0);
            expect(watcherClosed).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('rebuilds on burst writes, preserves last-known-good --out on invalid JSON/schema, handles atomic rename-on-save, and exits 0 on AbortSignal', async () => {
        const workDir = await mkdtemp(join(tmpDir, 'proj-'));
        const projPath = join(workDir, 'world.json');
        const outDir = join(tmpDir, 'godot-watch-out');
        await writeFile(projPath, JSON.stringify(minimalProject, null, 2));

        const cap = captureIo();
        const ac = new AbortController();
        const runPromise = runGodotCli(
            [projPath, '--out', outDir, '--watch', '--strict'],
            cap.io,
            { signal: ac.signal, debounceMs: 80 },
        );

        try {
            await cap.waitFor(() => cap.stdout.some((l) => l.includes('Watching ')));
            expect(cap.stdout.some((l) => l.includes('Built in '))).toBe(true);
            expect(cap.stderr.some((l) => l.includes('--strict failed'))).toBe(true);

            const initialPack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
            expect(initialPack.meta.name).toBe(minimalProject.name);
            await access(join(outDir, 'project.godot'));
            await access(join(outDir, 'world.tscn'));

            // 1. Burst writes -> rebuild converges cleanly to final written content (Godot Burst 3)
            const beforeCount = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length;
            for (let i = 1; i <= 3; i++) {
                await writeFile(
                    projPath,
                    JSON.stringify({ ...minimalProject, name: `Godot Burst ${i}` }, null, 2),
                );
            }
            await cap.waitFor(() => {
                if (cap.stdout.filter((l) => l.includes('Rebuilt in ')).length < beforeCount + 1) return false;
                try {
                    return JSON.parse(readFileSync(join(outDir, 'pack.json'), 'utf-8')).meta.name === 'Godot Burst 3';
                } catch {
                    return false;
                }
            });
            const afterBurstRebuilds = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length - beforeCount;
            expect(afterBurstRebuilds).toBeGreaterThanOrEqual(1);
            expect(afterBurstRebuilds).toBeLessThanOrEqual(3);
            const afterBurst = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
            expect(afterBurst.meta.name).toBe('Godot Burst 3');

            // 2. Invalid JSON -> diagnostic on stderr, last-known-good preserved
            const errStart = cap.stderr.length;
            await writeFile(projPath, '{ broken');
            await cap.waitFor(() => cap.stderr.slice(errStart).some((l) => l.includes('not valid JSON')));
            const stillGood = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
            expect(stillGood.meta.name).toBe('Godot Burst 3');

            // 3. Atomic rename-on-save recovery -> valid rebuild
            const beforeRecoveryCount = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length;
            const tmpSave = join(workDir, '.world.json.tmp');
            await writeFile(tmpSave, JSON.stringify({ ...minimalProject, name: 'Godot Recovered' }, null, 2));
            await rename(tmpSave, projPath);
            await cap.waitFor(() => cap.stdout.filter((l) => l.includes('Rebuilt in ')).length >= beforeRecoveryCount + 1);
            const recovered = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
            expect(recovered.meta.name).toBe('Godot Recovered');
            const godotIni = await readFile(join(outDir, 'project.godot'), 'utf-8');
            expect(godotIni).toContain('Godot Recovered');
        } finally {
            ac.abort();
        }

        const code = await runPromise;
        expect(code).toBe(0);
        expect(cap.stdout.some((l) => l.includes('Watch stopped.'))).toBe(true);
    }, 15_000);
});
