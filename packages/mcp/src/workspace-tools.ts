// workspace-tools.ts — Opt-in bounded in-memory workspace MCP tools (`world-forge-mcp --workspace`)
//
// Strictly pure in-memory (Hard Non-Goal 1):
//   - Zero filesystem reads/writes
//   - Zero child processes or shell execution
//   - Zero network access

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  applyWorldOperations,
  buildReviewSnapshot,
  diffWorldProjects,
  getWorldSlice,
  isValidGenre,
  stampProjectSchemaVersion,
  unwrapWorldProjectEnvelope,
  VALID_GENRES,
  validateProject,
  type WorldOperation,
  type WorldProject,
} from '@world-forge/schema';
import {
  createStarterWorld,
  STARTER_MODE_INPUTS,
  type StarterModeInput,
} from './starter-world.js';
import {
  applyWorldOperationsOutputSchema,
  closeWorkspaceOutputSchema,
  diffWorkspaceOutputSchema,
  exportWorkspaceOutputSchema,
  getWorldSliceOutputSchema,
  openWorldOutputSchema,
} from './output-schemas.js';
import type { WorkspaceStore } from './workspace-store.js';

export const WORLD_FORGE_WORKSPACE_TOOLS = [
  'open_world',
  'get_world_slice',
  'apply_world_operations',
  'diff_workspace',
  'export_workspace',
  'close_workspace',
] as const;

export type WorldForgeWorkspaceToolName = (typeof WORLD_FORGE_WORKSPACE_TOOLS)[number];

export const WORKSPACE_EXPORT_RESPONSE_MODES = ['receipt', 'summary', 'files', 'full'] as const;
export type WorkspaceExportResponseMode = (typeof WORKSPACE_EXPORT_RESPONSE_MODES)[number];

const WORKSPACE_ID_SCHEMA = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const SLICE_COLLECTION_SCHEMA = z.enum([
  'zones',
  'districts',
  'connections',
  'entityPlacements',
  'itemPlacements',
  'spawnPoints',
  'landmarks',
  'dialogues',
  'encounterAnchors',
  'assets',
]);

const ENTITY_ROLE_SCHEMA = z.enum([
  'npc',
  'enemy',
  'merchant',
  'quest-giver',
  'companion',
  'boss',
]);

