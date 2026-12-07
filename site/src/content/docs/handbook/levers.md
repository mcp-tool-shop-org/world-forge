---
title: Authoring levers
description: Which knob changes the simulation, which knob only changes the drawing, and where Salt Road keeps each one.
sidebar:
  order: 10
---

A world you can play is three agreements that must not be converted into each other. Salt Road, the felt harbour, is the worked example. Turn one lever, export, and look. Turning two at once is how a person ends up drawn in a room the simulation says they are not in.

## The three grids

| Grid | Unit | Where you edit it | Does the simulation hash it? |
|---|---|---|---|
| Occupancy | zone id | `zones`, `entityPlacements`, entry gates | Yes. This is who is where, and whether the door opened. |
| Cartesian | `gridX` / `gridY`, tile 32, then ×3 at 48 in the sandbox | the editor canvas and the Godot `.tscn` | No. |
| Dimetric | 256×128 diamond, `span` 3 | `WorldProject.presentation` | No. The stage draws this and never sends it back. |

`scaleForSandbox` multiplies cartesian geometry and skips `presentation` by name. A cell in `presentation` is copied, not computed from `gridX` / `gridY`.

## Levers, and the repo that hears them

| You want | Lever | Heard by |
|---|---|---|
| Another room | a zone, its neighbours, its prose | engine, joined to a scene node by zone id |
| A door that explains itself | `entryGate` conditions, `hard` or `soft`, and `reason` | engine refuses; stage only displays the reason |
| A person in a room | `entityPlacements[].zoneId` | engine. Hashed. |
| Where that person *stands* on the diamond | `presentation.occupancy[].cell` and `facing` | stage. Not hashed. Must sit inside that zone's `span` box, and the zone must match the placement. |
| Wet stone, dirt, dry stone | `presentation.floor` plate id (`stone_wet`, `stone_a`, `dirt_a`, `dirt_b`) | stage atlas. Absent `floor` still wets the long quay. |
| The anchor of a zone on the map | `presentation.zoneCells` | stage. |
| A thing in someone's inventory | engine `itemPlacements` of `{ itemId, entityId }` | engine. A zone-standing prop is not this. The guild seal on the counting-house floor is a stage marker, not a give-item. |
| What the player hears | cue id on the felt payload, file `assets/felt/<cueId>.wav` in the stage | stage mixer. Missing file is a sine stand-in. The cue id is never hashed. |

`presentation` is not a field on the engine `ContentPack`. The stage fixture writes it onto `pack.json`. The sidecar file keeps only the keys engine 4.0 (`@ai-rpg-engine/content-schema` 4.x) loads.

## Salt Road, one change at a time

The authored world is `dogfood/worlds/salt-road.ts`. Export both lanes from one command:

```bash
npx tsx dogfood/export-stage-fixture.ts \
  --world=salt-road \
  --out=<ai-rpg-stage>/fixtures \
  --doctor \
  --strict \
  --engine-out=dogfood/output/salt-road/pack.json
```

`--strict` refuses to write when a presentation advisory fires (a cell outside its zone, a person drawn in the wrong room, no `player` row). The scene it writes is a **join graph**: zone nodes and gate text, and no play pawn. A full Godot project export still emits `CharacterBody2D` and `world_data`; the stage project cannot instance those paths.

Play from the stage checkout with `node tools/play.mjs`. The sidecar is TCP `--listen`, with `fixtures/salt-road.manifest.json` beside the engine pack.

### Prerequisites, `--doctor`, and `--strict`

- **Prerequisites** — run from a `world-forge` checkout after `npm install` (provides `tsx` and `@ai-rpg-engine/content-schema` `ALLOWED_PACK_KEYS`). Pass a registered `--world=<name>` (`coverage` | `proof` | `salt-road`) and `--out=<dir>` (for example `<ai-rpg-stage>/fixtures`; created automatically if absent). Missing `--out`, bare `--engine-out` without a file path, unknown `--world`, or unknown flags print usage to `stderr` and exit `2`.
- **Built-in self-checks (always run, exit `1` before writing)** — verifies non-empty unique `zoneIds`, authored `Zone.entryGate` count parity with `pack.json` and `.tscn` `metadata/entry_gate_mode`, `metadata/zone_id` presence for every zone in `world.tscn`, absence of full-project `CharacterBody2D` / `res://scripts/player.gd` / `res://world_data/` references, zone-set parity between Godot and `--engine-out`, and all 8 `presentationAdvisories(project)` rules whenever `project.presentation` is defined.
- **`--strict` (exit `1` before writing)** — promotes any `[presentation]` advisory warning in `exportToGodot` (`result.warnings`) to a non-zero exit before `world.tscn` or `pack.json` is touched (non-presentation warnings do not trip `--strict`). To resolve a `--strict` failure, inspect the rule printed on `stderr` and fix `WorldProject.presentation`: ensure every `zoneCells` and `floor` key is a valid zone ID, every `occupancy` row's `zone` matches `entityPlacements[].zoneId` and has a `zoneCells` anchor, every `occupancy[].cell` falls within its zone's inclusive `span × span` box from that anchor, a row with `id: 'player'` exists, and `occupancy[].id` values are unique (see all 8 rules in [Schema & Types](/world-forge/handbook/schema/)).
- **`--doctor` (RED control fixture)** — after writing `world.tscn` and `pack.json`, also emits `world.doctored.tscn` with one zone's `metadata/zone_id` mutated to `<id>-DOCTORED` (exiting `1` if the marker cannot be altered). `ai-rpg-stage` uses this file as a negative control to prove its scene-to-pack join verifier actually fails on a drifted `zone_id`.

## Where the rest of the book is

- Types and the eight presentation advisories: [Schema & Types](/world-forge/handbook/schema/).
- What the Godot exporter keeps, approximates, and drops: [Godot Export](/world-forge/handbook/export-godot/).
- What the engine actually loads: [Engine Export](/world-forge/handbook/export/).
- How the client draws a lever you already set: the stage handbook's authoring levers, and the engine's [Visual Clients](https://mcp-tool-shop-org.github.io/ai-rpg-engine/handbook/66-visual-clients/).
