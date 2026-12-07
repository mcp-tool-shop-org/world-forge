# Accessibility Audit — World Forge

Living engineering audit covering the World Forge editor (`packages/editor/src/`), marketing site (`site/src/layouts/`, `site/src/pages/`), and Starlight handbook (`site/src/styles/starlight-custom.css`, `site/src/content/docs/handbook/accessibility.md`).

- **Published user contract:** [`site/src/content/docs/handbook/accessibility.md`](../site/src/content/docs/handbook/accessibility.md) (`/world-forge/handbook/accessibility/`)
- **Status baseline:** v5.1.0 editor (`packages/editor/src/`), marketing site (`site/src/layouts/`, `site/src/pages/`), and Starlight handbook (`site/`)

> **Note:** Repo-root [`a11y-audit.md`](../a11y-audit.md) mirrors this engineering audit at the repository root for backward-compatible deep links.

## 1. Shipped Editor Accessibility (`packages/editor/src/`)

### Modal Dialogs (8 `ModalFrame` Dialogs + `SearchOverlay`)

All eight `ModalFrame` dialogs (`packages/editor/src/ui/ModalFrame.tsx`) render `role="dialog"`, `aria-modal="true"`, `aria-label={title}`, `tabIndex={-1}`, auto-focus on mount with focus restoration on unmount, a `Tab`/`Shift+Tab` focus trap, `Escape` dismissal, `e.stopPropagation()` on keydown (preventing canvas hotkeys from mutating the map underneath), and an accessible close button (`aria-label="Close <title> dialog"`):

1. **Export** (`packages/editor/src/panels/ExportModal.tsx:419`)
2. **Import Project** (`packages/editor/src/panels/ImportModal.tsx:197`)
3. **New Project** (`packages/editor/src/panels/TemplateManager.tsx:252`)
4. **Save as Template** (`packages/editor/src/panels/SaveTemplateModal.tsx:49`)
5. **Save as Starter Kit** (`packages/editor/src/panels/SaveKitModal.tsx:81`)
6. **Options** (`packages/editor/src/panels/OptionsModal.tsx:287`)
7. **Edit Kit** (`packages/editor/src/panels/EditKitModal.tsx:81`, opened from `TemplateManager.tsx:620`)
8. **Import Starter Kit** (`packages/editor/src/panels/ImportKitModal.tsx:137`, opened from `TemplateManager.tsx:621`)

In addition, **SearchOverlay** (`packages/editor/src/panels/SearchOverlay.tsx:498-598`) implements an outer `role="dialog"`, `aria-modal="true"`, `aria-label="Search"` container with a `Tab`/`Shift+Tab` focus trap and `Escape` dismissal, plus an inner search input (`role="combobox"`, `aria-autocomplete="list"`, `aria-expanded="true"`, `aria-controls="wf-search-listbox"`, `aria-activedescendant`) paired with `role="listbox"` / `role="option"` (`aria-selected`) results and `ArrowUp`/`ArrowDown`/`Enter` navigation.

### Dual Live-Region Policy, Banners & Error Recovery

