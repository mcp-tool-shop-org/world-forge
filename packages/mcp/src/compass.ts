// compass.ts — Pure in-memory Tool Compass (v2.6+) gateway & client snippet builders for @world-forge/mcp
//
// Preserves @world-forge/mcp's M8ven Grade A purity contract:
//   - Zero filesystem writes (pure in-memory config generation; CLI prints JSON to stdout)
//   - Zero shell execution or child processes
//   - Zero network egress
//   - Exact schema parity with tool-compass v2.6.0 (CompassConfig.from_dict,
//     embedding_provider, default_timeout, TOOL_COMPASS_CONFIG, and `tool-compass serve`)

import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMPASS_MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_CLI_PATH =
  basename(COMPASS_MODULE_DIR) === 'src'
    ? resolve(COMPASS_MODULE_DIR, '..', 'dist', 'cli.js')
    : resolve(COMPASS_MODULE_DIR, 'cli.js');

export const COMPASS_MODES = ['creative-worlds', 'solo', 'full-creative'] as const;
export type CompassMode = (typeof COMPASS_MODES)[number];

export const COMPASS_EMBEDDERS = ['ollama', 'npu', 'openai-compatible', 'hash'] as const;
export type CompassEmbedder = (typeof COMPASS_EMBEDDERS)[number];

export const COMPASS_CLIENTS = ['claude', 'antigravity', 'cursor', 'vscode'] as const;
export type CompassClient = (typeof COMPASS_CLIENTS)[number];

export const COMPASS_RUNNERS = ['npx', 'uvx', 'python', 'docker'] as const;
export type CompassRunner = (typeof COMPASS_RUNNERS)[number];

export const WORLD_STUDIO_SERVER_IDS = [
  'world',
  'storyboard',
  'voice',
  'humor',
  'jam',
  'intern',
] as const;
export type WorldStudioServerId = (typeof WORLD_STUDIO_SERVER_IDS)[number];

/**
 * Curated intent & domain keywords spanning all 7 authoring modes (dungeon,
 * district, world/overworld, ocean, space, interior, wilderness), all 7 pure
 * in-memory MCP tools, and all 3 peer engine exporters (AI RPG Engine 4.x,
 * Godot 4 .tscn, and Unreal Engine 5 2.5D).
 */
export const WORLD_FORGE_COMPASS_KEYWORDS: readonly string[] = Object.freeze([
  'world',
  'world-forge',
  'worldbuilding',
  'rpg',
  '2d',
  '2.5d',
  'dungeon',
  'overworld',
  'wilderness',
  'ocean',
  'space',
  'district',
  'interior',
  'zone',
  'faction',
  'npc',
  'spawn',
  'encounter',
  'dialogue',
  'tilemap',
  'strata',
  'hazard',
  'godot',
  'tscn',
  'unreal',
  'ue5',
  'ai-rpg-engine',
  'migrate',
  'diff',
  'validate',
  'export',
  'import',
  'storyboard',
  'world-forge-pack',
]);

export interface CompassStdioBackend {
  readonly type: 'stdio';
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly default_timeout: number;
  readonly description: string;
  readonly category: string;
  readonly keywords: readonly string[];
}

export interface CompassGatewayConfig {
  readonly embedding_provider: 'ollama' | 'openai-compatible' | 'hash';
  readonly ollama_url?: string;
  readonly embedding_base_url?: string;
  readonly embedding_model?: string;
  readonly embedding_query_prefix?: string;
  readonly embedding_document_prefix?: string;
  readonly default_top_k: number;
  readonly min_confidence: number;
  readonly hybrid_search: boolean;
  readonly progressive_disclosure: boolean;
  readonly compass_inline_schemas_top_n: number;
  readonly auto_sync: boolean;
  readonly backends: Readonly<Record<string, CompassStdioBackend>>;
}

