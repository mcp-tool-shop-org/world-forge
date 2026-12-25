# World Forge fleet and product audit — 2026-12-25

> Current point-in-time product/engineering audit, not a historical certification.
> Scope: `world-forge`, `ai-rpg-engine`, `facet`, `armature`, and the
> `charter-worlds` workspace (including Hesperia). Source inspection was read-only
> outside `world-forge`; no running process, active fleet worktree, release, or PR
> was modified. World Forge security hardening is tracked separately in PR #101.

## 1. Executive decision

World Forge has a real foundation: a substantial schema, a browser editor,
portable projects and kits, three exporters, deterministic output, structured
fidelity reporting, migrations, an in-memory MCP server, and genuine browser and
engine proofs. It is well past a mockup.

The next increase in value will **not** come from adding more modes, panels, or
raw pass-through fields. It comes from four corrections:

1. **Make project persistence and project switching safe.** Today, recovery and
   save paths can lose the last recoverable copy or mislabel unsaved work.
2. **Separate authoring completeness from runtime completeness.** A schema-valid,
   load-accepted pack is not necessarily a playable world with intended behavior.
3. **Extract shared project-format and mutation contracts.** The editor, MCP, and
   fleet adapters should not each reconstruct World Forge's document shape.
4. **Integrate through narrow, versioned artifacts.** Canon, meshes, motion,
   captures, collision receipts, and visual review belong to their owning tools;
   World Forge should bind them without becoming a 3D/runtime/canon monolith.

Current product posture: **feature-rich beta with strong engineering proofs, but
not yet a safe daily-use production editor or a complete agent authoring loop.**

## 2. Verified World Forge baseline

Baseline source: `main` `f505383`, version `5.3.0`, seven npm packages.

| Check | Result |
|---|---|
| Clean install + `npm run verify` | PASS — 268 test files, 4,025 tests; build and dogfood typecheck |
| `npm run test:e2e` | PASS — 40/40 Chromium browser tests after installing the required Playwright browser |
| `npm run dogfood` | PASS — multi-target, multi-mode, Unreal smoke, AI RPG smoke, and real Godot smoke |
| `node scripts/check-pack.mjs` | PASS — all seven package tarballs |
| `npm run check-version` | PASS when run sequentially — version, 4,025 count, and package versions aligned |
| Coverage-instrumented suite after timeout correction | PASS — 4,025 tests; 78.53% statements, 70.76% branches, 66.39% functions, 79.37% lines |
| Site build | PASS — 14 pages |
| Initial root audit | FAIL — critical Vite, moderate semver, low hono advisories |
| Initial site audit | FAIL — high/moderate parser and DOM dependency advisories |
| PR #101 root/site audits after remediation | PASS — zero reported vulnerabilities in both trees |

Do not run proof gates that write shared fixtures concurrently with the
version-count gate; local concurrent invocation produced false failing nested
runs. Sequential invocation is green. CI already runs these steps sequentially.

Useful existing evidence:

- `docs/c0-alignment/export-table.md`: 389 authored leaf paths — 277 lossless,
  20 approximated, 92 with no AI RPG export channel.
- `packages/export-ai-rpg/src/ENGINE_CONTRACT.md`: live engine dependency and
  hashing assumptions.
- `dogfood/WALKTHROUGH.md` and `scripts/run-proofs.mjs`: target-consumability
  proofs, with the caveat that historical prose is not the current runtime truth.

### Security remediation landed during this audit

PR #101 updates Vite to 6.4.6 and patched semver/hono releases, updates the
Astro/Starlight graph, adds tested SVGO parser overrides and a public-API smoke
test, re-enables bounded Dependabot PRs, and adds a weekly CI dependency audit.
Its follow-up also regenerates Atlas and gives three subprocess tests explicit
coverage-aware time budgets without changing their assertions.

## 3. Fleet ownership map

