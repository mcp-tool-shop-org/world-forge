---
title: Unreal Export Pipeline
description: How WorldProject becomes a versioned, signed UnrealContentPack for a UE5 project
sidebar:
  order: 8
---

The `@world-forge/export-unreal` package converts a `WorldProject` into a directory of JSON files — an **UnrealContentPack** — that a UE5 project can load at runtime. Unlike the AI RPG exporter, which targets a single consumer's schema, the Unreal exporter targets a neutral 2.5D content contract that any UE5 project can implement against.

## Pipeline Overview

1. **Validate** — `validateProject()` runs structural checks. Invalid projects fail loudly, with zone / entity / asset ids named in the error.
2. **Convert zones** — Every `Zone` becomes an `UnrealZoneDataAsset` with elevation, sky / lighting metadata, collision channel, physics overrides, and parallax layer references.
3. **Convert entities** — `EntityPlacement[]` becomes the actor spawn manifest. Placements in missing zones are NOT silently dropped — they land in `UnrealDroppedEntity[]` with zone-id context so the loader can surface the loss.
4. **Convert districts, transitions, connections, and World Partition hints** — districts write one JSON file each under `districts/`, transitions write `actors/transitions.json`, and connections/cells write `connections.json` and `world-partition.json`. (`landmarks` and `encounterAnchors` are classified in `KNOWN_DROPPED` and recorded in `fidelity.json` whenever authored.)
5. **Convert strata, tiles, props, hazards, spawns, gates** — vertical strata and links, tile layers, prop placements, typed hazard refs, `PlayerStart` spawns, and zone `EntryGate` land in the pack (not overlay-only).
6. **Compose Meta** — `buildMeta` produces `UnrealPackMeta`; Node-side `--sign` (or `composeSignedMeta`) attaches an optional SHA-256 `Signature`.
7. **Write files** — root manifests and `actors/*.json` write sequentially, then `zones/*.json` and `districts/*.json` write concurrently via `Promise.allSettled`. Any write rejection aggregates every failed path on `stderr` and exits `1`, leaving a **partially written `--out` directory on disk** that UE5 must not load.

## CLI

### Export

```bash
# Export a pack
npx world-forge-export-unreal project.json --out ./my-pack

# Watch project.json and rebuild atomically on save (UE-FT-009)
npx world-forge-export-unreal project.json --out ./my-pack --watch

# Override world scale (default: 100 cm per tile)
npx world-forge-export-unreal project.json --out ./my-pack --tile-size-cm 150

# Include an integrity hash in the pack metadata
npx world-forge-export-unreal project.json --out ./my-pack --sign

# Validate only
npx world-forge-export-unreal project.json --validate-only

# Verbose output — fidelity breakdown per domain (add --warnings-only to hide lossless/info entries)
npx world-forge-export-unreal project.json --out ./my-pack --verbose --warnings-only
```

### Review and verify a pack without re-exporting

```bash
# Human-readable summary: zone + entity counts, FormatVersion, signature state, size
npx world-forge-export-unreal --summary ./my-pack

# Verify pack Signature (exits non-zero on mismatch or unsigned pack)
npx world-forge-export-unreal --verify ./my-pack

# Diff two packs structurally (e.g., "what changed since the last export?")
npx world-forge-export-unreal --diff ./my-pack-v1 ./my-pack-v2

# Diff with specific zone / entity ids that changed
npx world-forge-export-unreal --diff ./my-pack-v1 ./my-pack-v2 --detailed
```

`--summary`, `--verify`, and `--diff` short-circuit before the export pipeline, so they don't need a `project.json` argument.

### Emitted Files (`--out`)

`--out <dir>` (default `./UnrealPack`, must not start with `-`) writes the following on-disk layout:

| Path | Content |
|------|---------|
| `pack.json` | `UnrealPackMeta` manifest (`Id`, `Name`, `Version`, `SourceProjectId`, `TileSizeCm`, `SourceTileSizePx`, `FormatVersion` `1.4.0`, optional `Signature`) |
| `zones/<id>.json` | One `UnrealZoneDataAsset` Primary Data Asset JSON per zone (`OriginCm`, `ExtentCm`, `ElevationCm`, sky/lighting, `CollisionChannel`, physics, `StratumId`/`ZBand`, `EntryGate`, `HazardRefs`) |
| `districts/<id>.json` | One `UnrealDistrictDataAsset` JSON per district |
| `actors/manifest.json` | `UnrealActorManifest` — entity placements grouped by zone with Blueprint class tags per role, plus `Incomplete` and `Dropped[]` |
| `actors/spawns.json` | `UnrealPlayerStart[]` — `PlayerStart` spawn locations in cm, Z-up (`IsDefault` marks the primary player spawn; added in `FormatVersion` `1.3.0`) |
| `actors/parallax-manifest.json` | `UnrealParallaxManifest` — one `UnrealParallaxActor` per `ParallaxLayer` across all zones (`SuggestedScale`, `ParentZoneOriginCm`) |
| `actors/transitions.json` | `UnrealTransitionEntity[]` — placed elevators, warps, cargo lifts, transporters, and stairwells |
| `actors/strata.json` | `UnrealStrataManifest` — discrete vertical strata and cross-level stratum links |
| `actors/tiles.json` | `UnrealTileManifest` — per-layer tile cells, walkable collision, `HismClusters: UnrealHismCluster[]` (`ZoneId`, `TileId`, `InstanceTransforms`, emitted at `HISM_TILE_THRESHOLD = 50`), and additive optional `InstancingHints` (`UE-FT-006`) |
| `actors/props.json` | `UnrealPropManifest` — placed props with walkable collision and additive optional `InstancingHints` grouping repeated `PropId` placements per zone (`UE-FT-006`) |
| `actors/hazards.json` | `UnrealHazardManifest` — typed `HazardDefinition` entries and zone-covering volume actors |
| `connections.json` | `UnrealLevelStreamingHint[]` — `ZoneConnection` level-streaming hints |
| `world-partition.json` | `UnrealWorldPartitionHint` — grid cell dimensions (`CellsX`, `CellsY`, `CellSizeCm`) |
| `fidelity.json` | `FidelityReport` — lossless / approximated / dropped breakdown (including any authored `KNOWN_DROPPED` fields such as `landmarks`, `encounterAnchors`, `dialogues`, `lootTables`, or town structures) |

:::caution[Partial writes on disk I/O errors]
Because `pack.json` and `actors/*.json` are written before concurrent `zones/*.json` and `districts/*.json` writes settle, a disk-full or permission failure exits `1` (`Pack incomplete: N file write(s) failed`) with a partially populated `--out` directory left on disk. In CI or release scripts, export to a clean temporary staging directory and delete it on non-zero exit before copying into your UE5 project.
:::

### CLI Exit Codes & Verification Behavior

