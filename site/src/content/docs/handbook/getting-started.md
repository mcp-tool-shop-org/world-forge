---
title: Getting Started
description: Install, build, and launch the World Forge editor
sidebar:
  order: 2
---

## Prerequisites

- Node.js 22 or later (`engines.node >=22` in the root and `site/package.json`; building the `site/` docs workspace directly with Astro 7 requires Node 22.23.4+ or Node 24 LTS)
- npm 10 or later

## Install

```bash
git clone https://github.com/mcp-tool-shop-org/world-forge
cd world-forge
npm install
```

## Build

World Forge uses TypeScript project references across its monorepo. A single command builds all packages in dependency order:

```bash
npm run build
```

This runs `tsc --build`, which resolves the dependency graph: schema first, then renderer-2d, export-ai-rpg, export-unreal, and export-godot (all depend on schema), then editor (depends on all five).

## Launch the Editor

```bash
npm run dev --workspace=packages/editor
```

Open `http://localhost:5173` in your browser. The editor loads the Template Manager where you can choose a genre template, a sample project, a **starter kit**, or start blank. Each new project starts with an **authoring mode** (dungeon, district, world, ocean, space, interior, or wilderness) that sets grid dimensions, connection vocabulary, and guide text to match your world's scale. The **Starter Kits** tab provides 7 built-in kits (one per mode) — each with 4 zones, entities, dialogues, encounters, and a complete player template ready to explore. You can also create your own custom kits from any project via "Save as Kit", then edit their metadata, preset references, and guide hints. Custom kits can be exported as portable `.wfkit.json` files and imported on other machines — share house styles, back up kits, or distribute starter templates. Full projects can also be exported as `.wfproject.json` bundles and imported elsewhere — share authored worlds, back up work-in-progress, or move projects between machines. The **Deps** tab scans all cross-entity references and offers inline repair buttons for broken, mismatched, or orphaned edges.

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
