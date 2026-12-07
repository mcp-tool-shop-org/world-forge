# world-forge: how it works

Mapped at 2026-12-07 from commit 783c304 by Atlas 1.28.0.

## What this is

15 parts, mostly TypeScript (540 files), Astro (4), JavaScript (4), CSS (3), GDScript (1) and HTML (1). Work enters through 11 doors; the busiest is CI, which reaches 11 parts. It publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm. It deploys a site to GitHub Pages. People run world-forge-export, world-forge-export-godot and world-forge-export-unreal. People import @world-forge/export-ai-rpg, @world-forge/export-godot, @world-forge/export-unreal, @world-forge/renderer-2d and @world-forge/schema.

## What changed since 2026-12-05 (38ca077)

- CI's push trigger now also names `**/*.md`, `LICENSE` and `docs/**`.
- @world-forge/export-godot now also runs packages/export-godot/src/copy-assets-node.ts.
- dogfood/godot-smoke/ now holds files written by dogfood/run-godot-smoke.ts.
- README.md is now also read by packages/editor/src/__tests__/wave-2-editor-amend.test.ts.
- dogfood/output/chapel-project.json is now read by e2e/helpers.ts.
- And 8 more new writers and readers of places.
- 3 files added, 28 removed and 115 changed content, across 13 parts.

## What comes in

