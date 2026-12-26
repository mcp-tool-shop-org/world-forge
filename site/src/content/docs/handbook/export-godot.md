---
title: Godot Export Pipeline
description: How WorldProject becomes a Godot 4 content pack with .tscn scenes
sidebar:
  order: 9
---

The `@world-forge/export-godot` package converts a `WorldProject` into a structured content pack with `.tscn` scene generation for Godot 4.

## Pipeline Overview

1. **Validate** — `validateProject()` runs structural checks. Invalid projects fail with detailed error context.
2. **Convert zones** — `Zone[]` becomes Godot spatial resources with 2D coordinate transform (grid → Godot 2D).
3. **Convert content** — entities, items, connections, dialogues, loot tables, spawn markers, and transitions.
4. **Convert tiles + interiors** — `TileLayer[]` → `TileMapLayer` + `TileSet` (baked `tile_map_data` for image tilesets), non-walkable cells → wall `StaticBody2D` collision, and props → a `Node2D` container.
5. **Convert town** — markets + crafting stations, and buildings / hubs / strongholds (`convert-economy`, `convert-structures`).
6. **Convert world modeling** — vertical strata + links (`convert-strata`), typed hazards (`convert-hazards`), and zone entry gates (`convert-gates`).
7. **Build scene** — `buildWorldScene()` generates a single playable `.tscn` from all of the above.
8. **Build asset bindings** — sprites, portraits, and backgrounds mapped to Godot resource paths.
9. **Fidelity report** — structured tracking of lossless, approximated, and dropped data.

## Output

The export produces a `GodotContentPack` containing:

- Per-zone resources with spatial data
- Entity manifest with placement coordinates
- Navigation links between zones
- Transition nodes for scene changes
- Loot tables and spawn markers
- Dialogue resources
- District groupings with faction/economy data
- Asset binding manifest
- A world `.tscn` scene (optional, controlled by export options)

## Playable Scene Structure

`buildWorldScene()` emits a single `.tscn` that opens navigable in the Godot 4
editor — not a metadata graph. The root `Node2D` (y-sort enabled) contains:

- A framed **`Camera2D`** so the scene is visible the moment it opens.
- Per **zone**: a `Node2D` with a **`StaticBody2D` collision** hull, a
  **`NavigationRegion2D`** navmesh, `y_sort_enabled`, and a `z_index` derived from
  its stratum band (+ elevation).
- **`TileMapLayer`** nodes per tile layer (image tilesets bake `tile_map_data`
  cells; color-only layers carry a `TileSet` scaffold + metadata), each with
  per-cell wall `StaticBody2D` collision for non-walkable tiles.
- A **`Props`** container (`Node2D` placements).
- **Town**: `Markets` / `CraftingStations` containers, plus `Buildings`
  (`StaticBody2D` footprints with a `CollisionShape2D`), `Hubs`, and `Strongholds`.
- **`Strata`** + **`StratumLinks`** containers (metadata; zones carry `stratum_id`
  and a `z_index` band so surface layers sort over the cellar).
- **`Hazards`** — one **`Area2D`** per (zone, hazard) with an inline
  `CollisionShape2D` region; the hazard's effects ride as metadata, read on
  `body_entered`.
- Gated zones carry `entry_gate` / `entry_gate_mode` / `entry_gate_reason`
  metadata for the runtime to evaluate against party state on entry.

