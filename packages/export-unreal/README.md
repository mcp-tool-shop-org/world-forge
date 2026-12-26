<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/export-unreal/logo.png" alt="World Forge" width="400">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@world-forge/export-unreal"><img src="https://img.shields.io/npm/v/@world-forge/export-unreal.svg" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

# @world-forge/export-unreal

Export pipeline for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — converts a `WorldProject` (or `.wfproject.json` `ProjectBundle`, automatically unwrapped by the CLI) into an **Unreal Engine 5** content pack tuned for 2.5D games.

## Install

```bash
npm install @world-forge/export-unreal
```

## API

Choose this exporter for Unreal Engine 5 2.5D projects. For the AI RPG Engine, use `@world-forge/export-ai-rpg`. For Godot 4, see `@world-forge/export-godot`.

```typescript
import { exportToUnreal } from '@world-forge/export-unreal';

const result = exportToUnreal(myProject);
if (!result.success) {
  console.error(result.errors);
} else {
  const { contentPack, warnings, fidelity } = result;
}
```

## CLI

```bash
npx world-forge-export-unreal project.json --out ./UnrealPack
npx world-forge-export-unreal project.json --out ./UnrealPack --watch
npx world-forge-export-unreal project.json --validate-only
npx world-forge-export-unreal project.json --out ./UnrealPack --sign
npx world-forge-export-unreal project.json --out ./UnrealPack --warnings-only --strict
npx world-forge-export-unreal --summary ./UnrealPack
npx world-forge-export-unreal --verify ./UnrealPack
npx world-forge-export-unreal --diff ./prev ./new [--detailed]
npx world-forge-export-unreal --version
```

### `--watch` (UE-FT-009)

Watches the source `project.json` (by watching its parent directory so atomic editor rename-on-save never drops the handle), debounces burst writes (`~120ms`), and stages atomic rebuilds into `--out` (`pack.json` written last). Transient JSON syntax or validation errors are logged without overwriting the last-known-good pack. Rejects incompatible flags (`--validate-only`, `--dry-run`, `--summary`, `--verify`, `--diff`, `--detailed`, `--version`). Stop cleanly with `Ctrl+C` (`SIGINT`/`SIGTERM`).

### `--sign` (UE-FT-007)

Attaches an optional SHA-256 integrity manifest to `pack.json` under `Meta.Signature`, covering both `Meta` (`signedFields`) and per-file SHA-256 digests (`Signature.files`) for every exported payload file on disk:

```json
{
  "Signature": {
    "algorithm": "sha256",
    "value": "<64-char hex>",
    "signedFields": ["Id", "Name", "Description", "Version", "...", "FormatVersion"],
    "files": {
      "actors/manifest.json": "<64-char sha256 hex>",
      "connections.json": "<64-char sha256 hex>",
      "world-partition.json": "<64-char sha256 hex>",
      "zones/zone-entrance.json": "<64-char sha256 hex>"
    }
  }
}
```

The signature is an integrity check, not a MAC — anyone with the pack can re-hash it. To verify an on-disk pack in Node or CI, pass `{ packDir }` to `verifyPackSignature(meta, { packDir })` (or call `await verifyPackPayloadOnDisk(meta, packDir)`) from `@world-forge/export-unreal/signing` (Node-only; the package root is browser-safe and does not load `node:crypto`). Calling `verifyPackSignature(meta)` without `{ packDir }` checks only in-memory `Meta` and the embedded `Signature.files` map without hashing payload files on disk. CLI `--verify` verifies both `Meta` and all payload files on disk and exits non-zero on mismatch, missing files, unexpected unsigned payload files, or an unsigned pack. Omit `--sign` for unsigned packs (default, backward compatible).

### `--summary <pack-dir>` / `--verify <pack-dir>` / `--diff <prev> <new>` (UE-FT-005)

