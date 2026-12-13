<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/assets/logo.png" alt="World Forge" width="400">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@world-forge/mcp"><img src="https://img.shields.io/npm/v/@world-forge/mcp.svg" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

# @world-forge/mcp

Pure in-memory [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) stdio server for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — scaffold, validate, inspect, export (`ai-rpg`, `godot`, `unreal`), migrate, and diff 2D/2.5D worlds with zero filesystem writes, zero shell execution, and zero network access.

## Quick Start

```bash
# Run directly over stdio (Node 22+)
npx @world-forge/mcp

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

### Progressive Multi-Server Discovery (`tool-compass` v2.6+)

When running `@world-forge/mcp` alongside sibling creative, narrative, voice, music, and local-LLM servers (`@storyboard-os/mcp`, `@mcptoolshop/voice-soundboard-mcp`, `@mcptoolshop/sensor-humor`, `@mcptoolshop/ai-jam-sessions`, `ollama-intern-mcp`), emit a [`@mcptoolshop/tool-compass`](https://github.com/mcp-tool-shop-org/tool-compass) semantic gateway manifest directly to `stdout` (zero disk writes):

```bash
# Creative Worlds bundle (world + storyboard + voice + humor + intern)
npx @world-forge/mcp compass > compass_config.json

# Intel AI Boost NPU embedder (npu-serve at 127.0.0.1:11491) or solo mode
npx @world-forge/mcp compass --embedder npu > compass_config.json
npx @world-forge/mcp compass --mode solo > compass_config.json

# Emit ready-to-paste MCP client snippet (claude | antigravity | cursor | vscode)
npx @world-forge/mcp compass --client antigravity --config-path ./compass_config.json
```

## Tools (7 Read-Only In-Memory Tools)

Every tool declares explicit MCP annotations:
`{ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }`.

| Tool | Purpose |
|---|---|
| `validate_world` | Validates a `WorldProject` JSON via `@world-forge/schema` (`validateProject`) and returns structured errors, advisory/presentation warnings, and health summary. |
| `inspect_world` | Returns `schemaVersion`, authoring `mode`, counts and IDs across zones/districts/connections/entities/encounters/dialogues/regions, and per-target export readiness. |
| `list_export_targets` | Lists supported export targets (`ai-rpg`, `godot`, `unreal`), versions, capabilities, and emitted artifact shapes. |
| `export_world` | Compiles a `WorldProject` JSON purely in-memory to `ai-rpg`, `godot`, or `unreal`, returning the generated file map, pack JSON, warnings, and fidelity diagnostics. |
| `migrate_unreal_pack` | Migrates an `UnrealContentPack` JSON forward in-memory (default `1.4.0`) via `migrateUnrealPack`. |
| `diff_unreal_packs` | Computes a structural in-memory diff between two `UnrealContentPack` JSON objects via `diffPacks`. |
| `create_starter_world` | Scaffolds a schema-valid, three-exporter-ready starter `WorldProject` JSON for `dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, or `interior`. |

## Security & Trust Boundary

- **Zero disk writes:** All validation, compilation, migration, and diffing runs purely in memory.
- **Zero shell execution:** No child processes are spawned by any tool.
- **Zero network egress:** No external HTTP calls, telemetry, or analytics.
- **Clean stdio framing:** `stdout` carries strictly MCP JSON-RPC frames; startup or runtime errors write only to `stderr`.

## License

MIT
