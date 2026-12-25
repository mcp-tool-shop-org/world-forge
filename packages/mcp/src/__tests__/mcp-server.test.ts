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
      for (const toolName of WORLD_FORGE_MCP_TOOLS) {
        expect(stdout).toContain(toolName);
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
      files: Record<string, string>;
      diagnostics: { contentHash: string; fileCount: number };
    }>(aiRpgRes);
    expect(aiRpg.success).toBe(true);
    expect(aiRpg.target).toBe('ai-rpg');
    expect(aiRpg.pack.schemaVersion).toBe(SCHEMA_VERSION);
    expect(aiRpg.pack._debug).toBeDefined();
    expect(aiRpg.diagnostics.contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(Object.keys(aiRpg.files).sort()).toEqual([
      'content-pack.json',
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
