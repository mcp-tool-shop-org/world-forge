# World Forge Dogfood & Engine Smoke Walkthroughs

This directory contains runnable end-to-end export proofs, client fixture generators, and runtime smoke harnesses across all three World Forge target lanes (`@world-forge/export-ai-rpg`, `@world-forge/export-godot`, and `@world-forge/export-unreal`).

## Runner Index

| Script | Target Lane(s) | Command | What It Verifies |
|--------|---------------|---------|------------------|
| `multi-target-export-proof.ts` | AI RPG + Godot 4 + UE5 | `npx tsx dogfood/multi-target-export-proof.ts` | Validates the Dustwalk proof world once and exports across all three target lanes with per-lane fidelity receipts |
| `multi-mode-export-proof.ts` | AI RPG + Godot 4 + UE5 | `npx tsx dogfood/multi-mode-export-proof.ts` | Validates `space-port` (`mode: 'space'`, 64px) and `wilderness-trail` (`mode: 'wilderness'`, 48px) across all three target lanes, UE5 v1.4.0 HISM + migration, and round-trip invariants |
| `export-stage-fixture.ts` | Godot 4 (`ai-rpg-stage`) + AI RPG | `npx tsx dogfood/export-stage-fixture.ts --world=coverage --out=./dogfood/output/stage` | Emits paired `world.tscn` join graph + wire-side `pack.json` (plus optional `--engine-out` pack, `--doctor`, `--strict`) |
| `run-ai-rpg-smoke.ts` | AI RPG Engine | `npx tsx dogfood/run-ai-rpg-smoke.ts` | Boots `@ai-rpg-engine/core` with `traversalCore`, registers exported pack, exercises traversal/tick/serialization |
| `run-godot-smoke.ts` | Godot 4 | `npx tsx dogfood/run-godot-smoke.ts` | Exports proof world into `dogfood/godot-smoke/` and runs Godot 4 headlessly (`GODOT_BIN` optional) |
| `run-unreal-smoke.ts` | Unreal Engine 5 (2.5D) | `npx tsx dogfood/run-unreal-smoke.ts` | Verifies all 13 `UnrealContentPack` v1.4.0 top-level keys, Y-flipped/Z-up cm transforms, refs, Blueprint tags, and streaming hints |
| `chapel-threshold.ts` | AI RPG Engine | `npx tsx dogfood/chapel-threshold.ts` | Original Lane 1 gap-closure walkthrough against `starter-fantasy` (detailed below) |
| `chapel-threshold-unreal.ts` | Unreal Engine 5 (2.5D) | `npx tsx dogfood/chapel-threshold-unreal.ts` | Exports a 2.5D-enhanced Chapel Threshold variant (elevation, skyline, parallax layers) to `dogfood/output/unreal/` |

---

## Original Lane 1 Walkthrough: Chapel Threshold (`export-ai-rpg`)

First end-to-end export from World Forge to `ai-rpg-engine`.

## Subject

**Chapel Threshold** — a ruined chapel atop an ancient crypt. 5 zones, 2 districts, 4 entities, 3 items, 1 dialogue, 1 landmark, 1 encounter, 2 faction presences, 1 pressure hotspot, 1 ambient layer, 1 player template, 1 build catalog (2 archetypes, 2 backgrounds, 3 traits, 1 discipline), 2 progression trees.

## What we did

1. Took the existing `chapel-authored.ts` test fixture
2. Ran it through `exportToEngine()`
3. Compared output against the engine's hand-written `starter-fantasy/content.ts`
4. Identified 12 gaps
5. Fixed 8 by extending the schema and converters
6. Documented the remaining 4 as future authoring features

## Run it yourself

```bash
npx tsx dogfood/chapel-threshold.ts
```

Output lands in `dogfood/output/`.

## Gap analysis

### Closed (8 gaps)

