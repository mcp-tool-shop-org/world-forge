---
title: Welcome to World Forge
description: 2D / 2.5D world authoring studio for Godot 4, AI RPG Engine, and Unreal Engine 5
sidebar:
  order: 1
---

World Forge is a 2D / 2.5D world authoring studio that produces complete content packs for [ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine), [Unreal Engine 5](https://www.unrealengine.com/), and [Godot 4](https://godotengine.org/). You paint zones on a canvas, define districts and factions, place entities with stats and AI profiles, author branching dialogue trees, then export everything as a validated content pack ready for your engine of choice.

<div class="wf-cta-row not-content">
  <a href="/world-forge/app/" class="wf-btn-primary">Launch Studio in Browser</a>
  <a href="/world-forge/#inspector" class="wf-btn-secondary">Try Live World Inspector</a>
  <a href="/world-forge/handbook/getting-started/" class="wf-btn-secondary">Getting Started Guide</a>
</div>

<figure class="wf-figure not-content">
  <img src="/world-forge/screenshots/editor-canvas.jpg" alt="World Forge editor with the Chapel Threshold sample open and the Speed Panel showing actions for a zone" width="1440" height="900" loading="lazy" decoding="async" />
  <figcaption>
    <span>World Forge 2D / 2.5D canvas showing <em>The Chapel Threshold</em> sample world, floating Speed Panel (<code>Q</code>), and Zone Properties inspector.</span>
    <a href="/world-forge/app/">Launch Studio →</a>
  </figcaption>
</figure>

## Launch World Forge Studio (Zero Install)

Start authoring immediately without cloning the repository:

1. **In Browser — [Launch Studio in Browser](/world-forge/app/):** Opens the live web Studio directly at `/world-forge/app/`. Fresh sessions boot cleanly with *The Chapel Threshold* sample world and one-click **Open Chapel Threshold** / **Starter Kits** actions (or append `?sample=<id>` / `?kit=<id>`), while preserving any existing `localStorage` autosave recovery session. Save lossless master copies to disk anytime via **`Ctrl+S`** (`.json`) or **Export → Export Project Bundle** (`.wfproject.json`).
2. **Local CLI (`npx @world-forge/editor`):** Requires Node.js 22+ — launches the pre-built `world-forge-editor` static server on your machine (`--port <n>`, `--host <addr>`, `--no-open`).

*(Want to build or hack on the seven-package monorepo from source? See [Getting Started](/world-forge/handbook/getting-started/#contributor-setup-monorepo-clone).)*

## Three Peer Export Lanes

World Forge exports authored worlds to three independent runtime pipelines — pick the lane that matches your engine:

| Export Lane | Output Artifact | How It Runs |
|-------------|-----------------|-------------|
| **Godot 4** (`@world-forge/export-godot`) | Turnkey Godot 4 project directory (`project.godot`, playable `world.tscn` with collision, navmesh, `Camera2D`, `TileMapLayer`, vertical strata, hazards, and `scripts/player.gd`) | Open `project.godot` directly in [Godot 4](https://godotengine.org/) (**File → Open Project**) and press **Run**. Guide: [Godot Export Pipeline](/world-forge/handbook/export-godot/). |
| **AI RPG Engine 4.x** (`@world-forge/export-ai-rpg`) | Simulation `ContentPack` + `GameManifest` (`engineVersion >=4.0.0 <5.0.0`) covering zones, districts, entities, items, encounters, dialogues, builds, and progression | Load in **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** 4.x for headless or CLI turn-based simulation, or pair with the optional **[ai-rpg-stage](https://github.com/mcp-tool-shop-org/ai-rpg-stage)** dimetric Godot 4 client (advanced multi-repo contract on [Authoring levers](/world-forge/handbook/levers/)). Guide: [AI RPG Export & Import](/world-forge/handbook/export/). |
| **Unreal Engine 5** (`@world-forge/export-unreal`) | Versioned, optionally SHA-256-signed 2.5D `UnrealContentPack` JSON directory (Z-up cm zone/district DataAsset JSON, actor/spawn/parallax/tile/prop/hazard/strata manifests, streaming & World Partition hints) | **External loader required:** parse in your [Unreal Engine 5](https://www.unrealengine.com/) project using your own C++ or Blueprint JSON loader (no UE5 plugin is bundled in this repo). Guide: [Unreal Export Pipeline](/world-forge/handbook/export-unreal/). |

New to World Forge? Start with [Getting Started](/world-forge/handbook/getting-started/) and the [Beginner's Guide](/world-forge/handbook/beginners/).

## What World Forge Does

### World & Canvas
- **Authoring modes:** Choose dungeon, district, world, ocean, space, interior, or wilderness to adapt grid size, connection vocabulary, validation, and guide text to your world's scale.
- **Spatial zones & connections:** Paint zones on a 2D grid with neighbors, exits, light, noise, and 12 connection kinds (passage, door, stairs, road, portal, secret, hazard, channel, route, docking, warp, trail).
- **Tiles & interiors:** Image-backed tilesets (sliced by row/column) with a colored-rect fallback, drag brush, layers, per-tile `"Solid"` wall collision, and interior prop placement.
- **Asset manifest:** Manage portraits, sprites, backgrounds, icons, and tilesets with typed bindings and `Assets → Canvas` drag-and-drop background binding.

### Gameplay & World Modeling
- **Districts, entities & items:** Define faction control and economy profiles; place NPCs, enemies, merchants, quest givers, companions, and bosses with stats, resources, AI profiles, and typed items.
- **Branching dialogues:** Author conversation trees with conditions, effects, and dialogue starter templates (`Dialogue → From Template…`).
- **Towns & vertical strata:** Place market nodes, crafting stations, enterable buildings, service hubs, and strongholds across discrete vertical strata linked by stairs, ladders, and elevators.
- **Typed hazards & party gates:** Share damage/status/instakill/ignite hazard definitions per zone and gate entries on party level, size, items, flags, members, or classes with authored lock reasons.

### Productivity & Validation
- **Speed Panel (`Q`) & fuzzy search (`Ctrl+K`):** Floating four-band command palette with Quick Fix row, pinned favorites/macros, recent strip, scope chips, tiered RPG search, and hierarchical Objects tree.
- **Canvas ergonomics:** Multi-select, box-select, drag-move, `Ctrl+D` duplicate, `Ctrl+C/V` with ID remapping, minimap, viewport culling, batch entity placement, zone layout templates, dark/light Studio theme, and 30-second autosave with 3-version recovery.
- **Live validation & repair:** 89 structural checks, a **Deps** tab scanning broken/mismatched/orphaned references with one-click repair, and a **Review** tab with project health summaries (Markdown/JSON).

### Export & Round-Trip
- **Three engine pipelines:** Export validated content packs targeting Godot 4, AI RPG Engine 4.x, or Unreal Engine 5 with per-target readiness badges and post-download receipts.
- **Round-trip import & semantic diff:** Import `ContentPack` or `ExportResult` JSON with structured fidelity reporting and inspect exact additions, removals, and modifications.
- **Starter kits & bundles:** Start from 7 built-in mode-specific kits (`.wfkit.json`) and share portable `.wfproject.json` project bundles with full dependency metadata.

## Packages

World Forge is a monorepo with seven packages:

- `@world-forge/schema` — TypeScript types, validation, and the `WorldProject` container
- `@world-forge/export-ai-rpg` — AI RPG Engine conversion pipeline and CLI tool
- `@world-forge/export-unreal` — Unreal Engine 5 export pipeline with 2.5D support, signing, and CLI
- `@world-forge/export-godot` — Godot 4 export pipeline with `.tscn` scene generation
- `@world-forge/mcp` — Pure in-memory MCP stdio server (`npx @world-forge/mcp`) with 7 stateless read-only tools, 6 opt-in `--workspace` in-memory session tools, and typed `structuredContent`
- `@world-forge/renderer-2d` — PixiJS 2D canvas with pan, zoom, overlays, and minimap
- `@world-forge/editor` — React 19 web app with Zustand state management, auto-save, undo labels, and dark/light theme
