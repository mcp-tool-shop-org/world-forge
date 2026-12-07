# `docs/c0-alignment/` — AI RPG Engine Export Truth Table Guide

This directory contains the machine-verified field alignment artifacts between `@world-forge/schema` (`WorldProject`) and `@world-forge/export-ai-rpg` (`ExportResult` / `ContentPack`).

> **Do not hand-edit `export-table.md`, `export-table.json`, `fixture-pack.json`, or `fixture-manifest.json`.**
> All four files are deterministically generated and asserted byte-for-byte by [`packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts`](../../packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts) from [`packages/export-ai-rpg/src/__tests__/c0/export-table-data.ts`](../../packages/export-ai-rpg/src/__tests__/c0/export-table-data.ts) and [`fixtures/vocabulary-coverage.ts`](../../packages/export-ai-rpg/src/__tests__/fixtures/vocabulary-coverage.ts). Every authored leaf path on `WorldProject` must have a verified row or the test suite fails.

## Files in This Directory

| File | Generated From | Purpose |
|------|----------------|---------|
| [`export-table.md`](./export-table.md) | `renderMarkdown(artifact)` in `c0-export-table.test.ts` | Human-readable 389-row table classifying every authored `WorldProject` leaf path across the AI RPG Engine export artifacts. |
| [`export-table.json`](./export-table.json) | `buildArtifact(...)` in `c0-export-table.test.ts` | Machine-readable audit payload containing row classifications, absence-proof scopes, tallies, and `exporterSelfReport`. |
| [`fixture-pack.json`](./fixture-pack.json) | `result.contentPack` from `vocabularyCoverageProject` | Exact `ContentPack` JSON emitted for the full-coverage fixture, consumed by cross-repo engine intake tests. |
| [`fixture-manifest.json`](./fixture-manifest.json) | `result.manifest` from `vocabularyCoverageProject` | Exact `GameManifest` JSON emitted alongside `fixture-pack.json` (`"engineVersion": ">=4.0.0 <5.0.0"`, content-gated `modules`, `contentHash`). |

## Column Legend (`export-table.md`)

`C0` stands for **Cycle 0 (Forge→Engine Alignment Audit)** — the baseline audit that replaced unverified round-trip assumptions with an exhaustive leaf-path differ over `WorldProject`.

| Column | Values / Format | Meaning |
|--------|-----------------|---------|
| **`Field`** | e.g. `zones[].exits[].condition` | Authored leaf path on `WorldProject` (`[]` denotes array elements, `{}` denotes record/map values). |
| **`Class`** | `carried-lossless` | Value arrives in the named export `Channel` with identical semantics (verified by multiset value equality unless a lossless container reshape is named). |
| | `carried-approximated` | Value crosses into the named `Channel`, but is compiled, remapped, renamed, or bucketed (for example `SpawnCondition` grammar strings compiled into `ConditionSpec` `{ type, params }`, or `safety` mapped to `surveillance`). |
| | `carried-garbled` | Historical defect class for values written into a structurally valid field with wrong semantics (`0` rows remain; closed in `C1`). |
| | `no-channel` | None of the AI RPG Engine export artifacts have a field for this data (for example 2D/2.5D editor grid coordinates, tilesets, props, or UE5 lighting hints). Verified via scoped `key-absent` or `value-absent` proofs. |
| **`Channel`** | `contentPack` | Written to `content-pack.json` (`ExportResult.contentPack`), which `@ai-rpg-engine` loads. |
| | `manifest` | Written to `manifest.json` (`ExportResult.manifest` / `GameManifest`). |
| | `packMeta` | Written to `pack-meta.json` (`ExportResult.packMeta` / `PackMetadata`). |
| | `assets` / `assetBindings` / `assetPacks` | Written to World Forge round-trip sidecar files (`assets.json`, `asset-bindings.json`, `asset-packs.json`). Preserved for re-importing into World Forge; **not** read by `ai-rpg-engine`. |
| | `none` | Paired with `Class = no-channel`. |
| **`Image`** | e.g. `zones[].scene.timeOfDay` *(moved-into-scene-descriptor)* | Destination leaf path inside `Channel`, followed by an optional *(named-transform)* verified by dedicated assertions in `c0-export-table.test.ts` (`—` when `Channel` is `none`). |
| **`Note`** | Prose + closure tag | Explains scoping rules, semantic caveats, or which milestone closed a previously dropped/garbled field. |