| Repository | Owns | Must not own inside World Forge | World Forge seam |
|---|---|---|---|
| **World Forge** | `WorldProject`, spatial/game authoring, project/kit envelopes, visual bindings, validation, editor UX, exporter orchestration | Simulation truth, canon adjudication, Blender/Python execution, paid generation | Shared schema, operations, artifact manifests, editor and MCP |
| **ai-rpg-engine** | Deterministic runtime, world state, actions, modules, sidecar protocol, runtime intake/gate | Browser authoring or arbitrary 2D/3D layout semantics | Versioned `ContentPack` + a canonical host factory + play conformance |
| **Charter Worlds** | First-person 3DGS/Living World realization, anchors/splats, Town Audit, Web Player and engine packs | A second independent World Forge project format | Real `.wfproject.json` import and explicit three-way merge policy |
| **Hesperia** | Canon meaning, open questions, record graph, visual contracts, source attribution | Automatic casting, plot/ending selection, invented mechanics | Read-only canon adapter feeding creator-driven `.wfkit.json` |
| **Facet** | Mesh/module generation, texture/rig/capture instruments, geometry evidence | World topology or silent mutation of World Forge IDs/paths | Versioned geometry request + hashed artifact manifest |
| **Armature** | GLB rig/motion adaptation, performance, shots, turnaround rendering, dailies review | 2D world simulation or engine-runtime PMBank consumption | Sidecar-driven eight-direction sprites/portraits and provenance |

A same-named engine destination does not make two products equivalent. World
Forge's Godot/Unreal lanes are 2D/2.5D authoring exports; Charter's outputs are
co-registered first-person 3DGS products.

## 4. Immediate findings for in-flight fleet releases

These belong to their owning repositories. They are called out because the user
reported that releases are in flight; none were changed by this audit.

### 4.1 Facet v0.13.0 worktree — block the advertised import until contained

**P0 security:** imported zone IDs are used in output paths without a safe slug
or resolved-path containment check:

- `_worktrees/facet-two-room-vertical-slice/tools/room_compiler.py:949-1006`
- IDs flow into `slice_dir / room_a_id` and `slice_dir / room_b_id` before writes.

A crafted absolute/parent-path ID can redirect output. Preserve source IDs in
JSON, generate independent safe filesystem slugs, resolve every output, and
require containment beneath the selected root. Add absolute, `..`, separator,
collision, and symlink tests.

**P0 topology fidelity:** the compiler reads the first two zones and forces a
portal even if no source edge connects them. `connections[0].id` is optionally
read even though World Forge `ZoneConnection` has no `id`. The current fixture is
a simplified non-standard envelope, not a real `serializeProject()` bundle.

Also resolve before general availability claims:

- Bare projects are partially recognized; wrapped `.wfproject.json` is not.
- Rectangles, positions, elevations, endpoints, conditions, direction, and extra
  zones are ignored in favor of a fixed two-room layout.
- A sealed-portal test helper exists but the corresponding negative test is
  absent; portal reachability is not equivalent to an unblocked CW wall.
- Keep numeric diagnostics, visual acceptance, and captured-reconstruction proof
  as separate readiness states.

### 4.2 Charter Worlds 1.0 release candidate — fix or downgrade WF claims

**P0 envelope mismatch:** World Forge emits `{ bundleVersion, ..., project }`;
Charter reads only `wf.zones ?? wf.map?.zones`:

- Producer: `packages/editor/src/projects/bundle.ts:32-44,78-118`
- Consumer: `charter-worlds/src/shared/wf-importer.ts:885-893`

A normal `.wfproject.json` can therefore fail with “zero zones.” Existing tests
use a bare hand-authored WorldProject instead of the actual producer envelope.

**P0 re-import data loss:** `mergedRooms = fresh.rooms.map(...)` never emits
existing-only rooms. Studio-created rooms and their assets can disappear rather
than receiving deletion review. See `wf-importer.ts:1460-1537`.

Before advertising the feature at GA:

1. Accept and validate bare WorldProject and real ProjectBundle envelopes.
2. Detect `.wfkit.json` and route/refuse it deliberately.
3. Test a real World Forge 5.3 `serializeProject()` golden through the HTTP route.
4. Choose structural replacement with blocking deletion review, or true
   room-level three-way merge; do not claim blanket “zero-clobber.”
5. Reject wrong-source re-import and preserve style/provenance consistently.

**P1 import fidelity:** starting equipment, exit/connection conditions, entry
gates, typed hazards, transitions, assets, and asset packs lack complete mapping
and drop accounting. Charter-only test fields are not evidence of World Forge
5.3 compatibility. Do not default absent provenance to `5.2.0`.