| Mode / Flag | Exit `0` | Exit `1` |
|-------------|----------|----------|
| `<project.json> [--out <dir>]` | Validation and all file writes succeeded (dropped entities/transitions emit `Warning:` diagnostics on `stderr` and set `Actors.Incomplete`, while still exiting `0`) | Unknown or leading flags, invalid `--tile-size-cm`, missing/unparseable `project.json`, `validateProject()` errors, or any file write failure |
| `<project.json> --out <dir> --watch` | Initial export succeeded; watches parent directory (~120 ms debounce, atomic temp+rename staging), survives transient `ENOENT` / JSON / validation errors without pruning last-known-good files, and exits `0` on `SIGINT`/`SIGTERM` (allowed flags: `--out`, `--tile-size-cm`, `--sign`, `--verbose`, `--warnings-only`) | Combined with `--validate-only`, `--dry-run`, `--version`/`-v`/`-V`, `--summary`, `--verify`, `--diff`, or `--detailed`, or given a directory / exported `pack.json` instead of `<project.json>` |
| `<project.json> --validate-only` | Structural validation and converter checks passed (prints advisory warnings to `stdout`, writes nothing) | Any schema validation error, invalid option, or unreadable/invalid `project.json` |
| `--summary <dir>` | `pack.json` and pack directories were read and summarized (includes `FormatStatus`, migration steps, and HISM batch counts) | `<dir>` or `pack.json` is missing, unreadable, or invalid JSON |
| `--verify <dir>` | `pack.json` is present, passes `migrateUnrealPack()` / semver checks, is signed, and `verifyPackSignature(Meta)` matches (`Signature valid (sha256).`) | `<dir>` / `pack.json` is missing or unreadable, `FormatVersion` is malformed or an unsupported major version (e.g. `2.0.0`), pack was exported without `--sign` (`pack is not signed`), or `Meta.Signature` digest mismatches (`pack signature is INVALID`). Note: `Signature` hashes `pack.json` `Meta` fields (including `FormatVersion`), not sibling `zones/*.json` or `actors/*.json` files |
| `--diff <prev> <new> [--detailed]` | Both packs were read and the structural diff was printed (exits `0` whether packs are identical or changed) | Missing/flag-like directory arguments or either pack's `pack.json` is missing or invalid JSON |

## Pack Format Version

Every pack records its format version in `pack.Meta.FormatVersion`. The current format version is **`1.4.0`**.

**Versioning rules:**
- **Major bump** — a required field was added, an existing field's semantics changed, or a field was removed. Old loaders cannot read the new pack.
- **Minor bump** — an optional field was added. Old loaders can read the new pack and will ignore the unknown field.
- **Patch bump** — docs, formatting, or non-structural changes.

**Import & migration behavior (`UE-FT-008`)** — `importFromUnreal(pack)` (as well as `summarizePack()`, `diffPacks()`, and `--verify`) runs `migrateUnrealPack(pack, targetVersion = UNREAL_PACK_FORMAT_VERSION)` before the major-keyed dispatcher (retaining `migratePack()` as a backward-compatible `Meta`-only wrapper):
- **Null / malformed checks** — rejects non-object `pack` / `pack.Meta` and non-`N.N.N` `FormatVersion` strings with typed errors (`UNKNOWN_MAJOR`, `MALFORMED_VERSION`, `NO_PATH`).
- **Unknown major** — hard error, names the version. The loader in your UE5 project should handle this error by refusing to load the pack and surfacing a message to the operator.
- **Older minor** — pure, non-mutating migration steps bring older packs up to `1.4.0`:
  - `1.0.0 → 1.1.0` — additive optional SHA-256 `Signature` field on `Meta`
  - `1.1.0 → 1.2.0` — additive `Strata`, `Tiles`, `Props`, `Hazards` pack arrays (backfills empty manifests)
  - `1.2.0 → 1.3.0` — additive `Spawns[]` `PlayerStart` locations (backfills `Spawns: []`)
  - `1.3.0 → 1.4.0` — normalizes optional HISM `InstancingHints` on `Tiles` and `Props` without mutating input
- **Newer minor** — the pack loads; a `forward-compat` warning lands in the migration/fidelity report naming the version, so the UE5 loader can tell the operator "this pack is newer than your loader supports, some fields may be ignored."

## HISM Instancing (`UE-FT-006`)

To avoid spawning individual static mesh actors for large tile surfaces or repeated interior props:

- **Tile HISM clusters (`actors/tiles.json`):** `HISM_TILE_THRESHOLD = 50`. When a zone contains `>= 50` tiles, `convertTileLayers()` emits `UnrealHismCluster` entries (`{ ZoneId, TileId, InstanceTransforms }`) in `Tiles.HismClusters`, alongside additive optional `InstancingHints` (`{ BatchKey, ZoneId, AssetId, AssetKind, ImagePath / TilesetId, InstanceCount, InstanceTransforms }`).
- **Prop HISM hints (`actors/props.json`):** `UnrealPropManifest` emits additive optional `InstancingHints` grouping repeated `PropId` placements per zone (when placement count meets threshold or when `UnrealExportOptions.hism` is enabled).

## Pack Signing

As of v4.4.0, packs can carry an optional SHA-256 integrity hash. This is **not** a MAC — there's no shared key. It's a "did this pack change between export and load?" check, useful when shipping an UnrealContentPack as a release asset.

### Signed shape

```typescript
type UnrealPackMeta = {
  FormatVersion: string;
  // ...standard meta fields...
  Signature?: {
    algorithm: 'sha256';
    value: string;           // hex-encoded digest
    signedFields: string[];  // ordered list of covered Meta fields
  };
};
```

`signedFields` is explicit so verifiers re-canonicalize using the list recorded in the signature. `FormatVersion` is always included in the signed set — this blocks a downgrade-attack style tampering where someone rewrites FormatVersion to confuse a newer loader.

### Verification

Import does **not** auto-verify (backward-compat: old packs have no signature and must still load). Verification is opt-in:

```typescript
import { verifyPackSignature } from '@world-forge/export-unreal/signing';

const { valid, reason } = verifyPackSignature(pack.Meta);
if (!valid) {
  throw new Error(`UnrealContentPack signature invalid: ${reason}`);
}
```

Your UE5 loader can call `verifyPackSignature` at load time and refuse the pack on failure. CI can call it against a release asset to catch corruption before shipping.

## Expected Loader Contract (in your UE5 project)

The **loader plugin lives in your UE5 project, not in world-forge.** `star-freight-ue5` will be the first consumer. The expected contract:

1. **Read `pack.json`** — parse `Meta`, check `FormatVersion` (`1.4.0`) against what the loader supports, and apply `TileSizeCm` / `SourceTileSizePx`.
2. **Optional: verify signature** — if `Signature` is present (or required by build policy), run `verifyPackSignature(Meta)` and fail fast on mismatch.
3. **Scan `zones/*.json` and `districts/*.json`** — load each `UnrealZoneDataAsset` and `UnrealDistrictDataAsset`, applying elevation, sky/lighting, `CollisionChannel`, physics overrides, `StratumId`/`ZBand`, `EntryGate`, and `HazardRefs`.
4. **Read `actors/manifest.json` and `actors/spawns.json`** — spawn entity actors per role Blueprint tag and place `PlayerStart` transforms (`Spawns[]` in cm, Z-up, honoring `IsDefault`). If `Actors.Incomplete` is `true` or `Actors.Dropped[]` is non-empty, log which placements could not spawn.
5. **Read `actors/parallax-manifest.json` and `actors/transitions.json`** — spawn depth-ordered `UnrealParallaxActor` backdrop layers (`SuggestedScale`, `ParentZoneOriginCm`) and wire elevators, warps, cargo lifts, and stairwells.
6. **Read `connections.json` and `world-partition.json`** — configure level-streaming triggers and World Partition cell grid hints.
7. **Read `actors/strata.json`, `actors/tiles.json`, `actors/props.json`, and `actors/hazards.json`** — build vertical layer bands, HISM tile cells + walkable collision, placed props, and typed hazard volume actors; evaluate zone `EntryGate` and `HazardRefs` on zone entry.
8. **Inspect `fidelity.json` (tooling / CI)** — audit approximated entries and any authored `KNOWN_DROPPED` fields (`landmarks`, `encounterAnchors`, `dialogues`, `lootTables`, town structures) that your UE5 gameplay layer supplies separately.

## 2.5D Fields (from v4.3.0)

