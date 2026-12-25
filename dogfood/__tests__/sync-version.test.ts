// sync-version.test.ts — regression coverage for F-adf9c645.
//
// Default (write) mode used to stamp README.md during `npm prebuild`, which
// CI runs before `npm run check-version`. --check then read the already
// rewritten file and could not see committed README version drift. In CI
// the default write is now a no-op; --check stays a read-only comparison
// against the committed README.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const SCRIPT = resolve(REPO_ROOT, 'scripts/sync-version.mjs');

describe('sync-version.mjs CI write guard (F-adf9c645)', () => {
    it('default mode refuses to write when CI is set', () => {
        const stdout = execFileSync(process.execPath, [SCRIPT], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            timeout: 15_000,
            env: { ...process.env, CI: 'true', GITHUB_ACTIONS: 'true' },
        });
        expect(stdout).toMatch(/refusing to write README/);
        expect(stdout).not.toMatch(/stamped/);
    });

    it('default mode refuses to write when GITHUB_ACTIONS is set without CI=true', () => {
        const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_ACTIONS: 'true' };
        delete env.CI;
        const stdout = execFileSync(process.execPath, [SCRIPT], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            timeout: 15_000,
            env,
        });
        expect(stdout).toMatch(/refusing to write README/);
        expect(stdout).not.toMatch(/stamped/);
    });
});

describe('sync-version.mjs help / unknown flags (F-2c5673a7)', () => {
    function localEnv(): NodeJS.ProcessEnv {
        const env = { ...process.env };
        delete env.CI;
        delete env.GITHUB_ACTIONS;
        return env;
    }

    it('--help prints the three modes and does not stamp', () => {
        const stdout = execFileSync(process.execPath, [SCRIPT, '--help'], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            timeout: 15_000,
            env: localEnv(),
        });
        expect(stdout).toMatch(/node scripts\/sync-version\.mjs --check/);
        expect(stdout).toMatch(/node scripts\/sync-version\.mjs --sync-tests/);
        expect(stdout).not.toMatch(/stamped/);
        expect(stdout).not.toMatch(/already matches/);
        expect(stdout).not.toMatch(/refusing to write/);
    });

    it('-h is the same as --help', () => {
        const stdout = execFileSync(process.execPath, [SCRIPT, '-h'], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            timeout: 15_000,
            env: localEnv(),
        });
        expect(stdout).toMatch(/--check/);
        expect(stdout).toMatch(/--sync-tests/);
        expect(stdout).not.toMatch(/stamped/);
    });

    it('unknown flag prints the three modes and exits 2 without writing', () => {
        try {
            execFileSync(process.execPath, [SCRIPT, '--not-a-real-flag'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                timeout: 15_000,
                env: localEnv(),
            });
            throw new Error('expected exit 2');
        } catch (err) {
            const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
            if (e.message === 'expected exit 2') throw err;
            expect(e.status).toBe(2);
            const text = `${e.stdout ?? ''}${e.stderr ?? ''}`;
            expect(text).toMatch(/unknown flag/);
            expect(text).toMatch(/--check/);
            expect(text).toMatch(/--sync-tests/);
            expect(text).not.toMatch(/stamped/);
            expect(text).not.toMatch(/already matches/);
        }
    });
});

