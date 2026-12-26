#!/usr/bin/env node
// cli.ts — Stdio CLI entrypoint for @world-forge/mcp

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  createWorldForgeMcpServer,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  WORLD_FORGE_MCP_TOOLS,
  type WorldForgeMcpServerOptions,
} from './server.js';
import { WORLD_FORGE_WORKSPACE_TOOLS } from './workspace-tools.js';
import { runCompassCliArgs } from './compass.js';

export interface ParsedCliArgs {
  action: 'serve' | 'compass' | 'version' | 'help' | 'error';
  workspace?: boolean;
  message?: string;
  exitCode: number;
}

export interface StartWorldForgeMcpServerOptions extends WorldForgeMcpServerOptions {
  transport?: Transport;
  registerSignals?: boolean;
}

export const CLI_HELP_TEXT = `${MCP_SERVER_NAME} ${MCP_SERVER_VERSION}

Pure in-memory MCP stdio server for World Forge (zero filesystem writes,
zero shell execution, zero network access).

Usage:
  world-forge-mcp                    Start the MCP server over stdio (default, 7 stateless tools)
  world-forge-mcp --workspace        Enable opt-in bounded in-memory workspace session tools (13 tools)
  world-forge-mcp compass [options]  Emit Tool Compass (v2.6+) gateway or client JSON to stdout
  world-forge-mcp --version          Print server version and exit 0
  world-forge-mcp --help             Print this help text and exit 0

Registered read-only MCP tools (${WORLD_FORGE_MCP_TOOLS.length}):
  - validate_world        Validate a WorldProject JSON via @world-forge/schema
  - inspect_world         Summarize schemaVersion, mode, counts, IDs, and readiness
  - list_export_targets   List ai-rpg, godot, and unreal targets and capabilities
  - export_world          Compile a WorldProject in-memory to ai-rpg, godot, or unreal
  - migrate_unreal_pack   Migrate an UnrealContentPack JSON forward to 1.4.0
  - diff_unreal_packs     Diff two UnrealContentPack JSON objects in-memory
  - create_starter_world  Scaffold a schema-valid starter WorldProject for any mode

Opt-in --workspace session tools (+${WORLD_FORGE_WORKSPACE_TOOLS.length}, purely in-memory):
  - open_world              Load a WorldProject, ProjectBundle, or starter world into a session
  - get_world_slice         Query targeted slices (zones/districts/entities/dialogues) with pagination
  - apply_world_operations  Apply atomic revisioned WorldOperations with expectedRevision guard
  - diff_workspace          Diff an open workspace against initial baseline, revision, workspace, or project
  - export_workspace        Compile an open workspace in-memory and store a bounded export receipt
  - close_workspace         Evict an open workspace and free its history and retained exports

Tip: Pairing World Forge with sibling MCP servers (Storyboard OS, Voice Soundboard,
Sensor Humor, AI Jam Sessions, Ollama Intern)? Run "world-forge-mcp compass --help"
to generate a @mcptoolshop/tool-compass progressive semantic gateway manifest.
`;

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  if (argv[0] === 'compass') {
    return runCompassCliArgs(argv.slice(1));
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    return {
      action: 'version',
      message: `${MCP_SERVER_NAME} ${MCP_SERVER_VERSION}\n`,
      exitCode: 0,
    };
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    return {
      action: 'help',
      message: CLI_HELP_TEXT,
      exitCode: 0,
    };
  }
  let workspace = false;
  const unknown: string[] = [];
  for (const arg of argv) {
    if (arg.length === 0) continue;
    if (arg === '--workspace') {
      workspace = true;
    } else {
      unknown.push(arg);
    }
  }
  if (unknown.length > 0) {
    return {
      action: 'error',
      message: `[world-forge-mcp] unknown argument(s): ${unknown.join(', ')}\nRun "world-forge-mcp --help" for usage.\n`,
      exitCode: 2,
    };
  }
  return workspace
    ? { action: 'serve', workspace: true, exitCode: 0 }
    : { action: 'serve', exitCode: 0 };
}