Human-readable change review over exported packs. `--summary` prints counts + `FormatVersion` (with `FormatStatus`: `current`, `migratable`, `forward-compat`, `incompatible`, or `malformed`, plus migration chain and optional HISM batch counts) + signature status (running full-pack payload verification on disk when `Signature` is present, and exiting 0 even if `INVALID` so operators can inspect broken packs). `--verify` checks `FormatVersion` compatibility (exiting 1 on malformed or unsupported major versions such as `2.0.0`) plus `Meta` and all signed payload files on disk (`zones/*.json`, `districts/*.json`, `actors/*.json`, `connections.json`, `world-partition.json`) and exits 1 on mismatch or an unsigned pack. `--diff` compares two pack directories and reports added / removed / changed zones, districts, actors, parallax layers, transitions, and spawns, plus `FormatVersion` compatibility warnings, migration chains, and `Signature` changes (exiting 0 even when differences exist). Add `--detailed` to list the ids.

## Pack format versioning (UE-FT-008)

`Meta.FormatVersion` is a semver string. Versioning rules:

- **Major bump** — required field added/removed, or semantics change. Old loaders must refuse.
- **Minor bump** — optional field added (additive, back-compatible). Old loaders ignore new fields.
- **Patch bump** — doc-only.

The current format is `1.4.0` (`1.0.0 → 1.1.0` added optional `Signature`; `1.1.0 → 1.2.0` added strata / tile cells / props / typed hazards; `1.2.0 → 1.3.0` added PlayerStart spawn locations in `actors/spawns.json`; `1.3.0 → 1.4.0` added optional HISM `InstancingHints` on `Props` and `Tiles` manifests). The full-pack migration runner (`migrateUnrealPack` + `PACK_MIGRATIONS`, plus legacy `migratePack`) walks older packs forward on import; unknown majors are rejected with a clear error naming the version, and newer minors load with a forward-compat warning.

## Output layout

Writing to `--out ./UnrealPack` produces:

```
UnrealPack/
  pack.json                       — manifest (id, name, version, FormatVersion, optional Signature)
  zones/<id>.json                 — one Primary Data Asset JSON per zone (includes ParallaxLayers)
  districts/<id>.json             — one per district
  actors/manifest.json            — entity placements grouped by zone, BP-class tag per role
  actors/parallax-manifest.json   — one parallax actor per ParallaxLayer across all zones
  actors/transitions.json         — placed transition entities (elevators, warps, lifts)
  actors/strata.json              — discrete vertical strata + stratum links (ZBand, VisibleStrata)
  actors/tiles.json               — per-layer cells (GridX/Y, TileId, AtlasCol/Row, Walkable) + CollisionBoxes + HismClusters + InstancingHints
  actors/props.json               — placed props with walkable collision + HISM InstancingHints (UE-FT-006)
  actors/hazards.json             — typed hazard definitions + zone-covering volume actors
  actors/spawns.json              — PlayerStart spawn locations (cm, Z-up)
  connections.json                — ZoneConnection → LevelStreamingHint
  world-partition.json            — grid cell hints (gridWidth/gridHeight → UE cells)
  fidelity.json                   — what was lossless / approximated / dropped
```

Re-exporting into an existing `--out` directory automatically prunes stale `zones/*.json` and `districts/*.json` files from removed or renamed zones and districts before writing (and before `--sign` computes `Signature.files`).

Each zone file carries transformed coordinates in Unreal units (centimetres, Z-up, Y-flipped) and 2.5D-specific fields (elevation, parallax layers, skyline ref, StratumId/ZBand, EntryGate, HazardRefs). `TilesetAssetId` is kept; the cell grid and walkable collision live in `actors/tiles.json` so a loader can reconstruct the gameplay plane. ParallaxLayers also live on each zone asset, so loaders can pick the zone files **or** `actors/parallax-manifest.json` — not both, or backdrops spawn twice.

## Coordinate transform

Pure functions in `coordinate-transform.ts`:

- `pixelsToUnrealCm(pixels, tileSize)` — 1 tile = 100 UE cm by default (1 m).
- `elevationToZ(elevationMeters)` — meters → UE cm.
- `worldForgeToUnrealAxis({ x, y, elevation? })` → `{ X, Y, Z }` (Y-down → Z-up, Y flipped).

## 2.5D awareness

When a zone has `elevation`, `elevationRange`, `parallaxLayers`, or `skylineRef`, the exporter preserves them in the zone asset so the UE5 loader can:

- place the zone volume at the right Z offset,
- stack multi-level zones using `elevationRange.floor` / `elevationRange.ceiling`,
- spawn parallax backdrop actors per `ParallaxLayer` (sorted by `depth`, scrolled by `scrollFactor`),
- bind the skybox / skyline mesh to `skylineRef`.

Projects without 2.5D fields still export cleanly — elevation defaults to 0 and parallax layers are simply omitted.

## UE5 integration

**This package ships the pack, not the loader.** You bring (or build) a small UE5 plugin — Blueprint or C++ — that reads the JSON tree and spawns the world. A concrete loader plugin is not shipped with this npm package; it lives on the UE5 side of the wall where the engine is.

Expected loader contract:

1. Read `pack.json` once to pin the source project id, `TileSizeCm`, and `FormatVersion`. Bail early if `FormatVersion` is past the loader's supported major.
2. Iterate `zones/<id>.json` — each file is a UE5 Primary Data Asset payload with zone extent in UE cm (Z-up, Y-flipped), elevation in cm, parallax layers, StratumId/ZBand, EntryGate, HazardRefs, and the tileset/background/skyline asset ids.
3. Consult `world-partition.json` to size the streaming grid (`CellsX`, `CellsY`, `CellSizeCm`) and pick a loader strategy (always-loaded for small maps, streaming cells for open worlds).
4. Read `connections.json` to wire LevelStreaming edges and set up teleport/load volumes per `StreamMode`.
5. Iterate `actors/manifest.json` — entities are grouped by zone, each with a role tag (`npc`, `enemy`, `merchant`, `quest-giver`, `companion`, `boss`) the loader maps to a Blueprint class. `LocationCm` is already in UE space.
6. Read `actors/parallax-manifest.json` — one actor per parallax layer keyed by `ZoneId` + `LayerId`. ParallaxLayers also live on each zone asset; pick one source so backdrops are not spawned twice.
7. Read `actors/transitions.json` — elevators, warps, and lifts with `LocationCm` already in UE space.
8. Read `actors/strata.json` — discrete vertical layers + stair/ladder/elevator links. Stamp `StratumId`/`ZBand` from each zone asset for draw/PVS order.
9. Read `actors/tiles.json` — per-layer cells (atlas coords or Color/Opacity), CollisionBoxes from `!walkable` tiles, HISM instance transforms (`HismClusters` + `InstancingHints` when a zone meets the tile threshold, configurable via `options.hism`).
10. Read `actors/props.json` — placed props with footprint + CollisionBoxes from `!walkable` definitions + additive HISM `InstancingHints` for repeated prop placements per zone (`>= 2` by default, configurable via `options.hism`).
11. Read `actors/hazards.json` — typed definitions + zone-covering volume actors (trigger, effects, passability, vision, weather).
12. Read `actors/spawns.json` — PlayerStart spawn locations (`LocationCm` in UE space + `IsDefault` flag; optional on pre-1.3 packs).
13. Surface `fidelity.json` to content authors — the `dropped` / `approximated` entries tell them what didn't round-trip and why.

A reference UE5 loader will be published alongside the Star Freight UE5 project when it lands.

## Peer packages

`@world-forge/export-ai-rpg` targets the `ai-rpg-engine` ContentPack format. `@world-forge/export-godot` is the Godot 4 target. All three exporters consume the same `WorldProject` — pick the one that matches your engine.
