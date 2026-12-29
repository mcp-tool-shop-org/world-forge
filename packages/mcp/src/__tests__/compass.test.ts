// compass.test.ts — Unit, CLI, and source-purity tests for @world-forge/mcp Tool Compass (v2.6+) builders

import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildWorldForgeCompassClientConfig,
  buildWorldForgeCompassConfig,
  COMPASS_CLIENTS,
  COMPASS_EMBEDDERS,
  COMPASS_HELP_TEXT,
  COMPASS_MODES,
  COMPASS_RUNNERS,
  CompassOptionError,
  parseCliArgs,
  runCli,
  runCompassCliArgs,
  WORLD_FORGE_COMPASS_BACKEND,
  WORLD_FORGE_COMPASS_KEYWORDS,
  WORLD_STUDIO_SERVER_IDS,
} from '../index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..', '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const CLI_PATH = resolve(PKG_ROOT, 'dist', 'cli.js');
const COMPASS_SRC_PATH = resolve(PKG_ROOT, 'src', 'compass.ts');

describe('@world-forge/mcp Tool Compass (v2.6+) integration', () => {
  it('preserves pure in-memory zero-disk-write M8ven purity in compass.ts', () => {
    const src = readFileSync(COMPASS_SRC_PATH, 'utf8');
    expect(src).not.toMatch(/node:fs|['"]fs['"]|writeFile|appendFile|child_process|node:http|node:https|fetch\(/);
  });

  it('builds creative-worlds, solo, and full-creative gateway manifests matching tool-compass v2.6.0', () => {
    expect(COMPASS_MODES).toEqual(['creative-worlds', 'solo', 'full-creative']);
    expect(COMPASS_EMBEDDERS).toEqual(['ollama', 'npu', 'openai-compatible', 'hash']);
    expect(WORLD_FORGE_COMPASS_BACKEND.args).toEqual(['-y', '@world-forge/mcp']);

    const creative = buildWorldForgeCompassConfig();
    expect(creative.embedding_provider).toBe('ollama');
    expect(creative.ollama_url).toBe('http://localhost:11434');
    expect(creative.embedding_model).toBe('nomic-embed-text');
    expect(creative.hybrid_search).toBe(true);
    expect(creative.progressive_disclosure).toBe(true);
    expect(creative.compass_inline_schemas_top_n).toBe(2);
    expect(creative.auto_sync).toBe(true);
    expect(Object.keys(creative.backends)).toEqual([
      'world',
      'storyboard',
      'voice',
      'humor',
      'intern',
    ]);
    expect(creative.backends.world.command).toBe('npx');
    expect(creative.backends.world.args).toEqual(['-y', '@world-forge/mcp']);
    expect(creative.backends.world.keywords).toEqual([...WORLD_FORGE_COMPASS_KEYWORDS]);
    expect(creative.backends.storyboard.args).toEqual(['-y', '@storyboard-os/mcp']);
    expect(creative.backends.voice.args).toEqual(['-y', '@mcptoolshop/voice-soundboard-mcp']);
    expect(creative.backends.humor.args).toEqual(['-y', '@mcptoolshop/sensor-humor']);
    expect(creative.backends.intern.args).toEqual(['-y', 'ollama-intern-mcp']);

    const soloLocal = buildWorldForgeCompassConfig({
      mode: 'solo',
      local: true,
      localServerPath: '/workspace/packages/mcp/dist/cli.js',
      inlineSchemasTopN: 4,
    });
    expect(Object.keys(soloLocal.backends)).toEqual(['world']);
    expect(soloLocal.backends.world.command).toBe('node');
    expect(soloLocal.backends.world.args).toEqual(['/workspace/packages/mcp/dist/cli.js']);
    expect(soloLocal.compass_inline_schemas_top_n).toBe(4);

    const defaultLocal = buildWorldForgeCompassConfig({ mode: 'solo', local: true });
    expect(defaultLocal.backends.world.args[0]).toMatch(/packages[\\/]mcp[\\/]dist[\\/]cli\.js$/);

    const full = buildWorldForgeCompassConfig({ mode: 'full-creative' });
    expect(Object.keys(full.backends)).toEqual([...WORLD_STUDIO_SERVER_IDS]);
    expect(full.backends.jam.args).toEqual([
      '-y',
      '-p',
      '@mcptoolshop/ai-jam-sessions',
      'ai-jam-sessions-mcp',
    ]);

    const subset = buildWorldForgeCompassConfig({ servers: ['world', 'storyboard', 'world'] });
    expect(Object.keys(subset.backends)).toEqual(['world', 'storyboard']);
  });

  it('supports npu, openai-compatible, and hash embedders and rejects invalid options', () => {
    const npu = buildWorldForgeCompassConfig({ embedder: 'npu' });
    expect(npu.embedding_provider).toBe('ollama');
    expect(npu.ollama_url).toBe('http://127.0.0.1:11491');
    expect(npu.embedding_model).toBe('bge-base-en-v1.5');
    expect(npu.embedding_query_prefix).toBe('');
    expect(npu.embedding_document_prefix).toBe('');

    const openai = buildWorldForgeCompassConfig({
      embedder: 'openai-compatible',
      embedUrl: 'http://127.0.0.1:9999',
      embedModel: 'custom-embed',
    });
    expect(openai.embedding_provider).toBe('openai-compatible');
    expect(openai.embedding_base_url).toBe('http://127.0.0.1:9999');
    expect(openai.embedding_model).toBe('custom-embed');

    const openaiDefaults = buildWorldForgeCompassConfig({ embedder: 'openai-compatible' });
    expect(openaiDefaults.embedding_base_url).toBe('http://127.0.0.1:1234');

    const hash = buildWorldForgeCompassConfig({ embedder: 'hash', inlineSchemasTopN: 0 });
    expect(hash.embedding_provider).toBe('hash');
    expect(hash.compass_inline_schemas_top_n).toBe(0);

    expect(() => buildWorldForgeCompassConfig({ mode: 'bad' as never })).toThrow(CompassOptionError);
    expect(() => buildWorldForgeCompassConfig({ embedder: 'bad' as never })).toThrow(CompassOptionError);
    expect(() => buildWorldForgeCompassConfig({ inlineSchemasTopN: -1 })).toThrow(/--inline-schemas/);
    expect(() => buildWorldForgeCompassConfig({ inlineSchemasTopN: 11 })).toThrow(/--inline-schemas/);
    expect(() => buildWorldForgeCompassConfig({ inlineSchemasTopN: 1.5 })).toThrow(/--inline-schemas/);
    expect(() => buildWorldForgeCompassConfig({ servers: ['', '  '] })).toThrow(/at least one server ID/);
    expect(() => buildWorldForgeCompassConfig({ servers: ['world', 'bogus'] })).toThrow(/Unknown studio server/);
  });

  it('builds MCP client manifests across claude, antigravity, cursor, and vscode across all 4 runners', () => {
    for (const client of COMPASS_CLIENTS) {
      for (const runner of COMPASS_RUNNERS) {
        const snippet = buildWorldForgeCompassClientConfig({
          client,
          runner,
          configPath: '/workspace/compass_config.json',
          serverName: 'wf-compass',
        });
        const root =
          client === 'vscode'
            ? ((snippet.mcp as Record<string, unknown>).servers as Record<string, Record<string, unknown>>)
            : (snippet.mcpServers as Record<string, Record<string, unknown>>);
        const entry = root['wf-compass'];
        expect(entry).toBeDefined();
        if (runner === 'docker') {
          expect(entry.command).toBe('docker');
          expect(entry.args).toContain('ghcr.io/mcp-tool-shop-org/tool-compass:gateway');
        } else {
          expect(entry.args).toContain('serve');
          expect(entry.env).toEqual({ TOOL_COMPASS_CONFIG: '/workspace/compass_config.json' });
        }
      }
    }

    const defaults = buildWorldForgeCompassClientConfig();
    expect((defaults.mcpServers as Record<string, unknown>)['tool-compass']).toBeDefined();

    expect(() => buildWorldForgeCompassClientConfig({ client: 'vim' as never })).toThrow(/Unknown --client/);
    expect(() => buildWorldForgeCompassClientConfig({ runner: 'bunx' as never })).toThrow(/Unknown --runner/);
  });

  it('parses and runs `world-forge-mcp compass` CLI arguments cleanly in-process and via compiled binary', async () => {
    expect(runCompassCliArgs(['--help'])).toEqual({
      action: 'help',
      message: COMPASS_HELP_TEXT,
      exitCode: 0,
    });
    expect(parseCliArgs(['compass', '-h']).action).toBe('help');

    const soloNpu = parseCliArgs([
      'compass',
      '--mode',
      'solo',
      '--embedder',
      'npu',
      '--embed-url',
      'http://127.0.0.1:11491',
      '--embed-model',
      'bge-base-en-v1.5',
      '--inline-schemas',
      '3',
      '--local-server-path',
      '/tmp/cli.js',
    ]);
    expect(soloNpu.action).toBe('compass');
    expect(soloNpu.exitCode).toBe(0);
    const parsedNpu = JSON.parse(soloNpu.message ?? '{}') as {
      embedding_provider: string;
      ollama_url: string;
      compass_inline_schemas_top_n: number;
      backends: { world: { command: string; args: string[] } };
    };
    expect(parsedNpu.embedding_provider).toBe('ollama');
    expect(parsedNpu.ollama_url).toBe('http://127.0.0.1:11491');
    expect(parsedNpu.compass_inline_schemas_top_n).toBe(3);
    expect(parsedNpu.backends.world.command).toBe('node');
    expect(parsedNpu.backends.world.args).toEqual(['/tmp/cli.js']);

    const vscodeDocker = parseCliArgs([
      'compass',
      '--servers',
      'world,voice',
      '--local',
      '--client',
      'vscode',
      '--runner',
      'docker',
      '--config-path',
      './my-compass.json',
      '--server-name',
      'studio-gateway',
    ]);
    expect(vscodeDocker.action).toBe('compass');
    expect(vscodeDocker.exitCode).toBe(0);
    const parsedClient = JSON.parse(vscodeDocker.message ?? '{}') as {
      mcp: { servers: Record<string, { command: string }> };
    };
    expect(parsedClient.mcp.servers['studio-gateway'].command).toBe('docker');

    // Error paths exit 2 without throwing uncaught exceptions
    for (const badArgs of [
      ['compass', '--unknown-flag'],
      ['compass', '--mode'],
      ['compass', '--mode', '--local'],
      ['compass', '--inline-schemas', 'abc'],
      ['compass', '--client', 'invalid-ide'],
    ]) {
      const errRes = parseCliArgs(badArgs);
      expect(errRes.action).toBe('error');
      expect(errRes.exitCode).toBe(2);
      expect(errRes.message).toContain('[world-forge-mcp]');
    }

    // runCli writes pure JSON to stdout on compass action
    const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const res = await runCli(['compass', '--mode', 'solo', '--embedder', 'hash']);
      expect(res.exitCode).toBe(0);
      const emitted = String(writeSpy.mock.calls[0]?.[0] ?? '');
      expect(JSON.parse(emitted).embedding_provider).toBe('hash');
    } finally {
      writeSpy.mockRestore();
    }

    // Compiled dist/cli.js binary execution check
    const binStdout = execFileSync(
      process.execPath,
      [CLI_PATH, 'compass', '--mode', 'solo', '--embedder', 'npu'],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 15_000 },
    );
    const binConfig = JSON.parse(binStdout) as {
      ollama_url: string;
      backends: { world: { args: string[] } };
    };
    expect(binConfig.ollama_url).toBe('http://127.0.0.1:11491');
    expect(binConfig.backends.world.args).toEqual(['-y', '@world-forge/mcp']);
  });

  it('F-1c82c6be & F-9a8f9c0b: resolves --local relative to module URL, rejects blank localServerPath, and resolves Docker bind mounts', () => {
    // F-1c82c6be: default local path resolves to this package's dist/cli.js regardless of cwd
    const fromTmp = execFileSync(
      process.execPath,
      [CLI_PATH, 'compass', '--mode', 'solo', '--local'],
      { cwd: tmpdir(), encoding: 'utf8', timeout: 15_000 },
    );
    const fromTmpConfig = JSON.parse(fromTmp) as {
      backends: { world: { command: string; args: string[] } };
    };
    expect(fromTmpConfig.backends.world.command).toBe('node');
    expect(fromTmpConfig.backends.world.args).toEqual([CLI_PATH]);

    // Blank / whitespace-only explicit localServerPath is rejected
    expect(() =>
      buildWorldForgeCompassConfig({ mode: 'solo', local: true, localServerPath: '' }),
    ).toThrow(CompassOptionError);
    expect(() =>
      buildWorldForgeCompassConfig({ mode: 'solo', local: true, localServerPath: '   \t  ' }),
    ).toThrow(/--local-server-path/);

    // Whitespace around explicit localServerPath is trimmed
    const trimmedLocal = buildWorldForgeCompassConfig({
      mode: 'solo',
      local: true,
      localServerPath: '  /opt/world-forge/cli.js  ',
    });
    expect(trimmedLocal.backends.world.args).toEqual(['/opt/world-forge/cli.js']);

    // F-9a8f9c0b: Docker runner resolves default and relative configPath to absolute host paths
    for (const relPath of [undefined, './my-compass.json', 'compass_config.json']) {
      const snippet = buildWorldForgeCompassClientConfig({
        client: 'claude',
        runner: 'docker',
        configPath: relPath,
      });
      const entry = (snippet.mcpServers as Record<string, { args: string[] }>)['tool-compass'];
      const vIdx = entry.args.indexOf('-v');
      expect(vIdx).toBeGreaterThan(-1);
      const mountSpec = entry.args[vIdx + 1];
      const suffix = ':/app/compass_config.json:ro';
      expect(mountSpec.endsWith(suffix)).toBe(true);
      const hostPath = mountSpec.slice(0, -suffix.length);
      expect(isAbsolute(hostPath)).toBe(true);
      expect(hostPath).toBe(resolve(relPath ?? './compass_config.json'));
    }

    // Embedded colon outside Windows drive prefix is rejected
    const badColonPath =
      process.platform === 'win32'
        ? 'C:\\bad:dir\\compass_config.json'
        : '/tmp/bad:dir/compass_config.json';
    expect(() =>
      buildWorldForgeCompassClientConfig({ runner: 'docker', configPath: badColonPath }),
    ).toThrow(/cannot contain ":"/);
  });

  it('F-f7ecced1: rejects empty or whitespace-only explicit configPath and serverName and trims valid values', () => {
    for (const bad of ['', '   ', '\t\n']) {
      expect(() => buildWorldForgeCompassClientConfig({ configPath: bad })).toThrow(
        CompassOptionError,
      );
      expect(() => buildWorldForgeCompassClientConfig({ configPath: bad })).toThrow(
        /--config-path/,
      );
      expect(() => buildWorldForgeCompassClientConfig({ serverName: bad })).toThrow(
        CompassOptionError,
      );
      expect(() => buildWorldForgeCompassClientConfig({ serverName: bad })).toThrow(
        /--server-name/,
      );
    }

    const cliBlankConfig = parseCliArgs(['compass', '--client', 'claude', '--config-path', '   ']);
    expect(cliBlankConfig.action).toBe('error');
    expect(cliBlankConfig.exitCode).toBe(2);
    expect(cliBlankConfig.message).toContain('--config-path');

    const cliBlankName = parseCliArgs(['compass', '--client', 'claude', '--server-name', '']);
    expect(cliBlankName.action).toBe('error');
    expect(cliBlankName.exitCode).toBe(2);
    expect(cliBlankName.message).toContain('--server-name');

    const trimmed = buildWorldForgeCompassClientConfig({
      client: 'claude',
      runner: 'npx',
      configPath: '  ./custom-compass.json  ',
      serverName: '  my-compass  ',
    });
    const entry = (
      trimmed.mcpServers as Record<string, { env: { TOOL_COMPASS_CONFIG: string } }>
    )['my-compass'];
    expect(entry).toBeDefined();
    expect(entry.env.TOOL_COMPASS_CONFIG).toBe('./custom-compass.json');
  });

  it('F-2e87dd04 & F-7e32947f: COMPASS_HELP_TEXT aligns descriptions within 96 chars and clarifies --local and Docker paths', () => {
    const lines = COMPASS_HELP_TEXT.split('\n');
    for (const line of lines) {
      expect(line.length, `Line exceeds 96 chars (${line.length}): ${line}`).toBeLessThanOrEqual(96);
    }

    // All description lines inside the Options section start at column 47
    const optionsStart = lines.indexOf('Options:') + 1;
    const optionLines = lines.slice(optionsStart).filter((l) => l.length > 0);
    for (const line of optionLines) {
      if (line.startsWith('  --') || line.startsWith('  -h')) {
        const match = line.match(/^(  -\S+(?: <[^>]+>)?)( {2,})(\S)/);
        if (match) {
          expect(match[1].length + match[2].length, `Misaligned option: ${line}`).toBe(47);
        } else {
          // Flag wraps description onto the next line (e.g., --embedder)
          expect(line.length).toBeGreaterThanOrEqual(47);
        }
      } else {
        const leadingSpaces = line.match(/^ */)?.[0].length ?? 0;
        expect(leadingSpaces, `Misaligned continuation: ${line}`).toBe(47);
      }
    }

    expect(COMPASS_HELP_TEXT).toContain('installed @world-forge/mcp dist/cli.js');
    expect(COMPASS_HELP_TEXT).toContain('--runner docker');
    expect(COMPASS_HELP_TEXT).toContain('absolute host path');
  });

  it('F-4a560a78 & 704edccd: forwards --workspace into gateway backend args, updates tool count description to 13, and emits client snippets', () => {
    const gwDefault = buildWorldForgeCompassConfig({ mode: 'solo' });
    expect(gwDefault.backends.world.description).toContain('7 pure in-memory tools');
    expect(gwDefault.backends.world.description).not.toContain('13 pure in-memory tools');

    const gwNpx = buildWorldForgeCompassConfig({ mode: 'solo', workspace: true });
    expect(gwNpx.backends.world.args).toEqual(['-y', '@world-forge/mcp', '--workspace']);
    expect(gwNpx.backends.world.description).toContain('13 pure in-memory tools');
    expect(gwNpx.backends.world.description).not.toContain('7 pure in-memory tools');

    const gwLocal = buildWorldForgeCompassConfig({
      mode: 'solo',
      local: true,
      localServerPath: '/opt/wf/cli.js',
      workspace: true,
    });
    expect(gwLocal.backends.world.args).toEqual(['/opt/wf/cli.js', '--workspace']);
    expect(gwLocal.backends.world.description).toContain('13 pure in-memory tools');

    const clientNpx = buildWorldForgeCompassClientConfig({
      client: 'claude',
      runner: 'npx',
      workspace: true,
    });
    const npxEntry = (clientNpx.mcpServers as Record<string, { env: Record<string, string> }>)['tool-compass'];
    expect(npxEntry.env.WORLD_FORGE_MCP_WORKSPACE).toBe('1');

    const clientDocker = buildWorldForgeCompassClientConfig({
      client: 'vscode',
      runner: 'docker',
      workspace: true,
    });
    const dockerEntry = (
      (clientDocker.mcp as Record<string, unknown>).servers as Record<string, { args: string[] }>
    )['tool-compass'];
    expect(dockerEntry.args).toContain('WORLD_FORGE_MCP_WORKSPACE=1');

    const cliGw = parseCliArgs(['compass', '--mode', 'solo', '--workspace']);
    expect(cliGw.action).toBe('compass');
    expect(cliGw.exitCode).toBe(0);
    const parsedGw = JSON.parse(cliGw.message ?? '{}') as {
      backends: { world: { args: string[]; description: string } };
    };
    expect(parsedGw.backends.world.args).toEqual(['-y', '@world-forge/mcp', '--workspace']);
    expect(parsedGw.backends.world.description).toContain('13 pure in-memory tools');
  });
});
