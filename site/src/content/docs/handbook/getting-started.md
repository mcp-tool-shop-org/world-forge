---
title: Getting Started
description: Launch World Forge Studio, validate your first world, and export to Godot 4, AI RPG Engine 4.x, or Unreal Engine 5
sidebar:
  order: 2
---

## First-Run Journey (Indie Developers)

You do not need to clone the monorepo to author and export worlds in World Forge. Go from browser launch to a playable engine pack in four steps:

1. **Launch Browser Studio:** Open **[Launch Studio in Browser](/world-forge/app/)** in any modern desktop browser (zero Node.js or install required) — or run `npx @world-forge/editor` locally with Node.js 22+.
2. **Open a Sample or Starter Kit:** On a clean first visit, the Studio loads *The Chapel Threshold* sample world and offers one-click **Open Chapel Threshold** and **Starter Kits** actions (7 mode-specific kits: dungeon, district, world, ocean, space, interior, and wilderness, or pass `?sample=<id>` / `?kit=<id>` in the URL).
3. **Edit, Validate & Save:** Paint zones, press **`Q`** for the Speed Panel, check the **Deps** and **Review** tabs to clear any structural errors, and press **`Ctrl+S`** (`<project-id>.json`) or **Export → Export Project Bundle** (`.wfproject.json`) for a lossless master copy on disk.
4. **Export to Your Engine:** Open **Export** inside the Studio or invoke one of the standalone export CLIs below to emit your Godot 4 project, AI RPG Engine 4.x `ContentPack`, or Unreal Engine 5 2.5D JSON pack.

:::note[Validation-Blocked Exports & Autosave Recovery]
**Structural errors block engine export** until resolved (89 live checks keep exported scenes valid), while work-in-progress saves (**`Ctrl+S`** / `.wfproject.json`) **always stay available** so you never lose progress. Auto-save writes to browser `localStorage` (~4.5–5 MB per origin, separate in private windows) with 3-version recovery history — always keep a saved `.json` or `.wfproject.json` copy on disk for long-running worlds.
:::

## Zero-Install CLI & MCP Launchers

### Local Studio Server (`npx @world-forge/editor`)

Run the pre-built Studio locally with Node.js 22+ via the `world-forge-editor` CLI:

```bash
npx @world-forge/editor
# Optional flags: --port 5173 (or 0 for ephemeral), --host 127.0.0.1, --no-open, --help, --version
```

### MCP Server (`npx @world-forge/mcp`)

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

### Standalone Engine Export CLIs

Run any exporter outside a monorepo clone without installing dependencies into your project by passing `--package`:

```bash
# Godot 4 playable project (.tscn + project.godot)
npx --package=@world-forge/export-godot world-forge-export-godot my-world.json --out ./GodotPack

# AI RPG Engine 4.x ContentPack + pre-boot conformance check
npx --package=@world-forge/export-ai-rpg world-forge-export my-world.json --out ./pack --conformance

# Unreal Engine 5 2.5D JSON pack (FormatVersion 1.4.0, signed)
npx --package=@world-forge/export-unreal world-forge-export-unreal my-world.json --out ./UnrealPack --sign
```

## Next: Export to Your Engine

Pick the guide matching your runtime target to walk through import, verification, and engine-specific setup:

<div class="wf-handoff-grid not-content">
  <a class="wf-handoff-card" href="/world-forge/handbook/export-godot/">
    <div class="wf-handoff-head">
      <strong>Godot 4</strong>
      <span class="wf-badge-shipped">Turnkey .tscn</span>
    </div>
    <p>Open generated <code>project.godot</code> directly in Godot 4 with collision, navmesh, TileMapLayer, strata, and hazards.</p>
    <span class="wf-handoff-link">Godot Export Pipeline →</span>
  </a>
  <a class="wf-handoff-card" href="/world-forge/handbook/export/">
    <div class="wf-handoff-head">
      <strong>AI RPG Engine 4.x</strong>
      <span class="wf-badge-shipped">ContentPack</span>
    </div>
    <p>Deterministic turn-based simulation packs with SHA-256 manifests, <code>--conformance</code> checks, and round-trip import.</p>
    <span class="wf-handoff-link">AI RPG Export &amp; Import →</span>
  </a>
  <a class="wf-handoff-card" href="/world-forge/handbook/export-unreal/">
    <div class="wf-handoff-head">
      <strong>Unreal Engine 5</strong>
      <span class="wf-badge-external">External loader required</span>
    </div>
    <p>Versioned 2.5D JSON pack (FormatVersion 1.4.0, Z-up cm, HISM hints) for your C++ or Blueprint JSON loader.</p>
    <span class="wf-handoff-link">Unreal Export Pipeline →</span>
  </a>
</div>

---

## Contributor Setup (Monorepo Clone)

Building or extending World Forge's seven workspace packages from source requires a local clone.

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

### Run Tests & Verify Everything

```bash
npm test
npm run verify
```

`npm run verify` runs `npm run build && npm run test && npm run typecheck:dogfood` — the same gate CI runs.

### Using the Published Packages Programmatically

```bash
npm install @world-forge/schema @world-forge/export-ai-rpg @world-forge/export-unreal @world-forge/export-godot
```

Inside a `world-forge` clone, test all three CLIs immediately against the checked-in sample `dogfood/worlds/multi-target-proof.worldforge.json`:

```bash
npx world-forge-export dogfood/worlds/multi-target-proof.worldforge.json --out ./pack
npx world-forge-export --import ./pack --out ./round-trip
npx world-forge-export-unreal dogfood/worlds/multi-target-proof.worldforge.json --out ./UnrealPack
npx world-forge-export-godot dogfood/worlds/multi-target-proof.worldforge.json --out ./GodotPack
```

```typescript
import type { WorldProject } from '@world-forge/schema';
import { validateProject, buildReviewSnapshot } from '@world-forge/schema';
import { exportToEngine } from '@world-forge/export-ai-rpg';
```

The `buildReviewSnapshot()` function generates a complete project health summary including validation, dependency health, content counts, and region/encounter/connection breakdowns — useful for CI checks or pre-export verification.

### Troubleshooting First Run

- **`Cannot find module '@world-forge/schema'` (or missing `dist/`) when launching the editor:** `packages/editor` imports compiled workspace packages via TypeScript project references. Run `npm run build` from the repository root before starting `npm run dev --workspace=packages/editor`.
- **Port `5173` is already in use:** If another Vite server is bound to `5173`, check the terminal output for the fallback port Vite picked (such as `http://localhost:5174`), or choose an explicit port with `npm run dev --workspace=packages/editor -- --port 5180`.
- **`ENOENT: no such file or directory, open 'project.json'` when running an export CLI:** A fresh repository clone has no `project.json` in the root directory until you save a project from the editor (`Ctrl+S`). To verify the CLIs right away in a clone, run against `dogfood/worlds/multi-target-proof.worldforge.json` (or run `npm run dogfood` first).
- **`npm error could not determine executable to run` with standalone `npx world-forge-export*`:** Outside a workspace where `@world-forge/export-*` is installed, `npx` cannot infer the `@world-forge` scope from the unscoped binary name. Pass `npx --package=@world-forge/export-godot world-forge-export-godot ...` (or `@world-forge/export-ai-rpg` / `@world-forge/export-unreal`).
