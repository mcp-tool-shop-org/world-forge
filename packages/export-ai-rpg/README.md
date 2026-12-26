<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.ja.md">日本語</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.zh.md">中文</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.es.md">Español</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.fr.md">Français</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.hi.md">हिन्दी</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.it.md">Italiano</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/export-ai-rpg/logo.png" alt="World Forge" width="400">
</p>

# @world-forge/export-ai-rpg

Browser-safe export and import pipeline for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — converts between authored `WorldProject` / `ProjectBundle` files and [ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine) v4.x `ContentPack` bundles (`ContentPack` + `GameManifest` + `PackMetadata` + `FidelityReport`).

## Install

```bash
npm install @world-forge/export-ai-rpg
```

## API

### Preflight readiness & export

```typescript
import {
  checkAiRpgExportReadiness,
  exportToEngine,
  splitExportFailureErrors,
} from '@world-forge/export-ai-rpg';

// 1. Optional preflight (same rules as the editor Export modal):
const readiness = checkAiRpgExportReadiness(myProject);
if (!readiness.ready) {
  console.error('Schema errors:', readiness.validationErrors);
  console.error('Encounter blockers:', readiness.encounterBlockers);
  console.error('Dialogue speaker blockers:', readiness.speakerBlockers);
}

// 2. Full export (deterministic sorted JSON, isolated deep-cloned output):
const result = exportToEngine(myProject, {
  profile: 'release',        // 'release' (default) | 'debug' (attaches result.debug / debug.json)
  debugTimestamp: undefined, // optional fixed ISO timestamp when profile === 'debug'
  emitSchemaVersion: true,   // include ContentPack.schemaVersion (default: true)
  semanticPolicy: 'legacy',  // 'legacy' (default) | 'strict' | custom SemanticMappingPolicy
});

if (!result.success) {
  const { schemaOrConverterErrors, encounterBlockers, speakerBlockers } =
    splitExportFailureErrors(result);
  console.error(schemaOrConverterErrors, encounterBlockers, speakerBlockers);
} else {
  const {
    contentPack,
    manifest,      // GameManifest + deterministic SHA-256 manifest.contentHash
    packMeta,      // PackMetadata (genre, tones, difficulty, mode:<mode> tag)
    warnings,
    fidelity,      // FidelityReport (entries + summary; losslessPercent is number | null)
    debug,         // ExportDebugBlock when profile === 'debug' (kept off ContentPack)
    assets,        // present when project.assets is non-empty
    assetBindings, // sorted binding map for zones / entities / items / landmarks
    assetPacks,    // present when project.assetPacks is non-empty
  } = result;
}
```

Key export guarantees:
- **Deterministic output & content hash:** Object dictionary keys inside `ContentPack` and `assetBindings` are canonically sorted at every depth, so identical content produces byte-identical JSON regardless of key insertion order. `manifest.contentHash` matches `@ai-rpg-engine/content-schema`'s 12 simulation-affecting keys without pulling `node:crypto` into browser bundles.
- **Zero shared mutable references:** `ExportResult` arrays and objects are deep-cloned; mutating the returned `contentPack`, `assets`, or `assetPacks` never mutates the input `WorldProject`.
- **Honest fidelity reporting:** `result.fidelity.summary.losslessPercent` is `number | null` (`null` with `observed: false` when zero fidelity observations were recorded, rather than claiming `100%` by default).

### Importing back to `WorldProject`

```typescript
import {
  detectImportFormat,
  importProject,
  importFromExportResult,
  importFromContentPack,
} from '@world-forge/export-ai-rpg';

// Auto-detects 'world-project' | 'project-bundle' | 'export-result' | 'content-pack':
const format = detectImportFormat(parsedJson);
const imported = importProject(parsedJson);

if (!imported.success) {
  console.error(imported.message, imported.errors);
} else {
  const {
    project,          // reconstructed or validated WorldProject
    format,           // detected ImportFormat
    lossless,         // true when zero approximated/dropped fidelity entries exist
    fidelityReport,   // per-domain FidelityReport
    warnings,
    isValid,          // post-recovery validateProject result
    validationErrors,
  } = imported;
}

// Or target a specific container directly:
const fromExport = importFromExportResult(exportResult, 'Optional Override Name');
const fromPack = importFromContentPack(contentPack, 'Pack Name', packMeta, manifest);
```

