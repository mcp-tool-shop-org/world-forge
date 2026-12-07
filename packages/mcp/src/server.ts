// server.ts — Pure in-memory M8ven-compliant MCP stdio server for World Forge

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  advisoryValidation,
  AUTHORING_MODES,
  buildReviewSnapshot,
  isValidGenre,
  presentationAdvisories,
  SCHEMA_VERSION,
  stampProjectSchemaVersion,
  VALID_GENRES,
  validateProject,
  type WorldProject,
} from '@world-forge/schema';
import {
  checkAiRpgExportReadiness,
  exportToEngine,
  type ExportResult,
} from '@world-forge/export-ai-rpg';
import {
  buildProjectGodot,
  exportToGodot,
  GODOT_PACK_FORMAT_VERSION,
  PLAYER_MOVE_SCRIPT,
  WORLD_RUNTIME_SCRIPT,
  type GodotExportResult,
} from '@world-forge/export-godot';
import {
  exportToUnreal,
  isMigrationError,
  migrateUnrealPack,
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealContentPack,
  type UnrealExportResult,
} from '@world-forge/export-unreal';
import { diffPacks, formatDiff } from '@world-forge/export-unreal/diff';
import {
  createStarterWorld,
  STARTER_MODE_INPUTS,
  type StarterModeInput,
} from './starter-world.js';

export const MCP_SERVER_NAME = '@world-forge/mcp';
export const MCP_SERVER_VERSION = SCHEMA_VERSION;

/**
 * Every tool on `@world-forge/mcp` is strictly pure and in-memory:
 * zero filesystem writes, zero shell execution, zero network access.
 */
export const PURE_READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

export const WORLD_FORGE_MCP_TOOLS = [
  'validate_world',
  'inspect_world',
  'list_export_targets',
  'export_world',
  'migrate_unreal_pack',
  'diff_unreal_packs',
  'create_starter_world',
] as const;

export type WorldForgeMcpToolName = (typeof WORLD_FORGE_MCP_TOOLS)[number];

export interface ExportTargetDescriptor {
  id: 'ai-rpg' | 'godot' | 'unreal';
  name: string;
  packageName: string;
  packageVersion: string;
  formatVersion: string;
  summary: string;
  capabilities: string[];
  artifacts: string[];
}

function jsonText(payload: unknown): string {
  return JSON.stringify(payload, null, 2);
}

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: jsonText(payload) }],
  };
}

function errorResult(payload: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: jsonText(payload) }],
  };
}

function sanitizeVirtualFilename(raw: string, fallback: string, used: Set<string>): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^\.+/, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || fallback;
  let candidate = cleaned;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${cleaned}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

export function buildAiRpgFileMap(result: ExportResult): Record<string, string> {
  return {
    'content-pack.json': jsonText(result.contentPack),
    'manifest.json': jsonText(result.manifest),
    'pack-meta.json': jsonText(result.packMeta),
    'fidelity.json': jsonText(result.fidelity),
  };
}

