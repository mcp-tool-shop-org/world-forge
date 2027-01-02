// mcp-server.test.ts — Real-boundary stdio tests for @world-forge/mcp

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SCHEMA_VERSION } from '@world-forge/schema';
import { GODOT_PACK_FORMAT_VERSION } from '@world-forge/export-godot';
import { UNREAL_PACK_FORMAT_VERSION } from '@world-forge/export-unreal';
import {
  buildAiRpgFileMap,
  buildGodotFileMap,
  buildUnrealFileMap,
  checkJsonPayloadBounds,
  isUnrealContentPackCandidate,
  isWorldProjectBoundaryCandidate,
  MAX_COLLECTION_ITEMS,
  MAX_INPUT_BYTES,
  MAX_OBJECT_DEPTH,
  MAX_STRING_ARG_LENGTH,
  MAX_TOTAL_NODES,
  redactSecrets,
  runToolSafely,
  unwrapProjectInput,
} from '../server.js';
import {
  attachStdioLifecycle,
  createStarterWorld,
  createWorldForgeMcpServer,
  DEFAULT_HARD_EXIT_MS,
  isWorldOperation,
  isWorkspaceEnvEnabled,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  parseCliArgs,
  runCli,
  STARTER_MODE_INPUTS,
  WORLD_FORGE_ALL_MCP_TOOLS,
  WORLD_FORGE_MCP_TOOLS,
} from '../index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..', '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const CLI_PATH = resolve(PKG_ROOT, 'dist', 'cli.js');

function parseToolJson<T = Record<string, unknown>>(result: Record<string, unknown>): T {
  const blocks = Array.isArray(result.content) ? result.content : [];
  const textBlock = blocks.find(
    (b): b is { type: 'text'; text: string } =>
      typeof b === 'object' && b !== null && (b as { type?: unknown }).type === 'text',
  );
  if (!textBlock) {
    throw new Error(`Expected text content block, got: ${JSON.stringify(result)}`);
  }
  return JSON.parse(textBlock.text) as T;
}

