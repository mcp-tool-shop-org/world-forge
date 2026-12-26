// editor-server.mjs — zero-dependency static HTTP server & CLI runner for @world-forge/editor

import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const thisFile = fileURLToPath(import.meta.url);
const pkgRoot = resolve(dirname(thisFile), '..');
const DEFAULT_DIST_DIR = join(pkgRoot, 'dist');

export const USAGE = `Usage:
  world-forge-editor [options]

Options:
  --port <n>      Port to bind (0..65535, default: 4173; 0 chooses an ephemeral port)
  --host <addr>   Host address to bind (default: 127.0.0.1)
  --no-open       Do not open a browser window automatically
  -h, --help      Show this help text and exit
  -v, -V, --version  Print package version and exit

Environment:
  WORLD_FORGE_EDITOR_DIST  Override path to the built editor dist/ directory`;

/** F-675cc801: Format a bound host and port into a valid HTTP URL (bracketing IPv6 literals). */
export function formatListenUrl(host, port) {
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const formattedHost = displayHost.includes(':') && !displayHost.startsWith('[')
    ? `[${displayHost}]`
    : displayHost;
  return `http://${formattedHost}:${port}/`;
}

/** F-f76af079: Format server.listen() failures with actionable remediation hints. */
export function formatListenError(err, { port, host } = {}) {
  const code = err && typeof err === 'object' ? err.code : undefined;
  const baseMsg = err instanceof Error ? err.message : String(err);
  if (code === 'EADDRINUSE') {
    return `Port ${port ?? '(requested)'} is already in use (${baseMsg}). Try a different port with --port <port> or --port 0 for an ephemeral port.`;
  }
  if (code === 'EACCES') {
    return `Permission denied binding ${host ?? '127.0.0.1'}:${port ?? '(requested)'} (${baseMsg}). Try an unprivileged port (>= 1024) with --port <port> or --port 0.`;
  }
  if (code === 'EADDRNOTAVAIL') {
    return `Host address "${host ?? ''}" is not available on this machine (${baseMsg}). Check --host or use --host 127.0.0.1.`;
  }
  return baseMsg;
}

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.mjs', 'application/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.wasm', 'application/wasm'],
]);

/** Return the MIME Content-Type header for a static asset path. */
export function getMimeType(filePath) {
  const ext = extname(String(filePath)).toLowerCase();
  return MIME_TYPES.get(ext) ?? 'application/octet-stream';
}

/** Parse CLI arguments for `world-forge-editor`. */
export function parseCliArgs(argv) {
  let port = 4173;
  let host = '127.0.0.1';
  let open = true;
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--version' || arg === '-v' || arg === '-V') {
      version = true;
    } else if (arg === '--no-open') {
      open = false;
    } else if (arg === '--port' || arg.startsWith('--port=')) {
      const raw = arg === '--port' ? argv[++i] : arg.slice('--port='.length);
      if (raw === undefined || !/^\d+$/.test(raw)) {
        return {
          ok: false,
          error: `Invalid --port value: "${raw ?? ''}". Expected an integer between 0 and 65535.`,
        };
      }
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        return {
          ok: false,
          error: `Invalid --port value: "${raw}". Expected an integer between 0 and 65535.`,
        };
      }
      port = parsed;
    } else if (arg === '--host' || arg.startsWith('--host=')) {
      const raw = arg === '--host' ? argv[++i] : arg.slice('--host='.length);
      if (!raw || raw.startsWith('-')) {
        return {
          ok: false,
          error: `Invalid --host value: "${raw ?? ''}". Expected a non-empty host address.`,
        };
      }
      host = raw;
    } else {
      return { ok: false, error: `Unknown argument: ${arg}` };
    }
  }

  return { ok: true, options: { port, host, open, help, version } };
}

/**
 * Safely resolve an incoming HTTP URL path against `distDir`.
 * Rejects malformed URIs (400), null bytes (400), traversal (`..` / symlink escape -> 403),
 * and missing `/assets/*` or file extensions (404), while falling back to `dist/index.html`
 * for `/` and extensionless SPA routes.
 */
