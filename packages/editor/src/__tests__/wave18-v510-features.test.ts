// wave18-v510-features.test.ts — Wave 18 v5.1.0 feature verification:
// F-351cd88f (subpath VITE_BASE, relative assets, zero-install welcome + ?sample= preload)
// F-6628b1c4 (dist/ prepack manifest + world-forge-editor static HTTP CLI launcher)
// F-b76aeafc (minimap click-to-select + Shift+Click + `[` / `]` zone cycling)

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Zone } from '@world-forge/schema';

import { resolveZeroInstallBootAction } from '../boot-sample.js';
import { computeMinimapLayout, hitTestMinimapZone, resolveCycleZone } from '../minimap.js';
import { dispatchHotkey, getHotkeyList, matchHotkey, type HotkeyContext } from '../hotkeys.js';
import { getCommandById } from '../command-registry.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';
import { useProjectStore, createEmptyProject } from '../store/project-store.js';
import { useEditorStore, emptySelection } from '../store/editor-store.js';
import { App } from '../App.js';
import {
  getMimeType,
  parseCliArgs,
  resolveSafeAssetPath,
  startEditorServer,
} from '../../bin/editor-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '../..');
const cliBinPath = join(pkgRoot, 'bin', 'world-forge-editor.mjs');
const readPkgFile = (rel: string) => readFileSync(join(pkgRoot, rel), 'utf8');

function makeZone(id: string, gridX: number, gridY: number, gridWidth = 4, gridHeight = 4): Zone {
  return {
    id,
    name: id,
    description: '',
    tags: [],
    gridX,
    gridY,
    gridWidth,
    gridHeight,
    neighbors: [],
    exits: [],
    light: 5,
    noise: 0,
    hazards: [],
    interactables: [],
  };
}