| Surface | ARIA Semantics & Behavior | Source |
|---------|---------------------------|--------|
| Info & success toasts | `role="status"`, `aria-live="polite"`, `aria-atomic="true"` (auto-dismiss: 2500 ms default) | `packages/editor/src/ui/Toast.tsx:22-31, 116-151` |
| Warning & error toasts | `role="alert"`, `aria-live="assertive"`, `aria-atomic="true"`, explicit `Dismiss notification` button (`error` uses `durationMs: 0` sticky persistence) | `packages/editor/src/ui/Toast.tsx:22-31, 116-151` |
| Unsaved-changes indicator | `role="status"`, `aria-label="Unsaved changes"` | `packages/editor/src/App.tsx:402-410` |
| Crash recovery failed banner | `wf-recovery-failed-banner`: `role="alert"`, `aria-live="assertive"`, raw JSON download (`wf-download-raw-autosave`) + dismiss button (`aria-label="Dismiss crash recovery warning"`) | `packages/editor/src/App.tsx:533-572` |
| Oversize autosave banner | `wf-autosave-oversize-banner`: `role="alert"`, `aria-live="assertive"` (persistent structural notice until project shrinks) | `packages/editor/src/App.tsx:576-597` |
| Autosave error banner | `wf-autosave-error-banner`: `role="alert"`, `aria-live="assertive"` + dismiss button (`aria-label="Dismiss auto-save error"`) | `packages/editor/src/App.tsx:602-622` |
| File reading banner | `wf-file-reading-banner`: `role="status"`, `aria-live="polite"` | `packages/editor/src/App.tsx:625-638` |
| File load error banner | `wf-file-error-banner`: `role="alert"`, `aria-live="assertive"` + dismiss button (`aria-label="Dismiss file error"`) | `packages/editor/src/App.tsx:640-659` |
| Scoped panel error boundary | `ScopedErrorBoundary` (`variant="panel"`): `role="alert"` (`wf-scoped-error-boundary`), `Try Again`, optional `Close`, `Download Project Backup (.json)` while workspace stays active | `packages/editor/src/ErrorBoundary.tsx:250-318` |
| Root crash recovery screen | Autosave preservation summary, selectable error report, `Try Again`, `Reload Page`, `Download Project Backup (.json)`, `Copy error details`, `Download error.json` | `packages/editor/src/ErrorBoundary.tsx:321-380` |

### Navigation, Menus & Tabs

- **Right-sidebar & sub-panel WAI-ARIA tabs** (`packages/editor/src/App.tsx`, `BuildCatalogPanel.tsx`, `TemplateManager.tsx`, `PresetBrowser.tsx`): `role="tablist"` with roving `tabIndex` (`0` on selected tab, `-1` on inactive tabs), `ArrowLeft` / `ArrowRight` / `Home` / `End` focus movement, `aria-selected`, `aria-controls`, and matching `role="tabpanel"` (`aria-labelledby`).
- **Top-bar Save split menu** (`packages/editor/src/App.tsx:389-410, 487-550`): trigger uses `aria-haspopup="menu"`, `aria-expanded={saveMenuOpen}`, `aria-label="More save options"`; dropdown uses `role="menu"` (`wf-save-menu`) with `<button role="menuitem">` entries (`Save As…`, `Save as Template`, `Save as Kit`), `ArrowDown` / `ArrowUp` / `Home` / `End` cycling, `Escape` dismissal, and trigger focus restoration.
- **Canvas context menu (`Shift+F10` / `ContextMenu` / right-click)** (`packages/editor/src/Canvas.tsx:1900-1925, 2130-2254`): renders `role="menu"` (`aria-label="Object actions"`), auto-focuses the first `role="menuitem"`, cycles items with `ArrowDown` / `ArrowUp` / `Home` / `End`, closes on `Escape` and restores focus to the canvas, and provides a footer action to open the Speed Panel.
- **Object List tree** (`packages/editor/src/panels/ObjectListPanel.tsx`): `tabIndex={0}` rows with `Enter`/`Space` selection and a name/ID filter input.
- **World minimap** (`packages/editor/src/Canvas.tsx`, `packages/editor/src/minimap.ts`): `role="button"`, `tabIndex={0}`, updated `aria-label` advertising click-to-select and pan; clicking a zone invokes `hitTestMinimapZone` to select it (`Shift+Click` toggles multi-select, `ED-FT-008`) and pan the viewport, highlighting selected zones (`2px solid var(--wf-accent)`, `data-selected`), while `Arrow` keys pan and `Enter`/`Space` center the world.
- **First-run welcome card** (`wf-first-run-welcome` in `packages/editor/src/App.tsx`, `packages/editor/src/boot-sample.ts`): exposes keyboard-focusable `<button type="button">` controls including **Open Chapel Threshold** (`wf-open-chapel-threshold`), **Starter Kits** (`wf-open-starter-kits`, opens Template Manager directly to `starters`), **New template**, **Load**, **Import**, and **Open sample** (`wf-open-sample`); `resolveZeroInstallBootAction` runs strictly after `attemptCrashRecovery()` so existing `wf-autosave` recovery sessions are never overwritten.
- **Toolbar icon-only & compact controls** (`packages/editor/src/App.tsx`): Options, theme toggle, search, Save, More save options, sidebar collapse/expand buttons, and status-bar issue count button carry explicit `aria-label` attributes.

