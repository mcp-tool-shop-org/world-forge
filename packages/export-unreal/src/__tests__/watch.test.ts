/**
 * watch.test.ts — UE-FT-009 real node:fs --watch tests for world-forge-export-unreal.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { readFileSync, type FSWatcher } from 'node:fs';
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { runUnrealCli, type CliIo } from '../cli.js';
import { runWatchLoop } from '../watch.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');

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

let tmpDir: string;
let validJsonPath: string;

beforeAll(async () => {
  await access(CLI_PATH);
  tmpDir = await mkdtemp(join(tmpdir(), 'wf-ue-watch-'));
  validJsonPath = join(tmpDir, 'valid.json');
  await writeFile(validJsonPath, JSON.stringify(minimalProject, null, 2));
});

afterAll(async () => {
  if (tmpDir) {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

describe('UE-FT-009: world-forge-export-unreal --watch', () => {
  it('rejects incompatible flags (exit 2) and non-project inputs (exit 1) with Hint', async () => {
    const outDir = join(tmpDir, 'incompat-out');
    const packDir = join(tmpDir, 'existing-pack');
    expect(await runUnrealCli([validJsonPath, '--out', packDir], captureIo().io)).toBe(0);

    const incompatibleFlagCases: string[][] = [
      [validJsonPath, '--watch', '--validate-only'],
      [validJsonPath, '--watch', '--dry-run'],
      [validJsonPath, '--watch', '--version'],
      [validJsonPath, '--watch', '-v'],
      [validJsonPath, '--watch', '--detailed'],
      ['--summary', packDir, '--watch'],
      ['--verify', packDir, '--watch'],
      ['--diff', packDir, packDir, '--watch'],
      ['--watch'],
    ];

    for (const args of incompatibleFlagCases) {
      const cap = captureIo();
      const code = await runUnrealCli(args, cap.io);
      expect(code, `expected exit 2 for ${args.join(' ')}`).toBe(2);
      const err = cap.stderr.join('\n');
      expect(err, `expected Hint in ${args.join(' ')}`).toContain('Hint:');
    }

    const nonProjectInputCases: string[][] = [
      [packDir, '--watch'],
      [join(packDir, 'pack.json'), '--watch'],
    ];

    for (const args of nonProjectInputCases) {
      const cap = captureIo();
      const code = await runUnrealCli(args, cap.io);
      expect(code, `expected exit 1 for ${args.join(' ')}`).toBe(1);
      const err = cap.stderr.join('\n');
      expect(err, `expected Hint in ${args.join(' ')}`).toContain('Hint:');
    }

    // --out pointing at regular file fails cleanly
    const regFile = join(tmpDir, 'file-not-dir.txt');
    await writeFile(regFile, 'x');
    const fileCap = captureIo();
    expect(await runUnrealCli([validJsonPath, '--watch', '--out', regFile], fileCap.io)).toBe(1);
    expect(fileCap.stderr.join('\n')).toContain('not a directory');
    void outDir;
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
        outDir: join(tmpDir, 'fake-watch-out'),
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

  it('rebuilds on burst writes, survives invalid JSON + validation errors, handles atomic rename-on-save, reports --strict, and stops cleanly on AbortSignal', async () => {
    const workProjDir = await mkdtemp(join(tmpDir, 'proj-'));
    const projPath = join(workProjDir, 'world.json');
    const outDir = join(tmpDir, 'watch-out');
    await writeFile(projPath, JSON.stringify(minimalProject, null, 2));

    const cap = captureIo();
    const ac = new AbortController();
    const runPromise = runUnrealCli(
      [projPath, '--out', outDir, '--watch', '--sign', '--strict'],
      cap.io,
      { signal: ac.signal, debounceMs: 80 },
    );

    try {
      await cap.waitFor(() => cap.stdout.some((l) => l.includes('Watching ')));
      expect(cap.stdout.some((l) => l.includes('Built in '))).toBe(true);
      expect(cap.stderr.some((l) => l.includes('--strict failed'))).toBe(true);

      const initialPack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(initialPack.Name).toBe(minimalProject.name);
      expect(initialPack.Signature).toBeDefined();

      // 1. Burst writes -> rebuild converges cleanly to final written content (Burst Name 3)
      const beforeCount = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length;
      for (let i = 1; i <= 3; i++) {
        await writeFile(
          projPath,
          JSON.stringify({ ...minimalProject, name: `Burst Name ${i}` }, null, 2),
        );
      }
      await cap.waitFor(() => {
        if (cap.stdout.filter((l) => l.includes('Rebuilt in ')).length < beforeCount + 1) return false;
        try {
          return JSON.parse(readFileSync(join(outDir, 'pack.json'), 'utf-8')).Name === 'Burst Name 3';
        } catch {
          return false;
        }
      });
      const afterBurstRebuilds = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length - beforeCount;
      expect(afterBurstRebuilds).toBeGreaterThanOrEqual(1);
      expect(afterBurstRebuilds).toBeLessThanOrEqual(3);
      const afterBurst = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(afterBurst.Name).toBe('Burst Name 3');

      // 2. Invalid JSON -> diagnostic logged to stderr, last-known-good --out preserved
      const errCountBefore = cap.stderr.length;
      await writeFile(projPath, '{ broken json !!!');
      await cap.waitFor(() => cap.stderr.slice(errCountBefore).some((l) => l.includes('not valid JSON')));
      const stillGood = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(stillGood.Name).toBe('Burst Name 3');

      // 3. Schema validation failure -> diagnostic logged, last-known-good --out preserved
      const valErrBefore = cap.stderr.length;
      await writeFile(projPath, JSON.stringify({ ...minimalProject, spawnPoints: [] }));
      await cap.waitFor(() => cap.stderr.slice(valErrBefore).some((l) => l.includes('Validation failed')));
      const stillGood2 = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(stillGood2.Name).toBe('Burst Name 3');

      // 4. Atomic rename-on-save recovery -> rebuilds cleanly
      const beforeRecoveryCount = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length;
      const tmpSave = join(workProjDir, '.world.json.save.tmp');
      await writeFile(tmpSave, JSON.stringify({ ...minimalProject, name: 'Recovered Rename World' }, null, 2));
      await rename(tmpSave, projPath);
      await cap.waitFor(() => cap.stdout.filter((l) => l.includes('Rebuilt in ')).length >= beforeRecoveryCount + 1);
      const recovered = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(recovered.Name).toBe('Recovered Rename World');
      expect(recovered.Signature).toBeDefined();
    } finally {
      ac.abort();
    }

    const code = await runPromise;
    expect(code).toBe(0);
    expect(cap.stdout.some((l) => l.includes('Watch stopped.'))).toBe(true);
  }, 15_000);

  it('runs compiled CLI subprocess in --watch mode and handles SIGINT clean exit 0', async () => {
    const subProj = join(tmpDir, 'sigint-world.json');
    const subOut = join(tmpDir, 'sigint-out');
    await writeFile(subProj, JSON.stringify(minimalProject, null, 2));

    // 1. Verify the real compiled CLI entrypoint (`node dist/cli.js ... --watch`)
    // starts, performs initial build, and arms the watcher. On POSIX, child.kill('SIGINT')
    // tests OS SIGINT delivery end-to-end; on Windows, Node terminates child.kill('SIGINT')
    // via TerminateProcess, so OS signal handler exit-0 is verified in step 2.
    const binRes = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolvePromise) => {
      const child = spawn(process.execPath, [CLI_PATH, subProj, '--out', subOut, '--watch'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      let signaled = false;
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf-8');
        if (!signaled && stdout.includes('Watching ')) {
          signaled = true;
          child.kill('SIGINT');
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.on('close', (code, signal) => {
        resolvePromise({ code, signal, stdout, stderr });
      });
      setTimeout(() => {
        if (!signaled) child.kill('SIGKILL');
      }, 10_000);
    });

    expect(binRes.stdout).toContain('Built in ');
    expect(binRes.stdout).toContain('Watching ');
    await access(join(subOut, 'pack.json'));
    if (process.platform !== 'win32') {
      expect(binRes.code).toBe(0);
      expect(binRes.stdout).toContain('Watch stopped.');
    }

    // 2. Verify compiled dist/cli.js SIGINT handler closes watcher, prints Watch stopped.,
    // and resolves exit code 0 in an isolated child Node process (works identically on Windows & POSIX).
    const cliUrl = pathToFileURL(CLI_PATH).href;
    const script = [
      `import { runUnrealCli } from ${JSON.stringify(cliUrl)};`,
      `const args = [${JSON.stringify(subProj)}, '--out', ${JSON.stringify(subOut)}, '--watch'];`,
      `let sent = false;`,
      `const io = {`,
      `  log: (l) => {`,
      `    console.log(l);`,
      `    if (!sent && l.includes('Watching ')) {`,
      `      sent = true;`,
      `      setImmediate(() => process.emit('SIGINT'));`,
      `    }`,
      `  },`,
      `  error: (l) => console.error(l),`,
      `  stderrWrite: (l) => process.stderr.write(l),`,
      `};`,
      `const code = await runUnrealCli(args, io);`,
      `process.exit(code);`,
    ].join('\n');

    const sigRes = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolvePromise) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf-8');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.on('close', (code) => {
        resolvePromise({ code, stdout, stderr });
      });
      setTimeout(() => {
        child.kill('SIGKILL');
      }, 10_000);
    });

    expect(sigRes.stderr).toBe('');
    expect(sigRes.code).toBe(0);
    expect(sigRes.stdout).toContain('Watching ');
    expect(sigRes.stdout).toContain('Watch stopped.');
  }, 15_000);
});