Every node is a textureless, self-contained engine primitive — the export loads
clean in **real Godot 4.7 headless** (the dogfood smoke asserts 36 facts about the
generated scene, from zone collision to the cellar's underground `z_index` band).

## CLI

```bash
npx world-forge-export-godot project.json --out ./GodotPack
npx world-forge-export-godot project.json --validate-only
npx world-forge-export-godot project.json --out ./GodotPack --include-world-tscn
npx world-forge-export-godot project.json --out ./GodotPack --no-world-tscn

# Watch project.json and rebuild atomically on save
npx world-forge-export-godot project.json --out ./GodotPack --watch
```

`--include-world-tscn` emits `world.tscn` (the default); `--no-world-tscn` skips `.tscn` generation while still writing `pack.json`, `.tres` resources, and `project.godot`. `<project.json>` accepts either a raw `WorldProject` `.json` file or a `.wfproject.json` `ProjectBundle` (unwrapped automatically; `.wfkit.json` starter kits and already-exported engine packs are rejected with guidance).

All three exporter CLIs (`world-forge-export` `AIR-FT-008`, `world-forge-export-unreal` `UE-FT-009`, and `world-forge-export-godot`) share debounced `--watch` mode: watching the parent directory of `<project.json>` (~120 ms debounce, resilient across atomic rename-on-save editors), performing an immediate initial export, staging writes atomically so engine scanners never see partial files, surviving transient `ENOENT` / JSON / validation errors without pruning last-known-good outputs, and exiting `0` cleanly on `SIGINT` / `SIGTERM`.

### CLI Exit Codes & Flag Conflicts

| Mode / Flag | Exit `0` | Exit `1` |
|-------------|----------|----------|
| `<project.json> [--out <dir>]` | Validation and export succeeded (and under `--strict`, zero dropped fidelity entries and `incomplete === false`) | Unknown flags, `--out` starting with `-`, unreadable/invalid JSON, exported `pack.json` passed instead of `WorldProject`, `GodotExportError`, write failure, or `--strict` tripped |
| `<project.json> --validate-only` | Structural validation and conversion checks succeeded (writes nothing) | Validation/conversion error, invalid JSON, or conflicting `--watch` flag |
| `<project.json> --out <dir> --watch` | Initial export succeeded; rebuilds on save and exits `0` cleanly on `SIGINT`/`SIGTERM` (allowed with `--include-world-tscn`, `--no-world-tscn`, `--verbose`, `--warnings-only`, `--strict`) | Combined with `--validate-only`, `--dry-run`, `--version`/`-v`/`-V`, or given a directory / exported `pack.json` instead of `<project.json>` |
| `-v`, `-V`, `--version` / `-h`, `--help` | Prints package + format version or usage and exits `0` | Combined with `--watch` |

`--out` writes a **loadable Godot 4 project root** (File → Open Project):

| Path | What |
|------|------|
| `project.godot` | `config_version=5`, features `4.x`, `run/main_scene="res://world.tscn"` |
| `world.tscn` | playable scene; ExtResource entries point at `.tres` under `res://world_data/` |
| `world_data/` | stamped `.tres` bodies (zones, items, dialogues, …) |
| `assets/` | copied authored textures (tilesets / sprites / props); URI paths warn and are skipped |
| `scripts/player.gd` | `CharacterBody2D` move script for the player pawn |
| `scripts/world_runtime.gd` | `Node` script that connects `wf_hazards` `Area2D` `body_entered` signals and reads hazard/gate metadata |
| `pack.json` / `fidelity.json` | data pack + lossless / approximated / dropped report |

`--out` requires a path that does not start with `-`. Exit 1 on validation or write failure, with path + message + a fix hint.

## Programmatic Usage

```typescript
import { exportToGodot } from '@world-forge/export-godot';

const result = exportToGodot(project);

if (!result.success) {
  // GodotExportError — validation or conversion failed
  console.error(result.errors);
} else {
  // GodotExportResult
  const pack = result.contentPack;          // GodotContentPack
  const scene = pack.worldSceneTscn;        // single playable .tscn, not per-zone
  const { warnings, fidelity } = result;
}
```

## Editor Export Options

When exporting from the editor's Export modal, the **Godot 4** target options panel provides:

| Option | Default | Effect |
|--------|---------|--------|
| Entity scene prefix | `res://entities/` | Resource path prefix for entity scenes |
| Transition scene prefix | `res://transitions/` | Resource path prefix for transition scenes |
| Include world .tscn | ✓ enabled | Whether to generate the top-level world scene |
| Asset binding mode | `manifest` | How assets are referenced: `manifest` (centralized) or `manual` (inline paths) |

These settings are embedded in the exported bundle's `exportSettings` field for downstream tooling to consume.

## Coordinate Transform

World Forge grid coordinates are converted to Godot 2D coordinates:

- Grid position → Godot `Vector2` in pixels
- Zone dimensions map to scene node bounds
- Entity placements become positioned child nodes

## The Three Grids

A 2.5D world is described by three grids at once, and the exporter converts
between **none** of them. Mixing them is how a harbour ends up with a person
drawn in a room the simulation says they are not in.

| Grid | Unit | Who owns it | Hashed? |
|------|------|-------------|---------|
| Sim occupancy | zone id | the engine's `WorldState` | yes — authoritative |
| Dimetric cell | 256x128 diamond, span 3 | the client's isometric view, via `presentation` | never |
| Forge cartesian | `gridX` / `gridY` in tiles | the editor and this `.tscn` | never |

A full Godot **project** export writes the **cartesian** grid: zone origins,
tile cells, and a `CharacterBody2D` pawn, and a sandbox scale may multiply that
geometry. The stage fixture (`dogfood/export-stage-fixture.ts`) is a different
file: a join graph of the same zones and gate metadata, with no pawn, no
`scripts/player.gd`, and no `world_data` resources, because the stage project
does not contain those paths. The optional `WorldProject.presentation` block
holds the **dimetric** grid — zone anchor cells, floor plates, and an occupancy
row per actor — and is copied onto the stage `pack.json` only. It is never
scaled, never recomputed from `gridX`/`gridY`, and never added to the engine
`ContentPack`. The **zone id** is the only thing the two grids share, and it is
what a client joins on.

`exportToGodot` pushes `presentationAdvisories()` onto `warnings[]`, so a block
whose cells fall outside a zone's span, or whose actor stands in a room the sim
places elsewhere, is reported at export time rather than discovered on screen.
The stage-fixture lane (`dogfood/export-stage-fixture.ts`) can promote those
advisories to a hard failure with `--strict`.

## Fidelity Reporting

Every export produces a structured fidelity report tracking what was preserved, approximated, or dropped:

- **Lossless** — zones, entities, items, connections, dialogues, spawn points, tile cells (image tilesets), wall collision
- **Approximated** — town economy + structures, vertical strata, hazards, and entry gates (emitted as nodes + metadata the runtime drives); parallax (no `ParallaxBackground` node emitted yet); position-default fallbacks
- **Dropped** — references with no matching definition (e.g. a zone hazardRef with no `HazardDefinition`), reported with the offending id

Fidelity is grouped by domain (`zones`, `tiles`, `props`, `economy`,
`structures`, `navigation`, …) so you can see exactly what each subsystem
contributed.

## Format Version

`GODOT_PACK_FORMAT_VERSION` — currently `1.1.0`.

Bump rules (keep in sync with `packages/export-godot/src/migrations.ts`):

- **Major** — required field added/removed, or field semantics change in a way a loader must see.
- **Minor** — optional field added. Old loaders ignore it; new loaders may read it.
- **Patch** — clarifications, doc-only changes.

`migrateGodotPack()` walks that chain. 1.1.0 added `files` (each stamped `resourcePath` → `.tres` body) and `zoneGates` on the JSON pack so a data-driven loader does not need to parse the `.tscn`.

## Multi-Mode Dogfood Proofs (`INF-FT-010`)

Beyond dungeon and district fixtures, `dogfood/multi-mode-export-proof.ts` (also registered under `npm run dogfood`) verifies both **`space-port`** (`mode: 'space'`, zero-G EVA gantry, orbital/deck strata, docking/warp links, vacuum hazards) and **`wilderness-trail`** (`mode: 'wilderness'`, multi-elevation ridge/valley/cliff zones, aquatic river crossing, weather-gated hazards) across AI RPG Engine, Godot 4, and UE5 export + round-trip fidelity.