### 4.3 Hesperia — repair source gates before adapter adoption

- `canon/schemas/validate.py:380-407` prints dangling targets and dependency
  drift but returns failure only for `failures` or stance collisions.
- Multiple `canon_refs` point at files absent from the canonical repository;
  their existence is not validated.
- Candidate and approved plates, and present and absent media, must remain
  distinct. The rustline staging repository currently has a model card, not
  weights.
- The schema README's blanket CC-BY statement conflicts with the root NOTICE's
  per-layer licenses. Use the current per-layer license record in adapters.

### 4.4 Armature PR #54 — treat incoming APIs as incoming

Local main identifies 0.11.0, while public npm/PyPI/latest GitHub release still
identify 0.10.0 at audit time. PR #54 was mergeable but CI was still running.
Do not bind a World Forge adapter to PR-only PMBank inspection or clip scanning
until that release is actually merged and published.

Armature shot-spec annotations beginning with `_` are stripped during dump;
World Forge mappings need an independent sidecar. Its GLB coordinate convention
must never be inferred from World Forge's canvas, dimetric, or Unreal grids.

## 5. World Forge findings

### P0 — Project data safety

#### WF-DATA-1: Recovery marks unsaved work clean and clears its recovery copies

`attemptCrashRecovery()` loads the project and clears autosave/history;
`loadProject()` sets `dirty: false` and also clears those keys. Subsequent
autosave runs only while dirty. A reload without another edit therefore loses
both the recovery path and the unsaved-change warning.

Evidence: `packages/editor/src/store/project-store.ts:848-954,1111-1118,1171-1224`;
the current test at `load-project-safety.test.ts:218-229` locks in deletion.

Required behavior: recovery is a distinct operation from loading a clean file.
Restored work stays dirty, original snapshots survive until confirmed save or
explicit discard, and recover → reload without editing remains recoverable.

#### WF-DATA-2: Malformed autosave can be invisible

Malformed JSON or an invalid envelope makes `hasAutoSaveRecovery()` return false;
the rescue banner only appears when an attempt was made and failed. Users can
land in a new session with no notice that raw rescue data still exists.

Required behavior: model **none / recoverable / needs-rescue** explicitly;
preserve raw bytes, offer download/discard, and search history for a valid
fallback. History currently has no user-facing restore path.

#### WF-DATA-3: Save success and revision are not truthful

The anchor fallback resolves true after dispatching `a.click()` and a timer;
callers then mark clean and clear recovery even though the browser does not
confirm a completed download. File System Access writes also mark current state
clean without checking whether the user edited during the asynchronous write.

Evidence: `packages/editor/src/save-project.ts:59-91,119-170` and
`project-store.ts:1219-1224`.

Required behavior:

- Anchor fallback says “Download triggered,” retains recovery, and stays dirty.
- A monotonically increasing project revision accompanies every mutation.
- Only the exact saved revision may become clean; later edits remain dirty.
- Blocked download and edit-during-save receive real browser tests.

### P0/P1 — Runtime truth and semantic safety

#### WF-RUNTIME-1: There is no canonical standalone authored-world host

The stock sidecar is a host-overlay preview: host ruleset/modules/player and
parts of its graph survive. `applyContentPack` alone does not construct an
Engine, select modules, or register profiles, and runs the strict gate only when
asked. Engine `ok: true` is not a drop-free verdict.

A canonical Node host should:

1. Load and cross-reference validate.
2. Extract session content before Engine construction.
3. Construct declared modules and resolve actual module/profile IDs.
4. Run the load gate with the correct manifest.
5. Apply content with standard channels and resolved AI profiles.
6. Return an import-completeness ledger and explicit playable/not-playable state.

Keep this Node-only host behind a separate entry point or package so the current
browser-safe exporter remains browser-safe.

#### WF-RUNTIME-2: Honest reporting does not make a wrong mapping safe

Examples already documented by the exporter include:

- district `safety -> surveillance`, although the meanings can invert;
- item `hidden -> contraband`, turning map visibility into economic illegality;
- schema-legal `consumable -> trinket`, with no consumable behavior;
- unresolved faction IDs degrading to a literal `faction:UNKNOWN` tag.

