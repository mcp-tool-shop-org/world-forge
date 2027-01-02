// output-schemas.ts — Zod v4 outputSchema definitions for all @world-forge/mcp tools
//
// Declared on McpServer.registerTool({ outputSchema }) so MCP hosts receive
// machine-readable JSON Schema output contracts in tools/list and validated
// structuredContent alongside text content on every non-error response.

import { z } from 'zod';

const unknownRecord = z.record(z.string(), z.unknown());

export const validateWorldOutputSchema = {
  valid: z.boolean(),
  envelope: z.enum(['world-project', 'project-bundle']),
  bundleVersion: z.number().int().optional(),
  schemaVersion: z.string(),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  errors: z.array(
    z.looseObject({
      path: z.string(),
      message: z.string(),
    }),
  ),
  warnings: z.array(
    z.object({
      path: z.string(),
      message: z.string(),
      source: z.enum(['advisory', 'presentation']),
    }),
  ),
  diagnostics: z.array(z.string()).optional(),
  summary: z.object({
    projectId: z.string(),
    projectName: z.string(),
    mode: z.string(),
    health: z.string(),
    healthLabel: z.string(),
    dependencyIssues: z.number().int().nonnegative(),
  }),
};

export const inspectWorldOutputSchema = {
  envelope: z.enum(['world-project', 'project-bundle']),
  bundleVersion: z.number().int().optional(),
  schemaVersion: z.string(),
  validatorSchemaVersion: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  version: z.string(),
  genre: z.string(),
  mode: z.string(),
  modeLabel: z.string(),
  counts: z.record(z.string(), z.number()),
  ids: z.record(z.string(), z.array(z.string())),
  systems: unknownRecord,
  regions: z.array(unknownRecord),
  encounters: unknownRecord,
  connections: unknownRecord,
  readiness: unknownRecord,
};

export const listExportTargetsOutputSchema = {
  schemaVersion: z.string(),
  authoringModes: z.array(z.string()),
  targets: z.array(
    z.object({
      id: z.enum(['ai-rpg', 'godot', 'unreal']),
      name: z.string(),
      packageName: z.string(),
      packageVersion: z.string(),
      formatVersion: z.string(),
      summary: z.string(),
      capabilities: z.array(z.string()),
      artifacts: z.array(z.string()),
    }),
  ),
};

export const exportWorldOutputSchema = {
  success: z.literal(true),
  target: z.enum(['ai-rpg', 'godot', 'unreal']),
  responseMode: z.enum(['full', 'files', 'pack', 'summary']),
  envelope: z.enum(['world-project', 'project-bundle']),
  bundleVersion: z.number().int().optional(),
  formatVersion: z.string(),
  pack: unknownRecord.optional(),
  manifest: unknownRecord.optional(),
  packMeta: unknownRecord.optional(),
  debug: unknownRecord.optional(),
  files: z.record(z.string(), z.string()).optional(),
  fileManifest: z.record(z.string(), z.number().int().nonnegative()).optional(),
  warnings: z.array(z.string()),
  diagnostics: unknownRecord,
};

export const migrateUnrealPackOutputSchema = {
  ok: z.literal(true),
  fromVersion: z.string(),
  toVersion: z.string(),
  appliedSteps: z.array(unknownRecord),
  warnings: z.array(z.string()),
  pack: unknownRecord,
};

export const diffUnrealPacksOutputSchema = {
  ok: z.literal(true),
  diff: unknownRecord,
  formatted: z.string(),
};

export const createStarterWorldOutputSchema = {
  project: unknownRecord,
  mode: z.string(),
  requestedMode: z.string(),
  schemaVersion: z.string(),
  validation: unknownRecord,
};

export const importWorldForgePackOutputSchema = {
  ok: z.literal(true),
  format: z.literal('world-forge-pack'),
  project: unknownRecord,
  schemaVersion: z.string(),
  lossless: z.boolean(),
  warnings: z.array(z.string()),
  fidelityReport: unknownRecord,
  validation: z.object({
    valid: z.boolean(),
    errorCount: z.number().int().nonnegative(),
    errors: z.array(
      z.looseObject({
        path: z.string(),
        message: z.string(),
      }),
    ),
  }),
};

