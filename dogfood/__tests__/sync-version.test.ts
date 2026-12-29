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

describe('sync-version.mjs --vitest-report single-pass mode (225b6d60)', () => {
    function localEnv(root: string): NodeJS.ProcessEnv {
        const env: NodeJS.ProcessEnv = { ...process.env, WORLD_FORGE_SYNC_VERSION_ROOT: root };
        delete env.CI;
        delete env.GITHUB_ACTIONS;
        return env;
    }

    function createFixtureRepo(opts: { version?: string; readmeCount?: string } = {}): string {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-sync-report-'));
        const version = opts.version ?? '5.5.0';
        const readmeCount = opts.readmeCount ?? '4384';
        writeFileSync(
            join(tmp, 'package.json'),
            JSON.stringify({ name: 'tmp-report', version, type: 'module' }),
        );
        writeFileSync(
            join(tmp, 'README.md'),
            `# Temp\n<!-- version:start -->\nv${version} — ${readmeCount} tests\n<!-- version:end -->\n`,
        );
        // Poison vitest.config.mjs so any accidental Vitest spawn crashes immediately.
        writeFileSync(
            join(tmp, 'vitest.config.mjs'),
            `throw new Error('Vitest must NOT be spawned when --vitest-report is provided');\n`,
        );
        return tmp;
    }

    it('--help documents --vitest-report in both space and equals forms', () => {
        const env = { ...process.env };
        delete env.CI;
        delete env.GITHUB_ACTIONS;
        const stdout = execFileSync(process.execPath, [SCRIPT, '--help'], {
            cwd: REPO_ROOT,
            encoding: 'utf-8',
            timeout: 15_000,
            env,
        });
        expect(stdout).toContain('--vitest-report <path>');
        expect(stdout).toContain('--vitest-report=<path>');
    });

    it('--check with --vitest-report <path> and --vitest-report=<path> passes on matching count without spawning Vitest', () => {
        const tmp = createFixtureRepo({ version: '5.5.0', readmeCount: '4384' });
        try {
            const reportPath = join(tmp, 'vitest-report.json');
            writeFileSync(
                reportPath,
                JSON.stringify({
                    success: true,
                    numTotalTests: 4384,
                    numFailedTests: 0,
                    numFailedTestSuites: 0,
                }),
            );

            for (const args of [
                ['--check', '--vitest-report', reportPath],
                ['--check', `--vitest-report=${reportPath}`],
            ]) {
                const res = spawnSync(process.execPath, [SCRIPT, ...args], {
                    cwd: REPO_ROOT,
                    encoding: 'utf-8',
                    env: { ...localEnv(tmp), CI: 'true', GITHUB_ACTIONS: 'true' },
                    timeout: 10_000,
                });
                expect(res.status, args.join(' ')).toBe(0);
                expect(res.stdout).toContain('README matches package.json v5.5.0 and vitest\'s real count (4384 tests)');
            }
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('--check with --vitest-report detects drifted test count without spawning Vitest', () => {
        const tmp = createFixtureRepo({ version: '5.5.0', readmeCount: '4300' });
        try {
            const reportPath = join(tmp, 'vitest-report.json');
            writeFileSync(
                reportPath,
                JSON.stringify({
                    success: true,
                    numTotalTests: 4384,
                    numFailedTests: 0,
                    numFailedTestSuites: 0,
                }),
            );

            for (const args of [
                ['--check', '--vitest-report', reportPath],
                ['--check', `--vitest-report=${reportPath}`],
            ]) {
                const res = spawnSync(process.execPath, [SCRIPT, ...args], {
                    cwd: REPO_ROOT,
                    encoding: 'utf-8',
                    env: localEnv(tmp),
                    timeout: 10_000,
                });
                expect(res.status, args.join(' ')).toBe(1);
                expect(res.stderr).toContain('README says "4300 tests", vitest reports 4384.');
                expect(res.stderr).toContain('Run: node scripts/sync-version.mjs --sync-tests');
            }
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('--sync-tests with --vitest-report stamps README without spawning Vitest and preserves comma style', () => {
        const tmp = createFixtureRepo({ version: '5.5.0', readmeCount: '4,300' });
        try {
            const reportPath = join(tmp, 'vitest-report.json');
            writeFileSync(
                reportPath,
                JSON.stringify({
                    success: true,
                    numTotalTests: 4384,
                    numFailedTests: 0,
                    numFailedTestSuites: 0,
                }),
            );

            const syncRes = spawnSync(process.execPath, [SCRIPT, '--sync-tests', `--vitest-report=${reportPath}`], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 10_000,
            });
            expect(syncRes.status).toBe(0);
            expect(syncRes.stdout).toContain('README.md stamped: version v5.5.0, test count 4384.');

            const updated = readFileSync(join(tmp, 'README.md'), 'utf-8');
            expect(updated).toContain('v5.5.0 — 4,384 tests');

            const checkRes = spawnSync(process.execPath, [SCRIPT, '--check', '--vitest-report', reportPath], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 10_000,
            });
            expect(checkRes.status).toBe(0);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('exits 2 when --vitest-report is missing its value, given a flag as value, duplicated, or used without a mode', () => {
        const tmp = createFixtureRepo();
        try {
            const cases: Array<{ label: string; args: string[]; pattern: RegExp }> = [
                { label: 'missing-trailing', args: ['--check', '--vitest-report'], pattern: /requires a file path/ },
                { label: 'next-arg-is-flag', args: ['--vitest-report', '--check'], pattern: /requires a file path/ },
                { label: 'empty-equals', args: ['--check', '--vitest-report='], pattern: /requires a file path/ },
                { label: 'flag-after-equals', args: ['--check', '--vitest-report=--sync-tests'], pattern: /requires a file path/ },
                { label: 'duplicate-flag', args: ['--check', '--vitest-report', 'a.json', '--vitest-report=b.json'], pattern: /only be specified once/ },
                { label: 'missing-mode', args: ['--vitest-report', 'report.json'], pattern: /requires --check or --sync-tests/ },
                { label: 'unexpected-positional', args: ['--check', 'stray-arg'], pattern: /unexpected argument/ },
            ];

            for (const c of cases) {
                const res = spawnSync(process.execPath, [SCRIPT, ...c.args], {
                    cwd: REPO_ROOT,
                    encoding: 'utf-8',
                    env: localEnv(tmp),
                    timeout: 10_000,
                });
                expect(res.status, c.label).toBe(2);
                expect(res.stderr, c.label).toMatch(c.pattern);
            }
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('exits 2 on missing report file, invalid JSON, or missing/non-numeric numTotalTests', () => {
        const tmp = createFixtureRepo();
        try {
            const missingPath = join(tmp, 'does-not-exist.json');
            const missingRes = spawnSync(process.execPath, [SCRIPT, '--check', '--vitest-report', missingPath], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 10_000,
            });
            expect(missingRes.status).toBe(2);
            expect(missingRes.stderr).toContain('[sync-version] could not read vitest report');
            expect(missingRes.stderr).not.toMatch(/\bat\s+\S+:\d+:\d+/);

            const badJsonPath = join(tmp, 'bad.json');
            writeFileSync(badJsonPath, '{ not valid json');
            const badJsonRes = spawnSync(process.execPath, [SCRIPT, '--check', '--vitest-report', badJsonPath], {
                cwd: REPO_ROOT,
                encoding: 'utf-8',
                env: localEnv(tmp),
                timeout: 10_000,
            });
            expect(badJsonRes.status).toBe(2);
            expect(badJsonRes.stderr).toContain('[sync-version] could not parse vitest JSON report');
            expect(badJsonRes.stderr).not.toMatch(/\bat\s+JSON\.parse/);

            for (const [label, payload] of [
                ['missing-numTotalTests', { success: true, numFailedTests: 0, numFailedTestSuites: 0 }],
                ['string-numTotalTests', { success: true, numTotalTests: '4384', numFailedTests: 0 }],
                ['negative-numTotalTests', { success: true, numTotalTests: -1, numFailedTests: 0 }],
            ] as const) {
                const p = join(tmp, `${label}.json`);
                writeFileSync(p, JSON.stringify(payload));
                const res = spawnSync(process.execPath, [SCRIPT, '--check', '--vitest-report', p], {
                    cwd: REPO_ROOT,
                    encoding: 'utf-8',
                    env: localEnv(tmp),
                    timeout: 10_000,
                });
                expect(res.status, label).toBe(2);
                expect(res.stderr, label).toContain('no numeric numTotalTests');
            }
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('exits 1 when --vitest-report indicates a failed run (success:false, numFailedTests>0, or numFailedTestSuites>0) and refuses to stamp README', () => {
        const tmp = createFixtureRepo({ version: '5.5.0', readmeCount: '100' });
        try {
            const originalReadme = readFileSync(join(tmp, 'README.md'), 'utf-8');
            const failCases: Array<{ label: string; payload: Record<string, unknown> }> = [
                { label: 'success-false', payload: { success: false, numTotalTests: 4384, numFailedTests: 0, numFailedTestSuites: 0 } },
                { label: 'failed-tests', payload: { success: true, numTotalTests: 4384, numFailedTests: 1, numFailedTestSuites: 0 } },
                { label: 'failed-suites', payload: { success: true, numTotalTests: 4384, numFailedTests: 0, numFailedTestSuites: 1 } },
            ];

            for (const fc of failCases) {
                const p = join(tmp, `${fc.label}.json`);
                writeFileSync(p, JSON.stringify(fc.payload));
                for (const mode of ['--check', '--sync-tests']) {
                    const res = spawnSync(process.execPath, [SCRIPT, mode, '--vitest-report', p], {
                        cwd: REPO_ROOT,
                        encoding: 'utf-8',
                        env: localEnv(tmp),
                        timeout: 10_000,
                    });
                    expect(res.status, `${fc.label} ${mode}`).toBe(1);
                    expect(res.stderr, `${fc.label} ${mode}`).toMatch(/vitest suite failed/i);
                }
            }
            expect(readFileSync(join(tmp, 'README.md'), 'utf-8')).toBe(originalReadme);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('.github/workflows/ci.yml emits vitest-report.json once and feeds it to sync-version --check', () => {
        const ci = readFileSync(resolve(REPO_ROOT, '.github/workflows/ci.yml'), 'utf-8');
        expect(ci).toContain('--reporter=default --reporter=junit --outputFile.junit=junit.xml --reporter=json --outputFile.json=vitest-report.json');
        expect(ci).toContain('node scripts/sync-version.mjs --check --vitest-report vitest-report.json');
    });
});