| Gap | Fix |
|-----|-----|
| Entities had no `baseStats` | Added `EntityStats` to schema, pass-through in converter |
| Entities had no `baseResources` | Added `EntityResources` to schema, pass-through in converter |
| Entities had no authored AI profiles | Added `EntityAI` to schema, `ai.profileId` overrides role default |
| Entities had no display names | Added `name` field to `EntityPlacement` |
| Entities had no custom metadata | Added `custom` field for companion roles, goals, abilities |
| Entities had no author tags | Added `tags` field, merged with role-based tags |
| Items had no slot/rarity/description | Added `ItemSlot`, `ItemRarity`, `name`, `description` to schema |
| Items had no stat modifiers or granted verbs | Added `statModifiers`, `resourceModifiers`, `grantedTags`, `grantedVerbs` |

### Closed in v1.1 (1 gap)

| Gap | Fix |
|-----|-----|
| No dialogues exported | Full dialogue authoring: branching trees with conditions + effects |

### Closed in v1.2 (3 gaps)

| Gap | Fix |
|-----|-----|
| No BuildCatalog exported | Full build catalog: archetypes, backgrounds, traits, disciplines, cross-titles, entanglements |
| No ProgressionTreeDefinition exported | Progression trees with nodes, requirements, costs, and effects |
| No player entity template | Player template: base stats, resources, starting inventory/equipment, spawn point |

All original gaps are now closed. The Chapel Threshold exports with zero gaps against the engine contract.

## Exported output vs engine starter

### Entities — now match

| Field | Engine starter | World Forge export |
|-------|---------------|-------------------|
| id | `ash-ghoul` | `ash-ghoul` |
| type | `enemy` | `enemy` |
| name | `Ash Ghoul` | `Ash Ghoul` |
| tags | `['enemy', 'undead']` | `['hostile', 'boss', 'elite', 'undead', 'faction:chapel-undead']` |
| stats | `{ vigor: 4, instinct: 3, will: 1 }` | `{ vigor: 4, instinct: 3, will: 1 }` |
| resources | `{ hp: 12, stamina: 4 }` | `{ hp: 12, stamina: 4 }` |
| ai | `{ profileId: 'aggressive', goals: ['guard-crypt'] }` | `profileId: 'aggressive'` (goals in fixture, not yet in export) |

### Items — now match

| Field | Engine starter | World Forge export |
|-------|---------------|-------------------|
| id | `rusted-mace` | `rusted-mace` |
| name | `Rusted Mace` | `Rusted Mace` |
| slot | `weapon` | `weapon` |
| rarity | `common` | `common` |
| statModifiers | `{ vigor: 1 }` | `{ vigor: 1 }` |
| grantedVerbs | `['strike']` | `['strike']` |

### Zones — already matched before dogfood

### Districts — already matched before dogfood

## What we learned

1. **The role-based defaults were too aggressive.** Entities need authored stats, not just role labels. A "boss" without vigor/instinct/will is a paper tiger.

2. **Items without slots are invisible to the equipment system.** The original converter defaulted everything to `trinket` — now items carry their real slot and modifiers.

3. **The `custom` field is load-bearing.** Companion roles, personal goals, and abilities don't fit into any standard field. The engine uses `custom` for this, and World Forge now passes it through.

4. **v1.1 closed the dialogue gap.** Every NPC can now have branching dialogue trees with conditions and effects.

5. **v1.2 closed the remaining three gaps.** Player template, build catalog, and progression trees complete the engine contract. The Chapel Threshold now exports with zero gaps.

## Version history

- **v1.0** — Initial export: zones, districts, entities (with stats/resources/AI), items (with slots/modifiers). 8 gaps closed, 4 remaining.
- **v1.1** — Dialogue authoring: branching trees, conditions, effects. 1 gap closed, 3 remaining.
- **v1.2** — Playable world completeness: player template, build catalog, progression trees. 3 gaps closed, 0 remaining.