export interface BuildWorldForgeCompassConfigOptions {
  /** `creative-worlds` (world + storyboard + voice + humor + intern), `solo` (world only), or `full-creative` (+ jam). Default: `creative-worlds`. */
  readonly mode?: CompassMode;
  /** Optional explicit server subset (`world`, `storyboard`, `voice`, `humor`, `jam`, `intern`). Overrides `mode` when provided. */
  readonly servers?: readonly string[];
  /** Embedding backend (`ollama`, `npu` on `127.0.0.1:11491`, `openai-compatible`, or `hash`). Default: `ollama`. */
  readonly embedder?: CompassEmbedder;
  /** Optional custom embedding endpoint URL. */
  readonly embedUrl?: string;
  /** Optional custom embedding model identifier. */
  readonly embedModel?: string;
  /** Top-N `compass()` matches that inline full JSON schemas automatically (`0..10`). Default: `2`. */
  readonly inlineSchemasTopN?: number;
  /** Point `world` backend at a local `packages/mcp/dist/cli.js` build instead of `npx -y @world-forge/mcp`. Default: `false`. */
  readonly local?: boolean;
  /** Explicit path to local `packages/mcp/dist/cli.js` when `local: true`. */
  readonly localServerPath?: string;
  /** Enable opt-in `--workspace` bounded in-memory session mode on the `world` backend. Default: `false`. */
  readonly workspace?: boolean;
}

export interface BuildWorldForgeCompassClientOptions {
  /** Target MCP client (`claude`, `antigravity`, `cursor`, or `vscode`). Default: `claude`. */
  readonly client?: CompassClient;
  /** Gateway launcher (`npx`, `uvx`, `python`, or `docker`). Default: `npx`. */
  readonly runner?: CompassRunner;
  /** Path to `compass_config.json` injected via `TOOL_COMPASS_CONFIG`. Default: `./compass_config.json`. */
  readonly configPath?: string;
  /** Server key registered in the client manifest. Default: `tool-compass`. */
  readonly serverName?: string;
  /** Forward opt-in `--workspace` session mode into the emitted client config. Default: `false`. */
  readonly workspace?: boolean;
}

export class CompassOptionError extends Error {
  readonly exitCode = 2;

  constructor(message: string) {
    super(message);
    this.name = 'CompassOptionError';
  }
}

export const WORLD_FORGE_COMPASS_BACKEND: CompassStdioBackend = Object.freeze({
  type: 'stdio',
  command: 'npx',
  args: Object.freeze(['-y', '@world-forge/mcp']),
  env: Object.freeze({}),
  default_timeout: 30.0,
  category: 'creative',
  description:
    'World Forge (8 pure in-memory tools across dungeon, district, world/overworld, ocean, space, interior, and wilderness modes): scaffold starter worlds, import Storyboard OS world-forge-pack payloads, run 89-rule schema & presentation validation, inspect export readiness, migrate/diff Unreal 2.5D packs, and compile worlds in-memory to AI RPG Engine 4.x, Godot 4 (.tscn + project.godot), and Unreal Engine 5.',
  keywords: WORLD_FORGE_COMPASS_KEYWORDS,
});

