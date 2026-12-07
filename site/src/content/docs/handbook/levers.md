---
title: Authoring levers
description: Which knob changes the ai-rpg-engine simulation, which knob only changes the ai-rpg-stage drawing, and how Salt Road keeps them separate.
sidebar:
  order: 10
---

:::note[When do you need this page?]
This guide documents the advanced three-repository contract across **World Forge** (authoring), **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** (headless turn-based simulation), and **[ai-rpg-stage](https://github.com/mcp-tool-shop-org/ai-rpg-stage)** (an external `2:1` dimetric Godot 4 visual client). If you are exporting a standalone Godot 4 project (`world-forge-export-godot`) or an Unreal Engine 5 data pack (`world-forge-export-unreal`), you can skip this page and go directly to [Godot Export](/world-forge/handbook/export-godot/) or [Unreal Export](/world-forge/handbook/export-unreal/).
:::

A world running across `ai-rpg-engine` and `ai-rpg-stage` relies on three coordinate systems that must never be implicitly converted into one another. **Salt Road: The Long Quay** (`dogfood/worlds/salt-road.ts`) is the worked six-zone harbour example. Change one lever at a time, re-export, and inspect the result — mixing simulation placement with client drawing coordinates is how an NPC ends up drawn in a room the simulation says they are not in.

## Glossary of Multi-Repo Terms

- **Salt Road (`dogfood/worlds/salt-road.ts`)** — A six-zone mercantile harbour world (*Salt Road: The Long Quay*) authored in TypeScript to test simulation-to-client separation, party-gated doors, floor textures, and ambient audio cues.
- **`ai-rpg-engine` TCP sidecar (`--listen`)** — Running `ai-rpg-engine` as a local TCP socket process (`--listen`) paired with a fixture manifest (such as `fixtures/salt-road.manifest.json`) so `ai-rpg-stage` can subscribe to simulation state and send player actions.
- **`ai-rpg-stage` & join-graph `world.tscn`** — The external Godot 4 dimetric client ([`mcp-tool-shop-org/ai-rpg-stage`](https://github.com/mcp-tool-shop-org/ai-rpg-stage)). Unlike a standalone Godot 4 export (which emits a playable `CharacterBody2D` pawn and `res://world_data/*.tres`), the stage fixture (`dogfood/export-stage-fixture.ts`) emits a **join graph**: `Node2D` zone nodes carrying `metadata/zone_id` and entry-gate text that `ai-rpg-stage` joins against simulation zone IDs.
- **Sandbox scaling (`scaleForSandbox`)** — The geometry helper in `dogfood/worlds/sandbox-scale.ts` that scales Cartesian 2D grid coordinates and building footprints by `3×` (`SANDBOX_SCALE = 3`) and upsizes `tileSize` from `32` px to `48` px (`SANDBOX_TILE_SIZE = 48`) for town-scale playability. It explicitly skips `WorldProject.presentation` so hand-authored dimetric diamond cells stay intact.
- **Sensory / audio cue payload ("felt" cues)** — Non-simulation presentation cues (such as ambient audio `cueId` strings mapped to `assets/felt/<cueId>.wav` in `ai-rpg-stage`, or surface plate IDs like `stone_wet`). Missing `.wav` files fall back to a synthesized sine tone in the stage mixer, and cue IDs are never included in the simulation content hash.
- **Negative-control doctored scene (`--doctor`)** — Flag on `dogfood/export-stage-fixture.ts` that writes an additional `world.doctored.tscn` with one zone's `metadata/zone_id` intentionally mutated to `<id>-DOCTORED`. `ai-rpg-stage` runs its join verifier against this negative-control fixture to prove the test fails ("goes RED") when scene and pack zone IDs drift apart.

## The three grids

| Grid | Unit | Where you edit it | Does the simulation hash it? |
|---|---|---|---|
| Simulation occupancy | `zoneId` | `zones`, `entityPlacements`, `entryGate` | Yes. Authoritative record of who is in which zone and whether a gate opens. |
| Cartesian 2D | `gridX` / `gridY` (`tileSize` 32 px, scaled `×3` at 48 px by `scaleForSandbox`) | Visual editor canvas and standalone Godot `.tscn` | No. |
| Dimetric 2.5D | `256×128` diamond cells, `span` 3 per zone | `WorldProject.presentation` (JSON / TypeScript) | No. `ai-rpg-stage` draws this and never sends coordinates back to the engine. |

`scaleForSandbox()` multiplies Cartesian 2D geometry (`gridX`, `gridY`, `gridWidth`, `gridHeight`, `width`, `height`, and replicated `tileLayers` cells) and skips `presentation` by property name. Every cell in `presentation` is copied verbatim, never computed from `gridX` / `gridY`.

## Levers, and the repo that hears them

| You want | Lever | Heard by |
|---|---|---|
| Another room | A `Zone`, its `neighbors`, and its `description` prose | `ai-rpg-engine`, joined to a stage scene node by `zoneId` |
| A door that explains itself | `Zone.entryGate` (`conditions`, `hard` or `soft` `mode`, and `reason`) | `ai-rpg-engine` evaluates the gate; `ai-rpg-stage` only displays `reason` |
| A person in a room | `entityPlacements[].zoneId` | `ai-rpg-engine` (included in simulation content hash) |
| Where that person *stands* on the diamond grid | `presentation.occupancy[].cell` and `facing` | `ai-rpg-stage` (unhashed; must sit inside that zone's `span × span` box and match `entityPlacements[].zoneId`) |
| Wet stone, dirt, or dry stone floor plates | `presentation.floor` plate ID (`stone_wet`, `stone_a`, `dirt_a`, `dirt_b`) | `ai-rpg-stage` floor atlas (if `presentation.floor` is omitted in Salt Road, `ai-rpg-stage` defaults `long-quay` to `stone_wet`) |
| Where a zone anchors on the dimetric map | `presentation.zoneCells` | `ai-rpg-stage` |
| An item in an entity's inventory | `itemPlacements` with `{ itemId, entityId }` | `ai-rpg-engine` (a floor prop without `entityId` is a visual stage marker, not an inventory grant) |
| What ambient or event sound plays | Audio `cueId` on the stage event payload (`assets/felt/<cueId>.wav` in `ai-rpg-stage`) | `ai-rpg-stage` audio mixer (plays a synthesized sine-wave fallback if the `.wav` file is absent; never hashed by the engine) |

`presentation` is not part of the `ai-rpg-engine` `ContentPack` schema. Instead, `dogfood/export-stage-fixture.ts` writes `presentation` onto the stage's `pack.json`, while the engine output (`--engine-out`) retains only the top-level keys allowed by `@ai-rpg-engine/content-schema` 4.x.

## Salt Road, one change at a time

The authored world lives at `dogfood/worlds/salt-road.ts`. From a `world-forge` checkout, export both the `ai-rpg-stage` fixture directory and the `ai-rpg-engine` 4.x pack in one command:

```bash
npx tsx dogfood/export-stage-fixture.ts \
  --world=salt-road \
  --out=<path-to-ai-rpg-stage>/fixtures \
  --doctor \
  --strict \
  --engine-out=dogfood/output/salt-road/pack.json
```

`--strict` refuses to write if any `presentationAdvisories()` warning fires (such as an actor cell outside its zone's `span`, an actor drawn in a different zone than `entityPlacements[].zoneId`, or a missing `player` row). The `world.tscn` it writes is a **join graph** (zone nodes and entry-gate metadata, with no `CharacterBody2D` pawn or `res://world_data/` resources).

To play interactively from an [`ai-rpg-stage`](https://github.com/mcp-tool-shop-org/ai-rpg-stage) checkout, run `node tools/play.mjs`, which launches the `ai-rpg-engine` TCP sidecar (`--listen`) reading `fixtures/salt-road.manifest.json` beside the exported engine pack.

### Prerequisites, `--doctor`, and `--strict`

- **Prerequisites** — run from a `world-forge` checkout after `npm install` and `npm run build` (provides `tsx` and `@ai-rpg-engine/content-schema` `ALLOWED_PACK_KEYS`). Pass a registered `--world=<name>` (`coverage` | `proof` | `salt-road`) and `--out=<dir>` (for example `<path-to-ai-rpg-stage>/fixtures`; created automatically if absent). Missing `--out`, bare `--engine-out` without a file path, unknown `--world`, or unknown flags print usage to `stderr` and exit `2`.
- **Built-in self-checks (always run, exit `1` before writing)** — verifies non-empty unique `zoneIds`, authored `Zone.entryGate` count parity with `pack.json` and `.tscn` `metadata/entry_gate_mode`, `metadata/zone_id` presence for every zone in `world.tscn`, absence of full-project `CharacterBody2D` / `res://scripts/player.gd` / `res://world_data/` references, zone-set parity between Godot and `--engine-out`, and all 8 `presentationAdvisories(project)` rules whenever `project.presentation` is defined.
- **`--strict` (exit `1` before writing)** — promotes any `[presentation]` advisory warning in `exportToGodot` (`result.warnings`) to a non-zero exit before `world.tscn` or `pack.json` is touched (non-presentation warnings do not trip `--strict`). To resolve a `--strict` failure, inspect the rule printed on `stderr` and fix `WorldProject.presentation`: ensure every `zoneCells` and `floor` key is a valid zone ID, every `occupancy` row's `zone` matches `entityPlacements[].zoneId` and has a `zoneCells` anchor, every `occupancy[].cell` falls within its zone's inclusive `span × span` box from that anchor, a row with `id: 'player'` exists, and `occupancy[].id` values are unique (see all 8 rules in [Schema & Types](/world-forge/handbook/schema/)).
- **`--doctor` (negative-control fixture)** — after writing `world.tscn` and `pack.json`, also emits `world.doctored.tscn` with one zone's `metadata/zone_id` mutated to `<id>-DOCTORED` (exiting `1` if the marker cannot be altered). `ai-rpg-stage` uses this file as a negative control in CI to prove its scene-to-pack join verifier fails when a `zone_id` drifts.

## Related references

- Types and the eight presentation advisories: [Schema & Types](/world-forge/handbook/schema/).
- What the standalone Godot 4 exporter keeps, approximates, and drops: [Godot Export](/world-forge/handbook/export-godot/).
- What `ai-rpg-engine` 4.x loads and validates: [AI RPG Export & Import](/world-forge/handbook/export/).
- How visual clients consume simulation descriptors: `ai-rpg-engine`'s [Visual Clients](https://mcp-tool-shop-org.github.io/ai-rpg-engine/handbook/66-visual-clients/).