describe('@world-forge/mcp compiled CLI flags & registry metadata', () => {
  it('compiled dist/cli.js exists with node shebang', () => {
    expect(existsSync(CLI_PATH), `Missing compiled CLI at ${CLI_PATH} — run npm run build first`).toBe(true);
    const firstLine = readFileSync(CLI_PATH, 'utf8').split(/\r?\n/, 1)[0];
    expect(firstLine).toBe('#!/usr/bin/env node');
  });

  it('--version and -v print package name and lockstep version', () => {
    for (const flag of ['--version', '-v']) {
      const stdout = execFileSync(process.execPath, [CLI_PATH, flag], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 15_000,
      });
      expect(stdout.trim()).toBe(`${MCP_SERVER_NAME} ${SCHEMA_VERSION}`);
    }
    // Two real Node subprocesses can exceed Vitest's 5s default with coverage
    // instrumentation; each subprocess still has its own 15s ceiling above.
  }, 35_000);

  it('--help and -h print usage and all 8 tool names', () => {
    for (const flag of ['--help', '-h']) {
      const stdout = execFileSync(process.execPath, [CLI_PATH, flag], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 15_000,
      });
      expect(stdout).toContain('world-forge-mcp');
      expect(stdout.split(/\r?\n/, 1)[0]).toBe(`${MCP_SERVER_NAME} ${SCHEMA_VERSION}`);
      for (const toolName of WORLD_FORGE_MCP_TOOLS) {
        expect(stdout).toContain(toolName);
        const toolLine = stdout.split(/\r?\n/).find((line) => line.startsWith(`  - ${toolName}`));
        expect(toolLine, `Missing tool row for ${toolName}`).toBeDefined();
        expect(toolLine).toMatch(new RegExp(`^  - ${toolName} {2,}\\S`));
      }
    }
    // Keep the Vitest ceiling above both instrumented CLI subprocess budgets.
  }, 35_000);

  it('unknown CLI flag exits 2 with diagnostic on stderr', () => {
    let failed = false;
    try {
      execFileSync(process.execPath, [CLI_PATH, '--not-a-valid-flag'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 15_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      failed = true;
      const e = err as { status?: number; stderr?: string };
      expect(e.status).toBe(2);
      expect(e.stderr).toContain('unknown argument');
    }
    expect(failed).toBe(true);
  });

  it('root server.json stays aligned with packages/mcp/package.json and MCP Registry rules', () => {
    const serverJson = JSON.parse(readFileSync(resolve(REPO_ROOT, 'server.json'), 'utf8')) as {
      $schema: string;
      name: string;
      description: string;
      version: string;
      repository: { url: string; source: string; subfolder?: string };
      packages: Array<{ registryType: string; identifier: string; version: string; transport: { type: string } }>;
    };
    const mcpPkg = JSON.parse(readFileSync(resolve(PKG_ROOT, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
      mcpName: string;
    };

    expect(serverJson.$schema).toContain('server.schema.json');
    expect(serverJson.name).toBe(mcpPkg.mcpName);
    expect(serverJson.version).toBe(SCHEMA_VERSION);
    expect(mcpPkg.version).toBe(SCHEMA_VERSION);
    expect(serverJson.description.length).toBeGreaterThan(0);
    expect(serverJson.description.length).toBeLessThanOrEqual(100);
    expect(serverJson.packages).toHaveLength(1);
    expect(serverJson.packages[0]).toEqual({
      registryType: 'npm',
      identifier: '@world-forge/mcp',
      version: SCHEMA_VERSION,
      transport: { type: 'stdio' },
    });
  });
});

describe('@world-forge/mcp live stdio JSON-RPC client-server round-trips', () => {
  let client: Client;
  let transport: StdioClientTransport;
  const stderrChunks: string[] = [];

  beforeAll(async () => {
    expect(existsSync(CLI_PATH), `Missing compiled CLI at ${CLI_PATH}`).toBe(true);

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_PATH],
      cwd: REPO_ROOT,
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk: Buffer | string) => {
      stderrChunks.push(String(chunk));
    });

    client = new Client(
      { name: 'world-forge-mcp-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    await client.connect(transport);
  }, 20_000);

  afterAll(async () => {
    await client.close();
  });

  it('listTools() returns all 8 tools with explicit boolean annotations on every tool', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([...WORLD_FORGE_MCP_TOOLS].sort());
    expect(tools).toHaveLength(8);

    for (const tool of tools) {
      expect(tool.description, `${tool.name} must have a description`).toBeTruthy();
      expect(tool.annotations, `${tool.name} must expose annotations`).toBeDefined();
      expect(typeof tool.annotations?.readOnlyHint).toBe('boolean');
      expect(typeof tool.annotations?.destructiveHint).toBe('boolean');
      expect(typeof tool.annotations?.idempotentHint).toBe('boolean');
      expect(typeof tool.annotations?.openWorldHint).toBe('boolean');
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
  });

  it('list_export_targets reports ai-rpg, godot, and unreal targets', async () => {
    const res = await client.callTool({ name: 'list_export_targets', arguments: {} });
    expect(res.isError).not.toBe(true);
    const data = parseToolJson<{
      schemaVersion: string;
      targets: Array<{ id: string; packageName: string; formatVersion: string; capabilities: string[] }>;
    }>(res);
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(data.targets.map((t) => t.id)).toEqual(['ai-rpg', 'godot', 'unreal']);
    expect(data.targets.find((t) => t.id === 'godot')?.formatVersion).toBe(GODOT_PACK_FORMAT_VERSION);
    expect(data.targets.find((t) => t.id === 'unreal')?.formatVersion).toBe(UNREAL_PACK_FORMAT_VERSION);
    expect(data.targets.find((t) => t.id === 'unreal')?.capabilities).toContain(
      `pack-migrations-1.0-to-${UNREAL_PACK_FORMAT_VERSION}`,
    );
    expect(data.targets.find((t) => t.id === 'unreal')?.capabilities).not.toContain(
      'pack-migrations-1.0-to-1.4',
    );
    expect(data.targets.find((t) => t.id === 'ai-rpg')?.formatVersion).toBe('>=4.0.0 <5.0.0');
  });

  it('create_starter_world produces schema-valid worlds across all modes including overworld alias', async () => {
    for (const mode of STARTER_MODE_INPUTS) {
      const res = await client.callTool({
        name: 'create_starter_world',
        arguments: {
          mode,
          id: `test-${mode}`,
          name: `Test ${mode} World`,
        },
      });
      expect(res.isError, `create_starter_world(${mode}) failed`).not.toBe(true);
      const data = parseToolJson<{
        mode: string;
        requestedMode: string;
        schemaVersion: string;
        validation: { valid: boolean; errors: unknown[] };
        project: Record<string, unknown>;
      }>(res);

      expect(data.requestedMode).toBe(mode);
      expect(data.mode).toBe(mode === 'overworld' ? 'world' : mode);
      expect(data.schemaVersion).toBe(SCHEMA_VERSION);
      expect(data.validation.valid).toBe(true);
      expect(data.validation.errors).toEqual([]);
      expect(data.project.id).toBe(`test-${mode}`);
      expect(data.project.name).toBe(`Test ${mode} World`);
    }
  });

  it('full round-trip: create_starter_world -> validate_world -> inspect_world -> export_world (all 3) -> migrate_unreal_pack -> diff_unreal_packs', async () => {
    // 1. Scaffold
    const createdRes = await client.callTool({
      name: 'create_starter_world',
      arguments: { mode: 'dungeon', id: 'roundtrip-crypt', name: 'Roundtrip Crypt' },
    });
    expect(createdRes.isError).not.toBe(true);
    const { project } = parseToolJson<{ project: Record<string, unknown> }>(createdRes);

    // 2. Validate
    const validateRes = await client.callTool({
      name: 'validate_world',
      arguments: { project, verbose: true },
    });
    expect(validateRes.isError).not.toBe(true);
    const validated = parseToolJson<{
      valid: boolean;
      errorCount: number;
      schemaVersion: string;
      errors: unknown[];
      warnings: unknown[];
      summary: { projectId: string; mode: string; health: string };
    }>(validateRes);
    expect(validated.valid).toBe(true);
    expect(validated.errorCount).toBe(0);
    expect(validated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(validated.summary.projectId).toBe('roundtrip-crypt');
    expect(validated.summary.mode).toBe('dungeon');

    // 3. Inspect
    const inspectRes = await client.callTool({
      name: 'inspect_world',
      arguments: { project },
    });
    expect(inspectRes.isError).not.toBe(true);
    const inspected = parseToolJson<{
      schemaVersion: string;
      mode: string;
      counts: { zones: number; districts: number; connections: number; entities: number; encounters: number; dialogues: number; regions: number };
      ids: { zones: string[]; districts: string[]; connections: string[]; entities: string[]; encounters: string[]; dialogues: string[]; regions: string[] };
      readiness: { valid: boolean; targets: { aiRpg: { ready: boolean }; godot: { ready: boolean }; unreal: { ready: boolean } } };
    }>(inspectRes);
    expect(inspected.schemaVersion).toBe(SCHEMA_VERSION);
    expect(inspected.mode).toBe('dungeon');
    expect(inspected.counts.zones).toBe(2);
    expect(inspected.counts.districts).toBe(1);
    expect(inspected.counts.connections).toBe(1);
    expect(inspected.counts.entities).toBe(2);
    expect(inspected.counts.encounters).toBe(1);
    expect(inspected.counts.dialogues).toBe(1);
    expect(inspected.counts.regions).toBe(1);
    expect(inspected.ids.zones).toEqual(['zone-vestibule', 'zone-sanctum']);
    expect(inspected.ids.districts).toEqual(['district-crypt']);
    expect(inspected.ids.dialogues).toEqual(['dlg-starter-guide']);
    expect(inspected.readiness.valid).toBe(true);
    expect(inspected.readiness.targets.aiRpg.ready).toBe(true);
    expect(inspected.readiness.targets.godot.ready).toBe(true);
    expect(inspected.readiness.targets.unreal.ready).toBe(true);

    // 4a. Export to ai-rpg
    const aiRpgRes = await client.callTool({
      name: 'export_world',
      arguments: { project, target: 'ai-rpg', options: { profile: 'debug' } },
    });
    expect(aiRpgRes.isError).not.toBe(true);
    const aiRpg = parseToolJson<{
      success: boolean;
      target: string;
      pack: { contentHash: string; schemaVersion: string; _debug?: unknown };
      debug?: unknown;
      files: Record<string, string>;
      diagnostics: { contentHash: string; fileCount: number };
    }>(aiRpgRes);
    expect(aiRpg.success).toBe(true);
    expect(aiRpg.target).toBe('ai-rpg');
    expect(aiRpg.pack.schemaVersion).toBe(SCHEMA_VERSION);
    expect(aiRpg.pack._debug).toBeUndefined();
    expect(aiRpg.debug).toBeDefined();
    expect(aiRpg.diagnostics.contentHash).toMatch(/^sha256-v2:[a-f0-9]{64}$/);
    expect(Object.keys(aiRpg.files).sort()).toEqual([
      'content-pack.json',
      'debug.json',
      'fidelity.json',
      'manifest.json',
      'pack-meta.json',
    ]);

    // 4b. Export to godot
    const godotRes = await client.callTool({
      name: 'export_world',
      arguments: { project, target: 'godot', options: { includeWorldTscn: true } },
    });
    expect(godotRes.isError).not.toBe(true);
    const godot = parseToolJson<{
      success: boolean;
      target: string;
      formatVersion: string;
      pack: { worldSceneTscn: string };
      files: Record<string, string>;
    }>(godotRes);
    expect(godot.success).toBe(true);
    expect(godot.formatVersion).toBe(GODOT_PACK_FORMAT_VERSION);
    expect(godot.pack.worldSceneTscn).toContain('[gd_scene');
    expect(godot.files['project.godot']).toContain('config_version=5');
    expect(godot.files['world.tscn']).toContain('[gd_scene');
    expect(godot.files['scripts/player.gd']).toContain('CharacterBody2D');
    expect(godot.files['pack.json']).toBeTruthy();

    // 4c. Export to unreal
    const unrealRes = await client.callTool({
      name: 'export_world',
      arguments: { project, target: 'unreal', options: { tileSizeCm: 150 } },
    });
    expect(unrealRes.isError).not.toBe(true);
    const unreal = parseToolJson<{
      success: boolean;
      target: string;
      formatVersion: string;
      pack: {
        Meta: { FormatVersion: string; TileSizeCm: number; [k: string]: unknown };
        Zones: Array<{ Id: string; DisplayName: string; [k: string]: unknown }>;
        [k: string]: unknown;
      };
      files: Record<string, string>;
    }>(unrealRes);
    expect(unreal.success).toBe(true);
    expect(unreal.formatVersion).toBe(UNREAL_PACK_FORMAT_VERSION);
    expect(unreal.pack.Meta.TileSizeCm).toBe(150);
    expect(unreal.files['pack.json']).toBeTruthy();
    expect(unreal.files['zones/zone-vestibule.json']).toBeTruthy();
    expect(unreal.files['actors/spawns.json']).toBeTruthy();

    // 5. Migrate an older v1.0.0 Unreal pack forward to 1.4.0
    const legacyPack = structuredClone(unreal.pack);
    legacyPack.Meta.FormatVersion = '1.0.0';
    delete legacyPack.Strata;
    delete legacyPack.Tiles;
    delete legacyPack.Props;
    delete legacyPack.Hazards;
    delete legacyPack.Spawns;

    const migrateRes = await client.callTool({
      name: 'migrate_unreal_pack',
      arguments: { pack: legacyPack },
    });
    expect(migrateRes.isError).not.toBe(true);
    const migrated = parseToolJson<{
      ok: boolean;
      fromVersion: string;
      toVersion: string;
      appliedSteps: Array<{ from: string; to: string }>;
      pack: { Meta: { FormatVersion: string }; Spawns: unknown[]; Strata: unknown };
    }>(migrateRes);
    expect(migrated.ok).toBe(true);
    expect(migrated.fromVersion).toBe('1.0.0');
    expect(migrated.toVersion).toBe(UNREAL_PACK_FORMAT_VERSION);
    expect(migrated.appliedSteps).toEqual([
      { from: '1.0.0', to: '1.1.0' },
      { from: '1.1.0', to: '1.2.0' },
      { from: '1.2.0', to: '1.3.0' },
      { from: '1.3.0', to: '1.4.0' },
    ]);
    expect(migrated.pack.Meta.FormatVersion).toBe('1.4.0');
    expect(Array.isArray(migrated.pack.Spawns)).toBe(true);

    // 6. Diff two Unreal packs in-memory
    const modifiedPack = structuredClone(unreal.pack);
    modifiedPack.Zones[0].DisplayName = 'Renamed Vestibule';
    modifiedPack.Zones.push({
      ...structuredClone(modifiedPack.Zones[0]),
      Id: 'zone-treasury',
      DisplayName: 'Hidden Treasury',
    });

    const diffRes = await client.callTool({
      name: 'diff_unreal_packs',
      arguments: { prevPack: unreal.pack, nextPack: modifiedPack, detailed: true },
    });
    expect(diffRes.isError).not.toBe(true);
    const diffed = parseToolJson<{
      ok: boolean;
      diff: {
        zones: { added: string[]; removed: string[]; changed: string[] };
        formatVersion: { prev: string; next: string; changed: boolean };
      };
      formatted: string;
    }>(diffRes);
    expect(diffed.ok).toBe(true);
    expect(diffed.diff.zones.added).toEqual(['zone-treasury']);
    expect(diffed.diff.zones.changed).toEqual(['zone-vestibule']);
    expect(diffed.diff.zones.removed).toEqual([]);
    expect(diffed.diff.formatVersion.changed).toBe(false);
    expect(diffed.formatted).toContain('+ zone-treasury');
    expect(diffed.formatted).toContain('~ zone-vestibule');
  });

  it('handles invalid inputs gracefully without crashing the stdio server', async () => {
    // Invalid WorldProject on validate_world returns structured valid=false
    const invalidValidate = await client.callTool({
      name: 'validate_world',
      arguments: { project: { id: 'broken', zones: [] } },
    });
    expect(invalidValidate.isError).not.toBe(true);
    const valData = parseToolJson<{ valid: boolean; errorCount: number }>(invalidValidate);
    expect(valData.valid).toBe(false);
    expect(valData.errorCount).toBeGreaterThan(0);

    // Invalid WorldProject on export_world returns isError: true
    for (const target of ['ai-rpg', 'godot', 'unreal'] as const) {
      const badExport = await client.callTool({
        name: 'export_world',
        arguments: { project: { id: 'broken', zones: [] }, target },
      });
      expect(badExport.isError).toBe(true);
      const errData = parseToolJson<{ success: boolean; errors: unknown[] }>(badExport);
      expect(errData.success).toBe(false);
      expect(errData.errors.length).toBeGreaterThan(0);
    }

    // Invalid Unreal pack on migrate_unreal_pack returns isError: true
    const badMigrate = await client.callTool({
      name: 'migrate_unreal_pack',
      arguments: { pack: { Meta: { FormatVersion: '9.0.0' } } },
    });
    expect(badMigrate.isError).toBe(true);

    // Missing Meta on diff_unreal_packs returns isError: true
    const badDiff = await client.callTool({
      name: 'diff_unreal_packs',
      arguments: { prevPack: {}, nextPack: {} },
    });
    expect(badDiff.isError).toBe(true);

    // Unsupported genre on create_starter_world returns isError: true
    const badGenre = await client.callTool({
      name: 'create_starter_world',
      arguments: { mode: 'dungeon', genre: 'not-a-real-genre' },
    });
    expect(badGenre.isError).toBe(true);

    // Server remained completely quiet on stderr throughout
    expect(stderrChunks.join('')).toBe('');
  });
});

describe('@world-forge/mcp in-process coverage & edge cases', () => {
  it('exercises parseCliArgs and runCli across version, help, and unknown flags', async () => {
    expect(parseCliArgs([])).toEqual({ action: 'serve', exitCode: 0 });
    expect(parseCliArgs(['--version']).action).toBe('version');
    expect(parseCliArgs(['-v']).action).toBe('version');
    expect(parseCliArgs(['--help']).action).toBe('help');
    expect(parseCliArgs(['-h']).action).toBe('help');
    expect(parseCliArgs(['--bogus']).exitCode).toBe(2);
    expect(() => createStarterWorld({ mode: 'dungeon', genre: 'invalid-genre' })).toThrow(/Unsupported genre/);

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stdoutChunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write);
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    try {
      expect((await runCli(['--version'])).exitCode).toBe(0);
      expect((await runCli(['--help'])).exitCode).toBe(0);
      expect((await runCli(['--bogus'])).exitCode).toBe(2);

      const [clientT, serverT] = InMemoryTransport.createLinkedPair();
      const started = await runCli([], { transport: serverT, registerSignals: false });
      expect(started.exitCode).toBe(0);
      const cliClient = new Client({ name: 'cli-inmem', version: MCP_SERVER_VERSION }, { capabilities: {} });
      await cliClient.connect(clientT);
      const { tools } = await cliClient.listTools();
      expect(tools).toHaveLength(8);
      await cliClient.close();
      await started.close?.();
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }
    expect(stdoutChunks.join('')).toContain(`${MCP_SERVER_NAME} ${SCHEMA_VERSION}`);
    expect(stdoutChunks.join('')).toContain('world-forge-mcp');
    expect(stderrChunks.join('')).toContain('unknown argument');
  });

  it('exercises all 8 tools in-process via InMemoryTransport including normalize, presentation advisories, and export options', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'in-memory-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(8);

      // list_export_targets
      const targets = parseToolJson<{ targets: Array<{ id: string }> }>(
        await client.callTool({ name: 'list_export_targets', arguments: {} }),
      );
      expect(targets.targets).toHaveLength(3);

      // create_starter_world (overworld alias)
      const created = parseToolJson<{ mode: string; project: Record<string, unknown> }>(
        await client.callTool({
          name: 'create_starter_world',
          arguments: { mode: 'overworld', id: 'mem-overworld', name: 'Memory Overworld', genre: 'fantasy' },
        }),
      );
      expect(created.mode).toBe('world');

      // validate_world with normalize=true on v4.0-shaped JSON omitting newer arrays + presentation block
      const v4Shaped = structuredClone(created.project);
      delete v4Shaped.schemaVersion;
      delete v4Shaped.tilesets;
      delete v4Shaped.craftingStations;
      v4Shaped.presentation = {
        view: 'dimetric-2:1',
        tile: [256, 128],
        span: 3,
        zoneCells: { 'zone-crossing': [0, 0] },
        occupancy: [],
      };
      const normalizedVal = parseToolJson<{ valid: boolean; warnings: Array<{ source: string }> }>(
        await client.callTool({
          name: 'validate_world',
          arguments: { project: v4Shaped, normalize: true, includeAdvisories: true },
        }),
      );
      expect(normalizedVal.valid).toBe(true);
      expect(normalizedVal.warnings.some((w) => w.source === 'presentation')).toBe(true);

      // inspect_world
      const inspected = parseToolJson<{ projectId: string; readiness: { valid: boolean } }>(
        await client.callTool({ name: 'inspect_world', arguments: { project: created.project } }),
      );
      expect(inspected.projectId).toBe('mem-overworld');
      expect(inspected.readiness.valid).toBe(true);

      // export_world to all 3 targets (including Godot includeWorldTscn=false & Unreal custom HISM)
      const aiRpg = parseToolJson<{ success: boolean }>(
        await client.callTool({ name: 'export_world', arguments: { project: created.project, target: 'ai-rpg' } }),
      );
      expect(aiRpg.success).toBe(true);

      const godotNoTscn = parseToolJson<{ success: boolean; files: Record<string, string> }>(
        await client.callTool({
          name: 'export_world',
          arguments: { project: created.project, target: 'godot', options: { includeWorldTscn: false } },
        }),
      );
      expect(godotNoTscn.success).toBe(true);
      expect(godotNoTscn.files['world.tscn']).toBeUndefined();
      expect(godotNoTscn.files['project.godot']).toContain('config_version=5');

      const godotFull = parseToolJson<{ success: boolean; files: Record<string, string> }>(
        await client.callTool({
          name: 'export_world',
          arguments: { project: created.project, target: 'godot', options: { includeWorldTscn: true } },
        }),
      );
      expect(godotFull.success).toBe(true);
      expect(godotFull.files['world.tscn']).toContain('[gd_scene');

      const unreal = parseToolJson<{
        success: boolean;
        pack: { Meta: { FormatVersion: string }; Zones: Array<{ Id: string; DisplayName: string }>; [k: string]: unknown };
      }>(
        await client.callTool({
          name: 'export_world',
          arguments: {
            project: created.project,
            target: 'unreal',
            options: { tileSizeCm: 100, hism: { enabled: true, propThreshold: 2 } },
          },
        }),
      );
      expect(unreal.success).toBe(true);

      // migrate_unreal_pack (1.2.0 -> 1.4.0) + invalid Meta error branch
      const v12Pack = structuredClone(unreal.pack);
      v12Pack.Meta.FormatVersion = '1.2.0';
      const migrated = parseToolJson<{ ok: boolean; appliedSteps: unknown[] }>(
        await client.callTool({ name: 'migrate_unreal_pack', arguments: { pack: v12Pack } }),
      );
      expect(migrated.ok).toBe(true);
      expect(migrated.appliedSteps).toHaveLength(2);

      const missingMeta = await client.callTool({ name: 'migrate_unreal_pack', arguments: { pack: {} } });
      expect(missingMeta.isError).toBe(true);

      const badMajor = await client.callTool({
        name: 'migrate_unreal_pack',
        arguments: { pack: { Meta: { FormatVersion: '9.0.0' } } },
      });
      expect(badMajor.isError).toBe(true);

      // diff_unreal_packs + error branch
      const edited = structuredClone(unreal.pack);
      edited.Zones[0].DisplayName = 'Renamed Crossing';
      const diffed = parseToolJson<{ ok: boolean; diff: { zones: { changed: string[] } } }>(
        await client.callTool({
          name: 'diff_unreal_packs',
          arguments: { prevPack: unreal.pack, nextPack: edited, detailed: false },
        }),
      );
      expect(diffed.ok).toBe(true);
      expect(diffed.diff.zones.changed).toEqual(['zone-crossing']);

      const badDiff = await client.callTool({
        name: 'diff_unreal_packs',
        arguments: { prevPack: {}, nextPack: {} },
      });
      expect(badDiff.isError).toBe(true);

      // Invalid export + invalid genre error branches
      for (const target of ['ai-rpg', 'godot', 'unreal'] as const) {
        const res = await client.callTool({
          name: 'export_world',
          arguments: { project: { id: 'bad', zones: [] }, target },
        });
        expect(res.isError).toBe(true);
      }
      const badGenre = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'space', genre: 'bad-genre' },
      });
      expect(badGenre.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp F-07e9f94c payload bounds guards', () => {
  function buildNested(depth: number): Record<string, unknown> {
    let curr: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < depth; i += 1) {
      curr = { nested: curr };
    }
    return curr;
  }

  it('rejects depth > MAX_OBJECT_DEPTH iteratively without stack overflow (including depth 20000)', () => {
    const deep = buildNested(20_000);
    const res = checkJsonPayloadBounds(deep, 'project');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('INPUT_LIMIT_EXCEEDED');
      expect(res.limit).toBe('maxDepth');
      expect(res.max).toBe(MAX_OBJECT_DEPTH);
    }
  });

  it('rejects oversized byte payloads, arrays, wide objects, total nodes, and circular refs', () => {
    const bigStr = { data: 'x'.repeat(MAX_INPUT_BYTES + 10) };
    const byteRes = checkJsonPayloadBounds(bigStr, 'project');
    expect(byteRes.ok).toBe(false);
    if (!byteRes.ok) {
      expect(byteRes.limit).toBe('maxBytes');
    }

    const hugeArr = { zones: new Array(MAX_COLLECTION_ITEMS + 1).fill(1) };
    const arrRes = checkJsonPayloadBounds(hugeArr, 'project');
    expect(arrRes.ok).toBe(false);
    if (!arrRes.ok) {
      expect(arrRes.limit).toBe('maxCollectionItems');
    }

    const wideObj: Record<string, number> = {};
    for (let i = 0; i <= MAX_COLLECTION_ITEMS; i += 1) {
      wideObj[`k${i}`] = 1;
    }
    const wideRes = checkJsonPayloadBounds(wideObj, 'project');
    expect(wideRes.ok).toBe(false);
    if (!wideRes.ok) {
      expect(wideRes.limit).toBe('maxCollectionItems');
    }

    // 2000 arrays of 60 items => > 100k total nodes while each individual collection is tiny
    const manyNodes = {
      groups: Array.from({ length: 2000 }, () => new Array(60).fill(0)),
    };
    const nodeRes = checkJsonPayloadBounds(manyNodes, 'project');
    expect(nodeRes.ok).toBe(false);
    if (!nodeRes.ok) {
      expect(nodeRes.limit).toBe('maxNodes');
      expect(nodeRes.max).toBe(MAX_TOTAL_NODES);
    }

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const cycleRes = checkJsonPayloadBounds(cyclic, 'project');
    expect(cycleRes.ok).toBe(false);
    if (!cycleRes.ok) {
      expect(cycleRes.limit).toBe('circular');
    }
  });

  it('refuses over-limit payloads with structured INPUT_LIMIT_EXCEEDED across all 5 payload tools', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'bounds-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const deep = buildNested(MAX_OBJECT_DEPTH + 10);
      const halfLimitStr = 'a'.repeat(Math.floor(MAX_INPUT_BYTES / 2) + 1024);

      const cases: Array<{ name: string; args: Record<string, unknown> }> = [
        { name: 'validate_world', args: { project: deep } },
        { name: 'inspect_world', args: { project: deep } },
        { name: 'export_world', args: { project: deep, target: 'ai-rpg' } },
        { name: 'migrate_unreal_pack', args: { pack: deep } },
        { name: 'diff_unreal_packs', args: { prevPack: deep, nextPack: {} } },
        { name: 'diff_unreal_packs', args: { prevPack: {}, nextPack: deep } },
        // Each pack individually fits under MAX_INPUT_BYTES, combined exceeds MAX_INPUT_BYTES
        {
          name: 'diff_unreal_packs',
          args: { prevPack: { pad: halfLimitStr }, nextPack: { pad: halfLimitStr } },
        },
      ];

      for (const tc of cases) {
        const res = await client.callTool({ name: tc.name, arguments: tc.args });
        expect(res.isError, `${tc.name} should refuse over-limit payload`).toBe(true);
        const body = parseToolJson<{ ok: boolean; code: string; message: string; hint: string }>(res);
        expect(body.ok).toBe(false);
        expect(body.code).toBe('INPUT_LIMIT_EXCEEDED');
        expect(body.message.length).toBeGreaterThan(0);
        expect(body.hint.length).toBeGreaterThan(0);
      }

      // Zod .max() caps on string arguments
      const longId = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'dungeon', id: 'i'.repeat(MAX_STRING_ARG_LENGTH + 1) },
      });
      expect(longId.isError).toBe(true);

      const longName = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'dungeon', name: 'n'.repeat(MAX_STRING_ARG_LENGTH + 1) },
      });
      expect(longName.isError).toBe(true);

      const longGenre = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'dungeon', genre: 'g'.repeat(65) },
      });
      expect(longGenre.isError).toBe(true);

      const longTargetVer = await client.callTool({
        name: 'migrate_unreal_pack',
        arguments: { pack: {}, targetVersion: '1.'.repeat(40) },
      });
      expect(longTargetVer.isError).toBe(true);

      const longPrefix = await client.callTool({
        name: 'export_world',
        arguments: {
          project: { id: 'p', zones: [] },
          target: 'godot',
          options: { sceneUidPrefix: 'p'.repeat(65) },
        },
      });
      expect(longPrefix.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp F-ed227e20 ProjectBundle & KitBundle envelope handling', () => {
  it('unwraps v1 .wfproject.json ProjectBundle and rejects kits/bad versions/export packs', () => {
    const project = createStarterWorld({ mode: 'dungeon', id: 'bundle-crypt', name: 'Inner Crypt Name' }) as unknown as Record<string, unknown>;
    const validBundle = {
      bundleVersion: 1,
      exportedAt: '2026-12-25T00:00:00.000Z',
      name: 'Outer Bundle Name',
      description: '',
      version: '1.0.0',
      genre: 'fantasy',
      project,
    };

    const unwrapped = unwrapProjectInput(validBundle);
    expect(unwrapped.ok).toBe(true);
    if (unwrapped.ok) {
      expect(unwrapped.envelope).toBe('project-bundle');
      expect(unwrapped.bundleVersion).toBe(1);
      expect(unwrapped.project.id).toBe('bundle-crypt');
    }

    const rejectedEnvelopes: Array<Record<string, unknown>> = [
      // Real .wfkit.json KitBundle (carries modes/presetRefs alongside project)
      { bundleVersion: 1, name: 'Kit', modes: ['dungeon'], presetRefs: { region: [], encounter: [] }, project },
      // Alternate { bundleVersion, kit } envelope without project
      { bundleVersion: 1, kit: { name: 'Kit' } },
      // Unsupported bundleVersion
      { bundleVersion: 2, name: 'Future', project },
      { bundleVersion: 0, name: 'Zero', project },
      { bundleVersion: '1', name: 'StringVer', project },
      // Non-object project field
      { bundleVersion: 1, name: 'NullProj', project: null },
      { bundleVersion: 1, name: 'ArrProj', project: [] },
      // Unrecognized bundleVersion envelope
      { bundleVersion: 1, somethingElse: true },
      // One-way export packs & Storyboard OS packs (ce7a0bf6)
      { Meta: { FormatVersion: '1.4.0' }, Zones: [] },
      { worldSceneTscn: '[gd_scene]' },
      { contentPack: { zones: [] } },
      { packMeta: {}, manifest: {} },
      {
        format: 'world-forge-pack',
        version: 1,
        schemaVersion: '1.1.0',
        projectId: 'sb-quest-1',
        source: { kind: 'storyboard' },
        zones: [{ zoneId: 'z-start', gridBounds: { x: 0, y: 0, width: 8, height: 8 } }],
        encounters: [],
        gates: [],
        playerStart: { zoneId: 'z-start' },
      },
    ];

    for (const env of rejectedEnvelopes) {
      const res = unwrapProjectInput(env);
      expect(res.ok, `Expected rejection for ${JSON.stringify(Object.keys(env))}`).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('UNSUPPORTED_ENVELOPE');
        expect(res.message.length).toBeGreaterThan(0);
        expect(res.hint.length).toBeGreaterThan(0);
      }
    }
  });

  it('validate_world, inspect_world, and export_world transparently unwrap ProjectBundle and reject KitBundle', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'envelope-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const rawProject = createStarterWorld({ mode: 'dungeon', id: 'bundled-world', name: 'Bundled World' });
      const bundle = {
        bundleVersion: 1,
        exportedAt: '2026-12-25T00:00:00.000Z',
        name: 'Outer Label',
        description: 'Portable bundle',
        version: '1.0.0',
        genre: 'fantasy',
        project: rawProject,
      };

      const val = parseToolJson<{ valid: boolean; envelope: string; bundleVersion: number; summary: { projectId: string } }>(
        await client.callTool({ name: 'validate_world', arguments: { project: bundle, normalize: true } }),
      );
      expect(val.valid).toBe(true);
      expect(val.envelope).toBe('project-bundle');
      expect(val.bundleVersion).toBe(1);
      expect(val.summary.projectId).toBe('bundled-world');

      const insp = parseToolJson<{ envelope: string; bundleVersion: number; projectId: string; counts: { zones: number } }>(
        await client.callTool({ name: 'inspect_world', arguments: { project: bundle } }),
      );
      expect(insp.envelope).toBe('project-bundle');
      expect(insp.bundleVersion).toBe(1);
      expect(insp.projectId).toBe('bundled-world');
      expect(insp.counts.zones).toBe(2);

      const expGodot = parseToolJson<{ success: boolean; envelope: string; bundleVersion: number; files: Record<string, string> }>(
        await client.callTool({ name: 'export_world', arguments: { project: bundle, target: 'godot' } }),
      );
      expect(expGodot.success).toBe(true);
      expect(expGodot.envelope).toBe('project-bundle');
      expect(expGodot.bundleVersion).toBe(1);
      expect(expGodot.files['project.godot']).toContain('Bundled World');

      const kitBundle = {
        bundleVersion: 1,
        name: 'Dungeon Starter Kit',
        modes: ['dungeon'],
        presetRefs: { region: [], encounter: [] },
        project: rawProject,
      };
      const altKitBundle = { bundleVersion: 1, kit: { name: 'Alt Kit' } };
      const storyboardPack = {
        format: 'world-forge-pack',
        version: 1,
        schemaVersion: '1.1.0',
        projectId: 'sb-quest-1',
        source: { kind: 'storyboard' },
        zones: [{ zoneId: 'z-start', gridBounds: { x: 0, y: 0, width: 8, height: 8 } }],
        encounters: [],
        gates: [],
        playerStart: { zoneId: 'z-start' },
      };

      for (const toolName of ['validate_world', 'inspect_world', 'export_world'] as const) {
        for (const bad of [kitBundle, altKitBundle, storyboardPack]) {
          const res = await client.callTool({
            name: toolName,
            arguments: toolName === 'export_world' ? { project: bad, target: 'ai-rpg' } : { project: bad },
          });
          expect(res.isError, `${toolName} must reject unsupported envelope`).toBe(true);
          const body = parseToolJson<{ ok: boolean; code: string; message: string; hint: string }>(res);
          expect(body.ok).toBe(false);
          expect(body.code).toBe('UNSUPPORTED_ENVELOPE');
          expect(body.hint.length).toBeGreaterThan(0);
        }
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp F-dc3fa518 runToolSafely exception boundary', () => {
  it('normalizes thrown Errors, RangeErrors, stack-bearing messages, and non-Errors safely', async () => {
    const normal = await runToolSafely('validate_world', () => {
      throw new Error('boom\n    at secretInternalFunction (C:\\internal\\file.ts:42:9)');
    });
    expect(normal.isError).toBe(true);
    const normalBody = parseToolJson<{ ok: boolean; tool: string; code: string; message: string; hint: string }>(normal);
    expect(normalBody.ok).toBe(false);
    expect(normalBody.tool).toBe('validate_world');
    expect(normalBody.code).toBe('INTERNAL_ERROR');
    expect(normalBody.message).toBe('boom');
    expect(normalBody.message).not.toContain('secretInternalFunction');

    const longErr = await runToolSafely('export_world', () => {
      throw new Error('Z'.repeat(500));
    });
    const longBody = parseToolJson<{ message: string }>(longErr);
    expect(longBody.message.length).toBeLessThanOrEqual(240);

    const rangeErr = await runToolSafely('inspect_world', () => {
      throw new RangeError('Maximum call stack size exceeded');
    });
    const rangeBody = parseToolJson<{ code: string; message: string }>(rangeErr);
    expect(rangeBody.code).toBe('INPUT_LIMIT_EXCEEDED');
    expect(rangeBody.message).not.toContain('stack');

    const nonErr = await runToolSafely('create_starter_world', () => {
      throw { weird: true };
    });
    const nonErrBody = parseToolJson<{ code: string; message: string }>(nonErr);
    expect(nonErrBody.code).toBe('INTERNAL_ERROR');
    expect(nonErrBody.message.length).toBeGreaterThan(0);

    const stackLine = await runToolSafely('diff_unreal_packs', () => {
      throw new Error('    at sneakyFrame (/src/secret.ts:1:1)');
    });
    const stackLineBody = parseToolJson<{ message: string }>(stackLine);
    expect(stackLineBody.message).not.toContain('sneakyFrame');
  });

  it('catches malformed nested payloads and runtime exceptions across MCP tool handlers', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'safety-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const malformedProject: Record<string, unknown> = {
        id: 'malformed',
        name: 'Malformed',
        zones: [null, 42, 'bad'],
        districts: 'not-an-array',
        connections: { broken: true },
        entityPlacements: [null],
        itemPlacements: null,
        dialogues: [null],
        encounterAnchors: 'bad',
        spawnPoints: [undefined],
        presentation: 'invalid',
      };

      // Must return structured result or isError: true JSON, never throw an unhandled RPC error
      const val = await client.callTool({ name: 'validate_world', arguments: { project: malformedProject } });
      const valBody = parseToolJson<Record<string, unknown>>(val);
      expect(typeof valBody).toBe('object');

      const insp = await client.callTool({ name: 'inspect_world', arguments: { project: malformedProject } });
      const inspBody = parseToolJson<Record<string, unknown>>(insp);
      expect(typeof inspBody).toBe('object');

      for (const target of ['ai-rpg', 'godot', 'unreal'] as const) {
        const exp = await client.callTool({
          name: 'export_world',
          arguments: { project: malformedProject, target },
        });
        expect(exp.isError).toBe(true);
        const expBody = parseToolJson<Record<string, unknown>>(exp);
        expect(typeof expBody).toBe('object');
      }

      // Non-enumerable throwing getter bypasses pre-Zod element counting and
      // fires inside the tool handler itself, verifying runToolSafely catches it.
      const meta = {};
      Object.defineProperty(meta, 'FormatVersion', {
        enumerable: false,
        get() {
          throw new Error('simulated runtime crash\n    at internal (secret.ts:1:1)');
        },
      });
      const boomRes = await client.callTool({ name: 'migrate_unreal_pack', arguments: { pack: { Meta: meta } } });
      expect(boomRes.isError).toBe(true);
      const boomBody = parseToolJson<{ ok: boolean; code: string; message: string; hint: string }>(boomRes);
      expect(boomBody.ok).toBe(false);
      expect(boomBody.code).toBe('INTERNAL_ERROR');
      expect(boomBody.message).toBe('simulated runtime crash');
      expect(boomBody.message).not.toContain('secret.ts');
      expect(boomBody.hint.length).toBeGreaterThan(0);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp wave-4 hardening (F-66856d35, F-1fb4e034, F-da4fe8b0, F-3790d4b7)', () => {
  it('F-66856d35: accounts for JSON string escape expansion in checkJsonPayloadBounds and rejects mixed kit+project envelopes', () => {
    const nullExpanded = checkJsonPayloadBounds({ s: '\u0000'.repeat(5_242_880) }, 'project');
    expect(nullExpanded.ok).toBe(false);
    if (!nullExpanded.ok) {
      expect(nullExpanded.limit).toBe('maxBytes');
    }

    const quoteExpanded = checkJsonPayloadBounds({ s: '"'.repeat(10_485_750) }, 'project');
    expect(quoteExpanded.ok).toBe(false);
    if (!quoteExpanded.ok) {
      expect(quoteExpanded.limit).toBe('maxBytes');
    }

    const keyExpanded = checkJsonPayloadBounds({ ['\u0000'.repeat(2_000_000)]: 'x' }, 'project');
    expect(keyExpanded.ok).toBe(false);
    if (!keyExpanded.ok) {
      expect(keyExpanded.limit).toBe('maxBytes');
    }

    const sample = {
      ascii: 'hello world',
      escapes: '"\b\f\n\r\t\\\u0000\u0001\u001f',
      ['key\n"\\\u0007']: 'val',
      utf8: 'é 中 🚀',
      loneHigh: '\ud800',
      loneLow: '\udc00',
    };
    const res = checkJsonPayloadBounds(sample, 'sample');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.bytes).toBe(Buffer.byteLength(JSON.stringify(sample), 'utf8'));
    }

    // Mixed { bundleVersion, kit, project } envelope must be rejected
    const project = createStarterWorld({ mode: 'dungeon', id: 'mixed-test', name: 'Mixed' }) as unknown as Record<string, unknown>;
    const mixed = unwrapProjectInput({ bundleVersion: 1, kit: { name: 'Kit' }, project });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) {
      expect(mixed.code).toBe('UNSUPPORTED_ENVELOPE');
    }

    // Inherited prototype property must not trigger false envelope detection
    const protoObj = Object.create({ bundleVersion: 1, kit: { name: 'Inherited' } }) as Record<string, unknown>;
    protoObj.id = 'plain-proj';
    const unwrappedProto = unwrapProjectInput(protoObj);
    expect(unwrappedProto.ok).toBe(true);
    if (unwrappedProto.ok) {
      expect(unwrappedProto.envelope).toBe('world-project');
    }
  });

  it('F-1fb4e034: buildUnrealFileMap strips trailing dots/spaces, prefixes Windows reserved stems, and dedups case-insensitively on null-proto object', () => {
    const fakeResult = {
      contentPack: {
        Meta: {},
        WorldPartition: {},
        Connections: [],
        Actors: [],
        Parallax: [],
        Transitions: [],
        Spawns: [],
        Strata: [],
        Tiles: [],
        Props: [],
        Hazards: [],
        Zones: [
          { Id: 'zone. ' },
          { Id: 'CON' },
          { Id: 'con.json' },
          { Id: 'COM1' },
          { Id: 'lpt9' },
          { Id: 'ZoneA' },
          { Id: 'zonea' },
          { Id: '__proto__' },
        ],
        Districts: [{ Id: 'NUL' }, { Id: 'nul' }, { Id: 'dist...' }],
      },
      fidelity: {},
    } as unknown as Parameters<typeof buildUnrealFileMap>[0];

    const files = buildUnrealFileMap(fakeResult);
    expect(Object.getPrototypeOf(files)).toBeNull();
    const zoneKeys = Object.keys(files).filter((k) => k.startsWith('zones/'));
    expect(zoneKeys).toEqual([
      'zones/zone.json',
      'zones/_CON.json',
      'zones/_con.json.json',
      'zones/_COM1.json',
      'zones/_lpt9.json',
      'zones/ZoneA.json',
      'zones/zonea-2.json',
      'zones/___proto__.json',
    ]);
    const districtKeys = Object.keys(files).filter((k) => k.startsWith('districts/'));
    expect(districtKeys).toEqual([
      'districts/_NUL.json',
      'districts/_nul-2.json',
      'districts/dist.json',
    ]);
  });

  it('F-da4fe8b0: buildGodotFileMap sanitizes traversal, drive prefixes, reserved names, prototype keys, and fixed output collisions', () => {
    const fakeGodotResult = {
      contentPack: {
        meta: { name: 'Safe World' },
        worldSceneTscn: '[gd_scene format=3]\n',
        files: {
          'res://world_data/zones/zone_a.tres': 'legit',
          'res://../evil.txt': 'escape1',
          'res://world_data/../../outside.tres': 'escape2',
          'res://C:\\Windows\\System32\\cmd.exe': 'winabs',
          'res://CON.tres': 'reserved',
          'res://__proto__': 'proto1',
          'res://constructor/prototype': 'proto2',
          'res://project.godot': 'clobber-project',
          'res://pack.json': 'clobber-pack',
          'res://fidelity.json': 'clobber-fidelity',
          'res://scripts/player.gd': 'clobber-player',
          'res://world_data/ZoneB.tres': 'case1',
          'res://world_data/zoneb.tres': 'case2',
          'res://a\0b/zone. .tres': 'null-and-dot',
        },
      },
      fidelity: { ok: true },
    } as unknown as Parameters<typeof buildGodotFileMap>[1];

    const files = buildGodotFileMap('Safe World', fakeGodotResult);
    expect(Object.getPrototypeOf(files)).toBeNull();
    const keys = Object.keys(files);
    for (const key of keys) {
      expect(key).not.toMatch(/(^|\/)\.\.(\/|$)/);
      expect(key).not.toMatch(/^[a-zA-Z]:/);
      expect(key).not.toContain('\\');
      expect(key).not.toContain('\0');
      expect(key.split('/')).not.toContain('__proto__');
      expect(key.split('/')).not.toContain('constructor');
      expect(key.split('/')).not.toContain('prototype');
    }

    // Legit resource preserved verbatim
    expect(files['world_data/zones/zone_a.tres']).toBe('legit');
    // Traversal / drive / reserved / proto sanitized
    expect(files['evil.txt']).toBe('escape1');
    expect(files['world_data/outside.tres']).toBe('escape2');
    expect(files['Windows/System32/cmd.exe']).toBe('winabs');
    expect(files['_CON.tres']).toBe('reserved');
    expect(files['___proto__']).toBe('proto1');
    expect(files['_constructor/_prototype']).toBe('proto2');
    // Case-insensitive collision disambiguated
    expect(files['world_data/ZoneB.tres']).toBe('case1');
    expect(files['world_data/zoneb-2.tres']).toBe('case2');
    // Fixed outputs preserved, colliding entries disambiguated
    expect(files['project.godot']).toContain('config_version=5');
    expect(files['project-2.godot']).toBe('clobber-project');
    expect(files['pack.json']).toContain('Safe World');
    expect(files['pack-2.json']).toBe('clobber-pack');
    expect(JSON.parse(files['fidelity.json'])).toEqual({ ok: true });
    expect(files['fidelity-2.json']).toBe('clobber-fidelity');
    expect(files['scripts/player.gd']).toContain('CharacterBody2D');
    expect(files['scripts/player-2.gd']).toBe('clobber-player');
  });

  it('F-3790d4b7: enforces strict bounds on sceneUidPrefix, tileSizeCm, hism thresholds, and targetVersion', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'bounds-options-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const project = createStarterWorld({ mode: 'dungeon', id: 'opts-world', name: 'Opts World' });

      // Invalid sceneUidPrefix values
      for (const badPrefix of ['', 'a'.repeat(33), 'wf"quote', 'wf\nnewline', 'wf[bracket]', 'wf space']) {
        const res = await client.callTool({
          name: 'export_world',
          arguments: { project, target: 'godot', options: { sceneUidPrefix: badPrefix } },
        });
        expect(res.isError, `sceneUidPrefix=${JSON.stringify(badPrefix)} should fail`).toBe(true);
      }

      // Valid sceneUidPrefix
      const goodGodot = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'godot', options: { sceneUidPrefix: 'wf_test-1' } },
      });
      expect(goodGodot.isError).not.toBe(true);

      // Invalid tileSizeCm values
      for (const badSize of [0, -10, 0.5, 100_001, 1e308]) {
        const res = await client.callTool({
          name: 'export_world',
          arguments: { project, target: 'unreal', options: { tileSizeCm: badSize } },
        });
        expect(res.isError, `tileSizeCm=${String(badSize)} should fail`).toBe(true);
      }

      // Valid upper-bound tileSizeCm
      const goodUnreal = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'unreal', options: { tileSizeCm: 100_000 } },
      });
      expect(goodUnreal.isError).not.toBe(true);

      // Invalid HISM threshold
      const badHism = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'unreal', options: { hism: { propThreshold: 1_000_001 } } },
      });
      expect(badHism.isError).toBe(true);

      // Invalid targetVersion values
      for (const badVer of ['', '1.4', '01.2.3', '1.4.0\nbad', '1.2.3-pre'.padEnd(33, 'a')]) {
        const res = await client.callTool({
          name: 'migrate_unreal_pack',
          arguments: { pack: { Meta: { FormatVersion: '1.0.0' } }, targetVersion: badVer },
        });
        expect(res.isError, `targetVersion=${JSON.stringify(badVer)} should fail`).toBe(true);
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp wave-7 stage C hardening (F-04a0824a, F-9e519f93, F-2e308dfd, F-d5e6036d)', () => {
  it('F-04a0824a & F-9e519f93: runCli returns action, handles EPIPE safely, detaches signals, and logs close errors', async () => {
    const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const beforeSigInt = process.listenerCount('SIGINT');
    const beforeSigTerm = process.listenerCount('SIGTERM');
    const beforeOutErr = process.stdout.listenerCount('error');
    const beforeErrErr = process.stderr.listenerCount('error');

    try {
      expect((await runCli(['--version'])).action).toBe('version');
      expect((await runCli(['--help'])).action).toBe('help');
      expect((await runCli(['compass', '--mode', 'solo', '--embedder', 'hash'])).action).toBe('compass');
      expect((await runCli(['--bogus'])).action).toBe('error');

      // Error handlers attached once (idempotent across repeated runCli calls)
      expect(process.stdout.listenerCount('error')).toBeLessThanOrEqual(beforeOutErr + 1);
      expect(process.stderr.listenerCount('error')).toBeLessThanOrEqual(beforeErrErr + 1);

      // EPIPE on stdout does not crash
      const epipe = Object.assign(new Error('broken pipe'), { code: 'EPIPE' });
      expect(() => process.stdout.emit('error', epipe)).not.toThrow();

      // Signal listeners attach on serve and detach on close (idempotent)
      const [, serverT1] = InMemoryTransport.createLinkedPair();
      const s1 = await runCli([], { transport: serverT1, registerSignals: true });
      expect(s1.action).toBe('serve');
      expect(process.listenerCount('SIGINT')).toBe(beforeSigInt + 1);
      expect(process.listenerCount('SIGTERM')).toBe(beforeSigTerm + 1);
      await s1.close?.();
      await s1.close?.();
      expect(process.listenerCount('SIGINT')).toBe(beforeSigInt);
      expect(process.listenerCount('SIGTERM')).toBe(beforeSigTerm);

      // close() logs concise stderr warning if underlying transport.close throws
      const [, serverT2] = InMemoryTransport.createLinkedPair();
      const origClose = serverT2.close.bind(serverT2);
      serverT2.close = async () => {
        await origClose();
        throw new Error('simulated close failure');
      };
      const s2 = await runCli([], { transport: serverT2, registerSignals: true });
      await s2.close?.();
      expect(process.listenerCount('SIGINT')).toBe(beforeSigInt);
      expect(process.listenerCount('SIGTERM')).toBe(beforeSigTerm);
      const stderrText = errSpy.mock.calls.map((c) => String(c[0])).join('');
      expect(stderrText).toContain('simulated close failure');
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it('F-2e308dfd & F-d5e6036d: normalize flag across inspect/export, truthful readiness fields, debug.json artifact, and standardized error envelopes', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'wave7-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      // list_export_targets mentions optional debug.json for ai-rpg
      const targets = parseToolJson<{
        targets: Array<{ id: string; artifacts: string[] }>;
      }>(await client.callTool({ name: 'list_export_targets', arguments: {} }));
      const aiRpgTarget = targets.targets.find((t) => t.id === 'ai-rpg');
      expect(aiRpgTarget?.artifacts.some((a) => a.includes('debug.json'))).toBe(true);

      // Pre-v4.x project omitting schemaVersion/tilesets/craftingStations
      const base = createStarterWorld({ mode: 'dungeon', id: 'legacy-w7', name: 'Legacy W7' }) as unknown as Record<string, unknown>;
      const legacyProject = structuredClone(base);
      delete legacyProject.schemaVersion;
      delete legacyProject.tilesets;
      delete legacyProject.craftingStations;

      const inspNorm = parseToolJson<{
        readiness: {
          valid: boolean;
          targets: {
            godot: { ready: boolean; exporterErrorCount: number };
            unreal: { ready: boolean; exporterErrorCount: number };
          };
        };
      }>(await client.callTool({ name: 'inspect_world', arguments: { project: legacyProject, normalize: true } }));
      expect(inspNorm.readiness.valid).toBe(true);
      expect(inspNorm.readiness.targets.godot.ready).toBe(true);
      expect(inspNorm.readiness.targets.godot.exporterErrorCount).toBe(0);
      expect(inspNorm.readiness.targets.unreal.ready).toBe(true);
      expect(inspNorm.readiness.targets.unreal.exporterErrorCount).toBe(0);

      for (const target of ['ai-rpg', 'godot', 'unreal'] as const) {
        const expNorm = parseToolJson<{ success: boolean }>(
          await client.callTool({ name: 'export_world', arguments: { project: legacyProject, target, normalize: true } }),
        );
        expect(expNorm.success, `export_world(${target}, normalize: true) should succeed`).toBe(true);
      }

      // Standardized isError envelope across all failing tool paths
      const errorCases: Array<{ name: string; args: Record<string, unknown>; check?: (b: Record<string, unknown>) => void }> = [
        {
          name: 'export_world',
          args: { project: { id: 'bad', zones: [] }, target: 'ai-rpg' },
          check: (b) => {
            expect(b.success).toBe(false);
            expect(Array.isArray(b.errors)).toBe(true);
          },
        },
        {
          name: 'export_world',
          args: { project: { id: 'bad', zones: [] }, target: 'godot' },
          check: (b) => {
            expect(b.success).toBe(false);
            expect(Array.isArray(b.errors)).toBe(true);
          },
        },
        {
          name: 'export_world',
          args: { project: { id: 'bad', zones: [] }, target: 'unreal' },
          check: (b) => {
            expect(b.success).toBe(false);
            expect(Array.isArray(b.errors)).toBe(true);
          },
        },
        {
          name: 'migrate_unreal_pack',
          args: { pack: {} },
          check: (b) => expect(b.error).toBeDefined(),
        },
        {
          name: 'migrate_unreal_pack',
          args: { pack: { Meta: { FormatVersion: '9.0.0' } } },
          check: (b) => expect(b.error).toBeDefined(),
        },
        {
          name: 'diff_unreal_packs',
          args: { prevPack: {}, nextPack: {} },
          check: (b) => expect(typeof b.error).toBe('string'),
        },
        {
          name: 'create_starter_world',
          args: { mode: 'dungeon', genre: 'not-a-real-genre' },
          check: (b) => expect(typeof b.error).toBe('string'),
        },
      ];

      for (const tc of errorCases) {
        const res = await client.callTool({ name: tc.name, arguments: tc.args });
        expect(res.isError, `${tc.name} should return isError: true`).toBe(true);
        const body = parseToolJson<Record<string, unknown>>(res);
        expect(body.ok).toBe(false);
        expect(body.tool).toBe(tc.name);
        expect(typeof body.code).toBe('string');
        expect((body.code as string).length).toBeGreaterThan(0);
        expect(typeof body.message).toBe('string');
        expect((body.message as string).length).toBeGreaterThan(0);
        expect(typeof body.hint).toBe('string');
        expect((body.hint as string).length).toBeGreaterThan(0);
        tc.check?.(body);
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('@world-forge/mcp Wave 15 features (F-4a560a78, F-5951aac4, F-9e45f4c2, F-8d630c9d)', () => {
  it('Hard Non-Goal 1: server, workspace-store, workspace-tools, and output-schemas are 100% pure in-memory', () => {
    for (const rel of ['server.ts', 'workspace-store.ts', 'workspace-tools.ts', 'output-schemas.ts']) {
      const src = readFileSync(resolve(PKG_ROOT, 'src', rel), 'utf8');
      expect(src, `${rel} must not use filesystem, shell, or network APIs`).not.toMatch(
        /node:fs|['"]fs['"]|child_process|node:http|node:https|\bfetch\s*\(/,
      );
    }
  });

  it('F-5951aac4 & F-9e45f4c2: all 7 default stateless tools expose outputSchema and return validated structuredContent', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'structured-content-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(8);
      for (const tool of tools) {
        expect(tool.outputSchema, `${tool.name} must declare outputSchema`).toBeDefined();
        expect(tool.outputSchema?.type).toBe('object');
        expect(tool.annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
      }

      const targetsRes = await client.callTool({ name: 'list_export_targets', arguments: {} });
      expect(targetsRes.structuredContent).toEqual(parseToolJson(targetsRes));

      const starterRes = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'dungeon', id: 'sc-crypt', name: 'SC Crypt' },
      });
      expect(starterRes.structuredContent).toEqual(parseToolJson(starterRes));
      const { project } = starterRes.structuredContent as { project: Record<string, unknown> };

      const valRes = await client.callTool({ name: 'validate_world', arguments: { project } });
      expect(valRes.structuredContent).toEqual(parseToolJson(valRes));

      const inspRes = await client.callTool({ name: 'inspect_world', arguments: { project } });
      expect(inspRes.structuredContent).toEqual(parseToolJson(inspRes));

      // All 3 targets including null-prototype Godot and Unreal file maps convert cleanly to plain structuredContent
      for (const target of ['ai-rpg', 'godot', 'unreal'] as const) {
        const expRes = await client.callTool({
          name: 'export_world',
          arguments: { project, target },
        });
        expect(expRes.isError).not.toBe(true);
        expect(expRes.structuredContent).toEqual(parseToolJson(expRes));
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('F-8d630c9d: enforces pre-Zod maxToolInputElements, Object.hasOwn early exit, export_world responseMode, compact framing, target options, and ai-rpg semanticPolicy', async () => {
    // 1. checkJsonPayloadBounds ignores inherited prototype properties and short-circuits wide objects
    const protoParent: Record<string, number> = {};
    for (let i = 0; i < 20; i += 1) protoParent[`inherited${i}`] = i;
    const child = Object.create(protoParent) as Record<string, number>;
    child.ownA = 1;
    child.ownB = 2;
    const protoCheck = checkJsonPayloadBounds(child, 'child', { maxCollectionItems: 5 });
    expect(protoCheck.ok).toBe(true);

    const wideEarly = checkJsonPayloadBounds(
      Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, 1])),
      'wide',
      { maxCollectionItems: 5 },
    );
    expect(wideEarly.ok).toBe(false);
    if (!wideEarly.ok) {
      expect(wideEarly.limit).toBe('maxCollectionItems');
      expect(wideEarly.actual).toBe(6);
    }

    // 2. Pre-Zod maxToolInputElements bound on McpServer rejects wide payload before handler runs
    const boundedServer = createWorldForgeMcpServer({ maxToolInputElements: 20 });
    const boundedClient = new Client(
      { name: 'pre-zod-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [bClientT, bServerT] = InMemoryTransport.createLinkedPair();
    await Promise.all([boundedServer.connect(bServerT), boundedClient.connect(bClientT)]);
    try {
      const tooWide: Record<string, number> = {};
      for (let i = 0; i < 30; i += 1) tooWide[`k${i}`] = i;
      const preZodRes = await boundedClient.callTool({
        name: 'validate_world',
        arguments: { project: tooWide },
      });
      expect(preZodRes.isError).toBe(true);
    } finally {
      await boundedClient.close();
      await boundedServer.close();
    }

    // 3. export_world responseMode, compact framing, strict target-scoped option validation, and semanticPolicy
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'export-modes-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const project = createStarterWorld({ mode: 'dungeon', id: 'modes-crypt', name: 'Modes Crypt' });

      // responseMode: 'files' omits pack/manifest/packMeta
      const filesRes = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'ai-rpg', responseMode: 'files', compact: true },
      });
      expect(filesRes.isError).not.toBe(true);
      const filesText = (filesRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(filesText.includes('\n')).toBe(false);
      const filesData = filesRes.structuredContent as Record<string, unknown>;
      expect(filesData.responseMode).toBe('files');
      expect(filesData.files).toBeDefined();
      expect(filesData.fileManifest).toBeDefined();
      expect(filesData.pack).toBeUndefined();
      expect(filesData.manifest).toBeUndefined();
      expect(filesData.packMeta).toBeUndefined();

      // responseMode: 'pack' omits stringified files
      const packRes = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'godot', responseMode: 'pack' },
      });
      expect(packRes.isError).not.toBe(true);
      const packData = packRes.structuredContent as Record<string, unknown>;
      expect(packData.responseMode).toBe('pack');
      expect(packData.pack).toBeDefined();
      expect(packData.fileManifest).toBeDefined();
      expect(packData.files).toBeUndefined();

      // responseMode: 'summary' omits both pack and files
      const summaryRes = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'unreal', responseMode: 'summary' },
      });
      expect(summaryRes.isError).not.toBe(true);
      const summaryData = summaryRes.structuredContent as Record<string, unknown>;
      expect(summaryData.responseMode).toBe('summary');
      expect(summaryData.pack).toBeUndefined();
      expect(summaryData.files).toBeUndefined();
      expect(summaryData.fileManifest).toBeDefined();
      expect((summaryData.diagnostics as Record<string, unknown>).contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);

      // Target-scoped option validation rejects cross-target options
      const crossTargetCases: Array<{ target: 'ai-rpg' | 'godot' | 'unreal'; options: Record<string, unknown> }> = [
        { target: 'ai-rpg', options: { tileSizeCm: 100 } },
        { target: 'godot', options: { profile: 'debug' } },
        { target: 'unreal', options: { includeWorldTscn: true } },
      ];
      for (const tc of crossTargetCases) {
        const badOptRes = await client.callTool({
          name: 'export_world',
          arguments: { project, target: tc.target, options: tc.options },
        });
        expect(badOptRes.isError, `${tc.target} must reject cross-target options`).toBe(true);
        const badOptBody = parseToolJson<{ code: string; invalidOptions: string[] }>(badOptRes);
        expect(badOptBody.code).toBe('INVALID_TARGET_OPTION');
        expect(badOptBody.invalidOptions.length).toBeGreaterThan(0);
      }

      // ai-rpg semanticPolicy: 'strict' blocks on district.safety-to-surveillance, drop-with-ledger succeeds
      const strictRes = await client.callTool({
        name: 'export_world',
        arguments: { project, target: 'ai-rpg', options: { semanticPolicy: 'strict' } },
      });
      expect(strictRes.isError).toBe(true);
      const strictBody = parseToolJson<{ code: string; semanticBlockers: Array<{ mappingId: string }> }>(strictRes);
      expect(strictBody.code).toBe('EXPORT_FAILED');
      expect(strictBody.semanticBlockers.some((b) => b.mappingId === 'district.safety-to-surveillance')).toBe(true);

      const dropLedgerRes = await client.callTool({
        name: 'export_world',
        arguments: {
          project,
          target: 'ai-rpg',
          responseMode: 'summary',
          options: {
            semanticPolicy: {
              preset: 'strict',
              rules: { 'district.safety-to-surveillance': 'drop-with-ledger' },
            },
          },
        },
      });
      expect(dropLedgerRes.isError).not.toBe(true);
      const dropDiagnostics = (dropLedgerRes.structuredContent as Record<string, unknown>).diagnostics as {
        fidelity: { policyVerdicts?: Array<{ mappingId: string; effectiveAction: string }> };
      };
      expect(
        dropDiagnostics.fidelity.policyVerdicts?.some(
          (v) => v.mappingId === 'district.safety-to-surveillance' && v.effectiveAction === 'dropped',
        ),
      ).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('F-4a560a78: compiled CLI --workspace registers 14 tools with truthful static annotations and runs full open -> slice -> apply -> diff -> export -> close lifecycle over stdio', async () => {
    expect(parseCliArgs(['--workspace'])).toEqual({ action: 'serve', workspace: true, exitCode: 0 });

    const stderrChunks: string[] = [];
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_PATH, '--workspace'],
      cwd: REPO_ROOT,
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk: Buffer | string) => {
      stderrChunks.push(String(chunk));
    });

    const client = new Client(
      { name: 'workspace-stdio-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    await client.connect(transport);

    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(14);

      const readOnlyNames = new Set([
        ...WORLD_FORGE_MCP_TOOLS,
        'get_world_slice',
        'diff_workspace',
      ]);
      const mutateNames = new Set([
        'open_world',
        'apply_world_operations',
        'export_workspace',
      ]);

      for (const tool of tools) {
        expect(tool.outputSchema, `${tool.name} must expose outputSchema`).toBeDefined();
        if (readOnlyNames.has(tool.name)) {
          expect(tool.annotations).toEqual({
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
          });
        } else if (mutateNames.has(tool.name)) {
          expect(tool.annotations).toEqual({
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
          });
        } else {
          expect(tool.name).toBe('close_workspace');
          expect(tool.annotations).toEqual({
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false,
          });
        }
      }

      // 1. open_world via starter mode
      const openedRes = await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'ws-crypt', name: 'Workspace Crypt' }, workspaceId: 'crypt-1' },
      });
      expect(openedRes.isError).not.toBe(true);
      const opened = openedRes.structuredContent as {
        workspaceId: string;
        revision: string;
        envelope: string;
        projectId: string;
      };
      expect(opened.workspaceId).toBe('crypt-1');
      expect(opened.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(opened.envelope).toBe('starter');
      expect(opened.projectId).toBe('ws-crypt');

      // open_world rejects KitBundle via shared schema envelope classifier
      const badKitOpen = await client.callTool({
        name: 'open_world',
        arguments: {
          project: { bundleVersion: 1, name: 'Kit', modes: ['dungeon'], presetRefs: {}, project: {} },
        },
      });
      expect(badKitOpen.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(badKitOpen).code).toBe('UNSUPPORTED_ENVELOPE');

      // open_world rejects Storyboard OS world-forge-pack (ce7a0bf6)
      const badStoryboardOpen = await client.callTool({
        name: 'open_world',
        arguments: {
          project: {
            format: 'world-forge-pack',
            version: 1,
            schemaVersion: '1.1.0',
            projectId: 'sb-1',
            source: { kind: 'storyboard' },
            zones: [{ zoneId: 'z-start', gridBounds: { x: 0, y: 0, width: 8, height: 8 } }],
            encounters: [],
            gates: [],
            playerStart: { zoneId: 'z-start' },
          },
        },
      });
      expect(badStoryboardOpen.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(badStoryboardOpen).code).toBe('UNSUPPORTED_ENVELOPE');

      // 2. get_world_slice with spatial filter, 1-hop neighbors, summary, validation, readiness
      const sliceRes = await client.callTool({
        name: 'get_world_slice',
        arguments: {
          workspaceId: 'crypt-1',
          collections: ['zones', 'connections'],
          zoneIds: ['zone-vestibule'],
          includeNeighborHops: 1,
          sortById: true,
          includeSummary: true,
          includeValidation: true,
          includeReadiness: true,
        },
      });
      expect(sliceRes.isError).not.toBe(true);
      const sliced = sliceRes.structuredContent as {
        revision: string;
        slice: { zones: Array<{ id: string }> };
        summary: { projectId: string };
        validation: { valid: boolean };
        readiness: { valid: boolean };
      };
      expect(sliced.revision).toBe(opened.revision);
      expect(sliced.slice.zones.map((z) => z.id)).toEqual(['zone-sanctum', 'zone-vestibule']);
      expect(sliced.summary.projectId).toBe('ws-crypt');
      expect(sliced.validation.valid).toBe(true);
      expect(sliced.readiness.valid).toBe(true);

      // 3. apply_world_operations dryRun leaves workspace unchanged
      const dryRunRes = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'crypt-1',
          expectedRevision: opened.revision,
          dryRun: true,
          operations: [
            { type: 'update_zone', zoneId: 'zone-vestibule', patch: { name: 'Dry Run Vestibule' } },
          ],
        },
      });
      expect(dryRunRes.isError).not.toBe(true);
      const dryRunData = dryRunRes.structuredContent as {
        dryRun: boolean;
        beforeRevision: string;
        revision: string;
        appliedCount: number;
      };
      expect(dryRunData.dryRun).toBe(true);
      expect(dryRunData.beforeRevision).toBe(opened.revision);
      expect(dryRunData.revision).not.toBe(opened.revision);
      expect(dryRunData.appliedCount).toBe(1);

      // Actual apply commits new revision
      const applyRes = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'crypt-1',
          expectedRevision: opened.revision,
          operations: [
            { type: 'update_zone', zoneId: 'zone-vestibule', patch: { name: 'Sunken Vestibule' } },
          ],
        },
      });
      expect(applyRes.isError).not.toBe(true);
      const applied = applyRes.structuredContent as {
        beforeRevision: string;
        revision: string;
        appliedCount: number;
        historyDepth: number;
        validation: { valid: boolean };
      };
      expect(applied.beforeRevision).toBe(opened.revision);
      expect(applied.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(applied.revision).not.toBe(opened.revision);
      expect(applied.appliedCount).toBe(1);
      expect(applied.historyDepth).toBe(2);
      expect(applied.validation.valid).toBe(true);

      // Optimistic concurrency conflict with stale revision
      const conflictRes = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'crypt-1',
          expectedRevision: opened.revision,
          operations: [{ type: 'update_project_meta', patch: { name: 'Stale Write' } }],
        },
      });
      expect(conflictRes.isError).toBe(true);
      const conflictBody = parseToolJson<{ code: string; expectedRevision: string; actualRevision: string }>(conflictRes);
      expect(conflictBody.code).toBe('REVISION_CONFLICT');
      expect(conflictBody.expectedRevision).toBe(opened.revision);
      expect(conflictBody.actualRevision).toBe(applied.revision);

      // 4. diff_workspace against initial baseline
      const diffRes = await client.callTool({
        name: 'diff_workspace',
        arguments: { workspaceId: 'crypt-1', against: 'initial' },
      });
      expect(diffRes.isError).not.toBe(true);
      const diffed = diffRes.structuredContent as {
        identical: boolean;
        beforeRevision: string;
        afterRevision: string;
        diff: { collections: { zones: { changed: Array<{ id: string; changedFields: string[] }> } } };
      };
      expect(diffed.identical).toBe(false);
      expect(diffed.beforeRevision).toBe(opened.revision);
      expect(diffed.afterRevision).toBe(applied.revision);
      expect(diffed.diff.collections.zones.changed).toEqual([
        { id: 'zone-vestibule', changedFields: ['name'] },
      ]);

      // 5. export_workspace default receipt mode + filtered files mode
      const receiptRes = await client.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'crypt-1', target: 'godot' },
      });
      expect(receiptRes.isError).not.toBe(true);
      const receipt = receiptRes.structuredContent as {
        exportId: string;
        responseMode: string;
        fileNames: string[];
        totalBytes: number;
        files?: Record<string, string>;
      };
      expect(receipt.exportId).toMatch(/^exp-\d+$/);
      expect(receipt.responseMode).toBe('receipt');
      expect(receipt.fileNames).toContain('project.godot');
      expect(receipt.totalBytes).toBeGreaterThan(0);
      expect(receipt.files).toBeUndefined();

      const filteredFilesRes = await client.callTool({
        name: 'export_workspace',
        arguments: {
          workspaceId: 'crypt-1',
          target: 'godot',
          responseMode: 'files',
          paths: ['project.godot'],
        },
      });
      expect(filteredFilesRes.isError).not.toBe(true);
      const filteredFiles = (filteredFilesRes.structuredContent as { files: Record<string, string> }).files;
      expect(Object.keys(filteredFiles)).toEqual(['project.godot']);

      // 6. close_workspace (idempotent) + verify eviction
      const close1 = await client.callTool({
        name: 'close_workspace',
        arguments: { workspaceId: 'crypt-1' },
      });
      expect(close1.isError).not.toBe(true);
      expect((close1.structuredContent as { closed: boolean; freedExports: number }).closed).toBe(true);
      expect((close1.structuredContent as { freedExports: number }).freedExports).toBe(2);

      const close2 = await client.callTool({
        name: 'close_workspace',
        arguments: { workspaceId: 'crypt-1' },
      });
      expect(close2.isError).not.toBe(true);
      expect((close2.structuredContent as { closed: boolean }).closed).toBe(false);

      const afterClose = await client.callTool({
        name: 'get_world_slice',
        arguments: { workspaceId: 'crypt-1' },
      });
      expect(afterClose.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(afterClose).code).toBe('WORKSPACE_NOT_FOUND');

      expect(stderrChunks.join('')).toBe('');
    } finally {
      await client.close();
    }
  }, 25_000);

  it('F-4a560a78: enforces deterministic TTL expiry, LRU eviction, history ring cap, export byte cap, and strict capacity rejection', async () => {
    let clock = 1_000_000;
    const server = createWorldForgeMcpServer({
      workspace: true,
      workspaceNow: () => clock,
      workspaceLimits: {
        maxWorkspaces: 2,
        maxHistoryPerWorkspace: 2,
        maxOpsPerBatch: 2,
        maxRetainedExportsPerWorkspace: 2,
        maxRetainedExportBytes: 200_000,
        ttlMs: 10_000,
      },
    });
    const client = new Client(
      { name: 'workspace-bounds-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      // Open ws-a at t=1_000_000, ws-b at t=1_001_000
      const openA = await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'a' }, workspaceId: 'ws-a' },
      });
      const revA0 = (openA.structuredContent as { revision: string }).revision;

      clock += 1_000;
      await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'b' }, workspaceId: 'ws-b' },
      });

      // Touch ws-a at t=1_002_000 so ws-b becomes LRU
      clock += 1_000;
      await client.callTool({ name: 'get_world_slice', arguments: { workspaceId: 'ws-a', collections: ['zones'] } });

      // Opening ws-c at t=1_003_000 evicts ws-b via LRU while keeping ws-a alive
      clock += 1_000;
      const openC = await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'c' }, workspaceId: 'ws-c' },
      });
      expect((openC.structuredContent as { evictedWorkspaceIds?: string[] }).evictedWorkspaceIds).toEqual(['ws-b']);

      const missingB = await client.callTool({ name: 'get_world_slice', arguments: { workspaceId: 'ws-b' } });
      expect(missingB.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(missingB).code).toBe('WORKSPACE_NOT_FOUND');

      // maxOpsPerBatch = 2 rejects batch of 3 ops
      const tooManyOps = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'ws-a',
          expectedRevision: revA0,
          operations: [
            { type: 'update_project_meta', patch: { description: '1' } },
            { type: 'update_project_meta', patch: { description: '2' } },
            { type: 'update_project_meta', patch: { description: '3' } },
          ],
        },
      });
      expect(tooManyOps.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(tooManyOps).code).toBe('OPS_LIMIT_EXCEEDED');

      // History ring cap (maxHistoryPerWorkspace = 2) keeps baseProject + latest 2 revisions, evicting intermediate revA1
      const app1 = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'ws-a',
          expectedRevision: revA0,
          operations: [{ type: 'update_project_meta', patch: { description: 'rev1' } }],
        },
      });
      const revA1 = (app1.structuredContent as { revision: string }).revision;

      const app2 = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'ws-a',
          expectedRevision: revA1,
          operations: [{ type: 'update_project_meta', patch: { description: 'rev2' } }],
        },
      });
      const revA2 = (app2.structuredContent as { revision: string }).revision;

      const app3 = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'ws-a',
          expectedRevision: revA2,
          operations: [{ type: 'update_project_meta', patch: { description: 'rev3' } }],
        },
      });
      expect((app3.structuredContent as { historyDepth: number }).historyDepth).toBe(2);

      // revA1 was evicted from the 2-slot history ring; revA2 and initial revA0 remain diffable
      const evictedDiff = await client.callTool({
        name: 'diff_workspace',
        arguments: { workspaceId: 'ws-a', againstRevision: revA1 },
      });
      expect(evictedDiff.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(evictedDiff).code).toBe('REVISION_NOT_FOUND');

      const retainedDiff = await client.callTool({
        name: 'diff_workspace',
        arguments: { workspaceId: 'ws-a', againstRevision: revA2 },
      });
      expect(retainedDiff.isError).not.toBe(true);

      // TTL expiration after advancing clock past ttlMs
      clock += 20_000;
      const expiredRes = await client.callTool({
        name: 'get_world_slice',
        arguments: { workspaceId: 'ws-a' },
      });
      expect(expiredRes.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(expiredRes).code).toBe('WORKSPACE_NOT_FOUND');
    } finally {
      await client.close();
      await server.close();
    }

    // Strict capacity mode (evictLruOnCapacity: false) returns WORKSPACE_CAPACITY_EXCEEDED
    let strictClock = 5_000_000;
    const strictServer = createWorldForgeMcpServer({
      workspace: true,
      workspaceNow: () => strictClock,
      workspaceEvictLruOnCapacity: false,
      workspaceLimits: { maxWorkspaces: 1, ttlMs: 5_000, maxRetainedExportBytes: 128 },
    });
    const strictClient = new Client(
      { name: 'strict-capacity-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [sClientT, sServerT] = InMemoryTransport.createLinkedPair();
    await Promise.all([strictServer.connect(sServerT), strictClient.connect(sClientT)]);
    try {
      const ok1 = await strictClient.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 's1' }, workspaceId: 'slot-1' },
      });
      expect(ok1.isError).not.toBe(true);

      const fullErr = await strictClient.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 's2' }, workspaceId: 'slot-2' },
      });
      expect(fullErr.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(fullErr).code).toBe('WORKSPACE_CAPACITY_EXCEEDED');

      // Export exceeding maxRetainedExportBytes (128 bytes) fails with EXPORT_SIZE_LIMIT_EXCEEDED
      const bigExport = await strictClient.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'slot-1', target: 'ai-rpg' },
      });
      expect(bigExport.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(bigExport).code).toBe('EXPORT_SIZE_LIMIT_EXCEEDED');

      // After TTL elapses, slot-1 expires and slot-2 can open cleanly
      strictClock += 6_000;
      const ok2 = await strictClient.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 's2' }, workspaceId: 'slot-2' },
      });
      expect(ok2.isError).not.toBe(true);
    } finally {
      await strictClient.close();
      await strictServer.close();
    }
  });
});