function buildBackendCatalog(opts: {
  local: boolean;
  localServerPath?: string;
  workspace?: boolean;
}): Record<WorldStudioServerId, CompassStdioBackend> {
  const wfCommand = opts.local ? 'node' : WORLD_FORGE_COMPASS_BACKEND.command;
  let wfArgs: string[];
  if (opts.local) {
    if (opts.localServerPath !== undefined) {
      const trimmed = opts.localServerPath.trim();
      if (trimmed.length === 0) {
        throw new CompassOptionError(
          'Invalid --local-server-path: path must not be empty or whitespace-only.',
        );
      }
      wfArgs = [trimmed];
    } else {
      wfArgs = [DEFAULT_LOCAL_CLI_PATH];
    }
  } else {
    wfArgs = [...WORLD_FORGE_COMPASS_BACKEND.args];
  }
  if (opts.workspace) {
    wfArgs.push('--workspace');
  }

  return {
    world: {
      ...WORLD_FORGE_COMPASS_BACKEND,
      command: wfCommand,
      args: wfArgs,
      env: {},
      description: opts.workspace
        ? 'World Forge (14 pure in-memory tools — 8 stateless + 6 bounded workspace session tools across dungeon, district, world/overworld, ocean, space, interior, and wilderness modes): scaffold starter worlds, import Storyboard OS world-forge-pack payloads, run 89-rule schema & presentation validation, inspect export readiness, open/slice/patch/diff/export/close in-memory workspaces, migrate/diff Unreal 2.5D packs, and compile worlds in-memory to AI RPG Engine 4.x, Godot 4 (.tscn + project.godot), and Unreal Engine 5.'
        : WORLD_FORGE_COMPASS_BACKEND.description,
      keywords: [...WORLD_FORGE_COMPASS_KEYWORDS],
    },
    storyboard: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@storyboard-os/mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'creative',
      description:
        'Storyboard OS (9 C3-safe tools across RPG, Marketing, Cinematic, and Screenplay verticals): inspect, validate, signals, structural diff, 12 Gold templates, C4 Handoff export, Post-C4 compilers (Godot .tres, World Forge, CSV/JSON tasks, Unreal Sequencer, Fountain 1.1, Final Draft .fdx), and contrastive patch proposals.',
      keywords: [
        'storyboard',
        'narrative',
        'quest',
        'screenplay',
        'cinematic',
        'marketing',
        'fountain',
        'fdx',
        'handoff',
        'patch',
      ],
    },
    voice: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@mcptoolshop/voice-soundboard-mcp'],
      env: {},
      default_timeout: 30.0,
      category: 'voice',
      description:
        'Voice Soundboard: low-latency neural TTS table-reads, NPC dialogue synthesis, expressive presets, and -18 LUFS loudness-normalized voice playback.',
      keywords: ['tts', 'voice', 'speech', 'speak', 'dialogue', 'soundboard', 'prosody', 'narrate'],
    },
    humor: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@mcptoolshop/sensor-humor'],
      env: {},
      default_timeout: 30.0,
      category: 'creative',
      description:
        'Sensor Humor: character-first writers-room sidekick reactions, punch-up lines, mood direction, and utterance-adaptive voice prosody cues.',
      keywords: ['humor', 'comedy', 'joke', 'roast', 'sidekick', 'improv', 'banter', 'writers-room'],
    },
    jam: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', '-p', '@mcptoolshop/ai-jam-sessions', 'ai-jam-sessions-mcp'],
      env: {},
      default_timeout: 60.0,
      category: 'music',
      description:
        'AI Jam Sessions (56 tools): piano, guitar & vocal synthesis, 109 annotated MIDI songs, SVG piano rolls, CQT PNG spectrograms, and BS.1770-4 LUFS cue timing QA.',
      keywords: ['music', 'piano', 'guitar', 'midi', 'soundtrack', 'cue', 'spectrogram', 'lufs', 'singing'],
    },
    intern: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'ollama-intern-mcp'],
      env: {},
      default_timeout: 60.0,
      category: 'ai',
      description:
        'Ollama Intern: 28 local-LLM delegation tools for bulk lore analysis, encounter balancing summaries, and multi-pack comparison.',
      keywords: ['ollama', 'intern', 'local-llm', 'summarize', 'batch', 'analyze', 'delegate', 'brief'],
    },
  };
}

/**
 * Build a `tool-compass` v2.6+ gateway configuration object matching `CompassConfig.from_dict()`.
 */
