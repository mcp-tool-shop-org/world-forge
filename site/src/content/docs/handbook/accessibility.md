---
title: Accessibility
description: Keyboard, dialogs, canvas, menus, live regions, and screen-reader support in the World Forge editor
sidebar:
  order: 12
---

World Forge is a spatial canvas editor. Pointer gestures still own coordinate placement, drag box-select, handle resize, freehand connection drawing, and canvas pan. Everything else — tools, inspectors, tabs, menus, search, Speed Panel actions, save, undo, and error recovery — is keyboard-reachable and assistive-technology-labeled.

This page is the living user contract. The engineering audit in [`docs/a11y-audit.md`](https://github.com/mcp-tool-shop-org/world-forge/blob/main/docs/a11y-audit.md) tracks implementation details across `packages/editor/src/` and `site/`.

## Keyboard

| Shortcut | Action |
|----------|--------|
| `Ctrl+S` | Save project (reuses the last File System Access handle when the browser supports it) |
| `Ctrl+K` | Open Search overlay |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+D` | Copy / paste / duplicate selection |
| `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` | Undo / redo |
| `Ctrl+A` | Select all visible objects |
| `Delete` / `Backspace` | Delete selection |
| `Escape` | Clear selection, cancel an in-progress connection/pick, close context menu or Speed Panel |
| `Arrow` keys | Nudge selection one cell (`Shift` = 5×) |
| `[` / `]` | Cycle previous / next visible zone and center the viewport (`cycle-zone-prev` / `cycle-zone-next`, `INF-FT-009`) |
| `Enter` | Open the details panel for the selection |
| `P` / `Shift+P` | Apply preset to the selected district or zone / save the current selection as a preset |
| `Q` (configurable) | Open the Speed Panel at the pointer (or at the selected object / canvas center when canvas has focus) |
| `Shift+F10` / `ContextMenu` | Open the keyboard-operable canvas object action menu (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Escape`) |
| `Alt+1`..`5` (in Speed Panel) | Run Band 1 quick-deck slots directly when search is empty |
| `Alt+Up` / `Alt+Down` (in Speed Panel) | Reorder the active pinned command inside Band 2 |
| `Tab` / `Alt+Left` / `Esc` (Speed Panel steps & picking) | Edit **Set Elevation** inline or cycle connection kind while picking / step back (`Alt+Left`) / cancel (`Esc`, restoring selection) |
| `V Z C E L S T O N I` | Select, Zone, Connect, Entity, Landmark, Spawn, Tiles, Prop, Encounter, Item |

### Input & Focus Guards

- Tool and canvas hotkeys are ignored while focus is in an `INPUT`, `TEXTAREA`, `SELECT`, or `contentEditable` element (`packages/editor/src/hotkeys.ts`, `Canvas.tsx`).
- The Speed Panel trigger key (`Q` by default) also skips composing IME events, dead keys, key repeats, and modifier chords.
- Open modals (`ModalFrame`) and `SearchOverlay` trap `Tab`/`Shift+Tab` focus and stop canvas hotkeys from bubbling underneath, so `Delete`, `Ctrl+A`, or tool keys cannot mutate a map while covered.
- **`Space`-pan activating-control guard:** Holding `Space` arms canvas panning only when focus is on the canvas (or `BODY`/`HTML` with no active control focused). Focused `<button>`, `<a href>`, `<summary>`, `contentEditable`, and `[role="button" | "menuitem" | "tab" | "link"]` elements keep `Space` for normal control activation (`shouldArmSpacePan` in `packages/editor/src/hotkeys.ts`).

## Dialogs

All **8 `ModalFrame` dialogs** — **Export**, **Import Project**, **New Project** (Template Manager), **Save as Template**, **Save as Starter Kit**, **Options**, **Edit Kit**, and **Import Starter Kit** — use `role="dialog"`, `aria-modal="true"`, and `aria-label`. Each traps `Tab` focus while open, auto-focuses on mount, restores focus on close, closes on `Escape`, and gives its icon-only close button an explicit `Close <title> dialog` label.

**SearchOverlay** (`Ctrl+K`) also mounts as an accessible dialog (`role="dialog"`, `aria-modal="true"`, `aria-label="Search"`, `Tab` focus trap, `Escape` dismiss) containing an ARIA combobox/listbox (`role="combobox"`, `aria-controls`, `aria-activedescendant`, `role="listbox"`, `role="option"`).

## Canvas, Menus & Spatial Picking