export function buildGodotFileMap(projectName: string, result: GodotExportResult): Record<string, string> {
  const files: Record<string, string> = {};
  const hasWorldTscn = result.contentPack.worldSceneTscn.length > 0;
  files['project.godot'] = buildProjectGodot({
    name: projectName || result.contentPack.meta.name || 'World Forge',
    ...(hasWorldTscn ? { mainScene: 'res://world.tscn' } : {}),
  });
  if (hasWorldTscn) {
    files['world.tscn'] = result.contentPack.worldSceneTscn;
  }
  files['scripts/player.gd'] = PLAYER_MOVE_SCRIPT;
  files['scripts/world_runtime.gd'] = WORLD_RUNTIME_SCRIPT;
  for (const [resPath, body] of Object.entries(result.contentPack.files)) {
    const relPath = resPath.replace(/^res:\/\//, '');
    files[relPath] = body;
  }
  files['pack.json'] = jsonText(result.contentPack);
  files['fidelity.json'] = jsonText(result.fidelity);
  return files;
}

export function buildUnrealFileMap(result: UnrealExportResult): Record<string, string> {
  const pack = result.contentPack;
  const files: Record<string, string> = {
    'pack.json': jsonText(pack.Meta),
    'world-partition.json': jsonText(pack.WorldPartition),
    'connections.json': jsonText(pack.Connections),
    'actors/manifest.json': jsonText(pack.Actors),
    'actors/parallax-manifest.json': jsonText(pack.Parallax),
    'actors/transitions.json': jsonText(pack.Transitions),
    'actors/spawns.json': jsonText(pack.Spawns ?? []),
    'strata/manifest.json': jsonText(pack.Strata),
    'tiles/manifest.json': jsonText(pack.Tiles),
    'props/manifest.json': jsonText(pack.Props),
    'hazards/manifest.json': jsonText(pack.Hazards),
    'fidelity.json': jsonText(result.fidelity),
  };

  const usedZones = new Set<string>();
  for (const zone of pack.Zones) {
    const stem = sanitizeVirtualFilename(zone.Id, 'zone', usedZones);
    files[`zones/${stem}.json`] = jsonText(zone);
  }
  const usedDistricts = new Set<string>();
  for (const district of pack.Districts) {
    const stem = sanitizeVirtualFilename(district.Id, 'district', usedDistricts);
    files[`districts/${stem}.json`] = jsonText(district);
  }
  return files;
}

function collectStringIds(arr: unknown, key: string): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const value = (item as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.length > 0) {
        out.push(value);
      }
    }
  }
  return out;
}

function collectConnectionIds(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const from = typeof rec.fromZoneId === 'string' ? rec.fromZoneId : '?';
      const to = typeof rec.toZoneId === 'string' ? rec.toZoneId : '?';
      const kind = typeof rec.kind === 'string' && rec.kind.length > 0 ? rec.kind : 'passage';
      out.push(`${from}->${to}:${kind}`);
    }
  }
  return out;
}

export function listExportTargets(): {
  schemaVersion: string;
  authoringModes: readonly string[];
  targets: ExportTargetDescriptor[];
} {
  return {
    schemaVersion: SCHEMA_VERSION,
    authoringModes: AUTHORING_MODES,
    targets: [
      {
        id: 'ai-rpg',
        name: 'AI RPG Engine 4.x',
        packageName: '@world-forge/export-ai-rpg',
        packageVersion: SCHEMA_VERSION,
        formatVersion: '>=4.0.0 <5.0.0',
        summary: 'Compiles a WorldProject into an ai-rpg-engine 4.x ContentPack, GameManifest, and PackMetadata with deterministic SHA-256 contentHash.',
        capabilities: [
          'zones',
          'districts',
          'entities',
          'items',
          'dialogues',
          'encounters',
          'factions',
          'hotspots',
          'builds',
          'progression-trees',
          'fidelity-report',
          'debug-and-release-profiles',
        ],
        artifacts: ['content-pack.json', 'manifest.json', 'pack-meta.json', 'fidelity.json'],
      },
      {
        id: 'godot',
        name: 'Godot 4',
        packageName: '@world-forge/export-godot',
        packageVersion: SCHEMA_VERSION,
        formatVersion: GODOT_PACK_FORMAT_VERSION,
        summary: 'Compiles a WorldProject into a loadable Godot 4 project file map (project.godot, playable world.tscn, .tres resources, GDScript runtime, and pack.json).',
        capabilities: [
          'project-godot',
          'playable-world-tscn',
          'stage-join-graph',
          'tile-layers',
          'props',
          'town-economy-and-structures',
          'vertical-strata',
          'typed-hazards',
          'zone-entry-gates',
          'presentation-advisories',
          'fidelity-report',
        ],
        artifacts: ['project.godot', 'world.tscn', 'scripts/player.gd', 'scripts/world_runtime.gd', 'world_data/*.tres', 'pack.json', 'fidelity.json'],
      },
      {
        id: 'unreal',
        name: 'Unreal Engine 5 (2.5D)',
        packageName: '@world-forge/export-unreal',
        packageVersion: SCHEMA_VERSION,
        formatVersion: UNREAL_PACK_FORMAT_VERSION,
        summary: 'Compiles a WorldProject into a 2.5D-aware Unreal Engine 5 Z-up centimeter JSON pack with DataAssets, HISM instancing hints, World Partition hints, and migrations.',
        capabilities: [
          'z-up-cm-coordinates',
          'zone-and-district-data-assets',
          'actor-and-spawn-manifests',
          'parallax-layers',
          'world-partition-hints',
          'level-streaming-hints',
          'hism-instancing-hints',
          'vertical-strata',
          'typed-hazards',
          'pack-migrations-1.0-to-1.4',
          'in-memory-pack-diff',
          'fidelity-report',
        ],
        artifacts: [
          'pack.json',
          'zones/*.json',
          'districts/*.json',
          'actors/manifest.json',
          'actors/spawns.json',
          'actors/parallax-manifest.json',
          'actors/transitions.json',
          'world-partition.json',
          'connections.json',
          'strata/manifest.json',
          'tiles/manifest.json',
          'props/manifest.json',
          'hazards/manifest.json',
          'fidelity.json',
        ],
      },
    ],
  };
}

