---
title: Beginner's Guide
description: Your first 2D / 2.5D world from blank canvas to Godot 4, AI RPG Engine, or Unreal Engine 5
sidebar:
  order: 3
---

This guide walks you through creating your first world in World Forge -- from installation and lossless project saves to loading an exported world in Godot 4, AI RPG Engine, or Unreal Engine 5. No prior experience with any target engine is required.

## 1. What is World Forge?

World Forge is a 2D / 2.5D world authoring studio that produces content packs for [ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine), [Unreal Engine 5](https://www.unrealengine.com/), and [Godot 4](https://godotengine.org/). You design worlds visually -- painting zones on a canvas, layering elevation and vertical strata, connecting areas, placing entities with stats and AI profiles, writing branching dialogues -- then export validated packs tailored to your runtime.

World Forge is a monorepo with seven packages:

| Package | What it does |
|---------|-------------|
| `@world-forge/schema` | TypeScript types, validation (89 structural checks), wire envelopes, SHA-256 revisions, and the `WorldProject` container |
| `@world-forge/export-ai-rpg` | Converts projects to ai-rpg-engine format; includes semantic policy, conformance checks, and CLI |
| `@world-forge/export-unreal` | Converts projects to Unreal Engine 5 format with 2.5D support; includes CLI |
| `@world-forge/export-godot` | Converts projects to Godot 4 format with `.tscn` scene generation |
| `@world-forge/mcp` | Pure in-memory MCP stdio server for AI agents (7 stateless + 6 opt-in `--workspace` session tools) |
| `@world-forge/renderer-2d` | PixiJS 2D canvas with pan, zoom, overlays, and minimap |
| `@world-forge/editor` | React 19 web app with Zustand state management and undo/redo |

## 2. Who is This For?

World Forge is built for game designers, content authors, and hobbyists who want to create playable 2D and 2.5D worlds for Godot 4, ai-rpg-engine, or Unreal Engine 5 without writing JSON or scene files by hand. If you can use a drawing program, you can use World Forge -- the canvas-based editor handles spatial layout, validation, and export so you can focus on world design rather than data plumbing.

You do not need programming experience to use the editor. Familiarity with RPG concepts (zones, NPCs, items, stats) is helpful but not required -- the glossary at the end of this page defines every term.

Developers who want to integrate World Forge types or an export pipeline into their own tooling can use the published npm packages (`@world-forge/schema`, `@world-forge/export-ai-rpg`, `@world-forge/export-unreal`, `@world-forge/export-godot`) directly.

## 3. Opening World Forge Studio

Choose the zero-install launch path for normal authoring, or clone the monorepo if you are contributing code.

### Option 1: In Browser (`/world-forge/app/`, Zero Install)

Open **[Launch Studio in Browser](/world-forge/app/)** directly in your browser.

- On a clean first visit (with no existing `localStorage` autosave session), the Studio boots cleanly with *The Chapel Threshold* sample world and gives you one-click **Open Chapel Threshold** and **Starter Kits** buttons on the welcome card (URLs like `?sample=chapel-threshold` or `?kit=<id>` work too).
- Auto-save keeps recent work in browser `localStorage`, and **`Ctrl+S`** (`.json`) or **Export → Export Project Bundle** (`.wfproject.json`) writes lossless master files to disk.

### Option 2: Local CLI (`npx @world-forge/editor`)

If you have Node.js 22+ installed and want a local offline server without cloning the repository:

```bash
npx @world-forge/editor
```

This runs the `world-forge-editor` static server and opens World Forge Studio locally (supports `--port <n>`, `--host <addr>`, and `--no-open`).

### Option 3: Monorepo Contributor Build (Optional)

**Prerequisites:** Node.js 22+ (`engines.node`) and npm 10+.

```bash
git clone https://github.com/mcp-tool-shop-org/world-forge
cd world-forge
npm install
npm run build
```

The build step runs `tsc --build`, which compiles all seven packages in dependency order: schema first, then renderer-2d / export-ai-rpg / export-unreal / export-godot (all depend on schema), then mcp and editor.

Launch the dev server from source:

```bash
npm run dev --workspace=packages/editor
```

Open `http://localhost:5173` in your browser. You will see the Template Manager.

### Verifying your setup

Run `npm run verify` to build and test everything in one command. If it exits cleanly, your environment is ready.

## 4. Core Concepts

### Projects

A **WorldProject** is the top-level container that holds your entire authored world: zones, connections, districts, entities, items, dialogues, assets, and configuration. Projects are saved as JSON and can be exported as ContentPacks or shared as `.wfproject.json` bundles.

### Authoring Modes

World Forge separates **genre** (fantasy, cyberpunk, pirate) from **mode** (dungeon, ocean, space). Genre is flavor -- mode is scale. They are orthogonal: a cyberpunk dungeon and a pirate ocean are both valid.

Seven modes are available, each with different grid sizes and connection types:

| Mode | Best for | Grid | Default connections |
|------|----------|------|-------------------|
| Dungeon | Rooms, corridors, caves | 30x25 | door, stairs, passage, secret, hazard |
| District / City | Neighborhoods, wards | 50x40 | road, door, passage, portal |
| Region / World | Continents, kingdoms | 80x60 | road, portal, passage |
| Ocean / Sea | Harbors, shipping lanes | 60x50 | channel, route, portal, hazard |
| Space | Stations, star systems | 100x80 | docking, warp, passage, portal |
| Interior | Cabins, single buildings | 20x15 | door, stairs, passage, secret |
| Wilderness | Trails, camps, forests | 60x50 | trail, road, passage, hazard |

Mode affects everything: grid defaults, connection vocabulary, zone naming patterns, entity role defaults, encounter types, preset filtering, guide checklist wording, and advisory validation.

### Zones, Connections, and Districts

- **Zones** are rectangular areas on the canvas (rooms, territories, sectors). Each has a name, tags, light/noise levels, hazards, and interactables.
- **Connections** link zones together. There are 12 connection kinds (passage, door, stairs, road, portal, secret, hazard, channel, route, docking, warp, trail). Connections can be bidirectional or one-way, and optionally conditional.
- **Districts** group zones into logical regions (a dungeon level, a city ward, a sea region) with faction control, economy profiles, and base metrics.

### Entities and Items

- **Entities** are characters placed in zones. Six roles are available: NPC, Enemy, Merchant, Quest Giver, Companion, and Boss. Each entity can have stats (vigor, instinct, will), resources (hp, stamina), an AI profile, and linked dialogue.
- **Items** are objects placed in zones with a slot, rarity, stat modifiers, and granted verbs.

### ContentPack

A **ContentPack** is the export format that ai-rpg-engine understands. It contains zones, districts, entities, items, dialogues, a player template, and metadata. The export pipeline validates your project (89 structural checks) before converting it. World Forge also exports to Unreal Engine 5 (2.5D-aware content pack) and Godot 4 (.tscn scenes + resource pack).

## 5. Step-by-Step Tutorial

Follow these steps to build a small playable world.

### Step 1: Create a new project

In the Template Manager, choose an authoring mode. For your first world, **Dungeon** is a good choice -- it uses a compact grid and door/passage connections that are easy to visualize.

You have three starting options:
- **Blank project** -- empty canvas, build from scratch
- **Genre template** -- pre-themed project (fantasy, cyberpunk, pirate, detective, zombie)
- **Starter kit** -- fully built sample with 4 zones, entities, dialogues, encounters, and a player template

For learning, start with a **Starter Kit**. Pick the Dungeon starter to get a working project you can explore and modify.

### Step 2: Explore the canvas

The canvas is your main workspace. Use these controls to navigate:

| Action | Input |
|--------|-------|
| Pan | Right-click drag, Spacebar + drag, or middle-mouse drag |
| Zoom | Mousewheel (anchored to cursor position) |
| Fit all content | Click **Fit** in viewport controls |
| Reset view | Click **Reset** in viewport controls |

The starter kit comes with 4 zones already connected. Starting from a kit opens the **Guide** tab in the right sidebar, so single-clicking a zone selects it while keeping the **Guide** tab open — double-click a zone, press **Enter** with it selected, or switch to the **Map** tab to inspect and edit its properties.

### Step 3: Paint a new zone

Select the **Zone** tool from the tool palette. Click and drag on the canvas to create a rectangular zone. Give it a name and description in the properties panel. Add tags like `indoor`, `dangerous`, or `hidden` to describe the environment.

### Step 4: Connect zones

Switch to the **Connection** tool. Click your new zone, then click an existing zone to draw a connection. The connection defaults to the mode's primary kind (door for dungeons). You can change the kind, toggle bidirectional/one-way, and add conditions in the Connection Properties panel.

### Step 5: Place an entity

Select the **Entity** tool. Click on your new zone to place an entity. Choose a role (Enemy is the default for dungeons). Set the entity's name, stats, and AI profile in the properties panel, and note its exact **`entityId`** (for example `npc-warden`).

If you want the entity to have dialogue, place the entity first so you know its `entityId`, then open the **Dialogue** tab to create a dialogue tree. Put that exact `entityId` (not the display name) in the dialogue's `speakers` list and each dialogue node's `speaker` field, then link the tree via the entity's `dialogueId` field.

### Step 6: Set a spawn point

Select the **Spawn** tool. Click on a zone to place a spawn point. Mark one spawn as "default" -- this is where the player starts. If you used a starter kit, a default spawn already exists.

### Step 7: Save your authoring project (`Ctrl+S` / `.wfproject.json`)

Before exporting to a game engine, save your lossless source project:

- **Save (`Ctrl+S` or top-bar Save)** writes your full `WorldProject` JSON to disk (`<project-id>.json`). Use **Load** in the top bar anytime to reopen it.
- **Export → Export Project Bundle (`.wfproject.json`)** packages your entire project plus metadata and kit provenance into a portable backup file. Project bundles have **no validation gate**, so you can save work-in-progress even while fixing errors.

Do not rely solely on browser `localStorage` auto-save (which is capped at ~4.5–5 MB per browser origin and resets in private/incognito windows), and do not use engine exports (`Export JSON`, `Export Unreal Engine 5`, `Export Godot 4`) as your master save file -- engine packs compile and strip editor-only layout data.

### Step 8: Review and export

Open the **Review** tab to check your project's health. The health banner shows one of four states: Ready (green), Healthy (green), Degraded (amber), or Blocked (red). Fix any blocking validation errors shown in the Issues tab.

When the project is Ready or Healthy, click **Export** to open the Export modal. The per-target readiness box shows the worst state across the three targets (AI RPG Engine, Unreal Engine 5, and Godot 4): red when blocked (listing AI RPG blockers such as unmapped encounter types or unresolved dialogue speakers, or structural validation errors), amber when ready with advisories such as encounter-type translations/drops, missing entity placements, no connections on multi-zone projects, no player template, or missing UE5 elevation or parallax settings (listing each advisory), and green when ready with nothing to report. Expand **Target Options** to configure engine-specific settings, then click the appropriate download button. Post-export receipts show file size, counts, and fidelity details.

### Step 9: Load your world in Godot 4, AI RPG Engine, or Unreal Engine 5

Clicking an export button in the browser downloads a single JSON bundle (`<id>-godot-pack.json`, `<id>-engine-pack.json`, or `<id>-unreal-pack.json`). To generate an unpacked multi-file directory on disk -- such as a ready-to-open Godot 4 project folder -- take the source JSON you saved in Step 7 (`Ctrl+S`, e.g. `my-world.json`) and run the matching CLI with `--out`:

- **Godot 4 (turnkey playable project):**
  ```bash
  npx world-forge-export-godot my-world.json --out ./GodotPack
  ```
  Open Godot 4, choose **Import / Open Project**, select `./GodotPack/project.godot`, and press **Run** (`F5`). Godot opens `world.tscn` with `StaticBody2D` zone walls, `NavigationRegion2D` navmesh, `Camera2D`, hazards, vertical strata, and a movable player pawn (`scripts/player.gd`).
- **AI RPG Engine 4.x (simulation `ContentPack`):**
  ```bash
  npx world-forge-export my-world.json --out ./my-pack
  ```
  Writes `content-pack.json`, `manifest.json` (`engineVersion: ">=4.0.0 <5.0.0"`), `pack-meta.json`, and `fidelity.json`. Load `./my-pack/content-pack.json` in your `ai-rpg-engine` 4.x runtime or CLI (or read `{ contentPack, manifest, packMeta }` directly from the browser-downloaded `<id>-engine-pack.json`).
- **Unreal Engine 5 (2.5D JSON data pack):**
  ```bash
  npx world-forge-export-unreal my-world.json --out ./UnrealPack --sign
  ```
  Writes `pack.json`, `zones/*.json`, `districts/*.json`, `actors/*.json`, `connections.json`, and `world-partition.json`. Point your UE5 project's C++ or Blueprint JSON loader at `./UnrealPack/pack.json` (World Forge does not bundle a UE5 C++/Blueprint plugin; see [Unreal Export Pipeline](/world-forge/handbook/export-unreal/) for the loader contract).

*(Outside a `world-forge` repo clone, pass `--package=@world-forge/export-godot`, `--package=@world-forge/export-ai-rpg`, or `--package=@world-forge/export-unreal` to `npx`.)*

## 6. Common Pitfalls

**No spawn point defined.** Every project needs at least one spawn point marked as default. Without it, the validator blocks export. Use the Spawn tool to place one and check the "default" box.

**Orphaned zone references.** If you delete a zone that other objects reference (connections, entity placements, spawn points), the validator reports broken references. Open the **Deps** tab to see all broken references and use the inline repair buttons to fix them.

**Forgetting to connect zones.** Zones without connections are isolated -- the player cannot reach them. The advisory validation warns about disconnected zones. Use the Connection tool to link every zone to at least one neighbor.

**Bidirectional mismatch.** If you create a one-way connection from A to B, the player cannot travel back from B to A. This is sometimes intentional (trap doors, one-way portals) but is a common mistake. Check connection directionality in the Connection Properties panel.

**Wrong asset kind.** Zone backgrounds must reference assets of kind `background`, entity portraits must be `portrait`, and so on. The Deps tab flags mismatched asset kinds and offers a relink button to pick the correct asset.

**Treating `Export JSON` (`ContentPack`) as a project save file.** Engine exports are compiled runtime outputs, not lossless editor saves. Downloading an AI RPG `ContentPack` strips 2D zone grid coordinates, tilesets, tile layers, prop placements, and district economy profiles because the simulation engine uses a zone graph rather than a 2D canvas. Re-importing a `ContentPack` auto-generates approximate zone coordinates and drops visual layers. Always save your editable world via **Save** (`Ctrl+S`) or **Export → Export Project Bundle** (`.wfproject.json`).

**Unresolved dialogue speakers (AI RPG Engine blocker).** AI RPG Engine refuses dialogues whose `speakers` array contains a display name (such as `"Chapel Warden"`) or an ID that does not match any placed entity's exact `entityId` (such as `npc-warden`). Leaving a dialogue node's `speaker` blank (`""`) is also blocked unless `speakers` has exactly one `entityId` and no different entity links that `dialogueId`. To fix: inspect the entity in the **Objects** or **Map** tab, copy its exact `entityId`, and use that ID in the **Dialogue** tab's `speakers` list and each node's `speaker` field.

**Unmapped custom encounter types (AI RPG Engine blocker).** AI RPG Engine supports 4 native encounter types (`ambush`, `patrol`, `horde`, `duel`). On AI RPG export, World Forge automatically translates 8 built-in authoring types (`boss` → `duel`; `beast`, `haunt`, `caravan-raid` → `ambush`; `pirate` → `patrol`; `boarding`, `brawl` → `horde`) and omits `hazard` and `discovery` with an advisory, but refuses arbitrary custom strings (Godot 4 and UE5 keep custom types unchanged). To fix: select the encounter anchor and change **Encounter Type** to one of the 4 native or 8 mapped built-in types.

**Export with validation errors.** The export pipeline requires `validateProject()` to pass all 89 structural checks. If export fails, check the Issues tab for the specific errors. Common blockers include missing spawn points, broken dialogue node references, and duplicate IDs.

## 7. Glossary

| Term | Definition |
|------|-----------|
| **AuthoringMode** | The scale setting for a project (dungeon, district, world, ocean, space, interior, wilderness). Governs grid size, connection vocabulary, and smart defaults. |
| **ContentPack** | The JSON export format that ai-rpg-engine loads. Contains zones, districts, entities, items, dialogues, and metadata. World Forge also exports UE5 and Godot 4 content packs. |
| **Connection** | A link between two zones. Has a kind (door, passage, trail, etc.), direction, and optional condition. |
| **District** | A group of zones forming a logical region with faction control, economy profile, and base metrics. |
| **EncounterAnchor** | A point in a zone where encounters can trigger during gameplay. Has a type (boss, patrol, ambush), probability, and cooldown. |
| **EntityPlacement** | A character placed in a zone with a role (`npc`, `enemy`, `merchant`, `quest-giver`, `companion`, or `boss`), stats, resources, and AI profile. |
| **FidelityReport** | A structured report generated during import that tracks what was lossless, approximated, or dropped during conversion. |
| **ItemPlacement** | An object placed in a zone with slot, rarity, stat modifiers, and granted verbs. |
| **Landmark** | A named point of interest within a zone. |
| **PlayerTemplate** | The player character's starting state: name, stats, inventory, equipment, and spawn point. |
| **Preset** | A reusable template for districts (region presets) or encounters (encounter presets). Can be built-in or custom. |
| **ProjectBundle** | A portable `.wfproject.json` file containing an entire project with metadata, for sharing or backup. |
| **SpawnPoint** | A location where the player or entities can appear. One must be marked as default for the player start. |
| **Speed Panel** | A floating pointer-anchored command palette (`Q` or double-right-click) with a fixed four-band layout, copied reorderable pins, toggleable frecency recents, tiered RPG search, and live shortcut badges. |
| **StarterKit** | A pre-built project template (one per mode) that includes zones, entities, dialogues, and a player template. Exportable as `.wfkit.json`. |
| **WorldProject** | The top-level container holding an entire authored world. Everything in the editor is part of this structure. |
| **Zone** | A rectangular area on the canvas representing a distinct location (room, territory, sector) with spatial coordinates and environmental properties. |

:::tip[Accessibility]
World Forge supports keyboard-driven navigation, tool switching (V/Z/C/E/L/S/T/O/N/I), pointer-free zone/spawn creation and numeric grid geometry editing (`X`/`Y`/`W`/`H`), object-tree selection, validation, review, import, export, and modal workflows. Freehand canvas drag operations such as box-select, handle resize, connection rubber-band drawing, and panning remain pointer-based.
:::

## 8. Where to Go Next

- **[Editor Workflow](/world-forge/handbook/editor-workflow/)** -- detailed walkthrough of every editor feature, including selection, alignment, snapping, presets, and the Speed Panel
- **[Architecture](/world-forge/handbook/architecture/)** -- package structure, dependency graph, and design system details
- **[Schema & Types](/world-forge/handbook/schema/)** -- full type reference for WorldProject, validation rules, and viewport math
- **[AI RPG Export & Import](/world-forge/handbook/export/)** — how ContentPacks are built, the CLI tool, import pipeline, and fidelity reporting
- **[Unreal Export](/world-forge/handbook/export-unreal/)** — UE5 pipeline, pack format, signing, CLI
- **[Godot Export](/world-forge/handbook/export-godot/)** — Godot 4 pipeline, .tscn generation, editor options
- **[Security](/world-forge/handbook/security/)** — threat model and data boundaries
- **[GitHub repository](https://github.com/mcp-tool-shop-org/world-forge)** -- source code, issues, and the dogfood walkthrough
