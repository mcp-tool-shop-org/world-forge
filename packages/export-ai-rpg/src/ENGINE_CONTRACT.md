# ai-rpg-engine — Engine API Contract

This exporter depends on the **ai-rpg-engine 4.3.x** API and its dependency
ranges say so: all six `@ai-rpg-engine/*` runtime ranges (plus
`@ai-rpg-engine/starter-fantasy` in `devDependencies`) are `^4.3.0`.

They were `^2.x` from the engine's 3.0.0 release until 2026-07-29, through
eight minor releases, because the checklist below said "work through these
items *before* bumping the ranges" and nobody did. The order was backwards.
Bumping first is what makes the drift visible; leaving the ranges behind is
what let nine nonexistent module ids ship in every manifest this exporter
wrote. **When the engine cuts 5.x, bump the ranges first, then work the
checklist against the compiler.**

Everything below was verified against the installed 3.12.2 packages on
2026-11-21, and re-checked against 4.0.0 on 2026-11-25 by the build, the export
tests and a boot test; the only API change the exporter needed was
`DialogueNode.speaker` becoming optional (import side) — read off the published `.d.ts` files and a booted engine.

## The 4.x surface we rely on

Types imported by this package (`import type` in every case — no engine
value is imported at runtime by the production code):

| Type | Package | What we depend on |
|---|---|---|
| `ZoneDefinition`, `EntityBlueprint`, `DialogueDefinition`, `ProgressionTreeDefinition` | `content-schema` | `{ id, name, tags, … }`; no required `version` field per record |
| `GameManifest` | `core` | `id`, `title`, `version`, `engineVersion`, `ruleset`, `modules[]`, `contentPacks[]` |
| `DistrictDefinition` | `modules` | `baseMetrics` keyed `commerce` / `morale` / `stability` / `surveillance` |
| `PackMetadata`, `PackGenre`, `PackTone`, `PackDifficulty` | `pack-registry` | string enums, mapped in `convert-pack.ts` via `TONE_MAP` / `GENRE_MAP` / `DIFFICULTY_MAP` |
| `ItemDefinition` | `equipment` | `slot`: `weapon\|armor\|accessory\|tool\|trinket`; `rarity`: `common\|uncommon\|rare\|legendary` |

Runtime assumptions, as they stand at 4.3.0:

- `GameManifest.engineVersion` carries a **range**, `ENGINE_VERSION_RANGE =
  '>=4.3.0 <5.0.0'` (`convert-pack.ts`), in both the manifest and the pack
  metadata. It used to be the literal `'2.0.0'` in both places. The engine's
  load gate reads it, so it is a checked claim rather than a comment.
- The stage moves `ENGINE_REF` and `FORGE_REF` together, so a forge pack is
  always checked against the engine it was built for, and the stage's CI is the
  proof.
- `DEFAULT_MODULES` names eleven core modules registered by `bootContentPack`
  in `@ai-rpg-engine/modules/host` (and by shipped starters). `equipment-core`
  lives in `@ai-rpg-engine/equipment` (outside `@ai-rpg-engine/modules`'s
  minimal install boundary) and is emitted in `manifest.optionalModules` when a
  project defines items (`15766e51`), so bare `bootContentPack` passes with an
  advisory and equipment-enabled hosts activate it via
  `createEquipmentModuleRegistry`. Enforced live by `c1-manifest-truth.test.ts`.
- `ENGINE_CAPABILITIES` in `semantic-policy.ts` is a browser-safe static mirror
  of `@ai-rpg-engine/content-schema@4.3.0`'s `ENGINE_CAPABILITIES` (`6015fe44`),
  pinned by exact deep equality in `__tests__/engine-deps-3x.test.ts`. Directed
  edge gates, hazard passability, conditional entity spawns, and hidden item
  spawns are natively preserved on 4.3.0; hidden items omit the legacy
  synthetic `never` condition.
- `DialogueNode.text` is `string | TextBlock[]` (`schemas.d.ts:218`).
  `convert-dialogues.ts` writes a plain string, which the union admits.
- `EntityBlueprint.type` is a bare `string` with no enum and no validation.

Two declarations that are **not** load-bearing and are recorded so the next
reader does not assume they are:

- `@ai-rpg-engine/character-creation` is a declared dependency that nothing
  imports. `convert-build-catalog.ts` builds `ExportedBuildCatalog` from
  `@world-forge/schema` instead. Left in place — dropping a dependency from a
  published package is a consumer-visible change, not errand scope.
- `convert-pack.ts` imports `VALID_GENRES`, `VALID_TONES`, `VALID_DIFFICULTIES`,
  `GENRE_ALIASES`, and `DIFFICULTY_ALIASES` as **values** from `@world-forge/schema`.
  GENRE_MAP / TONE_MAP / DIFFICULTY_MAP identity targets are derived from those
  arrays (F-0fdda22c), and `__tests__/map-drift.test.ts` imports `VALID_GENRES`
  from `@ai-rpg-engine/pack-registry` so a newly added engine genre cannot sit
  unmapped.

## Checklist status — the 2.x → 3.x bump

