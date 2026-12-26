// mcp-server.test.ts — Real-boundary stdio tests for @world-forge/mcp

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SCHEMA_VERSION } from '@world-forge/schema';
import { GODOT_PACK_FORMAT_VERSION } from '@world-forge/export-godot';
import { UNREAL_PACK_FORMAT_VERSION } from '@world-forge/export-unreal';
import {
  buildGodotFileMap,
  buildUnrealFileMap,
  checkJsonPayloadBounds,
  MAX_COLLECTION_ITEMS,
  MAX_INPUT_BYTES,
  MAX_OBJECT_DEPTH,
  MAX_STRING_ARG_LENGTH,
  MAX_TOTAL_NODES,
  runToolSafely,
  unwrapProjectInput,
} from '../server.js';
import {
  createStarterWorld,
  createWorldForgeMcpServer,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  parseCliArgs,
  runCli,
  STARTER_MODE_INPUTS,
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

  it('--help and -h print usage and all 7 tool names', () => {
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

  it('listTools() returns all 7 tools with explicit boolean annotations on every tool', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([...WORLD_FORGE_MCP_TOOLS].sort());
    expect(tools).toHaveLength(7);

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
    expect(aiRpg.diagnostics.contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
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
      expect(tools).toHaveLength(7);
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

  it('exercises all 7 tools in-process via InMemoryTransport including normalize, presentation advisories, and export options', async () => {
    const server = createWorldForgeMcpServer();
    const client = new Client(
      { name: 'in-memory-test-client', version: MCP_SERVER_VERSION },
      { capabilities: {} },
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(7);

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
      // One-way export packs
      { Meta: { FormatVersion: '1.4.0' }, Zones: [] },
      { worldSceneTscn: '[gd_scene]' },
      { contentPack: { zones: [] } },
      { packMeta: {}, manifest: {} },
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

      for (const toolName of ['validate_world', 'inspect_world', 'export_world'] as const) {
        for (const bad of [kitBundle, altKitBundle]) {
          const res = await client.callTool({
            name: toolName,
            arguments: toolName === 'export_world' ? { project: bad, target: 'ai-rpg' } : { project: bad },
          });
          expect(res.isError, `${toolName} must reject kit bundle`).toBe(true);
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

      // Throwing getter on a nested object survives Zod's top-level z.record clone
      // and fires inside the tool handler itself, verifying runToolSafely catches it.
      const meta = {};
      Object.defineProperty(meta, 'FormatVersion', {
        enumerable: true,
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