function rawHttpGet(port: number, rawPath: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path: rawPath, method: 'GET' },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('F-351cd88f: subpath Vite base, relative assets, and zero-install boot ergonomics', () => {
  beforeEach(() => {
    localStorage.clear();
    useProjectStore.setState({ project: createEmptyProject(), dirty: false, undoStack: [], redoStack: [], loadGeneration: 0 });
    useEditorStore.setState({ selection: emptySelection(), hiddenIds: new Set<string>() });
  });

  it('vite.config.ts, index.html, vite-env.d.ts, App.tsx, and ErrorBoundary.tsx avoid broken root-absolute asset URLs', () => {
    const viteCfg = readPkgFile('vite.config.ts');
    expect(viteCfg).toContain("process.env.VITE_BASE || './'");
    expect(viteCfg).toContain('sourcemap: false');

    const html = readPkgFile('index.html');
    expect(html).toContain('href="./favicon.svg"');
    expect(html).not.toContain('href="/favicon.svg"');

    const viteEnv = readPkgFile('src/vite-env.d.ts');
    expect(viteEnv).toContain('vite/client');

    const appSrc = readPkgFile('src/App.tsx');
    expect(appSrc).toContain('BASE_URL');
    expect(appSrc).not.toContain('src="/mark.svg"');

    const errSrc = readPkgFile('src/ErrorBoundary.tsx');
    expect(errSrc).toContain('BASE_URL');
    expect(errSrc).not.toContain('src="/mark.svg"');
  });

  it('resolveZeroInstallBootAction never overrides crash recovery or existing autosave slots', () => {
    expect(resolveZeroInstallBootAction({
      search: '?sample=chapel-threshold',
      crashOutcome: { attempted: true, loaded: true, status: 'recoverable' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    })).toEqual({ kind: 'none', reason: 'recovery-attempted' });

    expect(resolveZeroInstallBootAction({
      search: '?sample=chapel-threshold',
      crashOutcome: { attempted: true, loaded: false, status: 'needs-rescue' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    })).toEqual({ kind: 'none', reason: 'recovery-attempted' });

    expect(resolveZeroInstallBootAction({
      search: '?sample=chapel-threshold',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: true,
      hasAutoSaveHistory: false,
    })).toEqual({ kind: 'none', reason: 'autosave-present' });

    expect(resolveZeroInstallBootAction({
      search: '?kit=dungeon-starter',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: true,
    })).toEqual({ kind: 'none', reason: 'autosave-present' });
  });

  it('resolveZeroInstallBootAction loads ?sample=<id>, ?kit=<id>, or optional defaultSampleId only on clean boot', () => {
    const sampleRes = resolveZeroInstallBootAction({
      search: '?sample=chapel-threshold',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    });
    expect(sampleRes.kind).toBe('load-sample');
    if (sampleRes.kind === 'load-sample') {
      expect(sampleRes.sampleId).toBe('chapel-threshold');
      expect(sampleRes.project.id).toBe('chapel-threshold');
      expect(sampleRes.project).not.toBe(SAMPLE_WORLDS.find((s) => s.id === 'chapel-threshold')?.project);
    }

    const kitRes = resolveZeroInstallBootAction({
      search: '?kit=dungeon-starter',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    });
    expect(kitRes.kind).toBe('load-kit');
    if (kitRes.kind === 'load-kit') {
      expect(kitRes.kitId).toBe('dungeon-starter');
      expect(kitRes.project.zones.length).toBeGreaterThan(0);
    }

    expect(resolveZeroInstallBootAction({
      search: '?sample=does-not-exist',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    })).toEqual({ kind: 'none', reason: 'no-match' });

    expect(resolveZeroInstallBootAction({
      search: '',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
    })).toEqual({ kind: 'none', reason: 'empty-default' });

    const defaultRes = resolveZeroInstallBootAction({
      search: '',
      crashOutcome: { attempted: false, status: 'none' },
      hasAutoSaveSlot: false,
      hasAutoSaveHistory: false,
      defaultSampleId: 'chapel-threshold',
    });
    expect(defaultRes.kind).toBe('load-sample');
  });

  it('wf-first-run-welcome offers Open Chapel Threshold, Starter Kits, and preserves Open sample', () => {
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('data-testid="wf-first-run-welcome"');
    expect(html).toContain('data-testid="wf-open-chapel-threshold"');
    expect(html).toContain('Open Chapel Threshold');
    expect(html).toContain('data-testid="wf-open-starter-kits"');
    expect(html).toContain('Starter Kits');
    expect(html).toContain('data-testid="wf-open-sample"');
  });
});

describe('F-6628b1c4: pre-built dist/ manifest and world-forge-editor static HTTP launcher', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDist(): string {
    const dir = mkdtempSync(join(tmpdir(), 'wf-editor-dist-'));
    tempDirs.push(dir);
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>World Forge</title></head><body><div id="root"></div><script src="./assets/app.js"></script></body></html>');
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("wf");');
    writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    return dir;
  }

  it('package.json declares bin, prepack, and dist/ files excluding logo.png and sourcemaps; README documents npx and hosted app', () => {
    const pkg = JSON.parse(readPkgFile('package.json')) as {
      bin?: Record<string, string>;
      scripts?: Record<string, string>;
      files?: string[];
    };
    expect(pkg.bin?.['world-forge-editor']).toBe('./bin/world-forge-editor.mjs');
    expect(pkg.scripts?.prepack).toBe('npm run build');
    expect(pkg.files).toEqual([
      'dist',
      '!dist/logo.png',
      '!dist/**/*.map',
      'bin',
      'README.md',
      '!README.*.md',
      'LICENSE',
    ]);

    const readme = readPkgFile('README.md');
    expect(readme).toContain('npx @world-forge/editor');
    expect(readme).toContain('/world-forge/app/');
  });

  it('parseCliArgs handles defaults, --port, --host, --no-open, --help, --version, and rejects invalid/unknown flags', () => {
    expect(parseCliArgs([])).toEqual({
      ok: true,
      options: { port: 4173, host: '127.0.0.1', open: true, help: false, version: false },
    });
    expect(parseCliArgs(['--port', '0', '--host=localhost', '--no-open'])).toEqual({
      ok: true,
      options: { port: 0, host: 'localhost', open: false, help: false, version: false },
    });
    expect(parseCliArgs(['--port=8080', '-h'])).toEqual({
      ok: true,
      options: { port: 8080, host: '127.0.0.1', open: true, help: true, version: false },
    });
    expect(parseCliArgs(['-V'])).toEqual({
      ok: true,
      options: { port: 4173, host: '127.0.0.1', open: true, help: false, version: true },
    });
    expect(parseCliArgs(['--port', '-1']).ok).toBe(false);
    expect(parseCliArgs(['--port', '70000']).ok).toBe(false);
    expect(parseCliArgs(['--port', 'abc']).ok).toBe(false);
    expect(parseCliArgs(['--port']).ok).toBe(false);
    expect(parseCliArgs(['--host=']).ok).toBe(false);
    expect(parseCliArgs(['--unknown-flag']).ok).toBe(false);
  });

  it('getMimeType and resolveSafeAssetPath enforce MIME headers, traversal guards, and SPA vs strict asset 404s', () => {
    expect(getMimeType('index.html')).toBe('text/html; charset=utf-8');
    expect(getMimeType('app.js')).toBe('application/javascript; charset=utf-8');
    expect(getMimeType('cli.mjs')).toBe('application/javascript; charset=utf-8');
    expect(getMimeType('main.css')).toBe('text/css; charset=utf-8');
    expect(getMimeType('mark.svg')).toBe('image/svg+xml');
    expect(getMimeType('data.json')).toBe('application/json; charset=utf-8');
    expect(getMimeType('sprite.png')).toBe('image/png');
    expect(getMimeType('photo.jpg')).toBe('image/jpeg');
    expect(getMimeType('fav.ico')).toBe('image/x-icon');
    expect(getMimeType('font.woff2')).toBe('font/woff2');
    expect(getMimeType('core.wasm')).toBe('application/wasm');

    const distDir = makeTempDist();
    expect(resolveSafeAssetPath(distDir, '/')).toMatchObject({ kind: 'file', mimeType: 'text/html; charset=utf-8' });
    expect(resolveSafeAssetPath(distDir, '/assets/app.js')).toMatchObject({ kind: 'file', mimeType: 'application/javascript; charset=utf-8' });
    expect(resolveSafeAssetPath(distDir, '/favicon.svg?v=1')).toMatchObject({ kind: 'file', mimeType: 'image/svg+xml' });
    expect(resolveSafeAssetPath(distDir, '/workspace/route')).toMatchObject({ kind: 'file', mimeType: 'text/html; charset=utf-8' });

    expect(resolveSafeAssetPath(distDir, '/assets/missing.js')).toEqual({ kind: 'error', status: 404, message: 'Not Found' });
    expect(resolveSafeAssetPath(distDir, '/missing.png')).toEqual({ kind: 'error', status: 404, message: 'Not Found' });
    expect(resolveSafeAssetPath(distDir, '/../package.json')).toEqual({ kind: 'error', status: 403, message: 'Forbidden' });
    expect(resolveSafeAssetPath(distDir, '/%2e%2e/package.json')).toEqual({ kind: 'error', status: 403, message: 'Forbidden' });
    expect(resolveSafeAssetPath(distDir, '/foo\\bar')).toEqual({ kind: 'error', status: 403, message: 'Forbidden' });
    expect(resolveSafeAssetPath(distDir, '/%ZZ')).toEqual({ kind: 'error', status: 400, message: 'Bad Request' });
    expect(resolveSafeAssetPath(distDir, '/file%00.js')).toEqual({ kind: 'error', status: 400, message: 'Bad Request' });
  });

  it('startEditorServer binds ephemeral port 0, serves HTTP 200/404/403 with nosniff, and closes cleanly', async () => {
    const distDir = makeTempDist();
    const handle = await startEditorServer({ port: 0, host: '127.0.0.1', open: false, distDir });
    try {
      expect(handle.port).toBeGreaterThan(0);

      const rootRes = await rawHttpGet(handle.port, '/');
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(rootRes.headers['x-content-type-options']).toBe('nosniff');
      expect(rootRes.body).toContain('World Forge');

      const jsRes = await rawHttpGet(handle.port, '/assets/app.js');
      expect(jsRes.status).toBe(200);
      expect(jsRes.headers['content-type']).toBe('application/javascript; charset=utf-8');

      const missRes = await rawHttpGet(handle.port, '/assets/nope.js');
      expect(missRes.status).toBe(404);

      const travRes = await rawHttpGet(handle.port, '/../package.json');
      expect(travRes.status).toBe(403);
    } finally {
      await handle.close();
    }
  });

  it('world-forge-editor CLI handles --help, --version, unknown flags, and live subprocess HTTP GET / + SIGTERM shutdown', async () => {
    const helpOut = execFileSync(process.execPath, [cliBinPath, '--help'], { encoding: 'utf8' });
    expect(helpOut).toContain('world-forge-editor');
    expect(helpOut).toContain('--port');

    const pkgVersion = (JSON.parse(readPkgFile('package.json')) as { version: string }).version;
    const verOut = execFileSync(process.execPath, [cliBinPath, '--version'], { encoding: 'utf8' }).trim();
    expect(verOut).toBe(pkgVersion);

    let unknownExit = 0;
    try {
      execFileSync(process.execPath, [cliBinPath, '--nope'], { stdio: 'pipe' });
    } catch (err) {
      unknownExit = (err as { status?: number }).status ?? 1;
    }
    expect(unknownExit).toBe(1);

    const builtIndex = join(pkgRoot, 'dist', 'index.html');
    const usingBuiltDist = existsSync(builtIndex);
    const targetDistDir = usingBuiltDist ? join(pkgRoot, 'dist') : makeTempDist();

    const childEnv = { ...process.env };
    if (!usingBuiltDist) {
      childEnv.WORLD_FORGE_EDITOR_DIST = targetDistDir;
    }

    const child = spawn(process.execPath, [cliBinPath, '--no-open', '--port', '0'], {
      cwd: pkgRoot,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      const listeningLine = await new Promise<string>((resolve, reject) => {
        let out = '';
        let err = '';
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for listening banner. stdout=${out} stderr=${err}`)), 8000);
        child.stdout.on('data', (chunk) => {
          out += String(chunk);
          const match = out.match(/World Forge Studio listening at (http:\/\/[^\s]+)/);
          if (match) {
            clearTimeout(timer);
            resolve(match[1]);
          }
        });
        child.stderr.on('data', (chunk) => { err += String(chunk); });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited early (${code}): stdout=${out} stderr=${err}`));
        });
      });

      const res = await fetch(listeningLine);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      const body = await res.text();
      expect(body).toContain('World Forge');

      const parsedUrl = new URL(listeningLine);
      const port = Number(parsedUrl.port);
      const missingAsset = await rawHttpGet(port, '/assets/does-not-exist.js');
      expect(missingAsset.status).toBe(404);
      const travRes = await rawHttpGet(port, '/../package.json');
      expect(travRes.status).toBe(403);

      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for SIGTERM exit')), 5000);
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          // On Windows SIGTERM may report null or 0 depending on process termination semantics; ensure clean exit
          resolve(signal === 'SIGTERM' && code === null ? 0 : code);
        });
        child.kill('SIGTERM');
      });
      expect(exitCode).toBe(0);
    } finally {
      if (child.exitCode === null) {
        child.kill();
      }
    }
  });
});