const handledStreams = new WeakSet<NodeJS.WritableStream>();

function handleStreamError(err: NodeJS.ErrnoException): void {
  if (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED') {
    return;
  }
  throw err;
}

function attachStdioErrorHandlers(
  stdout: NodeJS.WritableStream = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
): void {
  if (!handledStreams.has(stdout)) {
    stdout.on('error', handleStreamError);
    handledStreams.add(stdout);
  }
  if (!handledStreams.has(stderr)) {
    stderr.on('error', handleStreamError);
    handledStreams.add(stderr);
  }
}

export async function startWorldForgeMcpServer(
  options?: StartWorldForgeMcpServerOptions,
): Promise<{ close: () => Promise<void> }> {
  attachStdioErrorHandlers();
  const server = createWorldForgeMcpServer({
    workspace: options?.workspace,
    workspaceLimits: options?.workspaceLimits,
    workspaceNow: options?.workspaceNow,
    workspaceEvictLruOnCapacity: options?.workspaceEvictLruOnCapacity,
    maxToolInputElements: options?.maxToolInputElements,
    prettyJson: options?.prettyJson,
  });
  const transport = options?.transport ?? new StdioServerTransport();

  let closed = false;
  let onSigInt: (() => void) | undefined;
  let onSigTerm: (() => void) | undefined;

  const detachSignals = () => {
    if (onSigInt) {
      process.off('SIGINT', onSigInt);
      onSigInt = undefined;
    }
    if (onSigTerm) {
      process.off('SIGTERM', onSigTerm);
      onSigTerm = undefined;
    }
  };

  const closeServer = async () => {
    if (closed) return;
    closed = true;
    detachSignals();
    try {
      await server.close();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[world-forge-mcp] warning: error during shutdown: ${msg}\n`);
    }
  };

  if (options?.registerSignals !== false) {
    const shutdown = async () => {
      await closeServer();
      process.exit(0);
    };
    onSigInt = () => {
      void shutdown();
    };
    onSigTerm = () => {
      void shutdown();
    };
    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);
  }

  try {
    await server.connect(transport);
  } catch (err) {
    detachSignals();
    throw err;
  }
  return { close: closeServer };
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
  options?: { transport?: Transport; registerSignals?: boolean },
): Promise<{ action: ParsedCliArgs['action']; exitCode: number; close?: () => Promise<void> }> {
  attachStdioErrorHandlers();
  const parsed = parseCliArgs(argv);
  if (parsed.action === 'version' || parsed.action === 'help' || parsed.action === 'compass') {
    process.stdout.write(parsed.message ?? '');
    return { action: parsed.action, exitCode: parsed.exitCode };
  }
  if (parsed.action === 'error') {
    process.stderr.write(parsed.message ?? '');
    return { action: parsed.action, exitCode: parsed.exitCode };
  }

  const started = await startWorldForgeMcpServer({
    workspace: parsed.workspace,
    transport: options?.transport,
    registerSignals: options?.registerSignals,
  });
  return { action: 'serve', exitCode: 0, close: started.close };
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) return false;
  const thisFile = fileURLToPath(import.meta.url);
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(thisFile);
  } catch {
    return resolve(process.argv[1]) === resolve(thisFile);
  }
}

if (isExecutedDirectly()) {
  runCli().then(
    ({ action, exitCode }) => {
      // Set exitCode rather than calling process.exit() so Node drains piped stdout/stderr cleanly.
      if (action !== 'serve' || exitCode !== 0) {
        process.exitCode = exitCode;
      }
    },
    (err) => {
      const msg = err instanceof Error ? err.stack ?? err.message : String(err);
      process.stderr.write(`[world-forge-mcp] fatal error: ${msg}\n`);
      process.exitCode = 1;
    },
  );
}
