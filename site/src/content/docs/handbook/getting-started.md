---
title: Getting Started
description: Install, build, and launch the World Forge editor
sidebar:
  order: 2
---

## Launch Studio (Zero Install)

You do not need to clone the monorepo to author worlds in World Forge Studio. Choose either zero-install option:

### 1. In Browser (`/world-forge/app/`)

Open **[Launch Studio in Browser](/world-forge/app/)** directly in any modern desktop browser — no Node.js or install step required.

- **First-run ergonomics:** On a clean first visit (when no `wf-autosave` recovery data exists), the Studio boots ready to explore *The Chapel Threshold* sample world, and the welcome card provides one-click **Open Chapel Threshold** and **Starter Kits** buttons (or pass `?sample=<id>` / `?kit=<id>` in the URL).
- **Saves & persistence:** Auto-save writes to browser `localStorage` (~4.5–5 MB per origin, separate in private windows). Always save lossless master copies to disk via **`Ctrl+S`** (`<project-id>.json`) or **Export → Export Project Bundle** (`.wfproject.json`).

### 2. Local CLI (`npx @world-forge/editor`)

Run the pre-built Studio locally with Node.js 22+ via the `world-forge-editor` CLI:

```bash
npx @world-forge/editor
# Optional flags: --port 5173 (or 0 for ephemeral), --host 127.0.0.1, --no-open, --help, --version
```

### 3. MCP Server (`npx @world-forge/mcp`)

Connect AI agents and MCP clients to World Forge over stdio with zero disk writes, shell calls, or network egress:

```bash
npx @world-forge/mcp
npx @world-forge/mcp --workspace
npx @world-forge/mcp --version
npx @world-forge/mcp --help

# Multi-server discovery with @mcptoolshop/tool-compass (v2.6+): prints JSON to stdout (zero disk writes)
npx @world-forge/mcp compass > compass_config.json
npx @world-forge/mcp compass --workspace > compass_config.json
npx @world-forge/mcp compass --client antigravity --config-path ./compass_config.json
```

Inside the Studio, open the Template Manager anytime to choose a genre template, a sample project, one of 7 **Starter Kits** (one per authoring mode: dungeon, district, world, ocean, space, interior, or wilderness — each with 4 zones, entities, dialogues, encounters, and a player template), or start blank. Custom kits export as `.wfkit.json`, full projects export as `.wfproject.json`, and the **Deps** tab scans all cross-entity references with inline repair buttons.

---

## Contributor Setup (Monorepo Clone)

### Prerequisites

- Node.js 22 or later (`engines.node >=22` in the root and `site/package.json`; building the `site/` docs workspace directly with Astro 7 requires Node 22.23.4+ or Node 24 LTS)
- npm 10 or later

### Install

```bash
git clone https://github.com/mcp-tool-shop-org/world-forge
cd world-forge
npm install
```

### Build

World Forge uses TypeScript project references across its monorepo. A single command builds all packages in dependency order:

```bash
npm run build
```

This runs `tsc --build`, which resolves the dependency graph: schema first, then renderer-2d, export-ai-rpg, export-unreal, and export-godot (all depend on schema), then mcp (depends on schema and the three exporters) and editor (depends on schema, renderer-2d, and the three exporters).

### Launch the Editor from Source

```bash
npm run dev --workspace=packages/editor
```

Open `http://localhost:5173` in your browser.

## Run Tests

```bash
npm test
```

This runs Vitest across all packages. The test suite covers schema validation, the three export pipelines (AI RPG, UE5, Godot), and the editor UI.

## Verify Everything

```bash
npm run verify
```

This runs `npm run build && npm run test && npm run typecheck:dogfood` — the same command CI uses.

## Using the Published Packages

If you want to use World Forge types or the export pipeline in your own project:

```bash
npm install @world-forge/schema @world-forge/export-ai-rpg @world-forge/export-unreal @world-forge/export-godot
```

Pass a `WorldProject` JSON file saved from the editor (`Ctrl+S`, e.g. `my-world.json`) — or, inside a `world-forge` clone, test immediately with the checked-in sample `dogfood/worlds/multi-target-proof.worldforge.json`:

```bash
npx world-forge-export my-world.json --out ./pack
npx world-forge-export --import ./pack --out ./round-trip
npx world-forge-export-unreal my-world.json --out ./UnrealPack
npx world-forge-export-godot my-world.json --out ./GodotPack
```

To invoke an exporter CLI outside the monorepo without installing dependencies into the current project, pass the scoped package name via `--package`:

```bash
npx --package=@world-forge/export-godot world-forge-export-godot my-world.json --out ./GodotPack
```

```typescript
import type { WorldProject } from '@world-forge/schema';
import { validateProject, buildReviewSnapshot } from '@world-forge/schema';
import { exportToEngine } from '@world-forge/export-ai-rpg';
```

The `buildReviewSnapshot()` function generates a complete project health summary including validation, dependency health, content counts, and region/encounter/connection breakdowns — useful for CI checks or pre-export verification.

## Troubleshooting First Run

- **`Cannot find module '@world-forge/schema'` (or missing `dist/`) when launching the editor:** `packages/editor` imports compiled workspace packages via TypeScript project references. Run `npm run build` from the repository root before starting `npm run dev --workspace=packages/editor`.
- **Port `5173` is already in use:** If another Vite server is bound to `5173`, check the terminal output for the fallback port Vite picked (such as `http://localhost:5174`), or choose an explicit port with `npm run dev --workspace=packages/editor -- --port 5180`.
- **`ENOENT: no such file or directory, open 'project.json'` when running an export CLI:** A fresh repository clone has no `project.json` in the root directory until you save a project from the editor (`Ctrl+S`). To verify the CLIs right away in a clone, run against `dogfood/worlds/multi-target-proof.worldforge.json` (or run `npm run dogfood` first).
- **`npm error could not determine executable to run` with standalone `npx world-forge-export*`:** Outside a workspace where `@world-forge/export-*` is installed, `npx` cannot infer the `@world-forge` scope from the unscoped binary name. Pass `npx --package=@world-forge/export-godot world-forge-export-godot ...` (or `@world-forge/export-ai-rpg` / `@world-forge/export-unreal`).