export const openWorldOutputSchema = {
  workspaceId: z.string(),
  revision: z.string(),
  envelope: z.enum(['world-project', 'project-bundle', 'starter']),
  bundleVersion: z.number().int().optional(),
  projectId: z.string(),
  projectName: z.string(),
  mode: z.string(),
  schemaVersion: z.string(),
  bytes: z.number().int().nonnegative(),
  summary: unknownRecord,
  validation: unknownRecord,
  limits: z.record(z.string(), z.number()),
  expiresAt: z.string(),
  evictedWorkspaceIds: z.array(z.string()).optional(),
};

export const getWorldSliceOutputSchema = {
  workspaceId: z.string(),
  revision: z.string(),
  schemaVersion: z.string(),
  projectId: z.string(),
  totalCounts: z.record(z.string(), z.number().int().nonnegative()),
  totalMatches: z.number().int().nonnegative(),
  truncated: z.boolean(),
  nextOffset: z.number().int().nonnegative().optional(),
  slice: unknownRecord,
  summary: unknownRecord.optional(),
  validation: unknownRecord.optional(),
  readiness: unknownRecord.optional(),
};

export const applyWorldOperationsOutputSchema = {
  workspaceId: z.string(),
  dryRun: z.boolean(),
  beforeRevision: z.string(),
  revision: z.string(),
  appliedCount: z.number().int().nonnegative(),
  historyDepth: z.number().int().nonnegative(),
  diff: unknownRecord,
  validation: unknownRecord,
};

export const diffWorkspaceOutputSchema = {
  workspaceId: z.string(),
  baseline: z.string(),
  beforeRevision: z.string(),
  afterRevision: z.string(),
  identical: z.boolean(),
  diff: unknownRecord,
};

export const exportWorkspaceOutputSchema = {
  exportId: z.string(),
  workspaceId: z.string(),
  revision: z.string(),
  target: z.enum(['ai-rpg', 'godot', 'unreal']),
  responseMode: z.enum(['receipt', 'summary', 'files', 'full']),
  formatVersion: z.string(),
  contentHash: z.string(),
  fileNames: z.array(z.string()),
  fileManifest: z.record(z.string(), z.number().int().nonnegative()),
  totalBytes: z.number().int().nonnegative(),
  artifactSummary: unknownRecord,
  warnings: z.array(z.string()),
  diagnostics: unknownRecord,
  files: z.record(z.string(), z.string()).optional(),
  pack: unknownRecord.optional(),
  manifest: unknownRecord.optional(),
  packMeta: unknownRecord.optional(),
  debug: unknownRecord.optional(),
};

export const closeWorkspaceOutputSchema = {
  ok: z.literal(true),
  workspaceId: z.string(),
  closed: z.boolean(),
  freedExports: z.number().int().nonnegative(),
  freedBytes: z.number().int().nonnegative(),
  activeWorkspaces: z.number().int().nonnegative(),
};

export const TOOL_OUTPUT_SCHEMAS = Object.freeze({
  validate_world: validateWorldOutputSchema,
  inspect_world: inspectWorldOutputSchema,
  list_export_targets: listExportTargetsOutputSchema,
  export_world: exportWorldOutputSchema,
  migrate_unreal_pack: migrateUnrealPackOutputSchema,
  diff_unreal_packs: diffUnrealPacksOutputSchema,
  create_starter_world: createStarterWorldOutputSchema,
  import_world_forge_pack: importWorldForgePackOutputSchema,
  open_world: openWorldOutputSchema,
  get_world_slice: getWorldSliceOutputSchema,
  apply_world_operations: applyWorldOperationsOutputSchema,
  diff_workspace: diffWorkspaceOutputSchema,
  export_workspace: exportWorkspaceOutputSchema,
  close_workspace: closeWorkspaceOutputSchema,
});
