---
title: Editor Workflow
description: Step-by-step guide to authoring worlds in the editor
sidebar:
  order: 4
---

The World Forge editor is a React web app that provides a visual authoring surface for 2D and 2.5D world projects. Follow the steps below to go from a blank canvas or starter kit to a validated export for Godot 4, AI RPG Engine, or Unreal Engine 5.

## 0. Choose an Authoring Mode

When creating a new project (via the Template Manager), choose an **authoring mode** that matches your world's scale. The mode picker appears in the wizard alongside genre selection.

| Mode | Best For | Grid | Tile |
|------|----------|------|------|
| Dungeon | Rooms, corridors, caves | 30×25 | 32 |
| District / City | Neighborhoods, wards | 50×40 | 32 |
| Region / World | Continents, kingdoms | 80×60 | 48 |
| Ocean / Sea | Harbors, shipping lanes | 60×50 | 48 |
| Space | Stations, star systems | 100×80 | 64 |
| Interior | Cabins, single buildings | 20×15 | 24 |
| Wilderness | Trails, camps, forests | 60×50 | 48 |

Mode is orthogonal to genre — a cyberpunk dungeon and a fantasy ocean are both valid. Mode governs grid defaults, connection vocabulary, preset filtering, guide wording, advisory validation suggestions, and **smart defaults** for object creation. The current mode is visible in the **top bar** (badge next to project name) and **status bar**.

### Mode-Aware Defaults

When creating objects, the editor uses mode-appropriate defaults so new content matches the world's scale immediately:

| Default | Dungeon | Ocean | Space | Wilderness |
|---------|---------|-------|-------|------------|
| Connection kind | door | channel | docking | trail |
| Entity role | enemy | enemy | npc | enemy |
| Encounter type | patrol | patrol (with `pirate` in suggested list) | patrol (with `pirate` in suggested list) | patrol |
| Zone name pattern | Chamber N | Waters N | Sector N | Area N |

The Connection Properties dropdown reorders all 12 connection kinds by mode relevance — the mode's primary kinds appear first, with remaining kinds in an "Other" section. Encounter Properties shows a datalist of mode-suggested encounter types. Zone Properties displays clickable tag chips from the mode profile's suggested tags.

## 1. Paint Zones

Select the **Zone** tool from the tool palette. Click and drag on the canvas to create rectangular zones. Each zone represents a distinct area in your world — a room, corridor, courtyard, or cave.

Zone properties you can set:

- **Name and description** — what the player sees
- **Tags** — `indoor`, `outdoor`, `safe`, `dangerous`, `hidden`, etc.
- **Light and noise** — ambient levels (0-10 scale)
- **Hazards** — environmental dangers like `crumbling-floor` or `toxic-spores`
- **Interactables** — objects players can inspect or use
- **Exits** — labeled transitions to other zones

### World-Level Strata, Hazards & Loot Tables (Map Tab)

Project-wide **Vertical Strata** (`StrataPanel`), **Typed Hazards** (`HazardLibraryPanel`), and **Loot Tables** (`LootTablePanel`, nested inside `HazardLibraryPanel`) also live on the right sidebar's **Map** tab rather than in separate tabs. Because selecting any canvas object swaps the **Map** tab to that object's inspector (and the Entity tool shows `EntityProperties`), these three panels **only render when nothing is selected and the active tool is not `entity-place` (`E`)**:

1. Open the **Map** tab in the right sidebar.
2. Press **Escape** to clear any active zone, connection, entity, landmark, spawn, encounter, or multi-object selection.
3. If the Entity tool (`E`) is active, press **V** (Select) so the deselected world-level panels appear.

## 2. Connect Zones

Select the **Connection** tool. Click zone A, then click zone B to draw a connection. Connections can be:

- **Bidirectional** — players can travel both ways (default)
- **One-way** — players can only travel in one direction

Connections automatically update each zone's neighbor list. The validator checks that neighbors are symmetrical for bidirectional connections.

### Selecting & Editing Connections

In **Select** mode, click any connection line to select it. Selected connections are highlighted in blue. The **Connection Properties** panel appears in the sidebar with:

- **From / To** — read-only zone names
- **Label** — optional display label; labels appear at the line midpoint when zoomed in above 30%
- **Kind** — semantic path type: Passage (default), Door, Stairs, Road, Portal, Secret, Hazard, Channel, Route, Docking, Warp, or Trail. Each kind has a distinct visual style on the canvas (color and dash pattern). The available kinds vary by authoring mode — ocean projects emphasize Channel and Route, space projects use Docking and Warp, wilderness uses Trail
- **Bidirectional** — checkbox toggle; non-bidirectional connections show an arrowhead on the canvas
- **Condition** — optional condition string (e.g. `has-tag:chapel-key`); conditional connections render as dashed lines. Condition dashing takes priority over kind dashing
- **Swap Direction** — reverses the from/to direction (non-bidirectional only)
- **Delete** — removes the connection

Connection lines are edge-anchored — they connect at zone edges via ray-rectangle intersection rather than zone centers. This produces cleaner routing, especially after zone resize. Connections are also listed in the **Objects** tab (with kind badges) and indexed in **Ctrl+K** search (searchable by kind name).

Press **Delete** or **Backspace** with a connection selected to remove it. Undo restores the connection in one step.

## 3. Create Districts

Open the **District** panel in the left sidebar. Create districts to group zones into logical regions — a chapel grounds, crypt depths, market quarter, etc. Click the expand arrow on any district to access the full region editor.

District properties:

- **Zone membership** — which zones belong to this district; select zones and click "Assign" to add them
- **Controlling faction** — which faction holds this territory
- **Base metrics** — 4 range sliders: commerce, morale, safety, stability (0-100)
- **Tags** — comma-separated freeform tags (e.g. `sacred`, `underground`)
- **Economy profile** — supply categories and scarcity defaults (key=value per line)

### Faction Presences

The expanded district panel includes a **Faction Presences** sub-section listing all factions that operate in the district. Each faction entry has:

- **Influence** — range slider (0-100) for faction control strength
- **Alert level** — range slider (0-100) for faction readiness
- **Remove** — delete the faction from this district

Click **+ Faction** to add a new faction presence to the district.

### Pressure Hotspots

The **Pressure Hotspots** sub-section lists zones in the district where world pressures are more likely to trigger. Each hotspot has:

- **Type** — the pressure event type (e.g. `undead-surge`, `bandit-raid`)
- **Probability** — base trigger probability (0-1)
- **Tags** — freeform tags for filtering

Click **+ Hotspot** to add a new pressure hotspot (placed in the first zone of the district).

### Removing Districts

Click **Remove District** at the bottom of the expanded panel. This deletes the district and clears `parentDistrictId` from all affected zones — the zones themselves are preserved.

District name labels appear as muted large text at the centroid of each district's zones when zoomed above 25%.

## 4. Place Encounters

Select the **Encounter** tool (or use the encounter-place tool). Click on any zone to place an encounter anchor — a point where encounters can trigger during gameplay.

Encounters appear as red diamond markers at the zone center on the canvas. Multiple encounters in the same zone are offset horizontally to remain distinguishable. The marker color varies by encounter type:

| Type | Color |
|------|-------|
| Boss | Bright red (#f85149) |
| Ambush | Orange (#d29922) |
| Patrol | Muted yellow (#8b8422) |
| Default | Red (#da3633) |

Click an encounter to select it. The **Encounter Properties** panel appears with:

- **ID** — read-only identifier
- **Zone** — read-only zone name
- **Encounter Type** — text input (boss, patrol, ambush, etc.)
- **Enemy IDs** — comma-separated entity references
- **Probability** — trigger probability (0-1)
- **Cooldown Turns** — turns before the encounter can trigger again
- **Tags** — comma-separated freeform tags
- **Delete** — remove the encounter

Encounters are also listed in the **Objects** tab (red "Enc" badges under each zone) and indexed in **Ctrl+K** search (searchable by type, ID, and zone name).

## 5. Place Entities

Select the **Entity** tool. Click on a zone to place an entity. Choose a role:

| Role | Engine Type | Default Tags |
|------|------------|--------------|
| NPC | npc | — |
| Enemy | enemy | hostile |
| Merchant | npc | merchant, trader |
| Quest Giver | npc | quest-giver |
| Companion | npc | recruitable, companion |
| Boss | enemy | hostile, boss, elite |

Entity properties include stats (vigor, instinct, will), resources (hp, stamina), AI profile, faction, tags, and custom metadata for companion abilities or personal goals.

## 6. Manage Assets

Open the **Assets** tab in the right sidebar. Click **+ Add Asset** to register a media file in your project's asset manifest. Each asset has:

- **Kind** — `portrait`, `sprite`, `background`, `icon`, or `tileset`
- **Label** — display name
- **Path** — relative file path or URI to the media file
- **Version** — optional version string
- **Tags** — freeform tags for filtering

Once assets are registered, bind them to world objects:

- **Zones** — drag a `background` asset card directly from the **Assets** tab onto a zone on the canvas (`Ctrl+Z` reverts in one step), or select a zone and choose a background or tileset from the asset dropdowns in Zone Properties
- **Entities** — assign portrait and sprite assets to entity placements
- **Items & Landmarks** — assign icon assets to item placements and landmarks (inspectors surface an inline **Missing Asset** repair notice whenever a bound asset ID is missing or deleted)

### Asset Packs

Group related assets into named, versioned packs for portability. Click **+ Add Pack** to create a pack with a label, version, description, tags, theme, license, and author. Then assign assets to packs using the Pack dropdown on each asset card.

Use the **Group** checkbox to view assets organized by pack, with an "Unassigned" section for loose assets. The validator warns about orphaned packs (packs with no assets) and checks that all pack references are valid.

The validator checks that all asset references point to existing assets of the correct kind. The Assets tab shows an orphan count for unreferenced assets.

## 7. Canvas Viewport

The canvas uses a real camera model with pan and zoom. All content is drawn in world coordinates and projected through a viewport transform.

### Navigation

| Action | Input |
|--------|-------|
| Pan | Right-click drag, Spacebar + drag, or middle-mouse drag |
| Zoom | Mousewheel (anchored to cursor position) |
| Fit all content | Click **Fit** in viewport controls |
| Center on selected zone | Click **Center** in viewport controls |
| Center on any zone | Double-click a zone on the canvas |
| Reset to origin at 100% | Click **Reset** in viewport controls |

The viewport auto-fits all content once on initial Canvas mount (when zones are present), so initial zones are framed in view; click **Fit** in the viewport controls after loading another project.

### Minimap

A 200×150px minimap overlay sits in the bottom-right corner of the canvas. It shows a scaled-down view of all zones with the current viewport highlighted. Click anywhere on the minimap to jump the camera to that position. Toggle the minimap from the tool palette.

### Viewport Culling

Objects outside the visible viewport (plus a 64px margin) are not rendered, improving performance on large projects. Culling is automatic and transparent — objects reappear as you pan or zoom to include them.

### Performance Stats

Toggle the performance overlay from the tool palette to see object count, render time, and current zoom level. Useful for diagnosing slow canvases on large projects.

### Context Menu

Right-click any object (or empty canvas) for a context menu with up to 7 matching actions: Edit Properties, Delete, Duplicate, Assign District, Set Elevation, and context-specific operations like "Connect From Here", "Place Entity Here", "Place Encounter Here", or "Swap Direction".

### Per-Object Visibility

Hide individual objects (zones, entities, landmarks, etc.) to declutter the canvas while working on specific areas. Hidden objects are dimmed in the Objects tab and excluded from canvas rendering and hit-testing. Visibility state persists in localStorage across sessions. Use **Show All** in the tool palette to restore everything.

### Connection Preview

When using the Connection tool, a dashed cyan line follows your cursor from the source zone to the current mouse position, giving visual feedback before you click the target zone.

### Theme Toggle

Click the moon/sun icon in the top bar to switch between dark and light themes. The preference is persisted in localStorage.

### Viewport Controls

The **Viewport** section in the tool palette provides:

- **+/-** buttons — step zoom in/out by 10%
- **Percentage** — current zoom level (10% to 500%)
- **Fit** — frame all project content in the canvas
- **Center** — frame the selected zone (disabled when no zone selected)
- **Reset** — return to origin (0,0) at 100% zoom

### Legibility

Zone labels have dark background pills for readability at any zoom level. Line widths, entity markers, landmark diamonds, and spawn squares are zoom-compensated so they maintain a consistent screen size. Selected zones show brighter fills, thicker borders, and white label text.

## 8. Selection & Editing

The canvas supports rich selection and spatial editing workflows for working with multiple objects at once.

### Selecting Objects

| Action | Input |
|--------|-------|
| Select one object | Click it |
| Add to selection | Shift + click |
| Box select | Click and drag a rectangle (select tool) |
| Select all | Ctrl+A |
| Deselect all | Escape |

Hit priority when clicking: spawns > encounters > landmarks > entities > connections > zones. If objects overlap, repeated clicks at the same spot cycle through all hits — no need to move objects out of the way.

### Moving & Duplicating

Drag any selected object (or group) to reposition it. A 3px dead-zone prevents accidental moves. All moves are atomic — one undo step reverts the entire drag.

Press **Ctrl+D** to duplicate the current selection. Duplicates appear offset by 2 grid cells with remapped IDs, `(copy)` name suffixes, and preserved district membership. Connections between co-selected zones are duplicated; connections to non-selected zones are dropped. Duplicated spawns are always non-default.

### Aligning & Distributing

When 2+ objects are selected, the **Selection Actions** panel appears in the right sidebar with layout tools:

**Align** (6 operations) — move all selected objects so a shared edge or center line matches:

| Button | Effect |
|--------|--------|
| Left | All left edges align to the leftmost object |
| Center H | All horizontal centers align to the selection's center |
| Right | All right edges align to the rightmost object |
| Top | All top edges align to the topmost object |
| Center V | All vertical centers align to the selection's center |
| Bottom | All bottom edges align to the bottommost object |

**Distribute** (2 operations, requires 3+ objects) — space objects evenly between the first and last:

- **Horizontal** — even spacing along the X axis
- **Vertical** — even spacing along the Y axis

The first and last objects (by center position) stay in place; intermediate objects are repositioned. All results snap to integer grid coordinates.

Zones align by bounding box edges. Point objects (entities, landmarks, spawns) align by their grid position. Mixed-type alignment is supported — you can align a landmark to the left edge of a group of zones.

Entities without explicit grid coordinates (those positioned relative to their zone) are materialized with explicit coordinates when aligned. This is reversible via undo.

### Snapping & Guides

When **Snap to Objects** is enabled (on by default), dragging selected objects near the edges or centers of non-selected objects will snap to alignment.

| Snap Target | What Snaps |
|-------------|-----------|
| Zone left/right edges | Selection left/right edges |
| Zone top/bottom edges | Selection top/bottom edges |
| Zone center-x/center-y | Selection center-x/center-y |
| Point object positions | Selection edges |

X and Y axes snap independently — you can snap horizontally without affecting vertical position. The snap radius is 1 grid cell: when any selection edge is within 1 cell of a target, it snaps to exact alignment.

**Visual feedback during drag:**

- **Drag preview** — selected objects render at their snapped position in real-time, not their original position
- **Guide lines** — cyan dashed lines appear at snap alignment positions, spanning from the selection to the target object
- **Connection preview** — zone connections follow dragged zones during drag

Toggle snapping off in the Layers section of the tool palette to drag freely without snap behavior.

### Resize Handles

When exactly one zone is selected, 8 resize handles appear — 4 at corners and 4 at edge midpoints. Drag any handle to reshape the zone:

| Handle | Effect |
|--------|--------|
| Corner (nw/ne/sw/se) | Resize both width and height simultaneously |
| Edge (n/s/e/w) | Resize one axis only — the other stays fixed |

Zones cannot be resized below 2×2 grid cells (the same minimum as zone painting). During resize, the moving edge snaps to nearby objects when **Snap to Objects** is enabled, and guide lines appear at snap positions. The cursor changes to a directional resize arrow when hovering over a handle.

Resize is atomic — one drag produces one undo step. Press Escape during a resize drag to cancel without applying changes.

### Batch Operations

The Selection Actions panel also includes zone-specific batch operations when zones are in the selection: assign all to a district, add a tag, or delete selected zones.

### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Escape | Deselect all (reveals project-level Strata, Hazard Library, and Loot Tables on the **Map** tab when not using the Entity tool) |
| Delete | Delete selected objects |
| Ctrl+A | Select all objects |
| Ctrl+C | Copy selection to clipboard |
| Ctrl+V | Paste from clipboard (with ID remapping and offset) |
| Ctrl+D | Duplicate selection |
| Ctrl+K | Open search overlay |
| Ctrl+S | Save project (reuses the last file handle when the browser supports it) |
| Ctrl+Z | Undo (bound in HOTKEY_BINDINGS; KeyZ without Ctrl is the zone tool) |
| Ctrl+Shift+Z | Redo |
| Arrow keys | Nudge selected objects by 1 grid cell (Shift = 5×) |
| Enter | Open properties for the selected object (switches to the Map tab and expands the right sidebar if collapsed) |
| P | Apply preset to selected district/zone |
| Shift+P | Save current selection as preset |
| V | Switch to Select tool |
| Z | Switch to Zone tool |
| C | Switch to Connection tool |
| E | Switch to Entity tool |
| L | Switch to Landmark tool |
| S | Switch to Spawn tool |
| T | Switch to Tile paint tool |
| O | Switch to Prop place tool |
| N | Switch to Encounter place tool |
| I | Switch to Item place tool |
| Double-click | Select object and open its details panel |
| Q (configurable) | Open Speed Panel at the pointer over the canvas (or at selection/centre when canvas is focused) |
| Double-right-click | Upgrade the compact right-click menu into the Speed Panel in place |

Tool-switching keys (V/Z/C/E/L/S/T/O/N/I) are bare single keys with no modifier. They are ignored when focus is in a text input, so typing in property fields or search never triggers a tool switch.

### Undo/Redo Labels

Each undo entry carries a descriptive action label (e.g., "Move 3 zones", "Delete entity", "Assign district"). The undo/redo buttons in the toolbar show count badges and tooltip labels so you can see what you're undoing before clicking.

### Auto-Save

The editor auto-saves your project to localStorage every 30 seconds (throttled — only writes when changes exist) and flushes on tab hide/unload. Up to 3 recovery versions are retained. On startup, if an auto-save is present, the editor restores it automatically and displays a toast notification (or leaves a corrupted auto-save in place and shows an error toast). An unsaved-changes guard (`beforeunload`) prevents accidental tab closure.

### Storage, Save Fallback & Recovery

- **Browser `localStorage` (~5 MB origin cap):** All client-side persistence shares one browser origin quota (~5 MB in most browsers; restricted or cleared on window close in private/incognito modes):
  - Crash recovery: `wf-autosave` (latest dirty snapshot) and `wf-autosave-history` (rolling 3-snapshot ring), both retained after recovery and cleared only after a confirmed File System Access **Save** (`Ctrl+S`) or an explicit New/Load discard. Unchanged recovered/dirty snapshots are not rewritten or appended to history again.
  - Reusable libraries: `world-forge-kits` (custom starter kits embedding full `WorldProject` copies), `world-forge-templates`, and `world-forge-presets`
  - UI & command state: `wf.speedPanel.v2`, `wf.speedPanel.options.v1`, `wf-hidden-ids`, `wf-recent-searches`, `wf-theme`, and `wf-show-elevation`
- **Quota exhaustion & 4.5 MB oversize guard:** Tile-dense worlds or multiple custom kits can fill the ~5 MB origin cap. If a single serialized auto-save exceeds **4.5 MB**, auto-save suspends and displays a persistent banner (`Project too large for auto-save — Click Save in the top bar (Ctrl+S)`). If `localStorage.setItem` throws `QuotaExceededError`, the editor rolls `wf-autosave` and `wf-autosave-history` back transactionally and shows a red alert banner. **To back up immediately and free space:** press **Ctrl+S** (**Save**) or use **Export → Export Project Bundle** (`.wfproject.json`, no validation gate), then export custom kits to `.wfkit.json` files and delete unused custom kits from the Template Manager.
- **Rescuing or clearing a stuck corrupted auto-save:** recovery never deletes the raw slots. Malformed JSON, an invalid envelope, or a rejected project enters the visible rescue flow and preserves `wf-autosave` / `wf-autosave-history`; use the banner's **Download raw autosave JSON** action before discarding anything. After copying any needed JSON, you can also delete both keys from browser DevTools (**Application / Storage → Local Storage**, or `localStorage.removeItem('wf-autosave'); localStorage.removeItem('wf-autosave-history');` in the console) and reload.
- **`Ctrl+S` File System Access vs Firefox / Safari downloads:** In Chromium browsers supporting `window.showSaveFilePicker`, the first **Save** (`Ctrl+S`) prompts for a file location and caches the file handle in tab memory so subsequent `Ctrl+S` presses overwrite that file in place (use **Save ▾ → Save As…** to choose a new file; reloading the tab clears the handle). In **Firefox, Safari**, or contexts without File System Access support, every **Save** / `Ctrl+S` falls back to a standard browser download (`<project-id>.json`), creating numbered files in your Downloads directory unless your browser is set to ask where to save each file. Because the browser cannot confirm that an anchor download completed, this path reports **Download triggered**, keeps the project dirty, and retains autosave/history rather than claiming a confirmed save.

### Copy & Paste

Press **Ctrl+C** to copy selected objects to the editor clipboard. Press **Ctrl+V** to paste — pasted objects receive new IDs, `(copy)` name suffixes, and a 2-cell offset. Connections between co-copied zones are preserved. The clipboard persists for the session but is not shared across browser tabs.

## 9. Presets

The **Presets** tab in the right sidebar provides a library of reusable templates for districts and encounters.

### Region Presets

Region presets configure an entire district in one click — tags, controlling faction, base metrics, economy profile, faction presences, and pressure hotspots. Nine built-in presets are included, each tagged with compatible **authoring modes**:

| Preset | Modes | Faction | Key Metrics |
|--------|-------|---------|-------------|
| Crypt District | dungeon, interior | undead-horde | Commerce 5, Safety 10 |
| Market Ward | district, world | merchant-guild | Commerce 90, Safety 55 |
| Chapel Grounds | district, dungeon | clergy | Commerce 25, Safety 75 |
| Smuggler Dock | district, ocean | smuggler-ring | Commerce 60, Safety 15 |
| Ocean Port | ocean | harbor-master | Commerce 75, Safety 45 |
| Space Station Hub | space | station-authority | Commerce 70, Safety 60 |
| Wilderness Camp | wilderness | — | Commerce 10, Safety 25 |
| Dungeon Vault | dungeon, interior | guardian-constructs | Commerce 0, Safety 10 |
| City Slum | district, world | street-gang | Commerce 30, Safety 15 |

Presets are **filtered by the current authoring mode** — incompatible presets are hidden, with a "N hidden by mode" count shown below the list. This keeps the preset browser relevant to what you're building.

**Apply modes:**

- **Merge** — fills only empty or default fields, preserving existing customization
- **Overwrite** — replaces all preset-covered fields regardless of existing values

Both modes create a single undo step. Select a district, choose a preset, then click Apply (then Confirm).

### Encounter Presets

Encounter presets create a new encounter anchor with pre-configured settings. Ten built-in presets — 3 universal and 7 mode-specific:

**Universal presets** (available in all modes):

| Preset | Type | Probability | Cooldown | Tags |
|--------|------|-------------|----------|------|
| Boss Encounter | boss | 1.0 | 0 turns | boss, scripted |
| Hazard Encounter | hazard | 0.6 | 2 turns | environmental, trap |
| Discovery Encounter | discovery | 0.4 | 5 turns | lore, reward |

**Mode-specific presets** (filtered by authoring mode):

| Preset | Mode | Type | Probability | Cooldown |
|--------|------|------|-------------|----------|
| Dungeon Ambush | dungeon | ambush | 0.6 | 3 turns |
| Street Brawl | district | brawl | 0.5 | 3 turns |
| Caravan Raid | world | caravan-raid | 0.5 | 5 turns |
| Pirate Attack | ocean | pirate | 0.6 | 3 turns |
| Boarding Action | space | boarding | 0.5 | 4 turns |
| Haunted Room | interior | haunt | 0.5 | 3 turns |
| Beast Hunt | wilderness | beast | 0.6 | 3 turns |

Select a zone, choose a preset, click Apply to place the encounter.

### Custom Presets

Click **Save Current** to capture a selected district's configuration (or a selected encounter) as a custom preset. Custom presets support full editing and deletion. Built-in presets are immutable (shown with a lock icon) — duplicate them to customize.

Custom presets are stored in localStorage and persist across sessions.

## 10. Search

Press **Ctrl+K** anywhere in the editor to open the search overlay. Type to filter across all object types — zones, entities, landmarks, spawns, encounters, districts, connections, dialogues, progression trees, presets, and starter kits.

Search uses **fuzzy matching** — characters must appear in order but don't need to be consecutive (e.g., "chpl" matches "Chapel"). Results are scored by consecutive matches, word-start bonuses, and shorter-text preference. Results are capped at 20, keyboard-navigable with arrow keys, and pressing Enter selects the object and frames it on the canvas. For districts, all member zones are selected. For encounters, the parent zone is framed. For dialogues and progression trees, the corresponding sidebar tab opens. For presets, the Presets tab opens.

**Recent searches** are persisted in localStorage so you can quickly re-run previous queries.

## 11. Speed Panel

Press **Q** (configurable in top-bar **Options**) with the pointer over the canvas — or with the canvas focused and no pointer over it (anchoring at the current selection or canvas centre) — to open the Speed Panel immediately with focus in its search box. A single right-click (or `Ctrl+Click` on macOS) opens the compact context menu immediately on pointer release with a discovery footer showing active triggers; a second right-click within the window and radius (default `320 ms`, `18 px`, `6 px` click drift; `360 ms`, `24 px`, `8 px` for `pen`) grows that open menu in place into the full Speed Panel, while dragging pans the canvas with no menu. Both triggers and thresholds are configurable in **Options** (refusing keys used by canvas navigation or existing hotkeys).

The Speed Panel opens with a fixed **Four-Band Ordering Contract** when search is empty so top coordinates never shift under muscle memory:

1. **Band 1 — Fixed Context Deck (`Alt+1`–`Alt+5`):** 4–5 primary actions for the hovered or selected target type, always in the same slot order and never reordered by recency, frequency, or mode:

| Context | Band 1 Deck (Fixed Slots) |
|---------|-----------------------------|
| Empty canvas | New Zone, Fit to Content, Entity Tool, Open Review, Export Summary |
| Zone | Edit Properties, Connect From Here, Place Entity Here, Place Encounter Here, Duplicate |
| Entity | Edit Properties, Duplicate, Delete, Entity Tool |
| Connection | Edit Properties, Swap Direction, Delete, Connection Tool |
| Landmark | Edit Properties, Duplicate, Delete, Landmark Tool |
| Spawn | Edit Properties, Delete, Spawn Tool, Select Tool |
| Encounter | Edit Properties, Delete, Encounter Place Tool, Select Tool |
| Item | Edit Properties, Delete, Item Place Tool, Select Tool |

2. **Band 2 — Pinned Favorites & Macros:** Your pinned commands and applicable macros in your chosen order. Pinning **copies** a command into Band 2 without removing it from Band 1 or Band 4.
3. **Band 3 — Recent Frecency Strip:** Up to 3 recently executed non-pinned, non-deck commands ranked by continuous exponential-decay frecency (30-day half-life). Toggle **Show recent commands in Speed Panel** in top-bar **Options** to turn this band on or off.
4. **Band 4 — Canonical Catalogue:** Mode suggestions, custom groups, and all remaining applicable commands organized in fixed **Author → Connect → Populate → Inspect → View → Export** sections. Same-type actions blocked only by current selection (such as **Merge Zones** when fewer than 2 zones are selected) stay visible inline with their prerequisite, while cross-type actions are hidden until searched.

**Edit Properties** selects the target object, switches to the **Map** tab (even from **Guide** or another tab), expands the right sidebar if collapsed, and displays its properties inspector (including selected entities regardless of active tool).

### Pinned Favorites

Click the star icon next to any action to copy it into Band 2. Pinned actions stay in your order across sessions in `wf.speedPanel.v2` (with lossless migration from earlier saved keys).

Reorder pinned commands by dragging rows in Band 2, pressing **Alt+Up** / **Alt+Down** when a pinned row is highlighted, or clicking **✎** to use the ▲/▼ move buttons in edit mode.

### Custom Groups

In edit mode, click **+ New Group** to create a named action group. Groups render inside Band 4 so Band 1 and Band 2 positions never move, and hide automatically when no member matches the current target context.

Rename groups inline, delete them with ✕, or remove individual actions from a group in edit mode.

### Recent Actions

The **RECENT** band shows up to 3 applicable commands not already shown in Band 1 or Band 2, scored by continuous exponential-decay frecency. Uncheck **Show recent commands in Speed Panel** in **Options** if you prefer a purely static menu.

### Lightweight & Parameterized Macros

In edit mode, click **+ New Macro** to build a step macro manually, or run **Create Macro from Recent Actions…** anywhere from the Speed Panel to promote any subset of the last 8 finished replayable panel or canvas tool actions (including parameterized district assignments, presets, encounters, and elevations) into a named macro. Choose whether to pin the new macro to Band 2 or leave it unpinned (still available under Band 4 **MACROS** and search).

When a macro executes, parameterized or multi-step runs validate all referenced district, preset, and target zone IDs up front and commit as **one atomic undo entry** labelled with the macro's name. If any referenced ID no longer exists in the project or preset library, the Speed Panel prompts inline for a replacement choice (`Esc` cancels with zero project mutation, zero undo entry, and unchanged selection). Only **macroSafe** commands appear in the manual edit-mode step dropdown; if a step fails at runtime, the entire run aborts cleanly without leaving partial mutations.

### Scope Chips & Target Highlight

When opening the Speed Panel over **two or more overlapping visible objects** under the pointer (for example an NPC, landmark, or spawn inside a zone; hidden items and hidden layers are omitted), a row of scope chips appears directly **below the search box** in hit-priority order with **Canvas** last. Single-object, bare-zone, and canvas-focused keyboard (`Q`) openings show no chip row so chips never reflect an unrelated point.

Click a chip, use **Tab** / **Shift+Tab** from the empty search box to cycle targets without leaving search focus (when **Set Elevation** is the active row, **Tab** opens its inline value pill instead of reaching or cycling the scope chips, and **Tab** behaves normally in non-empty search, multi-step flows, and spatial picking), or focus the chip row (`Tab` when search is non-empty, then **ArrowLeft** / **ArrowRight** across chips; **Tab** advances along the chips and leaves the chip row from the last chip in normal focus order, **Shift+Tab** moves back, and **Esc** dismisses). Switching targets rebuilds the Quick Fix row, Band 1 deck, and search results with slot 1 active, moves a temporary view-only highlight outline onto the active canvas target without changing the project or undo stack (cleared on close or **Esc**), and announces the target kind and name in a polite live region.

### Quick Fix Row

When opening the Speed Panel over a zone, entity, landmark, encounter, connection, or district that has at least one matching problem from project validation (`validateProject`), dependency scanning (`scanDependencies`), or 2.5D presentation advisories (`presentationAdvisories`), Band 1 displays a **Quick Fix** row with a problem count badge (`1 problem`, `2 problems`, …) visually above the fixed context deck. Initial highlight still starts on Band 1 slot 1, so pressing **Enter** on open continues to run slot 1, **ArrowDown** walks the exact same rows in the same order as on a clean object, and `Alt+1`–`Alt+5` shortcuts remain unchanged; reach the **Quick Fix** row by pressing **ArrowUp** from Band 1 slot 1 or clicking it. Clean objects omit the row, and ID-less project-level advisories are not attributed to individual canvas objects. Problem lookups reuse a `WeakMap` snapshot keyed by project state computed on panel open rather than on pointer movement.

Opening **Quick Fix** lists the object's verbatim problem messages in the step stack (`Issues`, `Deps`, or `Review` badges). Choosing a problem offers all matching automatic repairs from `repairsForEdge`—executing `updateProject(repair.apply, "Repair: <label>")` with the exact same project transform and undo label as the **Deps** tab—or **Show in Issues** / **Show in Deps** / **Show in Review** to select the target object and switch to that right sidebar tab (it does not select the individual row inside the tab). Pressing **Esc** at any step closes without altering the project, undo stack, or selection.

### Band & Section Order

When search is empty, the Speed Panel always displays: **Band 1 (Optional Quick Fix + Fixed Context Deck) → Band 2 (Pinned & Macros) → Band 3 (Recent Frecency, up to 3, toggleable) → Band 4 (Mode Suggested → Custom Groups → Author → Connect → Populate → Inspect → View → Export)**.

### Mode Suggestions

When an authoring mode is active, **Mode Suggested** quick actions appear inside Band 4 above the catalogue groups — keeping Band 1 slot positions fixed — for example, "Draw Secret Connection" in dungeon mode, "Draw Channel Connection" in ocean mode, "Draw Warp Connection" in space mode, or "Draw Trail Connection" in wilderness mode.

### Search, Shortcuts & Unavailable Actions

Type in the search box to match across the entire editor command registry without hiding blocked commands:
- **Lexicographic Tiers:** Prior selections for the exact query rank first, followed by exact/title-prefix matches, word-start initials (`pe`, `dsc`, `nz`), out-of-order multi-word tokens and `[Group]` filters (`conn warp`, `[Connect] warp`), and RPG synonyms (`npc`, `merchant`, `boss`, `fight`, `room`, `basement`) with 1-letter typo tolerance on 4+ letter words. Frecency only breaks ties within the same tier.
- **Match Highlighting:** Matched characters in titles and synonyms highlight inline.
- **Live Shortcuts & Editor Paths:** Every row displays its live hotkey binding from the hotkey table or, when unbound, where the command lives in the editor UI.
- **Unavailable here:** Matching commands blocked by the current context stay keyboard-focusable (`aria-disabled="true"`) in **Unavailable here** below enabled hits, showing the exact reason from the command registry.
- **Keyboard:** Use **Arrow keys** to move across results, **Alt+Up** / **Alt+Down** to reorder pins, **Alt+1**–**Alt+5** on empty search to run Band 1 slots, **Tab** on **Set Elevation** to edit the numeric scalar pill inline (or **Tab** / **Shift+Tab** on empty search when overlapping scope chips are shown to cycle targets), **Enter** to execute, and **Esc** to dismiss.

### Multi-Step Actions, Spatial Picking & Repeat Last Action

Commands that require extra choices finish inside the Speed Panel or via canvas picking with single-entry atomic undo:
- **Inline choice steps:** **Assign District** (including inline **+ Create District**, which carries the current filter text into the district name field), **Apply Preset** (region `Merge`/`Overwrite` or encounter preset), and **Place Encounter Here** (showing live AI RPG Engine export badges for native, mapped, dropped, or blocked encounter types) filter inside a breadcrumb step header. Press **Back** (`Alt+ArrowLeft` or `Backspace` on an empty filter or empty step input) to go back a step, or **Esc** to cancel cleanly.
- **Inline scalar pill (`Set Elevation`):** Press **Tab** on the **Set Elevation** row (or click **Tab: Value**) to type meters directly inline (`-5`, `12.5`, or blank to clear) and press **Enter** to apply. Non-numeric input displays an inline error without closing or mutating the project.
- **Canvas spatial picking:** **Connect From Here**, typed connection actions, and single-zone **Merge Zones** close the palette into a canvas picking bar (`Esc` cancels without modifying the project or current selection). In connection mode, press **Tab** to cycle connection kinds while previewing or **Shift+Click** a target to place a connection and continue chaining from the same source; in merge mode, **Shift+Click** zones to add more targets or use the off-screen zone name filter (`wf-sp-pick-search`) from keyboard focus.
- **Repeat Last Action Here:** Re-executing the previous Speed Panel action on a new target zone replays recorded parameters with fresh generated IDs in one step.

## 12. Objects Tab

The **Objects** tab in the right sidebar provides a hierarchical tree view of your entire project:

```
District A
  ├─ Zone: Chapel Entrance
  │    ├─ E: Guardian Spirit (npc)
  │    ├─ L: Altar of Passage
  │    └─ S: player-start (default)
  └─ Zone: Inner Sanctum
Unassigned
  └─ Zone: Hidden Passage
```

Click any item to select it on the canvas and frame it in view. Items are keyboard-accessible — Tab to reach a row, then press Enter or Space to select. The tree highlights the current canvas selection, and auto-scrolls to keep selected items visible. A filter input at the top narrows the tree by name or ID — matching propagates up, so a zone stays visible if any of its children match.

Click a district header to select all its zones. Double-click to expand or collapse.

## 13. Scene Preview

When you select a zone, the **Scene Preview** panel appears above the Zone Properties form. It shows an inline HTML/CSS composition of everything visually bound to that zone:

- **Background/tileset** — live image thumbnails (`toSafeImageSrc`) alongside asset labels and `[background]`/`[tileset]` kind badges (with broken-image fallback badges if a local URL fails to load)
- **Ambient layers** — color swatches with name, type, and intensity
- **Entities** — role-colored dots with name, portrait/sprite badges
- **Landmarks** — gold diamond markers with name and icon badge
- **Items** — rarity-colored squares with name, slot, and icon badge
- **Spawns** — green markers with default star indicator
- **Connections** — text summary of connected zone names with conditions
- **Light level** — sun icon with 0-10 readout

Missing assets show red `Missing: {id}` markers. The preview respects all layer toggle states — hiding entities in the Layers panel also hides them in the preview.

Click the **▾ Scene Preview** header to collapse/expand the panel.

### Layer Toggles

The **Layers** section in the tool palette provides 12 layer visibility toggles and 3 editor toggles:

| Layer Toggle | Canvas Effect | Preview Effect |
|--------------|--------------|----------------|
| Grid | Grid lines on/off | — |
| Connections | Connection lines on/off | — |
| Entities | Entity circles on/off | Entity list on/off |
| Landmarks | Diamond markers on/off | Landmark list on/off |
| Spawns | Spawn squares on/off | Spawn list on/off |
| Backgrounds | — | Background/tileset badges on/off |
| Tiles | Tile layers on/off | — |
| Props | Prop placements on/off | — |
| Town | Town structures (buildings/hubs/strongholds) on/off | — |
| Ambient | Zone tint overlays on/off | Ambient layer entries on/off |
| Minimap | Minimap overlay on/off | — |
| Show Elevation | Zone elevation overlays on/off | — |

Below the divider, 3 editor toggles control canvas assistance and diagnostics:

- **Snap to Objects** — object-to-object alignment snapping and guide lines during drag/resize
- **Perf Stats** — object count, render time, and zoom overlay
- **Show renderer diagnostics** — renderer diagnostics overlay

## 14. Starter Kits

The **Starter Kits** tab in the Template Manager replaces the former "Mode Starters" tab. It displays both built-in and custom kits in a unified browser.

### Built-in Kits

Seven built-in kits ship with World Forge — one per authoring mode (Dungeon, District, World, Ocean, Space, Interior, Wilderness). Each includes a fully built project with 4 zones, entities, dialogues, encounters, and a complete player template. Built-in kits are immutable (shown with a lock icon) — duplicate them to customize.

Each built-in kit also includes **preset references** — recommended region and encounter presets that pair well with that mode. These appear as a count on the kit card.

### Custom Kits

Click **Save as Kit** (in the top bar) to capture your current project as a custom starter kit. The save dialog lets you set:

- **Name and description** — what appears on the kit card
- **Icon** — emoji or character for the card header
- **Modes** — which authoring modes the kit is compatible with (auto-detected from project)
- **Tags** — comma-separated labels for organization
- **Speed Panel pins & macros (optional)** — check **Include Speed Panel pins & macros** to bundle your active favorites and macros inside the kit (`speedPanelPresets`)

Custom kits support full editing (metadata, preset references, and guide hints) and deletion. Use **Duplicate** on any kit — built-in or custom — to create an editable copy.

### Guide Hints

Custom kits can override the mode guide's checklist labels. When you open a project from a kit with guide hints, the checklist panel uses the kit's labels instead of the mode defaults. This lets kit authors tailor the authoring guide to their specific world concept.

### Export & Applying Speed Panel Presets

Every kit card (built-in and custom) has an **Export** button that downloads the kit as a portable `.wfkit.json` v1 bundle file. Toggle **Include Speed Panel pins & macros on export** (unchecked by default) at the top of the Starter Kits tab to bundle your current Speed Panel favorites and macros alongside the kit's name, description, icon, modes, tags, project data, preset references, and guide hints. Runtime fields (id, timestamps, source) are stripped; a `bundleVersion` and `exportedAt` timestamp are added. Unknown command IDs and excess entries beyond import caps (`32` pins, `32` macros, `16` steps per macro) inside imported `speedPanelPresets` are dropped or trimmed cleanly with validation warnings.

When starting a project from a kit that carries `speedPanelPresets`, an opt-in checkbox on the kit card adds the kit's pins and macros **without overwriting existing user state** — any colliding incoming macro name is disambiguated as `<Name> (<Kit Name>)` so both macros remain intact, and starting the same kit repeatedly skips already-merged presets without duplicating them.

### Import

Click **Import Kit** at the top of the Starter Kits tab to open the import modal. Pick a `.wfkit.json` or `.json` file — the modal validates the bundle, shows a preview (name, mode badges, description, content counts), and displays any warnings or errors. If validation passes, click **Import** to add the kit.

If a kit with the same name already exists (case-insensitive match), the modal offers collision strategies:

- **Import as Copy** — adds the kit with "(imported)" appended to the name
- **Replace Existing** — overwrites the existing custom kit in-place (not available for built-in kits)
- **Cancel** — abort the import

Imported kits are tagged with a blue "imported" badge so you can tell them apart from kits you created locally.

### Mode Filtering

Use the mode filter pills at the top of the Starter Kits tab to show only kits compatible with a specific mode. Kits can support multiple modes — a kit tagged with both "dungeon" and "interior" appears under either filter.

## 15. Zone Merge, Layout & Dialogue Templates, and Batch Placement

### Zone Merge

Select 2+ zones (or select a zone and pick additional targets during spatial picking) and use **Merge Zones** from the **Speed Panel** or right-click **context menu** to combine them into one. The merge reassigns all connections, entities, items, landmarks, spawns, and encounters from the absorbed zones to the surviving zone, then removes the absorbed zones. This is a single undo step.

### Layout Templates, Dialogue Templates & Batch Entity Placement

All three template and batch helpers are mounted directly in the Studio UI with single-step atomic undo:

- **Layout Templates (`Presets → Layouts`, `LAYOUT_TEMPLATES`)** — 6 zone-arrangement generators (`Small Room Set`, `Corridor Complex`, `Boss Arena`, `City Block`, `Market Square`, `Harbor Front`) that stamp pre-connected multi-zone layouts onto the canvas.
- **Dialogue Templates (`Dialogue → From Template…`, `DIALOGUE_TEMPLATES`)** — 5 branching dialogue starters (`Greeting`, `Quest Giver`, `Merchant`, `Warning`, `Farewell`) ready to bind to an entity's `entityId`.
- **Batch Entity Placement (`Entity Properties → Batch Place…`, `batchPlaceEntities`)** — places multiple entities inside a target zone using `grid`, `random`, or `circle` patterns with role and count controls.

## 16. Export

Click **Export** in the top bar to open the Export modal. The modal provides a target-aware export surface with readiness checks, configurable options, and post-download receipts.

### Per-Target Readiness

At the top of the modal, each export target shows a readiness badge inside a status-colored summary box (green when clean, amber when any target has advisories, red when any target is blocked):

- **✓ AI RPG: Ready** (or **Ready with N advisories**) — accepts `ambush`, `patrol`, `horde`, and `duel`, translates built-in authoring types (`boss` → `duel`; `beast`, `haunt`, `caravan-raid` → `ambush`; `pirate` → `patrol`; `boarding`, `brawl` → `horde`, tagged `worldforge-type:<original>`), and omits `hazard` / `discovery` with advisories; custom unmapped encounter types block AI RPG export (**✗ AI RPG: Not ready**)
- **✓ UE5: Ready with N advisories** — exportable, but some data (elevation, parallax) is missing
- **✓ Godot: Ready** — project passes all structural checks

Advisories are not blockers — they list AI RPG encounter translations/drops or warn about missing optional data that affects the downstream engine (e.g., "No zone elevation authored — everything exports at Z=0").

### Export Contents

A summary grid shows what's in the project: zones, districts, entities, items, dialogues, trees, spawns, assets, and packs.

### Target Options

Click **▸ Target Options** to expand per-engine configuration:

| Target | Options |
|--------|---------|
| AI RPG | Include fidelity report, include build catalog, include dialogue/progression |
| UE5 | Tile size (cm), blueprint path prefix, streaming hints, signing note |
| Godot 4 | Entity scene prefix, transition scene prefix, include world .tscn, asset binding mode (manifest/manual) |

Options wire through to the export handlers — AI RPG toggles filter bundle content (strip catalog, strip dialogue/progression), UE5/Godot settings embed in the downloaded bundle for downstream tooling.

### Export Buttons

Three target-specific buttons download the appropriate pack:

- **Export JSON** — AI RPG Engine content pack
- **Export Unreal Engine 5** — 2.5D-aware UE5 content pack
- **Export Godot 4** — downloads a standalone Godot 4 content pack JSON bundle (`<id>-godot-pack.json`, embedding `worldSceneTscn` and stamped `world_data` resources). To write an unpacked Godot 4 project folder (`project.godot`, `world.tscn`, `scripts/player.gd`, and `world_data/*.tres`) ready for **File → Open Project**, save your project (`Ctrl+S`) and run `npx world-forge-export-godot <project.json> --out ./GodotPack`. *(For the optional pawn-less join-graph fixture consumed by the external `ai-rpg-stage` dimetric client, see [§23 Advanced: External `ai-rpg-stage` Fixture Workflow](#23-advanced-external-ai-rpg-stage-fixture-workflow).)*

A **Validate** button runs the validation pipeline without downloading.

### Receipts

After each download, a receipt card appears in the modal showing:
- Target name and timestamp
- File size and filename
- Zone, entity, and item counts
- Fidelity report summary (if included)

Receipts stack within the modal session so you can export to all three targets and compare results.

### Advisories

Pre-export advisories surface below the target options:
- ⚠ No zone elevation authored — everything exports at Z=0 (flat)
- ⚠ No parallax layers — UE5 2.5D backdrops will be bare
- ⚠ No entity placements — content packs will be empty
- ⚠ No connections — zones are disconnected

### Changes Since Import

If the project was imported, a **Changes Since Import** section shows what was modified, added, or removed since the original import, plus any fidelity caveats.

### Project Bundle

Below the engine export section, **Export Project Bundle** saves the project as a portable `.wfproject.json` file (see §19). Project bundles have no validation gate — you can export work-in-progress.

## 17. Import

Click **Import** to load a previously exported JSON file back into the editor. World Forge auto-detects the format:

- **WorldProject** — lossless, loads directly
- **ExportResult** — the `{ contentPack, manifest, packMeta }` output from export
- **ContentPack** — engine content without manifest wrapper
- **ProjectBundle** — portable `.wfproject.json` file exported from another World Forge instance (lossless)

For ProjectBundle imports, the preview shows bundle metadata (name, mode, genre, exported date), content summary counts, kit provenance (if the original project used a starter kit), and asset pack listing. If the current project has unsaved changes, an amber warning appears before overwriting.

After import, the **Import** tab appears in the right sidebar showing a fidelity report — a domain-by-domain breakdown of what was lossless, what was approximated (e.g., zone grid positions), and what was dropped (e.g., visual layers). Each entry has a severity level and a human-readable explanation.

## 18. Track Changes

After importing a project, the **Diff** tab appears in the right sidebar. It shows a semantic diff between the imported snapshot and your current project state:

- **Modified** objects show field-level before/after values
- **Added** objects are highlighted in green
- **Removed** objects are highlighted in red

Changes are grouped by domain (Zones, Districts, Entities, Items, etc.) so you can see exactly what you've edited since import.

## 19. Project Bundles

Project bundles make authored worlds portable. A `.wfproject.json` file contains everything needed to re-open a project on another machine.

### What's in a bundle

- **bundleVersion** — format version (currently `1`)
- **Project data** — deep-cloned `WorldProject` with all zones, districts, entities, items, dialogues, assets, and visual layers
- **Content summary** — zone, entity, item, dialogue, district, spawn, connection, encounter, asset, and asset pack counts
- **Dependencies** — the active starter kit name and source (display-only provenance), plus embedded asset pack IDs
- **Metadata** — project name, description, version, genre, mode, and export timestamp

### Exporting

Open the Export modal and click **Export Project Bundle**. Unlike engine export, project bundles have no validation gate — you can export work-in-progress. The bundle file is named after the project (e.g., `chapel-threshold.wfproject.json`).

### Importing

Open the Import modal and choose a `.wfproject.json` file. The format is auto-detected. The preview shows the bundle's metadata, content counts, and dependency info before you confirm. If the current project has unsaved changes, you'll see a warning before overwriting.

### Provenance

After importing a project bundle, the Guide checklist and Export modal show an "Imported from project bundle" indicator. This is cleared when you start a new project or reset the checklist.

## 20. Dependency Manager

The **Deps** tab scans every cross-entity reference in the project and classifies each edge as ok, broken, mismatched, or orphaned.

### What it scans

- **Zone asset refs** — `backgroundId` (expects kind `background`), `tilesetId` (expects kind `tileset`)
- **Entity asset refs** — `portraitId` (expects kind `portrait`), `spriteId` (expects kind `sprite`)
- **Item/landmark asset refs** — `iconId` (expects kind `icon`)
- **Asset pack refs** — `asset.packId` → matching asset pack
- **Zone refs** — connections (`fromZoneId`/`toZoneId`), district `zoneIds`, spawn `zoneId`, encounter `zoneId`
- **Dialogue refs** — entity `dialogueId`
- **Orphans** — assets not referenced by any placement, packs with no assets referencing them

### Status types

| Status | Meaning | Color |
|--------|---------|-------|
| broken | Target doesn't exist | Red |
| mismatched | Target exists but wrong kind | Amber |
| orphaned | Source exists but nothing references it | Gray |
| ok | Reference resolves correctly | — |

### Repairs

Each non-ok edge offers inline repair buttons:

- **Clear** — sets the broken field to `undefined` (e.g., removes the bad `backgroundId`)
- **Relink** — opens a picker showing same-kind assets to choose a replacement
- **Remove** — deletes orphaned assets or packs (with cascade)

Batch actions at the top: "Clear all broken refs" and "Remove all orphans" apply multiple repairs in a single undo step.

### Integration

- **Search** — broken references appear in Ctrl+K results; selecting one navigates to the Deps tab
- **Guide** — the checklist shows a dependency health step with amber warning for broken refs and info note for orphans
- **Import** — the import preview shows dependency health for both project-bundle and world-project formats; auto-switches to Deps tab after importing a project with issues
- **Export** — the bundle export section warns about broken references and links to the Deps tab for repair
- **Validation** — the Issues tab shows "Open Deps" links on reference errors for quick cross-navigation
- **Speed Panel Quick Fix** — objects with broken references, validation errors, or presentation advisories display a **Quick Fix** row in the Speed Panel offering the same `Repair: …` actions or direct **Show in Issues / Deps / Review** navigation

## §21 Review Mode

The **Review** tab provides a read-only overview of your entire project in one place — health status, content counts, system completeness, region/encounter/connection summaries, dependency health, and validation state.

### Health Classification

`buildReviewSnapshot(project)` in `@world-forge/schema` runs validation, advisory checks, and dependency scanning to classify project health:

| Status | Meaning |
|--------|---------|
| **Ready** | Valid project, no broken dependencies — ready to export |
| **Healthy** | Valid project, some orphaned assets (cosmetic, non-blocking) |
| **Degraded** | Fixable dependency issues (broken or mismatched refs) |
| **Blocked** | Hard validation errors prevent export |

The health banner at the top of the Review tab uses color coding: green for ready/healthy, amber for degraded, red for blocked.

### Panel Sections

1. **Health banner** — color-coded status with label
2. **Project overview** — name, mode, genre, version, description
3. **Project metadata** — editable author, license, category, and tags fields (saved to project)
4. **Content counts** — grid showing zones, entities, items, connections, encounters, etc.
5. **Statistics** — role distribution chart, connection kind breakdown, encounter type distribution, zones-per-district histogram
6. **System completeness** — green checks for present systems (spawn points, player template, build catalog, dialogues, progression trees), gray dashes for missing
7. **Regions** — per-district cards with zone count, controlling faction, economy metrics bar, entity role breakdown (NPC/enemy/merchant/boss pills), encounter and item counts
8. **Encounters** — type breakdown table, total count, average probability, boss encounter count (highlighted)
9. **Connections** — kind breakdown table, conditional/one-way/bidirectional counts
10. **Dependencies** — broken/mismatched/orphaned counts with link to the Deps tab
11. **Validation** — error count by domain, first 5 errors with link to the Issues tab
12. **Provenance** — active kit, import format, bundle source, fidelity percentage (only shown when import context exists)
13. **Unassigned zones** — zones not belonging to any district (amber callout)

### Summary Export

Two export buttons at the top of the Review panel:

- **Export Summary** — downloads a Markdown (`.md`) file with all review sections formatted as headings, tables, and checklists
- **Export JSON** — downloads a structured JSON (`.json`) file with stable field names for programmatic consumption

Both files include a generation timestamp and the project name in the filename (e.g., `chapel-threshold-review.md`).

### Integration

- **Search** — Ctrl+K indexes "Project Review" and "Export Summary"; selecting either navigates to the Review tab
- **Speed Panel** — "Open Review" and "Export Summary" appear as global actions in the command palette
- **Guide** — the checklist includes a "Review project" step near the end, linking to the Review tab

## §22 Accessibility

World Forge supports keyboard-driven navigation, tool switching, WAI-ARIA panel tabs, object-tree selection, validation, review, import, export, Speed Panel / spatial picking, and modal workflows. Spatial canvas operations such as grid coordinate placement, drag box-select, handle resize, freehand connection drawing, and panning remain pointer-based. See [Accessibility](/world-forge/handbook/accessibility/) for the full contract.

### Keyboard-Accessible

| Area | How |
|------|-----|
| Tool switching | `V`, `Z`, `C`, `E`, `L`, `S`, `T`, `O`, `N`, `I` (bare keys, input/modal-safe) |
| Object selection | `Ctrl+K` SearchOverlay → `Enter`; Object List → `Tab` + `Enter`/`Space` |
| Nudge/move | `Arrow` keys (`Shift` = 5×) |
| Duplicate/delete | `Ctrl+D`, `Del`/`Backspace` |
| Open details | `Enter` |
| Presets | `P` / `Shift+P` |
| Speed Panel | `Q` (configurable) to open at pointer or selection/canvas center; `ArrowUp`/`ArrowDown`, `Alt+1`..`5`, `Tab` inline scalar / `ArrowLeft`/`ArrowRight` scope chips; `Esc` to close |
| Canvas context menu | `Shift+F10` / `ContextMenu` key (or right-click): `role="menu"` with `ArrowUp`/`ArrowDown`/`Home`/`End` and `Esc` focus return |
| Right-sidebar tabs | `role="tablist"` with roving `tabIndex` and `ArrowLeft` / `ArrowRight` / `Home` / `End` switching |
| Modals | All 8 `ModalFrame` dialogs + `SearchOverlay` trap `Tab` focus, block canvas hotkeys underneath, and close on `Escape` |
| Spatial picking HUD | `Tab` cycles connection kind, `Enter` confirms merge (`2+` zones), `Esc` cancels, and `wf-sp-pick-search` provides keyboard type-ahead zone picking |
| Export/import | `Tab` to controls, `Enter`/`Space` to execute (`Space`-pan never hijacks focused buttons, tabs, links, or menuitems) |
| Validation/issues | `Tab` through issue list; status-bar issue button jumps directly to the Issues tab |

### Pointer-Dependent (by design)

| Operation | Keyboard Alternative / Notes |
|-----------|------------------------------|
| Object placement | Click coordinates on the canvas grid (tools switch via keyboard) |
| Box-select | `Ctrl+A`, `Ctrl+K` SearchOverlay, or Object List tree |
| Zone resizing | Edit `gridX`, `gridY`, `gridWidth`, and `gridHeight` in Zone Properties |
| Connection drawing | `C` tool or Speed Panel **Connect From Here** + off-screen zone type-ahead selector (`wf-sp-pick-search`) |
| Canvas panning | Wheel, Space+drag (canvas-focus guarded), or right-click drag; Object List / `Ctrl+K` auto-frame |

### Screen Reader & Assistive Support

- **8 `ModalFrame` dialogs + `SearchOverlay`:** Export, Import Project, New Project (Template Manager), Save as Template, Save as Starter Kit, Options, Edit Kit, Import Starter Kit, and SearchOverlay all use `role="dialog"`, `aria-modal="true"`, `aria-label`, focus trapping, and `Escape` dismissal (`SearchOverlay` adds an inner `role="combobox"` + `role="listbox"`).
- **Dual Toast live-region policy:** `info` and `success` toasts use `role="status"` + `aria-live="polite"`, while `warning` and `error` toasts use `role="alert"` + `aria-live="assertive"` (`error` toasts stay sticky with `durationMs: 0` and an explicit **Dismiss notification** button).
- **Status & recovery banners:** Unsaved-changes indicator (`role="status"`), file-reading banner (`role="status"` / `polite`), crash-recovery rescue / autosave oversize / autosave error / file error banners (`role="alert"` / `assertive`), and scoped/root `ErrorBoundary` recovery alerts (`role="alert"` with **Download Project Backup (.json)**).
- **WAI-ARIA tabs, menus & Speed Panel:** Right-sidebar `tablist`/`tabpanel`, Save split menu (`aria-haspopup="menu"`, `role="menu"`, `role="menuitem"`), Canvas `Shift+F10` context menu, Speed Panel `wf-sp-live-region` polite announcer, scope chips (`aria-pressed`), unavailable-row `aria-disabled="true"` reasons, and `wf-sp-pick-bar` spatial picking HUD (`role="region"` + `role="listbox"` + cursor badge).
- **Canvas & controls:** Canvas uses `role="img"` with `aria-label="World map canvas"` and `tabIndex={0}`; icon-only and toolbar controls carry explicit `aria-label` attributes.

## §23 Advanced: External `ai-rpg-stage` Fixture Workflow

:::note[Optional multi-repo workflow]
You only need this section if you are pairing **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** with the external **[ai-rpg-stage](https://github.com/mcp-tool-shop-org/ai-rpg-stage)** dimetric (`2:1` isometric) Godot 4 visual client. Standalone Godot 4 projects (`world-forge-export-godot`), Unreal Engine 5 projects (`world-forge-export-unreal`), and headless `ai-rpg-engine` simulations do **not** use `WorldProject.presentation` or `dogfood/export-stage-fixture.ts`.
:::

The visual editor does not expose a form for `WorldProject.presentation`; it is an optional hand-authored JSON/TypeScript block that maps zone IDs and entity placements onto a `2:1` dimetric diamond grid for `ai-rpg-stage`.

The reference world for this contract is **Salt Road: The Long Quay** (`dogfood/worlds/salt-road.ts`) — a code-authored six-zone harbour town (`counting-house`, `weighing-floor`, `bonded-warehouse`, `long-quay`, `customs-shed`, `crooked-stair`). In Salt Road, `bonded-warehouse` carries a hard `entryGate` (`item:guild-seal`) with an in-character refusal line: `ai-rpg-engine` evaluates whether the gate opens, while `ai-rpg-stage` only displays the authored reason.

| `presentation` Field | Salt Road Value | Purpose |
|---|---|---|
| `presentation.view` | `'dimetric-2:1'` | Declares a 2:1 isometric diamond projection |
| `presentation.tile` | `[256, 128]` | Pixel footprint of one diamond cell |
| `presentation.span` | `3` | Each zone spans a `3×3` block of diamond cells from its anchor |
| `presentation.floor` | `{ 'long-quay': 'stone_wet', ... }` | Maps zone IDs to floor texture plate IDs in `ai-rpg-stage` |
| `presentation.zoneCells` | `counting-house: [2,2]`, `weighing-floor: [5,2]`, `bonded-warehouse: [8,2]`, `long-quay: [5,5]`, `customs-shed: [8,5]`, `crooked-stair: [5,8]` | Anchor cell for each zone on the dimetric map |
| `presentation.occupancy` | Explicit `{ id, character, zone, cell, facing }` rows | Standing diamond cells for the player and NPCs (never auto-computed from 2D `gridX` / `gridY`) |

If you have both `world-forge` and a local checkout of [`ai-rpg-stage`](https://github.com/mcp-tool-shop-org/ai-rpg-stage), you can export both the stage join-graph fixture and the engine `ContentPack` in one command from `world-forge`:

```bash
npx tsx dogfood/export-stage-fixture.ts \
  --world=salt-road \
  --out=<path-to-ai-rpg-stage>/fixtures \
  --doctor \
  --strict \
  --engine-out=dogfood/output/salt-road/pack.json
```

Unlike **Export Godot 4** in §16 (which emits a standalone playable Godot project with a `CharacterBody2D` player pawn and `res://world_data/` resources), `export-stage-fixture.ts` writes a **join-graph** `world.tscn` containing only zone `Node2D` anchors and entry-gate metadata so `ai-rpg-stage` can render its own actors driven by the `ai-rpg-engine` simulation (`node tools/play.mjs` inside the `ai-rpg-stage` checkout). `--strict` aborts if any `presentationAdvisories()` rule fires.

To add `ai-rpg-stage` support to your own world, author and save the world normally in the editor (`Ctrl+S`), attach a `presentation` block matching your zone and entity IDs, and see [Authoring levers](/world-forge/handbook/levers/) for which repository owns each field.
