/**
 * watch.test.ts — UE-FT-009 real node:fs --watch tests for world-forge-export-unreal.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';
import { runUnrealCli, type CliIo } from '../cli.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(__dirname, '../../dist/cli.js');

function captureIo(): { stdout: string[]; stderr: string[]; io: CliIo } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      log: (line: string) => stdout.push(line),
      error: (line: string) => stderr.push(line),
      stderrWrite: (line: string) => stderr.push(line),
    },
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000, intervalMs = 25): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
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
  it('rejects incompatible flags and non-project inputs with exit 1 + Hint', async () => {
    const outDir = join(tmpDir, 'incompat-out');
    const packDir = join(tmpDir, 'existing-pack');
    expect(await runUnrealCli([validJsonPath, '--out', packDir], captureIo().io)).toBe(0);

    const incompatibleCases: string[][] = [
      [validJsonPath, '--watch', '--validate-only'],
      [validJsonPath, '--watch', '--dry-run'],
      [validJsonPath, '--watch', '--version'],
      [validJsonPath, '--watch', '-v'],
      [validJsonPath, '--watch', '--detailed'],
      ['--summary', packDir, '--watch'],
      ['--verify', packDir, '--watch'],
      ['--diff', packDir, packDir, '--watch'],
      ['--watch'],
      [packDir, '--watch'],
      [join(packDir, 'pack.json'), '--watch'],
    ];

    for (const args of incompatibleCases) {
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

  it('debounces burst writes, survives invalid JSON + validation errors, handles atomic rename-on-save, reports --strict, and stops cleanly on AbortSignal', async () => {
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
      await waitFor(() => cap.stdout.some((l) => l.includes('Watching ')));
      expect(cap.stdout.some((l) => l.includes('Built in '))).toBe(true);
      expect(cap.stderr.some((l) => l.includes('--strict failed'))).toBe(true);

      const initialPack = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(initialPack.Name).toBe(minimalProject.name);
      expect(initialPack.Signature).toBeDefined();

      // 1. Burst writes (3 rapid writes inside 20ms) -> debounced into a single rebuild
      const beforeCount = cap.stdout.filter((l) => l.includes('Rebuilt in ')).length;
      for (let i = 1; i <= 3; i++) {
        await writeFile(
          projPath,
          JSON.stringify({ ...minimalProject, name: `Burst Name ${i}` }, null, 2),
        );
      }
      await waitFor(() => cap.stdout.filter((l) => l.includes('Rebuilt in ')).length >= beforeCount + 1);
      await new Promise((r) => setTimeout(r, 180));
      expect(cap.stdout.filter((l) => l.includes('Rebuilt in ')).length).toBe(beforeCount + 1);
      const afterBurst = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(afterBurst.Name).toBe('Burst Name 3');

      // 2. Invalid JSON -> diagnostic logged to stderr, last-known-good --out preserved
      const errCountBefore = cap.stderr.length;
      await writeFile(projPath, '{ broken json !!!');
      await waitFor(() => cap.stderr.slice(errCountBefore).some((l) => l.includes('not valid JSON')));
      const stillGood = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(stillGood.Name).toBe('Burst Name 3');

      // 3. Schema validation failure -> diagnostic logged, last-known-good --out preserved
      const valErrBefore = cap.stderr.length;
      await writeFile(projPath, JSON.stringify({ ...minimalProject, spawnPoints: [] }));
      await waitFor(() => cap.stderr.slice(valErrBefore).some((l) => l.includes('Validation failed')));
      const stillGood2 = JSON.parse(await readFile(join(outDir, 'pack.json'), 'utf-8'));
      expect(stillGood2.Name).toBe('Burst Name 3');

      // 4. Atomic rename-on-save recovery -> rebuilds cleanly
      const tmpSave = join(workProjDir, '.world.json.save.tmp');
      await writeFile(tmpSave, JSON.stringify({ ...minimalProject, name: 'Recovered Rename World' }, null, 2));
      await rename(tmpSave, projPath);
      await waitFor(() => cap.stdout.filter((l) => l.includes('Rebuilt in ')).length >= beforeCount + 2);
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
