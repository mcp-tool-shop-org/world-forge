# world-forge: how it works

Mapped at 2026-12-29 from commit ea04765 by Atlas 1.28.0.

## What this is

17 parts, mostly TypeScript (643 files), JavaScript (8), Astro (5), CSS (3), GDScript (1) and HTML (1). Work enters through 15 doors; the busiest is CI, which reaches 12 parts. It publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/mcp (packages/mcp), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm. It deploys a site to GitHub Pages. People run world-forge-editor, world-forge-export, world-forge-export-godot, world-forge-export-unreal and world-forge-mcp. People import @world-forge/export-ai-rpg, @world-forge/export-godot, @world-forge/export-unreal, @world-forge/mcp, @world-forge/renderer-2d and @world-forge/schema.

## What changed since 2026-12-26 (1bb7c7b)

- CI now also runs e2e/asset-drag-drop.spec.ts, e2e/editor-smoke.spec.ts, e2e/import-roundtrip.spec.ts and 10 more.
- Deploy site to GitHub Pages now also runs site/scripts/verify-site.mjs.
- Release now also runs e2e/asset-drag-drop.spec.ts, e2e/editor-smoke.spec.ts, e2e/import-roundtrip.spec.ts and 9 more.
- dogfood/worlds/multi-target-proof.ts is now also read by packages/export-ai-rpg/src/__tests__/c1-manifest-truth.test.ts.
- dogfood/worlds/salt-road.ts is now also read by packages/export-ai-rpg/src/__tests__/c1-manifest-truth.test.ts.
- dogfood/worlds/sandbox-scale.ts is now also read by packages/export-ai-rpg/src/__tests__/c1-manifest-truth.test.ts.
- And 2 more new writers and readers of places.
- 11 files added and 102 changed content, across 8 parts.

## What comes in