describe('@world-forge/mcp contract hardening (bc131dfa, 24152736, 4f43139e, 704edccd, 7bba357d, 8358254e)', () => {
  function buildProjectWithAssets() {
    const project = createStarterWorld({
      mode: 'dungeon',
      id: 'asset-crypt',
      name: 'Asset Crypt',
    });
    project.assetPacks = [
      {
        id: 'pack-crypt-v1',
        label: 'Crypt Visual Pack',
        version: '1.0.0',
        tags: ['dungeon', 'pixel'],
      },
    ];
    project.assets = [
      {
        id: 'bg-vestibule',
        kind: 'background',
        label: 'Vestibule Background',
        path: 'assets/bg/vestibule.png',
        tags: ['dungeon'],
        packId: 'pack-crypt-v1',
      },
      {
        id: 'portrait-keeper',
        kind: 'portrait',
        label: 'Gate Keeper Portrait',
        path: 'assets/portraits/keeper.png',
        tags: ['npc'],
        packId: 'pack-crypt-v1',
      },
      {
        id: 'icon-lantern',
        kind: 'icon',
        label: 'Lantern Icon',
        path: 'assets/icons/lantern.png',
        tags: ['item'],
        packId: 'pack-crypt-v1',
      },
    ];
    project.zones[0].backgroundId = 'bg-vestibule';
    project.entityPlacements[0].portraitId = 'portrait-keeper';
    project.itemPlacements[0].iconId = 'icon-lantern';
    return project;
  }

  it('bc131dfa: emits assets.json, asset-bindings.json, and asset-packs.json in ai-rpg exports and omits empty sidecars', async () => {
    // Unit check on buildAiRpgFileMap: empty arrays & empty assetBindings are omitted
    const minimalResult = {
      success: true as const,
      contentPack: {},
      manifest: {},
      packMeta: {},
      warnings: [],
      fidelity: { entries: [], summary: { observed: false, losslessPercent: null, lossless: 0, approximated: 0, dropped: 0, total: 0 } },
      assets: [],
      assetBindings: {},
      assetPacks: [],
    } as unknown as Parameters<typeof buildAiRpgFileMap>[0];
    expect(Object.keys(buildAiRpgFileMap(minimalResult)).sort()).toEqual([
      'content-pack.json',
      'fidelity.json',
      'manifest.json',
      'pack-meta.json',
    ]);

    const server = createWorldForgeMcpServer({ workspace: true });
    const client = new Client(
      { name: 'sidecar-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      // list_export_targets advertises the optional ai-rpg asset sidecars
      const targetsRes = await client.callTool({ name: 'list_export_targets', arguments: {} });
      const aiRpgTarget = (
        targetsRes.structuredContent as { targets: Array<{ id: string; artifacts: string[] }> }
      ).targets.find((t) => t.id === 'ai-rpg');
      expect(aiRpgTarget?.artifacts.some((a) => a.includes('assets.json'))).toBe(true);
      expect(aiRpgTarget?.artifacts.some((a) => a.includes('asset-bindings.json'))).toBe(true);
      expect(aiRpgTarget?.artifacts.some((a) => a.includes('asset-packs.json'))).toBe(true);

      // Project WITH assets, bindings, and packs -> all 3 sidecars emitted in export_world
      const withAssets = buildProjectWithAssets();
      const expWorldRes = await client.callTool({
        name: 'export_world',
        arguments: { project: withAssets, target: 'ai-rpg' },
      });
      expect(expWorldRes.isError).not.toBe(true);
      const expWorld = expWorldRes.structuredContent as {
        files: Record<string, string>;
        diagnostics: { fileCount: number };
      };
      expect(Object.keys(expWorld.files).sort()).toEqual([
        'asset-bindings.json',
        'asset-packs.json',
        'assets.json',
        'content-pack.json',
        'fidelity.json',
        'manifest.json',
        'pack-meta.json',
      ]);
      expect(expWorld.diagnostics.fileCount).toBe(7);
      expect(JSON.parse(expWorld.files['assets.json'])).toHaveLength(3);
      expect(JSON.parse(expWorld.files['asset-packs.json'])).toHaveLength(1);
      expect(JSON.parse(expWorld.files['asset-bindings.json'])).toMatchObject({
        zones: { 'zone-vestibule': { backgroundId: 'bg-vestibule' } },
        entities: { 'npc-keeper': { portraitId: 'portrait-keeper' } },
        items: { 'item-lantern': { iconId: 'icon-lantern' } },
      });

      // Same project via export_workspace preserves all 3 sidecars in fileNames, fileManifest, and filtered files
      const openRes = await client.callTool({
        name: 'open_world',
        arguments: { project: withAssets, workspaceId: 'ws-assets' },
      });
      expect(openRes.isError).not.toBe(true);

      const wsExpRes = await client.callTool({
        name: 'export_workspace',
        arguments: {
          workspaceId: 'ws-assets',
          target: 'ai-rpg',
          responseMode: 'files',
          paths: ['assets.json', 'asset-bindings.json', 'asset-packs.json'],
        },
      });
      expect(wsExpRes.isError).not.toBe(true);
      const wsExp = wsExpRes.structuredContent as {
        fileNames: string[];
        fileManifest: Record<string, number>;
        files: Record<string, string>;
      };
      expect(wsExp.fileNames).toEqual([
        'asset-bindings.json',
        'asset-packs.json',
        'assets.json',
        'content-pack.json',
        'fidelity.json',
        'manifest.json',
        'pack-meta.json',
      ]);
      expect(wsExp.fileManifest['assets.json']).toBeGreaterThan(0);
      expect(wsExp.fileManifest['asset-bindings.json']).toBeGreaterThan(0);
      expect(wsExp.fileManifest['asset-packs.json']).toBeGreaterThan(0);
      expect(Object.keys(wsExp.files).sort()).toEqual([
        'asset-bindings.json',
        'asset-packs.json',
        'assets.json',
      ]);

      // Project WITHOUT assets/bindings/packs omits all 3 sidecars in both export_world and export_workspace
      const withoutAssets = createStarterWorld({ mode: 'dungeon', id: 'no-assets', name: 'No Assets' });
      const plainWorldRes = await client.callTool({
        name: 'export_world',
        arguments: { project: withoutAssets, target: 'ai-rpg' },
      });
      expect(plainWorldRes.isError).not.toBe(true);
      const plainFiles = (plainWorldRes.structuredContent as { files: Record<string, string> }).files;
      expect(plainFiles['assets.json']).toBeUndefined();
      expect(plainFiles['asset-bindings.json']).toBeUndefined();
      expect(plainFiles['asset-packs.json']).toBeUndefined();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('bc131dfa: export_workspace validates paths BEFORE store.storeExport() so invalid paths never allocate exportIds or evict prior exports', async () => {
    const server = createWorldForgeMcpServer({
      workspace: true,
      workspaceLimits: {
        maxRetainedExportsPerWorkspace: 1,
      },
    });
    const client = new Client(
      { name: 'path-validation-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'path-guard' }, workspaceId: 'ws-paths' },
      });

      // 1. First valid export allocates exp-1
      const exp1Res = await client.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'ws-paths', target: 'ai-rpg', responseMode: 'receipt' },
      });
      expect(exp1Res.isError).not.toBe(true);
      expect((exp1Res.structuredContent as { exportId: string }).exportId).toBe('exp-1');

      // 2. Invalid path in 'files' and 'full' modes must fail BEFORE store.storeExport()
      for (const responseMode of ['files', 'full'] as const) {
        const badPathRes = await client.callTool({
          name: 'export_workspace',
          arguments: {
            workspaceId: 'ws-paths',
            target: 'ai-rpg',
            responseMode,
            paths: ['does-not-exist.json'],
          },
        });
        expect(badPathRes.isError).toBe(true);
        const body = parseToolJson<{ code: string; availablePaths: string[] }>(badPathRes);
        expect(body.code).toBe('PATH_NOT_FOUND');
        expect(body.availablePaths).toContain('content-pack.json');
      }

      // 3. Verify exp-1 is still retained and NO export ID was burned by the 2 failed calls
      // Next valid export MUST receive exp-2 (not exp-4), and close_workspace before that would see exp-1 intact.
      const exp2Res = await client.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'ws-paths', target: 'godot', responseMode: 'summary' },
      });
      expect(exp2Res.isError).not.toBe(true);
      expect((exp2Res.structuredContent as { exportId: string }).exportId).toBe('exp-2');

      // 4. Open second workspace with capacity 2, run 1 valid export + 3 invalid-path calls -> close reports freedExports: 1
      await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'path-guard-2' }, workspaceId: 'ws-paths-2' },
      });
      const validExport = await client.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'ws-paths-2', target: 'unreal', responseMode: 'receipt' },
      });
      expect((validExport.structuredContent as { exportId: string }).exportId).toBe('exp-3');

      for (let i = 0; i < 3; i += 1) {
        const bad = await client.callTool({
          name: 'export_workspace',
          arguments: {
            workspaceId: 'ws-paths-2',
            target: 'unreal',
            responseMode: 'files',
            paths: [`missing-${i}.json`],
          },
        });
        expect(bad.isError).toBe(true);
      }

      const closed = await client.callTool({
        name: 'close_workspace',
        arguments: { workspaceId: 'ws-paths-2' },
      });
      expect((closed.structuredContent as { freedExports: number }).freedExports).toBe(1);

      // Next valid export on ws-paths gets exp-4 (proving the 3 failed calls allocated zero IDs)
      const exp4Res = await client.callTool({
        name: 'export_workspace',
        arguments: { workspaceId: 'ws-paths', target: 'ai-rpg', responseMode: 'receipt' },
      });
      expect((exp4Res.structuredContent as { exportId: string }).exportId).toBe('exp-4');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('24152736: wraps all 14 tools (including list_export_targets) in runToolSafely and redacts secrets in O(n) linear time', async () => {
    // 1. Static verification: all 14 tools across server.ts and workspace-tools.ts invoke runToolSafely
    const serverSrc = readFileSync(resolve(PKG_ROOT, 'src', 'server.ts'), 'utf8');
    const wsSrc = readFileSync(resolve(PKG_ROOT, 'src', 'workspace-tools.ts'), 'utf8');
    const combinedSrc = `${serverSrc}\n${wsSrc}`;
    for (const toolName of WORLD_FORGE_ALL_MCP_TOOLS) {
      expect(combinedSrc, `${toolName} must be guarded by runToolSafely`).toContain(
        `runToolSafely('${toolName}'`,
      );
    }

    // 2. Direct redactSecrets checks with synthetic generic tokens
    const fakeGhp = 'ghp_' + 'example000000000000000000000000000000';
    const fakePat = 'github_pat_' + 'example0000000000000000000';
    const fakeNpm = 'npm_' + 'example000000000000000000000000000000';
    const fakeAiza = 'AIza' + 'SyExampleFakeKeyForRedactionTest0000';

    expect(redactSecrets('failed to reach https://alice:s3cr3t@api.example.com/v1?x=1')).toBe(
      'failed to reach https://[REDACTED]@api.example.com/v1?x=1',
    );
    expect(redactSecrets('postgres://admin:p@ss@db.local:5432/world')).toBe(
      'postgres://[REDACTED]@db.local:5432/world',
    );
    // Email address in URL path must NOT be misclassified as URL credentials
    expect(redactSecrets('https://example.com/contact/user@domain.com')).toBe(
      'https://example.com/contact/user@domain.com',
    );
    expect(redactSecrets('Authorization: Bearer super-secret-jwt')).toBe(
      'Authorization: [REDACTED]',
    );
    expect(redactSecrets('Authorization: Basic dXNlcjpwYXNz')).toBe(
      'Authorization: [REDACTED]',
    );
    expect(redactSecrets('x-api-key: sk-live-secret-999')).toBe('x-api-key: [REDACTED]');
    expect(redactSecrets('header Bearer tok_abc123 failed')).toBe(
      'header Bearer [REDACTED] failed',
    );
    expect(redactSecrets(`tokens: ${fakeGhp} ${fakePat} ${fakeNpm} ${fakeAiza}`)).toBe(
      'tokens: [REDACTED] [REDACTED] [REDACTED] [REDACTED]',
    );

    // Idempotency
    const sample = `https://u:p@h Authorization: Bearer tok x-api-key=abc Bearer xyz ${fakeGhp}`;
    const once = redactSecrets(sample);
    expect(redactSecrets(once)).toBe(once);

    // 3. Linear-time ReDoS safety on 50,000-char pathological inputs
    const pathologicalInputs = [
      'a'.repeat(50_000),
      `Authorization${' '.repeat(50_000)}x`,
      `Bearer${' '.repeat(50_000)}x`,
      `https://${'a'.repeat(50_000)}`,
      '://'.repeat(20_000),
      `ghp_${'a'.repeat(50_000)}`,
    ];
    for (const input of pathologicalInputs) {
      const start = performance.now();
      const out = redactSecrets(input);
      const elapsedMs = performance.now() - start;
      expect(typeof out).toBe('string');
      expect(elapsedMs, `redactSecrets exceeded linear-time budget (${elapsedMs}ms)`).toBeLessThan(250);
    }

    // 4. list_export_targets through runToolSafely redacts secrets in thrown errors
    const guarded = await runToolSafely('list_export_targets', () => {
      throw new Error(
        `connect https://user:pass@host failed with Authorization: Bearer secret-val and ${fakeGhp}`,
      );
    });
    expect(guarded.isError).toBe(true);
    const guardedBody = parseToolJson<{ tool: string; code: string; message: string }>(guarded);
    expect(guardedBody.tool).toBe('list_export_targets');
    expect(guardedBody.code).toBe('INTERNAL_ERROR');
    expect(guardedBody.message).not.toContain('user:pass');
    expect(guardedBody.message).not.toContain('secret-val');
    expect(guardedBody.message).not.toContain(fakeGhp);
    expect(guardedBody.message).toContain('[REDACTED]');

    // 5. End-to-end error envelope redaction through MCP tool handler (errorResult)
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'redaction-e2e-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [cT, sT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(sT), client.connect(cT)]);
    try {
      const badRes = await client.callTool({
        name: 'create_starter_world',
        arguments: { mode: 'dungeon', genre: 'Bearer leaked-token-999' },
      });
      expect(badRes.isError).toBe(true);
      const rawText = (badRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(rawText).not.toContain('leaked-token-999');
      expect(rawText).toContain('Bearer [REDACTED]');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('4f43139e, 704edccd, 7bba357d: supports -V, WORLD_FORGE_MCP_WORKSPACE=1, idempotent attachStdioLifecycle, and real spawned dist/cli.js stdio EOF exit 0', async () => {
    // 1. -V flag in parseCliArgs and compiled dist/cli.js binary
    expect(parseCliArgs(['-V'])).toEqual({
      action: 'version',
      message: `${MCP_SERVER_NAME} ${SCHEMA_VERSION}\n`,
      exitCode: 0,
    });
    const capVStdout = execFileSync(process.execPath, [CLI_PATH, '-V'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(capVStdout.trim()).toBe(`${MCP_SERVER_NAME} ${SCHEMA_VERSION}`);

    // 2. WORLD_FORGE_MCP_WORKSPACE env var parsing
    expect(isWorkspaceEnvEnabled({ WORLD_FORGE_MCP_WORKSPACE: '1' })).toBe(true);
    expect(isWorkspaceEnvEnabled({ WORLD_FORGE_MCP_WORKSPACE: 'true' })).toBe(true);
    expect(isWorkspaceEnvEnabled({ WORLD_FORGE_MCP_WORKSPACE: 'TRUE' })).toBe(true);
    expect(isWorkspaceEnvEnabled({ WORLD_FORGE_MCP_WORKSPACE: '0' })).toBe(false);
    expect(isWorkspaceEnvEnabled({})).toBe(false);
    expect(parseCliArgs([], { WORLD_FORGE_MCP_WORKSPACE: '1' })).toEqual({
      action: 'serve',
      workspace: true,
      exitCode: 0,
    });
    expect(parseCliArgs([], { WORLD_FORGE_MCP_WORKSPACE: 'true' })).toEqual({
      action: 'serve',
      workspace: true,
      exitCode: 0,
    });
    expect(parseCliArgs([], { WORLD_FORGE_MCP_WORKSPACE: '0' })).toEqual({
      action: 'serve',
      exitCode: 0,
    });

    // Real compiled dist/cli.js with WORLD_FORGE_MCP_WORKSPACE=1 registers all 14 tools
    const envTransport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_PATH],
      cwd: REPO_ROOT,
      env: { ...process.env, WORLD_FORGE_MCP_WORKSPACE: '1' } as Record<string, string>,
      stderr: 'pipe',
    });
    const envClient = new Client(
      { name: 'env-workspace-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    await envClient.connect(envTransport);
    try {
      const { tools } = await envClient.listTools();
      expect(tools).toHaveLength(14);
    } finally {
      await envClient.close();
    }

    // 3. attachStdioLifecycle idempotency across stdin end/close, transport.onclose, SIGINT, SIGTERM, and manual close
    const fakeStdin = new EventEmitter();
    const fakeProcess = new EventEmitter();
    const prevOnClose = vi.fn();
    const fakeTransport: { onclose?: () => void } = { onclose: prevOnClose };
    const closeSpy = vi.fn(async () => {});
    const exitSpy = vi.fn();

    const handle = attachStdioLifecycle({
      server: { close: closeSpy },
      transport: fakeTransport,
      stdin: fakeStdin,
      processObj: fakeProcess,
      exit: exitSpy,
      hardExitMs: DEFAULT_HARD_EXIT_MS,
    });

    expect(fakeStdin.listenerCount('end')).toBe(1);
    expect(fakeStdin.listenerCount('close')).toBe(1);
    expect(fakeProcess.listenerCount('SIGINT')).toBe(1);
    expect(fakeProcess.listenerCount('SIGTERM')).toBe(1);

    // Fire transport.onclose, stdin end/close, SIGINT, SIGTERM, and manual close — server.close runs ONCE
    fakeTransport.onclose?.();
    fakeStdin.emit('end');
    fakeStdin.emit('close');
    fakeProcess.emit('SIGINT');
    fakeProcess.emit('SIGTERM');
    await handle.close();
    await handle.close();

    expect(prevOnClose).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(handle.isClosing).toBe(true);
    expect(fakeStdin.listenerCount('end')).toBe(0);
    expect(fakeStdin.listenerCount('close')).toBe(0);
    expect(fakeProcess.listenerCount('SIGINT')).toBe(0);
    expect(fakeProcess.listenerCount('SIGTERM')).toBe(0);

    // 4. Hard-exit unref'd 4000ms timer fires if server.close() hangs on EOF/signal
    vi.useFakeTimers();
    try {
      const hangStdin = new EventEmitter();
      const hangProcess = new EventEmitter();
      const hangExit = vi.fn();
      const neverClose = vi.fn(() => new Promise<void>(() => {}));

      attachStdioLifecycle({
        server: { close: neverClose },
        stdin: hangStdin,
        processObj: hangProcess,
        exit: hangExit,
      });

      hangStdin.emit('end');
      expect(neverClose).toHaveBeenCalledTimes(1);
      expect(hangExit).not.toHaveBeenCalled();

      vi.advanceTimersByTime(DEFAULT_HARD_EXIT_MS - 1);
      expect(hangExit).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(hangExit).toHaveBeenCalledWith(0);
    } finally {
      vi.useRealTimers();
    }

    // 5. Real spawned dist/cli.js process exits 0 cleanly on stdin EOF
    const eofResult = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string }>(
      (resolvePromise, rejectPromise) => {
        const child = spawn(process.execPath, [CLI_PATH], {
          cwd: REPO_ROOT,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => {
          stderr += chunk;
        });
        const timeout = setTimeout(() => {
          child.kill('SIGKILL');
          rejectPromise(new Error('Spawned dist/cli.js did not exit on stdin EOF within 8000ms'));
        }, 8_000);
        child.once('error', (err) => {
          clearTimeout(timeout);
          rejectPromise(err);
        });
        child.once('exit', (code, signal) => {
          clearTimeout(timeout);
          resolvePromise({ code, signal, stderr });
        });
        // Send valid MCP initialize frame, wait briefly for stdout or close stdin immediately for EOF
        const initMsg = `${JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'eof-proof', version: '1.0.0' },
          },
        })}\n`;
        child.stdout.once('data', () => {
          child.stdin.end();
        });
        child.stdin.write(initMsg);
      },
    );
    expect(eofResult.code).toBe(0);
    expect(eofResult.signal).toBeNull();
    expect(eofResult.stderr).toBe('');
  }, 30_000);

  it('8358254e: zero `as unknown as` casts remain in packages/mcp/src/*.ts and runtime boundary guards validate inputs', async () => {
    const srcDir = resolve(PKG_ROOT, 'src');
    const tsFiles = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    expect(tsFiles.length).toBeGreaterThanOrEqual(6);
    for (const file of tsFiles) {
      const content = readFileSync(resolve(srcDir, file), 'utf8');
      expect(content, `${file} must not contain "as unknown as"`).not.toContain('as unknown as');
    }

    // Boundary type guard unit checks
    expect(isWorldProjectBoundaryCandidate({ id: 'w' })).toBe(true);
    expect(isWorldProjectBoundaryCandidate(null)).toBe(false);
    expect(isWorldProjectBoundaryCandidate([])).toBe(false);

    expect(isUnrealContentPackCandidate({ Meta: { FormatVersion: '1.4.0' } })).toBe(true);
    expect(isUnrealContentPackCandidate({})).toBe(false);
    expect(isUnrealContentPackCandidate({ Meta: [] })).toBe(false);

    expect(isWorldOperation({ type: 'update_zone', zoneId: 'z1', patch: {} })).toBe(true);
    expect(isWorldOperation({ type: 'not_a_real_op' })).toBe(false);
    expect(isWorldOperation(null)).toBe(false);

    // apply_world_operations rejects unknown operation type cleanly at the boundary guard
    const server = createWorldForgeMcpServer({ workspace: true });
    const client = new Client(
      { name: 'op-guard-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [cT, sT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(sT), client.connect(cT)]);
    try {
      const opened = await client.callTool({
        name: 'open_world',
        arguments: { starter: { mode: 'dungeon', id: 'op-guard' }, workspaceId: 'ws-op-guard' },
      });
      const rev = (opened.structuredContent as { revision: string }).revision;

      const badOpRes = await client.callTool({
        name: 'apply_world_operations',
        arguments: {
          workspaceId: 'ws-op-guard',
          expectedRevision: rev,
          operations: [{ type: 'invented_op', foo: 'bar' }],
        },
      });
      expect(badOpRes.isError).toBe(true);
      const body = parseToolJson<{ code: string; opIndex: number; opType: string }>(badOpRes);
      expect(body.code).toBe('INVALID_OPERATION');
      expect(body.opIndex).toBe(0);
      expect(body.opType).toBe('invented_op');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('39ff9050: import_world_forge_pack converts Storyboard OS world-forge-pack into a schema-valid WorldProject usable by validate_world, inspect_world, export_world, and open_world', async () => {
    const server = createWorldForgeMcpServer({ workspace: true });
    const client = new Client(
      { name: 'storyboard-import-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [cT, sT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(sT), client.connect(cT)]);

    const storyboardPack = {
      format: 'world-forge-pack',
      version: 1,
      schemaVersion: '1.1.0',
      projectId: 'sb-chapel-quest',
      source: { kind: 'quest', id: 'sb-chapel-quest', title: 'Chapel Threshold' },
      quest: { id: 'sb-chapel-quest', title: 'Chapel Threshold', description: 'Descent into the flooded crypt.' },
      zones: [
        {
          zoneId: 'zone-chapel',
          label: 'Chapel Threshold',
          mode: 'interior',
          gridBounds: { x: 0, y: 0, width: 12, height: 10 },
          spatial25D: { stratumZIndex: 1, elevationMeters: 4 },
          entityPlacements: [
            { placementId: 'spawn-1', entityKind: 'player_spawn', templateId: 'tpl-hero', localTile: { x: 2, y: 2 } },
            { placementId: 'npc-maren', entityKind: 'npc', templateId: 'tpl-maren', localTile: { x: 4, y: 3 } },
          ],
        },
        {
          zoneId: 'zone-crypt',
          label: 'Flooded Crypt',
          mode: 'dungeon',
          gridBounds: { x: 14, y: 0, width: 12, height: 10 },
          spatial25D: { stratumZIndex: 0, elevationMeters: 0 },
        },
      ],
      encounters: [
        {
          encounterId: 'enc-warden',
          zoneId: 'zone-crypt',
          encounterType: 'combat',
          participantTemplateIds: ['tpl-warden'],
        },
      ],
      gates: [
        {
          gateId: 'gate-crypt',
          fromZoneId: 'zone-chapel',
          toZoneId: 'zone-crypt',
          gateKind: 'stratum_link',
          requiredFlags: ['chapel_entered'],
          bidirectional: true,
        },
      ],
      playerStart: { zoneId: 'zone-chapel', templateId: 'tpl-hero' },
    };

    try {
      // Raw world-forge-pack rejection hint guides agents to import_world_forge_pack
      const rawValidate = await client.callTool({
        name: 'validate_world',
        arguments: { project: storyboardPack },
      });
      expect(rawValidate.isError).toBe(true);
      expect(parseToolJson<{ hint: string }>(rawValidate).hint).toContain('import_world_forge_pack');

      const rawOpen = await client.callTool({
        name: 'open_world',
        arguments: { project: storyboardPack },
      });
      expect(rawOpen.isError).toBe(true);
      expect(parseToolJson<{ hint: string }>(rawOpen).hint).toContain('import_world_forge_pack');

      // Import Storyboard OS pack into a WorldProject
      const importedRes = await client.callTool({
        name: 'import_world_forge_pack',
        arguments: { pack: storyboardPack },
      });
      expect(importedRes.isError).toBeFalsy();
      const imported = importedRes.structuredContent as {
        ok: boolean;
        format: string;
        project: Record<string, unknown>;
        schemaVersion: string;
        lossless: boolean;
        warnings: string[];
        fidelityReport: Record<string, unknown>;
        validation: { valid: boolean; errorCount: number; errors: unknown[] };
      };
      expect(imported.ok).toBe(true);
      expect(imported.format).toBe('world-forge-pack');
      expect(imported.validation.valid).toBe(true);
      expect(imported.validation.errorCount).toBe(0);
      expect(imported.project.id).toBe('sb-chapel-quest');
      expect(imported.fidelityReport).toBeDefined();

      // Downstream MCP tools accept the imported WorldProject seamlessly
      const val = parseToolJson<{ valid: boolean; summary: { projectId: string } }>(
        await client.callTool({ name: 'validate_world', arguments: { project: imported.project } }),
      );
      expect(val.valid).toBe(true);
      expect(val.summary.projectId).toBe('sb-chapel-quest');

      const insp = parseToolJson<{ projectId: string; counts: { zones: number; connections: number } }>(
        await client.callTool({ name: 'inspect_world', arguments: { project: imported.project } }),
      );
      expect(insp.projectId).toBe('sb-chapel-quest');
      expect(insp.counts.zones).toBe(2);
      expect(insp.counts.connections).toBe(1);

      const expGodot = parseToolJson<{ success: boolean; files: Record<string, string> }>(
        await client.callTool({ name: 'export_world', arguments: { project: imported.project, target: 'godot' } }),
      );
      expect(expGodot.success).toBe(true);
      expect(expGodot.files['project.godot']).toContain('Chapel Threshold');

      const expAiRpg = parseToolJson<{ success: boolean }>(
        await client.callTool({ name: 'export_world', arguments: { project: imported.project, target: 'ai-rpg' } }),
      );
      expect(expAiRpg.success).toBe(true);

      const opened = parseToolJson<{ workspaceId: string; projectId: string; validation: { valid: boolean } }>(
        await client.callTool({
          name: 'open_world',
          arguments: { project: imported.project, workspaceId: 'ws-sb-chapel' },
        }),
      );
      expect(opened.workspaceId).toBe('ws-sb-chapel');
      expect(opened.projectId).toBe('sb-chapel-quest');
      expect(opened.validation.valid).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('39ff9050: import_world_forge_pack fails closed on malformed packs, unsupported major versions, and oversized payloads', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'storyboard-import-error-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [cT, sT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(sT), client.connect(cT)]);

    try {
      // Missing required fields
      const malformedRes = await client.callTool({
        name: 'import_world_forge_pack',
        arguments: { pack: { format: 'world-forge-pack', version: 1 } },
      });
      expect(malformedRes.isError).toBe(true);
      const malformedBody = parseToolJson<{ ok: boolean; code: string; errors: unknown[] }>(malformedRes);
      expect(malformedBody.ok).toBe(false);
      expect(malformedBody.code).toBe('INVALID_PACK');
      expect(malformedBody.errors.length).toBeGreaterThan(0);

      // Unsupported major version
      const v2Res = await client.callTool({
        name: 'import_world_forge_pack',
        arguments: {
          pack: {
            format: 'world-forge-pack',
            version: 2,
            schemaVersion: '2.0.0',
            projectId: 'sb-v2',
            source: { kind: 'quest' },
            zones: [{ zoneId: 'z1', gridBounds: { x: 0, y: 0, width: 8, height: 8 } }],
            encounters: [],
            gates: [],
            playerStart: { zoneId: 'z1' },
          },
        },
      });
      expect(v2Res.isError).toBe(true);
      const v2Body = parseToolJson<{ ok: boolean; code: string; message: string }>(v2Res);
      expect(v2Body.ok).toBe(false);
      expect(v2Body.code).toBe('INVALID_PACK');
      expect(v2Body.message).toMatch(/version/i);

      // Oversized payload triggers INPUT_LIMIT_EXCEEDED before importer traversal
      const hugeRes = await client.callTool({
        name: 'import_world_forge_pack',
        arguments: {
          pack: {
            format: 'world-forge-pack',
            blob: 'x'.repeat(MAX_INPUT_BYTES + 16),
          },
        },
      });
      expect(hugeRes.isError).toBe(true);
      expect(parseToolJson<{ code: string }>(hugeRes).code).toBe('INPUT_LIMIT_EXCEEDED');
    } finally {
      await client.close();
      await server.close();
    }
  });
});