Worked as findings by C0 (`ai-rpg-engine/docs/c0-alignment/version-skew.json`,
7 of 8 open), then closed across C1 and the 2026-07-29 dependency errand.

| # | Item | Status |
|---|---|---|
| 1 | Bump the six `@ai-rpg-engine/*` dep ranges | **CLOSED** (errand, 2026-07-29) |
| 2 | Update hard-coded `engineVersion: '2.0.0'` | **CLOSED** (C1) |
| 3 | Re-verify `DEFAULT_MODULES` against the 3.x registry | **CLOSED** (C1 + errand) |
| 4 | Re-verify `TONE_MAP` / `GENRE_MAP` / `DIFFICULTY_MAP` | **CLOSED** (F-0fdda22c, swarm wave-9) |
| 5 | Re-verify `VALID_ITEM_SLOTS` / `VALID_ITEM_RARITIES` | **CLOSED** (verified 5/5 and 4/4) |
| 6 | Re-verify `ROLE_TO_TYPE` / `ROLE_TAGS` / `ROLE_AI_PROFILE` | **CLOSED as far as it can be** |
| 7 | Run the full suite; update fixtures if shapes changed | **CLOSED** — zero fixture churn |
| 8 | Bump this package's major version | **DEFERRED — release bookkeeping**, see below |

**1 — ranges.** All six runtime dependencies and
`@ai-rpg-engine/starter-fantasy` (`devDependencies`) at `^4.0.0`, all seven
resolving `4.0.0`. `__tests__/engine-deps-3x.test.ts` asserts both,
separately: a declared range is not an installed version, and a prior install
produced a tree where declared ranges moved while `content-schema` still sat
on `core@2.0.1`.

**2 — engineVersion.** C1 replaced the stale literal with
`ENGINE_VERSION_RANGE` in both places. The `>=` floor is checked against the
declared dep range by `engine-deps-3x.test.ts`, so the two cannot diverge.

**3 — DEFAULT_MODULES.** C1 cut 18 ids to 12: six pure phantoms dropped
(`faction-core`, `leverage-core`, `pressure-core`, `relationship-core`,
`arc-core`, `endgame-core`) and three near-misses remapped
(`movement-core`→`traversal-core`, `npc-ai-core`→`cognition-core`,
`rumor-core`→`rumor-propagation`). The mechanism that failed here was a
comment asking a human to keep two repos in sync; it is now two live checks —
`c1-manifest-truth.test.ts` boots a published starter and resolves all twelve
against its `ModuleManager`, and the engine repo's `c1-gate.test.ts` does the
same against its own `main`. Keep both: they are different engines.

**4 — CLOSED by F-0fdda22c (swarm wave-9).** `TONE_MAP` and `DIFFICULTY_MAP`
already matched `VALID_TONES` / `VALID_DIFFICULTIES`. `GENRE_MAP` identity
targets are now **derived from `VALID_GENRES`**, so `mercantile` and `pursuit`
(and any later 3.x addition) identity-map instead of silently becoming
`'fantasy'`. Unmapped authored genre/difficulty warn the same way tones
already did. The three-vocabulary disagreement (schema free-string vs editor
picker vs engine enum) is unchanged and still a C3 design question — see
`[[2p5d-c3-space-vocabulary-kickoff]]` — but it is no longer a silent
fallback.

**5 — item slots and rarities.** Verified against the 3.8.0 exports:
`EQUIPMENT_SLOTS` 5/5 and `ITEM_RARITIES` 4/4, unchanged across the major —
the only checklist item the 3.x major did not invalidate.

⚠ These lists are guarded in ONE DIRECTION ONLY, which is worth stating
because the type annotation makes them look safer than they are.
`convert-items.ts` declares `Set<ItemDefinition['slot']>` and
`Set<ItemDefinition['rarity']>` and then writes the members as literals. If
the engine REMOVES a slot, a literal stops being assignable and the build
fails. If the engine ADDS one, the literal list is still valid and simply
omits it — silently, exactly the shape of the `GENRE_MAP` gap in item 4.
Deriving both sets from `EQUIPMENT_SLOTS` / `ITEM_RARITIES` (runtime exports
that already exist) would close that direction.

Beneath this item sits a forge-side hole C0 found independently and this
errand did not touch: world-forge's own `ItemSlot` (`schema/src/entities.ts:49`)
has a sixth member, `consumable`, which `narrowSlot` collapses to `trinket`
with no warning and no fidelity entry. That is a forge concern, not an
engine-contract item.

**6 — role maps.** Re-verified, and the verification is the finding: at 3.8.0
`EntityBlueprint.type` is still `type: string` with no enum and no validation
(`schemas.d.ts`), and `aiProfile` is a free string. There is nothing for
`ROLE_TO_TYPE`'s six-roles-onto-two-types collapse to be checked against, so
the item reads clean when what it actually is, is unconstrained. Shipped
starters use `npc` and `enemy` by convention.