export function inspectWorldProject(rawProject: Record<string, unknown>) {
  const project = rawProject as unknown as WorldProject;
  const snapshot = buildReviewSnapshot(project, { suppressUnknownPrefixWarnings: true });
  const aiRpgReadiness = checkAiRpgExportReadiness(project);
  const declaredSchemaVersion =
    typeof rawProject.schemaVersion === 'string' && rawProject.schemaVersion.trim().length > 0
      ? rawProject.schemaVersion.trim()
      : snapshot.schemaVersion;

  const ids = {
    zones: collectStringIds(rawProject.zones, 'id'),
    districts: collectStringIds(rawProject.districts, 'id'),
    regions: snapshot.regions.map((r) => r.id),
    connections: collectConnectionIds(rawProject.connections),
    entities: collectStringIds(rawProject.entityPlacements, 'entityId'),
    items: collectStringIds(rawProject.itemPlacements, 'itemId'),
    encounters: collectStringIds(rawProject.encounterAnchors, 'id'),
    dialogues: collectStringIds(rawProject.dialogues, 'id'),
    landmarks: collectStringIds(rawProject.landmarks, 'id'),
    spawns: collectStringIds(rawProject.spawnPoints, 'id'),
    strata: collectStringIds(rawProject.strata, 'id'),
    hazards: collectStringIds(rawProject.hazardDefinitions, 'id'),
  };

  return {
    schemaVersion: declaredSchemaVersion,
    validatorSchemaVersion: SCHEMA_VERSION,
    projectId: snapshot.projectId,
    projectName: snapshot.projectName,
    version: snapshot.version,
    genre: snapshot.genre,
    mode: snapshot.mode,
    modeLabel: snapshot.modeLabel,
    counts: {
      ...snapshot.counts,
      regions: snapshot.regions.length,
    },
    ids,
    systems: snapshot.systems,
    regions: snapshot.regions,
    encounters: snapshot.encounters,
    connections: snapshot.connections,
    readiness: {
      health: snapshot.health,
      healthLabel: snapshot.healthLabel,
      valid: snapshot.validation.valid,
      errorCount: snapshot.validation.errorCount,
      advisoryCount: snapshot.advisory.suggestionCount,
      dependencyIssues: snapshot.dependencies.totalIssues,
      targets: {
        aiRpg: {
          ready: aiRpgReadiness.ready,
          validationErrorCount: aiRpgReadiness.validationErrors.length,
          encounterBlockerCount: aiRpgReadiness.encounterBlockers.length,
          speakerBlockerCount: aiRpgReadiness.speakerBlockers.length,
          encounterAdjustmentCount: aiRpgReadiness.encounterAdjustments.length,
        },
        godot: {
          ready: snapshot.validation.valid,
          validationErrorCount: snapshot.validation.errorCount,
        },
        unreal: {
          ready: snapshot.validation.valid,
          validationErrorCount: snapshot.validation.errorCount,
        },
      },
    },
  };
}

