<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.ja.md">日本語</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.zh.md">中文</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.es.md">Español</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.fr.md">Français</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.hi.md">हिन्दी</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.it.md">Italiano</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/schema/logo.png" alt="World Forge" width="400">
</p>

# @world-forge/schema

Core TypeScript types for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — a 2D world authoring studio for AI RPG Engine.

## Types & API

- **Spatial:** `WorldMap`, `Zone`, `ZoneExit`, `ZoneConnection`, `Landmark`, `Interactable`, `ZoneEntryGate`
- **Districts:** `District`, `DistrictMetrics`, `EconomyProfile`, `FactionPresence`, `PressureHotspot`
- **Entities:** `EntityPlacement` (with `EntityStats`, `EntityResources`, `EntityAI`), `ItemPlacement` (with `ItemSlot`, `ItemRarity`), `SpawnPoint`, `EncounterAnchor`, `CraftingStation`, `MarketNode`
- **Town & structures:** `Building`, `Hub`, `Stronghold`
- **World modeling:** `Stratum`, `StratumLink` (vertical layers), `HazardDefinition` (typed effects union), plus party-state `SpawnCondition` operands powering `ZoneEntryGate`
- **SpawnCondition codec:** `parseSpawnCondition()`, `validateSpawnCondition()`, `formatSpawnCondition()`, `formatConditionSpec()` — bidirectional parser, validator, and canonical formatter for entity spawn conditions, exit conditions, and entry gates
- **Visual & presentation:** `Tileset`, `TileDefinition`, `TileLayer`, `PropDefinition`, `PropPlacement`, `AmbientLayer`, `ParallaxLayer`, `WorldPresentation`
- **Project:** `WorldProject` — the complete authored world container
- **Shape & envelope helpers:** `createEmptyProject()`, `stampProjectSchemaVersion()`, `backfillOmittedRequiredArrays()` (strict v4.x array backfill without masking wrong types), `normalizeProjectShape()` (deep UI/editor loader sanitizer), `hasWorldProjectEvidence()` (rejects `{}` and non-project envelopes), `serializeProjectBundle()` / `parseProjectBundle()` / `validateProjectBundle()` / `buildBundleDependencies()` (`.wfproject.json` v1), `parseKitBundleCore()` / `validateKitBundleCore()` (`.wfkit.json` v1 core), and `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()`
- **Revisions, diffs, patches & slices (v5.4.0):** `computeWorldRevision()` (synchronous pure-TypeScript UTF-8 SHA-256 `'sha256:<64-hex>'`, zero `node:*` imports), `diffWorldProjects()` (semantic cross-domain diff), `applyWorldOperations()` (transactional `WorldOperation[]` patch batch with optional `expectedRevision` optimistic concurrency and all-or-nothing validation rollback), and `getWorldSlice()` (targeted zone/district/entity/dialogue queries with pagination)
- **Closed unions:** `VALID_*` sets (`VALID_CONNECTION_KINDS`, `VALID_PHYSICS_MODES`, …) — refuse-to-guess lookups derived from the TypeScript unions
- **Validation:** `validateProject()` — numbered structural checks live in `src/validate.ts` (do not treat a published count as the contract)
- **Diagnostics & review:** `advisoryValidation()` (non-blocking authoring & mode tips), `presentationAdvisories()` (optional `WorldPresentation` checks), `scanDependencies()` (reference-graph & orphan scanner), and `buildReviewSnapshot()` / `classifyHealth()` (combined project health summary)

## Install

```bash
npm install @world-forge/schema
```

## Usage

### Strict CLI / export validation

Pass raw `JSON.parse()` output directly through `stampProjectSchemaVersion()` into `validateProject()`. `stampProjectSchemaVersion()` backfills omitted post-v4.0 required arrays to `[]` and returns non-object inputs untouched, so `validateProject()` still catches non-object roots and present-but-wrong field types:

```typescript
import type { WorldProject } from '@world-forge/schema';
import {
  validateProject,
  stampProjectSchemaVersion,
  advisoryValidation,
  presentationAdvisories,
  scanDependencies,
  buildReviewSnapshot,
  parseSpawnCondition,
  formatSpawnCondition,
  VALID_PHYSICS_MODES,
} from '@world-forge/schema';

const parsed: unknown = JSON.parse(raw);
const project = stampProjectSchemaVersion(parsed as WorldProject);
const result = validateProject(project);
if (!result.valid) {
  console.error(result.errors);
}

// Non-blocking advisories, dependency graph, and combined review snapshot
const advisories = advisoryValidation(project);
const stageHints = presentationAdvisories(project);
const depReport = scanDependencies(project);
const snapshot = buildReviewSnapshot(project); // health: 'ready' | 'healthy' | 'degraded' | 'blocked'

// Bidirectional SpawnCondition codec
const cond = parseSpawnCondition('quest:main_intro:completed');
const canonical = cond ? formatSpawnCondition(cond) : null;

VALID_PHYSICS_MODES.has('platformer'); // true — refuse-to-guess against one source
```

### Permissive editor / UI loading

Use `normalizeProjectShape()` only when loading untrusted or draft JSON into an interactive editor where malformed collections should be coerced to safe defaults rather than rejected. Do **not** wrap `normalizeProjectShape()` around inputs before `validateProject()`, or it will mask corrupted field types:

```typescript
import { normalizeProjectShape } from '@world-forge/schema';

const draft = normalizeProjectShape(JSON.parse(raw));
if (draft === null) {
  throw new Error('Document root is not a plain JSON object.');
}
```

## License

MIT