These should not all share the same default production-ready path. Define an
explicit semantic policy: preserve, approximate with author consent, drop with a
ledger, or block. Runtime-semantic corruption should fail closed by default;
legacy behavior, if retained, needs a named opt-in.

Engine 4.1.1 also reports conditional placements but places them
unconditionally. World Forge must not claim those conditions are enforced;
resolve before export, mark unsupported, or block affected runtime profiles.

#### WF-RUNTIME-3: Conformance needs published lower-bound and latest lanes

The lockfile currently tests engine 4.0.0 while the published fleet line is
4.1.1. Test both the lowest supported and latest published 4.x packages. For
each, generate a fresh editor pack and prove load, standalone boot, first legal
action, movement, round advancement, save/load, and drop-ledger expectations.
The current proofs are valuable but do not constitute that matrix.

### P1 — Shared contracts and agent authoring

#### WF-CONTRACT-1: The real project envelope lives in the editor

`ProjectBundle` and `serializeProject()` live in
`packages/editor/src/projects/bundle.ts`; `@world-forge/editor` is an app/CLI,
not a clean library contract. MCP cannot naturally reuse the envelope, and both
Facet and Charter have guessed narrower shapes.

Move/enforce the following in a shared, browser-pure module (the schema package
is the natural owner unless dependency boundaries argue otherwise):

- `ProjectBundle` and `KitBundle` envelope types and versions;
- runtime discriminants and guards for bare project, project bundle, kit, export
  result, and target packs;
- canonical serialization/parse behavior and compatibility policy;
- producer-generated golden fixtures for every consumer repository.

#### WF-AGENT-1: Current MCP is a safe compiler, not an authoring workspace

The seven tools are genuinely useful for scaffold/validate/inspect/export, and
their zero-disk/shell/network boundary is worth preserving. But an agent must
move an entire WorldProject back and forth for every conceptual edit, and there
is no shared domain-mutation API between MCP and the editor.

Extract pure operations from the 1,800+ line Zustand project store into shared
commands with validation, deterministic ID policy, revision IDs, and atomic
undo equivalents. Use the same operations in UI and MCP rather than creating a
second implementation.

Add an **opt-in in-memory workspace mode** so the default seven-tool pure server
remains unchanged. Suggested workspace loop:

1. `open_world` / `create_workspace` -> opaque handle + revision.
2. `get_world_slice` / `inspect_workspace` -> bounded reads.
3. `apply_world_operations` -> validated commands + expected revision.
4. `diff_workspace` -> semantic change summary.
5. `export_workspace` -> selected artifacts and fidelity/readiness ledger.

New mutations need truthful annotations (`readOnlyHint: false`); delete operations
need explicit destructive semantics. No filesystem or process execution is
required for this loop.

#### WF-AGENT-2: Export responses duplicate large payloads

The starter dungeon's approximate in-process response sizes were:

| Target | Generated file text | Combined pack + file-map response | Duplication ratio |
|---|---:|---:|---:|
| AI RPG | 8.6 KB | 15.8 KB | 1.84x |
| Godot | 35.8 KB | 59.7 KB | 1.67x |
| Unreal | 8.9 KB | 17.4 KB | 1.95x |

This excludes the additional cost of pretty-printing and escaping JSON inside an
MCP text block. Large projects will amplify it.

Preserve the existing default for compatibility, but add artifact selection,
summary-only handles, per-file retrieval, output schemas, and structuredContent.
Workspace exports should default to a receipt rather than duplicating every
artifact and pack.

#### WF-AGENT-3: Discovery should describe more than three export targets

Add machine-readable authoring modes, closed vocabularies, operation catalogs,
project/kit format descriptors, and current compatibility policy. MCP resources
and a guided authoring prompt are appropriate once the operation contract exists;
do not add documentation-only tools that merely restate stale Markdown.

### P1 — Editor workflow completeness

1. **Non-destructive Load:** arbitrary `{}` currently falls through to a
   WorldProject, is normalized into an empty default project, and can replace the
   workspace without Import's preview. Require positive format evidence, stage
   validation/normalization effects, and confirm before replacement.
2. **Project-boundary reset:** active tile/prop/tool/kit/export state can leak
   into a different project. A stale prop can create invisible placements and a
   stale kit can be emitted as false provenance. Centralize reset/reconciliation.