1. **CI.** On a pull request; on a push to main except when only **/*.md, LICENSE or docs/** change; on a schedule (`0 12 * * 1`), Monday at 12:00 UTC; or by hand. Runs scripts/check-pack.mjs, scripts/run-proofs.mjs, scripts/sync-version.mjs and 470 more; checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 310 more.
2. **Release.** When a tag matching `v*` is pushed; or by hand. Runs scripts/check-pack.mjs, scripts/run-proofs.mjs, scripts/sync-version.mjs and 465 more; checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 310 more.
3. **Deploy site to GitHub Pages.** On a push to main touching 10 paths; or by hand. On main, it runs site/scripts/smoke-svgo.mjs, site/scripts/verify-site.mjs, packages/editor/src/ and 4 more; checks packages/export-ai-rpg/src/, packages/export-godot/src/, packages/export-unreal/src/ and 106 more.
4. **OpenSSF Scorecard.** On a `branch_protection_rule` event; on a schedule (`41 4 * * 3`), Wednesday at 04:41 UTC; or by hand. Runs no file this map can see.
5. **@world-forge/mcp** (the package people import). Loads packages/mcp/src/index.ts.
6. **world-forge-mcp** (a command people run). Runs packages/mcp/src/cli.ts.
7. **@world-forge/export-ai-rpg** (the package people import). Loads packages/export-ai-rpg/src/index.ts and packages/export-ai-rpg/src/conformance.ts.
8. **@world-forge/export-godot** (the package people import). Loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts.
9. **@world-forge/export-unreal** (the package people import). Loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more.
10. **@world-forge/renderer-2d** (the package people import). Loads packages/renderer-2d/src/index.ts.
11. **world-forge-export** (a command people run). Runs packages/export-ai-rpg/src/cli.ts.
12. **world-forge-export-godot** (a command people run). Runs packages/export-godot/src/cli.ts.
13. **world-forge-export-unreal** (a command people run). Runs packages/export-unreal/src/cli.ts.
14. **@world-forge/schema** (the package people import). Loads packages/schema/src/index.ts.
15. **world-forge-editor** (a command people run). Runs packages/editor/bin/world-forge-editor.mjs.

## What happens through CI

1. The workflow runs scripts/check-pack.mjs, scripts/run-proofs.mjs and scripts/sync-version.mjs in scripts, 5 files in site, 19 files in dogfood, 9 files in e2e, packages/editor/src/ and packages/editor/vite.config.ts in editor, and 133 files in 6 more parts; it checks 34 files in dogfood, e2e/ in e2e, packages/export-ai-rpg/src/ in export-ai-rpg, packages/export-godot/src/ in export-godot, packages/export-unreal/src/ in export-unreal, and 106 files in 3 more parts.
2. That reaches the repository root (1 file).
3. It writes to README.md, docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json.
4. It uploads coverage to Codecov.

## Who reads the results

- **README.md** is read by scripts/check-pack.mjs, and by 6 tests.
- **docs/c0-alignment/** has no reader in this repository.

## The other doors

**Release** runs scripts/check-pack.mjs, scripts/run-proofs.mjs, scripts/sync-version.mjs and 465 more, checks dogfood/__tests__/, dogfood/chapel-threshold-unreal.ts, dogfood/chapel-threshold.ts and 310 more, reaches the repository root, writes to README.md, docs/c0-alignment/export-table.json, docs/c0-alignment/export-table.md, docs/c0-alignment/fixture-manifest.json and docs/c0-alignment/fixture-pack.json, publishes @world-forge/editor (packages/editor), @world-forge/export-ai-rpg (packages/export-ai-rpg), @world-forge/export-godot (packages/export-godot), @world-forge/export-unreal (packages/export-unreal), @world-forge/mcp (packages/mcp), @world-forge/renderer-2d (packages/renderer-2d) and @world-forge/schema (packages/schema) to npm, and creates a GitHub release.

**Deploy site to GitHub Pages** runs site/scripts/smoke-svgo.mjs, site/scripts/verify-site.mjs, packages/editor/src/ and 4 more and checks packages/export-ai-rpg/src/, packages/export-godot/src/, packages/export-unreal/src/ and 106 more on main, and deploys the site on main.

**OpenSSF Scorecard** runs no file this map can see and uploads a SARIF report to code scanning.

**@world-forge/mcp** (the package people import) loads packages/mcp/src/index.ts and reaches export-ai-rpg, export-godot, export-unreal and schema.

**world-forge-mcp** (a command people run) runs packages/mcp/src/cli.ts and reaches export-ai-rpg, export-godot, export-unreal and schema.

**@world-forge/export-ai-rpg** (the package people import) loads packages/export-ai-rpg/src/index.ts and packages/export-ai-rpg/src/conformance.ts, and reaches schema.

**@world-forge/export-godot** (the package people import) loads packages/export-godot/src/index.ts and packages/export-godot/src/copy-assets-node.ts, and reaches schema.

**@world-forge/export-unreal** (the package people import) loads packages/export-unreal/src/index.ts, packages/export-unreal/src/diff.ts, packages/export-unreal/src/signing.ts and 1 more, and reaches schema.

**@world-forge/renderer-2d** (the package people import) loads packages/renderer-2d/src/index.ts and reaches schema.

**world-forge-export** (a command people run) runs packages/export-ai-rpg/src/cli.ts and reaches schema.

**world-forge-export-godot** (a command people run) runs packages/export-godot/src/cli.ts and reaches schema.

**world-forge-export-unreal** (a command people run) runs packages/export-unreal/src/cli.ts and reaches schema.

**@world-forge/schema** (the package people import) loads packages/schema/src/index.ts.

**world-forge-editor** (a command people run) runs packages/editor/bin/world-forge-editor.mjs.

## What breaks what

- **schema** is imported by 8 parts (dogfood, e2e, editor, export-ai-rpg, export-godot, export-unreal, mcp, renderer-2d) and sits on the path of 13 doors.
- **export-ai-rpg** is imported by 3 parts (dogfood, editor, mcp) and sits on the path of 7 doors.
- **export-godot** is imported by 3 parts (dogfood, editor, mcp) and sits on the path of 7 doors.
- **export-unreal** is imported by 3 parts (dogfood, editor, mcp) and sits on the path of 7 doors.
- **mcp** is imported by no other part and sits on the path of 5 doors.
- **editor** is imported by no other part and sits on the path of 4 doors.
- **renderer-2d** is imported by no other part and sits on the path of 4 doors.
- **the repository root** is imported only from tests, by 1 part (dogfood), and sits on the path of 2 doors.

## What tends to change together

- **packages/mcp/src/__tests__/mcp-server.test.ts** and **packages/mcp/src/server.ts** changed together in 7 of 8 commits, inside the mcp part.
- **e2e/speed-panel-multi-step.spec.ts** and **packages/editor/src/speed-panel-ui.ts** changed together in 4 of 6 commits, though neither part imports the other.
- **packages/editor/src/panels/EntityProperties.tsx** and **packages/editor/src/panels/ObjectListPanel.tsx** changed together in 4 of 6 commits, inside the editor part.
- **packages/editor/src/panels/PresetBrowser.tsx** and **packages/editor/src/panels/ValidationPanel.tsx** changed together in 4 of 6 commits, inside the editor part.
- **packages/editor/src/panels/SearchOverlay.tsx** and **packages/editor/src/panels/ValidationPanel.tsx** changed together in 5 of 8 commits, inside the editor part.

6 files changed together with their own tests, as expected.

Confidence is low: fewer than 25 source files reach 10 revisions in the window.

Window: 180 days; a pair counts from 3 shared commits, since 11 source files reach 10 revisions; the floor rises to 10 when 25 do.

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

- **README.md** has a block written by scripts/sync-version.mjs.
- **docs/c0-alignment/export-table.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/export-table.md** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-manifest.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **docs/c0-alignment/fixture-pack.json** is written by packages/export-ai-rpg/src/__tests__/c0-export-table.test.ts (a test).
- **dogfood/godot-smoke/** holds files written by dogfood/run-godot-smoke.ts.
- **dogfood/worlds/multi-target-proof.worldforge.json** is written by dogfood/multi-target-export-proof.ts.

## Hand-authored

People write .claude/, .github/, .well-known/, assets/ and site/; 14 writes with paths built at run time may land here.

## Where to start

.github/workflows/ci.yml → packages/export-ai-rpg/src/convert-build-catalog.ts → packages/schema/src/advisory.ts → packages/schema/src/project.ts → packages/schema/src/spatial.ts → packages/schema/src/visual.ts

Read those in order to follow one pull request end to end.

## What this map cannot see

- 22 imports could not be resolved: `dogfood/__tests__/ai-rpg-semantic-conformance.test.ts` imports `@ai-rpg-engine/content-schema`, which is not declared; `dogfood/__tests__/ai-rpg-semantic-conformance.test.ts` imports `@ai-rpg-engine/core`, which is not declared; `dogfood/__tests__/ai-rpg-semantic-conformance.test.ts` imports `@ai-rpg-engine/modules`, which is not declared; and 19 more.
- 24 files in editor use syntax the parser cannot read (packages/editor/src/__tests__/speed-panel-c1-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-compat.test.ts, packages/editor/src/__tests__/speed-panel-c2-triggers.test.ts and 21 more), so what they import is not known.
- 14 writes and 26 reads use paths built at run time and are not named here.
- 48 writes go to places this repository does not track, so they are not listed as generated.
- 27 writes and 105 reads go to a path their caller passes, not to this repository.
- 4 writes go to the directory the command is run in (GodotPack/ and export/) or a path their caller passes, not to this repository.
- 3 reads go to the directory the command is run in, not to this repository.
- 26 commands are built at run time and not followed, 18 of them in tests.
- Statistics confidence is low: fewer than 25 source files reach 10 revisions in the window.

Regenerate with `npx --yes @dogfood-lab/atlas map`.