export function buildWorldForgeCompassConfig(
  options: BuildWorldForgeCompassConfigOptions = {},
): CompassGatewayConfig {
  const mode = options.mode ?? 'creative-worlds';
  if (!(COMPASS_MODES as readonly string[]).includes(mode)) {
    throw new CompassOptionError(
      `Unknown compass --mode "${String(mode)}". Expected one of: ${COMPASS_MODES.join(', ')}.`,
    );
  }

  const embedder = options.embedder ?? 'ollama';
  if (!(COMPASS_EMBEDDERS as readonly string[]).includes(embedder)) {
    throw new CompassOptionError(
      `Unknown compass --embedder "${String(embedder)}". Expected one of: ${COMPASS_EMBEDDERS.join(', ')}.`,
    );
  }

  const inlineSchemasTopN = options.inlineSchemasTopN ?? 2;
  if (!Number.isInteger(inlineSchemasTopN) || inlineSchemasTopN < 0 || inlineSchemasTopN > 10) {
    throw new CompassOptionError(
      `Invalid --inline-schemas "${String(inlineSchemasTopN)}". Expected an integer between 0 and 10.`,
    );
  }

  let selectedIds: WorldStudioServerId[];
  if (options.servers !== undefined) {
    const cleaned = options.servers.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      throw new CompassOptionError(
        `--servers must list at least one server ID. Available server IDs: ${WORLD_STUDIO_SERVER_IDS.join(', ')}.`,
      );
    }
    selectedIds = [];
    for (const raw of cleaned) {
      if (!(WORLD_STUDIO_SERVER_IDS as readonly string[]).includes(raw)) {
        throw new CompassOptionError(
          `Unknown studio server "${raw}" in --servers. Available server IDs: ${WORLD_STUDIO_SERVER_IDS.join(', ')}.`,
        );
      }
      const typed = raw as WorldStudioServerId;
      if (!selectedIds.includes(typed)) {
        selectedIds.push(typed);
      }
    }
  } else if (mode === 'solo') {
    selectedIds = ['world'];
  } else if (mode === 'creative-worlds') {
    selectedIds = ['world', 'storyboard', 'voice', 'humor', 'intern'];
  } else {
    selectedIds = [...WORLD_STUDIO_SERVER_IDS];
  }

  const catalog = buildBackendCatalog({
    local: Boolean(options.local),
    localServerPath: options.localServerPath,
    workspace: Boolean(options.workspace),
  });

  const backends: Record<string, CompassStdioBackend> = {};
  for (const id of selectedIds) {
    backends[id] = catalog[id];
  }

  const base = {
    default_top_k: 6,
    min_confidence: 0.25,
    hybrid_search: true,
    progressive_disclosure: true,
    compass_inline_schemas_top_n: inlineSchemasTopN,
    auto_sync: true,
    backends,
  };

  if (embedder === 'ollama') {
    return {
      embedding_provider: 'ollama',
      ollama_url: options.embedUrl ?? 'http://localhost:11434',
      embedding_model: options.embedModel ?? 'nomic-embed-text',
      ...base,
    };
  }

  if (embedder === 'npu') {
    return {
      embedding_provider: 'ollama',
      ollama_url: options.embedUrl ?? 'http://127.0.0.1:11491',
      embedding_model: options.embedModel ?? 'bge-base-en-v1.5',
      embedding_query_prefix: '',
      embedding_document_prefix: '',
      ...base,
    };
  }

  if (embedder === 'openai-compatible') {
    return {
      embedding_provider: 'openai-compatible',
      embedding_base_url: options.embedUrl ?? 'http://127.0.0.1:1234',
      embedding_model: options.embedModel ?? 'text-embedding-3-small',
      ...base,
    };
  }

  return {
    embedding_provider: 'hash',
    ...base,
  };
}

/**
 * Build an MCP client configuration snippet (`mcpServers` or VS Code `mcp.servers`)
 * launching `tool-compass serve` with `TOOL_COMPASS_CONFIG`.
 */
