---
title: Architecture
description: Monorepo structure and package dependencies
sidebar:
  order: 5
---

World Forge is a monorepo with npm workspaces and TypeScript project references. Seven packages form a clean dependency graph, each shipping today — including three real export lanes (AI RPG Engine, Unreal Engine 5, Godot 4) and a pure in-memory MCP stdio server.

## Package Map

```
packages/
  schema/          @world-forge/schema         — spatial types, validation, 2.5D fields
  export-ai-rpg/   @world-forge/export-ai-rpg  — AI RPG Engine export pipeline + CLI
  export-unreal/   @world-forge/export-unreal  — Unreal Engine 5 export pipeline + CLI (2.5D aware)
  export-godot/    @world-forge/export-godot   — Godot 4 export pipeline + .tscn scene generation
  mcp/             @world-forge/mcp            — pure in-memory MCP stdio server (7 stateless + 6 opt-in --workspace tools)
  renderer-2d/     @world-forge/renderer-2d    — PixiJS 2D canvas renderer
  editor/          @world-forge/editor         — React web authoring app
```

The **2.5D fields** on `Zone` — `elevation`, `elevationRange`, `parallaxLayers`, `skylineRef` — are what the Unreal lane consumes to place actors on a Z-up axis with depth-ordered parallax backdrops. The AI RPG Engine lane ignores them; the Godot lane reuses `elevation` (it refines the per-zone `z_index` band that vertical strata drive).

## Dependency Graph

```
schema ← renderer-2d
schema ← export-ai-rpg
schema ← export-unreal
schema ← export-godot
schema + export-ai-rpg + export-godot + export-unreal ← mcp
schema + renderer-2d + export-ai-rpg + export-godot + export-unreal ← editor
```

Schema is the foundation. Each export lane depends only on schema — they are peers, not layered. The renderer depends only on schema. `@world-forge/mcp` composes schema and all three export lanes purely in memory over stdio. The editor depends on schema, the renderer, and every shipping export lane.

## @world-forge/schema

The type authority. Defines every structure in a `WorldProject`:

- **Authoring modes** — `AuthoringMode` type (7 modes), `isValidMode()`, `DEFAULT_MODE`
- **Spatial types** — `WorldMap`, `Zone`, `ZoneConnection`, `ConnectionKind` (12 kinds), `Landmark`
- **District types** — `District`, `FactionPresence`, `PressureHotspot`
- **Entity types** — `EntityPlacement`, `ItemPlacement`, `SpawnPoint`, `EncounterAnchor`
- **Dialogue types** — `DialogueDefinition`, `DialogueNode`, `DialogueChoice`, `DialogueCondition`, `DialogueEffect`
- **Asset types** — `AssetEntry`, `AssetKind`, `AssetProvenance`
- **Visual types** — `Tileset`, `TileLayer`, `PropDefinition`, `AmbientLayer`
- **Container & envelopes** — `WorldProject` interface plus zero-dependency `.wfproject.json` (`ProjectBundle`), `.wfkit.json` (`KitBundleCore`), and `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()` codecs
- **Revisions, diffs, patches & slices** — synchronous pure-TypeScript UTF-8 SHA-256 `computeWorldRevision()`, semantic `diffWorldProjects()`, transactional `applyWorldOperations()` (with optional `expectedRevision` optimistic concurrency), and `getWorldSlice()`
- **Validation** — `validateProject()` with 89 structural checks (Map-based O(n) lookups, `warningCount`); `advisoryValidation()` for mode-specific suggestions plus metadata completeness and asset naming checks

## @world-forge/export-unreal

Peer export lane that converts a `WorldProject` into an Unreal Engine 5 content pack (`FormatVersion` `1.4.0`) tuned for 2.5D games. Emits `pack.json`, per-zone and per-district Primary Data Asset JSON, a grouped actor spawn manifest, HISM `InstancingHints` / `HismClusters` for repeated tiles and props, level-streaming hints per connection, World Partition cell hints, and a structured fidelity report. The `world-forge-export-unreal` CLI wraps the pipeline with export flags (`--out`, `--tile-size-cm`, `--sign`, `--watch`, `--validate-only`, `--verbose`, `--warnings-only`) and standalone pack-inspection subcommands (`--summary`, `--verify`, and `--diff [--detailed]`).

**2.5D fields** — `Zone.elevation`, `elevationRange`, `parallaxLayers`, and `skylineRef` are preserved and converted into UE cm / Z-up coordinates.

