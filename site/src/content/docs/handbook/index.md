---
title: Welcome to World Forge
description: 2D / 2.5D world authoring studio for Godot 4, AI RPG Engine, and Unreal Engine 5
sidebar:
  order: 1
---

World Forge is a 2D / 2.5D world authoring studio that produces complete content packs for [ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine), [Unreal Engine 5](https://www.unrealengine.com/), and [Godot 4](https://godotengine.org/). You paint zones on a canvas, define districts and factions, place entities with stats and AI profiles, author branching dialogue trees, then export everything as a validated content pack ready for your engine of choice.

<img src="/world-forge/screenshots/editor-canvas.jpg" alt="World Forge editor with the Chapel Threshold sample open and the Speed Panel showing actions for a zone" width="1440" height="900" loading="lazy" decoding="async" />

## Launch World Forge Studio (Zero Install)

Start authoring immediately without cloning the repository:

1. **In Browser — [Launch Studio in Browser](/world-forge/app/):** Opens the live web Studio directly at `/world-forge/app/`. Fresh sessions boot cleanly with *The Chapel Threshold* sample world and one-click **Open Chapel Threshold** / **Starter Kits** actions (or append `?sample=<id>` / `?kit=<id>`), while preserving any existing `localStorage` autosave recovery session. Save lossless master copies to disk anytime via **`Ctrl+S`** (`.json`) or **Export → Export Project Bundle** (`.wfproject.json`).
2. **Local CLI (`npx @world-forge/editor`):** Requires Node.js 22+ — launches the pre-built `world-forge-editor` static server on your machine (`--port <n>`, `--host <addr>`, `--no-open`).

*(Want to build or hack on the seven-package monorepo from source? See [Getting Started](/world-forge/handbook/getting-started/).)*

## Three Peer Export Lanes

World Forge exports authored worlds to three independent runtime pipelines — pick the lane that matches your engine:

| Export Lane | Output Artifact | How It Runs |
|-------------|-----------------|-------------|
| **Godot 4** (`@world-forge/export-godot`) | Turnkey Godot 4 project directory (`project.godot`, playable `world.tscn` with collision, navmesh, `Camera2D`, `TileMapLayer`, vertical strata, hazards, and `scripts/player.gd`) | Open `project.godot` directly in [Godot 4](https://godotengine.org/) (**File → Open Project**) and press **Run**. Guide: [Godot Export Pipeline](/world-forge/handbook/export-godot/). |
| **AI RPG Engine 4.x** (`@world-forge/export-ai-rpg`) | Simulation `ContentPack` + `GameManifest` (`engineVersion >=4.0.0 <5.0.0`) covering zones, districts, entities, items, encounters, dialogues, builds, and progression | Load in **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** 4.x for headless or CLI turn-based simulation, or pair with the optional **[ai-rpg-stage](https://github.com/mcp-tool-shop-org/ai-rpg-stage)** dimetric Godot 4 client (advanced multi-repo contract on [Authoring levers](/world-forge/handbook/levers/)). Guide: [AI RPG Export & Import](/world-forge/handbook/export/). |
| **Unreal Engine 5** (`@world-forge/export-unreal`) | Versioned, optionally SHA-256-signed 2.5D `UnrealContentPack` JSON directory (Z-up cm zone/district DataAsset JSON, actor/spawn/parallax/tile/prop/hazard/strata manifests, streaming & World Partition hints) | Parse in your [Unreal Engine 5](https://www.unrealengine.com/) project using your own C++ or Blueprint JSON loader (no UE5 plugin is bundled in this repo). Guide: [Unreal Export Pipeline](/world-forge/handbook/export-unreal/). |

New to World Forge? Start with [Getting Started](/world-forge/handbook/getting-started/) and the [Beginner's Guide](/world-forge/handbook/beginners/).

## What World Forge Does

- **Choose an authoring mode** — dungeon, district, world, ocean, space, interior, or wilderness — to adapt grid size, connection vocabulary, validation, and guide text to your world's scale
- **Paint zones** on a 2D spatial grid with neighbors, exits, light, noise, hazards
- **Connect zones** with bidirectional or one-way links using 12 connection kinds (passage, door, stairs, road, portal, secret, hazard, channel, route, docking, warp, trail)
- **Define districts** with faction control, economy profiles, base metrics
- **Place entities** — NPCs, enemies, merchants, quest givers, companions, bosses — with stats, resources, AI profiles
- **Author dialogues** — branching conversation trees with conditions and effects
- **Place items** with slot, rarity, stat modifiers, and granted verbs
- **Manage assets** — portraits, sprites, backgrounds, icons, and tilesets in a typed manifest with kind-specific bindings to zones, entities, and items
- **Paint tiles and dress interiors** — image-backed tilesets (sliced by row/column) with a colored-rect fallback, a drag brush, layers, and a per-tile "Solid" toggle that becomes real wall collision on export; plus prop placement for interior detailing
- **Author towns** — market nodes (supply categories, price modifier, contraband) and crafting stations per zone, plus buildings (enterable footprints that link to an interior zone), service hubs, and fortified strongholds
- **Model the world vertically** — discrete strata (surface / underground / sky, or building floors) with signed order, z-range, and inter-layer visibility, connected by stairs, ladders, and elevators
- **Author typed hazards** — a shared library of damage / status / instakill / ignite effects with trigger timing, terrain move-cost, passability, and weather gating, referenced per zone
- **Gate zones on party state** — block or advise entry on party level, party size, items, flags, specific members, or classes, with an authored reason so a locked door explains itself
- **Search & browse** — Ctrl+K fuzzy search across all object types with recent history, hierarchical Objects tree panel
- **Select & edit** — multi-select, box-select, drag-move, Ctrl+D duplicate, Ctrl+C/V copy-paste with ID remapping
- **Canvas tools** — minimap, viewport culling, connection preview, context menu, per-object visibility, performance stats overlay
- **Auto-save** — 30-second throttled auto-save with 3-version recovery history
- **Batch operations & templates** — zone merge (via Speed Panel / context menu), zone layout templates (`Presets → Layouts`), dialogue starter templates (`Dialogue → From Template…`), batch entity placement (`Entity Properties → Batch Place…` in grid, random, or circle patterns), and `Assets → Canvas` drag-and-drop background binding
- **Theme** — dark/light mode toggle with localStorage persistence
- **Export** a validated content pack targeting AI RPG Engine, Unreal Engine 5, or Godot 4 — with per-target readiness badges, configurable options, and post-download receipts
- **Import** from ContentPack or ExportResult JSON with structured fidelity reporting and repair suggestions
- **Track changes** with semantic diff — see exactly what was modified, added, or removed since import
- **Review projects** — Review tab with health status, content overview, statistics, project metadata editor, and downloadable summaries (Markdown/JSON)
- **Manage dependencies** — Deps tab scans broken, mismatched, and orphaned references with one-click repair
- **Starter kits** — 7 built-in mode-specific kits, custom kit authoring, kit import/export (.wfkit.json)
- **Project bundles** — portable .wfproject.json files for sharing whole projects with dependency metadata
- **Speed Panel** — floating command palette (`Q` or double-right-click) with a fixed four-band layout (context deck + Quick Fix row, pinned favorites & macros, toggleable recent frecency strip, and canonical catalogue with mode suggestions), scope chips, and tiered RPG search

## Packages

World Forge is a monorepo with seven packages:

- `@world-forge/schema` — TypeScript types, validation, and the `WorldProject` container
- `@world-forge/export-ai-rpg` — AI RPG Engine conversion pipeline and CLI tool
- `@world-forge/export-unreal` — Unreal Engine 5 export pipeline with 2.5D support, signing, and CLI
- `@world-forge/export-godot` — Godot 4 export pipeline with `.tscn` scene generation
- `@world-forge/mcp` — Pure in-memory MCP stdio server (`npx @world-forge/mcp`) with 7 stateless read-only tools, 6 opt-in `--workspace` in-memory session tools, and typed `structuredContent`
- `@world-forge/renderer-2d` — PixiJS 2D canvas with pan, zoom, overlays, and minimap
- `@world-forge/editor` — React 19 web app with Zustand state management, auto-save, undo labels, and dark/light theme
