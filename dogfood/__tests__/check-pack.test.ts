// check-pack.test.ts — regression coverage for F-0c84342c & F-9bbb1236.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const SCRIPT = resolve(REPO_ROOT, 'scripts/check-pack.mjs');
const SCRIPT_URL = pathToFileURL(SCRIPT).href;

function writeFakeNpmScript(dir: string, body: string): string {
    const scriptPath = join(dir, 'fake-npm.mjs');
    writeFileSync(scriptPath, body, 'utf8');
    return scriptPath;
}

function makeEnv(root: string, fakeNpm?: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) {
        if (k.toLowerCase() === 'npm_execpath') continue;
        env[k] = v;
    }
    env.WORLD_FORGE_CHECK_PACK_ROOT = root;
    if (fakeNpm) env.npm_execpath = fakeNpm;
    return env;
}

describe('check-pack.mjs error handling & guards (F-0c84342c)', () => {
    it('exits 2 with a clean diagnostic when packages/ directory is missing', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-cp-missing-'));
        try {
            const res = spawnSync(process.execPath, [SCRIPT], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
                env: { ...process.env, WORLD_FORGE_CHECK_PACK_ROOT: tmp },
            });
            expect(res.status).toBe(2);
            expect(res.stderr).toContain('[check-pack] packages directory not found:');
            expect(res.stderr).not.toMatch(/\bat\s+\S+:\d+:\d+/);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('reports malformed sub-package package.json without aborting remaining packages', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-cp-badjson-'));
        try {
            const fakeNpm = writeFakeNpmScript(
                tmp,
                `console.log(JSON.stringify([{ files: [{ path: 'package.json' }, { path: 'README.md' }, { path: 'LICENSE' }, { path: 'index.js' }], size: 500, unpackedSize: 1200 }]));\n`,
            );
            mkdirSync(join(tmp, 'packages', 'a-bad'), { recursive: true });
            writeFileSync(join(tmp, 'packages', 'a-bad', 'package.json'), '{ not valid json');

            mkdirSync(join(tmp, 'packages', 'z-good'), { recursive: true });
            writeFileSync(
                join(tmp, 'packages', 'z-good', 'package.json'),
                JSON.stringify({ name: '@tmp/z-good', version: '1.0.0', main: 'index.js' }),
            );

            const res = spawnSync(process.execPath, [SCRIPT], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
                env: makeEnv(tmp, fakeNpm),
            });
            expect(res.status).toBe(1);
            expect(res.stderr).toMatch(/pack packages\/a-bad\r?\n {2}FAIL package\.json:/);
            expect(res.stderr).not.toMatch(/\bat\s+JSON\.parse/);
            expect(res.stdout).toMatch(/pack @tmp\/z-good\r?\n {2}ok 4 files \(500 bytes\) — unpacked 1\.2 kB \(1200 bytes\)/);
            expect(res.stderr).toContain('check-pack: 1 package(s) failed');
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });
});

