<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.ja.md">日本語</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.zh.md">中文</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.es.md">Español</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.fr.md">Français</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.hi.md">हिन्दी</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.it.md">Italiano</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/editor/logo.png" alt="World Forge" width="400">
</p>

# @world-forge/editor

React 19 web app for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) — a 2D and 2.5D world authoring studio across 7 authoring modes (Dungeon, District, World, Ocean, Space, Interior, Wilderness) with export to AI RPG Engine, Unreal Engine 5, and Godot 4.

## Features

- **Canvas & 2.5D authoring** — paint zones, draw connections, place entities, landmarks, spawns, items, and encounters on a 2D grid with pan/zoom viewport, plus per-zone 2.5D elevation, elevation ranges, parallax backdrop layers, and skyline refs across 7 authoring modes
- **Multi-select & layout** — click, shift-click, and box-select zones, entities, landmarks, spawns, encounters, items, town structures, props, and painted tiles; drag-move, align, and distribute selected objects with atomic undo
- **Encounter authoring** — place encounter anchors on zones with type-based canvas markers (boss, ambush, patrol), editable properties (enemy IDs, probability, cooldown, tags)
- **District editing** — expanded district panel with metrics sliders, tags, controlling faction, economy profile, faction presence management, and pressure hotspot editing
- **Tiles & interiors** — image-or-fallback tile painting (brush + Tile Palette, per-tile "Solid" walkability) and prop placement for interior detailing
- **Town authoring** — per-zone market nodes + crafting stations, plus a Town Structures panel for buildings, hubs, and strongholds
- **World modeling, loot & transitions** — a project-level Strata panel (vertical layers + connectors, zone assignment), a Hazard Library with a typed effects-union editor, weighted Loot Tables, zone entry-gate conditions with live validity hints, and intra/inter-zone Zone Transitions
- **Batch editing & templates** — batch district assignment, batch tag add, and batch delete when multiple zones selected; `Entity Properties → Batch Place…` (`grid`, `random`, and `circle` patterns); `Presets → Layouts` (`6` built-in zone layout templates); and `Dialogue → From Template…` (`5` dialogue tree starters)
- **Preset system** — region, encounter, and layout presets in `Presets` (`Regions`, `Encounters`, `Layouts`) with merge/overwrite application, 9 built-in region presets, 10 built-in encounter presets, 6 layout templates, and custom preset CRUD with localStorage persistence
- **Keyboard shortcuts & pointer-free geometry** — centralized hotkey registry (tool switching, Escape, Ctrl+A, Ctrl+D, Ctrl+K, Delete, Arrow nudge, Enter open details, `[` / `]` cycle zones, P apply preset, Shift+P save preset), plus pointer-free `+ New Zone` / `+ New Spawn` actions and numeric grid inputs (`X`, `Y`, `W`, `H` in Zone Properties; `X`, `Y` + `Set as Default` in Spawn Properties)
- **Double-click** — double-click any canvas object to select it, switch to Map tab, and center viewport
- **Speed Panel** — press `Q` (configurable single-key trigger via top-bar **Options**) or double-right-click the canvas to open a floating command palette with overlapping scope chips, context-aware actions, pinnable favorites, frecency recents, Quick Fix repairs, custom groups, lightweight macros, search filtering, and keyboard navigation
- **Workspace tabs (14)** — Map, Player, Builds, Trees, Dialogue, Objects, Presets, Assets, Issues, Deps (Dependency Manager with one-click broken-reference and orphan repairs), Review (health snapshot, project metadata editor, statistics, Markdown/JSON summary export), Guide, plus contextual post-import Import and Diff tabs
- **Asset library & canvas drag-and-drop** — manage portraits, sprites, backgrounds, icons, and tilesets with kind-specific bindings, drag `background` cards directly from `Assets` onto canvas zones (`Ctrl+Z` undoable), and inspect live thumbnails with broken/missing badges in Scene Preview
- **Undo/redo & hardened auto-save** — 100-step history stack via Zustand, transactional `localStorage` auto-save with 3-slot recovery history restoration, cross-tab autosave conflict detection & takeover, raw-rescue download for malformed slots, and emergency JSON backup on error
- **Multi-target Import/Export & bundles** — export content packs for AI RPG Engine, Unreal Engine 5 (2.5D-aware packs), and Godot 4 (`.tscn` scenes + resource packs), portable `.wfproject.json` project bundles and `.wfkit.json` starter kits, round-trip fidelity reporting, and semantic diff tracking
- **Validation** — 89 structural checks with click-to-focus issue navigation
- **Templates & starter kits** — genre starters, starter kits, and sample worlds for quick onboarding

## Quick Start

### Zero-install hosted studio

Open the live browser bundle at [`https://mcp-tool-shop-org.github.io/world-forge/app/`](https://mcp-tool-shop-org.github.io/world-forge/app/) (or add `?sample=chapel-threshold` to open directly into the Chapel Threshold sample when no autosave session is active).

### Zero-clone CLI launcher

```bash
npx @world-forge/editor
# or customize host / port without auto-opening a browser tab:
world-forge-editor --port 4173 --no-open
```

### Local monorepo development

```bash
npm install
npm run dev --workspace=packages/editor
```

Open `http://localhost:5173` to launch the editor.

## Styling Architecture

The editor uses inline `style={}` props with a two-layer design-token system:

1. **CSS custom properties** (`src/ui/theme.css`) — single source of truth for colors, spacing, typography, z-indices
2. **TypeScript style objects** (`src/ui/styles.ts`) — reusable `CSSProperties` objects referencing the CSS variables
3. **ModalFrame component** (`src/ui/ModalFrame.tsx`) — shared modal shell used by 8 of 9 modals

See [`src/ui/DESIGN-SYSTEM.md`](src/ui/DESIGN-SYSTEM.md) for the full token reference and contributor conventions.

## License

MIT