describe('sync-version.mjs comma-formatted test counts (F-6c2a00a6)', () => {
    it('syncTestCountInBlock handles comma-formatted and plain counts without corruption', () => {
        const scriptUrl = pathToFileURL(SCRIPT).href;
        const probe = [
            `import { syncTestCountInBlock } from ${JSON.stringify(scriptUrl)};`,
            `console.log(JSON.stringify({`,
            `  commaSame: syncTestCountInBlock('<strong>v5.3.0</strong> — 4,031 tests, 7 packages', 4031),`,
            `  commaUpdated: syncTestCountInBlock('<strong>v5.3.0</strong> — 4,031 tests, 7 packages', 4050),`,
            `  commaShrink: syncTestCountInBlock('<strong>v5.3.0</strong> — 4,031 tests, 7 packages', 950),`,
            `  millionUpdated: syncTestCountInBlock('v1.0.0 — 1,000,000 tests', 1000042),`,
            `  plainSame: syncTestCountInBlock('<strong>v5.3.0</strong> — 4031 tests, 7 packages', 4031),`,
            `  plainUpdated: syncTestCountInBlock('<strong>v5.3.0</strong> — 4031 tests, 7 packages', 4050),`,
            `  missing: syncTestCountInBlock('<strong>v5.3.0</strong> — no count here', 4050),`,
            `  malformed: syncTestCountInBlock('<strong>v5.3.0</strong> — 4,03 tests', 4050),`,
            `}));`,
        ].join('\n');

        const out = JSON.parse(
            execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                timeout: 15_000,
            }),
        ) as Record<string, { found: boolean; drifted: boolean; currentCount: string | null; nextBlock: string }>;

        expect(out.commaSame).toEqual({
            found: true,
            drifted: false,
            currentCount: '4,031',
            nextBlock: '<strong>v5.3.0</strong> — 4,031 tests, 7 packages',
        });
        expect(out.commaUpdated).toEqual({
            found: true,
            drifted: true,
            currentCount: '4,031',
            nextBlock: '<strong>v5.3.0</strong> — 4,050 tests, 7 packages',
        });
        expect(out.commaShrink.nextBlock).toBe('<strong>v5.3.0</strong> — 950 tests, 7 packages');
        expect(out.millionUpdated.nextBlock).toBe('v1.0.0 — 1,000,042 tests');
        expect(out.plainSame.drifted).toBe(false);
        expect(out.plainUpdated.nextBlock).toBe('<strong>v5.3.0</strong> — 4050 tests, 7 packages');
        expect(out.missing.found).toBe(false);
        expect(out.malformed.found).toBe(false);
    });

    it('CLI --sync-tests rewrites "4,031 tests" cleanly without producing "4,1 tests"', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-comma-'));
        try {
            writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'tmp-comma', version: '5.3.0', type: 'module' }));
            writeFileSync(
                join(tmp, 'README.md'),
                '# Temp\n<!-- version:start -->\nv5.3.0 — 4,031 tests\n<!-- version:end -->\n',
            );
            writeFileSync(
                join(tmp, 'vitest.config.mjs'),
                `export default { test: { include: ['pass.test.mjs'] } };\n`,
            );
            writeFileSync(
                join(tmp, 'pass.test.mjs'),
                `import { it, expect } from 'vitest';\nit('passes', () => { expect(1).toBe(1); });\n`,
            );

            const env: NodeJS.ProcessEnv = { ...process.env, WORLD_FORGE_SYNC_VERSION_ROOT: tmp };
            delete env.CI;
            delete env.GITHUB_ACTIONS;

            const checkRes = spawnSync(process.execPath, [SCRIPT, '--check'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env,
                timeout: 20_000,
            });
            expect(checkRes.status).toBe(1);
            expect(checkRes.stderr).toContain('README says "4,031 tests", vitest reports 1.');

            const syncRes = spawnSync(process.execPath, [SCRIPT, '--sync-tests'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env,
                timeout: 20_000,
            });
            expect(syncRes.status).toBe(0);
            const updatedReadme = readFileSync(join(tmp, 'README.md'), 'utf-8');
            expect(updatedReadme).toContain('v5.3.0 — 1 tests');
            expect(updatedReadme).not.toContain('4,1 tests');
            expect(updatedReadme).not.toContain('4,031 tests');
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    }, 30_000);
});

describe('sync-version.mjs error handling & CI short-circuit (F-123aebd4)', () => {
    function localEnv(root: string): NodeJS.ProcessEnv {
        const env: NodeJS.ProcessEnv = { ...process.env, WORLD_FORGE_SYNC_VERSION_ROOT: root };
        delete env.CI;
        delete env.GITHUB_ACTIONS;
        return env;
    }

    it('exits 2 with a concise [sync-version] error when root package.json is missing', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-nopkg-'));
        try {
            const res = spawnSync(process.execPath, [SCRIPT, '--check'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 15_000,
            });
            expect(res.status).toBe(2);
            expect(res.stderr).toContain('[sync-version] could not read or parse root package.json');
            expect(res.stderr).not.toMatch(/\bat\s+\S+:\d+:\d+/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('exits 2 with a concise [sync-version] error when root package.json is malformed JSON', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-badpkg-'));
        try {
            writeFileSync(join(tmp, 'package.json'), '{ broken json');
            const res = spawnSync(process.execPath, [SCRIPT, '--check'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 15_000,
            });
            expect(res.status).toBe(2);
            expect(res.stderr).toContain('[sync-version] could not read or parse root package.json');
            expect(res.stderr).not.toMatch(/\bat\s+JSON\.parse/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('exits 2 with a concise [sync-version] error when README.md is missing', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-noreadme-'));
        try {
            writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'tmp-root', version: '1.0.0' }));
            const res = spawnSync(process.execPath, [SCRIPT, '--check'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 15_000,
            });
            expect(res.status).toBe(2);
            expect(res.stderr).toContain('[sync-version] could not read README.md');
            expect(res.stderr).not.toMatch(/\bat\s+\S+:\d+:\d+/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('short-circuits --sync-tests immediately in CI without reading files or running vitest', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-ci-short-'));
        try {
            const res = spawnSync(process.execPath, [SCRIPT, '--sync-tests'], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: { ...process.env, CI: 'true', WORLD_FORGE_SYNC_VERSION_ROOT: tmp },
                timeout: 10_000,
            });
            expect(res.status).toBe(0);
            expect(res.stdout).toMatch(/refusing to write README/);
            expect(res.stdout).not.toMatch(/stamped/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });
});