/**
 * Create a configured World Forge MCP server instance with all 7 pure in-memory tools.
 */
export function createWorldForgeMcpServer(): McpServer {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });

  // 1. validate_world
  server.registerTool(
    'validate_world',
    {
      title: 'Validate World',
      description:
        'Validate a WorldProject JSON object in-memory using @world-forge/schema and return structured errors, advisory/presentation warnings, and a health summary.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject JSON object to validate.'),
        normalize: z
          .boolean()
          .optional()
          .describe('When true, backfill omitted post-v4.0 required arrays and stamp schemaVersion before validating (default: false).'),
        includeAdvisories: z
          .boolean()
          .optional()
          .describe('Include advisory validation and presentation advisories in warnings (default: true).'),
        verbose: z
          .boolean()
          .optional()
          .describe('Include verbose path:message diagnostic lines from validateProject (default: false).'),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, normalize, includeAdvisories, verbose }) => {
      const target = normalize
        ? stampProjectSchemaVersion(project as unknown as WorldProject)
        : (project as unknown as WorldProject);

      const validation = validateProject(target, { verbose: verbose ?? false });
      const snapshot = buildReviewSnapshot(target, { suppressUnknownPrefixWarnings: true });

      const warnings: Array<{ path: string; message: string; source: 'advisory' | 'presentation' }> = [];
      if (includeAdvisories !== false) {
        const advisory = advisoryValidation(target);
        for (const item of advisory.items) {
          warnings.push({ path: item.path, message: item.message, source: 'advisory' });
        }
        if (target.presentation !== undefined) {
          for (const msg of presentationAdvisories(target)) {
            warnings.push({ path: 'presentation', message: msg, source: 'presentation' });
          }
        }
      }

      return okResult({
        valid: validation.valid,
        schemaVersion: validation.schemaVersion,
        errorCount: validation.errorCount,
        warningCount: warnings.length,
        errors: validation.errors,
        warnings,
        ...(validation.diagnostics ? { diagnostics: validation.diagnostics } : {}),
        summary: {
          projectId: snapshot.projectId,
          projectName: snapshot.projectName,
          mode: snapshot.mode,
          health: snapshot.health,
          healthLabel: snapshot.healthLabel,
          dependencyIssues: snapshot.dependencies.totalIssues,
        },
      });
    },
  );

  // 2. inspect_world
  server.registerTool(
    'inspect_world',
    {
      title: 'Inspect World',
      description:
        'Inspect a WorldProject JSON object in-memory and return schemaVersion, authoring mode, counts and IDs across zones/districts/connections/entities/encounters/dialogues/regions, and per-target export readiness.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject JSON object to inspect.'),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project }) => {
      return okResult(inspectWorldProject(project));
    },
  );

  // 3. list_export_targets
  server.registerTool(
    'list_export_targets',
    {
      title: 'List Export Targets',
      description:
        'List supported World Forge export targets (ai-rpg, godot, unreal), their package and pack format versions, capabilities, and emitted artifact shapes.',
      inputSchema: {},
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async () => {
      return okResult(listExportTargets());
    },
  );

  // 4. export_world
  server.registerTool(
    'export_world',
    {
      title: 'Export World',
      description:
        'Compile a WorldProject JSON object purely in-memory to ai-rpg, godot, or unreal and return the generated file map, pack JSON, warnings, and fidelity diagnostics without touching disk.',
      inputSchema: {
        project: z.record(z.string(), z.unknown()).describe('WorldProject JSON object to export.'),
        target: z.enum(['ai-rpg', 'godot', 'unreal']).describe('Target engine exporter lane.'),
        options: z
          .object({
            profile: z.enum(['release', 'debug']).optional().describe('AI RPG export profile (default: release).'),
            emitSchemaVersion: z.boolean().optional().describe('AI RPG: include schemaVersion on ContentPack (default: true).'),
            includeWorldTscn: z.boolean().optional().describe('Godot: emit playable world.tscn text (default: true).'),
            sceneUidPrefix: z.string().optional().describe('Godot: uid prefix for generated scenes (default: wf).'),
            joinGraph: z.boolean().optional().describe('Godot: emit stage join graph instead of pawn scene (default: false).'),
            tileSizeCm: z.number().positive().optional().describe('Unreal: tile size in centimeters (default: 100).'),
            hism: z
              .object({
                enabled: z.boolean().optional(),
                propThreshold: z.number().int().positive().optional(),
                tileThreshold: z.number().int().positive().optional(),
              })
              .optional()
              .describe('Unreal: HISM instancing hint options.'),
          })
          .optional()
          .describe('Optional target-specific exporter configuration.'),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ project, target, options }) => {
      const worldProject = project as unknown as WorldProject;

      if (target === 'ai-rpg') {
        const result = exportToEngine(worldProject, {
          profile: options?.profile,
          emitSchemaVersion: options?.emitSchemaVersion,
        });
        if (!result.success) {
          return errorResult({
            success: false,
            target,
            errors: result.errors,
            ...(result.encounterBlockers ? { encounterBlockers: result.encounterBlockers } : {}),
            ...(result.speakerBlockers ? { speakerBlockers: result.speakerBlockers } : {}),
          });
        }
        const files = buildAiRpgFileMap(result);
        return okResult({
          success: true,
          target,
          formatVersion: result.manifest.engineVersion,
          pack: result.contentPack,
          manifest: result.manifest,
          packMeta: result.packMeta,
          files,
          warnings: result.warnings,
          diagnostics: {
            contentHash: result.manifest.contentHash,
            fileCount: Object.keys(files).length,
            fidelity: result.fidelity,
          },
        });
      }

      if (target === 'godot') {
        const result = exportToGodot(worldProject, {
          includeWorldTscn: options?.includeWorldTscn,
          sceneUidPrefix: options?.sceneUidPrefix,
          joinGraph: options?.joinGraph,
        });
        if (!result.success) {
          return errorResult({
            success: false,
            target,
            errors: result.errors,
          });
        }
        const projectName = typeof project.name === 'string' ? project.name : '';
        const files = buildGodotFileMap(projectName, result);
        return okResult({
          success: true,
          target,
          formatVersion: GODOT_PACK_FORMAT_VERSION,
          pack: result.contentPack,
          files,
          warnings: result.warnings,
          diagnostics: {
            fileCount: Object.keys(files).length,
            hasWorldTscn: result.contentPack.worldSceneTscn.length > 0,
            fidelity: result.fidelity,
          },
        });
      }

      const result = exportToUnreal(worldProject, {
        tileSizeCm: options?.tileSizeCm,
        hism: options?.hism,
      });
      if (!result.success) {
        return errorResult({
          success: false,
          target,
          errors: result.errors,
        });
      }
      const files = buildUnrealFileMap(result);
      return okResult({
        success: true,
        target,
        formatVersion: UNREAL_PACK_FORMAT_VERSION,
        pack: result.contentPack,
        files,
        warnings: result.warnings,
        diagnostics: {
          fileCount: Object.keys(files).length,
          tileSizeCm: result.contentPack.Meta.TileSizeCm,
          fidelity: result.fidelity,
        },
      });
    },
  );

  // 5. migrate_unreal_pack
  server.registerTool(
    'migrate_unreal_pack',
    {
      title: 'Migrate Unreal Pack',
      description:
        `Migrate an UnrealContentPack JSON object forward in-memory (default target ${UNREAL_PACK_FORMAT_VERSION}) via migrateUnrealPack.`,
      inputSchema: {
        pack: z.record(z.string(), z.unknown()).describe('UnrealContentPack JSON object to migrate forward.'),
        targetVersion: z
          .string()
          .optional()
          .describe(`Target Unreal pack FormatVersion semver (default: ${UNREAL_PACK_FORMAT_VERSION}).`),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ pack, targetVersion }) => {
      if (!pack.Meta || typeof pack.Meta !== 'object' || Array.isArray(pack.Meta)) {
        return errorResult({
          ok: false,
          error: {
            code: 'invalid-pack',
            message: 'Unreal pack must contain a Meta object with a valid FormatVersion string.',
          },
        });
      }
      const rawMeta = pack.Meta as Record<string, unknown>;
      const fromVersion = typeof rawMeta.FormatVersion === 'string' ? rawMeta.FormatVersion : '';
      const result = migrateUnrealPack(
        pack as unknown as UnrealContentPack,
        targetVersion ?? UNREAL_PACK_FORMAT_VERSION,
      );
      if (isMigrationError(result)) {
        return errorResult({
          ok: false,
          error: result,
        });
      }
      return okResult({
        ok: true,
        fromVersion,
        toVersion: result.pack.Meta.FormatVersion,
        appliedSteps: result.appliedSteps,
        warnings: result.warnings,
        pack: result.pack,
      });
    },
  );

  // 6. diff_unreal_packs
  server.registerTool(
    'diff_unreal_packs',
    {
      title: 'Diff Unreal Packs',
      description:
        'Compute a structural in-memory diff between two UnrealContentPack JSON objects via diffPacks (zones, districts, actors, parallax, transitions, spawns, format compatibility, signature).',
      inputSchema: {
        prevPack: z.record(z.string(), z.unknown()).describe('Baseline UnrealContentPack JSON object.'),
        nextPack: z.record(z.string(), z.unknown()).describe('Updated UnrealContentPack JSON object.'),
        detailed: z
          .boolean()
          .optional()
          .describe('Include per-ID added/removed/changed lists in the formatted summary (default: true).'),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ prevPack, nextPack, detailed }) => {
      const diff = await diffPacks(
        prevPack as unknown as UnrealContentPack,
        nextPack as unknown as UnrealContentPack,
      );
      if ('error' in diff) {
        return errorResult({
          ok: false,
          error: diff.error,
          ...(diff.hint ? { hint: diff.hint } : {}),
        });
      }
      return okResult({
        ok: true,
        diff,
        formatted: formatDiff(diff, detailed ?? true),
      });
    },
  );

  // 7. create_starter_world
  server.registerTool(
    'create_starter_world',
    {
      title: 'Create Starter World',
      description:
        'Scaffold a schema-valid, three-exporter-ready starter WorldProject JSON object in-memory for a chosen authoring mode (dungeon, overworld/world, space, wilderness, ocean, district, interior).',
      inputSchema: {
        mode: z
          .enum(STARTER_MODE_INPUTS)
          .describe('Authoring scale mode (overworld is accepted as an alias for canonical world mode).'),
        id: z.string().min(1).optional().describe('Custom project ID (default: starter-<mode>).'),
        name: z.string().min(1).optional().describe('Custom project display name.'),
        genre: z
          .string()
          .min(1)
          .optional()
          .describe(`Optional genre override (supported: ${VALID_GENRES.join(', ')}).`),
      },
      annotations: PURE_READ_ONLY_ANNOTATIONS,
    },
    async ({ mode, id, name, genre }) => {
      if (genre !== undefined && !isValidGenre(genre.trim())) {
        return errorResult({
          ok: false,
          error: `Unsupported genre "${genre}". Supported genres: ${VALID_GENRES.join(', ')}.`,
        });
      }
      const project = createStarterWorld({
        mode: mode as StarterModeInput,
        id,
        name,
        genre,
      });
      const validation = validateProject(project);
      return okResult({
        project,
        mode: project.mode,
        requestedMode: mode,
        schemaVersion: SCHEMA_VERSION,
        validation,
      });
    },
  );

  return server;
}