export function buildWorldForgeCompassClientConfig(
  options: BuildWorldForgeCompassClientOptions = {},
): Record<string, unknown> {
  const client = options.client ?? 'claude';
  if (!(COMPASS_CLIENTS as readonly string[]).includes(client)) {
    throw new CompassOptionError(
      `Unknown --client "${String(client)}". Expected one of: ${COMPASS_CLIENTS.join(', ')}.`,
    );
  }

  const runner = options.runner ?? 'npx';
  if (!(COMPASS_RUNNERS as readonly string[]).includes(runner)) {
    throw new CompassOptionError(
      `Unknown --runner "${String(runner)}". Expected one of: ${COMPASS_RUNNERS.join(', ')}.`,
    );
  }

  let configPath = './compass_config.json';
  if (options.configPath !== undefined) {
    const trimmed = options.configPath.trim();
    if (trimmed.length === 0) {
      throw new CompassOptionError(
        'Invalid --config-path: path must not be empty or whitespace-only.',
      );
    }
    configPath = trimmed;
  }

  let serverName = 'tool-compass';
  if (options.serverName !== undefined) {
    const trimmed = options.serverName.trim();
    if (trimmed.length === 0) {
      throw new CompassOptionError(
        'Invalid --server-name: server name must not be empty or whitespace-only.',
      );
    }
    serverName = trimmed;
  }

  const workspaceEnv = options.workspace ? { WORLD_FORGE_MCP_WORKSPACE: '1' } : {};
  let serverEntry: Record<string, unknown>;
  if (runner === 'npx') {
    serverEntry = {
      command: 'npx',
      args: ['-y', '@mcptoolshop/tool-compass', 'serve'],
      env: { TOOL_COMPASS_CONFIG: configPath, ...workspaceEnv },
    };
  } else if (runner === 'uvx') {
    serverEntry = {
      command: 'uvx',
      args: ['tool-compass', 'serve'],
      env: { TOOL_COMPASS_CONFIG: configPath, ...workspaceEnv },
    };
  } else if (runner === 'python') {
    serverEntry = {
      command: 'tool-compass',
      args: ['serve'],
      env: { TOOL_COMPASS_CONFIG: configPath, ...workspaceEnv },
    };
  } else {
    const dockerHostConfigPath = isAbsolute(configPath) ? configPath : resolve(configPath);
    const colonCheckPath =
      process.platform === 'win32'
        ? dockerHostConfigPath.replace(/^[A-Za-z]:(?=[\\/])/, '')
        : dockerHostConfigPath;
    if (colonCheckPath.includes(':')) {
      throw new CompassOptionError(
        `Invalid --config-path "${configPath}" for --runner docker: host bind-mount paths cannot contain ":".`,
      );
    }
    serverEntry = {
      command: 'docker',
      args: [
        'run',
        '--rm',
        '-i',
        '-v',
        `${dockerHostConfigPath}:/app/compass_config.json:ro`,
        '-e',
        'TOOL_COMPASS_CONFIG=/app/compass_config.json',
        ...(options.workspace ? ['-e', 'WORLD_FORGE_MCP_WORKSPACE=1'] : []),
        'ghcr.io/mcp-tool-shop-org/tool-compass:gateway',
      ],
    };
  }

  const serversBlock = { [serverName]: serverEntry };
  if (client === 'vscode') {
    return { mcp: { servers: serversBlock } };
  }
  return { mcpServers: serversBlock };
}

export const COMPASS_HELP_TEXT = `Usage:
  world-forge-mcp compass [options]

Emit a Tool Compass (v2.6+) progressive MCP gateway manifest (or MCP client
snippet when --client is set) to stdout with zero disk writes.

Options:
  --mode <creative-worlds|solo|full-creative>  Preset bundle (default: creative-worlds)
  --servers <id1,id2,...>                      Explicit subset:
                                               ${WORLD_STUDIO_SERVER_IDS.join(', ')}
  --embedder <ollama|npu|openai-compatible|hash>
                                               Embedding backend (default: ollama;
                                               npu uses 127.0.0.1:11491)
  --embed-url <url>                            Override embedding endpoint URL
  --embed-model <model>                        Override embedding model name
  --inline-schemas <0..10>                     Top-N matches with inlined schemas (default: 2)
  --local                                      Resolve installed @world-forge/mcp dist/cli.js
  --local-server-path <path>                   Explicit path to local cli.js (implies --local)
  --workspace                                  Enable opt-in --workspace session mode on world
  --client <claude|antigravity|cursor|vscode>  Emit MCP client config snippet instead of
                                               gateway config
  --runner <npx|uvx|python|docker>             Tool Compass launcher for --client (default: npx)
  --config-path <path>                         TOOL_COMPASS_CONFIG path for --client
                                               (default: ./compass_config.json); --runner docker
                                               resolves relative paths to an absolute host path
  --server-name <name>                         Server key for --client (default: tool-compass)
  -h, --help                                   Show this help text and exit 0
`;