### Speed Panel & Spatial Picking HUD

- **Keyboard activation** (`packages/editor/src/speed-panel-gesture.ts:689-731`): `Q` (configurable in Options; skips IME composition, dead keys, key repeats, modifiers, and editable fields) opens the Speed Panel at the pointer or, when the canvas holds focus, at the selected object or canvas center; also reachable via `Shift+F10` / `ContextMenu` footer or double-right-click.
- **Dialog & ARIA combobox semantics** (`packages/editor/src/panels/SpeedPanel.tsx:442-646`):
  - Outer `SpeedPanel` container carries `role="dialog"`, `aria-modal="true"`, `Tab`/`Shift+Tab` focus trapping, and opener focus restoration on close (`speed-panel-ui.ts`).
  - `wf-sp-live-region` (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) announces target scope selection.
  - `wf-speed-panel-search` (`role="combobox"`, `aria-expanded="true"`, `aria-autocomplete="list"`, `aria-controls="wf-speed-listbox"`, `aria-activedescendant`) navigates `role="option"` items inside `role="listbox"`, keeping unavailable commands reachable with `aria-disabled="true"` and `aria-describedby`.
  - Overlapping targets expose `wf-sp-scope-chips` (`role="group"`, `aria-label="Target object scope"`) with `aria-pressed` chips navigable via `ArrowLeft`/`ArrowRight` and `Tab`/`Shift+Tab`.
  - Validation errors in inline **Set Elevation** scalar input (`wf-sp-scalar-error`), multi-step flows (`wf-sp-step-error`), and macro creation (`wf-sp-create-macro-error`) render with `role="alert"`.
- **Spatial picking HUD & off-screen zone selector** (`packages/editor/src/Canvas.tsx:2301-2510`, `speed-panel-steps.ts:1471-1554`):
  - `wf-sp-pick-bar` (`role="region"`, `aria-label="Canvas picking mode"`) exposes `Tab` to cycle connection kind, `Enter` to confirm multi-zone merge (`>= 2` picked), and `Esc` to cancel without mutating selection or project.
  - `wf-sp-pick-search` (`aria-label="Filter destination zone by name"`) drives `wf-sp-pick-results` (`role="listbox"`, `aria-label="Off-screen zone matches"`) with `role="option"` candidates (`aria-disabled="true"` when blocked).
  - Floating `wf-sp-cursor-badge` uses `role="alert"` on invalid targets and `role="status"` otherwise.

### Hotkeys & Focus Guards

- **Global hotkeys**: `Ctrl+S`, `Ctrl+K`, `Ctrl+C`/`Ctrl+V`/`Ctrl+D`, `Ctrl+Z`/`Ctrl+Shift+Z`/`Ctrl+Y`, `Ctrl+A`, `Delete`/`Backspace`, `Escape`, `Arrow` nudge (`Shift = 5×`), `Enter`, `[` / `]` (`cycle-zone-prev` / `cycle-zone-next`, `INF-FT-009` via `resolveCycleZone` + `focusZone` centering across visible zones), `P`/`Shift+P`, `Q` (configurable), `Shift+F10` / `ContextMenu`, and `V Z C E L S T O N I` tool switches (`packages/editor/src/command-registry.ts`, `hotkeys.ts`, `minimap.ts`).
- **Editable & modal isolation** (`packages/editor/src/hotkeys.ts:51-59`, `Canvas.tsx:1300, 1333`): tool/canvas hotkeys ignore `INPUT`, `TEXTAREA`, `SELECT`, and `isContentEditable` targets and are blocked whenever a `ModalFrame` or `SearchOverlay` is open.
- **`Space`-pan activating-control guard** (`packages/editor/src/hotkeys.ts:81-123`, `Canvas.tsx:1306-1313`): `isActivatingControl` and `shouldArmSpacePan` arm `Space`-to-pan only when focus is on the canvas (or `BODY`/`HTML`), never intercepting `Space` on `BUTTON`, `A`, `SUMMARY`, `isContentEditable`, or `[role="button" | "menuitem" | "tab" | "link"]`.
- **Theme contrast & `:focus-visible` rings** (`packages/editor/src/ui/theme.css:13-140, 247-272`, `Canvas.tsx:118, 383, 918`): Dark and Light editor palettes enforce WCAG AA `>= 4.5:1` foreground/badge contrast (`--wf-on-accent`, `--wf-*-text`), theme-aware Canvas palettes (`readCanvasPalette`, `readZonePalette`, pill-backed landmark labels, outlined markers), and global `:focus-visible` focus rings (`2px solid var(--wf-accent)`).

