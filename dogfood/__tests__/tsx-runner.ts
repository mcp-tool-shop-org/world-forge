// tsx-runner.ts — shared subprocess helper for dogfood/*.ts integration tests.
//
// F-225c7e6a: Spawns `process.execPath` directly against the local `tsx` CLI
// entrypoint (`node_modules/tsx/dist/cli.mjs`) with `shell: false` and
// `windowsHide: true`, avoiding Node 22+ `[DEP0190] DeprecationWarning` on
// `execFile(..., args, { shell: true })`, shell argv splitting on paths with
// spaces/metacharacters, `npx` `npm notice` stderr pollution, and orphaned
// child processes when a timeout kills an outer `cmd.exe` wrapper on Windows.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '../..');
export const SCHEMA_DIST = resolve(REPO_ROOT, 'packages/schema/dist/index.js');

export function resolveTsxCli(): string {
    const direct = resolve(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
    if (existsSync(direct)) return direct;
    const req = createRequire(import.meta.url);
    return req.resolve('tsx/cli');
}

export async function ensureDogfoodPrereqs(reason: string): Promise<string> {
    try {
        await access(SCHEMA_DIST);
    } catch {
        throw new Error(`${SCHEMA_DIST} not found. Run "npm run build" first — ${reason}`);
    }
    let tsxCli: string;
    try {
        tsxCli = resolveTsxCli();
        await access(tsxCli);
    } catch {
        throw new Error(
            'tsx CLI entrypoint not found at node_modules/tsx/dist/cli.mjs. Run "npm install" first.',
        );
    }
    await new Promise<void>((resolvePromise, reject) => {
        execFile(
            process.execPath,
            [tsxCli, '--version'],
            { cwd: REPO_ROOT, shell: false, windowsHide: true, timeout: 15_000 },
            (error) => {
                if (error) {
                    reject(
                        new Error(
                            `tsx failed to run via ${process.execPath} ${tsxCli}: ${error.message}`,
                        ),
                    );
                } else {
                    resolvePromise();
                }
            },
        );
    });
    return tsxCli;
}

export function runTsxScript(
    scriptPath: string,
    extraEnv: Record<string, string> = {},
    extraArgs: string[] = [],
): Promise<{ code: number; stdout: string; stderr: string }> {
    const tsxCli = resolveTsxCli();
    return new Promise((resolvePromise) => {
        execFile(
            process.execPath,
            [tsxCli, scriptPath, ...extraArgs],
            {
                cwd: REPO_ROOT,
                shell: false,
                windowsHide: true,
                timeout: 60_000,
                maxBuffer: 20 * 1024 * 1024,
                env: { ...process.env, ...extraEnv },
            },
            (error, stdout, stderr) => {
                const code = error
                    ? (typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
                        ? (error as unknown as { code: number }).code
                        : 1)
                    : 0;
                resolvePromise({ code, stdout: String(stdout), stderr: String(stderr) });
            },
        );
    });
}

/**
 * Lines on stderr that belong to the toolchain, not to the script under test.
 */
const BENIGN_STDERR = [
    /^npm notice\b/,
    /^npm warn\b/,
    /^npm WARN\b/,
    // convert-items reports hidden/container losses on stderr (F-06fd0fb3).
    /^\[convert-items\]/,
];

export function stderrDiagnostics(stderr: string): string[] {
    return stderr
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .filter((l) => !BENIGN_STDERR.some((p) => p.test(l)));
}
