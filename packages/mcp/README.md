<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/assets/logo.png" alt="World Forge" width="400">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@world-forge/mcp"><img src="https://img.shields.io/npm/v/@world-forge/mcp.svg" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

# @world-forge/mcp

Pure in-memory [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) stdio server for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — scaffold, validate, inspect, slice, patch, export (`ai-rpg`, `godot`, `unreal`), migrate, and diff 2D/2.5D worlds with zero filesystem writes, zero shell execution, and zero network access.

## Quick Start

```bash
# Run directly over stdio (Node 22+, default 8 stateless read-only tools)
npx @world-forge/mcp

# Opt in to bounded in-memory workspace session tools (14 tools total, still zero disk I/O)
npx @world-forge/mcp --workspace

# Check version or usage
npx @world-forge/mcp --version
npx @world-forge/mcp --help
```

### MCP Client Configuration

```json
{
  "mcpServers": {
    "world-forge": {
      "command": "npx",
      "args": ["-y", "@world-forge/mcp"]
    }
  }
}
```

Append `"--workspace"` to `"args"` when your agent wants stateful multi-turn world editing in memory (`open_world` → `get_world_slice` → `apply_world_operations` → `export_workspace`).

### Progressive Multi-Server Discovery (`tool-compass` v2.6+)

When running `@world-forge/mcp` alongside sibling creative, narrative, voice, music, and local-LLM servers (`@storyboard-os/mcp`, `@mcptoolshop/voice-soundboard-mcp`, `@mcptoolshop/sensor-humor`, `@mcptoolshop/ai-jam-sessions`, `ollama-intern-mcp`), emit a [`@mcptoolshop/tool-compass`](https://github.com/mcp-tool-shop-org/tool-compass) semantic gateway manifest directly to `stdout` (zero disk writes):

```bash
# Creative Worlds bundle (world + storyboard + voice + humor + intern; add --workspace for 13-tool session mode)
npx @world-forge/mcp compass > compass_config.json
npx @world-forge/mcp compass --workspace > compass_config.json

# Intel AI Boost NPU embedder (npu-serve at 127.0.0.1:11491) or solo mode
npx @world-forge/mcp compass --embedder npu > compass_config.json
npx @world-forge/mcp compass --mode solo > compass_config.json

# Emit ready-to-paste MCP client snippet (claude | antigravity | cursor | vscode)
npx @world-forge/mcp compass --client antigravity --config-path ./compass_config.json
```

## Tools

Every tool declares a Zod v4 `outputSchema`, returns typed `structuredContent` alongside JSON text content, and carries truthful static MCP `annotations`.

### Default Stateless Tools (8 Read-Only In-Memory Tools)

Annotations: `{ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }`.

| Tool | Purpose |
|---|---|
| `validate_world` | Validates a `WorldProject` (or `.wfproject.json` `ProjectBundle`) JSON via `@world-forge/schema` (`validateProject`) and returns structured errors, advisory/presentation warnings, and health summary. |
| `inspect_world` | Returns `schemaVersion`, synchronous SHA-256 `revision`, authoring `mode`, counts and IDs across zones/districts/connections/entities/encounters/dialogues/regions, and per-target export readiness. |
| `list_export_targets` | Lists supported export targets (`ai-rpg`, `godot`, `unreal`), versions, capabilities, and emitted artifact shapes. |
| `export_world` | Compiles a `WorldProject` JSON purely in-memory to `ai-rpg`, `godot`, or `unreal`, supporting `responseMode` (`full \| files \| pack \| summary`) and AI RPG `semanticPolicy`. |
| `migrate_unreal_pack` | Migrates an `UnrealContentPack` JSON forward in-memory (default `1.4.0`) via `migrateUnrealPack`. |
| `diff_unreal_packs` | Computes a structural in-memory diff between two `UnrealContentPack` JSON objects via `diffPacks`. |
| `create_starter_world` | Scaffolds a schema-valid, three-exporter-ready starter `WorldProject` JSON (with SHA-256 `revision`) for `dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, or `interior`. |
| `import_world_forge_pack` | Converts a Storyboard OS `world-forge-pack` (v1.x) JSON payload purely in-memory into a schema-valid `WorldProject` with a structured `FidelityReport` and warnings. |

### Opt-In `--workspace` Session Tools (+6 Bounded In-Memory Tools)

Enabled via `world-forge-mcp --workspace` or `createWorldForgeMcpServer({ workspace: true })`. Holds up to 16 LRU-bounded workspaces in process memory (`openWorldHint: false`, zero disk/subprocess/network I/O):

| Tool | Purpose |
|---|---|
| `open_world` | Loads a `WorldProject`, `ProjectBundle`, or mode starter into an in-memory workspace session and returns `workspaceId` + initial `sha256:...` `revision`. |
| `get_world_slice` | Queries targeted slices (`zones`, `districts`, `entities`, `dialogues`, neighbors) with pagination so agents inspect large worlds without full-document round-trips. |
| `apply_world_operations` | Applies atomic `WorldOperation[]` batches with optional `expectedRevision` optimistic concurrency and all-or-nothing validation rollback. |
| `diff_workspace` | Computes a semantic diff of an open workspace against its initial baseline, a retained revision, another workspace, or an inline `WorldProject`. |
| `export_workspace` | Compiles an open workspace in-memory (`ai-rpg`, `godot`, or `unreal`, with `responseMode` and `semanticPolicy`) and stores a bounded export receipt. |
| `close_workspace` | Evicts an open workspace (`destructiveHint: true` in session memory only) and frees its revision history and retained exports. |

## Security & Trust Boundary

- **Zero disk writes:** All validation, compilation, migration, and diffing runs purely in memory.
- **Zero shell execution:** No child processes are spawned by any tool.
- **Zero network egress:** No external HTTP calls, telemetry, or analytics.
- **Clean stdio framing:** `stdout` carries strictly MCP JSON-RPC frames; startup or runtime errors write only to `stderr`.

## License

MIT
