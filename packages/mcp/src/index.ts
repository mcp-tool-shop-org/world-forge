// @world-forge/mcp — pure in-memory MCP stdio server for World Forge

export {
  buildAiRpgFileMap,
  buildGodotFileMap,
  buildUnrealFileMap,
  checkJsonPayloadBounds,
  createWorldForgeMcpServer,
  DEFAULT_JSON_PAYLOAD_LIMITS,
  EXPORT_RESPONSE_MODES,
  inspectWorldProject,
  isUnrealContentPackCandidate,
  isWorldProjectBoundaryCandidate,
  listExportTargets,
  MAX_COLLECTION_ITEMS,
  MAX_INPUT_BYTES,
  MAX_OBJECT_DEPTH,
  MAX_STRING_ARG_LENGTH,
  MAX_TOTAL_NODES,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  PURE_READ_ONLY_ANNOTATIONS,
  redactSecrets,
  runToolSafely,
  SUPPORTED_PROJECT_BUNDLE_VERSION,
  TARGET_ALLOWED_OPTIONS,
  unwrapProjectInput,
  WORLD_FORGE_ALL_MCP_TOOLS,
  WORLD_FORGE_MCP_TOOLS,
  WORKSPACE_DESTRUCTIVE_ANNOTATIONS,
  WORKSPACE_MUTATE_ANNOTATIONS,
} from './server.js';
export type {
  ExportResponseMode,
  ExportTargetDescriptor,
  JsonPayloadBoundsResult,
  JsonPayloadLimits,
  ProjectEnvelopeKind,
  UnwrapProjectResult,
  WorldForgeAnyMcpToolName,
  WorldForgeMcpServerOptions,
  WorldForgeMcpToolName,
} from './server.js';

export {
  DEFAULT_WORKSPACE_LIMITS,
  HARD_MAX_WORKSPACES,
  WorkspaceStore,
} from './workspace-store.js';
export type {
  CloseWorkspaceResult,
  OpenWorkspaceInput,
  RetainedExportRecord,
  StoreExportInput,
  WorkspaceErrorCode,
  WorkspaceRecord,
  WorkspaceResult,
  WorkspaceRevisionEntry,
  WorkspaceStoreLimits,
  WorkspaceStoreOptions,
} from './workspace-store.js';

export {
  isWorldOperation,
  registerWorkspaceTools,
  WORLD_FORGE_WORKSPACE_TOOLS,
  WORKSPACE_EXPORT_RESPONSE_MODES,
} from './workspace-tools.js';
export type {
  CompiledExportArtifacts,
  CompiledExportFailure,
  CompiledExportResult,
  WorkspaceExportResponseMode,
  WorkspaceToolContext,
  WorldForgeWorkspaceToolName,
} from './workspace-tools.js';

export {
  applyWorldOperationsOutputSchema,
  closeWorkspaceOutputSchema,
  createStarterWorldOutputSchema,
  diffUnrealPacksOutputSchema,
  diffWorkspaceOutputSchema,
  exportWorldOutputSchema,
  exportWorkspaceOutputSchema,
  getWorldSliceOutputSchema,
  importWorldForgePackOutputSchema,
  inspectWorldOutputSchema,
  listExportTargetsOutputSchema,
  migrateUnrealPackOutputSchema,
  openWorldOutputSchema,
  TOOL_OUTPUT_SCHEMAS,
  validateWorldOutputSchema,
} from './output-schemas.js';

export {
  createStarterWorld,
  normalizeStarterMode,
  STARTER_MODE_INPUTS,
} from './starter-world.js';
export type { CreateStarterWorldOptions, StarterModeInput } from './starter-world.js';

export {
  attachStdioLifecycle,
  CLI_HELP_TEXT,
  DEFAULT_HARD_EXIT_MS,
  isWorkspaceEnvEnabled,
  parseCliArgs,
  runCli,
  startWorldForgeMcpServer,
} from './cli.js';
export type {
  ParsedCliArgs,
  StartWorldForgeMcpServerOptions,
  StdioLifecycleHandle,
  StdioLifecycleOptions,
} from './cli.js';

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