3. **Conditional tabs:** dismissing Guide or clearing Import/Diff can leave an
   active panel whose tab no longer exists. Reconcile active tab and sidebar
   state centrally.
4. **Real asset workflow:** asset drag data is emitted but Canvas has no drop
   handler; image-backed tilesets cannot be authored end-to-end; failed images
   silently become fallback colors; Scene Preview renders labels rather than
   actual imagery.
5. **Keyboard authoring:** core object creation and coordinate editing remain
   pointer-dependent. Documentation cites numeric geometry controls that the
   mounted zone/spawn inspectors do not expose. Add form-based add/edit flows and
   a keyboard spatial cursor where useful.
6. **Basic canvas correctness:** unassigned zones use `'#888'` plus alpha,
   producing invalid colors such as `#88810`/`#888ff`; use the shared color helper
   and test the actual canvas drawing calls.
7. **Dead/misleading controls:** implement asset drop and renderer diagnostics or
   remove the affordances. The Pixi diagnostics overlay does not describe the
   editor's separate Canvas2D renderer.

### P2 — UX, accessibility, and maintainability

- Objects omits props, tiles, markets, stations, buildings, hubs, and strongholds;
  filtered empty results are blank; item clicks select the parent zone.
- Global Search is substring matching while docs promise fuzzy/relevance scoring.
- Dependency navigation often opens a tab without selecting/framing the offender.
- Structural “ready to export” wording ignores later target-specific blockers;
  export live regions and active-target labels are inconsistent.
- Initial Shift+Tab from the modal card can escape the focus trap.
- Canvas needs `ResizeObserver` and capped device-pixel-ratio scaling.
- Autosave history writes unchanged idle snapshots and has no restore UI.
- Fresh-session docs say Chapel auto-loads; the actual and tested UX is a welcome
  card with one-click Chapel. Prefer correcting the docs.
- Browser Godot download versus CLI runnable-project output needs clearer CTA
  separation. Add reduced-motion handling to the editor.
- `Canvas.tsx` (~2,431 lines), `validate.ts` (~2,147), `project-store.ts`
  (~1,861), and `SpeedPanel.tsx` (~1,834) are concentration risks. Split by
  interaction/domain while extracting shared operations, not by cosmetic moves.
- The production entry chunk is ~1.28 MB minified / 335 KB gzip. Static and
  dynamic imports of the same AI RPG barrel defeat intended splitting. Profile
  first, then split exporters and secondary panels by workflow.

## 6. Recommended target architecture

```text
Hesperia canon / visual contracts
        │ read-only, creator-selected
        ▼
World Forge canon adapter → .wfkit.json
        │
        ▼
WorldProject + shared project/kit envelopes
        │
        ├── shared pure operations ── Editor ── MCP workspace
        │
        ├── AI RPG exporter → Node host → standalone play conformance
        ├── Godot/Unreal 2D/2.5D exporters → existing engine proofs
        ├── Facet request → hashed geometry/capture evidence manifest
        ├── Armature request → directional sprites/performance provenance
        └── .wfproject.json → Charter 3DGS/Living World realization
```

Preferred implementation boundaries:

- **`@world-forge/schema`:** canonical document and shared envelopes/guards.
- **A pure operations module/package:** mutations, IDs, revisions, command
  validation, and deterministic fixtures shared by editor and MCP.
- **A Node-only AI RPG host entry point:** runtime assembly and play proofs;
  never imported into the browser editor.
- **External artifact manifests:** content hashes, units/coordinates, tool and
  schema versions, license/attribution, source mapping, engineering gates, and a
  separate human visual-review state.
- **A separately permissioned local worker:** any Python, Blender, filesystem,
  network, long-running, or paid work. Never place these behind the existing
  pure/read-only MCP annotations or static editor server.

Start with sidecars and adapters. Do not add GLB/PMBank/capture fields to core
`WorldProject` or widen `AssetKind` until a real vertical slice proves the need.
Do not place GLBs in `imagePath` or describe diagnostic reports as visual proof.

## 7. Delivery sequence

### Wave 0 — Security and gate integrity (PR #101)

- Dependency remediation, Dependabot, scheduled audits, SVGO smoke, Atlas, and
  coverage-time reliability.
- Merge only after both Node versions, site, and browser CI pass.