export function resolveSafeAssetPath(distDir, rawUrl) {
  const input = String(rawUrl ?? '/');
  const qIdx = input.indexOf('?');
  const hIdx = input.indexOf('#');
  const cutIdx = qIdx === -1 ? hIdx : (hIdx === -1 ? qIdx : Math.min(qIdx, hIdx));
  const rawPath = cutIdx === -1 ? input : input.slice(0, cutIdx);

  if (rawPath.includes('\0') || /%00/i.test(rawPath)) {
    return { kind: 'error', status: 400, message: 'Bad Request' };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { kind: 'error', status: 400, message: 'Bad Request' };
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { kind: 'error', status: 403, message: 'Forbidden' };
  }

  const rawSegments = decoded.split('/');
  if (rawSegments.some((seg) => seg === '..')) {
    return { kind: 'error', status: 403, message: 'Forbidden' };
  }

  let distRoot;
  try {
    distRoot = realpathSync(resolve(distDir));
  } catch {
    return { kind: 'error', status: 404, message: 'Not Found' };
  }

  const relSegments = rawSegments.filter((seg) => seg.length > 0 && seg !== '.');
  if (relSegments.length === 0) {
    const indexPath = join(distRoot, 'index.html');
    if (!existsSync(indexPath)) {
      return { kind: 'error', status: 404, message: 'Not Found' };
    }
    return { kind: 'file', filePath: indexPath, mimeType: getMimeType(indexPath) };
  }

  const candidate = resolve(distRoot, ...relSegments);
  if (candidate !== distRoot && !candidate.startsWith(distRoot + sep)) {
    return { kind: 'error', status: 403, message: 'Forbidden' };
  }

  if (existsSync(candidate)) {
    let realCandidate;
    try {
      realCandidate = realpathSync(candidate);
    } catch {
      return { kind: 'error', status: 404, message: 'Not Found' };
    }
    if (realCandidate !== distRoot && !realCandidate.startsWith(distRoot + sep)) {
      return { kind: 'error', status: 403, message: 'Forbidden' };
    }
    const stat = statSync(realCandidate);
    if (stat.isFile()) {
      return { kind: 'file', filePath: realCandidate, mimeType: getMimeType(realCandidate) };
    }
    if (stat.isDirectory()) {
      const subIndex = join(realCandidate, 'index.html');
      if (existsSync(subIndex) && statSync(subIndex).isFile()) {
        return { kind: 'file', filePath: subIndex, mimeType: getMimeType(subIndex) };
      }
    }
  }

  const relPath = relSegments.join('/');
  if (relSegments[0] === 'assets' || extname(relPath) !== '') {
    return { kind: 'error', status: 404, message: 'Not Found' };
  }

  const indexPath = join(distRoot, 'index.html');
  if (!existsSync(indexPath)) {
    return { kind: 'error', status: 404, message: 'Not Found' };
  }
  return { kind: 'file', filePath: indexPath, mimeType: getMimeType(indexPath) };
}

/** Create a Node HTTP server serving static assets from `distDir`. */
export function createStaticServer({ distDir = DEFAULT_DIST_DIR } = {}) {
  return createServer((req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, {
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end('Method Not Allowed');
      return;
    }

    const resolved = resolveSafeAssetPath(distDir, req.url ?? '/');
    if (resolved.kind === 'error') {
      res.writeHead(resolved.status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : resolved.message);
      return;
    }

    let body;
    try {
      body = readFileSync(resolved.filePath);
    } catch {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : 'Not Found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': resolved.mimeType,
      'Content-Length': String(body.byteLength),
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(method === 'HEAD' ? undefined : body);
  });
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function openBrowserUrl(url) {
  try {
    let cmd;
    let args;
    if (process.platform === 'win32') {
      cmd = process.env.ComSpec || 'cmd.exe';
      args = ['/d', '/s', '/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Ignore browser launch errors in headless environments
  }
}

/** Bind the static studio server and return `{ server, url, port, host, close }`. */
export async function startEditorServer({
  port = 4173,
  host = '127.0.0.1',
  open = false,
  distDir = DEFAULT_DIST_DIR,
} = {}) {
  const indexHtml = join(resolve(distDir), 'index.html');
  if (!existsSync(indexHtml)) {
    throw new Error(
      `Missing built studio bundle at ${indexHtml}. Run "npm --prefix packages/editor run build" first.`,
    );
  }

  const server = createStaticServer({ distDir });
  await new Promise((resolveListen, rejectListen) => {
    const onErr = (err) => {
      server.off('listening', onListen);
      rejectListen(err);
    };
    const onListen = () => {
      server.off('error', onErr);
      resolveListen();
    };
    server.once('error', onErr);
    server.once('listening', onListen);
    server.listen(port, host);
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const url = formatListenUrl(host, boundPort);

  if (open) {
    openBrowserUrl(url);
  }

  const close = () =>
    new Promise((resolveClose) => {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      server.close(() => resolveClose());
    });

  return { server, url, port: boundPort, host: displayHost, close };
}

export async function runCli(argv = process.argv.slice(2)) {
  const parsed = parseCliArgs(argv);
  if (!parsed.ok) {
    console.error(`[world-forge-editor] ${parsed.error}`);
    console.error(USAGE);
    process.exit(1);
  }

  const { port, host, open, help, version } = parsed.options;
  if (help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (version) {
    console.log(readPackageVersion());
    process.exit(0);
  }

  const distDir = process.env.WORLD_FORGE_EDITOR_DIST
    ? resolve(process.env.WORLD_FORGE_EDITOR_DIST)
    : DEFAULT_DIST_DIR;

  let handle;
  try {
    handle = await startEditorServer({ port, host, open, distDir });
  } catch (err) {
    console.error(`[world-forge-editor] ${formatListenError(err, { port, host })}`);
    process.exit(1);
  }

  console.log(`World Forge Studio listening at ${handle.url}`);

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => {
      console.error('[world-forge-editor] Shutdown timed out waiting for open connections; exiting.');
      process.exit(0);
    }, 250);
    forceTimer.unref();
    void handle.close().then(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGHUP', shutdown);
}