### Milestone & Tag Glossary (Inside `Note`)

- **`C0`** — Initial baseline measurement of the exporter.
- **`C1/P2`** — Cycle 1 Phase 2: compiled `SpawnCondition` strings into structured `ConditionSpec` objects (`{ type, params }`), added `fixture-manifest.json`, and gated active `GameManifest.modules` on authored content.
- **`C3/P1` – `C3/P4`** — Cycle 3 Phases 1–4: encounter type translation/refusal (`EncounterComposition`) and `formatConditionSpec` import decompilation (`C3/P1`), party `Zone.entryGate` compilation (`C3/P2`), typed `hazardDefinitions` + `Zone.hazardRefs` (`C3/P3`), and `zones[].scene` descriptors (`C3/P4`). Notes mentioning *"Part B"*, *"RG-C1 Lane 2"*, or *"Bethesda CTDA"* cite internal condition-grammar research comparisons from those cycles.
- **`CLOSED BY swarm wave-* (F-*)` / `leftover F-*`** — Subsequent audit waves that promoted previously dropped `WorldProject` arrays (`buildings`, `connections`, `craftingStations`, `marketNodes`, `spawnPoints`, `strata`, `stratumLinks`, `strongholds`, `transitions`) into `ContentPack` for lossless round-trip carriage.

## Important Reading Notes on Dated Prose Inside Generated Files

Because `export-table-data.ts` preserves historical audit provenance on individual rows and header fields, keep three nuances in mind when reading `export-table.md` and `export-table.json`:

1. **`export-table.json` `engineDepVersions` vs Live 4.x Dependencies:**
   `export-table.json` stamps the current `"schemaVersion": "5.0.0"` alongside the frozen baseline provenance header (`"forgeCommit": "feat/c0-alignment-audit"` and `"engineDepVersions"` `2.0.x`/`2.1.0`) from when the C0 table was originally established (`c0-export-table.test.ts:306-327`). Do **not** read `engineDepVersions` in `export-table.json` as current package dependencies — `@world-forge/export-ai-rpg` depends on `@ai-rpg-engine/*` `^4.0.0` and emits `"engineVersion": ">=4.0.0 <5.0.0"` in [`fixture-manifest.json`](./fixture-manifest.json) (documented in [`packages/export-ai-rpg/src/ENGINE_CONTRACT.md`](../../packages/export-ai-rpg/src/ENGINE_CONTRACT.md)).
2. **Exit Conditions (`dialogues` Row vs `zones[].exits[].condition` Row):**
   The note on `dialogues[].nodes{}.choices[].condition.type` (`export-table.md` line 111) still contains its original C0 contrast phrase (*"A properly-shaped ConditionSpec — the shape zone exits fail to produce"*). As recorded on `zones[].exits[].condition` (`export-table.md` line 366, `CLOSED BY C1/P2`), **zone exit conditions, connection conditions, and zone entry-gate conditions now all compile to `ConditionSpec` (`{ type, params }`)** via `parseSpawnCondition` and round-trip cleanly via `formatConditionSpec`.
3. **Spawn Points (`playerTemplate.spawnPointId` Row vs `spawnPoints[]` Rows):**
   The note on `playerTemplate.spawnPointId` (`export-table.md` line 251) dates from C0 before `spawnPoints[]` was exported (*"whose referent (the SpawnPoint record) is dropped"*). Wave 32 (`F-0e432e10`, `export-table.md` lines 297–301) subsequently added `ContentPack.spawnPoints[]` as `carried-lossless`, so `playerTemplate.spawnPointId` resolves to `contentPack.spawnPoints[].id` inside the exported JSON pack (for World Forge round-trip import). Note that at simulation load time, `ai-rpg-engine` 4.0.0 still ignores both `playerTemplate` and `spawnPoints` (see [Known gaps against AI RPG Engine 4.0.0](../../site/src/content/docs/handbook/export.md#known-gaps-against-ai-rpg-engine-400)).

## Regenerating After Schema or Exporter Changes

Whenever a field is added to `WorldProject` or changed in `@world-forge/export-ai-rpg`:

1. Update the fixture in `packages/export-ai-rpg/src/__tests__/fixtures/vocabulary-coverage.ts` and the row declaration in `packages/export-ai-rpg/src/__tests__/c0/export-table-data.ts`.
2. Run `npm run build` followed by `npx vitest run packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts` to regenerate and verify the four artifacts in `docs/c0-alignment/`.
