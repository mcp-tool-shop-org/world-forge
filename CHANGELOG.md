# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [5.5.1] - 2026-12-29

**Patch release closing MCP AI RPG asset sidecars & stdio teardown, eliminating all `as unknown as` and `any` casts across `@world-forge/schema` and `@world-forge/mcp`, porting `UE-B-003` lossy-drop fidelity to Godot, standardizing exporter CLI exit code `2`, hardening deterministic watch tests, and consolidating Node 24 CI to a single Vitest pass (`4,438` Vitest tests across `301` files).**

### Fixed & Changed

- **MCP Asset Sidecars, Pre-Store Path Guard, Stdio Lifecycle & Zero Double-Casts (`@world-forge/mcp`, `#127`):** Emitted `assets.json`, `asset-bindings.json`, and `asset-packs.json` sidecars from `buildAiRpgFileMap` (matching `export-ai-rpg` CLI omission rules for empty arrays) and advertised them in `listExportTargets`; validated `export_workspace` `paths` before `store.storeExport()` so invalid path requests never allocate export IDs or evict retained exports; guarded `list_export_targets` via `runToolSafely` (13/13 tools guarded) with linear-time `O(n)` URL/header/token secret redaction; added `-V`, `WORLD_FORGE_MCP_WORKSPACE=1`, idempotent `attachStdioLifecycle` stdio EOF/signal teardown (`server.close()`), updated Tool Compass `--workspace` description to 13 tools, and removed all `as unknown as` casts across `packages/mcp/src/*.ts`.
- **Schema Zero Double-Casts & Canonical Browser-Safe Shared Utilities (`@world-forge/schema`, `#129`):** Eliminated all 49 `as unknown as` casts and the remaining explicit `any` across `packages/schema/src/*.ts` (`project-shape.ts`, `validate.ts`, `wire-envelope.ts`, `review.ts`, `world-operations.ts`, `world-revision.ts`, `world-slice.ts`), fixed subtle `PropPlacement`/`Building` `zoneId` and `Hub`/`Stronghold` normalization fidelity gaps, and exported canonical browser-safe `shared-utils` (`isPlainObject`, `stripUtf8Bom`, `fallbackTileColor`, `zoneElevationAt`), `semver` (`parseSemVer`, `compareSemVer`, `isMigrationError`), and `fidelity` (`summarizeFidelity`, `buildFidelityReport`, `formatDroppedIdentities`) helpers.
- **Godot `UE-B-003` Fidelity, Exporter CLI Exit Code `2` & Deterministic Watch/Semver Tests (`@world-forge/export-godot`, `@world-forge/export-unreal`, `@world-forge/export-ai-rpg`, `#128`):** Ported `UE-B-003` incomplete-pack semantics to `export-godot` so expected lossy drops no longer falsely flag packs as `incomplete`; standardized bad CLI argument errors on exit code `2` (`USAGE_ERROR`) across `export-godot` and `export-unreal` (keeping exit `1` for runtime/validation errors and adding `-V`); added `100%`-coverage unit tests for `convert-districts.ts`, strict caret-semver range checks (`>=4.3.0 <5.0.0`) in `engine-deps-3x.test.ts`, and deterministic fake-timer / event-driven watch and signal tests across all three exporters.
- **Single-Pass CI Vitest via `--vitest-report` (`.github/`, `scripts/`, `#126`):** Added `--vitest-report <path>` support to `scripts/sync-version.mjs` (exit `2` on invalid/missing report, exit `1` on failed suites) and wired `.github/workflows/ci.yml` to reuse `vitest-report.json` from the single `Test suite with coverage` run instead of spawning a redundant second Vitest pass on Node 24.

## [5.5.0] - 2026-12-28

**Minor release adopting `@ai-rpg-engine/*@4.3.0` capability contracts, native Storyboard OS `world-forge-pack` v1.1.0 importing, typed Godot 4 `.tres` scripts & base-34 scene UIDs + `EntryGate` triggers, `16.9x–68.0x` Canvas2D rendering + scoped Zustand selectors, and tightened CI/dogfood/Astro verification (`4,384` Vitest tests across `299` files + `5/5` real-engine dogfood proofs).**

### Added

- **`@ai-rpg-engine/*@4.3.0` Capability Contracts & Clean `equipment-core` Boot (`@world-forge/export-ai-rpg`, `#124`):** Bumped all 7 `@ai-rpg-engine/*` dependencies in lockstep to `^4.3.0` (`ENGINE_VERSION_RANGE = '>=4.3.0 <5.0.0'`), added browser-safe static `ENGINE_CAPABILITIES` mirror with a Node-side exact-parity drift guard against `@ai-rpg-engine/content-schema@4.3.0`, unblocked directed edge gates, hazard passability, conditional entity spawns, and hidden item spawns as preserved lossless mappings, moved `'equipment-core'` to `manifest.optionalModules` so exported worlds boot cleanly through `bootContentPack` and `@ai-rpg-engine/cli@4.3.0`, and isolated explicit reverse exits from forward dual-gate conditions.
- **Native Storyboard OS `world-forge-pack` v1.1.0 Importer (`@world-forge/export-ai-rpg`, `@world-forge/editor`, `#116`):** Extended `ImportFormat`, `detectImportFormat`, `importProject`, and `ImportModal` to detect and convert Storyboard OS `world-forge-pack` v1.1.0 exports into validated `WorldProject` documents with structured `FidelityReport` entries for dropped narrative fields.
- **Typed Godot 4 `.tres` Resource Scripts, Base-34 UIDs & `EntryGate` Triggers (`@world-forge/export-godot`, `#116`):** Bundled five typed GDScript `Resource` classes attached via `ext_resource` headers in `.tres` files so Godot 4 preserves all custom properties, switched scene UIDs to deterministic 63-bit base-34 hashes and `project.godot` features to numeric `"4.4"` / `"GL Compatibility"`, fixed bound hazard callables in `world_runtime.gd`, and emitted zone-sized `EntryGate` `Area2D` triggers for gated zones (verified against headless `godot_console 4.7.stable`).

### Performance

- **Canvas2D Viewport Culling, Spatial Indices & Scoped Zustand Selectors (`@world-forge/editor`, `#115`):** Added `buildZoneElevationIndex`, `buildEncounterLayoutIndex`, `buildDistrictIndexMap`, and root-class-cached CSS theme tokens (`readCssVar`/`resolveCssColor`) with pre-elevation viewport culling (`16.9x–68.0x` draw speedup); added equality guards to `setHoveredZone`/`setViewport`, migrated 80 unscoped store subscriptions across 40 editor files to narrow/`useShallow` selectors (`0` unrelated re-renders during pan/zoom/hover), and made Canvas DOM observers & wheel listeners mount-only.

### Fixed & Changed

- **CI Consolidation, Dependabot Grouping, Dogfood Gate, React UI Tests & Astro Site Checks (`.github/`, `site/`, `packages/editor`, `#114`, `#124`):** Grouped lockstep `@ai-rpg-engine/*`, `vitest`, `testing-library`, and Astro security Dependabot updates, relaxed `engine-deps-3x.test.ts` to range lockstep parity, consolidated `ci.yml` to one Vitest coverage pass per Node leg, wired `npm run dogfood` into CI & `release.yml`, added 16 mounted React Testing Library panel tests with per-package coverage floors, added `astro check` + CodeQL-clean linear `verify-site.mjs`, and fixed `tavern-crossroads` missing flaw trait caught by `@ai-rpg-engine/content-schema@4.3.0`.

## [5.4.0] - 2026-12-25

**Minor release adding zero-dependency wire envelopes, synchronous pure-TypeScript SHA-256 world revisions & transactional patch/slice primitives (`@world-forge/schema`), a scoped 4-tier AI RPG semantic mapping policy & Node runtime conformance verifier (`@world-forge/export-ai-rpg`), opt-in pure in-memory MCP workspace sessions + typed `structuredContent` across all 13 tools (`@world-forge/mcp`), AssetPanel-to-Canvas drag-and-drop, pointer-free keyboard numeric geometry authoring, mounted layout/dialogue templates & batch entity placement, `-65.9%` Vite entry bundle code-splitting (`@world-forge/editor`), and 168 dogfood-swarm health/security/polish fixes (`4,330` Vitest tests + `50` Playwright E2E specs + `5` real-engine proof suites).**

### Added

- **Zero-dependency wire envelopes, synchronous SHA-256 revisions, and transactional world patch/slice operations (`@world-forge/schema`):**
  - Added canonical `ProjectBundle` v1 (`serializeProjectBundle`, `parseProjectBundle`, `validateProjectBundle`, `buildBundleDependencies`), `KitBundleCore` (`parseKitBundleCore`, `validateKitBundleCore`), and unified wire-envelope classification/unwrapping (`classifyWorldForgeEnvelope`, `unwrapWorldProjectEnvelope`, `hasWorldProjectEvidence`) so editor, MCP, and exporter CLIs share one strict format classifier without UI coupling.
  - Added browser-safe synchronous pure-TypeScript UTF-8 SHA-256 `computeWorldRevision(project)` (`'sha256:<64-hex>'`, byte-for-byte parity with `node:crypto` and zero `node:*` imports) and semantic `diffWorldProjects(before, after)` (`world-revision.ts`).
  - Added transactional `applyWorldOperations(project, ops, options)` (`upsert/remove` across zones, districts, connections, entities, spawns, landmarks, encounters, dialogues, hazards, strata, plus `set-project-meta`, optional `expectedRevision` optimistic concurrency, and all-or-nothing validation rollback) and token-lean `getWorldSlice(project, query)` (`world-operations.ts`, `world-slice.ts`).
- **Scoped 4-tier semantic mapping policy & runtime conformance entrypoint (`@world-forge/export-ai-rpg`, `@world-forge/export-ai-rpg/conformance`):**
  - Added `SemanticMappingPolicy` (`'legacy'` default preset and `'strict'` preset across all 7 `SEMANTIC_MAPPING_IDS`, supporting `preserve`, `approximate-with-scoped-consent`, `drop-with-ledger`, and `block` dispositions) on `ExportOptions.semanticPolicy`, `checkAiRpgExportReadiness()`, and `world-forge-export` (`--semantic-policy legacy|strict`, `--allow-approximation <id|*>`, `--drop-approximation <id|*>`).
  - Added Node-only `@world-forge/export-ai-rpg/conformance` (`checkContentPackConformance`, CLI `--conformance`) validating emitted packs against `@ai-rpg-engine/content-schema` (`validateGameContent`, `loadContent`, `computeContentHash` parity, and `ALLOWED_PACK_KEYS` cleanliness) without duplicating engine boot orchestration.