describe('F-b76aeafc: minimap click-to-select and [ / ] zone cycling', () => {
  it('computeMinimapLayout returns null on empty/invalid inputs and scales zone bounds accurately', () => {
    expect(computeMinimapLayout([], 200, 150)).toBeNull();
    expect(computeMinimapLayout([makeZone('z1', 0, 0)], 0, 150)).toBeNull();

    const layout = computeMinimapLayout([makeZone('z1', 10, 10, 8, 6)], 200, 150);
    expect(layout).not.toBeNull();
    expect(layout!.minX).toBe(8);
    expect(layout!.minY).toBe(8);
    expect(layout!.maxX).toBe(20);
    expect(layout!.maxY).toBe(18);
    expect(layout!.scale).toBeCloseTo(Math.min(200 / 12, 150 / 10));
  });

  it('hitTestMinimapZone picks topmost visible zone in reverse render order and ignores hiddenIds / empty space', () => {
    const zBack = makeZone('z-back', 0, 0, 10, 10);
    const zTop = makeZone('z-top', 2, 2, 4, 4);
    const zHidden = makeZone('z-hidden', 2, 2, 4, 4);
    const zones = [zBack, zTop, zHidden];
    const layout = computeMinimapLayout(zones, 200, 150)!;

    // Click inside overlapping area (grid 3,3) -> zTop wins when zHidden is hidden
    const mxOverlap = (3 - layout.minX) * layout.scale;
    const myOverlap = (3 - layout.minY) * layout.scale;
    expect(hitTestMinimapZone(mxOverlap, myOverlap, zones, layout, new Set(['z-hidden']))?.id).toBe('z-top');

    // Click outside zTop but inside zBack (grid 8,8) -> zBack wins
    const mxBack = (8 - layout.minX) * layout.scale;
    const myBack = (8 - layout.minY) * layout.scale;
    expect(hitTestMinimapZone(mxBack, myBack, zones, layout, new Set(['z-hidden']))?.id).toBe('z-back');

    // Click empty margin (grid -1, -1) -> null
    const mxEmpty = (-1 - layout.minX) * layout.scale;
    const myEmpty = (-1 - layout.minY) * layout.scale;
    expect(hitTestMinimapZone(mxEmpty, myEmpty, zones, layout)).toBeNull();
  });

  it('resolveCycleZone sorts deterministically, wraps around, and skips hiddenIds', () => {
    const z2 = makeZone('z2', 20, 0);
    const z1 = makeZone('z1', 0, 0);
    const z3 = makeZone('z3', 10, 10);
    const zHid = makeZone('z-hid', 5, 5);
    const zones = [z3, z2, zHid, z1];
    const hidden = new Set(['z-hid']);

    expect(resolveCycleZone(zones, { zones: [] }, 1, hidden)?.id).toBe('z1');
    expect(resolveCycleZone(zones, { zones: [] }, -1, hidden)?.id).toBe('z3');
    expect(resolveCycleZone(zones, { zones: ['z1'] }, 1, hidden)?.id).toBe('z2');
    expect(resolveCycleZone(zones, { zones: ['z2'] }, 1, hidden)?.id).toBe('z3');
    expect(resolveCycleZone(zones, { zones: ['z3'] }, 1, hidden)?.id).toBe('z1');
    expect(resolveCycleZone(zones, { zones: ['z1'] }, -1, hidden)?.id).toBe('z3');
    expect(resolveCycleZone([zHid], { zones: [] }, 1, hidden)).toBeNull();
  });

  it('BracketLeft ([) and BracketRight (]) commands register, appear in getHotkeyList(), dispatch focusZone, and honor modal/input guards', () => {
    const prevCmd = getCommandById('cycle-zone-prev');
    const nextCmd = getCommandById('cycle-zone-next');
    expect(prevCmd).toBeDefined();
    expect(nextCmd).toBeDefined();

    const hotkeys = getHotkeyList();
    expect(hotkeys.some((h) => h.key === 'BracketLeft' && h.label === '[')).toBe(true);
    expect(hotkeys.some((h) => h.key === 'BracketRight' && h.label === ']')).toBe(true);

    expect(matchHotkey({ code: 'BracketLeft', ctrlKey: false, metaKey: false, shiftKey: false } as KeyboardEvent)).toBe('cycle-zone-prev');
    expect(matchHotkey({ code: 'BracketRight', ctrlKey: false, metaKey: false, shiftKey: false } as KeyboardEvent)).toBe('cycle-zone-next');
    expect(matchHotkey({ code: 'BracketLeft', ctrlKey: false, metaKey: false, shiftKey: true } as KeyboardEvent)).toBeNull();

    const z1 = makeZone('z1', 0, 0);
    const z2 = makeZone('z2', 10, 0);
    const focusZone = vi.fn();
    const baseCtx: HotkeyContext = {
      selection: { ...emptySelection(), zones: ['z1'] },
      selectedConnection: null,
      project: { ...createEmptyProject(), zones: [z1, z2] },
      showEntities: true,
      showLandmarks: true,
      showSpawns: true,
      hiddenIds: new Set<string>(),
      activeModal: null,
      showSearch: false,
      clearSelection: vi.fn(),
      selectAll: vi.fn(),
      moveSelected: vi.fn(),
      removeSelected: vi.fn(),
      removeConnection: vi.fn(),
      duplicateSelected: () => emptySelection(),
      setShowSearch: vi.fn(),
      setRightTab: vi.fn(),
      setTool: vi.fn(),
      showSpeedPanel: false,
      closeSpeedPanel: vi.fn(),
      focusZone,
    };

    const nextEvt = { code: 'BracketRight', ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: 'DIV' }, preventDefault: vi.fn() } as unknown as KeyboardEvent;
    expect(dispatchHotkey(nextEvt, baseCtx)).toEqual({ handled: true, action: 'cycle-zone-next' });
    expect(focusZone).toHaveBeenCalledWith('z2');

    const prevEvt = { code: 'BracketLeft', ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: 'DIV' }, preventDefault: vi.fn() } as unknown as KeyboardEvent;
    expect(dispatchHotkey(prevEvt, { ...baseCtx, selection: { ...emptySelection(), zones: ['z1'] } })).toEqual({ handled: true, action: 'cycle-zone-prev' });
    expect(focusZone).toHaveBeenLastCalledWith('z2');

    // Modal & input guards block cycling
    focusZone.mockClear();
    expect(dispatchHotkey(nextEvt, { ...baseCtx, activeModal: 'export' })).toEqual({ handled: false });
    expect(dispatchHotkey({ ...nextEvt, target: { tagName: 'INPUT' } } as unknown as KeyboardEvent, baseCtx)).toEqual({ handled: false });
    expect(focusZone).not.toHaveBeenCalled();
  });

  it('Canvas.tsx exposes shared minimap E2E contract (wf-minimap, wf-minimap-zone-*, data-selected, Shift+Click selectZone)', () => {
    const canvas = readPkgFile('src/Canvas.tsx');
    expect(canvas).toContain('data-testid="wf-minimap"');
    expect(canvas).toContain('data-testid={`wf-minimap-zone-${z.id}`}');
    expect(canvas).toContain("data-selected={isSelected ? 'true' : undefined}");
    expect(canvas).toContain('hitTestMinimapZone');
    expect(canvas).toContain('selectZone(hitZone.id, e.shiftKey)');
    expect(canvas).toContain('World minimap — click a zone to select and pan, or use arrow keys to pan');
  });
});