### Wave 1 — Data safety before features

- Recovery state machine, revisioned save semantics, truthful download fallback.
- Non-destructive Load, project-boundary reset, conditional-tab reconciliation.
- Production browser journeys for recovery, blocked save, edit-during-save,
  malformed/history-only recovery, and project switching.

**Exit criterion:** no tested path can silently discard the last recoverable copy
or mark a newer unsaved revision clean.

### Wave 2 — Public formats and playable runtime truth

- Shared project/kit envelopes and real producer goldens.
- Node-only standalone AI RPG host and explicit import-completeness policy.
- Published lower-bound/latest engine conformance.
- Semantic mapping policy; replace meaning-changing defaults with consent,
  explicit drops, or blocks.

**Exit criterion:** one newly authored non-fixture world passes authoring,
standalone boot, a legal action, movement, save/load, and an honest drop ledger.

### Wave 3 — Agent authoring loop

- Extract shared pure operations; add opt-in revisioned MCP workspaces.
- Bounded reads/writes, selected artifacts, structured output, semantic diffs,
  operation/format discovery, and client examples.
- Preserve the default stateless seven-tool server and its security boundary.

**Exit criterion:** an agent can create, iteratively edit, validate, diff, and
export a world by handle without resending the full project per edit or executing
filesystem/shell/network operations.

### Wave 4 — Complete the human authoring workflow

- Asset/media and image-backed tileset flow; real drop targets and error states.
- Keyboard object creation/editing, modal focus correction, accessible status and
  dynamic canvas summaries, reduced motion.
- Canvas color/DPI/resize fixes; complete Objects/Search/dependency navigation.
- Production-subpath, narrow viewport, high-DPI, Firefox/WebKit, and axe coverage.
- Split oversized interaction modules and profile/split the production bundle.

### Wave 5 — Fleet vertical slices

1. **Charter:** real `.wfproject.json` golden, complete fidelity, safe re-import.
2. **Hesperia:** validated read-only canon index → creator-driven kit; preserve
   open-question refusals, record provenance, per-layer licenses, and media state.
3. **Facet:** explicit connected-pair geometry request, safe paths, named units,
   and hashed returned evidence. Generalize only after that slice is correct.
4. **Armature:** one entity → shared-scale eight-direction PNG set → existing
   sprite/presentation bindings. Pin only published Armature APIs.

Each slice needs a source-hash staleness test and a real consumer play/open proof.
Do not ship all four adapters simultaneously before one proves the manifest
contract is reusable.

## 8. Product metrics that matter

Replace test-count-driven success with:

- **Recovery safety:** zero last-copy losses in the persistence journey matrix.
- **Time to first valid world:** blank/welcome to saved, validated project.
- **Time to playable:** authored edit to observed runtime/client behavior.
- **Runtime completeness:** required content paths played, not merely present in
  exported JSON; unsupported paths explicitly consented or blocked.
- **Agent efficiency:** payload bytes and round trips per validated edit; stale
  revision conflicts detected rather than overwritten.
- **Authoring accessibility:** every core create/edit/save/export journey works
  without a pointer and exposes correct announcements/focus.
- **Fleet portability:** every artifact carries source/output hashes, units,
  versions, licenses, and visual-review state where applicable.
- **Adoption proof:** a human or external coding team uses the handoff to open or
  ship something real; generated artifacts alone do not count.

## 9. Explicit non-goals for this expansion

- No Python/Blender/render/paid-network execution in the pure MCP server.
- No second simulation runtime inside World Forge.
- No third independent World Forge→AI RPG mapping in Charter or another adapter.
- No automatic resolution of canon open questions or automatic casting of every
  character record.
- No treating source paths, measurement config hashes, or timestamps as portable
  content identity.
- No claiming visual acceptance from geometric/numeric tests alone.
- No new quest/3D/plugin system ahead of a concrete consumer requirement.

## 10. Bottom line

Keep the schema, fidelity ledgers, exporters, real engine proofs, and pure MCP
boundary. Fix data safety first, publish the real document/operation contracts,
and make “plays correctly” a distinct gate from “exported successfully.” Then add
agent workspaces and fleet adapters through those shared contracts. That sequence
turns World Forge from a broad authoring prototype into dependable infrastructure
for both users and agents.