/**
 * Parse `world-forge-mcp compass ...` CLI arguments and return either the
 * formatted JSON string (or help text) on `message`, or a usage error on
 * `exitCode = 2`. Pure function — never touches disk or network.
 */
export function runCompassCliArgs(argv: readonly string[]): {
  action: 'compass' | 'help' | 'error';
  message: string;
  exitCode: number;
} {
  let mode: CompassMode | undefined;
  let servers: string[] | undefined;
  let embedder: CompassEmbedder | undefined;
  let embedUrl: string | undefined;
  let embedModel: string | undefined;
  let inlineSchemasTopN: number | undefined;
  let local = false;
  let localServerPath: string | undefined;
  let workspace = false;
  let client: CompassClient | undefined;
  let runner: CompassRunner | undefined;
  let configPath: string | undefined;
  let serverName: string | undefined;

  const takeValue = (flag: string, index: number): string => {
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('-')) {
      throw new CompassOptionError(`Missing value for ${flag}.`);
    }
    return next;
  };

  try {
    for (let i = 0; i < argv.length; i += 1) {
      const arg = argv[i];
      if (!arg) continue;
      if (arg === '--help' || arg === '-h') {
        return { action: 'help', message: COMPASS_HELP_TEXT, exitCode: 0 };
      }
      if (arg === '--local') {
        local = true;
      } else if (arg === '--workspace') {
        workspace = true;
      } else if (arg === '--local-server-path') {
        localServerPath = takeValue(arg, i);
        local = true;
        i += 1;
      } else if (arg === '--mode') {
        mode = takeValue(arg, i) as CompassMode;
        i += 1;
      } else if (arg === '--servers') {
        servers = takeValue(arg, i).split(',');
        i += 1;
      } else if (arg === '--embedder') {
        embedder = takeValue(arg, i) as CompassEmbedder;
        i += 1;
      } else if (arg === '--embed-url') {
        embedUrl = takeValue(arg, i);
        i += 1;
      } else if (arg === '--embed-model') {
        embedModel = takeValue(arg, i);
        i += 1;
      } else if (arg === '--inline-schemas') {
        const raw = takeValue(arg, i);
        i += 1;
        if (!/^-?\d+$/.test(raw.trim())) {
          throw new CompassOptionError(
            `Invalid --inline-schemas "${raw}". Expected an integer between 0 and 10.`,
          );
        }
        inlineSchemasTopN = Number.parseInt(raw.trim(), 10);
      } else if (arg === '--client') {
        client = takeValue(arg, i) as CompassClient;
        i += 1;
      } else if (arg === '--runner') {
        runner = takeValue(arg, i) as CompassRunner;
        i += 1;
      } else if (arg === '--config-path') {
        configPath = takeValue(arg, i);
        i += 1;
      } else if (arg === '--server-name') {
        serverName = takeValue(arg, i);
        i += 1;
      } else {
        throw new CompassOptionError(
          `Unknown compass argument: ${arg}\nRun "world-forge-mcp compass --help" for usage.`,
        );
      }
    }

    // Validate gateway options even when --client is requested so bad flags never go unnoticed.
    const gatewayConfig = buildWorldForgeCompassConfig({
      mode,
      servers,
      embedder,
      embedUrl,
      embedModel,
      inlineSchemasTopN,
      local,
      localServerPath,
      workspace,
    });

    const payload = client
      ? buildWorldForgeCompassClientConfig({
          client,
          runner,
          configPath,
          serverName,
          workspace,
        })
      : gatewayConfig;

    return {
      action: 'compass',
      message: `${JSON.stringify(payload, null, 2)}\n`,
      exitCode: 0,
    };
  } catch (err) {
    if (err instanceof CompassOptionError) {
      return {
        action: 'error',
        message: `[world-forge-mcp] ${err.message}\n`,
        exitCode: err.exitCode,
      };
    }
    throw err;
  }
}