const WORLD_OPERATION_TYPES_LOOKUP: Record<WorldOperation['type'], true> = {
  update_project_meta: true,
  update_map: true,
  add_zone: true,
  update_zone: true,
  remove_zone: true,
  assign_zones_to_district: true,
  add_district: true,
  update_district: true,
  remove_district: true,
  add_connection: true,
  update_connection: true,
  remove_connection: true,
  swap_connection: true,
  add_entity: true,
  update_entity: true,
  remove_entity: true,
  add_item: true,
  update_item: true,
  remove_item: true,
  add_spawn_point: true,
  update_spawn_point: true,
  remove_spawn_point: true,
  set_default_spawn_point: true,
  add_landmark: true,
  update_landmark: true,
  remove_landmark: true,
  add_dialogue: true,
  update_dialogue: true,
  remove_dialogue: true,
  add_dialogue_node: true,
  update_dialogue_node: true,
  remove_dialogue_node: true,
  add_encounter: true,
  update_encounter: true,
  remove_encounter: true,
  add_asset: true,
  update_asset: true,
  remove_asset: true,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Runtime boundary guard validating that a plain JSON object carries a known
 * `@world-forge/schema` `WorldOperation` discriminant before dispatch.
 */
export function isWorldOperation(value: unknown): value is WorldOperation {
  if (!isPlainRecord(value)) return false;
  const opType = value.type;
  return typeof opType === 'string' && Object.hasOwn(WORLD_OPERATION_TYPES_LOOKUP, opType);
}

export interface CompiledExportArtifacts {
  target: 'ai-rpg' | 'godot' | 'unreal';
  formatVersion: string;
  contentHash: string;
  pack: Record<string, unknown>;
  manifest?: Record<string, unknown>;
  packMeta?: Record<string, unknown>;
  debug?: Record<string, unknown>;
  files: Record<string, string>;
  fileManifest: Record<string, number>;
  fileNames: string[];
  totalBytes: number;
  warnings: string[];
  diagnostics: Record<string, unknown>;
  artifactSummary: Record<string, unknown>;
}

export interface CompiledExportFailure {
  ok: false;
  code: string;
  message: string;
  hint: string;
  extra?: Record<string, unknown>;
}

export type CompiledExportResult =
  | { ok: true; data: CompiledExportArtifacts }
  | CompiledExportFailure;

export interface WorkspaceToolContext {
  readonly pureReadOnlyAnnotations: Readonly<{
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  }>;
  readonly mutateAnnotations: Readonly<{
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  }>;
  readonly destructiveAnnotations: Readonly<{
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  }>;
  readonly maxInputBytes: number;
  readonly maxStringArgLength: number;
  readonly supportedProjectBundleVersion: number;
  readonly exportOptionsSchema: z.ZodTypeAny;
  okResult: <T extends object>(payload: T, opts?: { pretty?: boolean }) => {
    content: Array<{ type: 'text'; text: string }>;
    structuredContent: Record<string, unknown>;
  };
  errorResult: (payload: unknown) => {
    isError: true;
    content: Array<{ type: 'text'; text: string }>;
  };
  runToolSafely: <T>(
    toolName: WorldForgeWorkspaceToolName,
    fn: () => Promise<T> | T,
  ) => Promise<T | { isError: true; content: Array<{ type: 'text'; text: string }> }>;
  checkJsonPayloadBounds: (
    value: unknown,
    label?: string,
    overrides?: { maxBytes?: number; maxDepth?: number; maxNodes?: number; maxCollectionItems?: number },
  ) =>
    | { ok: true; bytes: number; nodes: number; maxDepth: number }
    | { ok: false; code: 'INPUT_LIMIT_EXCEEDED'; limit: string; max: number; actual?: number; message: string; hint: string };
  inspectWorldProject: (rawProject: WorldProject | Record<string, unknown>) => {
    readiness: Record<string, unknown>;
    [key: string]: unknown;
  };
  compileWorldExport: (
    worldProject: WorldProject,
    target: 'ai-rpg' | 'godot' | 'unreal',
    options?: Record<string, unknown>,
  ) => CompiledExportResult;
}

/**
 * Register the 6 opt-in bounded in-memory workspace session tools on `server`.
 * Called ONLY when `createWorldForgeMcpServer({ workspace: true })` or `world-forge-mcp --workspace`.
 */
export function registerWorkspaceTools(
  server: McpServer,
  store: WorkspaceStore,
  ctx: WorkspaceToolContext,
): void {
  // 8. open_world
  server.registerTool(
    'open_world',
    {
      title: 'Open World Workspace',
      description:
        'Open a WorldProject, v1 .wfproject.json ProjectBundle, or freshly scaffolded starter world in a bounded in-memory session workspace and return its workspaceId, SHA-256 revision, summary, and session limits.',
      inputSchema: {
        project: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('WorldProject or v1 .wfproject.json ProjectBundle JSON object to load into memory.'),
        starter: z
          .object({
            mode: z.enum(STARTER_MODE_INPUTS),
            id: z.string().trim().min(1).max(ctx.maxStringArgLength).optional(),
            name: z.string().trim().min(1).max(ctx.maxStringArgLength).optional(),
            genre: z.string().trim().min(1).max(64).optional(),
          })
          .optional()
          .describe('Alternative to "project": scaffold a schema-valid starter world directly into the workspace.'),
        normalize: z
          .boolean()
          .optional()
          .describe('When true, normalize project shape and stamp schemaVersion on load (default: false).'),
        workspaceId: WORKSPACE_ID_SCHEMA
          .optional()
          .describe('Optional custom workspace identifier (alphanumeric, "-", "_"; auto-generated if omitted).'),
      },
      outputSchema: openWorldOutputSchema,
      annotations: ctx.mutateAnnotations,
    },
    async ({ project, starter, normalize, workspaceId }) =>
      ctx.runToolSafely('open_world', () => {
        if ((project === undefined && starter === undefined) || (project !== undefined && starter !== undefined)) {
          return ctx.errorResult({
            ok: false,
            tool: 'open_world',
            code: 'INVALID_INPUT',
            message: 'Provide exactly one of "project" or "starter" to open_world.',
            hint: 'Pass either { project: <WorldProject|ProjectBundle> } or { starter: { mode: "dungeon" } }.',
          });
        }

        let worldProject: WorldProject;
        let envelope: 'world-project' | 'project-bundle' | 'starter';
        let bundleVersion: number | undefined;
        let payloadBytes: number;

        if (starter !== undefined) {
          if (starter.genre !== undefined && !isValidGenre(starter.genre.trim())) {
            return ctx.errorResult({
              ok: false,
              tool: 'open_world',
              code: 'INVALID_GENRE',
              message: `Unsupported genre "${starter.genre}". Supported genres: ${VALID_GENRES.join(', ')}.`,
              hint: `Choose one of (${VALID_GENRES.join(', ')}) or omit "genre".`,
            });
          }
          worldProject = createStarterWorld({
            mode: starter.mode as StarterModeInput,
            id: starter.id,
            name: starter.name,
            genre: starter.genre,
          });
          envelope = 'starter';
          const bounds = ctx.checkJsonPayloadBounds(worldProject, 'starter', {
            maxBytes: store.limits.maxWorkspaceBytes,
          });
          if (!bounds.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'open_world',
              code: bounds.code,
              message: bounds.message,
              hint: bounds.hint,
            });
          }
          payloadBytes = bounds.bytes;
        } else {
          const bounds = ctx.checkJsonPayloadBounds(project, 'project', {
            maxBytes: store.limits.maxWorkspaceBytes,
          });
          if (!bounds.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'open_world',
              code: bounds.code,
              message: bounds.message,
              hint: bounds.hint,
            });
          }
          const unwrapped = unwrapWorldProjectEnvelope(project, {
            normalize: Boolean(normalize),
            maxBundleVersion: ctx.supportedProjectBundleVersion,
          });
          if (!unwrapped.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'open_world',
              code:
                unwrapped.code === 'UNSUPPORTED_BUNDLE_VERSION' || unwrapped.code === 'INVALID_PROJECT'
                  ? 'UNSUPPORTED_ENVELOPE'
                  : unwrapped.code,
              envelope: unwrapped.envelope,
              message: unwrapped.message,
              hint:
                unwrapped.envelope === 'world-forge-pack'
                  ? 'Use import_world_forge_pack to convert a Storyboard OS world-forge-pack into a WorldProject (with a fidelity report) first, then pass the returned project to open_world.'
                  : unwrapped.hint,
            });
          }
          worldProject = normalize ? stampProjectSchemaVersion(unwrapped.project) : unwrapped.project;
          envelope = unwrapped.envelope;
          bundleVersion = unwrapped.bundleVersion;
          const normalizedBounds = ctx.checkJsonPayloadBounds(worldProject, 'project', {
            maxBytes: store.limits.maxWorkspaceBytes,
          });
          if (!normalizedBounds.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'open_world',
              code: normalizedBounds.code,
              message: normalizedBounds.message,
              hint: normalizedBounds.hint,
            });
          }
          payloadBytes = normalizedBounds.bytes;
        }

        const opened = store.open({
          workspaceId,
          project: worldProject,
          bytes: payloadBytes,
          envelope,
          bundleVersion,
        });
        if (!opened.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'open_world',
            code: opened.code,
            message: opened.message,
            hint: opened.hint,
          });
        }

        const { record, evictedWorkspaceIds } = opened.value;
        const validation = validateProject(record.currentProject);
        const snapshot = buildReviewSnapshot(record.currentProject, { suppressUnknownPrefixWarnings: true });

        return ctx.okResult({
          workspaceId: record.workspaceId,
          revision: record.currentRevision,
          envelope: record.envelope,
          ...(record.bundleVersion !== undefined ? { bundleVersion: record.bundleVersion } : {}),
          projectId: snapshot.projectId,
          projectName: snapshot.projectName,
          mode: snapshot.mode,
          schemaVersion: validation.schemaVersion,
          bytes: record.bytes,
          summary: {
            projectId: snapshot.projectId,
            projectName: snapshot.projectName,
            mode: snapshot.mode,
            health: snapshot.health,
            healthLabel: snapshot.healthLabel,
            counts: snapshot.counts,
          },
          validation: {
            valid: validation.valid,
            errorCount: validation.errorCount,
            errors: validation.errors,
          },
          limits: { ...store.limits },
          expiresAt: new Date(record.expiresAt).toISOString(),
          ...(evictedWorkspaceIds.length > 0 ? { evictedWorkspaceIds } : {}),
        });
      }),
  );

  // 9. get_world_slice
  server.registerTool(
    'get_world_slice',
    {
      title: 'Get World Slice',
      description:
        'Query a bounded, deterministic slice of an open in-memory workspace by collections, districtIds, zoneIds (with optional 1-hop neighbors), entityIds, dialogueIds, tags, entityRoles, search, and pagination without dumping the entire WorldProject.',
      inputSchema: {
        workspaceId: WORKSPACE_ID_SCHEMA.describe('Open workspace identifier returned by open_world.'),
        collections: z.array(SLICE_COLLECTION_SCHEMA).optional().describe('Collections to include (defaults to all 9 core collections).'),
        includeMeta: z.boolean().optional().describe('Include project metadata summary (default: true).'),
        includeMap: z.boolean().optional().describe('Include map geometry (default: true).'),
        includeSummary: z.boolean().optional().describe('Attach review snapshot summary counts and health.'),
        includeValidation: z.boolean().optional().describe('Attach validateProject result.'),
        includeReadiness: z.boolean().optional().describe('Attach per-target export readiness summary.'),
        districtIds: z.array(z.string().min(1)).optional().describe('Filter spatial scope to these district IDs.'),
        zoneIds: z.array(z.string().min(1)).optional().describe('Filter spatial scope to these zone IDs.'),
        includeNeighborHops: z.union([z.literal(0), z.literal(1)]).optional().describe('Expand spatial scope by 0 or 1 connection hops.'),
        includeConnectedZones: z.boolean().optional().describe('Convenience alias for includeNeighborHops: 1.'),
        entityIds: z.array(z.string().min(1)).optional().describe('Filter entities to specific entity IDs.'),
        dialogueIds: z.array(z.string().min(1)).optional().describe('Filter dialogues to specific dialogue IDs.'),
        tags: z.array(z.string().min(1)).optional().describe('Filter records carrying at least one matching tag.'),
        entityRoles: z.array(ENTITY_ROLE_SCHEMA).optional().describe('Filter entity placements by role.'),
        search: z.string().max(ctx.maxStringArgLength).optional().describe('Case-insensitive substring search.'),
        sortById: z.boolean().optional().describe('Sort included collections lexicographically by ID before pagination.'),
        limit: z.number().int().min(0).max(1000).optional().describe('Max items per collection.'),
        offset: z.number().int().min(0).optional().describe('Zero-based pagination offset per collection.'),
        maxBytes: z.number().int().min(256).max(ctx.maxInputBytes).optional().describe('Optional maximum response payload bytes.'),
      },
      outputSchema: getWorldSliceOutputSchema,
      annotations: ctx.pureReadOnlyAnnotations,
    },
    async ({
      workspaceId,
      collections,
      includeMeta,
      includeMap,
      includeSummary,
      includeValidation,
      includeReadiness,
      districtIds,
      zoneIds,
      includeNeighborHops,
      includeConnectedZones,
      entityIds,
      dialogueIds,
      tags,
      entityRoles,
      search,
      sortById,
      limit,
      offset,
      maxBytes,
    }) =>
      ctx.runToolSafely('get_world_slice', () => {
        const found = store.get(workspaceId);
        if (!found.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'get_world_slice',
            code: found.code,
            message: found.message,
            hint: found.hint,
          });
        }
        const ws = found.value;
        const result = getWorldSlice(ws.currentProject, {
          collections,
          includeMeta,
          includeMap,
          districtIds,
          zoneIds,
          includeNeighborHops,
          includeConnectedZones,
          entityIds,
          dialogueIds,
          tags,
          entityRoles,
          search,
          sortById,
          limit,
          offset,
        });

        const payload: Record<string, unknown> = {
          workspaceId: ws.workspaceId,
          revision: result.revision,
          schemaVersion: result.schemaVersion,
          projectId: result.projectId,
          totalCounts: result.totalCounts,
          totalMatches: result.totalMatches,
          truncated: result.truncated,
          ...(result.nextOffset !== undefined ? { nextOffset: result.nextOffset } : {}),
          slice: result.slice,
        };

        if (includeSummary) {
          const snapshot = buildReviewSnapshot(ws.currentProject, { suppressUnknownPrefixWarnings: true });
          payload.summary = {
            projectId: snapshot.projectId,
            projectName: snapshot.projectName,
            mode: snapshot.mode,
            health: snapshot.health,
            healthLabel: snapshot.healthLabel,
            counts: snapshot.counts,
          };
        }
        if (includeValidation) {
          payload.validation = validateProject(ws.currentProject);
        }
        if (includeReadiness) {
          const inspected = ctx.inspectWorldProject(ws.currentProject);
          payload.readiness = inspected.readiness;
        }

        if (maxBytes !== undefined) {
          const sliceBounds = ctx.checkJsonPayloadBounds(payload, 'slice', { maxBytes });
          if (!sliceBounds.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'get_world_slice',
              code: 'SLICE_LIMIT_EXCEEDED',
              message: `Requested slice exceeds maxBytes (${maxBytes}).`,
              hint: 'Narrow collections, zoneIds/districtIds, or reduce limit and retry.',
            });
          }
        }

        return ctx.okResult(payload);
      }),
  );

  // 10. apply_world_operations
  server.registerTool(
    'apply_world_operations',
    {
      title: 'Apply World Operations',
      description:
        'Apply an atomic batch of pure @world-forge/schema WorldOperations to an open workspace with optimistic concurrency (expectedRevision), bounded revision history, dryRun preview, and automatic rollback on invalid batches.',
      inputSchema: {
        workspaceId: WORKSPACE_ID_SCHEMA.describe('Open workspace identifier returned by open_world.'),
        expectedRevision: z
          .string()
          .min(1)
          .max(128)
          .describe('Expected current SHA-256 revision token (sha256:...) for optimistic concurrency.'),
        operations: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .describe('Ordered batch of pure WorldOperation objects to apply atomically.'),
        allowInvalid: z
          .boolean()
          .optional()
          .describe('Allow committing draft states with open schema validation errors (default: false).'),
        stampSchemaVersion: z
          .boolean()
          .optional()
          .describe('Stamp current SCHEMA_VERSION onto the updated project (default: false).'),
        dryRun: z
          .boolean()
          .optional()
          .describe('Evaluate operations and return diff + validation without mutating the workspace (default: false).'),
      },
      outputSchema: applyWorldOperationsOutputSchema,
      annotations: ctx.mutateAnnotations,
    },
    async ({ workspaceId, expectedRevision, operations, allowInvalid, stampSchemaVersion, dryRun }) =>
      ctx.runToolSafely('apply_world_operations', () => {
        if (operations.length > store.limits.maxOpsPerBatch) {
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code: 'OPS_LIMIT_EXCEEDED',
            message: `Operation batch size (${operations.length}) exceeds limit (${store.limits.maxOpsPerBatch}).`,
            hint: `Split the batch into <= ${store.limits.maxOpsPerBatch} operations per call.`,
          });
        }

        const opsBounds = ctx.checkJsonPayloadBounds(operations, 'operations', {
          maxBytes: store.limits.maxWorkspaceBytes,
        });
        if (!opsBounds.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code: opsBounds.code,
            message: opsBounds.message,
            hint: opsBounds.hint,
          });
        }

        const found = store.get(workspaceId);
        if (!found.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code: found.code,
            message: found.message,
            hint: found.hint,
          });
        }
        const ws = found.value;

        if (expectedRevision !== ws.currentRevision) {
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code: 'REVISION_CONFLICT',
            message: `Revision mismatch: expected ${expectedRevision}, but project is at ${ws.currentRevision}.`,
            hint: 'Re-read the latest revision via get_world_slice and retry with the updated expectedRevision.',
            expectedRevision,
            actualRevision: ws.currentRevision,
          });
        }

        const typedOperations: WorldOperation[] = [];
        for (let i = 0; i < operations.length; i += 1) {
          const op = operations[i];
          if (!isWorldOperation(op)) {
            const opType = isPlainRecord(op) && typeof op.type === 'string' ? op.type : undefined;
            return ctx.errorResult({
              ok: false,
              tool: 'apply_world_operations',
              code: 'INVALID_OPERATION',
              message: opType
                ? `Unsupported operation type "${opType}".`
                : 'Operation must be an object with a string "type".',
              hint: 'Fix the failing operation at opIndex and retry. Workspace state was left unchanged.',
              opIndex: i,
              ...(opType !== undefined ? { opType } : {}),
            });
          }
          typedOperations.push(op);
        }

        const applied = applyWorldOperations(
          ws.currentProject,
          typedOperations,
          {
            expectedRevision,
            allowInvalid,
            stampSchemaVersion,
          },
        );

        if (!applied.ok) {
          const code = applied.code === 'REVISION_MISMATCH' ? 'REVISION_CONFLICT' : applied.code;
          const hint =
            applied.code === 'REVISION_MISMATCH'
              ? 'Re-read the latest revision via get_world_slice and retry with the updated expectedRevision.'
              : applied.code === 'VALIDATION_FAILED'
                ? 'Fix the reported validation errors in the operation batch (or pass allowInvalid: true for draft edits). Workspace state was rolled back.'
                : 'Fix the failing operation at opIndex and retry. Workspace state was left unchanged.';
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code,
            message: applied.message,
            hint,
            ...(applied.opIndex !== undefined ? { opIndex: applied.opIndex } : {}),
            ...(applied.opType !== undefined ? { opType: applied.opType } : {}),
            ...(applied.path !== undefined ? { path: applied.path } : {}),
            ...(applied.expectedRevision !== undefined ? { expectedRevision: applied.expectedRevision } : {}),
            ...(applied.actualRevision !== undefined ? { actualRevision: applied.actualRevision } : {}),
            ...(applied.validation !== undefined ? { validation: applied.validation } : {}),
          });
        }

        const postBounds = ctx.checkJsonPayloadBounds(applied.project, 'workspace', {
          maxBytes: store.limits.maxWorkspaceBytes,
        });
        if (!postBounds.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'apply_world_operations',
            code: postBounds.code,
            message: postBounds.message,
            hint: 'Reduce payload size added by the operation batch. Workspace state was rolled back.',
          });
        }

        let historyDepth = ws.history.length;
        if (!dryRun) {
          const committed = store.commitRevision(
            workspaceId,
            applied.project,
            applied.afterRevision,
            postBounds.bytes,
          );
          if (!committed.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'apply_world_operations',
              code: committed.code,
              message: committed.message,
              hint: committed.hint,
            });
          }
          historyDepth = committed.value.history.length;
        }

        return ctx.okResult({
          workspaceId,
          dryRun: Boolean(dryRun),
          beforeRevision: applied.beforeRevision,
          revision: applied.afterRevision,
          appliedCount: applied.appliedCount,
          historyDepth,
          diff: applied.diff,
          validation: applied.validation,
        });
      }),
  );

  // 11. diff_workspace
  server.registerTool(
    'diff_workspace',
    {
      title: 'Diff Workspace',
      description:
        'Compute a pure in-memory structural diff of an open workspace against its initial open baseline, a prior retained revision, another open workspace, or an inline WorldProject/ProjectBundle.',
      inputSchema: {
        workspaceId: WORKSPACE_ID_SCHEMA.describe('Target open workspace identifier (the "after" snapshot).'),
        against: z
          .enum(['initial', 'revision', 'workspace', 'project'])
          .optional()
          .describe('Baseline selector (default: initial, or inferred from againstRevision/againstWorkspaceId/againstProject).'),
        againstRevision: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe('Prior retained SHA-256 revision token in this workspace history ring.'),
        againstWorkspaceId: WORKSPACE_ID_SCHEMA
          .optional()
          .describe('Another open workspace identifier to compare against.'),
        againstProject: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Inline WorldProject or v1 .wfproject.json ProjectBundle baseline to compare against.'),
      },
      outputSchema: diffWorkspaceOutputSchema,
      annotations: ctx.pureReadOnlyAnnotations,
    },
    async ({ workspaceId, against, againstRevision, againstWorkspaceId, againstProject }) =>
      ctx.runToolSafely('diff_workspace', () => {
        const found = store.get(workspaceId);
        if (!found.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'diff_workspace',
            code: found.code,
            message: found.message,
            hint: found.hint,
          });
        }
        const ws = found.value;

        const explicitBaselines = [
          againstRevision !== undefined ? 'revision' : null,
          againstWorkspaceId !== undefined ? 'workspace' : null,
          againstProject !== undefined ? 'project' : null,
        ].filter((v): v is 'revision' | 'workspace' | 'project' => v !== null);

        if (explicitBaselines.length > 1) {
          return ctx.errorResult({
            ok: false,
            tool: 'diff_workspace',
            code: 'INVALID_INPUT',
            message: 'Specify at most one of againstRevision, againstWorkspaceId, or againstProject.',
            hint: 'Choose a single baseline source and retry diff_workspace.',
          });
        }

        const resolvedMode = against ?? explicitBaselines[0] ?? 'initial';
        let baselineProject: WorldProject;
        let baselineLabel: string;

        if (resolvedMode === 'revision') {
          if (!againstRevision) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: 'INVALID_INPUT',
              message: 'againstRevision is required when against="revision".',
              hint: 'Provide a revision token previously returned by open_world or apply_world_operations.',
            });
          }
          const revProject = store.findRevision(workspaceId, againstRevision);
          if (!revProject) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: 'REVISION_NOT_FOUND',
              message: `Revision "${againstRevision}" is not retained in workspace "${workspaceId}".`,
              hint: 'Use a revision still inside the bounded history ring or diff against "initial".',
              retainedRevisions: ws.history.map((h) => h.revision),
            });
          }
          baselineProject = revProject;
          baselineLabel = `revision:${againstRevision}`;
        } else if (resolvedMode === 'workspace') {
          if (!againstWorkspaceId) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: 'INVALID_INPUT',
              message: 'againstWorkspaceId is required when against="workspace".',
              hint: 'Provide another active workspaceId opened via open_world.',
            });
          }
          const other = store.get(againstWorkspaceId);
          if (!other.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: other.code,
              message: other.message,
              hint: other.hint,
            });
          }
          baselineProject = other.value.currentProject;
          baselineLabel = `workspace:${againstWorkspaceId}`;
        } else if (resolvedMode === 'project') {
          if (!againstProject) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: 'INVALID_INPUT',
              message: 'againstProject is required when against="project".',
              hint: 'Pass an inline WorldProject or v1 .wfproject.json ProjectBundle in againstProject.',
            });
          }
          const bounds = ctx.checkJsonPayloadBounds(againstProject, 'againstProject', {
            maxBytes: store.limits.maxWorkspaceBytes,
          });
          if (!bounds.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code: bounds.code,
              message: bounds.message,
              hint: bounds.hint,
            });
          }
          const unwrapped = unwrapWorldProjectEnvelope(againstProject, {
            normalize: false,
            maxBundleVersion: ctx.supportedProjectBundleVersion,
          });
          if (!unwrapped.ok) {
            return ctx.errorResult({
              ok: false,
              tool: 'diff_workspace',
              code:
                unwrapped.code === 'UNSUPPORTED_BUNDLE_VERSION' || unwrapped.code === 'INVALID_PROJECT'
                  ? 'UNSUPPORTED_ENVELOPE'
                  : unwrapped.code,
              envelope: unwrapped.envelope,
              message: unwrapped.message,
              hint: unwrapped.hint,
            });
          }
          baselineProject = unwrapped.project;
          baselineLabel = 'project';
        } else {
          baselineProject = ws.baseProject;
          baselineLabel = 'initial';
        }

        const diff = diffWorldProjects(baselineProject, ws.currentProject);
        return ctx.okResult({
          workspaceId: ws.workspaceId,
          baseline: baselineLabel,
          beforeRevision: diff.beforeRevision,
          afterRevision: diff.afterRevision,
          identical: diff.identical,
          diff,
        });
      }),
  );

  // 12. export_workspace
  server.registerTool(
    'export_workspace',
    {
      title: 'Export Workspace',
      description:
        'Compile an open workspace in-memory to ai-rpg, godot, or unreal, store a bounded in-memory export receipt (enforcing maxRetainedExportBytes), and return receipt/summary/files/full output without touching disk.',
      inputSchema: {
        workspaceId: WORKSPACE_ID_SCHEMA.describe('Open workspace identifier returned by open_world.'),
        target: z.enum(['ai-rpg', 'godot', 'unreal']).describe('Target engine exporter lane.'),
        responseMode: z
          .enum(WORKSPACE_EXPORT_RESPONSE_MODES)
          .optional()
          .describe('Response payload mode: receipt (default, compact handle + manifest), summary, files, or full.'),
        paths: z
          .array(z.string().min(1).max(256))
          .optional()
          .describe('Optional subset of virtual file paths to include when responseMode is "files" or "full".'),
        options: ctx.exportOptionsSchema
          .optional()
          .describe('Target-specific exporter configuration (including semanticPolicy for ai-rpg).'),
        compact: z
          .boolean()
          .optional()
          .describe('Emit compact single-line JSON in the text content block (default: false).'),
      },
      outputSchema: exportWorkspaceOutputSchema,
      annotations: ctx.mutateAnnotations,
    },
    async ({ workspaceId, target, responseMode, paths, options, compact }) =>
      ctx.runToolSafely('export_workspace', () => {
        const found = store.get(workspaceId);
        if (!found.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'export_workspace',
            code: found.code,
            message: found.message,
            hint: found.hint,
          });
        }
        const ws = found.value;

        const compiled = ctx.compileWorldExport(
          ws.currentProject,
          target,
          options as Record<string, unknown> | undefined,
        );
        if (!compiled.ok) {
          return ctx.errorResult({
            ok: false,
            success: false,
            tool: 'export_workspace',
            code: compiled.code,
            message: compiled.message,
            hint: compiled.hint,
            workspaceId: ws.workspaceId,
            revision: ws.currentRevision,
            target,
            ...(compiled.extra ?? {}),
          });
        }

        const art = compiled.data;
        const mode: WorkspaceExportResponseMode = responseMode ?? 'receipt';
        let selectedFiles: Record<string, string> | undefined;
        if (mode === 'files' || mode === 'full') {
          if (paths !== undefined) {
            const missing = paths.filter((p) => !Object.hasOwn(art.files, p));
            if (missing.length > 0) {
              return ctx.errorResult({
                ok: false,
                tool: 'export_workspace',
                code: 'PATH_NOT_FOUND',
                message: `Requested export file path(s) not found: ${missing.join(', ')}.`,
                hint: `Available paths: ${art.fileNames.join(', ')}.`,
                availablePaths: art.fileNames,
              });
            }
            selectedFiles = {};
            for (const p of paths) {
              Object.defineProperty(selectedFiles, p, {
                value: art.files[p],
                enumerable: true,
                writable: true,
                configurable: true,
              });
            }
          } else {
            selectedFiles = art.files;
          }
        }

        const stored = store.storeExport({
          workspaceId: ws.workspaceId,
          revision: ws.currentRevision,
          target,
          formatVersion: art.formatVersion,
          contentHash: art.contentHash,
          fileNames: art.fileNames,
          fileManifest: art.fileManifest,
          totalBytes: art.totalBytes,
          artifactSummary: art.artifactSummary,
          warnings: art.warnings,
          files: art.files,
        });
        if (!stored.ok) {
          return ctx.errorResult({
            ok: false,
            tool: 'export_workspace',
            code: stored.code,
            message: stored.message,
            hint: stored.hint,
            workspaceId: ws.workspaceId,
            revision: ws.currentRevision,
            target,
          });
        }

        const receipt = stored.value;
        const payload: Record<string, unknown> = {
          exportId: receipt.exportId,
          workspaceId: receipt.workspaceId,
          revision: receipt.revision,
          target: receipt.target,
          responseMode: mode,
          formatVersion: receipt.formatVersion,
          contentHash: receipt.contentHash,
          fileNames: receipt.fileNames,
          fileManifest: receipt.fileManifest,
          totalBytes: receipt.totalBytes,
          artifactSummary: receipt.artifactSummary,
          warnings: receipt.warnings,
          diagnostics: art.diagnostics,
          ...(selectedFiles !== undefined ? { files: selectedFiles } : {}),
          ...(mode === 'full'
            ? {
                pack: art.pack,
                ...(art.manifest !== undefined ? { manifest: art.manifest } : {}),
                ...(art.packMeta !== undefined ? { packMeta: art.packMeta } : {}),
                ...(art.debug !== undefined ? { debug: art.debug } : {}),
              }
            : {}),
        };

        return ctx.okResult(payload, compact ? { pretty: false } : undefined);
      }),
  );

  // 13. close_workspace
  server.registerTool(
    'close_workspace',
    {
      title: 'Close Workspace',
      description:
        'Evict an open workspace from memory and immediately free its revision history and retained export artifacts (idempotent if already closed or expired).',
      inputSchema: {
        workspaceId: WORKSPACE_ID_SCHEMA.describe('Workspace identifier to close and evict from memory.'),
      },
      outputSchema: closeWorkspaceOutputSchema,
      annotations: ctx.destructiveAnnotations,
    },
    async ({ workspaceId }) =>
      ctx.runToolSafely('close_workspace', () => {
        const closed = store.close(workspaceId);
        return ctx.okResult({
          ok: true as const,
          ...closed,
        });
      }),
  );
}