1. **CI.** On a pull request; on a push except when only **/*.md, LICENSE or docs/** change; or by hand. Runs scripts/check-pack.mjs, scripts/sync-version.mjs, dogfood/__tests__/ and 234 more; checks dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts, dogfood/export-stage-fixture.ts and 518 more.
2. **Release.** When a release is published. Runs scripts/sync-version.mjs, dogfood/__tests__/, packages/editor/src/__tests__/ and 121 more; checks dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts, dogfood/export-stage-fixture.ts and 518 more.
3. **Deploy site to GitHub Pages.** On a push to main touching 3 paths; or by hand. On main, it runs site/astro.config.mjs and site/src/.
4. **@world-forge/export-ai-rpg** (the package people import). Loads packages/export-ai-rpg/src/index.ts.
5. **@world-forge/export-godot** (the package people import). Loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts.
6. **@world-forge/export-unreal** (the package people import). Loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more.
7. **@world-forge/renderer-2d** (the package people import). Loads packages/renderer-2d/src/index.ts.
8. **world-forge-export** (a command people run). Runs packages/export-ai-rpg/src/cli.ts.
9. **world-forge-export-godot** (a command people run). Runs packages/export-godot/src/cli.ts.
10. **world-forge-export-unreal** (a command people run). Runs packages/export-unreal/src/cli.ts.
11. **@world-forge/schema** (the package people import). Loads packages/schema/src/index.ts.

## What happens through CI

1. The workflow runs scripts/check-pack.mjs and scripts/sync-version.mjs in scripts, dogfood/__tests__/ in dogfood, 131 files in editor, 25 files in export-ai-rpg, packages/export-godot/src/__tests__/ in export-godot, and 50 files in 4 more parts; it checks 11 files in dogfood, e2e/ in e2e, packages/editor/src/ in editor, packages/export-ai-rpg/src/ in export-ai-rpg, packages/export-godot/src/ in export-godot, and 110 files in 3 more parts.
2. That reaches the repository root (1 file).
3. It writes to docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json.
4. It uploads coverage to Codecov.

## Who reads the results

- **docs/c0-alignment/** has no reader in this repository.

## The other doors

**Release** runs scripts/sync-version.mjs, dogfood/__tests__/, packages/editor/src/__tests__/ and 121 more, checks dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts, dogfood/export-stage-fixture.ts and 518 more, reaches the repository root, writes to docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json, publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm, and uploads dist-tarballs/*.tgz to the release.

**Deploy site to GitHub Pages** runs site/astro.config.mjs and site/src/ on main, and deploys the site on main.

**@world-forge/export-ai-rpg** (the package people import) loads packages/export-ai-rpg/src/index.ts and reaches schema.

**@world-forge/export-godot** (the package people import) loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts, and reaches schema.

**@world-forge/export-unreal** (the package people import) loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more, and reaches schema.

**@world-forge/renderer-2d** (the package people import) loads packages/renderer-2d/src/index.ts and reaches schema.

**world-forge-export** (a command people run) runs packages/export-ai-rpg/src/cli.ts and reaches schema.

**world-forge-export-godot** (a command people run) runs packages/export-godot/src/cli.ts and reaches schema.

**world-forge-export-unreal** (a command people run) runs packages/export-unreal/src/cli.ts and reaches schema.

**@world-forge/schema** (the package people import) loads packages/schema/src/index.ts.

## What breaks what

- **schema** is imported by 7 parts (dogfood, e2e, editor, export-ai-rpg, export-godot, export-unreal, renderer-2d) and sits on the path of 10 doors.
- **export-ai-rpg** is imported by 2 parts (dogfood, editor) and sits on the path of 4 doors.
- **export-godot** is imported by 2 parts (dogfood, editor) and sits on the path of 4 doors.
- **export-unreal** is imported by 2 parts (dogfood, editor) and sits on the path of 4 doors.
- **renderer-2d** is imported by no other part and sits on the path of 3 doors.
- **the repository root** is imported only from tests, by 1 part (dogfood), and sits on the path of 2 doors.
- **dogfood** is imported by no other part and sits on the path of 2 doors.
- **e2e** is imported by no other part and sits on the path of 2 doors.

## What tends to change together

- **packages/export-godot/src/export.ts** and **packages/export-godot/src/index.ts** changed together in 11 of 14 commits, inside the export-godot part.
- **packages/schema/src/index.ts** and **packages/schema/src/project.ts** changed together in 6 of 8 commits, inside the schema part.
- **dogfood/godot-smoke/smoke_load_world.gd** and **dogfood/worlds/multi-target-proof.ts** changed together in 7 of 10 commits, inside the dogfood part.
- **packages/editor/src/panels/ImportKitModal.tsx** and **packages/editor/src/panels/SearchOverlay.tsx** changed together in 4 of 6 commits, inside the editor part.
- **packages/editor/src/speed-panel-ui.ts** and **packages/editor/src/store/speed-panel-store.ts** changed together in 4 of 6 commits, inside the editor part.

4 files changed together with their own tests, as expected.

Confidence is low: fewer than 25 source files reach 10 revisions in the window.

Window: 180 days; a pair counts from 3 shared commits, since 12 source files reach 10 revisions; the floor rises to 10 when 25 do.

## What no test touches

Every code part is imported by at least one test.

## Written but never read

- **docs/c0-alignment/export-table.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test) and read by nothing else in this repository.
- **docs/c0-alignment/export-table.md** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test) and read by nothing else in this repository.
- **docs/c0-alignment/fixture-manifest.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test) and read by nothing else in this repository.
- **docs/c0-alignment/fixture-pack.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test) and read by nothing else in this repository.
- **dogfood/godot-smoke/** holds files written by dogfood/run-godot-smoke.ts and read by nothing else in this repository.
- **dogfood/worlds/multi-target-proof.worldforge.json** is written by dogfood/multi-target-export-proof.ts and read by nothing else in this repository.

## Helpers that look duplicated

These are candidates from names and call order, not a judgement.

- **buildFidelityReport** is exported by 3 parts (export-ai-rpg, export-godot and export-unreal); with the same name in this many parts it is most likely a shared contract, not a copy.
- **collectDroppedFieldFidelity** is exported by packages/export-godot/src/field-coverage.ts (export-godot) and packages/export-unreal/src/field-coverage.ts (export-unreal); the two look alike.
- **compareSemVer** is exported by packages/export-godot/src/migrations.ts (export-godot) and packages/export-unreal/src/migrations.ts (export-unreal); the two look alike.
- **convertConnections** is exported by 3 parts (export-ai-rpg, export-godot and export-unreal); with the same name in this many parts it is most likely a shared contract, not a copy.
- **convertDialogues** is exported by packages/export-ai-rpg/src/convert-dialogues.ts (export-ai-rpg) and packages/export-godot/src/convert-dialogues.ts (export-godot); the two look alike.

And 16 more candidates.

## Generated, never hand-edited

- **README.md** has a block written by scripts/sync-version.mjs when run outside CI.
- **docs/c0-alignment/export-table.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/export-table.md** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-manifest.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-pack.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **dogfood/godot-smoke/** holds files written by dogfood/run-godot-smoke.ts.
- **dogfood/worlds/multi-target-proof.worldforge.json** is written by dogfood/multi-target-export-proof.ts.

## Hand-authored

People write .claude/, .github/, assets/ and site/; 3 writes with paths built at run time may land here.

## Where to start

packages/export-ai-rpg/src/cli.ts → packages/schema/src/advisory.ts → packages/schema/src/project.ts → packages/schema/src/spatial.ts → packages/schema/src/visual.ts

Read those in order to follow one run of world-forge-export end to end. This path follows world-forge-export (a command people run) from its entry, since CI runs only tests, scripts that import no code here and checks.

## What this map cannot see

- 10 imports could not be resolved: `dogfood/__tests__/dogfood-runner-exit-codes.test.ts` loads `@ai-rpg-engine/content-schema` when it is installed, which is not declared; `dogfood/export-stage-fixture.ts` imports `@ai-rpg-engine/content-schema`, which is not declared; `dogfood/godot-smoke/smoke_load_world.gd` imports `res://world.tscn`; and 7 more.
- 16 files in editor use syntax the parser cannot read (packages/editor/src/__tests__/speed-panel-c1-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-triggers.test.ts and 13 more), so what they import is not known.
- 3 writes and 5 reads use paths built at run time and are not named here.
- 38 writes go to places this repository does not track, so they are not listed as generated.
- 2 writes and 67 reads go to a path their caller passes, not to this repository.
- 26 writes go to the directory the command is run in (GodotPack/ and UnrealPack/) or a path their caller passes, not to this repository.
- 2 writes and 1 read go to the directory the command is run in (assets and export/), not to this repository.
- 6 commands are built at run time and not followed, 1 of them in tests.
- Statistics confidence is low: fewer than 25 source files reach 10 revisions in the window.

Regenerate with `npx --yes @dogfood-lab/atlas map`.