## 2. Marketing Site & Starlight Handbook (Stage D)

- **Marketing landing page** (`site/src/layouts/MarketingLayout.astro`, `site/src/pages/index.astro`, `site/src/components/DataTable.astro`, `site/src/styles/global.css`, `site/src/site-config.ts`):
  - Keyboard-focusable `Skip to content` link (`href="#main-content"`) targeting `<main id="main-content" tabindex="-1">`.
  - Labeled `Primary` navigation, `Mobile navigation` disclosure button (`aria-expanded`, `aria-controls="mobile-nav"`, Escape-to-close with focus return, auto-close on anchor click), and labeled wrapping `Footer` navigation with unified hover styling.
  - Responsive `DataTable` comparison tables wrapped in focusable horizontal scroll regions (`overflow-x-auto`, `tabindex="0"`, `role="region"`, `aria-label`).
  - Explicit `:focus-visible` outlines (`2px solid var(--color-accent)`) and `@media (prefers-reduced-motion: reduce)` handling.
- **Starlight handbook** (`site/src/styles/starlight-custom.css`):
  - Single deduplicated dark-emerald theme block (`:root, :root[data-theme='light']`) with `--sl-color-text-invert: #09090b` and WCAG AA `>= 4.5:1` contrast across semantic callout tokens (`--sl-color-blue`, `--sl-color-red`, `--sl-color-purple`, `--sl-color-orange`, `--sl-color-green`) and muted gray tokens (`--sl-color-gray-3`, `--sl-color-gray-4`).
  - Explicit `:focus-visible` outline and `@media (prefers-reduced-motion: reduce)` overrides.

## 3. Pointer-Only Operations (Accepted by Design)

| Operation | Keyboard Alternative |
|-----------|----------------------|
| Zone / entity / landmark / spawn / tile / prop / encounter / item grid placement | Tools switch via `V Z C E L S T O N I`; properties/coordinates remain editable in inspectors |
| Drag box-select | `Ctrl+A`, `Ctrl+K` SearchOverlay, `[` / `]` zone cycling (`INF-FT-009`), Object List tree (`Tab` + `Enter`/`Space`), minimap `Shift+Click` (`ED-FT-008`) |
| Drag zone resize handles | Numeric `gridX` / `gridY` / `gridWidth` / `gridHeight` inputs in Zone Properties |
| Freehand connection rubber-band | `C` tool, Speed Panel **Connect From Here** spatial picker + `wf-sp-pick-search` off-screen zone selector |
| Canvas pan (wheel / Space-drag / right-drag) | `[` / `]` zone cycling (`INF-FT-009`), minimap `Arrow` keys / `Enter`/`Space`, Object List / `Ctrl+K` auto-frame, Speed Panel **Fit**, numeric viewport controls |

## 4. Known Residual Gaps

- Canvas `role="img"` does not expose a dynamic accessibility-tree summary of every spatial node (use `Ctrl+K` SearchOverlay or the **Objects** tab).
- Validation and review health indicators use color chips alongside explicit text labels (`Valid`, issue count, `Ready`/`Healthy`/`Degraded`/`Blocked`).