**Coordinate transform** — pure functions `pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`. Default world scale is 1 tile = 100 cm. Y-down (World Forge) becomes Z-up (Unreal) with Y flipped.

**Round-trip import & migrations** — `migrateUnrealPack(pack, targetVersion)` migrates older v1.x packs up to `1.4.0` before `importFromUnreal()` reconstructs a `WorldProject`; gameplay-only data (dialogues, progression, builds) is flagged as dropped in the fidelity report.

## @world-forge/export-godot

Converts a `WorldProject` into a Godot 4 content pack with a single playable
`.tscn` scene — per-zone `StaticBody2D` collision + `NavigationRegion2D`, a framed
`Camera2D`, `TileMapLayer` tiles with wall collision, props, town structures,
vertical strata (z-index banding), hazards as `Area2D` regions, and zone
entry-gate metadata (`world-forge-export-godot` also supports `--watch` for live atomic rebuilds). Every node is a textureless, self-contained engine primitive,
verified against the real Godot 4.7 engine via a headless dogfood smoke. See the
[Godot Export Pipeline](/world-forge/handbook/export-godot/) page for the full scene structure.

## @world-forge/export-ai-rpg

Bidirectional conversion between `WorldProject` and ai-rpg-engine's `ContentPack` format.

**Export** — 9 converters transform WorldProject domains into engine types. `exportToEngine()` orchestrates validation, conversion, manifest generation, 4-tier `SemanticMappingPolicy` evaluation (`legacy` default and `strict` fail-closed preset across 7 `SEMANTIC_MAPPING_IDS`), and warning collection. The Node-only `@world-forge/export-ai-rpg/conformance` entrypoint (`checkContentPackConformance`, CLI `--conformance`) verifies emitted packs against `@ai-rpg-engine/content-schema` (`validateGameContent`, `loadContent`, `computeContentHash` parity, and `ALLOWED_PACK_KEYS`). A CLI tool (`world-forge-export`, supporting `--watch` via `watchProjectExport`) wraps the pipeline.

**Import** — 10 reverse converters reconstruct a WorldProject from exported JSON. `importProject()` auto-detects the format (`WorldProject`, `ExportResult`, `ContentPack`, or `ProjectBundle`) and orchestrates all converters. `inferMode()` recovers the authoring mode from connection kinds and grid area when importing pre-mode projects.

**Fidelity** — every import produces a structured `FidelityReport` tracking what was lossless, approximated, or dropped. Each entry has a domain, severity, and machine-stable reason key.

**Diff** — the editor includes a semantic diff engine (`diff-model.ts`) that compares two WorldProject snapshots with domain-specific comparators.

## @world-forge/mcp

Pure in-memory [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) stdio server (`world-forge-mcp` / `npx @world-forge/mcp`) declaring Zod v4 `outputSchema` and typed `structuredContent` across every tool, with zero filesystem writes, zero shell execution, and zero network access. By default, exposes 7 stateless read-only tools (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`):

- `create_starter_world` — scaffolds a schema-valid starter `WorldProject` JSON (with SHA-256 `revision`) for any authoring mode (`dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, `interior`)
- `validate_world` — validates a `WorldProject` (or `ProjectBundle`) JSON via `validateProject()` with advisory/presentation warnings and health summary
- `inspect_world` — returns `schemaVersion`, `revision`, `mode`, counts & IDs across zones/districts/connections/entities/encounters/dialogues/regions, and per-target readiness
- `list_export_targets` — lists `ai-rpg`, `godot`, and `unreal` capabilities, versions, and artifacts
- `export_world` — compiles a `WorldProject` in-memory to `ai-rpg`, `godot`, or `unreal` (supporting `responseMode`: `full | files | pack | summary` and AI RPG `semanticPolicy`)
- `migrate_unreal_pack` — migrates an `UnrealContentPack` JSON forward to `1.4.0` via `migrateUnrealPack()`
- `diff_unreal_packs` — computes a structural in-memory diff between two `UnrealContentPack` JSON objects via `diffPacks()`

