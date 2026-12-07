# world-forge: how it works

Mapped at 2026-12-07 from commit 30e86f7 by Atlas 1.28.0.

## What this is

15 parts, mostly TypeScript (579 files), JavaScript (6), Astro (5), CSS (3), GDScript (1) and HTML (1). Work enters through 13 doors; the busiest is CI, which reaches 11 parts. It publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm. It deploys a site to GitHub Pages. People run world-forge-editor, world-forge-export, world-forge-export-godot and world-forge-export-unreal. People import @world-forge/export-ai-rpg, @world-forge/export-godot, @world-forge/export-unreal, @world-forge/renderer-2d and @world-forge/schema.

## What changed since 2026-12-07 (82a6e7a)

- CI now also runs dogfood/__tests__/multi-mode-proof.test.ts, packages/editor/vite.config.ts, packages/export-ai-rpg/src/__tests__/watch.test.ts and 1 more.
- CI now also checks dogfood/multi-mode-export-proof.ts.
- CI no longer runs packages/editor/src/__tests__/, packages/editor/src/kits/bundle-migrate.test.ts, packages/editor/src/kits/kit-store-persist.test.ts and 4 more.
- And 8 more changes to doors.
- dogfood/output is now also written by dogfood/multi-mode-export-proof.ts.
- dogfood/output/multi-mode is now written by dogfood/multi-mode-export-proof.ts.
- dogfood/output/multi-mode/* is now written by dogfood/multi-mode-export-proof.ts.
- And 19 more new writers and readers of places.
- 26 files added and 65 changed content, across 13 parts.

## What comes in

1. **CI.** On a pull request; on a push except when only **/*.md, LICENSE or docs/** change; or by hand. Runs scripts/check-pack.mjs, scripts/sync-version.mjs, dogfood/__tests__/chapel-threshold-gap-gate.test.ts and 416 more; checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 269 more.
2. **Release.** When a release is published. Runs scripts/sync-version.mjs, dogfood/__tests__/chapel-threshold-gap-gate.test.ts, dogfood/__tests__/chapel-threshold-unreal-25d-gate.test.ts and 412 more; checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 269 more.
3. **Deploy site to GitHub Pages.** On a push to main touching 10 paths; or by hand. On main, it runs packages/editor/src/, packages/editor/vite.config.ts, site/astro.config.mjs and 2 more; checks packages/export-ai-rpg/src/, packages/export-godot/src/, packages/export-unreal/src/ and 81 more.
4. **OpenSSF Scorecard.** On a `branch_protection_rule` event; on a schedule (`41 4 * * 3`), Wednesday at 04:41 UTC; or by hand. Runs no file this map can see.
5. **@world-forge/export-ai-rpg** (the package people import). Loads packages/export-ai-rpg/src/index.ts.
6. **@world-forge/export-godot** (the package people import). Loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts.
7. **@world-forge/export-unreal** (the package people import). Loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more.
8. **@world-forge/renderer-2d** (the package people import). Loads packages/renderer-2d/src/index.ts.
9. **world-forge-export** (a command people run). Runs packages/export-ai-rpg/src/cli.ts.
10. **world-forge-export-godot** (a command people run). Runs packages/export-godot/src/cli.ts.
11. **world-forge-export-unreal** (a command people run). Runs packages/export-unreal/src/cli.ts.
12. **@world-forge/schema** (the package people import). Loads packages/schema/src/index.ts.
13. **world-forge-editor** (a command people run). Runs packages/editor/bin/world-forge-editor.mjs.

## What happens through CI

1. The workflow runs scripts/check-pack.mjs and scripts/sync-version.mjs in scripts, 14 files in dogfood, packages/editor/src/ and packages/editor/vite.config.ts in editor, 29 files in export-ai-rpg, packages/export-godot/src/__tests__/ in export-godot, and 58 files in 4 more parts; it checks 29 files in dogfood, e2e/ in e2e, packages/export-ai-rpg/src/ in export-ai-rpg, packages/export-godot/src/ in export-godot, packages/export-unreal/src/ in export-unreal, and 81 files in 2 more parts.
2. That reaches the repository root (1 file).
3. It writes to docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json.
4. It uploads coverage to Codecov.

## Who reads the results

- **docs/c0-alignment/** has no reader in this repository.

## The other doors

**Release** runs scripts/sync-version.mjs, dogfood/__tests__/chapel-threshold-gap-gate.test.ts, dogfood/__tests__/chapel-threshold-unreal-25d-gate.test.ts and 412 more, checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 269 more, reaches the repository root, writes to docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json, publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm, and uploads dist-tarballs/*.tgz to the release.

**Deploy site to GitHub Pages** runs packages/editor/src/, packages/editor/vite.config.ts, site/astro.config.mjs and 2 more and checks packages/export-ai-rpg/src/, packages/export-godot/src/, packages/export-unreal/src/ and 81 more on main, and deploys the site on main.

**OpenSSF Scorecard** runs no file this map can see and uploads a SARIF report to code scanning.

**@world-forge/export-ai-rpg** (the package people import) loads packages/export-ai-rpg/src/index.ts and reaches schema.

**@world-forge/export-godot** (the package people import) loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts, and reaches schema.

**@world-forge/export-unreal** (the package people import) loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more, and reaches schema.

**@world-forge/renderer-2d** (the package people import) loads packages/renderer-2d/src/index.ts and reaches schema.

**world-forge-export** (a command people run) runs packages/export-ai-rpg/src/cli.ts and reaches schema.

**world-forge-export-godot** (a command people run) runs packages/export-godot/src/cli.ts and reaches schema.

**world-forge-export-unreal** (a command people run) runs packages/export-unreal/src/cli.ts and reaches schema.

**@world-forge/schema** (the package people import) loads packages/schema/src/index.ts.

**world-forge-editor** (a command people run) runs packages/editor/bin/world-forge-editor.mjs.

## What breaks what

- **schema** is imported by 7 parts (dogfood, e2e, editor, export-ai-rpg, export-godot, export-unreal, renderer-2d) and sits on the path of 11 doors.
- **export-ai-rpg** is imported by 2 parts (dogfood, editor) and sits on the path of 5 doors.
- **export-godot** is imported by 2 parts (dogfood, editor) and sits on the path of 5 doors.
- **export-unreal** is imported by 2 parts (dogfood, editor) and sits on the path of 5 doors.
- **editor** is imported by no other part and sits on the path of 4 doors.
- **renderer-2d** is imported by no other part and sits on the path of 4 doors.
- **the repository root** is imported only from tests, by 1 part (dogfood), and sits on the path of 2 doors.
- **dogfood** is imported by no other part and sits on the path of 2 doors.

## What tends to change together

- **packages/editor/src/panels/PresetBrowser.tsx** and **packages/editor/src/panels/ValidationPanel.tsx** changed together in 5 of 5 commits, inside the editor part.
- **packages/export-unreal/src/diff.ts** and **packages/export-unreal/src/summary.ts** changed together in 5 of 5 commits, inside the export-unreal part.
- **packages/editor/src/panels/PresetBrowser.tsx** and **packages/editor/src/panels/SaveKitModal.tsx** changed together in 5 of 6 commits, inside the editor part.
- **packages/editor/src/panels/SaveKitModal.tsx** and **packages/editor/src/panels/ValidationPanel.tsx** changed together in 5 of 6 commits, inside the editor part.
- **packages/schema/src/index.ts** and **packages/schema/src/project.ts** changed together in 6 of 8 commits, inside the schema part.

6 files changed together with their own tests, as expected.

Confidence is low: fewer than 25 source files reach 10 revisions in the window.

Window: 180 days; a pair counts from 3 shared commits, since 18 source files reach 10 revisions; the floor rises to 10 when 25 do.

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

And 20 more candidates.

## Generated, never hand-edited

- **README.md** has a block written by scripts/sync-version.mjs when run outside CI.
- **docs/c0-alignment/export-table.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/export-table.md** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-manifest.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-pack.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **dogfood/godot-smoke/** holds files written by dogfood/run-godot-smoke.ts.
- **dogfood/worlds/multi-target-proof.worldforge.json** is written by dogfood/multi-target-export-proof.ts.

## Hand-authored

People write .claude/, .github/, assets/ and site/; 9 writes with paths built at run time may land here.

## Where to start

.github/workflows/ci.yml → packages/export-ai-rpg/src/convert-build-catalog.ts → packages/schema/src/advisory.ts → packages/schema/src/project.ts → packages/schema/src/spatial.ts → packages/schema/src/visual.ts

Read those in order to follow one pull request end to end.

## What this map cannot see

- 12 imports could not be resolved: `dogfood/__tests__/dogfood-runner-exit-codes.test.ts` loads `@ai-rpg-engine/content-schema` when it is installed, which is not declared; `dogfood/export-stage-fixture.ts` imports `@ai-rpg-engine/content-schema`, which is not declared; `dogfood/godot-smoke/smoke_load_world.gd` imports `res://world.tscn`; and 9 more.
- 20 files in editor use syntax the parser cannot read (packages/editor/src/__tests__/speed-panel-c1-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-triggers.test.ts and 17 more), so what they import is not known.
- 9 writes and 16 reads use paths built at run time and are not named here.
- 46 writes go to places this repository does not track, so they are not listed as generated.
- 9 writes and 88 reads go to a path their caller passes, not to this repository.
- 9 writes and 1 read go to the directory the command is run in (GodotPack/ and export/) or a path their caller passes, not to this repository.
- 2 reads go to the directory the command is run in, not to this repository.
- 21 commands are built at run time and not followed, 13 of them in tests.
- Statistics confidence is low: fewer than 25 source files reach 10 revisions in the window.

Regenerate with `npx --yes @dogfood-lab/atlas map`.