- **Sky & lighting** — `SkyAtmosphereAssetId`, `DirectionalLightYaw` / `Pitch`, `SkyLightIntensity`, `TimeOfDayKey`.
- **Collision channel** — `CollisionChannel` (`walkable | water | hazard | void | custom`), with hazard inference when hazards are authored but no channel set.
- **Parallax manifest** — `actors/parallax-manifest.json` lists one `UnrealParallaxActor` per layer per zone with `SuggestedScale` and `ParentZoneOriginCm`.
- **Gravity / physics mode** — `GravityCmPerSec2`, `GravityDirection`, `PhysicsMode` for platformer / zero-g / aquatic zones.
- **Transitions** — `UnrealContentPack.Transitions` array. Elevators, warps, transporters, cargo lifts, stairwells.

## Fidelity Reporting

Every export produces a `FidelityReport` with per-domain entries. Common reason keys for the Unreal lane:

| Reason Key                        | Level        | Description                                                      |
|-----------------------------------|--------------|------------------------------------------------------------------|
| `elevation-exported`              | lossless     | Zone elevation fields written to `UnrealZoneDataAsset`           |
| `sky-metadata-exported`           | lossless     | Sky / lighting hints written; loader may apply or ignore         |
| `collision-channel-approximated`  | approximated | `collisionType: 'hazard'` inferred from hazard array             |
| `parallax-layer-exported`         | lossless     | Parallax layers written to actor manifest                        |
| `entity-dropped-missing-zone`     | dropped      | `EntityPlacement.zoneId` references a zone that doesn't exist    |
| `format-version-forward-compat`   | approximated | Pack FormatVersion is newer than loader supports; some fields may be unknown |
| `signature-absent`                | lossless     | Pack was exported without `--sign` (intentional, not a defect)   |

## Programmatic Usage

```typescript
import {
  exportToUnreal,
  importFromUnreal,
  migrateUnrealPack,
  HISM_TILE_THRESHOLD,
  UNREAL_PACK_FORMAT_VERSION,
} from '@world-forge/export-unreal';
import { composeSignedMeta, verifyPackSignature } from '@world-forge/export-unreal/signing';
import { summarizePack } from '@world-forge/export-unreal/summary';
import { diffPacks } from '@world-forge/export-unreal/diff';

// Export (synchronous, browser-safe; returns UnrealExportResult | UnrealExportError)
const result = exportToUnreal(project, { tileSizeCm: 100 });
if (!result.success) {
  throw new Error(result.errors.map((e) => e.message).join('; '));
}

// Optional Node-side SHA-256 signing on Meta
const signedMeta = composeSignedMeta(result.contentPack.Meta, { algorithm: 'sha256' });
const signedPack = { ...result.contentPack, Meta: signedMeta };
const sigCheck = verifyPackSignature(signedPack.Meta);

// Migrate an older v1.x pack up to UNREAL_PACK_FORMAT_VERSION (1.4.0)
const migrated = migrateUnrealPack(signedPack, UNREAL_PACK_FORMAT_VERSION);

// Review on-disk packs (Node-only subpaths)
console.log(await summarizePack('./my-pack'));
console.log(await diffPacks('./my-pack-v1', './my-pack-v2'));

// Import (synchronous; expects a parsed UnrealContentPack object)
const imported = importFromUnreal(migrated.pack);
if (imported.success && imported.fidelity.entries.some((e) => e.reason === 'format-version-forward-compat')) {
  console.warn('Pack is newer than our loader.');
}
```

## Dogfood: Chapel Threshold (Unreal)

`dogfood/chapel-threshold-unreal.ts` runs the full Unreal pipeline end-to-end against the Chapel Threshold fixture — 5 zones, 2 districts, 4 entities, 3 items, 1 dialogue, spawn + progression trees. It writes to a temp directory, verifies the manifest, round-trips back through `importFromUnreal`, and checks the fidelity report has zero unexpected entries. Running it is the fastest way to confirm a schema change hasn't silently corrupted exports.