Passing `--workspace` (`createWorldForgeMcpServer({ workspace: true })`, or `world-forge-mcp compass --workspace`) enables 6 bounded in-memory session tools (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace`; up to 16 LRU workspaces in process memory).

For multi-server agent workspaces, `world-forge-mcp compass` (and the exported `buildWorldForgeCompassConfig` / `buildWorldForgeCompassClientConfig` helpers) emits [`@mcptoolshop/tool-compass`](https://github.com/mcp-tool-shop-org/tool-compass) (`v2.6.0+`) progressive semantic gateway manifests (`creative-worlds`, `solo`, `full-creative`, plus an Intel AI Boost NPU `127.0.0.1:11491` profile) directly to `stdout` without touching disk.

## @world-forge/renderer-2d

Intentionally maintained as a **lightweight, minimal 2D embeddable PixiJS v8 viewer** for external consumers (no 2.5D parity with the editor, per Director scope ruling). 2.5D parallax/skyline authoring, interactive editing, and minimap selection live in `@world-forge/editor` (which owns its own Canvas2D viewport), while engine compilation lives in the three peer exporters:

- **WorldViewport** — PixiJS v8 Application wrapper with pan, zoom, grid overlay
- **ZoneOverlayRenderer** — zone boundaries with district coloring, selection/hover, and optional 2.5D elevation cues
- **ParallaxRenderer** — depth-sorted backdrop sprites behind `viewport.world`
- **ConnectionRenderer** — lines between zones, arrows for one-way connections
- **EntityRenderer** — role-based icons (NPC, enemy, merchant, boss)
- **TileLayerRenderer** — z-ordered tile layers with tag-based coloring
- **MinimapRenderer** — scaled overview with viewport indicator
- **DiagnosticsOverlay** — developer HUD with renderer child counts and lifecycle state

## @world-forge/editor

React 19 + Vite web app. State management with Zustand, supporting undo/redo (100-deep stack with action labels), auto-save (30s throttle, 3-version recovery), clipboard (copy/paste with ID remapping), and per-object visibility (localStorage-persisted). **Authoring modes** (dungeon/district/world/ocean/space/interior/wilderness) adapt grid defaults, connection vocabulary, object creation defaults (connection kind, entity role, encounter type, zone naming), preset filtering, guide text, and advisory validation to the world's scale. Canvas features include minimap overlay, viewport culling, connection preview lines, right-click context menu, performance stats, and dark/light theme toggle. Tools: select, zone-paint, connection, entity-place, landmark, spawn, tile-paint, prop-place, encounter-place, item-place. Workspace tabs: Map, Player, Builds, Trees, Dialogue, Objects, Presets, Assets, Issues, Deps, Review, Guide, plus conditional Import (fidelity report) and Diff (semantic change tracking) tabs after importing a project.

Key editor modules:

- **SearchOverlay** — Ctrl+K fuzzy search across all object types (zones, entities, landmarks, spawns, encounters, districts, connections, dialogues, progression trees) and presets, with recent search history (localStorage)
- **ObjectListPanel** — hierarchical tree view (districts → zones → entities/landmarks/spawns/encounters) with bidirectional selection, inline filter, faction and hotspot counts
- **EncounterProperties** — single-encounter selection panel with type, enemy IDs, probability, cooldown, tags
- **DistrictPanel** — expanded district editor with metrics sliders, tags, controlling faction, economy profile, faction presence management, pressure hotspot editing
- **duplicate.ts** — pure function for duplicating selections with ID remapping, connection rewiring, and district preservation
- **frame-helpers.ts** — shared viewport framing utility (`computeFrameViewport`) used by search, object list, and district panels
- **hit-testing.ts** — pure math hit-testing (`findHitAt`, `findAllHitsAt`) with click-cycle disambiguation for overlapping objects; priority: spawns > encounters > landmarks > entities > connections > zones
- **layout.ts** — pure functions for 6-way alignment and horizontal/vertical distribution across any combination of object types
- **snap.ts** — pure snap computation for object-to-object snapping during drag and resize (edge/center matching, guide line generation)
- **resize-handles.ts** — pure math for zone resize handles (8 handles per zone, axis-aware resizing, min-size clamping, screen-space hit detection)
- **connection-lines.ts** — pure math for connection routing, edge anchoring (ray-rect intersection), line-segment hit-testing, kind-based visual styles (all 12 connection kinds with distinct colors and dash patterns), and display labels
- **hotkeys.ts** — centralized keyboard shortcut registry with 29 bindings, `matchHotkey()` and `dispatchHotkey()` with input-field safety guard
- **PresetBrowser** — preset library UI with Region, Encounter, and Layout (`LAYOUT_TEMPLATES`) sub-tabs, merge/overwrite mode, save-from-current, built-in protection
- **canvas-asset-drop.ts** — HTML5 `AssetPanel -> Canvas` drag-and-drop handler (`application/x-wf-asset`) binding `background` assets onto hit zones with single-step `Ctrl+Z` undo
- **mode-profiles.ts** — `ModeProfile` interface and `MODE_PROFILES` record with grid defaults, connection kinds, zone tag suggestions, guide overrides (district, zone, spawn, player, npc), encounter types, default entity role, zone name pattern, and mode tip per authoring mode; `getModeProfile(mode)` with dungeon fallback; `getDefaultConnectionKind(mode)` returns the mode's primary connection kind
- **presets/** — preset type definitions (`RegionPreset`, `EncounterPreset` with `modes?: AuthoringMode[]`), built-in presets (9 region, 10 encounter: 3 universal + 7 mode-specific), `filterPresetsByMode()`, Zustand + localStorage preset store
- **kits/** — `StarterKit` type with multi-mode support, preset refs, guide hints, tags; 7 built-in kits wrapping mode starters; `useKitStore` (Zustand + localStorage CRUD with built-in protection); `filterKitsByMode()`; `validateKit()` with errors + warnings; barrel export via `index.ts`
- **templates/** — genre starters, mode starter templates (7 hand-built projects, one per mode, derived from `BUILTIN_KITS`), sample worlds (9 total: 1 minimal, 7 intermediate, 1 rich), `ModeStarter` interface, `MODE_STARTERS` array, `createProjectFromModeStarter()` factory
- **SpeedPanel (`panels/SpeedPanel.tsx`)** — pointer- or selection-anchored floating command palette triggered by **`Q`** (configurable in top-bar **Options**) or upgrading the right-click context menu on double-right-click (`speed-panel-gesture.ts`), using a fixed **Four-Band Ordering Contract** (Band 1: optional Quick Fix row + fixed 4–5 slot context deck `Alt+1`–`Alt+5`; Band 2: copied reorderable pinned favorites & pinned macros; Band 3: toggleable exponential-decay recent frecency strip; Band 4: mode-suggested actions, custom groups, and canonical `Author → Connect → Populate → Inspect → View → Export` catalogue), overlapping-object scope chips (`speed-panel-scope.ts`), inline multi-step pickers (`speed-panel-steps.ts`), and tiered RPG synonym search (`speed-panel-search.ts`)
- **command-registry.ts & speed-panel-layout.ts** — central `EditorCommand` registry, fixed per-target `CONTEXT_DECKS`, `CATALOGUE_GROUPS`, and four-band `UnsearchedSpeedPanelView` / searched view builders (alongside `speed-panel-actions.ts` action/group/macro adapters and `speed-panel-quick-fix.ts` problem-to-repair matching)
- **speed-panel-execute.ts & speed-panel-macros.ts** — `executeAction()`, atomic parameterized `executeMacro()`, and recent-action macro promotion with `ExecuteStores` dependency injection for testability
- **store/speed-panel-store.ts & store/speed-panel-options-store.ts** — Zustand + `localStorage` stores (`wf.speedPanel.v2`, `wf.speedPanel.options.v1`) for pins (with reorder), frecency history, custom groups CRUD, macros CRUD, trigger keybindings, gesture thresholds, and Band 3 visibility

## Design System

The editor uses a three-layer design system:

1. **`theme.css`** — ~85 CSS custom properties (backgrounds, text, semantic colors, borders, spacing, shadows, typography, z-index, layout, transitions). Imported once in `main.tsx`
2. **`styles.ts`** — ~27 reusable `CSSProperties` objects (`panelShell`, `buttonBase`, `buttonAccent`, `inputBase`, `overlayBackdrop`, `modalCard()`, etc.) that reference the CSS variables
3. **`ModalFrame.tsx`** — shared modal shell (backdrop + card + title + close button) used by all 8 modals

Panel components in `shared.tsx` (`PanelHeader`, `ConfirmButton`, `EmptyState`, `useFocusHighlight`) consume style primitives from `styles.ts`. All consumer files import styles from `styles.ts`, not from component files.

## Build System

`tsc --build` at the root builds all packages in dependency order using TypeScript project references. Each package has its own `tsconfig.json` that references its dependencies. Vitest runs tests across the monorepo.