## CLI

```bash
# Export a WorldProject to a pack directory
npx world-forge-export project.json --out ./my-pack
npx world-forge-export project.json --out ./my-pack --conformance
npx world-forge-export project.json --out ./my-pack --semantic-policy strict --allow-approximation district.safety-to-surveillance
npx world-forge-export project.json --out ./my-pack --watch
npx world-forge-export project.json --validate-only
npx world-forge-export project.json --dry-run --profile=debug

# Import an exported pack directory or single JSON file back to WorldProject
npx world-forge-export --from-pack ./my-pack --out ./imported
npx world-forge-export --import ./my-pack/content-pack.json --out=./imported
npx world-forge-export --import ./my-pack > world-project.json

# Query CLI version / usage
npx world-forge-export --version
npx world-forge-export --help
```

`<project.json>` may appear first or after flags (`world-forge-export --validate-only project.json`). Value options accept both `--flag <value>` and `--flag=<value>` syntax. Unknown flags print an error and exit `1`.

### Directory, streaming, and `--strict` behavior

- **`--out <dir>` always takes a directory path** (never a `.json` file path; existing regular files are rejected).
  - On **export**, `--out` atomically writes `content-pack.json`, `manifest.json`, `pack-meta.json`, `fidelity.json`, `debug.json` (when `--profile debug`), and—when present—`assets.json`, `asset-bindings.json`, and `asset-packs.json`. Re-exporting into an existing directory automatically removes stale optional sidecars when the new export omits them.
  - On **import**, `--out` atomically writes `<dir>/world-project.json`.
  - When `--out` is **omitted** on `--import` or `--from-pack`, clean `WorldProject` JSON is streamed to `stdout` and all warnings / fidelity lines are routed to `stderr` so pipes (`jq`, redirects) receive valid JSON.
- **`--import <file-or-dir>` vs `--from-pack <dir>`:** `--import` auto-detects a single JSON file (`WorldProject`, `ProjectBundle`, `ExportResult`, or standalone `ContentPack`) or a pack directory. `--from-pack` requires an exported pack directory containing `content-pack.json`, `manifest.json`, and `pack-meta.json` (plus optional asset sidecars) and runs `importFromExportResult`.
- **`--watch` continuous rebuilds:** Requires a `<project.json>` file input and an explicit `--out <dir>` directory target (mutually exclusive with `--import`, `--from-pack`, `--validate-only`, and `--dry-run`). Performs an immediate initial export, watches the parent directory with a `~120ms` trailing debounce so atomic rename-on-save editors never drop events, survives transient read races / JSON syntax errors / schema or AI RPG readiness blockers without clobbering last-known-good outputs, logs `--strict` warning/fidelity status per rebuild without terminating, and exits `0` on `SIGINT` / `SIGTERM`.
- **`--strict` in CI:** Exits `1` whenever `warnings.length > 0` or `fidelity` records any `approximated` or `dropped` entries. Importing a `ContentPack` or `--from-pack` directory reconstructs editor grid coordinates and omits engine-unsupported visual layers (`approximated`/`dropped` fidelity entries), so `--strict` exits `1` on lossy pack imports and `0` on lossless `WorldProject` / `ProjectBundle` (`bundleVersion: 1`) checks.