- **Opt-in pure in-memory MCP workspace sessions & typed `outputSchema` / `structuredContent` (`@world-forge/mcp`):**
  - Added opt-in `world-forge-mcp --workspace` (`createWorldForgeMcpServer({ workspace: true })` and `world-forge-mcp compass --workspace`) registering 6 bounded in-memory session tools (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace`; max 16 LRU-bounded workspaces, zero disk/subprocess/network I/O) alongside the default 7 stateless read-only tools.
  - Added Zod v4 `outputSchema` and `structuredContent` payloads across all 13 MCP tools (`output-schemas.ts`), truthful static tool `annotations`, `maxToolInputElements` payload bounds, and `export_world` `responseMode` (`full | files | pack | summary`) + `semanticPolicy`.
- **Studio AssetPanel drag-and-drop, pointer-free keyboard geometry authoring, live previews, and mounted templates (`@world-forge/editor`):**
  - Wired HTML5 `AssetPanel -> Canvas` drag-and-drop (`application/x-wf-asset` binding `background` assets onto hit zones with atomic `Ctrl+Z` undo), live safe `<img>` thumbnails (`toSafeImageSrc`) with broken-image fallback badges in `ScenePreview`, and shared `MissingAssetNotice` repair alerts across Zone, Entity, Item, and Landmark inspectors.
  - Added pointer-free keyboard numeric geometry inputs (`X`, `Y`, `W`, `H` on `ZoneProperties`; `X`, `Y` + `Set as Default` on consolidated `SpawnProperties`), keyboard-accessible `+ New Zone` / `+ New Spawn` buttons and command-palette actions, and `Town` visibility `LayerChip` in `ToolPalette`.
  - Mounted `LAYOUT_TEMPLATES` (`Presets -> Layouts` tab with preview & atomic apply), `DIALOGUE_TEMPLATES` (`Dialogue -> From Template…` picker), and `batchPlaceEntities` (`Entity Properties -> Batch Place…` supporting `grid`, `random`, and `circle` patterns).
- **`.wfproject.json` bundle unwrapping & expanded v1.4 Unreal pack diffing (`@world-forge/export-godot`, `@world-forge/export-unreal`):**
  - `world-forge-export-godot` and `world-forge-export-unreal` CLIs now unwrap `.wfproject.json` (`ProjectBundle`) inputs automatically and reject `.wfkit.json` / exported engine packs with actionable guidance.
  - Extended `@world-forge/export-unreal/diff` (`diffPacks` / `diffPackObjects`) across all `1.2`–`1.4` pack categories (`connections`, `strata`, `tiles`, `props`, `hazards`, `worldPartition`) with corrupt-JSON warnings.

### Changed

- **65.9% Vite main bundle reduction via lazy modal & exporter code-splitting (`@world-forge/editor`):** Split modals (`ModalLayer.tsx` `React.lazy` + `Suspense`), `@world-forge/export-ai-rpg` export handlers, and vendor chunks (`vite.config.ts` `manualChunks`), shrinking the initial editor entry chunk from `1,333.79 kB` to `454.87 kB` (`117.52 kB` gzip) with every chunk `< 500 kB` and zero Vite chunk-size warnings; removed redundant `1.18 MB` `packages/editor/public/logo.png`.
- **Clean `ContentPack` debug channel (`@world-forge/export-ai-rpg`):** Moved `profile: 'debug'` metadata off `ContentPack` (`ALLOWED_PACK_KEYS`) onto `ExportResult.debug` (and `debug.json` sidecar on CLI `--out`), keeping debug exports 100% conformant with `@ai-rpg-engine/content-schema` `loadContent()`.
- **Reconciled C0 runtime alignment matrix (`docs/c0-alignment/`):** Updated `export-table.{md,json}` to record `Zone.hazardRefs` (`hazardBlocksEntry` exported by `@ai-rpg-engine/modules` but uncalled by `traversal-core`) accurately alongside enforced `ZoneState.entryGate` traversal checks.
- **Lockstep schema, package, and MCP Registry bump (`5.3.0 -> 5.4.0`):** Bumped root `package.json`, all 7 `packages/*/package.json` workspaces, `SCHEMA_VERSION`, `server.json`, `package-lock.json`, `README.md` (`4,330` tests), `docs/c0-alignment/`, and `atlas/` in lockstep.

### Fixed

- **Editor persistence, cross-tab safety, and workspace isolation (`@world-forge/editor`, `docs/adr/0001-browser-persistence-and-recovery-contract.md`):**
  - Hardened crash recovery so unsaved work restores as dirty, preserves original autosave/3-slot recovery history (`getAutoSaveHistory`, `restoreAutoSaveHistorySlot`) until confirmed save or explicit discard, routes malformed autosaves into raw rescue, and detects cross-tab `wf-autosave` collisions with explicit takeover confirmation.
  - Anchor-based Save downloads now report **Download triggered** without falsely clearing dirty/recovery state; File System Access writes track the source project revision; switching projects runs `resetWorkspaceForProjectSwitch()` to clear stale selections, imports, and modal state; `{}` and envelope non-projects are rejected by `hasWorldProjectEvidence()`.
  - Fixed `#888888` 8-digit Canvas2D hex-alpha rendering, capped HiDPI `Canvas` backing stores (`Math.min(devicePixelRatio, 2)`) with `ResizeObserver`, added `@media (prefers-reduced-motion: reduce)` across CSS/JS transitions, fixed `ModalFrame` `Shift+Tab` focus-trap cycling, and guarded `dispatchHotkey` so `Enter` activates focused `<button>` controls natively.
- **Schema, renderer-2d, exporter, and harness robustness (`@world-forge/schema`, `@world-forge/renderer-2d`, `@world-forge/export-*`, `dogfood/`, `e2e/`):**
  - Hardened `SpawnCondition` decimal integer parsing, Rule 82 parent `tilesetId` verification, indexed `tones[i]` / `assets.<id>.label` advisory paths, finite positive dimension/coordinate guards across all `renderer-2d` layers, Godot `escapeCfg()` control-character escaping, CLI `--dry-run`/`--help` flag conflict enforcement, and isolated `--out <dir>` dogfood proof runs (`50/50` Playwright specs at `1280x720`, `5/5` real-engine smoke suites including `Engine.deserialize()` save/load round-trips).

### Security

- **Exporter filesystem containment, `.tres` escaping, signature integrity, and prototype/XSS hardening:**
  - Hardened `@world-forge/export-godot` `.tres` string serialization against control-character/quote injection and enforced `O_NOFOLLOW` / `lstat` symlink & TOCTOU containment on `copy-assets-node.ts` and managed `--out` pruning.
  - Hardened `@world-forge/export-unreal/signing` (`verifyPackSignature`) to require every on-disk manifest in `Signature.files`, reject duplicate/forged `signedFields`, accept case-insensitive 64-hex SHA-256 digests, and build maps on `Object.create(null)`.
  - Hardened `isDangerousObjectKey` (`__proto__`, `constructor`, `prototype`) across schema normalizers, editor inspectors, and MCP `checkJsonPayloadBounds`, sanitized CSS `url(...)` / `<img>` asset previews (`toSafeCssImageUrl`, `toSafeImageSrc`), hardened `safeDisplay()` against `{"toString":1}` crashes, and set `persist-credentials: false` across GitHub Actions checkouts.
- **Zero-vulnerability dependency graphs & scheduled supply-chain monitoring:**
  - Remediated root (`vite@6.4.6`, `semver`, `hono`) and `site/` (`css-select@7.0.0`, `css-what@8.1.0`, `domutils@4.1.2` via SVGO smoke-tested overrides) dependency trees (`0` vulnerabilities in both `npm audit` and `npm --prefix site audit`), with bounded Dependabot PRs and weekly Monday CI scans.

## [5.3.0] - 2026-12-13

**Minor release adding zero-disk-write `@mcptoolshop/tool-compass` (`v2.6.0+`) progressive semantic MCP gateway & client snippet generation to `@world-forge/mcp` (`world-forge-mcp compass`) while preserving M8ven Verified Grade A purity across all 7 workspace packages (`4,025` tests).**

### Added

- **Tool Compass `v2.6.0+` progressive MCP gateway & client snippet integration (`@world-forge/mcp`, `#99`):**
  - Added pure in-memory `packages/mcp/src/compass.ts` (`WORLD_FORGE_COMPASS_BACKEND`, `WORLD_FORGE_COMPASS_KEYWORDS`, `WORLD_STUDIO_SERVER_IDS`, `buildWorldForgeCompassConfig`, `buildWorldForgeCompassClientConfig`, `runCompassCliArgs`), exported from `@world-forge/mcp` and wired to `world-forge-mcp compass`.
  - Preserves `@world-forge/mcp`'s M8ven Grade A purity contract: zero filesystem writes, zero shell execution, zero network egress (emits JSON directly to `stdout`; statically guarded in `packages/mcp/src/__tests__/compass.test.ts` at `99.21%` V8 line coverage).
  - Supports `creative-worlds`, `solo`, and `full-creative` studio presets (`world`, `storyboard`, `voice`, `humor`, `jam`, `intern`), explicit `--servers` subsets, Intel AI Boost NPU (`--embedder npu` -> `http://127.0.0.1:11491` `bge-base-en-v1.5`), `--local`, and `--client claude|antigravity|cursor|vscode` across `npx`, `uvx`, `python`, and `docker` runners.

### Changed

- **Lockstep schema, package, and MCP Registry bump (`5.2.1 -> 5.3.0`):** Bumped root `package.json`, all 7 `packages/*/package.json` workspaces, `SCHEMA_VERSION`, `server.json`, `package-lock.json`, `README.md` (`4,025` tests), `docs/c0-alignment/`, and 17-boundary `atlas/` in lockstep.

## [5.2.1] - 2026-12-08

**Patch release shipping OpenSSF Scorecard / Best Practices security hardening, supply-chain pinning, property-based schema fuzzing, M8ven publisher verification, and CI/release alignment.**

### Added

- **M8ven publisher verification (`.well-known/m8ven-publisher.txt`, `README.md`, `atlas/`):** Added `.well-known/m8ven-publisher.txt`, assigned its Atlas boundary, and added the M8ven Verified Grade A badge to `README.md`.

### Changed

- **Lockstep schema, package, and MCP Registry bump (`5.2.0 -> 5.2.1`):** Bumped root `package.json`, all 7 `packages/*/package.json` workspaces, `SCHEMA_VERSION`, `server.json`, `README.md`, generated `docs/c0-alignment/` artifacts, and `atlas/` in lockstep, preserving SHA-pinned GitHub Actions, `fast-check` schema fuzzing, and OIDC trusted-publisher release verification.

## [5.2.0] - 2026-12-07

**New pure in-memory MCP stdio server (`@world-forge/mcp`) with 7 read-only annotated tools and MCP Registry `server.json`, pure in-memory Unreal pack diffing (`diffPacks` object overload), `fast-check` property-based schema fuzzing for OpenSSF `Fuzzing: 10/10`, and immutable-release-compatible draft-first `.github/workflows/release.yml` on Node 24.**

### Added

- **`@world-forge/mcp` (`packages/mcp`, `server.json`, root `npm run mcp`):** New workspace package shipping a pure in-memory [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) stdio server (`world-forge-mcp`, `npx @world-forge/mcp`, supporting `--version` / `-v`, `--help` / `-h`, and stdio JSON-RPC by default with strictly zero non-protocol stdout writes). Registers 7 read-only in-memory tools — `validate_world`, `inspect_world`, `list_export_targets`, `export_world` (`ai-rpg`, `godot`, `unreal`), `migrate_unreal_pack`, `diff_unreal_packs`, and `create_starter_world` (all 7 authoring modes plus `overworld` alias) — every tool declaring explicit boolean annotations (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) and accompanied by a root MCP Registry `server.json` manifest and real-boundary `StdioClientTransport` integration tests.
- **Pure in-memory Unreal pack diffing (`@world-forge/export-unreal/diff`):** Added `diffPackObjects()` and an in-memory `UnrealContentPack` overload on `diffPacks(prevPack, nextPack)` so callers (including `@world-forge/mcp`) can diff Unreal packs without filesystem I/O while preserving full compatibility with directory-based `diffPacks(prevDir, newDir)`.
- **Property-based schema fuzzing (`packages/schema/src/__tests__/schema-fuzz.test.ts`):** Added `fast-check` property-based fuzz tests verifying total non-throwing invariants on `validateProject()`, `normalizeProjectShape()`, `stampProjectSchemaVersion()`, JSON round-trip invariants across all 7 authoring modes, and `parseSpawnCondition()` / `formatSpawnCondition()` / `validateSpawnCondition()` codec round-trips.

### Changed

- **Draft-first immutable release workflow (`.github/workflows/release.yml`):** Switched release trigger from `release: published` to `push: tags: ['v*']` (plus `workflow_dispatch`), upgraded `setup-node` to Node 24 (using bundled npm `>= 11.5.0` natively for OIDC Trusted Publishing instead of downloading an unpinned npm sandbox), added `@world-forge/mcp` to the 7-package OIDC publish sequence and `dist-tarballs/*.tgz` packing loop, staged `${{ steps.attest.outputs.bundle-path }}` as `world-forge-X.Y.Z.sigstore.json`, and atomically creates a `--draft` GitHub Release with extracted `CHANGELOG.md` notes and all tarballs + Sigstore bundle attached for org-wide Immutable Releases compatibility.
- **Lockstep schema & package version bump (`5.1.0 -> 5.2.0`):** Bumped root `package.json`, all 7 `packages/*/package.json` workspaces, `SCHEMA_VERSION`, `server.json`, README, and Starlight handbook docs in lockstep.

## [5.1.0] - 2026-12-07

**Hosted zero-install Studio on GitHub Pages (`/world-forge/app/`), `npx @world-forge/editor` local launcher with pre-built `dist/`, `-90.1%` npm tarball shrink across all 6 packages, minimap click-to-select & `[` / `]` zone cycling, Unreal `1.4.0` `migrateUnrealPack()` + HISM instancing hints, debounced `--watch` across all 3 exporter CLIs, `space-port` & `wilderness-trail` multi-mode dogfood proofs, Stage A–D accessibility/robustness hardening (`205` findings resolved), and OpenSSF Scorecard supply-chain automation.**

### Added

- **Hosted zero-install Studio (`/world-forge/app/`)** (`@world-forge/editor`, `site/`, `.github/workflows/pages.yml`, `.github/workflows/ci.yml`): `@world-forge/editor` now supports configurable subpath builds (`VITE_BASE`, relative `./favicon.svg`, `BASE_URL`-resolved `mark.svg`), compiles directly into `site/dist/app/` during `site-build` and GitHub Pages deployments (with an automated HTTP `200` `probe()` on `/app/`), and exposes one-click **Open Chapel Threshold** and **Starter Kits** actions on the first-run welcome card plus crash-recovery-safe `?sample=` / `?kit=` query boot (`resolveZeroInstallBootAction`).
- **Pre-built `dist/` & zero-clone `npx @world-forge/editor` launcher** (`@world-forge/editor`, `scripts/check-pack.mjs`): `@world-forge/editor` now compiles and packs its production Vite bundle alongside a zero-dependency Node static HTTP server CLI (`world-forge-editor` supporting `--port` incl. ephemeral `0`, `--host`, `--no-open`, `--help`, `--version`, traversal/null-byte protection, strict `/assets/*` `404`, `X-Content-Type-Options: nosniff`, and clean `SIGINT`/`SIGTERM` shutdown).
- **Minimap click-to-select & `[` / `]` keyboard canvas zone cycling** (`@world-forge/editor`, `e2e/navigation-and-subpath.spec.ts`): Clicking a zone rectangle on the bottom-right minimap now selects that zone (`Shift+Click` toggles multi-selection) with an active border highlight in addition to centering the viewport (`computeMinimapLayout`, `hitTestMinimapZone`), and `[` (`cycle-zone-prev`) / `]` (`cycle-zone-next`) cycle and center visible zones from the keyboard (`resolveCycleZone`).
- **Unreal Engine 5 pack `1.4.0` `migrateUnrealPack()` & HISM instancing hints** (`@world-forge/export-unreal`): Added full-pack typed forward migration `migrateUnrealPack(pack, targetVersion)` (`1.0.0 -> 1.1.0 -> 1.2.0 -> 1.3.0 -> 1.4.0`, wired into `importFromUnreal`, `summarizePack`, `diffPacks`, and CLI `--verify`) alongside additive Hierarchical Instanced Static Mesh (`InstancingHints`) grouping metadata on repeated prop and tile placements while preserving the 13-key pack layout and browser-safe barrel.
- **Debounced `--watch` mode across all 3 exporter CLIs** (`@world-forge/export-ai-rpg`, `@world-forge/export-unreal`, `@world-forge/export-godot`): `world-forge-export`, `world-forge-export-unreal`, and `world-forge-export-godot` now support `--watch` (`~120ms` debounce, parent-directory rename-on-save resilience, single-flight serialized rebuilds, atomic output staging preserving last-known-good packs across transient JSON/schema/readiness errors, `--strict` per-rebuild reporting, and clean `SIGINT`/`SIGTERM` exit `0`).
- **Multi-mode `dogfood/` proof harnesses (`space-port` & `wilderness-trail`)** (`dogfood/`, `scripts/run-proofs.mjs`): Added `space` (`64px` tiles, strata, docking hubs/stations, skyline) and `wilderness` (`48px` tiles, elevation, parallax, hazards, encounters, landmarks) world fixtures and multi-target export/round-trip proof runner (`multi-mode` in `npm run dogfood`).
- **OpenSSF Scorecard & repository governance** (`.github/workflows/scorecard.yml`, `.github/dependabot.yml`, `.github/CODEOWNERS`, `.github/workflows/{pages,release}.yml`): Added SHA-pinned weekly OpenSSF Scorecard SARIF analysis, weekly `github-actions` + root/`site` `npm` Dependabot configuration, `CODEOWNERS`, and explicit least-privilege top-level `permissions: {}` blocks.

### Changed

- **90.1% npm tarball byte reduction across all 6 packages** (`packages/*/package.json`, `scripts/check-pack.mjs`): Stripped raster `logo.png` (`~1.12 MB` per package) and subpackage localized `README.*.md` bloat from published npm tarballs (`9.09 MB -> 0.90 MB` combined across all 6 tarballs), pointing package READMEs at canonical GitHub URLs while preserving root translations and landing assets.
- **Editor, renderer-2d, site, and handbook accessibility & visual polish** (`@world-forge/editor`, `@world-forge/renderer-2d`, `@world-forge/export-godot`, `site/`, `docs/a11y-audit.md`): Enforced WCAG AA (`>= 4.5:1`) Dark and Light theme contrast tokens, Light-theme Canvas palettes/pills/marker outlines, global `:focus-visible` focus rings, `SpeedPanel` `role="dialog"` focus trapping and non-nested `role="option"` semantics, keyboard arrow navigation on the top-bar Save menu and sub-panel WAI-ARIA `tablist`s, responsive modal/inspector wrapping, distinct 6-role `renderer-2d` silhouettes + HiDPI `WorldViewport`, Godot entity label contrast outlines + grid-aligned player pawn, and mobile landing-page disclosure navigation + focusable table regions. Clarified `@world-forge/renderer-2d`'s scope as a minimal 2D embeddable PixiJS v8 viewer.

### Fixed

- **205 Stage A–D correctness, robustness, humanization, and accessibility findings resolved** across `@world-forge/schema`, `@world-forge/renderer-2d`, `@world-forge/export-ai-rpg`, `@world-forge/export-unreal`, `@world-forge/export-godot`, `@world-forge/editor`, `dogfood/`, `scripts/`, `docs/`, and `site/`:
  - `world-forge-export-unreal` CLI now writes `actors/spawns.json` matching programmatic export, verifies per-file `Signature.files` SHA-256 digests on `--verify` / `--summary`, prunes stale zone/district manifests, and deduplicates colliding sanitized filenames.
  - `@world-forge/export-ai-rpg` now preserves `1 -> N` multi-placement catalog items and zone `stratumId` across export/import round-trips, emits byte-deterministic sorted JSON with cloned object isolation, writes multi-file `--out` packs atomically, guards piped `stdout` against `EPIPE`, and provides actionable encounter/speaker/import diagnostics.
  - `@world-forge/editor` now isolates `localStorage` `SecurityError`/quota failures without crashing into root `ErrorBoundary`, mounts panel-scoped `ScopedErrorBoundary` cards with emergency `.json` backup download, synchronizes district/zone/connection graph edits across inspector and macro paths, preserves keystrokes in key-value numeric draft fields, bounds JSON upload sizes (`25 MB`), culls large canvas grids to the viewport, and classifies `.wfproject.json` / `.wfkit.json` / one-way engine packs cleanly on Load and Import.
  - Disclosed GitHub Actions Codecov OIDC coverage/JUnit upload under `SECURITY.md` Development & CI scope.

## [5.0.0] - 2026-11-25

**Exports for AI RPG Engine 4.0, a breaking change.** Packs this release writes declare `>=4.0.0 <5.0.0`, so engine 3.x refuses them, and `@world-forge/export-ai-rpg` and `@world-forge/editor` now depend on engine `^4.0.0`. That is why this is a major release; the World Forge authoring format itself is unchanged. AI RPG Engine 4.0.0's load gate refuses a pack whose `engineVersion` range excludes it, and World Forge 4.10.0 stamped `>=3.12.2 <4.0.0`. This release stamps `>=4.0.0 <5.0.0` and builds against the 4.0 packages. Re-export packs made with 4.10.0 or earlier to load them in engine 4.x. Importing a pack written by 4.10.0 or earlier reports its `schemaVersion` as behind the current schema.

### Changed

- **`ENGINE_VERSION_RANGE` is `>=4.0.0 <5.0.0`** (`@world-forge/export-ai-rpg`), in every manifest and pack the exporter writes.
- **`@ai-rpg-engine/*` dependencies are `^4.0.0`** (`@world-forge/export-ai-rpg`, `@world-forge/editor`), and the lockfile resolves every one at 4.0.0.

### Fixed

- **Importing an engine pack with a narration node** no longer fails to compile against engine 4.0, where `DialogueNode.speaker` is optional. A node with no speaker imports as `speaker: ''`; on re-export, the exporter fills it from the dialogue's single listed speaker or refuses it, as before.

### Docs

- README and handbook (`export.md`): known gaps re-measured by a boot test against engine 4.0.0 on 2026-11-25. Closed since 3.12.2: NPC behaviour profiles now resolve on the sidecar route, and the engine accepts an empty node speaker. Still open: gated exits, dialogues through the sidecar (they played in-process only with the engine's load gate off), and the other dropped pack data. Also documented, from the engine 4.0 CLI contract rather than the boot test: a custom `aiProfile` is refused by default.

## [4.10.0] - 2026-11-24

**The Speed Panel series, AI RPG exports that AI RPG Engine 3.12.2 loads, a new logo, and a real editor screenshot.** The AI RPG exporter in 4.9.1 writes packs the engine refuses at load: encounter types outside the engine's four, and item placements with no `entityId`. This release's export of the Chapel Threshold sample loads in the published engine 3.12.2, and moving between its zones plays (boot test, 2026-11-24). `SCHEMA_VERSION` follows the package version.

### Known gaps against AI RPG Engine 3.12.2

- The README lists them under "The Forge→Engine content contract". In short: the engine drops gated exits, so a zone reached only through one can't be entered there. NPC behaviour profiles don't resolve until this exporter writes the engine's `entityAi`. The engine's sidecar drops dialogues, which play when a host boots the pack in-process. Some other pack data is dropped at load, and the engine names each item with its reason.

### README Screenshot

- **Real editor screenshot.** `site/public/screenshots/editor-canvas.jpg` (shown in the README and the handbook index) is now a capture of the running editor: the Chapel Threshold sample with the Speed Panel open over a zone. It replaces an illustration that did not show the real interface.

### Speed Panel Overlapping Target Scope Chips & Canvas Highlight

- **Overlapping scope chips, temporary canvas highlight & live announcements.** `@world-forge/editor` (`speed-panel-scope.ts`, `panels/SpeedPanel.tsx`, `speed-panel-ui.ts`, `speed-panel-gesture.ts`, `Canvas.tsx`, `store/editor-store.ts`) captures all visible `findAllHitsAt` hits under the pointer (omitting hidden items and hidden layers) in hit priority order with a trailing `Canvas` option, displaying an interactive scope chip bar (`wf-sp-scope-chips`) below the search box at the top of the Speed Panel only when two or more overlapping visible objects sit under the pointer while keeping single-hit and keyboard-open openings layout-identical and preserving `findHitAt` default targeting. Switching via chip click, `ArrowLeft` / `ArrowRight` on focused chips, or `Tab` / `Shift+Tab` on an empty search input rebuilds Band 1, Quick Fix, and search results with Band 1 slot 1 active (preserving `Tab` on **Set Elevation**, typed search, multi-step flows, and canvas spatial picking), moves a temporary view-only outline (`wf-sp-canvas-highlight`) on the canvas until close or `Esc` without touching the project or undo stack, preserves highlighted item slot parity when Quick Fix appears or clears while open, and announces target opens and switches in a polite live region (`wf-sp-live-region`).

### Speed Panel Quick Fix & Macro Hardening

- **Quick Fix row in Speed Panel.** `@world-forge/editor` (`speed-panel-quick-fix.ts`, `speed-panel-layout.ts`, `speed-panel-ui.ts`, `panels/SpeedPanel.tsx`) renders a contextual **Quick Fix** row visually above Band 1 whenever the object under the pointer has problems from `validateProject`, `scanDependencies`, or `presentationAdvisories` (preserving verbatim messages while excluding ID-less project advisories and omitting the row when clean). Initial highlight always starts on Band 1 slot 1 so pressing `Enter` immediately on open continues to execute Band 1 slot 1, `ArrowDown` visits the exact same rows in the same order as without Quick Fix, and `Alt+1`–`Alt+5` shortcuts never shift; reach the **Quick Fix** row with `ArrowUp` from Band 1 slot 1 or by clicking it. Problem analysis is computed on panel open via a `WeakMap<WorldProject, ProjectProblemSnapshot>` cache rather than on pointer movement. Selecting **Quick Fix** opens a two-step stack listing the object's problems and either available `repairsForEdge` fixes (committed through `updateProject(repair.apply, \`Repair: ${repair.label}\`)` with exact **Deps** tab parity) or **Show in Issues / Deps / Review** navigation (selects the object and switches tab without selecting the individual row inside the tab); pressing `Esc` leaves the project, undo stack, and selection unchanged.
- **Macro step sanitization, startup load warnings & coverage.** `sanitizeMacros` (applied at persisted state load and `.wfkit.json` bundle import) drops unsupported command IDs outside `ATOMIC_MACRO_SUPPORTED_COMMANDS`, argless commands in `ARG_REQUIRED_MACRO_COMMANDS`, and steps whose `args` fail validation (`assign-district` never falls back to argless selection when malformed `args` are rejected) with warnings naming each command and macro (and noting removed empty macros), surfacing startup load warnings once without overwriting `localStorage` until the next Speed Panel state write (pin, recent, group, macro, or show-recents change); `macroContentKey` ignores `pinned` during kit re-application; every argless `when` failure during macro execution (`speed-panel-macros.ts`) now reports `command.disabledReason(cmdCtx) ?? 'Not available in this context'` instead of `'context mismatch'`; and extracted Canvas session helpers alongside React handler suites cover the kit export, save-kit modal, Speed Panel macro/quick-fix views, DependencyPanel parity, and Canvas hotkey/encounter handlers.

### Speed Panel & Starter Kits

- **Create Macro from Recent Actions… & parameterized single-undo macros.** `@world-forge/editor` (`COMMAND_REGISTRY`, `speed-panel-macros.ts`, `speed-panel-actions.ts`, `editor-store.ts`, `speed-panel-store.ts`) extends `MacroStep` with optional `commandId` and typed `LastPanelActionParams` `args` (keeping existing `{ actionId }` macros and `wf.speedPanel.v2` storage compatible), adds a bounded 8-entry in-session log of finished replayable panel and tool actions (`recentPanelActions`), registers `"Create Macro from Recent Actions…"` with inline pinned/unpinned creation UI, commits parameterized macro runs in one atomic undo entry labelled with the macro's name, and validates district/preset/target-zone IDs up front with inline replacement prompts (`Esc` aborts with zero project mutation, zero undo entry, and unchanged selection).
- **Starter Kit Speed Panel presets.** `StarterKit` and `.wfkit.json` bundles (`BUNDLE_VERSION = 1`) accept optional `speedPanelPresets` (`pins` and `macros`), allow opt-in bundling of active Speed Panel favorites & macros on save or export (export toggle unchecked by default so personal macros are never included unasked and kits with their own presets export only their own unless opted in), enforce import caps with warnings (`32` pins, `32` macros, `16` steps/macro) while dropping unknown command IDs, and merge kit presets into `useSpeedPanelPins` idempotently without overwriting existing pins or duplicating already-merged macros (`<Name> (<Kit Name>)` on name collision).
- **Descriptive panel undo labels & Canvas spatial-pick hardening.** Speed Panel **Apply Preset** and **Merge Zones** actions emit descriptive undo labels (`Apply preset "<name>" to <district> (<merge|overwrite>)`, `Apply encounter preset "<name>" in <zone>`, and `Merge <Zone A> + <Zone B>...`) while preserving outside-panel store defaults, and `SpeedPanelPickSession` removes unused snapshot fields alongside verified input/textarea key-guard ordering during active spatial picks.

### Branding

- **New logo.** The World Forge logo (`assets/logo.png`, the site's and editor's `logo.png`, and the `logo.png` shipped in each package) is replaced with the new artwork, at the same 1024 × 1024 size.

### Documentation

- **README matches the editor as built.** Workspace tabs in their real order (Import and Diff appear after an import; Guide until dismissed), all 10 tools, 29 keyboard shortcuts with 10 tool keys, the real layer toggles, fit-to-content when the canvas first opens a project, and layout templates, dialogue templates and batch entity placement marked as not yet reachable from the editor UI.

### Behaviour Changes

- **`exportToEngine` refuses engine-blocked worlds directly.** `@world-forge/export-ai-rpg`'s `exportToEngine` now returns `{ success: false, errors, encounterBlockers?, speakerBlockers? }` (with no `contentPack`) for projects carrying unmapped encounter types (`listAiRpgEncounterBlockers`) or unresolved dialogue speaker IDs (`listAiRpgDialogueSpeakerBlockers`), naming each blocker in `errors` and the typed blocker arrays instead of returning `{ success: true }`. No option or flag bypasses this refusal, and both the CLI (`world-forge-export`) and the editor's Export modal readiness (`computeTargetReadiness`) read this single `exportToEngine` result.

### Changed

- **Speed Panel multi-step flows, inline scalar pill, canvas spatial picking, export advisories, atomic undo, and Repeat Last Action Here.** `@world-forge/editor` (`speed-panel-steps.ts`, `speed-panel-ui.ts`, `panels/SpeedPanel.tsx`, `Canvas.tsx`, `store/editor-store.ts`, `store/project-store.ts`) completes parameter-needing Speed Panel actions without modals or `window.prompt`: **Assign District** (with inline **+ Create District** carrying search filter text in one atomic undo entry), **Apply Preset** (region presets with `Merge`/`Overwrite` or encounter presets), and **Place Encounter Here** (using shared `buildEncounterAnchor` matching the canvas tool with `cooldownTurns: 3` and surfacing live `@world-forge/export-ai-rpg` native/mapped/dropped/blocked compatibility badges directly inside the panel); **Set Elevation** opens a `Tab`-activated inline numeric pill (`wf-sp-scalar-pill`) or input step with finite-number/blank validation and atomic single-step undo; **Connect From Here**, typed connection actions (`Draw Secret`/`Channel`/`Warp`/`Trail Connection`), and single-zone **Merge Zones** hand off to canvas spatial picking with a dashed preview line, cursor badge, `Tab` connection-kind cycling, `Shift+Click` chained multi-target connections and multi-zone merge accumulation, an accessible off-screen zone type-ahead selector (`wf-sp-pick-search`), missing-source/project-change/unmount pick cleanup, text-input keystroke guards during active picks, descriptive panel undo labels, and `Esc` cancellation preserving prior selection without mutating the project. Includes `Backspace` back-navigation on empty input steps, Arrow/Enter typing preserved in Speed Panel macro/group name inputs, ephemeral **Repeat Last Action Here** with deep-cloned parameters and fresh generated IDs, adaptive history retention of newly used queries past the 200-entry cap, custom group heading semantics cleanup, and extracted Canvas/Options handler suites.

- **Speed Panel four-band layout, tiered RPG search, explained unavailable actions, live shortcuts, and `wf.speedPanel.v2` persistence.** `@world-forge/editor` restructures empty-search Speed Panel rendering into four position-stable bands (`CONTEXT_DECKS` 4–5 fixed slots per hit type `zone`, `entity`, `connection`, `landmark`, `spawn`, `encounter`, `item`, `empty` never reordered by recency/frequency/mode -> copied user-ordered pins & macros with drag and `Alt+Up`/`Alt+Down` reorder -> toggleable up to 3 exponential-decay frecency recents via **Show recent commands in Speed Panel** in Options -> Mode Suggested, custom groups, and canonical `Author`/`Connect`/`Populate`/`Inspect`/`View`/`Export` catalogue groups), adds a zero-dependency tiered search engine (`speed-panel-search.ts`: adaptive history -> exact/prefix -> initials/word-starts -> multi-term/`[Group]` -> curated RPG synonyms + 1-edit typo tolerance on >=4-char words with `<mark>` match highlighting, where frecency only breaks ties within a tier), preserves blocked matches in a focusable `"Unavailable here"` group with `aria-disabled="true"` and registry `disabledReason` (while keeping same-type blocked actions inline on empty search and hiding cross-type actions), reads live hotkey/UI-path badges dynamically from the registry/hotkey table, and migrates pre-existing `localStorage` pins, recents, groups, and macros losslessly into `wf.speedPanel.v2` (with per-field fallback to legacy keys on partial v2 corruption). Speed Panel-only execution updates: **Swap Direction** invoked from the panel routes through `swapConnection`, `prop`/`tile`/`market` hits now select when acted on from the panel, and executing panel commands records both decayed frecency and bounded adaptive query history.

- **Speed Panel instant triggers, pointer state machine, new Options surface, and additive menu footer.** `@world-forge/editor` adds a configurable single-key canvas trigger defaulting to `Q` (ignoring repeats, modifiers, text inputs, modals, IME composition, and dead keys; opening at selection centroid or canvas centre when canvas holds keyboard focus), removes the 300 ms single-right-click delay by running mouse/`pen`/macOS-`Ctrl+click` detection directly on pointer events with calibrated thresholds (`6 px` drift / `18 px` radius / `320 ms` window; `8 px` / `24 px` / `360 ms` for `pen`) so the first right-click opens the compact context menu immediately with an **additive** trigger-aware discovery footer (`Speed Panel — ...`) and a second right-click upgrades it in place into the Speed Panel, and introduces a **new** top-bar **Options** button and dialog (`OptionsModal`, `wf.speedPanel.options.v1`, where the editor previously had no options surface) with draft numeric editing, accessibility error bindings, and hotkey/navigation collision refusal. Also hardens right-pointer release/blur recovery (`(e.buttons & 2) === 0`, window `blur`, ignoring right/Ctrl-click releases in left-mouse-up commits), tightens command-registry single-predicate derivation (`when`), removes duplicate download/dead fallback branches, eliminates non-null assertions in `ToolPalette`, and separates honest base-only compatibility checks from C2 tests.

- **Unified editor command registry and properties routing.** `@world-forge/editor` (`packages/editor/src/command-registry.ts`) introduces a declarative `COMMAND_REGISTRY` unifying all 18 Speed Panel / right-click context menu actions, 29 keyboard shortcut bindings, and 10 Tool Palette tools with explicit `when` and `disabledReason` predicates and `hotkeyId` links while preserving existing IDs, menu items, ordering, labels, icons, shortcuts, and `localStorage` state. `Edit Properties` and `Enter` (`open-details`) now switch to the Map tab, expand the right sidebar (`rightCollapsed`), and mount `<EntityProperties />` whenever a single entity is selected even when the Guide tab was open or the Select tool is active.

- **Empty node speaker resolution and unique starter dialogue IDs.** `@world-forge/export-ai-rpg` (`convertDialogues`, `listAiRpgDialogueSpeakerBlockers`) fills an empty node `speaker` (`''`) from the dialogue's single listed entry in `dialogues[].speakers` only when every entity carrying that dialogue (`dialogueId`) matches that listed speaker or no entity carries it (leaving non-empty node speakers unchanged); it refuses empty node speakers by dialogue ID, node ID, and carrier entity ID when carried by a different entity, and by dialogue ID and node ID when `dialogues[].speakers` has zero or multiple entries. In `@world-forge/editor` (`DialoguePanel`), `STARTER_DIALOGUE` nodes now initialize with `speaker: ''` and adding the starter generates a unique `dlg-<timestamp>` ID.

- **Dialogue speaker entity IDs, refusal on unresolved speakers, full engine validation gate, and prototype-safe encounter counts.** All 27 built-in samples, starter kits, genre templates, and mode starters with dialogue set `dialogues[].speakers` to entity IDs matching `entityPlacements[].entityId` (`hello-world` has no dialogue), and `DialoguePanel`'s Keeper starter now initializes with `speakers: []`. `@world-forge/export-ai-rpg` (`listAiRpgDialogueSpeakerBlockers`) refuses unresolved `dialogues[].speakers` entries by name (naming the dialogue ID and unresolved speaker in Export modal readiness and exiting `1` across CLI `--validate-only`, `--dry-run`, and export). `sample-gate.test.ts` validates all 28 exported AI RPG packs with `@ai-rpg-engine/content-schema` (`validateGameContent` and `loadContent`) plus a store-authored project test, and `buildReviewSnapshot` in `@world-forge/schema` tallies `encounters.byType` through a `Map` so prototype keys such as `constructor`, `__proto__`, and `toString` are counted safely.

- **AI RPG export encounter-type translation and readiness.** `@world-forge/export-ai-rpg` (`convertEncounterAnchors`) translates World Forge encounter types into the engine's four (`boss` -> `duel`; `beast`, `haunt`, `caravan-raid` -> `ambush`; `pirate` -> `patrol`; `boarding`, `brawl` -> `horde`) with a `worldforge-type:<original>` tag and an `approximated` fidelity entry, omits `hazard` and `discovery` anchors with a `dropped` fidelity entry, and still refuses unmapped custom strings—including prototype-key names such as `constructor`, `toString`, `hasOwnProperty`, and `__proto__` (`listAiRpgEncounterBlockers`; CLI `--validate-only` exits `0` while naming approximations and drops on stderr, exits `1` on custom blockers, and `--strict` exits `1` when a pack contains translated or dropped encounter types). The editor's `ExportModal` (`computeTargetReadiness` and `TargetReadinessSummary`) now treats translated/dropped types as ready with listed advisories instead of blockers and styles the readiness summary container dynamically by blocked/advisory/clean state.

- **AI RPG Engine 3.12.2 alignment & load-gate contract.** `@world-forge/export-ai-rpg` bumps `@ai-rpg-engine/*` ranges to `^3.12.2` (`ENGINE_VERSION_RANGE = '>=3.12.2 <4.0.0'`), keeps `src/content-hash.ts` as a browser-safe standalone twin pinned against `computeContentHash()`, and passes all 12 gate and intake contract checks across all reference packs.
- **`contentHash` narrows to 12 simulation-affecting keys.** Canonical hashing in `@world-forge/export-ai-rpg` now hashes the 12 `SIM_AFFECTING_KEYS` instead of 28 keys, matching `@ai-rpg-engine/content-schema` and keeping cosmetic/world-modeling edits hash-invariant when they do not affect simulation.
- **`--validate-only` exits 1 on non-engine encounter types.** Encounter anchors outside `AI_RPG_ENCOUNTER_ANCHOR_TYPES` (`ambush`, `patrol`, `horde`, `duel`, now shared from `@world-forge/schema`) fail AI RPG validation and name each blocker on stderr.
- **Zone-loose items leave the AI RPG pack.** `ContentPack.itemPlacements` is written only for items whose `container` names an exported entity; zone-loose placements are omitted with a `dropped` fidelity entry (`engine-has-no-zone-items`), and hidden entity placements emit an `approximated` fidelity entry (`hidden-item-placement-given-at-boot`) noting the engine gives the item at boot without reading `spawnCondition`.
- **AI RPG export blocks on encounter-type blockers.** `"Export JSON"` in the editor Export modal is disabled while `!targetReadiness.aiRpg.ready` (leaving UE5 and Godot exports enabled), and CLI exports to the AI RPG target print each encounter blocker to stderr and exit 1 without writing output files.
- **CI lines coverage ratchet.** Enforces a repository-wide Vitest lines threshold in CI (coverage 64.23%, floor 64 (target 90)); Codecov remains informational.
- **Release workflow waits about 4 minutes for npm's provenance attestation** (it waited 50 s, and the 4.9.1 publish stopped after each package on registry lag). Its error now says to check the registry by hand before deprecating anything.
- **The Pages workflow deploys from `main` only.** The `github-pages` environment lets only `main` deploy, so the release-event deploy was refused at v4.8.0, v4.9.0 and v4.9.1. The release PR's version bump on `main` redeploys the landing page instead.

## [4.9.1] - 2026-11-05

**Dependency security updates, a Godot stage fixture that is a join graph, handbook pages for Salt Road and the authoring levers, and the Atlas map.** No schema change; `SCHEMA_VERSION` follows the package version as it did for 4.4.x.

- **Security: `devalue` 5.9.2 -> 5.9.4** in the site's lockfile (GHSA-j22f-vq7h-c4qm, GHSA-mcm9-63f2-9j32). `undici` in the same lockfile moves 8.10.0 -> 8.11.2.
- **Security: `brace-expansion`** moves to its fixed releases in the root lockfile (5.0.9 -> 5.0.12 and 2.1.4 -> 2.1.7).
- **Generated fixtures are checked out as LF.** `.gitattributes` marks `docs/c0-alignment/*` and `dogfood/worlds/multi-target-proof.worldforge.json` as `eol=lf`, so a test run on Windows with `core.autocrlf=true` no longer rewrites five tracked files with no content change.
- **Scan-clean fixture.** The editor test fixture for the file input uses a `<you>` placeholder instead of an account-specific home path.
- **Atlas.** The repository keeps an Atlas map (`atlas/`) and CI runs `atlas check`; the pin is Atlas 1.24.0.
- **CI.** The test job uploads coverage and test results to Codecov with OIDC; both Codecov statuses are informational.
- **Salt Road in the editor handbook.** The workflow page now says the
  playable harbour is `dogfood/worlds/salt-road.ts`, names the six zones,
  the warehouse gate, and the presentation block, and points the stage
  export at the join-graph command rather than the editor's pawn project.
- **Authoring levers.** The handbook has a single map of which knob the
  simulation hashes, which knob is only a dimetric cell, and how Salt Road
  is exported as a join graph. The Godot export page now says the stage
  fixture is that join graph.
- **Stage fixture is a join graph.** `export-stage-fixture.ts` asks the Godot
  exporter for `joinGraph`: the scene the stage instances has zone nodes and
  gate metadata, and does not reference `scripts/player.gd`, `world_data/*.tres`,
  or a `CharacterBody2D` pawn. A full Godot project export still emits the pawn.
  The engine-lane file targets the engine world-forge depends on (kept in step
  by the stage's paired pin bump) and keeps only that engine's pack keys.
  Zone-standing items are not `itemPlacements` (those are giveItem and require
  `entityId`). `presentation` stays on the stage `pack.json`.

### Security

- **`undici` in the site's lockfile** moves to its fixed release (GHSA-xjj6-f33q-929c).
- **Test tooling moved to vitest 4.1.12** (`vitest` and `@vitest/coverage-v8`, dev only), which clears the open advisories in the test toolchain; `npm audit` reports 0 vulnerabilities.
- **Playwright 1.65.0** for the editor smoke test; 1.59 cannot install Chromium on the current Ubuntu runner.

## [4.9.0] - 2026-09-21

**The harbour a client draws is now authored in the Forge.** A world may carry
a `presentation` block — the dimetric cells, zone anchors, floor plates, and
who stands where — instead of a client measuring it by hand on the far side of
the wire. It is drawing truth, never simulation truth: never hashed, never
scaled, and the sim always wins a dispute about which room a person is in.
3473 tests.

### Added

- **`WorldProject.presentation`** — an optional `WorldPresentation` block
  (`view`, `tile`, `span`, `zoneCells`, `floor`, `occupancy`) describing how a
  client DRAWS an authored world. Additive: projects without it validate
  unchanged. `packages/schema/src/presentation.ts` documents the three grids
  a 2.5D client juggles — sim zone id, dimetric cell, Forge cartesian — and
  the rule that no lane converts between them.
- **`presentationAdvisories(project)`** — eight advisory rules over the block:
  unknown `zoneCells` zone, occupancy zone with no anchor, cell outside its
  zone's `span x span` box, no `player` row, a drawn actor the sim never
  places, an actor drawn in a room the sim puts elsewhere, unknown `floor`
  zone, and duplicate actor ids. Returns `[]` when the block is absent, so
  the overwhelming majority of worlds are never penalised for not having one.
  Exported from `@world-forge/schema` alongside `PRESENTATION_VIEWS`,
  `PRESENTATION_FACINGS`, `PRESENTATION_PLAYER_ID`, and
  `PRESENTATION_ADVISORY_PREFIX`.
- **Salt Road carries the harbour occupancy the stage plays** — six anchored
  zones, a wet-stone plate on the long quay, and six actors (the merchant
  player plus Corvane, Halle, Drell, the tally boy, and the stair collector).
  Every cell is transcribed from the measured stage sidecar, not derived from
  `EntityPlacement.gridX/gridY`; each row keeps the measured rationale.
- **`export-stage-fixture.ts --strict`** — exits 1 *before* writing if any
  presentation advisory reached the export warnings. Non-presentation warnings
  do not trip it. The script now reports the number of self-checks it actually
  ran instead of a literal, and checks the presentation rows, the anchors, and
  the `player` row against the emitted `zoneIds`.

### Changed

- **`exportToGodot` surfaces presentation advisories on `warnings[]`.** A
  person drawn in the wrong room is an export defect, so every lane that wraps
  the Godot exporter sees it without importing the rule set itself.
- **`export-stage-fixture.ts` writes `presentation` onto the stage
  `pack.json`** under one additive key, copied verbatim from the authored
  block and omitted entirely when the world has none. A stage consumer can
  prefer the pack over its hand-measured sidecar.
- **`scaleForSandbox` skips `presentation` by name.** Dimetric cells are
  absolute positions on a 256x128 diamond grid; the cartesian x3 has no
  meaning there. Skipping by name means a future walker that recurses into
  objects cannot scale the block by accident.

### Notes

- The carry is **stage-fixture-only**. The engine's `ContentPack` has no
  additive slot and its loader is strict, so `presentation` does not travel
  the `export-ai-rpg` lane; the C0 alignment table still lists it as dropped
  there. Reopening that route is an engine-side change, not a Forge one.

## [4.8.0] - 2026-08-27

Leftover MED/LOW pass after v4.7.0. Not a new health swarm — the 32 HIGH
leftover class already shipped. Operator-facing editor and CI gates land
first; pack/export leftovers follow. 3424 tests.

### Added

- **Ctrl+S** saves the project. The File System Access handle is kept so a
  second Save overwrites the same file; **Save As…** re-opens the picker.
  Load / New drop the handle. (`F-bde2ece7`, `F-8680d2f9`)
- **Encounter** and **Item** tools are on the Tool Palette (`N` / `I`).
  (`F-1db1d1d7`)
- Review **Project Info** edits name, mode, genre, version, description,
  tones, difficulty, and narrator tone after New Project. (`F-b97d277c`)
- Schema owns `VALID_GENRES` / `VALID_TONES` / `VALID_DIFFICULTIES` (plus
  detective/zombie and easy/medium/hard aliases). Unknown flavor values
  are advisory, not hard errors. The AI RPG exporter imports the same
  tables. (`F-1fbf61d2`)
- **Landmarks, strata, stratumLinks, transitions** now have ContentPack
  channels; zone.`stratumId` copies onto the exported zone. (`F-3c90bcc5`,
  `F-5dcb8b8a`)
- **Loot table entry conditions** compile through `parseSpawnCondition`.
  (`F-ef6779cc`)
- CLI `--verbose` / `--dry-run` inventory the full pack; **`--strict`**
  exits 1 on warnings or dropped/approximated fidelity. (`F-43fdcc72`)
- Unreal pack **Spawns[]** PlayerStart locations (format 1.3.0).
  (`F-dd8da467`)
- Godot emits **ParallaxBackground / PointLight2D / Area2D gravity** and
  ships `scripts/world_runtime.gd`. (`F-d3ef8fd3`, `F-54831eeb`)
- Salt Road is an export proof; `npm run dogfood` aggregates the four
  runners. (`F-422c6c36`, `F-973863f9`)
- Release workflow packs tarballs, attests them with SHA-pinned
  `actions/attest-build-provenance`, and attaches them to the GitHub Release.
  (`F-1fdefe62`)
- **Pending connection kind** — Speed Panel secret/channel/warp/trail
  suggestions set the kind Canvas uses on finalize. (`F-04f58b32`)
- Inspectors author zone noise/exits, hazard tags/weather/immune and damage
  extras, stratum tags/PVS and link zone anchors, market merchant, town
  structure tags, dialogue conditions/effects, catalog
  archetype/background/discipline extras, prop definition fields, and
  asset provenance. (`F-68fed5fc`, `F-420be5bb`, `F-d36789dc`)
- Props and painted tile cells are independently hit-tested and selectable.
  Delete removes selected props and tiles. (`F-8801ff28`)
- Renderer draws a skyline polyline when `skylineRef` is set; entity, tile,
  and minimap positions offset by elevation. (`F-7cc1a9b2`, `F-e3645c5a`)
- Tile placements stamp a stable `id` on paint so selected tiles can drag-move.
- Build-catalog combos edit cross-title title/tags/ids and entanglement
  description/effects.
- Godot editor download stringifies off the UI thread. The chapel Playwright
  download remains skipped in CI — headless Chromium still never fires it.
- **P** applies a region or encounter preset to the selection; **Shift+P**
  saves one. The Presets tab still opens. (`F-fabda31a`)
- Handbook **Accessibility** page and repo-root `a11y-audit.md`. (`F-375df619`)

### Fixed

- Pages post-deploy curl probes `/handbook/` as well as the landing URL.
  (`F-961db918`)
- CI runs `npm pack --dry-run` per published package and asserts `dist/`,
  `README.md`, and `LICENSE` are in the tarball. (`F-c3504879`)

### Docs

- Keyboard table lists Ctrl+S, N, and I. Root README already named
  `world-forge-export-godot` in 4.7.0 (`F-7e0068ac`, ledger-stale).

## [4.7.0] - 2026-08-27

Advertised authoring and export surfaces that the store already named are now
connected. Dogfood swarm Pick A closed 32 HIGH leftovers after a four-stage
health pass (283 closed, 27 MED/LOW still deferred). 3385 tests.

### Added

- **Canvas place + inspect.** Landmark, item, town-marker, and encounter-place
  tools actually place; items have canvas CRUD; town markers render; entity,
  item, loot, transition, landmark, and spawn inspectors author the fields the
  handbook already listed.
- **AI RPG Engine lane.** Typed connections converter; `dialogueId` survives;
  item placements keep zone/grid; town, economy, and spawn points export;
  CLI `--out` keeps fidelity sidecars; `world-forge-export --import` round-trips
  a pack directory back to WorldProject JSON.
- **Godot 4 lane.** `world-forge-export-godot --out` writes a loadable Godot 4
  project (`project.godot`, `world.tscn` ExtResource `.tres`, player pawn,
  copied authored textures, `scripts/player.gd`).
- **Unreal 2.5D lane.** Strata converter; tiles and props emit; `entryGate` and
  `hazardRefs` survive; `ParallaxRenderer` in `@world-forge/renderer-2d`.
- **Schema.** v4.0 JSON is accepted at runtime via normalize/stamp; closed
  unions (`VALID_*`) export from the `@world-forge/schema` barrel.
- **Harness + CI.** e2e load→export; AI RPG smoke is a happy-path proof; import
  round-trip receipt is current; Pages is on the release path; provenance
  write-back is readable.

### Docs

- Root README CLI now names `world-forge-export-godot` alongside the engine and
  Unreal CLIs. Handbook export pages cover `--import` and the Godot project root.

## [4.6.0] - 2026-08-04

The Forge↔Engine content contract, plus a two-stage health pass. Where v4.5.0
closed the authoring→Godot loop, this arc closes the authoring→**runtime** loop:
an exported pack now boots into a played session instead of merely passing
`validate`.

### Fixed — health pass (dogfood swarm, Stages A + B)

Two audit lenses across nine domains: 174 findings filed, 40 fixed, the rest
carried as recorded backlog. Severity was re-rated by a blind cross-family jury
(three non-Claude seats, never shown the authoring agent's own rating), which cut
34 self-rated HIGH findings down to 17 — including two the coordinator had filed
and over-rated. Every fix below was proven RED before GREEN: the failure was
reproduced first, then fixed.

The findings turned out to be one defect wearing many faces — a mechanism built
and never connected to a consequence, with tests that covered the mechanism
rather than the connection.

- **Ctrl+V did nothing.** `paste.ts` was implemented and unit-tested and the
  hotkey dispatched correctly, but the production handler was an empty function
  body and `getClipboard()` had zero callers. Four public surfaces certified the
  feature as working. Wiring it up also woke a dormant neighbour-remapping bug
  that could not fire while paste was dead, and surfaced zone `exits` never being
  remapped at all.
- **A schema-valid project could crash Godot.** An empty-sanitizing zone name
  produced a `parent=""` NodePath; real Godot 4.7 exits with signal 11. The
  unparseable-scene guard could not see it — its pattern only matched bare
  `undefined`/`null`/`NaN`, so an empty quoted string was invisible. Guarded,
  plus a structural backstop. Zones sharing a display name also collapsed into
  one addressable node; now de-duplicated.
- **The town economy never reached the engine.** `craftingStations` and
  `marketNodes` were dropped on export with no warning and no fidelity entry,
  and returned as `[]` on import, while the manifest declared the crafting
  module active. Both directions fixed; the manifest now gates on real content.
- **The town layer had no validation at all.** `buildings`/`hubs`/`strongholds`
  were declared on `WorldProject` and checked nowhere. Rules 87-89 added, with a
  structural guard for the optional arrays. `Building.interiorZoneId` — the link
  from the town map to the interiors layer — could point nowhere and validate
  clean.
- **Gates that could not fail.** Four in Stage A (an assertion with `|| true`
  welded on, a completeness check drifted from the type it mirrors, tests
  pinning the wrong behaviour, a corruption guard whose pattern could not match
  the corruption), then in Stage B the flagship three-lane export proof, which
  computed a `BLOCKED` verdict and exited 0 — and wrote a receipt whose success
  prose was hardcoded, so a failing run produced an artifact contradicting its
  own verdict.
- **`getModeProfile()`** had no fallback for a mode outside the union and is
  called twice per render, so a malformed `mode` crashed the editor on boot.
- **The six-package publish had no idempotency.** A failure partway left a
  release permanently half-shipped and a re-run failed on what had already
  succeeded. Now guarded per package, deliberately via a composite action so the
  OIDC trusted-publishing binding is unaffected.
- **`tsx` was never a declared dependency**, despite being the documented way to
  run every script in `dogfood/`. It worked only from developers' caches.
- **The documented-count drift gate was never wired.** `sync-version --check`
  could always fail on a stale version, test count, or package version, and
  nothing ran it — which is how four public surfaces came to carry four
  different wrong values for the same fact. It is now a CI step.

### Added

- **Forge↔Engine alignment audit** (`docs/c0-alignment/`) — a measured export
  table, fixture manifest, and leaf-path differ over every authored field, so
  "what actually reaches the runtime" is a number rather than an assumption.
- **Content-pack manifest truth** — the emitted manifest now carries a real
  engine semver range, real module ids, a content hash, and compiled exit
  conditions, replacing values that were previously nominal.
- **The space vocabulary** — per-entity placements with compiled spawn
  conditions, typed hazards, entry gates, and scene descriptors now cross into
  the engine's content pack, plus a `SpawnCondition` codec repair.
- **The stage lane** — the Salt Road authored world (`dogfood/worlds/salt-road.ts`),
  fixture exporters, and an unparseable-scene guard.

### Changed

- Engine dependency range moved from `2.x` to `^3.8.0`.

## [4.5.0] - 2026-06-19

Dogfood-swarm feature wave. Every addition is backward-compatible — projects
authored on v4.x validate and open unchanged (new schema fields are optional).

### Added

- **Tile pipeline** — image-backed tilesets (slice by row/col) with a colored-rect
  fallback, a paint brush (`T`) + Tile Palette with per-tile "Solid" toggle, and
  Godot `TileMapLayer` + `TileSet` export (baked `tile_map_data` for image tiles).
- **Interiors** — prop placement (`O` tool + Prop Palette + canvas render + Godot
  `Node2D` "Props" container) and tile **wall collision** (non-walkable tiles →
  per-cell `StaticBody2D` in the Godot export).
- **Town economy** — market nodes + crafting stations: store CRUD, a zone-attached
  Economy panel, and Godot export (`Node2D` containers at zone centers).
- **Town structures** — `Building`, `Hub`, and `Stronghold` as three distinct
  placed types: schema + store CRUD, a zone-attached Town Structures panel, and
  Godot export (buildings as `StaticBody2D` footprints with collision; hubs +
  strongholds as `Node2D` placeholders).
- **World modeling** (research-grounded — see `docs/world-modeling-design.md`):
  - **Vertical strata** — first-class `Stratum` + `StratumLink`, per-zone
    assignment, and Godot export with a per-zone `z_index` band (`order × 100`,
    `z_as_relative = false`) so surface layers sort over the cellar.
  - **Typed hazards** — `HazardDefinition` with a discriminated effects union
    (damage / status / instakill / ignite), trigger timing, terrain move-cost,
    passability, weather gating; zones reference hazards by id; Godot export as
    `Area2D` regions carrying the hazard data as metadata.
  - **Zone entry party-gates** — `ZoneEntryGate` (AND-array of conditions, hard /
    soft mode, authored reason) reusing an extended `SpawnCondition` grammar with
    party operands (`party-level`, `party-size`, `item`, `flag`, `member`,
    `class`); editor with live validity hints; Godot export as zone metadata.
- **Godot playable-scene scaffold** — per-zone `StaticBody2D` collision +
  `NavigationRegion2D`, a framed `Camera2D`, and y-sort / `z_index` from elevation,
  plus honest fidelity reporting (parallax demoted to `approximated`).

### Changed

- Hermetic build (`tsc --build --force`), dual CJS/ESM package exports, CI matrix
  Node `[22, 24]` with `engines >= 22`, and `npm audit` reduced 9 → 1.
- `SCHEMA_VERSION` bumped to 4.5.0.

## [4.4.2] - 2026-05-01

### Fixed

- Publish workflow: removed `--provenance` flag, fixed stale test fixtures.
- Synced `SCHEMA_VERSION` with package version.

### Fixed — Editor Audit (Phases 14–26)

**@world-forge/editor:**
- **Phase 14 — Error Envelope / Diagnostics:** Unified `ValidationError[]` across all import/export paths. Unreal CLI prints stack trace with `--verbose`.
- **Phase 15 — Backward Compatibility:** Fixed 4 crash risks in import pipelines — old ContentPacks, pre-WorldPartition Unreal packs, and partial project JSON all load gracefully.
- **Phase 17 — Persistence:** Fixed autosave never starting, missing crash recovery on mount, save button not clearing dirty flag. Added `markClean()` store action.
- **Phase 18 — Unsaved Changes:** Added dirty guards to Template Manager (New) and top-bar Load button. All project-opening paths now confirm before discarding unsaved work.
- **Phase 19 — Undo/Redo:** Added descriptive undo labels to all 48 previously-unlabeled `updateProject` calls (factions, pressure hotspots, build catalog, progression trees, assets, dialogues, presets).
- **Phase 24 — Canvas Performance:** O(n²) → O(1) zone lookups in hit-testing, connection-lines, and Canvas draw via `Map<string, Zone>`.
- **Phase 25 — Accessibility:** Modal focus traps (`role="dialog"`, `aria-modal`, Escape-to-close, Tab cycling). ARIA labels on all icon-only buttons. Canvas `role="img"` + `tabIndex`. Screen-reader dirty indicator.
- **Phase 26 — Keyboard Canvas Operations:** Wired 6 tool-switching hotkeys (V/Z/C/E/L/S) that ToolPalette displayed but never connected. Added keyboard accessibility (`tabIndex`, `role="button"`, Enter/Space handlers) to all 8 clickable row types in ObjectListPanel.

**@world-forge/export-unreal:**
- **Phase 14:** Added `errors: ValidationError[]` to `UnrealImportError` (was `errors: string[]`).

**@world-forge/schema:**
- **Phase 14:** Exposed `SCHEMA_VERSION` on `ValidationResult` and `ReviewSnapshot`.

### Fixed — Phase 13 Public API Contract Audit

**All packages:**
- Added `"exports"` map to all 5 public packages. Consumers can no longer deep-import `@world-forge/*/dist/internal-module.js`. Only the barrel `"."` entry point is public.

**@world-forge/export-ai-rpg:**
- Exported 4 missing converters: `convertDialogues`, `convertPlayerTemplate`, `convertBuildCatalog`, `convertProgressionTrees` (Godot/Unreal already exposed all theirs).
- Exported 2 missing types: `ExportedPlayerTemplate`, `ExportedBuildCatalog` (referenced by `ContentPack` but previously un-nameable by consumers).
- Added `fidelity: FidelityReport` to `ExportResult` — now aligned with Unreal and Godot result envelopes.
- Wired `fidelityEntries` through `convertEntities` (previously passed `undefined`).

**@world-forge/export-unreal:**
- Documented Node-only APIs (`signMeta`, `summarizePack`, `diffPacks`) vs browser-safe APIs in barrel JSDoc.

**@world-forge/schema:**
- Exposed `./package.json` subpath export for version introspection consumers.

### Noted — Known API Drift (non-breaking, documented)

| Surface | AI RPG | Unreal | Godot |
|---------|--------|--------|-------|
| ExportError.errors | `ValidationError[]` | `ValidationError[]` | `ValidationError[]` |
| ImportError shape | `{ message: string }` | `{ errors: string[] }` | N/A (no import) |
| ExportResult.fidelity | ✓ (added) | ✓ | ✓ |
| Node-only exports | CLI only | signing + summary + diff | none |

The `ImportError` shape divergence is pre-existing (AI RPG returns a single `message`, Unreal returns `errors: string[]`). Not fixing now — would be a breaking change. Both discriminate on `success: false`.

### Verified — Phase 12 Packaging Dry Run

All 6 packages (`schema`, `export-ai-rpg`, `export-unreal`, `export-godot`, `renderer-2d`, `editor`) verified from tarball in an isolated project:

- **API smoke (17/17):** `validateProject`, `advisoryValidation`, `buildReviewSnapshot`, `scanDependencies`, `exportToEngine`, `importProject`, `exportToUnreal`, `pixelsToUnrealCm`, `exportToGodot`, format constants — all pass from tarball install.
- **CLI smoke:** `world-forge-export --dry-run` and `world-forge-export-unreal --validate-only` both exit 0 with correct output.
- **No missing dist files, no broken exports map, no tarball-only failures.**

## [4.4.0] - 2026-04-23

Star-Freight-driven release. Full 10-phase dogfood swarm: Stage A bug/security pass, Stage B proactive audit, Stage C humanization amend, then a focused feature pass on the Unreal export lane to get the UnrealContentPack contract ready for the `star-freight-ue5` project's future loader plugin.

### Added — Unreal export feature pass

**@world-forge/export-unreal:**
- **Schema versioning + migration framework** (UE-FT-008) — `UNREAL_PACK_FORMAT_VERSION` bumped 1.0.0 → 1.1.0. New `migratePack(meta, targetVersion)` walks a chain of pure migration steps from the pack's recorded FormatVersion to the current version. `importFromUnreal` now migrates-then-dispatches: unknown majors → hard error naming the version; older minors → run through `migratePack`; newer minors → forward-compat warning surfaced via fidelity. Rules in README: major = breaking semantics, minor = additive optional field, patch = docs.
- **Pack signing / integrity hash** (UE-FT-007) — optional `Signature` field on `pack.Meta`: `{ algorithm: 'sha256', value, signedFields: string[] }`. `composeSignedMeta` runs last in `buildMeta` so the hash covers every other built field. FormatVersion is signed to block downgrade attacks. `verifyPackSignature(meta)` exported for loader / CI use; import does NOT auto-verify (opt-in). CLI: `--sign`. No external deps (node `crypto` only).
- **CLI `--summary` and `--diff <prev> <new> [--detailed]`** (UE-FT-005) — `summarizePack` prints zone / entity / landmark / asset counts, FormatVersion, signature status, pack size. `diffPacks` uses sorted-key canonical stringify; reports added / removed / changed per object kind plus FormatVersion delta and Signature state change. `--detailed` lists changed ids.

### Fixed — health pass (Stages A + B + C)

**Schema (@world-forge/schema):**
- SCH-A-001/002 — `VALID_ASSET_KINDS` / `VALID_CONNECTION_KINDS` now derive from a `Record<Kind, true>` lookup (enum drift trap closed, compile-time enforced).
- SCH-A-003 — regression tests guarding 2.5D parallax + skyline asset refs (recurring v4.3.0 orphan-check lesson).
- SCH-A-004 — advisory type coercion on non-string metadata now raises `ValidationError`.
- SCH-B-001 — `SCHEMA_VERSION` exported; `ValidationResult` + `ReviewSnapshot` carry it.
- SCH-B-002 — dialogue reachability emits structured "Unreachable dialogue" errors with ids + fix hint.
- `MODE_LABELS` typed `Record<AuthoringMode, string>` — compile-time exhaustiveness.
- `CanonAdapterError` structured class with gameSlug / kitId context.

**Unreal export (@world-forge/export-unreal):**
- UE-A-001 — unsafe `pack.Meta` cast replaced with `readOptionalPositiveNumber` type guard.
- UE-A-002 — FormatVersion pinned to exported constant via test.
- UE-A-003 — CLI help advertises the pack format version; tests shape-check `pack.json`.
- UE-B-001 — `Promise.allSettled` for zone / district writes with aggregated per-file stderr + non-zero exit on write failure.
- UE-B-002 — progress status lines to stderr so long exports don't look hung.
- UE-B-003 — `UnrealDroppedEntity[]` + `Incomplete` flag on manifest; CLI lists dropped actors with zone id (silent-failure closed).

**AI RPG export + renderer (@world-forge/export-ai-rpg, @world-forge/renderer-2d):**
- AIR-B-002 / AIR-B-003 / AIR-B-009 — validate `exit.targetZoneId`, `factionId`, `spawnPointId`; tagged `UNKNOWN` with named warning.
- AIR-B-007 — drop-tracking in `exportToEngine` with multi-entity / zone summary.
- R2D-A-001 — `zoomLevel` getter guards destroyed state (lifecycle contract).
- R2D-B-002 / R2D-B-003 — `EntityRenderer` + `TileLayerRenderer` aggregate missing-ref warnings (dedup, not flood).

**Editor (@world-forge/editor):**
- ED-B-001 — transactional autosave; human-readable "Local storage is full" on quota failure.
- ED-B-002 — orphaned-encounter repair UI: red "Orphaned encounters" group in `ObjectListPanel` with zone-reassign dropdown and delete, both undoable.
- ED-B-003 — connection line dangling-ref one-time warnings naming missing zones.

**CI / docs / site:**
- INF-A-001 — `pages.yml` setup-node npm cache (cache hits on Pages deploy).
- INF-B-001 — root `package.json` drives README version block (via `scripts/sync-version.mjs` + `prebuild` hook) AND site hero (build-time import). No more manual version bumps across repo at release time.
- INF-B-006 — `timeout-minutes: 20` on all four CI jobs.
- INF-B-009 — `pages.yml` post-deploy curl verifies deploy returned 200 with 5-retry backoff.

### Investigated and reverted

- **ED-A-001** — an initial CRITICAL finding claiming an operator-precedence bug in entity hit-test defaults was investigated and reverted as a false positive. `(ep.gridX ?? zone.gridX + 2)` is intentional: `+2` is a fallback default when `ep.gridX` is undefined, not a universal offset. Landmarks and spawn points use pure absolute `gridX` (no `+2`); entities are the only placement type with optional `gridX`, hence the fallback shape. The would-be "fix" would have visually shifted every explicitly-placed entity by 2 tiles.

### Stats

- **Tests:** 1959 → 2067 (+108).
- **Test files:** 98 → 103.
- **Findings closed:** 9 Stage A CRIT+HIGH, 8 Stage B HIGH, 22 Stage B MED + LOW.
- **Features shipped:** 3 (UE-FT-005, UE-FT-007, UE-FT-008).

### Deferred to v4.5+

INF-B-002 (UE5 handbook page — rolled into v4.4.0 Full Treatment), INF-B-003 (dogfood stdout artifact), INF-B-005 (Node-version matrix on site-build), INF-B-007 (snapshot-diff regression tests), ED-B-005 (CanonAdapter error boundary), ED-B-004 / ED-B-006 / ED-B-007 / ED-B-008 (elevation defaults, hidden-object persistence, tab overflow, autosave startup warning), GO-B-001 (export-godot stub coordinate transform signature).

## [4.3.0] - 2026-04-22

### Added — Feature Pass (2.5D-focused wave)

Dogfood-swarm release. The 2.5D surface shipped end-to-end: schema foundations → editor authoring UI → renderer visualization → UE5 export. Approved scope: 15 features across all 5 packages. Deferred: Quest system, full UE5 loader plugin, Godot exporter.

**Schema (@world-forge/schema):**
- **LootTable** schema — weighted drop pools with `rolls`, per-entry `weight`, optional `quantity` range, `condition`, `rarity`. `ItemPlacement.lootTableId` references a table instead of / in addition to the single-item placement. (SCH-FT-001)
- **SpawnCondition grammar** — `parseSpawnCondition` + `validateSpawnCondition` support `always`, `never`, `random:<p>`, `time:<period>`, `quest:<id>:<stage>`, `faction:<id>:<op><value>`, `level:<op><value>`. Every `EntityPlacement.spawnCondition` now structurally validated. (SCH-FT-003)
- **TransitionEntity** — first-class type for elevators, warps, transporters, cargo lifts, stairwells. `WorldProject.transitions` array. Validated for id uniqueness, valid zone refs, finite duration. (SCH-FT-004)
- **Zone physics overrides** — optional `gravityOverride`, `gravityDirection`, `physicsMode` for platformer / zero-g / aquatic zones. Advisory flags space-mode station zones missing `physicsMode`. (SCH-FT-006)
- **Zone sky + lighting metadata** — optional `skyAtmosphereRef`, `directionalLightYaw`/`Pitch`, `skyLightIntensity`, `timeOfDay` for UE5 Sky Atmosphere / DirectionalLight hints. (UE-FT-002 schema half)
- **Zone collision channel** — optional `collisionType: 'walkable' | 'water' | 'hazard' | 'void' | 'custom'`. (UE-FT-003 schema half)
- +38 new schema tests (235 → 273).

**Editor (@world-forge/editor):**
- **Zone 2.5D editor UI** — the promised full edit form replaces the Stage C read-only preview. Elevation slider + input, elevation range floor/ceiling pair with live validation, parallax layer list editor with asset picker and compact visual preview stack, skyline asset picker. (ED-FT-001)
- **Canvas elevation badge + layer toggle** — zones with elevation data show an inline `+Xm` / `floor→ceiling` badge. New "Show Elevation" layer toggle, persisted to localStorage. (ED-FT-003)
- **Parallax layer preview** — compact stacked tiles below the layer list, depth-sorted, click-to-focus on a row. (ED-FT-004)
- **Multi-zone elevation batch** — "Set elevation for N zone(s)" toolbar action + `set-elevation` Speed Panel action. One atomic undo entry per batch. (ED-FT-005)
- +31 new editor tests.

**Renderer (@world-forge/renderer-2d):**
- **2.5D visualization** on `ZoneOverlayRenderer` — drop shadow (clamped at 8px for +10m) for elevated zones, dark tint overlay for negative elevation, dashed outline when `elevationRange.floor !== ceiling`. New `setShowElevation(enabled)` API. (INF-FT-002)
- **DiagnosticsOverlay** — PixiJS overlay consuming the `getDiagnostics()` API shipped in Stage C. Renders `className`, `childCount`, `destroyed` per renderer. Editor exposes a "Show renderer diagnostics" toggle next to Perf Stats. (INF-FT-003)
- +13 new renderer tests.

**Unreal export (@world-forge/export-unreal):**
- **Sky / lighting metadata output** — `SkyAtmosphereAssetId`, `DirectionalLightYaw`/`Pitch`, `SkyLightIntensity`, `TimeOfDayKey` on `UnrealZoneDataAsset`. Per-zone `lossless`/`lighting` fidelity entries. (UE-FT-002)
- **Collision channel output** — `CollisionChannel` on `UnrealZoneDataAsset` from `zone.collisionType`, with `approximated` inference (`'hazard'`) when hazards are present but no channel is authored. (UE-FT-003)
- **Parallax actor spawn manifest** — new `actors/parallax-manifest.json` output; one `UnrealParallaxActor` per layer per zone with `SuggestedScale`, `ParentZoneOriginCm`. (UE-FT-004)
- **Gravity + physicsMode passthrough** — `GravityCmPerSec2`, `GravityDirection`, `PhysicsMode` on `UnrealZoneDataAsset`.
- **TransitionEntity passthrough** — `UnrealContentPack.Transitions` array; CLI writes `actors/transitions.json`.
- New `FidelityDomain` values: `lighting`, `collision`, `physics`, `transitions`.
- +11 new tests.

**AI RPG Engine export (@world-forge/export-ai-rpg):**
- **Export profiles** — `exportToEngine(project, { profile: 'debug' | 'release' })` + CLI `--profile`. Release = today's minimal output. Debug = adds a top-level `_debug` block (timestamp, schemaVersion, sourceProjectId, fidelityVerbose). Both profiles deterministic. (AIR-FT-001)
- **Dry-run + schema-version CLI** — `--dry-run` validates and reports sizes without writing files (mutually exclusive with `--out`); `ContentPack.schemaVersion` now emitted by default (opt out via `--no-emit-schema-version`). (AIR-FT-005)
- +18 new tests.

### Deferred to v4.4+

- **UE5 reference loader plugin (UE-FT-001)** — will ship with the Star Freight UE5 project (`F:/AI/star-freight-ue5/`), not inside world-forge. The export-unreal README documents the expected contract; Star Freight devs build the loader alongside the game.
- **Godot 4 exporter (INF-FT-001)** — stub package stays inert. Ships when Fractured Road needs it.
- **Quest system (SCH-FT-002)**, **Canon adapter v1 (SCH-FT-007)**, **Faction relationships (SCH-FT-005)** — content-authoring primitives deferred until dogfooding a real game surfaces the concrete requirements.

### Health Pass summary (closed before this release)

- Stage A: 56 findings (2 CRITICAL + 11 HIGH in Wave 1 `5137710`, 42 MED+LOW in Wave 2 `2baaa5d`).
- Stage B (proactive) + Stage C (humanization): 54 findings in a single amend pass (`be679c6`).
- 110 health-pass items closed before features shipped.

### Verification

- Tests: 1692 (v4.2.0) → 1959 (v4.3.0), +267 new tests.
- Shipcheck: 100% pass, all hard gates green.

### Notes

- **Translations (pending):** translated READMEs drift from 2026-03-10; user regenerates via polyglot-mcp. Will land with v4.3.0 publish.

## [4.2.0] - 2026-04-22

### Added — Unreal Engine 5 alignment wave

- **`@world-forge/export-unreal` (new)** — peer export lane targeting UE5 2.5D games. Emits an `UnrealContentPack` (pack manifest, per-zone / per-district Primary Data Asset JSON, actor spawn manifest grouped by zone, level-streaming hints, World Partition cell hints, fidelity report). Ships a `world-forge-export-unreal` CLI with `--out`, `--tile-size-cm`, `--validate-only`, `--verbose` flags.
- **2.5D schema additions on `Zone`** — optional `elevation` (metres), `elevationRange` (multi-level), `parallaxLayers` (depth-ordered backdrop layers), and `skylineRef`. Backward-compatible with v4.1.x projects.
- **Two new validation checks** — `elevationRange.floor < ceiling` and unique parallax-layer `depth` + `id` per zone.
- **Two new advisories** — suggest authoring elevation when mode is `space` or `wilderness`.
- **`CanonAdapter` interface stub** — reserved contract for future read-only binding to canon trees (style-dataset-lab, game design directories, Motif scene lists). No implementation in this release.
- **`@world-forge/export-godot` (stub)** — reserved workspace slot for the planned Godot 4 export lane. Not yet implemented.
- **Editor — Export modal** — new **Export Unreal Engine 5** button next to the existing **Export JSON** button.
- **Coordinate transform** — pure functions `pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`. Default world scale: 1 tile = 100 cm (1 m). Y-down (World Forge) → Z-up (Unreal) with Y flipped.

### Changed

- Root `package.json` description now names all three engine targets (ai-rpg-engine, UE5, Godot).
- `ExportModal` title changed from "Export to AI RPG Engine" to "Export" — the modal now hosts multiple engine targets.
- Workspace version consistency test now covers `@world-forge/export-unreal`.

### Test coverage

- 22 new tests across `export-unreal` (coordinate-transform numeric anchors, export + round-trip import, parity contract against the WorldProject canonical field list).
- 10 new schema tests covering `elevationRange`, parallax uniqueness, and mode-specific elevation advisories.

## [4.1.0] - 2026-03-31

### Added

- **Auto-save** — 30-second throttled auto-save with 3-version recovery history (localStorage)
- **Undo labels** — undo/redo stack entries now carry descriptive action labels with count badges
- **Copy/paste** — Ctrl+C / Ctrl+V with full ID remapping and configurable offset
- **Per-object visibility** — hide/show individual objects, persisted in localStorage
- **Context menu** — right-click for 7 context-sensitive actions on canvas
- **Connection preview** — dashed cyan line during connection tool placement
- **Minimap** — 200×150 overview overlay with click-to-jump navigation
- **Viewport culling** — only renders objects within visible bounds (64px margin)
- **Performance stats** — toggle object count, render time, and zoom overlay
- **Theme toggle** — dark/light mode switch persisted in localStorage
- **Unsaved changes guard** — beforeunload warning prevents accidental navigation
- **Layout templates** — 6 prebuilt zone arrangements (3 dungeon + 3 district)
- **Dialogue templates** — 5 conversation starters (greeting, quest-giver, merchant, warning, farewell)
- **Zone merge** — merge multiple zones into one with full reassignment of connections, entities, items
- **Batch entity placement** — grid, random, and circle placement patterns
- **Fuzzy search** — character-order matching with scoring (consecutive, word-start, shorter-text bonuses)
- **Search history** — recent searches persisted in localStorage
- **Project metadata editor** — author, license, category, tags fields in Review panel
- **Review statistics** — role distribution, connection kinds, encounter types, zones per district
- **Role filter pills** — entity list filterable by role with counts
- **Import fidelity repair suggestions** — actionable fix recommendations in ImportSummaryPanel
- **Export versioning tips** — multi-user footnote and version guidance in ExportModal
- **Progression cross-links** — progression tree nodes link to associated entities
- **Checklist keyboard shortcuts** — hotkey reference section in guide panel
- **Asset drag handles** — reorderable asset entries in AssetPanel
- **Validation toast** — green auto-dismiss toast on successful validation
- **Zone auto-naming** — mode-aware default names (e.g., "Chamber 3" for dungeon, "Sector 3" for space)
- **Snap distance** — `computeSnapDistance()` pure function, exported snap guide constants
- **Modal guards** — `confirmDiscard()` utility for unsaved changes confirmation
- **Schema metadata** — optional `author`, `license`, `category`, `projectTags` on WorldProject
- **Schema warningCount** — `ValidationResult` now includes `warningCount` and optional `ValidateOptions`
- **Advisory enhancements** — metadata completeness advisories, asset generic-name detection
- **Export --verbose flag** — verbose output mode for CLI export
- **Export JSDoc** — comprehensive documentation of export/import pipeline architecture

### Changed

- **Validation performance** — replaced O(n²) zone lookups with precomputed Maps and Sets
- **structuredClone** — replaced JSON.parse(JSON.stringify()) for deep cloning throughout
- **Error boundary** — localStorage availability check with try-catch, dev-mode stack traces
- **Renderer hardening** — fallback colors/shapes for missing assets, division-by-zero guards

### Fixed

- **CI workflow** — removed invalid `secrets` context from step-level if expression
- **Bundle validation** — fixed isValid logic (now checks `.valid` only, not OR with errors.length)
- **Import safety** — null guards on FileReader result, empty zone checks before spawn creation
- **Repairs** — added null guard on optional `fieldName` in computed property access
- **Chapel threshold** — fixed discriminant field (success → ok)

## [4.0.6] - 2026-03-25

### Fixed
- SHA-pin CI workflow actions (checkout, setup-node, codecov, pages actions) for supply chain security

## [4.0.5] - 2026-03-19

### Changed

- **ExportModal → ModalFrame** — migrated the last remaining modal (ExportModal) to the shared `<ModalFrame>` shell, completing the 7/7 modal migration
- **shared.tsx cleanup** — stripped 11 style-constant exports from `shared.tsx`; all style primitives now live exclusively in `styles.ts`. `shared.tsx` exports only 4 reusable components: `PanelHeader`, `ConfirmButton`, `EmptyState`, `useFocusHighlight`
- **SpeedPanel tokenization** — replaced 30+ hardcoded hex colors with CSS custom properties from `theme.css` (backgrounds, text, borders, shadows). Unique colors (gold pins, warning banners) preserved intentionally
- **SearchOverlay tokenization** — replaced 15+ hardcoded hex colors and z-index literals with CSS custom properties (`--wf-bg-overlay`, `--wf-z-overlay`, `--wf-bg-panel`, `--wf-bg-elevated`, `--wf-bg-app`, `--wf-bg-control`)
- **18 consumer file import migration** — updated import paths across `ToolPalette`, `ImportModal`, `TemplateManager`, `ValidationPanel`, `SaveTemplateModal`, `SaveKitModal`, `DistrictPanel`, `ConnectionProperties`, `EncounterProperties`, `ZoneProperties`, `AssetPanel`, `BuildCatalogPanel`, `DialoguePanel`, `ProgressionPanel`, `PlayerTemplatePanel`, and 3 others to source styles from `styles.ts` instead of `shared.tsx`
- **PLAN.md rewrite** — replaced stale implementation plan with architectural decisions summary, shipped version history (v1.0–v4.0.4), and categorized future ideas

## [4.0.3] - 2026-03-11

### Added

- **Design-system token layer** — `src/ui/theme.css` with ~85 CSS custom properties covering backgrounds, text colors, semantic colors, borders, spacing (4 px grid), border radius, shadows, typography scale, z-index layers, layout dimensions, and transitions. Imported once in `main.tsx`
- **Style primitives library** — `src/ui/styles.ts` exports ~22 reusable `CSSProperties` objects: `panelShell`, `inspectorShell`, `sectionHeader`, `toolbarRow`, `buttonBase`, `buttonPrimary`, `buttonDanger`, `buttonAccent`, `buttonGhost`, `inputBase`, `inputCompact`, `selectBase`, `labelText`, `overlayBackdrop`, `modalCard()`, `modalTitleRow`, `modalTitle`, `modalFooter`, `closeButton`, `scrollArea`, `badgePill`, `cardItem`, `hintText`
- **ModalFrame component** — `src/ui/ModalFrame.tsx` shared modal shell (backdrop + card + title row + close button) used by 6 modals
- **Design-system documentation** — `src/ui/DESIGN-SYSTEM.md` with token reference, primitive catalog, ModalFrame usage example, and contributor conventions

### Changed

- **Modal migration** — 6 of 7 modals migrated to `<ModalFrame>`: SaveTemplateModal, SaveKitModal, ImportModal, EditKitModal, ImportKitModal, TemplateManager. Dead local `btnStyle` / `closeBtnStyle` constants removed from each. ExportModal intentionally deferred (non-standard layout)
- **Control standardization** — local button/input/select/label style constants replaced with design-token equivalents across 14 files: App, ExportModal, ChecklistPanel, DependencyPanel, ReviewPanel, SelectionActionsPanel, BatchZoneActions, ConnectionProperties, EncounterProperties, ZoneProperties, DistrictPanel, AssetPanel, PresetBrowser, ToolPalette
- **Panel shell tokenization** — `shared.tsx` internals migrated to CSS custom properties (cascading to 14+ consumer files). App.tsx layout shells (toolbar, sidebars, tab bar, status bar, collapse buttons) fully tokenized. ChecklistPanel fully tokenized (headers, progress bar, step cards, hotkey table, health indicators)
- **Audit follow-up hardening** — result discriminant migration to `{ ok, fail }` pattern, ErrorBoundary for Canvas, CLI integration tests, viewport tests, import shape guards, modal extraction from App.tsx
- **CI fix** — replaced invalid `secrets.CODECOV_TOKEN != ''` in step-level `if` with `continue-on-error: true`

## [4.0.2] - 2026-03-10

### Added

- **Multilingual READMEs** — all package READMEs translated into 7 languages (Spanish, French, Hindi, Italian, Japanese, Portuguese-BR, Chinese) via polyglot-mcp

## [4.0.1] - 2026-03-09

### Changed

- **README reformat** — broke wall-of-text package descriptions into categorized sections (workspace tabs table, canvas/editing bullets, navigation/shortcuts, import/export); grouped 36 flat authoring surface bullets into 5 categories (world structure, content, character systems, assets, workflow)
- **Modal consistency** — SaveKitModal and SaveTemplateModal now use shared `MODAL_OVERLAY`, `MODAL_CARD`, `labelStyle`, and `inputStyle` (were duplicating locally)
- **Color consistency** — eliminated all remaining `#1f6feb` instances: ToolPalette active tool, ExportModal bundle button, TemplateManager badge borders, ImportModal mode badge border — all now use `ACTIVE_TAB_BG` (`#58a6ff`)

## [4.0.0] - 2026-03-09

### Added

- **Shared component library** — `PanelHeader`, `ConfirmButton`, `deleteBtnStyle`, `MODAL_OVERLAY`, `MODAL_CARD`, `ACTIVE_TAB_BG` in shared.tsx standardize all panels and modals
- **Kit guide hints** — all 7 built-in starter kits now have mode-specific guide step labels (zone/spawn/district/player/npc) for contextual first-run guidance
- **Samples mode filter** — mode filter pills in the Samples tab let you browse sample worlds by authoring mode
- **Genre→mode auto-default** — selecting a genre template in the wizard automatically sets the matching authoring mode
- **Landing page refresh** — 9 feature cards (was 7), 16 surface table rows (was 12), updated handbook and README
- ~16 new tests (1243 total across 55 test files)

### Changed

- **Button verb normalization** — all "New" buttons changed to "Add" for consistency
- **Panel headers** — 6 property/utility panels now use shared `PanelHeader` component
- **Modal sizing** — all 5 modals use `MODAL_CARD` with consistent 85vh maxHeight
- **Active tab color** — BuildCatalog/ToolPalette corrected from `#1f6feb` to `#58a6ff`
- **Delete confirmation** — district delete now uses two-click `ConfirmButton` pattern
- **Empty states** — ObjectListPanel uses shared `EmptyState` component
- **Advisory border** — ValidationPanel advisory border-left uses canonical `ACTIVE_TAB_BG`
- **Delete buttons** — property panels (Zone, Connection, Encounter) use shared `deleteBtnStyle`

## [3.9.0] - 2026-03-09

### Added

- **Review snapshot model** — `buildReviewSnapshot(project)` in `@world-forge/schema` aggregates validation, advisory, and dependency data into a single `ReviewSnapshot` with health classification (`ready` / `healthy` / `degraded` / `blocked`), content counts, system completeness, region summaries (per-district entity roles, metrics, encounters, items), encounter summary (by type, boss count, avg probability), connection summary (by kind, conditional/one-way/bidirectional counts), validation summary (errors by domain, first 5), advisory summary, and dependency health
- **Review panel** — new "Review" right-side tab with color-coded health banner, project overview, content counts grid, system completeness checks, region cards with metrics bars and entity role pills, encounter/connection summaries, dependency and validation summaries with cross-tab navigation links, provenance section, and unassigned zones callout
- **Summary export** — "Export Summary" (Markdown) and "Export JSON" buttons in the Review panel generate shareable project summaries as downloadable `.md` or `.json` files with all review sections, provenance, and timestamps
- **Search integration** — Ctrl+K search indexes "Project Review" and "Export Summary" results; selecting either navigates to the Review tab
- **Speed Panel integration** — `open-review` and `export-summary` global actions in the command palette
- **Guide integration** — ChecklistPanel includes a "Review project" step linking to the Review tab
- ~68 new tests (1227 total across 54 test files)

### Changed

- `RightTab` type extended with `'review'`
- `SearchResult.type` union extended with `'review'`
- `SPEED_PANEL_ACTIONS` extended with 2 macroSafe global actions (`open-review`, `export-summary`)

## [3.8.0] - 2026-03-09

### Added

- **Dependency scanner** — `scanDependencies(project)` in `@world-forge/schema` walks the full reference graph and classifies every edge as `ok`, `broken`, `mismatched`, `orphaned`, or `informational`. Covers zone asset refs (backgroundId, tilesetId), entity asset refs (portraitId, spriteId), item asset refs (iconId), landmark asset refs (iconId), asset→pack refs (packId), zone refs (connections, districts, spawns, encounters), dialogue refs, orphan asset detection, and orphan pack detection
- **Repair actions** — `repairsForEdge()` and `batchRepair()` in `packages/editor/src/repairs.ts` generate pure `(WorldProject) => WorldProject` repair functions for broken/mismatched/orphaned edges. Seven repair kinds: clear broken ref, relink to same-kind asset, remove orphan asset, remove orphan pack, clear pack ref, clear broken zone ref, clear broken dialogue ref. All repairs produce atomic undo steps
- **Dependency Manager panel** — new "Deps" right-side tab with summary bar, domain-grouped issue listing, inline repair buttons, "Relink" picker for same-kind assets, batch "Clear all broken refs" and "Remove all orphans" buttons, click-to-navigate from source labels, and badge count in the tab strip
- **Search integration** — Ctrl+K search indexes non-ok dependency edges so broken refs are discoverable by message text. Selecting a dependency result navigates to the Deps tab
- **Guide integration** — ChecklistPanel shows dependency health step: amber warning for broken/mismatched refs with link to Deps tab, info note for orphans, green check when all resolved
- **Import flow integration** — import preview shows dependency health summary for both project-bundle and world-project formats. If imported project has broken refs, auto-switches to Deps tab after import
- **Export modal integration** — bundle export section shows amber warning when project has broken references with link to Deps tab for repair before exporting. `dependencyHealth` (broken/mismatched/orphaned counts) embedded in ProjectBundle dependencies
- **Validation cross-link** — ValidationPanel shows "Open Deps" link on asset reference errors, linking directly to the Dependency Manager for repair
- ~77 new tests (1159 total across 50 test files)

### Changed

- `ProjectBundleDependencies` type extended with optional `dependencyHealth` field
- `serializeProject()` now computes and includes dependency health from `scanDependencies`
- `RightTab` type extended with `'deps'`
- `Domain` type in validation-helpers extended with `'deps'`
- `SearchResult.type` union extended with `'dependency'`

## [3.7.0] - 2026-03-09

### Added

- **Project bundle export** — export any project as a portable `.wfproject.json` file via the new "Export Project Bundle" button in the Export modal. The bundle wraps a deep-cloned `WorldProject` with `bundleVersion: 1`, `exportedAt` timestamp, content summary counts, and dependency metadata (active kit provenance + asset pack IDs). No validation gate — work-in-progress projects can be exported
- **Project bundle import** — `.wfproject.json` files are auto-detected as the fourth import format (`project-bundle`) alongside WorldProject, ExportResult, and ContentPack. The Import modal shows bundle metadata (name, mode, genre, exported date), content summary, kit provenance, asset pack listing, and validation warnings. Unsaved-changes guard warns before overwriting dirty projects
- **Project bundle format** — `ProjectBundle` interface in `packages/editor/src/projects/bundle.ts` with `serializeProject()`, `parseProjectBundle()`, `prepareProjectImport()`, `extractDependencies()`, and `projectFilename()` functions. Follows the same serialize/parse/prepare pipeline as kit bundles
- **Provenance tracking** — `projectBundleSource` field in editor store tracks whether the current project was imported from a bundle. Provenance indicator appears in the Guide checklist and Export modal. Cleared on `resetChecklist`
- **Format detection update** — `detectImportFormat()` now checks for `bundleVersion` + `project` fields before the WorldProject heuristic, preventing false-positive detection of bundles as raw WorldProject
- 107 new tests (1082 total across 47 test files)

### Changed

- Export modal shows "ProjectBundle" in the "Changes Since Import" format label when applicable
- Import modal file picker accepts `.wfproject.json` in addition to `.json`
- `ImportFormat` type in `@world-forge/export-ai-rpg` extended with `'project-bundle'`

## [3.6.0] - 2026-03-09

### Added

- **Kit export** — every starter kit (built-in and custom) can be exported as a portable `.wfkit.json` bundle file via the new Export button on kit cards. The bundle format (`KitBundle`) strips runtime fields (id, builtIn, createdAt, updatedAt, source), adds `bundleVersion: 1` and `exportedAt` timestamp, and deep-clones the project for clean serialization
- **Kit import** — new "Import Kit" button in the Starter Kits tab opens a file picker modal that accepts `.wfkit.json` or `.json` files. The import pipeline validates the bundle format, checks required fields (bundleVersion, name, modes, project), runs full kit validation, and shows a preview with name, mode badges, content counts, and any warnings/errors before importing
- **Kit collision handling** — when importing a kit whose name matches an existing kit (case-insensitive), the modal offers three strategies: "Import as Copy" (appends "(imported)" suffix), "Replace Existing" (custom kits only, preserves createdAt), or "Cancel". Built-in kits can never be replaced
- **Kit provenance tracking** — `source?: 'local' | 'imported'` field on `StarterKit`. Saved kits default to `'local'`, imported kits are tagged `'imported'`. Provenance badges appear on kit cards: blue "imported" badge, gray "custom" badge. Search overlay shows three-way status (built-in/imported/custom). ChecklistPanel displays "Using imported kit: {name}" when applicable
- **Bundle serialization** — `serializeKit()`, `parseKitBundle()`, `prepareKitImport()`, `kitFilename()` functions in new `kits/bundle.ts` module. Full validation pipeline: parse JSON → validate bundle structure → validate as kit → return ready-to-import shape with combined parse warnings and validation warnings/errors
- **Kit store `importKit` method** — creates a new kit with generated ID, or replaces an existing custom kit in-place when `replaceId` is provided (preserves original createdAt). Deep-clones project, sets timestamps, persists to localStorage
- **`duplicateKit` source preservation** — duplicating an imported kit preserves `source: 'imported'`; duplicating a built-in kit gets `source: undefined`
- 57 new tests (975 total across 44 test files)

### Changed

- TemplateManager kit cards show provenance badges ("imported" in blue, "custom" in gray) alongside the built-in lock icon
- SearchOverlay kit detail string uses three-way status: built-in/imported/custom (was two-way: built-in/custom)
- ChecklistPanel shows imported kit name when active kit has `source === 'imported'`
- `saveKit` defaults `source` to `'local'` via `input.source ?? 'local'`
- Barrel exports in `kits/index.ts` expanded with bundle types and functions

## [3.5.0] - 2026-03-09

### Added

- **Custom starter kits** — users can create, save, edit, duplicate, and delete their own mode-native starter kits alongside the 7 built-in kits. Custom kits persist to localStorage and appear in the Starter Kits tab with full CRUD controls
- **StarterKit type** — new `StarterKit` interface with multi-mode support (`modes[]`), preset refs (region + encounter IDs), guide hints (checklist label/description overrides), tags, built-in flag, and timestamps
- **Kit store** (`kits/kit-store.ts`) — Zustand + localStorage CRUD store following the preset-store pattern. Built-in protection prevents editing/deleting shipped kits
- **Starter Kits tab** — replaces "Mode Starters" tab in Template Manager. Shows built-in kits with lock icon + custom kits with Edit/Delete. Mode filter pills, name input, content counts, preset ref counts, tag badges
- **Save as Kit** — new button in top bar captures current project as a reusable starter kit with name, description, icon, mode checkboxes, and comma-separated tags
- **Edit Kit modal** — edit custom kit metadata, toggle preset refs from built-in presets, and set per-step guide hint overrides (label + description for district/zone/spawn/player/npc steps)
- **Kit search** — `'starter-kit'` type added to Ctrl+K search overlay with orange "Kit" badge; indexes all kits with built-in/custom status and mode annotations
- **Kit guide integration** — `activeKitId` in editor store; ChecklistPanel reads kit `guideHints` first, then ModeProfile `guideOverrides`, then defaults. `resetChecklist()` clears active kit
- **Kit validation** — `validateKit()` returns `{ valid, errors[], warnings[] }`. Errors: empty name, empty/invalid modes, broken project. Warnings: preset ref IDs not found in existing presets
- **`createProjectFromKit()`** — pure helper for deep-cloning a kit project with new ID and optional name override
- **`filterKitsByMode()`** — pure mode filter for kits, same pattern as `filterPresetsByMode()`
- **BUILTIN_KITS wraps MODE_STARTERS** — 7 built-in kits with curated preset refs per mode; `MODE_STARTERS` derived from `BUILTIN_KITS` for backward compat (zero test breakage)
- 103 new tests (918 total across 40 test files)

### Changed

- Template Manager "Mode Starters" tab renamed to "Starter Kits" and now shows built-in + custom kits
- `MODE_STARTERS` derived from `BUILTIN_KITS` via `.map()` instead of individual imports (backward compatible)
- `editor-store.ts` extended with `activeKitId` + `setActiveKitId()`; `resetChecklist()` clears it
- `SearchOverlay` type union extended with `'starter-kit'`
- `ChecklistPanel` guide hint cascade: kit → ModeProfile → defaults

## [3.4.0] - 2026-03-09

### Added

- **Mode starter templates** — 7 hand-built starter projects (one per authoring mode) with 4 zones, 4 connections, entities, dialogues, encounters, items, player template, build catalog, and progression tree. Each starter is a fully playable world that demonstrates mode-native content: Forgotten Vault (dungeon), Market Quarter (district), Contested Frontier (world), Corsair Strait (ocean), Relay Station (space), Clockwork Manor (interior), Wolf Ridge (wilderness)
- **Mode Starters wizard tab** — new "Mode Starters" tab in the Template Manager showing all 7 starters with icon, description, mode tip, and content counts; click "Start Project" to create a named project from any starter
- **`ModeStarter` interface** — `{ id, name, description, icon, mode, project }` with `createProjectFromModeStarter()` factory (deep-clone, unique ID, custom name)
- **Upgraded sample worlds** — 6 minimal 2-zone samples replaced with intermediate 3-4 zone samples including interactables, entities, dialogues, encounters, player templates, build catalogs, progression trees, items, faction presences, and pressure hotspots: Smuggler's Cove (ocean), Mining Outpost (space), Thornwood Path (wilderness), Dockside Market (district), Iron Steppe (world), Keeper's Lodge (interior)
- **7 mode-specific encounter presets** — Dungeon Ambush, Street Brawl, Caravan Raid, Pirate Attack, Boarding Action, Haunted Room, Beast Hunt — each tagged with its authoring mode for filtered browsing (10 total encounter presets: 3 universal + 7 mode-specific)
- **`modeTip` on ModeProfile** — short guidance string per mode displayed in the Getting Started checklist (e.g. "Design rooms and corridors, then connect them with doors and passages.")
- **Expanded guide overrides** — all 7 modes now provide custom labels and descriptions for spawn, player, and npc checklist steps (e.g. dungeon: "Place an entry point" / "Create an adventurer" / "Add a speaking creature")
- **Mode description in wizard** — Genres tab shows the current mode's description below the Scale selector
- 131 new tests (815 total across 34 test files)

### Changed

- `ModeProfile` interface extended with `modeTip: string`
- `guideOverrides` expanded from 2 keys (district, zone) to 5 keys (district, zone, spawn, player, npc) across all 7 modes
- ChecklistPanel displays `modeTip` with mode icon and uses expanded overrides for player/npc steps
- Template Manager gains 4th tab ("Mode Starters") and mode description in Genres tab
- Sample worlds upgraded from `complexity: 'minimal'` to `complexity: 'intermediate'` with full content
- Encounter preset count: 3 → 10 (3 universal + 7 mode-specific)

## [3.3.0] - 2026-03-09

### Added

- **Mode-aware object defaults** — creating objects now uses mode-appropriate defaults: dungeon connections default to `door`, ocean to `channel`, space to `docking`, wilderness to `trail`; dungeon entities default to `enemy` role, district/world to `npc`; encounters default to mode-relevant types (dungeon→`patrol`, ocean→`pirate`, space→`pirate`); zones use mode-specific name patterns (`Chamber 1`, `Waters 1`, `Sector 1`, etc.)
- **ModeProfile extended** — 3 new fields: `encounterTypes` (mode-relevant encounter type suggestions), `defaultEntityRole` (role applied when placing entities), `zoneNamePattern` (name prefix for new zones)
- **`getDefaultConnectionKind(mode)`** — pure helper returning `connectionKinds[0]` from the mode profile
- **Connection kind visual styles** — 5 missing entries added to `CONNECTION_KIND_STYLES` for channel (ocean blue), route (ocean blue dashed), docking (purple dashed), warp (purple double-dash), trail (green dashed)
- **Mode-ordered connection dropdown** — ConnectionProperties now shows all 12 connection kinds with mode-relevant kinds first and remaining kinds in an "Other" section
- **Encounter type suggestions** — EncounterProperties gains a datalist populated from `getModeProfile(project.mode).encounterTypes`
- **Suggested zone tags** — ZoneProperties shows clickable tag chips from the mode profile's `suggestedZoneTags`
- **Mode-aware empty states** — ObjectListPanel shows mode-specific empty state messaging (e.g. "add your first chamber" in dungeon, "add your first sector" in space)
- **Speed Panel mode suggestions** — new MODE section between MACROS and CONTEXTUAL showing mode-relevant quick actions: Add Secret Connection (dungeon/interior), Add Channel (ocean), Add Warp Route (space), Add Trail (wilderness)
- **`modeSuggested` field** on `SpeedPanelAction` — actions with matching `modeSuggested` modes appear in the MODE section when that mode is active
- **`getOrderedKinds(mode)`** — pure helper for generating mode-ordered connection kind lists
- **`emptyStateMessage(mode)`** — pure helper for mode-aware empty state text
- 56 new tests (684 total across 33 test files)

### Fixed

- **ConnectionProperties missing 5 kinds** — dropdown now shows all 12 connection kinds (was missing channel, route, docking, warp, trail)
- **Connection kind styles missing** — 5 v3.2 connection kinds (channel, route, docking, warp, trail) now have distinct visual styles on the canvas instead of falling back to passage gray

### Changed

- `ModeProfile` interface extended with `encounterTypes`, `defaultEntityRole`, `zoneNamePattern`
- `filterActions()` accepts optional 8th `mode` parameter and returns 6-section `FilteredActions` (added `modeSuggested`)
- Speed Panel section layout: PINNED → GROUPS → RECENT → MACROS → **MODE** → CONTEXTUAL (was 5 sections, now 6)
- Canvas zone creation uses `zoneNamePattern` from mode profile instead of hardcoded "Zone"
- Canvas connection creation uses `getDefaultConnectionKind()` instead of implicit passage
- Canvas entity creation uses mode profile's `defaultEntityRole` instead of hardcoded 'npc'
- Canvas encounter creation uses mode profile's `encounterTypes[0]` instead of hardcoded 'patrol'

## [3.2.0] - 2026-03-09

### Added

- **Authoring modes** — 7 orthogonal scale modes (dungeon, district, world, ocean, space, interior, wilderness) that govern grid defaults, connection vocabulary, validation emphasis, guide wording, and preset filtering — genre stays as flavor, mode is scale
- **Mode profiles** — static `ModeProfile` data objects per mode with label, icon, grid dimensions (tileSize), connection kinds, suggested zone tags, and guide overrides
- **5 new connection kinds** — `channel`, `route`, `docking`, `warp`, `trail` for ocean/space/wilderness modes (backward-compatible union expansion)
- **Advisory validation** — `advisoryValidation()` returns mode-specific suggestions (e.g. "dungeon: add secret connections", "ocean: add channel connections") that never block export; shown in a collapsible blue section below hard errors
- **Mode-aware project creation** — `createEmptyProject(mode?)` and `createProjectFromWizard({mode})` apply correct grid dimensions from mode profile; mode picker in Template Manager wizard
- **Preset mode compatibility** — `modes?: AuthoringMode[]` on presets; `filterPresetsByMode()` hides incompatible presets with "N hidden by mode" count; 5 new region presets (Ocean Port, Space Station Hub, Wilderness Camp, Dungeon Vault, City Slum)
- **Mode-adaptive guide** — ChecklistPanel applies `guideOverrides` per mode (e.g. dungeon→"Add a chamber", ocean→"Add a sea zone", space→"Add a sector")
- **UI mode indicators** — mode badge in top bar next to project name, "Mode: icon label" in status bar
- **Search mode annotations** — preset search results include mode tags in detail text; incompatible presets get dim styling
- **Import mode inference** — `inferMode()` heuristic recovers mode from connection kinds, grid area, and zone tags; mode preserved through export/import round-trip via PackMetadata tags
- **6 new mode samples** — Ocean Harbor (channel), Space Station (docking), Wilderness Trail (trail), City Market (road), World Map (road), Cabin Interior (stairs) — each with 2 zones, 1 connection, 1 district, 1 spawn
- 105 new tests (628 total)

### Changed

- `WorldProject.mode` is an optional `AuthoringMode` field — existing projects with `undefined` are treated as `'dungeon'` everywhere
- `ConnectionKind` union expanded from 7 to 12 kinds
- `VALID_CONNECTION_KINDS` set updated for the 5 new kinds
- Existing genre templates assigned `mode: 'district'`; existing samples assigned `mode` (Hello World→dungeon, Tavern→district, Chapel→dungeon)
- Existing region presets assigned `modes` arrays; encounter presets left universal
- Tab bar preset search indexes mode annotations
- Import pipeline applies `inferMode()` when mode is missing, adds fidelity entry
- Export pipeline includes `mode:` tag in PackMetadata

## [3.1.0] - 2026-03-09

### Added

- **Favorites reorder** — edit mode (pencil button) reveals up/down arrows to reorder pinned favorites; order persists in localStorage
- **Recent actions** — last 5 unique actions tracked and shown in a RECENT section; deduped, most-recent-first
- **Custom groups** — create named action groups in edit mode; collapsible sections with inline rename, delete, and action assignment
- **Lightweight macros** — create multi-step macros from macroSafe actions; sequential execution with per-step undo; abort on context mismatch with inline status feedback
- **macroSafe flag** — each action marked as safe (deterministic) or unsafe (interactive picking); only safe actions available as macro steps
- **Extracted execute module** — `speed-panel-execute.ts` with `executeAction()` and `executeMacro()` pure functions, fully testable
- **Speed Panel edit mode** — pencil toggle reveals CRUD controls for groups and macros alongside reorder arrows for pins
- **Step editor** — inline macro step list with add (dropdown filtered to macroSafe), remove, and reorder controls
- **Section layout** — Speed Panel now shows 5 sections: PINNED → GROUPS → RECENT → MACROS → CONTEXTUAL; empty sections fully hidden
- **Macro execution feedback** — red banner shows which step failed and why when a macro aborts
- 43 new tests (523 total)

### Changed

- `SpeedPanelAction` interface extended with `macroSafe: boolean`
- `filterActions()` now returns `FilteredActions` with pinned, recents, groups, macros, and contextual sections
- Speed panel store expanded: `reorderPin`, `addRecent`, group CRUD, macro CRUD, step management (all localStorage-backed)
- Editor store: `speedPanelEditMode` + `toggleSpeedPanelEditMode()`, edit mode resets on close
- Speed Panel max-height increased to 400px to accommodate additional sections

## [3.0.0] - 2026-03-09

### Added

- **Speed Panel** — double-right-click anywhere on the canvas to open a floating command palette at the cursor position
- **Context-aware actions** — Speed Panel shows different actions based on what's under the cursor: zone actions (Edit Properties, Delete, Duplicate, Assign District, Place Entity Here, Connect From Here), entity/landmark actions (Edit Properties, Delete, Duplicate), connection actions (Edit Properties, Delete, Swap Direction), or empty canvas actions (New Zone, Fit to Content)
- **Pinned favorites** — star any action to pin it to the top of the Speed Panel; pins persist in localStorage across sessions
- **Speed Panel search** — type in the search input to filter actions by name
- **Keyboard navigation** — Arrow keys, Enter to execute, Esc to dismiss the Speed Panel
- **Esc guard** — Esc closes the Speed Panel when open instead of clearing selection
- 20 new tests (480 total)

### Changed

- HotkeyContext extended with `showSpeedPanel` and `closeSpeedPanel` for Esc dispatch guard
- Editor store extended with speed panel state (`showSpeedPanel`, `speedPanelPosition`, `speedPanelContext`)

## [2.9.0] - 2026-03-09

### Added

- **Preset system** — reusable region and encounter templates with merge/overwrite application modes
- **Region presets** — 4 built-in presets (Crypt District, Market Ward, Chapel Grounds, Smuggler Dock) that configure tags, controlling faction, metrics, economy profile, faction presences, and pressure hotspots in one click
- **Encounter presets** — 3 built-in presets (Boss, Hazard, Discovery) that create encounter anchors with pre-configured type, probability, cooldown, and tags
- **Preset Browser** — new "Presets" tab in right sidebar with Region/Encounter sub-tabs, merge/overwrite mode toggle, save-from-current, apply with confirm, and duplicate support
- **Custom presets** — save any district or encounter configuration as a reusable preset; custom presets are stored in localStorage and support full CRUD
- **Built-in preset protection** — built-in presets are immutable (lock icon, cannot edit or delete); duplicate to customize
- **Centralized hotkey registry** — `hotkeys.ts` with binding registry, `matchHotkey()`, and `dispatchHotkey()` replacing inline Canvas.tsx handlers
- **New keyboard shortcuts** — Enter (open details panel for selected object), P (apply preset), Shift+P (save current as preset)
- **Hotkey reference table** — Guide tab now includes a keyboard shortcuts reference section
- **Double-click panel affordance** — double-click any object on the canvas to select it, switch to Map tab, and center viewport; works for zones, encounters, entities, landmarks, spawns, and connections
- **Preset search** — Ctrl+K indexes region and encounter presets alongside world objects; selecting a preset switches to the Presets tab
- 48 new tests (460 total)

### Changed

- Canvas.tsx keyboard handler delegated to centralized `dispatchHotkey()` (Space/pan remains local)
- SearchResult type extended with `region-preset` and `encounter-preset` types
- RightTab union extended with `presets`

## [2.8.0] - 2026-03-09

### Added

- **Encounter anchors on canvas** — red diamond markers at zone center, type-based coloring (boss=bright red, ambush=orange, patrol=muted yellow), selection ring, type label at zoom > 40%
- **Encounter-place tool** — click a zone to place a new encounter anchor
- **EncounterProperties panel** — edit encounter type, enemy IDs, probability, cooldown, tags; delete encounter
- **Encounter hit-testing** — encounters are selectable on canvas with priority: spawns > encounters > landmarks > entities > connections > zones
- **Encounter search** — Ctrl+K indexes encounter anchors with type and probability detail
- **Encounter object list** — red "Enc" badges under each zone in Objects tab
- **District panel expansion** — collapsible per-district editor with metrics sliders (commerce/morale/safety/stability), tags, controlling faction, economy profile, faction presences, pressure hotspots, and remove button
- **Faction presence editing** — inline add/edit/remove faction influence and alert level per district
- **Pressure hotspot editing** — inline add/edit/remove hotspot type, probability, and tags per district
- **District name labels** — muted large text at zone centroid when zoom > 25%
- **Remove District** — deletes district and clears `parentDistrictId` from affected zones
- **Export round-trip** — encounterAnchors, factionPresences, and pressureHotspots now included in ContentPack and preserved through export/import cycle
- 6 new validation checks: encounter ID uniqueness, encounter zoneId exists, encounterType non-empty, faction districtIds valid, pressure hotspot ID uniqueness, pressure hotspot zoneId exists
- `SelectionSet` extended with `encounters: string[]`
- Chapel Threshold sample: added `controllingFaction` to crypt-depths district, added crypt-pressure hotspot
- 17 new tests (412 total)

## [2.7.0] - 2026-03-09

### Added

- **Connection kinds** — 7 semantic path types: passage (default), door, stairs, road, portal, secret, hazard
- **Kind-based visual grammar** — each kind has distinct color and dash pattern on the canvas (door=amber, portal=purple, secret=faint dashed, hazard=red-orange, stairs=step-dash)
- **Kind dropdown** — Connection Properties panel includes a Kind selector between Label and Bidirectional
- **Connection labels** — optional label text renders at line midpoint as a dark pill when zoom > 30%
- **Kind badges** — Objects tab shows kind badges (e.g. `door`, `secret`) next to the "C" badge for non-passage connections
- **Kind search** — Ctrl+K search indexes connection kind in detail text; search "secret" or "door" to find connections by kind
- **Chapel Threshold kinds** — sample project connections now have semantic kinds: entrance→nave (door), nave→vestry (door), alcove→crypt (secret + conditional)
- `ConnectionKind` type — exported from `@world-forge/schema` as a union of 7 string literals
- `getKindStyle()` — returns color, hoverColor, and dash pattern for any connection kind
- `connectionMidpoint()` — computes world-pixel midpoint of connection endpoints for label placement
- Validation check #49 — rejects connections with invalid kind values
- Logo embedded in all npm packages (replaces remote brand repo reference)

### Changed

- Condition dashing now takes priority over kind dashing (condition always means "gated")
- `connectionLabel()` includes `[kind]` prefix for non-passage connections
- `updateConnection` store action now supports `kind` field

## [2.6.0] - 2026-03-09

### Added

- **Connection selection** — click any connection line on the canvas to select it; blue highlight (#58a6ff) and thicker line indicate selection
- **Connection properties panel** — edit label, bidirectional toggle, condition, swap direction, and delete from the Map tab sidebar
- **Edge-anchored routing** — connection lines now anchor at zone edges (ray-rectangle intersection) instead of zone centers, producing cleaner visuals especially after resize
- **Directional arrowheads** — non-bidirectional connections render a small triangle arrowhead at the target zone endpoint
- **Conditional connection styling** — connections with conditions render as dashed orange lines; selected connections override to solid blue
- **Connection hover** — hovering a connection line shows pointer cursor and increases opacity/thickness
- **Connection hit-testing** — connections are clickable objects in the hit-testing priority chain (after spawns/landmarks/entities, before zones)
- **Connection deletion** — Delete/Backspace removes the selected connection with full undo/redo support
- **Objects tab connections** — Connections section in the Objects panel with click-to-select and frame-both-zones navigation
- **Search connections** — Ctrl+K search indexes connections by zone names and condition text
- `connection-lines.ts` — pure connection math module (getEdgeAnchor, getConnectionEndpoints, pointToSegmentDist, hitTestConnection, findConnectionAt, connectionLabel)
- `ConnectionProperties.tsx` — connection editing panel following ZoneProperties pattern
- `updateConnection` store action — update label/bidirectional/condition with undo/redo
- `selectConnection` / `selectedConnection` — mutual exclusion with object selection (selecting a connection clears objects and vice versa)
- 26 new tests (378 total)

## [2.5.0] - 2026-03-09

### Added

- **Zone resize handles** — 8 handles (4 corners + 4 edge midpoints) appear when a single zone is selected; drag any handle to reshape the zone directly on the canvas
- **Resize snap** — during resize, the moving edge snaps to nearby zone edges using the existing snap candidates within 1 grid cell radius; guides render at snap positions
- **Resize preview** — zone renders at its new geometry during resize; connections follow the resized zone center in real-time
- **Directional cursors** — handle hover shows directional resize cursors (nw-resize, n-resize, e-resize, etc.)
- **Minimum zone size** — zones cannot be resized below 2×2 grid cells, matching the zone-paint constraint
- `resize-handles.ts` — pure resize math module (getHandles, getHandleAxes, applyResize, findHandleAt) following the layout.ts/snap.ts pattern
- `computeResizeSnap` in snap.ts — edge-specific resize snap computation
- `resizeZone` store action — atomic resize with undo/redo support (one drag = one undo step)
- 26 new tests (352 total)

## [2.4.1] - 2026-03-09

### Added

- **Right-click pan** — right-click drag on the canvas now pans the viewport, alongside existing spacebar+drag and middle-mouse drag

## [2.4.0] - 2026-03-09

### Added

- **Object-to-object snapping** — during drag, selected objects snap to edges and centers of non-selected objects within 1 grid cell; X and Y axes snap independently; closest candidate wins
- **Visual snap guides** — cyan dashed guide lines render at snap positions during drag, spanning the full extent of both the snapped and target objects; zoom-compensated width and dash pattern
- **Drag preview** — selected objects render at their snapped position during drag instead of staying at original position; connections follow dragged zones in real-time
- **Snap to Objects toggle** — checkbox in ToolPalette Layers section (default: on); disables object-to-object snapping when unchecked
- `snap.ts` — pure snap computation module (computeSnap, getNonSelectedEdges) following the layout.ts pattern
- 15 new tests (326 total)

## [2.3.0] - 2026-03-09

### Added

- **Align selected** — 6-way alignment (left/right/top/bottom/center-h/center-v) for any combination of zones, entities, landmarks, and spawns; uses selection bounding box extremes as anchor; entities without explicit positions are materialized from zone fallback
- **Distribute selected** — even horizontal/vertical spacing for 3+ selected objects; preserves first and last positions, moves intermediates
- **Selection Actions Panel** — unified panel replacing BatchZoneActions, shows when 2+ objects are selected (any type); contains align buttons (3x2 grid), distribute buttons, and zone-specific batch operations (district assign, tag batch, delete)
- `layout.ts` — pure layout math functions (getSelectionBounds, alignSelected, distributeSelected) matching the `duplicate.ts` pattern
- 20 new tests (311 total)

### Changed

- App.tsx routes to SelectionActionsPanel instead of BatchZoneActions when 2+ objects selected
- Project store gains `alignSelected()` and `distributeSelected()` actions with atomic undo
- BatchZoneActions.tsx marked as deprecated (superseded by SelectionActionsPanel)

## [2.2.0] - 2026-03-09

### Added

- **Search / command-jump** — Ctrl+K opens a search overlay to find any zone, entity, landmark, spawn, district, dialogue, or progression tree by name/ID; arrow-key navigable, Enter selects + frames on canvas, Escape dismisses
- **Object list panel** — new "Objects" tab with hierarchical tree view (districts → zones → entities/landmarks/spawns), expand/collapse, click to select + frame, bidirectional selection highlighting, inline filter
- **Duplicate selected** — Ctrl+D duplicates all selected objects with 2-tile offset, `(copy)` suffix, unique IDs, remapped connections/neighbors (only between co-selected zones), spawns always `isDefault: false`, district membership preserved; single `updateProject()` call for atomic undo
- **Click-cycle disambiguation** — repeated clicks at the same screen position cycle through overlapping objects (spawn → landmark → entity → zone priority), 4px tolerance for "same spot" detection
- **Frame helpers** — extracted `computeFrameViewport()` and `getCanvasSize()` into `frame-helpers.ts` as shared utility for SearchOverlay, ObjectListPanel, and DistrictPanel
- 33 new tests: 15 search (index + filter), 10 duplicate, 8 overlap-cycle (291 total)

### Changed

- Canvas.tsx gains `findAllHitsAt()` for click-cycle, Ctrl+K for search, Ctrl+D for duplicate
- Editor store adds `showSearch` boolean, `'objects'` to RightTab union
- Project store gains `duplicateSelected()` action via pure `duplicate.ts` function
- DistrictPanel refactored to use shared `getCanvasSize()` helper
- App.tsx renders SearchOverlay conditionally, routes Objects tab to ObjectListPanel

## [2.1.0] - 2026-03-09

### Added

- **Multi-select** — `SelectionSet` model supports zones, entities, landmarks, and spawns simultaneously; shift-click to add/remove from selection
- **Box select** — rubber-band rectangle in select tool mode selects all enclosed objects; shift held unions with existing selection
- **Drag-move** — drag any selected object(s) to reposition; 3px threshold prevents accidental moves; single `updateProject()` call for atomic undo
- **Hit testing** — extracted `hit-testing.ts` with `findHitAt()` (priority: spawns > landmarks > entities > zones) and `findAllInRect()`, 8px screen-space hit radius for point objects
- **Batch zone actions** — `BatchZoneActions` panel when 2+ zones selected: batch district assignment, batch tag add, delete all with confirmation
- **Spatial jump helpers** — `frameBounds()` viewport function frames arbitrary spatial items; Center button works with multi-selection; district zone count badge click selects + frames all district zones
- **Keyboard shortcuts** — Escape (clear selection), Ctrl/Cmd+A (select all visible), Delete/Backspace (remove selected with confirmation), Arrow keys (nudge 1 cell, Shift+Arrow nudge 5)
- **Selection highlights** — white circle for selected entities/landmarks, white square outline for selected spawns, selection count badge on canvas
- 37 new tests: 12 selection model, 20 hit testing, 5 viewport frame (258 total)

### Changed

- Canvas.tsx fully rewritten with hit-testing integration, box-select, drag-move, keyboard shortcuts, and cursor management
- Editor store uses `SelectionSet` instead of single `selectedZoneId`; backward-compatible `setSelectedZone()` kept for navigation panels
- Project store gains batch helpers: `moveSelected()`, `removeSelected()`, `updateEntity()`, `updateLandmark()`, `updateSpawnPoint()`, `removeLandmark()`, `removeSpawnPoint()`
- ToolPalette Center button handles multi-selection via `frameBounds()`
- DistrictPanel supports multi-zone assignment and click-to-frame-district
- App.tsx routes to BatchZoneActions when 2+ zones selected; status bar shows selection count

## [2.0.0] - 2026-03-09

### Added

- **Canvas viewport** — real camera model with pan/zoom via `ctx.setTransform()`, replacing fixed tileSize rendering that left zones off-screen
- **Viewport math utilities** — `viewport.ts` with 8 pure functions: `screenToWorld`, `worldToScreen`, `screenToGrid`, `computeContentBounds`, `fitBoundsToViewport`, `centerOnPoint`, `centerOnZone`, `zoomAtPoint`
- **Mousewheel zoom** — cursor-anchored zoom that keeps the world point under the cursor stationary
- **Drag pan** — spacebar + left-click or middle-mouse drag to pan the canvas
- **Auto fit-to-content** — viewport automatically frames all content when a project loads
- **Double-click to center** — double-click a zone to select it and frame it in the viewport
- **Viewport controls** — Viewport section in ToolPalette with zoom +/-, percentage display, Fit (frame all content), Center (frame selected zone), Reset (return to origin at 100%)
- **Spatial legibility** — zone labels with dark background pills for readability at any zoom, zoom-compensated line widths and marker sizes, stronger selection/hover states (thicker borders, brighter fills, white label for selected)
- **ViewportState in editor store** — `panX`, `panY`, `zoom` replacing the old flat `zoom` field, with `setViewport()` partial updater and `resetViewport()`
- 24 viewport math tests (221 total)

### Changed

- Canvas.tsx fully rewritten with viewport transform — all drawing in world coordinates via `ctx.setTransform()`
- All mouse handlers convert screen coordinates through viewport (screenToWorld → grid)
- Entity markers, landmark diamonds, spawn squares, grid lines all zoom-compensated (constant screen size)
- Editor store imports `ViewportState` from `viewport.ts` (single source of truth)
- ToolPalette uses `computeContentBounds`/`fitBoundsToViewport`/`centerOnZone` from viewport.ts
- Status bar and App.tsx reference `viewport.zoom` instead of flat `zoom`

## [1.9.0] - 2026-03-09

### Added

- **Scene preview** — inline HTML/CSS composed preview in ZoneProperties showing all visual data bound to a zone (background, tileset, entities, landmarks, items, spawns, ambient layers, connections, light level)
- **Scene data assembly** — `assembleSceneData()` pure function extracts and resolves all zone visual bindings with missing-asset detection
- **Layer toggles** — 4 new visibility toggles (Landmarks, Spawns, Backgrounds, Ambient) in ToolPalette; all 7 toggles now drive both Canvas and ScenePreview
- **Canvas landmarks** — gold diamond markers with name labels for landmarks on the map canvas
- **Canvas ambient overlays** — tinted zone rectangles using ambient layer color and intensity
- **Chapel landmark** — Altar of Passage landmark with icon binding added to Chapel Threshold sample
- 18 scene-preview tests + 1 landmark validation test (197 total)

### Changed

- Canvas.tsx now respects `showConnections`, `showEntities`, and `showSpawns` toggles (previously ignored)
- Spawn points rendering wrapped in `showSpawns` toggle guard

## [1.8.0] - 2026-03-08

### Added

- **Asset packs** — `AssetPack` type with id, label, version, description, tags, theme, source, license, author, and `PackCompatibility` metadata (minSchemaVersion, engineVersion)
- **Pack-to-asset binding** — `AssetEntry.packId` references an `AssetPack.id`, same referential pattern as Zone→District
- **6 new validation checks** (#43-48) — pack ID uniqueness, label non-empty, version non-empty, asset packId ref existence, orphaned pack detection, version format (semver x.y.z)
- **Export pack preservation** — `ExportResult` gains `assetPacks` for round-trip fidelity
- **Import pack recovery** — `importFromExportResult()` recovers packs with `asset-packs-recovered` fidelity entry; `importFromContentPack()` emits `asset-packs-dropped`
- **Pack management UI** — AssetPanel gains pack section with add/remove/edit, group-by-pack toggle, pack assignment dropdown per asset, orphaned pack and unassigned asset diagnostics
- **Pack diff tracking** — `diffProjects()` includes packs domain with label/version/description/tags/theme/source/license/author/compatibility field diffs; `diffAsset()` tracks packId changes
- **Chapel Threshold pack** — `chapel-base-pack` groups all 5 chapel assets as a reference sample
- **Pack CRUD with cascade** — `removeAssetPack()` clears `packId` from all referencing assets
- 15 new tests across schema validation, export, import, fidelity, and template suites (178 total)

### Changed

- `WorldProject.assetPacks` is now a required `AssetPack[]` field (defaults to `[]`)
- `FidelityDomain` union includes `'packs'`
- All domain label records (ImportSummaryPanel, DiffPanel, ValidationPanel) include packs
- Export modal shows asset pack count in content summary

## [1.7.0] - 2026-03-08

### Added

- **Asset manifest types** — `AssetEntry` with `id`, `kind` (portrait/sprite/background/icon/tileset), `label`, `path`, `version`, `tags`, `provenance` metadata
- **Asset reference fields** — Zone gains `backgroundId`/`tilesetId`, EntityPlacement gains `portraitId`/`spriteId`, ItemPlacement gains `iconId`, Landmark gains `iconId`
- **10 new validation checks** (#33-42) — asset ID uniqueness, path non-empty, zone/entity/item/landmark ref existence + kind match, orphaned asset detection
- **Export asset preservation** — `ExportResult` gains `assets` and `assetBindings` for round-trip fidelity
- **Import asset recovery** — `importFromExportResult()` recovers assets + bindings; `importFromContentPack()` emits `assets-dropped` fidelity entry
- **Asset library panel** — kind-filtered, searchable asset list with inline editing, add/remove, orphan indicator
- **Zone asset binding** — Background and Tileset dropdowns in Zone Properties with missing-asset indicators
- **Asset diff tracking** — `diffProjects()` includes asset domain with label/kind/path/version/tags/provenance field diffs
- **Chapel Threshold assets** — 5 asset entries (2 backgrounds, 2 portraits, 1 icon) with zone/entity/item bindings as reference sample
- 9 new tests across schema validation, export, import, and template suites (163 total)

### Changed

- `WorldProject.assets` is now a required `AssetEntry[]` field (defaults to `[]`)
- `FidelityDomain` union includes `'assets'`
- All domain label records (ImportSummaryPanel, DiffPanel, ValidationPanel) include assets
- Status bar shows asset count
- Tab bar gains Assets tab with count badge

## [1.6.0] - 2026-03-08

### Added

- **Fidelity report model** — structured `FidelityReport` with per-entry level (lossless/approximated/dropped), domain, severity, entityId, fieldPath, machine-stable reason keys, and summary with `losslessPercent` and `byDomain` breakdown
- **Converter fidelity entries** — all 8 import converters now emit structured `FidelityEntry[]` with reason keys: `grid-auto-generated`, `interactable-type-defaulted`, `surveillance-to-safety`, `economy-data-lost`, `zone-placement-round-robin`, `role-reverse-mapped`, `zone-placement-first-zone`, `hidden-from-contraband`, `textblock-to-string`, `spawn-point-generated`, `pack-id-stripped`, `visual-layers-dropped`, `connections-reconstructed`
- **Import summary panel** — right sidebar tab showing overall fidelity percentage bar, lossless/approximated/dropped counts, collapsible domain groups with per-entry detail
- **Semantic diff engine** — `diffProjects()` compares two WorldProjects by domain (zones, districts, entities, items, dialogues, progression, player, builds) with field-level diffs
- **Diff viewer panel** — right sidebar tab showing changes since import with domain groups, object-level status (modified/added/removed), and field-level before/after diffs
- **Export comparison summary** — export modal shows "Changes Since Import" section when exporting an imported project, with domain change counts and import caveats
- **22 fidelity tests** — `fidelity.test.ts` covering model summarization, per-converter reason keys, Minimal + Chapel round-trip field comparisons, and report accuracy
- 10 inline fidelity tests in `import.test.ts` for converter return signatures

### Changed

- `ImportResult` now includes `fidelityReport: FidelityReport` alongside backwards-compatible `warnings: string[]` and `lossless: boolean`
- All 8 import converters return structured objects with `fidelity: FidelityEntry[]` instead of flat arrays
- Tab bar uses `flexShrink: 0` with `overflowX: auto` instead of `flex: 1` — supports up to 9 tabs without cramping
- Import modal stores fidelity report and project snapshot, auto-switches to Import tab on lossy import

## [1.5.0] - 2026-03-08

### Added

- **Import pipeline** — 8 reverse converters reconstruct WorldProject from engine ContentPack, ExportResult, or raw WorldProject JSON with format auto-detection and lossy-area warnings
- **Round-trip trust** — export → import → re-export produces matching ContentPacks for all supported fields; 38 new import + round-trip tests (114 total)
- **User template store** — save, duplicate, and delete reusable project templates backed by localStorage with corruption recovery
- **Import modal** — file picker with format badge (lossless/lossy), content preview (zone/entity/item counts), and import warnings
- **Save as Template modal** — save current project as a named template with genre, icon, and description metadata
- **Template Manager** — unified 3-tab browser (Genres | Samples | My Templates) replacing the separate wizard and sample browser

### Changed

- Toolbar: `New | Import | Load | Save | Save as Template | Undo | Redo | Export`
- "New" opens the unified Template Manager instead of the old wizard
- "Samples" button removed (merged into Template Manager Samples tab)

### Removed

- `NewProjectWizard.tsx` — replaced by Template Manager Genres tab
- `SampleBrowserModal.tsx` — merged into Template Manager Samples tab

## [1.4.1] - 2026-03-08

### Improved

- **Starter items** — all 5 genre templates now include 2 thematic items (weapon + trinket/tool) with starting inventory and equipment
- **Intermediate sample** — new "Tavern Crossroads" sample bridges the gap between Hello World and Chapel Threshold (2 zones, 1 NPC with dialogue, player template, build catalog, progression tree)
- **Checklist wording** — clearer step descriptions: "Use the Zone tool to create a named location", "Set up the player's starting stats and gear", "Add a character the player can talk to"
- **Sample browser badges** — three complexity tiers with distinct colors: minimal (green), intermediate (blue), rich (amber)

### Added

- `templates.test.ts` — 19 tests covering genre template validation, sample validation, wizard factory, system stripping, and invalid-project error routing via `classifyError`

## [1.4.0] - 2026-03-08

### Added

- **New Project Wizard** — 2-step modal: choose name + genre template (Blank, Fantasy, Cyberpunk, Detective, Pirate, Zombie), then toggle which systems to include (player template, build catalog, progression tree, dialogue, sample NPCs)
- **5 genre starter templates** — each with 4 zones, connections, spawn, player template, build catalog (2 archetypes, 1 background, 2 traits), progression tree, dialogue, and sample NPCs
- **Sample browser** — browse and open Hello World (minimal) or Chapel Threshold (rich reference) as editable copies with content counts
- **First-run checklist** — Guide tab with 6 reactive steps (create district, add zone, place spawn, create player template, add speaking NPC, export), auto-detects completion from project state, click-to-navigate, dismissable
- **Export content summary** — export modal now shows zone/district/entity/item/dialogue/tree/spawn counts and missing system warnings
- **"Fix first issue" navigation** — export modal links directly to the first validation error's relevant tab and field
- `validation-helpers.ts` — shared `classifyError()` and `buildsSubTabFor()` used by ValidationPanel and ExportModal
- `templates/registry.ts` — template registry with `GenreTemplate`, `SampleWorld`, `WizardOptions` types and `createProjectFromWizard()` factory

## [1.3.1] - 2026-03-08

### Improved

- **Issue navigation** — clicking a validation issue now switches to the correct tab, sub-tab (for builds), scrolls the field into view, and pulses a blue highlight for 1.5s
- **Empty states** — all workspace panels (Player, Builds, Trees, Dialogue) now show explanatory empty states with descriptions and quick-start actions
- **Starter templates** — one-click scaffolds: Starter Catalog (Fantasy) for builds, Combat Basics tree for progression, Keeper Greeting dialogue
- **Panel clarity** — consistent section headings, helper text, field hints, and shared styles across all panels
- **Export readiness** — export modal now shows a live readiness banner ("Ready to export" / "Not ready — N issues") with top issues listed, and dims the export button when invalid

### Added

- `shared.tsx` — reusable panel styles, `EmptyState` component, and `useFocusHighlight` hook
- `BuildsSubTab` and `FocusTarget` types in editor store for cross-panel navigation
- `setBuildsSubTab` and `setFocusTarget` store actions

## [1.3.0] - 2026-03-08

### Added

- **Editor workspace tabs** — right sidebar now has Map, Player, Builds, Trees, Dialogue, and Issues tabs
- **Validation panel** — live grouped validation issues by domain (world, entities, items, dialogue, player, builds, progression), clickable errors navigate to the relevant tab, issue count badge in tab bar and bottom status bar
- **Player template editor** — create/edit player templates with base stats, resources, starting inventory, equipment slots, spawn point picker, tags, default archetype/background selection
- **Build catalog editor** — full CRUD for archetypes, backgrounds, traits, disciplines with sub-tab navigation (Config, Arch, Bg, Traits, Disc, Combos), trait effect editor, cross-title and entanglement management
- **Progression tree editor** — create/edit trees and nodes with cost, currency, prerequisites (multi-select), and effect editing
- **Dialogue editor** — full node editing with speaker/text, choice management with next-node linking, entry node highlighting, broken reference detection and highlighting, auto-advance configuration
- **30+ project store helpers** — typed CRUD actions for player templates, build catalog (archetypes, backgrounds, traits, disciplines, cross-titles, entanglements), progression trees/nodes, and dialogue trees/nodes, all with undo/redo support

## [1.2.0] - 2026-03-08

### Added

- **Player template** — `PlayerTemplate` type for player starting state (base stats, resources, inventory, equipment, spawn point)
- **Build catalog** — `BuildCatalogDefinition` with archetypes, backgrounds, traits, disciplines, cross-titles, and entanglements
- **Progression trees** — `ProgressionTreeDefinition` with nodes, requirements, costs, and effects
- **15 new validation checks** (checks 18-32) — player template refs, build catalog ID uniqueness, archetype-tree refs, trait incompatibility refs, cross-title/entanglement refs, tree structure validation
- **3 new export converters** — `convertPlayerTemplate()`, `convertBuildCatalog()`, `convertProgressionTrees()`
- Export warnings for missing player template, build catalog, and progression trees
- Chapel Threshold fixture now includes full player template, build catalog (2 archetypes, 2 backgrounds, 3 traits, 1 discipline), and 2 progression trees
- 57 tests (up from 36)
- Zero-gap dogfood: Chapel Threshold exports with full engine handshake

## [1.1.0] - 2026-03-08

### Added

- **Dialogue authoring** — `DialogueDefinition` type with branching nodes, choices, conditions, and effects
- **Dialogue validation** — entry node existence, broken node references, unreachable node detection, entity-dialogue binding checks
- **Dialogue export** — `convertDialogues()` converter, dialogues wired into ContentPack export pipeline
- **Chapel Threshold dialogue** — 6-node pilgrim conversation tree with branching paths and `set-global` effects
- Minimal fixture now includes a keeper dialogue for test coverage
- 36 tests (up from 24)

## [1.0.0] - 2026-03-08

### Added

- **@world-forge/schema** — spatial types (WorldMap, Zone, ZoneConnection, Landmark), district types (District, FactionPresence, PressureHotspot), entity types (EntityPlacement, ItemPlacement, SpawnPoint, EncounterAnchor, CraftingStation, MarketNode), visual types (Tileset, TileLayer, PropDefinition, AmbientLayer), WorldProject container, `validateProject()` with 12 structural checks
- **@world-forge/export-ai-rpg** — full export pipeline converting WorldProject to ai-rpg-engine ContentPack (zones, districts, entities, items, manifest, pack metadata), CLI tool `world-forge-export`
- **@world-forge/renderer-2d** — PixiJS 2D renderer with viewport pan/zoom, zone overlays with district coloring, connection arrows, entity rendering by role, tile layers, minimap
- **@world-forge/editor** — React 19 + Vite web app with Zustand state management, undo/redo, zone painting, connection drawing, entity placement, district editing, export modal
- Monorepo with npm workspaces and TypeScript project references
- CI with GitHub Actions (Node 20 + 22)
- 24 tests across schema validation and export pipeline