**7 — suite and fixtures.** Build clean, 133 files / 2412 tests green, and
**not one fixture changed**. The 2.x note this document used to carry
("Dialogue node `text` is an array of `{ text: string }` blocks on 2.x")
never described what `convert-dialogues.ts` emits — it writes a plain string,
and did so under the 2.x note as well. At 3.8.0 the type is
`string | TextBlock[]`, so the constraint was widened out of existence rather
than satisfied. The pack still disagrees with itself: zone descriptions are
wrapped in `TextBlock` arrays while dialogue text is not.

**8 — major version bump: SHIPPED in `5.0.0`.** `@world-forge/export-ai-rpg`
is versioned with the World Forge monorepo (`5.0.0`), not against the engine
surface it targets. Retargeting the exporter from `2.x` → `^3.8.0` → `^4.0.0`
IS a breaking change for anyone resolving this package's engine peers, and was
carried into the `5.0.0` major release.

> **RELEASE NOTE — carried into `5.0.0` of `@world-forge/export-ai-rpg`.**
> This package's `@ai-rpg-engine/*` ranges moved `2.x` → `^3.8.0` → `^4.0.0`.
> Consumers pinning engine `2.x` or `3.x` will get a duplicated engine in their
> tree or a resolution failure.

## Browser-safe content-hash twin

`src/content-hash.ts` implements `computeContentHash` synchronously over the
12 `SIM_AFFECTING_KEYS`. It is a **deliberate duplicate** of
`@ai-rpg-engine/content-schema`'s `computeContentHash`.

`@ai-rpg-engine/content-schema@4.0.0` exports `computeContentHash`,
`runLoadGate`, `applyContentPack`, `ALLOWED_PACK_KEYS`, `SIM_AFFECTING_KEYS`,
`EVALUATED_NOT_MAPPED_KEYS`, and `ENCOUNTER_ANCHOR_TYPES`. However, the engine's
`gate.ts` imports `createHash` from `node:crypto`, and `exportToEngine` must
stay browser-safe so editor and web bundles do not pull Node builtins or the
`content-schema` runtime barrel.

So `src/content-hash.ts` stays standalone, pinned by tests in
`__tests__/engine-deps-3x.test.ts` and `__tests__/f-1d037344-browser-safe-hash.test.ts`:

- `src/content-hash.ts` stays byte-compatible with the engine's `gate.ts` —
  including the `undefined`-valued-key filter that agrees with JSON
  round-trips and exact equality on the 12 `SIM_AFFECTING_KEYS`.
- The engine repo's cross-repo equivalence test (`c1-gate.test.ts`) verifies
  the committed forge fixture from the engine side.
- `__tests__/engine-deps-3x.test.ts` verifies byte-identical digests across four
  worlds and asserts that `src/content-hash.ts` imports neither `node:crypto`
  nor `@ai-rpg-engine/*`.

## The 4.3.0 bump (completed) & next major (5.x)

The `^4.3.0` bump landed across `6015fe44`, `15766e51`, and `ad7d3059`
(`engine-deps-3x.test.ts` pins all seven `@ai-rpg-engine/*` packages in lockstep
at `^4.3.0` / `4.3.0`, asserts `ENGINE_VERSION_RANGE = '>=4.3.0 <5.0.0'`, and
asserts exact deep equality between the browser-safe `ENGINE_CAPABILITIES` mirror
in `semantic-policy.ts` and `@ai-rpg-engine/content-schema`'s live
`ENGINE_CAPABILITIES`). When the engine cuts **5.x**, bump the ranges **first**
— that is the lesson of the eight releases this document spent describing an
engine that no longer existed. Then work these against the compiler and the suite:

1. [x] Bump the six `@ai-rpg-engine/*` ranges (done for 4.x; repeat for 5.x),
       then verify what npm actually installed (`npm ls @ai-rpg-engine/core` —
       one copy, at the new major).
2. [x] Update `ENGINE_VERSION_RANGE` in `convert-pack.ts` (`>=4.0.0 <5.0.0`);
       its floor must match the new dep range (`engine-deps-3x.test.ts` asserts this).
3. [x] Re-run `c1-manifest-truth.test.ts` — the live boot resolves
       `DEFAULT_MODULES` against the new registry and names anything renamed
       or removed.
4. [x] Re-verify `TONE_MAP` / `GENRE_MAP` / `DIFFICULTY_MAP` against the 4.x
       enums (`map-drift.test.ts` pins `VALID_GENRES`).
5. [x] Re-verify `VALID_ITEM_SLOTS` / `VALID_ITEM_RARITIES` in
       `convert-items.ts` (typed off `ItemDefinition`, and guarded against
       `EQUIPMENT_SLOTS` / `ITEM_RARITIES` in `map-drift.test.ts`).
6. [x] Re-verify `ROLE_TO_TYPE` / `ROLE_TAGS` / `ROLE_AI_PROFILE` —
       `EntityBlueprint.type` remains `string` at 4.0.0; re-check at 5.x.
7. [x] Run the full suite; update fixtures only if record shapes actually
       changed (`DialogueNode.speaker` became optional on the import side).
8. [x] Major-bump this package at release time (done in `5.0.0`; repeat if 5.x
       breaks peer ranges).