| Option | Meaning |
|--------|---------|
| `--out <dir>` | Output directory (default: `./export` on one-shot export; required for `--watch`; created if missing). Mutually exclusive with `--validate-only` and `--dry-run`. `<dir>` must not start with `-`. |
| `--watch` | Watch `<project.json>` for edits and recompile atomically into `--out <dir>` (`~120ms` debounce). Requires `<project.json>` and explicit `--out <dir>`; mutually exclusive with `--import`, `--from-pack`, `--validate-only`, and `--dry-run`. Exits `0` on `SIGINT` / `SIGTERM`. |
| `--import <file-or-dir>` | Import a `WorldProject`, `ContentPack`, `ExportResult`, `ProjectBundle` JSON file, or a pack directory. Writes `world-project.json` to `--out`, or streams JSON to `stdout` if `--out` is omitted. Mutually exclusive with `<project.json>` and `--from-pack`. |
| `--from-pack <dir>` | Import a pack directory (`content-pack.json` + `pack-meta.json` + `manifest.json`) via `importFromExportResult`, recovering optional `assets.json` / `asset-bindings.json` / `asset-packs.json` sidecars. |
| `--validate-only` | Validate without writing files. Mutually exclusive with `--out`, `--dry-run`, and `--watch`. |
| `--dry-run` | Validate and report byte sizes without writing files. Mutually exclusive with `--out`, `--validate-only`, and `--watch`. |
| `--profile release\|debug` | Export-only profile. `debug` attaches `ExportResult.debug` and writes `debug.json` beside `content-pack.json` (`timestamp`, `schemaVersion`, `sourceProjectId`, `fidelityVerbose`), keeping `ContentPack` strictly within `ALLOWED_PACK_KEYS`. Default: `release`. Rejected with `--import` / `--from-pack`. |
| `--semantic-policy <mode>` | Export-only scoped 4-tier semantic mapping policy: `legacy` (default), `strict`, `preserve`, `approximate-with-scoped-consent`, `drop-with-ledger`, or `block`. |
| `--allow-approximation <id>` | Export-only scoped consent for one or more of the 7 `SEMANTIC_MAPPING_IDS` (repeatable or comma-separated). |
| `--drop-approximation <id>` | Export-only `drop-with-ledger` override for one or more `SEMANTIC_MAPPING_IDS` (repeatable or comma-separated). |
| `--conformance` | Run Node `@ai-rpg-engine/content-schema` pre-boot conformance checks (`@world-forge/export-ai-rpg/conformance` `checkContentPackConformance`: load gate, schema validation, cross-refs, `contentHash` parity, and `ALLOWED_PACK_KEYS` routing). Works on export, `--validate-only`, `--dry-run`, and `--from-pack`. |
| `--verbose` | Detailed diagnostics on every export and import path (write, stdout, `--validate-only`, `--dry-run`, `--watch`, and failure, including `err.stack` on errors). |
| `--strict` | Exit `1` when warnings or `dropped` / `approximated` fidelity entries are present (CI-friendly; in `--watch` mode logs strict status per rebuild without exiting). |
| `--emit-schema-version` | Export-only: force-on `ContentPack.schemaVersion`. Wins over `--no-emit-schema-version` and `WORLD_FORGE_EMIT_SCHEMA_VERSION`. |
| `--no-emit-schema-version` | Export-only: strip `ContentPack.schemaVersion`. |
| `WORLD_FORGE_EMIT_SCHEMA_VERSION` | Env: `0` / `false` / `off` disables `schemaVersion` on export unless `--emit-schema-version` is passed. Default is emit-on. |
| `--version, -V, -v` | Print installed package version and exit `0`. |
| `--help, -h` | Print usage and exit `0`. |

Exit codes: `0` on success (including `--validate-only`, `--dry-run`, `--watch` stopped cleanly via `SIGINT`/`SIGTERM`, `--help`, `--version`); `1` on bad arguments, unreadable input, invalid JSON, schema validation errors, AI RPG encounter/speaker/semantic-policy readiness blockers, conformance failures, import failures, `--strict` warning/fidelity failures, or write errors; `2` on invalid semantic-policy CLI flag combinations or unknown mapping IDs.

## Which exporter?

World Forge ships multiple engine exporters. Pick the one that matches your target runtime:

| Exporter | Target | Use when… |
|----------|--------|-----------|
| `@world-forge/export-ai-rpg` (this package) | [ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine) `ContentPack` | You want a text-first, systems-driven AI RPG — NPCs, districts, factions, dialogue graphs, progression trees. |
| `@world-forge/export-unreal` | Unreal Engine 5 2.5D projects | You're building a 2.5D Unreal game and need a level/actor/data-table handoff. |
| `@world-forge/export-godot` | Godot 4 projects | You're building a Godot 4 RPG and want scenes + resources. |

If in doubt, start here (`export-ai-rpg`) — it's the reference exporter and produces the richest systems layer.

## What it converts

| World Forge | Engine / Pack Output |
|-------------|----------------------|
| `zones[]` | `ExportedZone[]` (`zones[]` — description as `TextBlock[]`, interactable names, `neighbors`, `hazardRefs`, `stratumId`, compiled `exits[].condition` and `entryGate`) |
| `connections[]` | `ExportedConnection[]` (`connections[]` — typed inter-zone edges with `kind`, `bidirectional`, `label`, and compiled `SpawnCondition`) |
| `districts[]` | `ExportedDistrict[]` (`districts[]` — `safety` ↔ `surveillance`, controlling faction, and `economyProfile` with engine `baseline` seeding) |
| `entityPlacements[]` | `EntityBlueprint[]` (`entities[]` — stats, resources, AI profile, role/faction/dialogue tags) + `ExportedPlacement[]` (`placements[]` — `zoneId`, grid position, `dialogueId`, compiled `spawnCondition`; expands 1 blueprint → *N* placements on import) |
| `itemPlacements[]` | Deduplicated `ItemDefinition[]` (`items[]` catalog keyed by `itemId`, reporting conflicting duplicate catalog fields and slot/rarity fallbacks) + `ExportedItemPlacement[]` (`itemPlacements[]` for entity-carried containers; zone-loose items are omitted from `itemPlacements[]` and recorded in `fidelity`) |
| `dialogues[]` | `DialogueDefinition[]` (`dialogues[]` — node graph, conditions, effects; refuses unresolved `speakers[]` not in `entityPlacements[].entityId` and ambiguous empty node speakers) |
| `playerTemplate` & `spawnPoints[]` | `ExportedPlayerTemplate` (`playerTemplate`) + `ExportedSpawnPoint[]` (`spawnPoints[]`) |
| `buildCatalog` & `progressionTrees[]` | `ExportedBuildCatalog` (`buildCatalog`) + `ProgressionTreeDefinition[]` (`progressionTrees[]`) |
| `encounterAnchors[]` | `EncounterAnchor[]` (`encounterAnchors[]` — 4 native types `ambush`, `patrol`, `horde`, `duel` pass through; 7 World Forge types `boss`→`duel`, `beast`/`haunt`/`caravan-raid`→`ambush`, `pirate`→`patrol`, `boarding`/`brawl`→`horde` auto-translate with `worldforge-type:<type>` round-trip tags; `hazard` and `discovery` omit to `fidelity`; unmapped custom types block export) |
| `landmarks[]`, `lootTables[]`, `hazardDefinitions[]` | `ExportedLandmark[]` (`landmarks[]`, with `iconId` in `assetBindings`), `ExportedLootTable[]` (`lootTables[]`, preserving `SpawnCondition` expressions), and typed `HazardDefinition[]` (`hazardDefinitions[]`) |
| `factionPresences[]`, `pressureHotspots[]` | `FactionPresence[]` (`factionPresences[]`) and `PressureHotspot[]` (`pressureHotspots[]`) |
| Town & spatial subsystems | Raw pass-through channels on `ContentPack` (`craftingStations[]`, `marketNodes[]`, `buildings[]`, `hubs[]`, `strongholds[]`, `strata[]`, `stratumLinks[]`, `transitions[]`) preserved for round-trip import and custom engine consumers |
| Project metadata & assets | `GameManifest` (`manifest.json`, active modules + deterministic `contentHash`), `PackMetadata` (`pack-meta.json`, genre/tones/difficulty + `mode:<mode>` tag), `FidelityReport` (`fidelity.json`), and optional `assets.json` / `asset-bindings.json` / `asset-packs.json` sidecars |

## License

MIT