describe('check-pack.mjs pack validation & determinism (F-9bbb1236)', () => {
    it('fails when checked === 0 (empty or private-only packages/)', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-cp-empty-'));
        try {
            mkdirSync(join(tmp, 'packages', 'priv-pkg'), { recursive: true });
            writeFileSync(
                join(tmp, 'packages', 'priv-pkg', 'package.json'),
                JSON.stringify({ name: '@tmp/priv', version: '1.0.0', private: true }),
            );

            const res = spawnSync(process.execPath, [SCRIPT], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
                env: { ...process.env, WORLD_FORGE_CHECK_PACK_ROOT: tmp },
            });
            expect(res.status).toBe(1);
            expect(res.stderr).toContain('[check-pack] no publishable packages found');
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('rejects missing, zero, negative, or non-numeric size / unpackedSize in CLI pack output', () => {
        const cases = [
            { label: 'missing-size', payload: [{ files: [{ path: 'README.md' }, { path: 'LICENSE' }], unpackedSize: 100 }] },
            { label: 'zero-size', payload: [{ files: [{ path: 'README.md' }, { path: 'LICENSE' }], size: 0, unpackedSize: 100 }] },
            { label: 'string-size', payload: [{ files: [{ path: 'README.md' }, { path: 'LICENSE' }], size: '123', unpackedSize: 100 }] },
            { label: 'missing-unpacked', payload: [{ files: [{ path: 'README.md' }, { path: 'LICENSE' }], size: 100 }] },
            { label: 'negative-unpacked', payload: [{ files: [{ path: 'README.md' }, { path: 'LICENSE' }], size: 100, unpackedSize: -5 }] },
        ];

        for (const c of cases) {
            const tmp = mkdtempSync(join(tmpdir(), `wf-cp-${c.label}-`));
            try {
                const fakeNpm = writeFakeNpmScript(tmp, `console.log(${JSON.stringify(JSON.stringify(c.payload))});\n`);
                mkdirSync(join(tmp, 'packages', 'pkg'), { recursive: true });
                writeFileSync(
                    join(tmp, 'packages', 'pkg', 'package.json'),
                    JSON.stringify({ name: `@tmp/${c.label}`, version: '1.0.0' }),
                );
                const res = spawnSync(process.execPath, [SCRIPT], {
                    cwd: REPO_ROOT,
                    encoding: 'utf8',
                    timeout: 15_000,
                    env: makeEnv(tmp, fakeNpm),
                });
                expect(res.status, c.label).toBe(1);
                expect(res.stderr, c.label).toMatch(/FAIL npm pack --dry-run:.*(size|unpackedSize)/);
            } finally {
                rmSync(tmp, { recursive: true, force: true });
            }
        }
    });

    it('scans packages in deterministic sorted order', () => {
        const tmp = mkdtempSync(join(tmpdir(), 'wf-cp-sort-'));
        try {
            const fakeNpm = writeFakeNpmScript(
                tmp,
                `console.log(JSON.stringify([{ files: [{ path: 'package.json' }, { path: 'README.md' }, { path: 'LICENSE' }], size: 100, unpackedSize: 200 }]));\n`,
            );
            for (const name of ['zeta', 'alpha', 'mid']) {
                mkdirSync(join(tmp, 'packages', name), { recursive: true });
                writeFileSync(
                    join(tmp, 'packages', name, 'package.json'),
                    JSON.stringify({ name: `@tmp/${name}`, version: '1.0.0' }),
                );
            }
            const res = spawnSync(process.execPath, [SCRIPT], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
                env: makeEnv(tmp, fakeNpm),
            });
            expect(res.status).toBe(0);
            const alphaIdx = res.stdout.indexOf('pack @tmp/alpha');
            const midIdx = res.stdout.indexOf('pack @tmp/mid');
            const zetaIdx = res.stdout.indexOf('pack @tmp/zeta');
            expect(alphaIdx).toBeGreaterThanOrEqual(0);
            expect(alphaIdx).toBeLessThan(midIdx);
            expect(midIdx).toBeLessThan(zetaIdx);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('validates module, browser, typesVersions entrypoints and rejects non-finite/non-positive sizes in validatePackManifest', () => {
        const probe = [
            `import { validatePackManifest } from ${JSON.stringify(SCRIPT_URL)};`,
            `const entryVerdict = validatePackManifest(`,
            `  {`,
            `    name: '@tmp/entries',`,
            `    module: './dist/index.mjs',`,
            `    browser: { './dist/node.js': './dist/browser.js', 'fs': false },`,
            `    typesVersions: { '*': { 'sub': ['dist/sub.d.ts'] } },`,
            `  },`,
            `  { files: ['README.md', 'LICENSE'], size: 100, unpackedSize: 200 },`,
            `);`,
            `const sizeVerdict = validatePackManifest(`,
            `  { name: '@tmp/badsize' },`,
            `  { files: ['README.md', 'LICENSE'], size: Number.NaN, unpackedSize: 0 },`,
            `);`,
            `console.log(JSON.stringify({ entryVerdict, sizeVerdict }));`,
        ].join('\n');

        const out = JSON.parse(
            execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
            }),
        ) as {
            entryVerdict: { missing: string[]; sizeErrors: string[] };
            sizeVerdict: { sizeErrors: string[] };
        };

        expect(out.entryVerdict.missing).toEqual([
            'dist/index.mjs (declared in module)',
            'dist/browser.js (declared in browser["./dist/node.js"])',
            'dist/sub.d.ts (declared in typesVersions["*"]["sub"][0])',
        ]);
        expect(out.entryVerdict.sizeErrors).toEqual([]);
        expect(out.sizeVerdict.sizeErrors).toHaveLength(2);
    });

    it('formats tarball and unpacked byte sizes clearly in summary and error output (F-10d6fc62)', () => {
        const probe = [
            `import { formatBytes, formatPackSummaryLine, validatePackManifest } from ${JSON.stringify(SCRIPT_URL)};`,
            `const formatted = {`,
            `  b: formatBytes(500),`,
            `  kb: formatBytes(45200),`,
            `  mb: formatBytes(1150000),`,
            `};`,
            `const summaries = {`,
            `  small: formatPackSummaryLine(3, 100, 200),`,
            `  mixed: formatPackSummaryLine(4, 500, 1200),`,
            `  large: formatPackSummaryLine(12, 45200, 128400),`,
            `};`,
            `const over = validatePackManifest({ name: '@tmp/over' }, { files: ['README.md', 'LICENSE'], size: 1200000, unpackedSize: 3600000 });`,
            `console.log(JSON.stringify({ formatted, summaries, sizeErrors: over.sizeErrors }));`,
        ].join('\n');

        const out = JSON.parse(
            execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
                cwd: REPO_ROOT,
                encoding: 'utf8',
                timeout: 15_000,
            }),
        ) as {
            formatted: { b: string; kb: string; mb: string };
            summaries: { small: string; mixed: string; large: string };
            sizeErrors: string[];
        };

        expect(out.formatted).toEqual({ b: '500 B', kb: '45.2 kB', mb: '1.15 MB' });
        expect(out.summaries.small).toBe('  ok 3 files (100 bytes) — unpacked 200 bytes');
        expect(out.summaries.mixed).toBe('  ok 4 files (500 bytes) — unpacked 1.2 kB (1200 bytes)');
        expect(out.summaries.large).toBe('  ok 12 files (45200 bytes) — tarball 45.2 kB, unpacked 128.4 kB (128400 bytes)');
        expect(out.sizeErrors).toEqual([
            'tarball size 1200000 bytes (1.20 MB) exceeds 1150000 bytes (1.15 MB)',
            'unpacked size 3600000 bytes (3.60 MB) exceeds 3500000 bytes (3.50 MB)',
        ]);
    });
});
