// smoke-pack-install.mjs — packs all publishable packages/* tarballs, installs
// them into an isolated temp directory outside the monorepo (resolving internal
// @world-forge/* wildcard dependencies strictly to the packed .tgz files),
// verifies ESM imports for every library/MCP package, and runs `--help` on
// every shipped CLI/MCP binary.

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function parsePackJson(raw) {
  const text = String(raw ?? '').trim();
  const start = text.search(/[[{]/);
  if (start === -1) throw new Error('npm pack --json produced no JSON payload');
  return JSON.parse(text.slice(start));
}

const thisFile = fileURLToPath(import.meta.url);
const defaultRoot = join(dirname(thisFile), '..');
const COMMAND_TIMEOUT_MS = 120_000;
const BIN_TIMEOUT_MS = 15_000;

export const USAGE = `Usage:
  node scripts/smoke-pack-install.mjs
    Pack every publishable packages/* workspace into .tgz tarballs, install
    them into an isolated temp project outside the monorepo, verify ESM
    imports for every library package, and run \`--help\` on every CLI/MCP binary.

  node scripts/smoke-pack-install.mjs --help
    Print this help and exit 0.`;

function resolveNpmCliJs() {
  const candidates = [];
  if (process.env.npm_execpath && /\.[cm]?js$/i.test(process.env.npm_execpath)) {
    candidates.push(process.env.npm_execpath);
  }
  const execDir = dirname(process.execPath);
  candidates.push(
    join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(execDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function runNpm(args, cwd) {
  const npmCliJs = resolveNpmCliJs();
  const opts = {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: COMMAND_TIMEOUT_MS,
  };
  if (npmCliJs) {
    return execFileSync(process.execPath, [npmCliJs, ...args], opts);
  }
  if (process.platform === 'win32') {
    return execFileSync(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', `npm ${args.join(' ')}`],
      opts,
    );
  }
  return execFileSync('npm', args, opts);
}

function toPosixFileSpec(absPath) {
  return `file:${absPath.replace(/\\/g, '/')}`;
}

/**
 * Discover all publishable (non-private) workspace packages under `packagesDir`.
 */
export function discoverPublishablePackages(packagesDir) {
  const entries = readdirSync(packagesDir, { withFileTypes: true });
  const dirs = entries
    .filter((d) => d.isDirectory() && existsSync(join(packagesDir, d.name, 'package.json')))
    .map((d) => d.name)
    .sort();

  const out = [];
  for (const dirName of dirs) {
    const pkgDir = join(packagesDir, dirName);
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
    if (!pkg || typeof pkg !== 'object' || pkg.private) continue;
    out.push({
      dirName,
      pkgDir,
      name: pkg.name,
      version: pkg.version,
      main: typeof pkg.main === 'string' ? pkg.main : null,
      exports: pkg.exports ?? null,
      bin: pkg.bin ?? null,
    });
  }
  return out;
}

/**
 * Extract the packed tarball filename from `npm pack --json` output.
 */
export function parseSinglePackFilename(rawJson) {
  const parsed = parsePackJson(rawJson);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!entry || typeof entry.filename !== 'string' || !entry.filename.trim()) {
    throw new Error('npm pack --json output did not include a valid tarball filename');
  }
  return entry.filename.trim();
}

/**
 * Build an isolated consumer `package.json` whose dependencies and overrides
 * pin every packed `@world-forge/*` package to its local `.tgz` tarball.
 */
export function buildIsolatedPackageJson(packedEntries) {
  const dependencies = {};
  const overrides = {};
  for (const entry of packedEntries) {
    const spec = toPosixFileSpec(entry.tarballPath);
    dependencies[entry.name] = spec;
    overrides[entry.name] = spec;
  }
  return {
    name: 'world-forge-pack-smoke-consumer',
    version: '0.0.0',
    private: true,
    type: 'module',
    dependencies,
    overrides,
  };
}

/**
 * Collect ESM import targets and CLI binary smoke targets from packed metadata.
 */
export function collectSmokeTargets(packedEntries) {
  const importTargets = [];
  const binTargets = [];

  for (const entry of packedEntries) {
    const hasRootExport =
      Boolean(entry.main) ||
      (entry.exports && typeof entry.exports === 'object' && '.' in entry.exports);
    if (hasRootExport) {
      importTargets.push(entry.name);
    }

    if (typeof entry.bin === 'string' && entry.bin.trim()) {
      binTargets.push({
        binName: entry.name.split('/').pop(),
        pkgName: entry.name,
        relPath: entry.bin.trim().replace(/^\.\//, ''),
      });
    } else if (entry.bin && typeof entry.bin === 'object' && !Array.isArray(entry.bin)) {
      for (const [binName, rel] of Object.entries(entry.bin)) {
        if (typeof rel !== 'string' || !rel.trim()) continue;
        binTargets.push({
          binName,
          pkgName: entry.name,
          relPath: rel.trim().replace(/^\.\//, ''),
        });
      }
    }
  }

  return { importTargets, binTargets };
}

function runCli() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  if (argv.length > 0) {
    console.error(`[smoke-pack-install] unexpected argument(s): ${argv.join(', ')}`);
    console.error(USAGE);
    process.exit(2);
  }

  const root = process.env.WORLD_FORGE_CHECK_PACK_ROOT
    ? resolve(process.env.WORLD_FORGE_CHECK_PACK_ROOT)
    : defaultRoot;
  const packagesDir = join(root, 'packages');
  if (!existsSync(packagesDir)) {
    console.error(`[smoke-pack-install] packages directory not found: ${packagesDir}`);
    process.exit(2);
  }

  const packages = discoverPublishablePackages(packagesDir);
  if (packages.length === 0) {
    console.error(`[smoke-pack-install] no publishable packages found under ${packagesDir}`);
    process.exit(1);
  }

  const scratch = mkdtempSync(join(tmpdir(), 'wf-pack-smoke-'));
  const tarballsDir = join(scratch, 'tarballs');
  const consumerDir = join(scratch, 'consumer');
  mkdirSync(tarballsDir, { recursive: true });
  mkdirSync(consumerDir, { recursive: true });

  try {
    const packedEntries = [];
    for (const pkg of packages) {
      const raw = runNpm(
        ['pack', '--ignore-scripts', '--pack-destination', tarballsDir, '--json'],
        pkg.pkgDir,
      );
      const filename = parseSinglePackFilename(raw);
      const tarballPath = join(tarballsDir, filename);
      if (!existsSync(tarballPath)) {
        throw new Error(`Expected packed tarball not found: ${tarballPath}`);
      }
      packedEntries.push({ ...pkg, tarballPath });
      console.log(`[smoke-pack-install] packed ${pkg.name} -> ${filename}`);
    }

    const consumerPkg = buildIsolatedPackageJson(packedEntries);
    writeFileSync(
      join(consumerDir, 'package.json'),
      JSON.stringify(consumerPkg, null, 2) + '\n',
      'utf8',
    );

    console.log(`[smoke-pack-install] installing ${packedEntries.length} tarballs in isolated dir...`);
    runNpm(['install', '--no-audit', '--no-fund', '--ignore-scripts'], consumerDir);

    const { importTargets, binTargets } = collectSmokeTargets(packedEntries);

    for (const pkgName of importTargets) {
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          'const mod = await import(process.argv[1]); if (!mod || Object.keys(mod).length === 0) { throw new Error("empty module exports"); }',
          pkgName,
        ],
        {
          cwd: consumerDir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: BIN_TIMEOUT_MS,
        },
      );
      console.log(`[smoke-pack-install] import ok: ${pkgName}`);
    }

    for (const bin of binTargets) {
      const binEntry = join(consumerDir, 'node_modules', ...bin.pkgName.split('/'), bin.relPath);
      if (!existsSync(binEntry)) {
        throw new Error(`Installed binary entrypoint missing: ${bin.binName} (${binEntry})`);
      }
      execFileSync(process.execPath, [binEntry, '--help'], {
        cwd: consumerDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: BIN_TIMEOUT_MS,
      });
      console.log(`[smoke-pack-install] bin --help ok: ${bin.binName}`);
    }

    console.log(
      `[smoke-pack-install] OK — ${packedEntries.length} tarballs installed, ${importTargets.length} ESM imports verified, ${binTargets.length} CLI binaries verified.`,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(thisFile);
  } catch {
    return resolve(process.argv[1]) === resolve(thisFile);
  }
}

if (isExecutedDirectly()) {
  runCli();
}
