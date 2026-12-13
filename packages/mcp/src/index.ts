// @world-forge/mcp — pure in-memory MCP stdio server for World Forge

export {
  buildAiRpgFileMap,
  buildGodotFileMap,
  buildUnrealFileMap,
  createWorldForgeMcpServer,
  inspectWorldProject,
  listExportTargets,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  PURE_READ_ONLY_ANNOTATIONS,
  WORLD_FORGE_MCP_TOOLS,
} from './server.js';
export type { ExportTargetDescriptor, WorldForgeMcpToolName } from './server.js';

export {
  createStarterWorld,
  normalizeStarterMode,
  STARTER_MODE_INPUTS,
} from './starter-world.js';
export type { CreateStarterWorldOptions, StarterModeInput } from './starter-world.js';

export { CLI_HELP_TEXT, parseCliArgs, runCli } from './cli.js';
export type { ParsedCliArgs } from './cli.js';

export {
  buildWorldForgeCompassClientConfig,
  buildWorldForgeCompassConfig,
  COMPASS_CLIENTS,
  COMPASS_EMBEDDERS,
  COMPASS_HELP_TEXT,
  COMPASS_MODES,
  COMPASS_RUNNERS,
  CompassOptionError,
  runCompassCliArgs,
  WORLD_FORGE_COMPASS_BACKEND,
  WORLD_FORGE_COMPASS_KEYWORDS,
  WORLD_STUDIO_SERVER_IDS,
} from './compass.js';
export type {
  BuildWorldForgeCompassClientOptions,
  BuildWorldForgeCompassConfigOptions,
  CompassClient,
  CompassEmbedder,
  CompassGatewayConfig,
  CompassMode,
  CompassRunner,
  CompassStdioBackend,
  WorldStudioServerId,
} from './compass.js';
