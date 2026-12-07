# Accessibility Audit — World Forge

Living engineering audit summary at the repository root.

- **Full engineering audit:** [`docs/a11y-audit.md`](./docs/a11y-audit.md)
- **Published user contract:** [`site/src/content/docs/handbook/accessibility.md`](./site/src/content/docs/handbook/accessibility.md) (`/world-forge/handbook/accessibility/`)
- **Last reviewed:** 2026-12-07 (Stage D visual & accessibility polish pass)

## Shipped Surfaces

| Surface | Support |
|---------|---------|
| Modal dialogs (8 `ModalFrame` dialogs + `SearchOverlay` + `SpeedPanel`) | `role="dialog"`, `aria-modal="true"`, accessible labels, `Tab`/`Shift+Tab` focus trap, `Escape` dismissal, opener focus restoration |
| WAI-ARIA tab bars (`App.tsx`, `BuildCatalogPanel`, `TemplateManager`, `PresetBrowser`) | `role="tablist"`, `role="tab"`, `aria-selected`, roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End`, `role="tabpanel"` |
| Menus (`Shift+F10` / `ContextMenu` canvas menu & top-bar `wf-save-menu`) | `role="menu"`, `role="menuitem"`, `ArrowDown`/`ArrowUp`/`Home`/`End` navigation, `Escape` dismissal, focus restoration |
| Dual Toast & banner live regions (`Toast.tsx`, `App.tsx`, `ErrorBoundary.tsx`) | `role="status"` (`aria-live="polite"`) for info/success/reading; `role="alert"` (`aria-live="assertive"`, sticky on error) for warnings, errors, crash/autosave/file banners, and `ScopedErrorBoundary` cards |
| Theme contrast & focus indicators (`theme.css`, `Canvas.tsx`, `site/`) | WCAG AA (`>= 4.5:1` text, `>= 3:1` UI/borders) across Dark & Light editor themes, theme-aware Canvas palettes/pills/marker outlines, Starlight callouts, and global `:focus-visible` rings + `prefers-reduced-motion` |
| Marketing landing page (`MarketingLayout.astro`, `DataTable.astro`) | `Skip to content` link, `<main id="main-content">`, labeled `Primary`/`Footer` navs, `Mobile navigation` disclosure (`aria-expanded`, `aria-controls`, `Escape`), focusable horizontal table regions |
| Canvas & Object List | Canvas `role="img"` (`aria-label="World map canvas"`, `tabIndex={0}`), `Space`-pan activating-control focus guard, minimap click-to-select & `Shift+Click` multi-select (`ED-FT-008`), `[` / `]` keyboard canvas zone cycling (`INF-FT-009`), keyboard-operable Object List tree + filter |
| Global hotkeys | `Ctrl+S`, `Ctrl+K`, `Ctrl+C`/`V`/`D`, `Ctrl+Z`/`Shift+Z`/`Y`, `Ctrl+A`, `Delete`/`Backspace`, `Escape`, `Arrow` nudge (`Shift = 5x`), `[` / `]` cycle zones, `Enter`, `P`/`Shift+P`, `Q` (Speed Panel), `Shift+F10`, `V Z C E L S T O N I` |

## Pointer-Only Operations (Accepted by Design)

| Operation | Keyboard Alternative |
|-----------|----------------------|
| Grid coordinate placement (`zone`, `entity`, `landmark`, `spawn`, `tile`, `prop`, `encounter`, `item`) | Switch tools via `V Z C E L S T O N I`; edit coordinates and properties in inspectors |
| Drag box-select | `Ctrl+A`, `Ctrl+K` SearchOverlay, Object List tree (`Tab` + `Enter`/`Space`) |
| Drag zone resize handles | Numeric `gridX` / `gridY` / `gridWidth` / `gridHeight` inputs in Zone Properties |
| Freehand connection rubber-band | `C` tool, Speed Panel **Connect From Here** spatial picker + `wf-sp-pick-search` off-screen zone selector |
| Canvas pan (wheel / Space-drag / right-drag) | `[` / `]` keyboard zone cycling, minimap click-to-select, Object List / `Ctrl+K` auto-frame, Speed Panel **Fit** |

## Known Residual Gaps

- Canvas `role="img"` does not expose a dynamic accessibility-tree summary of every spatial node (use `Ctrl+K` SearchOverlay or the **Objects** tab).
- Validation and review health indicators pair color chips with explicit text labels (`Valid`, issue count, `Ready`/`Healthy`/`Degraded`/`Blocked`).
