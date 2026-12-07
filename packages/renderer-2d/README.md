<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.ja.md">日本語</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.zh.md">中文</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.es.md">Español</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.fr.md">Français</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.hi.md">हिन्दी</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.it.md">Italiano</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/packages/renderer-2d/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/renderer-2d/logo.png" alt="World Forge" width="400">
</p>

# @world-forge/renderer-2d

PixiJS-based 2D renderer for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) world maps.

## Install

```bash
npm install @world-forge/renderer-2d
```

## Components

- **WorldViewport** — PixiJS Application wrapper with pan, zoom, grid overlay
- **ZoneOverlayRenderer** — zone boundaries with district coloring, selection/hover; `setShowElevation` toggles 2.5D elevation cues (drop shadow, sunken tint, dashed multi-level outline)
- **ParallaxRenderer** — depth-sorted backdrop sprites (tinted rects when `imagePath` is missing) behind the gameplay container; `setShowParallax` toggles them, `applyPan` scrolls each layer by its `scrollFactor` relative to `WorldViewport` pan
- **ConnectionRenderer** — lines between zones, arrows for one-way, dashed for conditional
- **EntityRenderer** — role-based entity icons (NPC, enemy, merchant, boss)
- **TileLayerRenderer** — z-ordered tile layers with tag-based coloring
- **MinimapRenderer** — scaled overview with viewport indicator
- **DiagnosticsOverlay** — developer HUD listing each renderer's `className`, `childCount`, and `destroyed` flag

## License

MIT
