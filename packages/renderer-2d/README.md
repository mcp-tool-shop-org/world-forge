<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.ja.md">日本語</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.zh.md">中文</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.es.md">Español</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.fr.md">Français</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.hi.md">हिन्दी</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.it.md">Italiano</a> | <a href="https://github.com/mcp-tool-shop-org/world-forge/blob/main/README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/renderer-2d/logo.png" alt="World Forge" width="400">
</p>

# @world-forge/renderer-2d

PixiJS-based 2D renderer for [World Forge](https://github.com/mcp-tool-shop-org/world-forge) world maps.

## Scope & Design Philosophy

`@world-forge/renderer-2d` is intentionally maintained as a lightweight, minimal 2D embeddable PixiJS v8 viewer for runtime and preview integrations. Rich 2.5D authoring workflows—including parallax/skyline layer editing, interactive minimap click-to-select, and multi-target engine scene generation—live in `@world-forge/editor` and the engine exporters (`@world-forge/export-unreal`, `@world-forge/export-godot`, `@world-forge/export-ai-rpg`).

## Install

```bash
npm install @world-forge/renderer-2d
```

## Usage

Mount `WorldViewport` onto a DOM-attached container element with `await viewport.init(containerEl)`. Parent world-space gameplay renderers onto `viewport.world` (so they pan and zoom together), parent `ParallaxRenderer.container` behind `viewport.world` on `viewport.app.stage`, and parent screen-space HUD widgets (`MinimapRenderer`, `DiagnosticsOverlay`) onto `viewport.app.stage`.

Because `ParallaxRenderer.update()` reads PixiJS v8's synchronous `Assets.cache`, preload each referenced `AssetEntry.path` via `await Assets.load(asset.path)` beforehand (uncached or blank paths render tinted placeholder rects):

```typescript
import { Assets } from 'pixi.js';
import type { WorldProject } from '@world-forge/schema';
import {
  WorldViewport,
  ParallaxRenderer,
  TileLayerRenderer,
  ZoneOverlayRenderer,
  ConnectionRenderer,
  EntityRenderer,
  MinimapRenderer,
  DiagnosticsOverlay,
} from '@world-forge/renderer-2d';

export async function mountWorld(containerEl: HTMLElement, project: WorldProject) {
  const { gridWidth, gridHeight, tileSize } = project.map;
  const viewport = new WorldViewport({ width: 1280, height: 720, gridWidth, gridHeight, tileSize });
  await viewport.init(containerEl); // containerEl must be attached to the DOM

  // Stage-space backdrop behind viewport.world
  const parallax = new ParallaxRenderer({ tileSize });
  viewport.app.stage.addChildAt(parallax.container, 0);

  // World-space gameplay layers (pan + zoom with viewport.world)
  const tiles = new TileLayerRenderer(tileSize);
  const zones = new ZoneOverlayRenderer({ tileSize });
  const connections = new ConnectionRenderer(tileSize);
  const entities = new EntityRenderer(tileSize);
  viewport.world.addChild(tiles.container, zones.container, connections.container, entities.container);

  // Screen-space HUD overlays on viewport.app.stage
  const minimap = new MinimapRenderer({ size: 160, gridWidth, gridHeight });
  const hud = new DiagnosticsOverlay({ x: 8, y: 8 });
  viewport.app.stage.addChild(minimap.container, hud.container);

  // Preload parallax textures into PixiJS Assets.cache before synchronous update()
  const parallaxRefs = new Set(
    project.zones.flatMap((z) => (z.parallaxLayers ?? []).map((l) => l.assetRef)),
  );
  await Promise.all(
    project.assets
      .filter((a) => parallaxRefs.has(a.id) && a.path.trim().length > 0)
      .map((a) => Assets.load(a.path.trim())),
  );

  parallax.update(project.zones, project.assets, { x: viewport.panX, y: viewport.panY });
  tiles.update(project.tileLayers, project.tilesets, project.zones);
  zones.update(project.zones, project.districts);
  connections.update(project.zones, project.connections);
  const zonePositions = new Map(
    project.zones.map((z) => [z.id, { x: z.gridX, y: z.gridY, elevation: z.elevation }]),
  );
  entities.update(project.entityPlacements, zonePositions);
  minimap.update(project.zones, project.districts);

  return {
    pan(dx: number, dy: number) {
      viewport.pan(dx, dy);
      parallax.applyPan(viewport.panX, viewport.panY);
    },
    destroy() {
      parallax.destroy();
      tiles.destroy();
      zones.destroy();
      connections.destroy();
      entities.destroy();
      minimap.destroy();
      hud.destroy();
      viewport.destroy();
    },
  };
}
```

## Components

- **WorldViewport** — PixiJS Application wrapper with pan, zoom, grid overlay (`await viewport.init(containerEl)` to mount; `viewport.destroy()` to release GPU/canvas resources)
- **ZoneOverlayRenderer** — zone boundaries with district coloring, selection/hover; `setShowElevation` toggles 2.5D elevation cues (drop shadow, sunken tint, dashed multi-level outline)
- **ParallaxRenderer** — depth-sorted backdrop sprites resolved from `ParallaxLayer.assetRef` → `AssetEntry.path` (draws tinted placeholder rects when `AssetEntry.path` is missing or not yet preloaded into PixiJS `Assets.cache` via `await Assets.load(asset.path)`) behind the `viewport.world` gameplay container; `setShowParallax` toggles them, `applyPan` scrolls each layer by its `scrollFactor` relative to `WorldViewport` pan
- **ConnectionRenderer** — lines between zones, arrows for one-way, dashed for conditional
- **EntityRenderer** — role-based entity icons (`npc`, `enemy`, `merchant`, `quest-giver`, `companion`, `boss`)
- **TileLayerRenderer** — z-ordered tile layers with tag-based coloring
- **MinimapRenderer** — scaled overview with viewport indicator (mount on `viewport.app.stage` in screen space)
- **DiagnosticsOverlay** — developer HUD listing each renderer's `className`, `childCount`, and `destroyed` flag (mount on `viewport.app.stage` in screen space)

## License

MIT