- **Canvas & pointer-free geometry:** `role="img"` with `aria-label="World map canvas"` and `tabIndex={0}` so it accepts keyboard focus. Zones and spawns can be created without a pointer via `+ New Zone` / `+ New Spawn` controls (and Speed Panel / Search commands), selected via `[` / `]` zone cycling (`INF-FT-009`), the Objects tab, SearchOverlay, or `Ctrl+A`, and positioned/sized precisely via keyboard numeric grid inputs (`X`, `Y`, `W`, `H` in Zone Properties; `X`, `Y` + `Set as Default` in Spawn Properties) and `Arrow` key nudging. Freehand drag box-select, handle resize, connection rubber-band drawing, and canvas pan remain pointer-based.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` and `prefersReducedMotion()` disable non-essential UI animations and smooth-pan transitions when the OS reduced-motion preference is active.
- **World minimap:** Focusable `role="button"` overview (`packages/editor/src/Canvas.tsx`, `minimap.ts`). Clicking a zone selects it and pans to it (`ED-FT-008`), `Shift+Click` toggles multi-select membership, and selected zones render with a `2px solid var(--wf-accent)` border (`data-selected`). With keyboard focus on the minimap, `Arrow` keys pan the viewport and `Enter` / `Space` re-centers the world.
- **First-run welcome card:** On clean zero-install sessions (`wf-first-run-welcome` in `App.tsx`, `boot-sample.ts`), keyboard-focusable buttons expose **New template**, **Load**, **Import**, **Open Chapel Threshold**, and **Starter Kits** (opening the Template Manager directly to the `starters` tab) without overwriting existing `wf-autosave` recovery data.
- **Canvas context menu (`Shift+F10` / `ContextMenu` / right-click):** Opens a `role="menu"` popup (`aria-label="Object actions"`), focuses the first `role="menuitem"`, navigates with `ArrowUp` / `ArrowDown` / `Home` / `End`, closes on `Escape` (returning focus to the canvas), and includes a footer item to switch into the Speed Panel.
- **Top-bar Save split menu:** Uses `aria-haspopup="menu"`, `aria-expanded`, `aria-label="More save options"`, `role="menu"`, and `<button role="menuitem">` entries (`Save As…`, `Save as Template`, `Save as Kit`) with `ArrowDown` / `ArrowUp` / `Home` / `End` navigation, `Escape` dismissal, and focus restoration to the menu trigger.
- **Spatial picking HUD:** When **Connect From Here** or **Merge Zones** enters canvas picking mode, `CanvasSpatialPickOverlay` renders `role="region"` (`aria-label="Canvas picking mode"`) with `Tab` to cycle connection kinds, `Enter` to confirm multi-zone merge, `Esc` to cancel cleanly, an off-screen zone type-ahead selector (`wf-sp-pick-search` + `role="listbox"` / `role="option"` with `aria-disabled="true"` reasons), and a live cursor badge (`role="alert"` on invalid targets, `role="status"` otherwise).

## Status, Banners & Error Recovery

- **Unsaved-changes dot:** `role="status"` + `aria-label="Unsaved changes"`.
- **Dual Toast live-region policy (`Toast.tsx`):**
  - `info` and `success` notifications use `role="status"` + `aria-live="polite"` (auto-dismiss).
  - `warning` and `error` notifications use `role="alert"` + `aria-live="assertive"` (`aria-atomic="true"`), with an explicit `Dismiss notification` button; `error` toasts stay sticky (`durationMs: 0`) so screen readers can finish announcing them.
- **Workspace status & recovery banners (`App.tsx`):**
  - `wf-file-reading-banner`: `role="status"` + `aria-live="polite"` while reading uploaded files.
  - `wf-recovery-failed-banner`, `wf-autosave-oversize-banner`, `wf-autosave-error-banner`, and `wf-file-error-banner`: `role="alert"` + `aria-live="assertive"` with direct recovery/dismiss controls where applicable.
- **Error boundaries (`ErrorBoundary.tsx`):** Scoped panel boundaries (`ScopedErrorBoundary`) render an in-place `role="alert"` recovery card (**Try Again**, optional **Close**, and **Download Project Backup (.json)**) without tearing down the rest of the workspace; the root boundary provides autosave status and full JSON backup/diagnostics download.
- **Toolbar & status controls:** Theme toggle, Search, Options, Save menu trigger, sidebar collapse toggles, and status-bar issue count button carry explicit `aria-label` attributes.

## Tabs & Object Tree

- **WAI-ARIA tabs (`App.tsx`, `BuildCatalogPanel.tsx`, `TemplateManager.tsx`, `PresetBrowser.tsx`):** The right-sidebar panel strip and sub-panel tab bars use `role="tablist"` with roving `tabIndex`, `ArrowLeft` / `ArrowRight` / `Home` / `End` keyboard navigation, `aria-selected`, and `aria-controls` linked to `role="tabpanel"` containers.
- **Object List:** Tree rows use `tabIndex={0}` with `Enter`/`Space` selection, alongside a name/ID filter input.

## Speed Panel

The Speed Panel mounts as an accessible dialog (`role="dialog"`, `aria-modal="true"`, `Tab`/`Shift+Tab` focus trap, and opener focus restoration) containing an ARIA `combobox`/`listbox` with `aria-activedescendant`, a polite live status announcer (`wf-sp-live-region`, `role="status"`, `aria-live="polite"`) for target scope changes, overlapping-target scope chips (`role="group"`, `aria-pressed`, `ArrowLeft`/`ArrowRight`/`Tab`), inline validation alerts (`role="alert"` on Set Elevation, step errors, and macro creation), unavailable command rows kept keyboard-focusable with `aria-disabled="true"` and inline reasons, and keyboard activation from the canvas via `Q`, `Shift+F10` / `ContextMenu` footer, or double-right-click.

## Known gaps

See [`docs/a11y-audit.md`](https://github.com/mcp-tool-shop-org/world-forge/blob/main/docs/a11y-audit.md). Freehand drag box-select, handle resize, connection rubber-band drawing, and canvas pan remain pointer-only (with keyboard alternatives via `+ New Zone` / `+ New Spawn`, numeric `X`/`Y`/`W`/`H` grid inputs, `[` / `]` zone cycling, minimap `Arrow` / `Enter` navigation, SearchOverlay, Object List, and spatial picking type-ahead). The canvas `role="img"` element does not expose a live object summary in the accessibility tree.
