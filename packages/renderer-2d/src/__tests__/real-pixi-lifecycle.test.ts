// real-pixi-lifecycle.test.ts — F-41e182c6 / F-0916e79f
// Exercises WorldViewport and ParallaxRenderer against real (unmocked) PixiJS v8
// objects so ResizePlugin / Assets.cache interactions cannot be masked by mocks.

import { describe, it, expect, vi } from 'vitest';
import { Container } from 'pixi.js';
import { WorldViewport } from '../viewport.js';
import { ParallaxRenderer } from '../parallax-renderer.js';
import type { AssetEntry, Zone } from '@world-forge/schema';

describe('Real PixiJS v8 lifecycle & cache guards (F-41e182c6, F-0916e79f)', () => {
  it('F-41e182c6: WorldViewport.destroy() before init() does not throw _cancelResize and destroys world children', () => {
    const vp = new WorldViewport({
      width: 640,
      height: 480,
      gridWidth: 20,
      gridHeight: 15,
      tileSize: 32,
    });
    const child = new Container();
    vp.world.addChild(child);

    expect(() => vp.destroy()).not.toThrow();
    expect(vp.world.destroyed).toBe(true);
    expect(child.destroyed).toBe(true);

    // Idempotent second destroy and post-destroy getDiagnostics remain safe on real PixiJS.
    expect(() => vp.destroy()).not.toThrow();
    expect(vp.getDiagnostics()).toEqual({
      className: 'WorldViewport',
      destroyed: true,
      childCount: 0,
    });
  });

  it('F-0916e79f: ParallaxRenderer falls back to Graphics placeholder without Pixi cache-miss warnings when path is uncached', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const renderer = new ParallaxRenderer({ tileSize: 32 });
    const assets: AssetEntry[] = [
      { id: 'bg-uncached', kind: 'background', label: 'Uncached Sky', path: 'assets/uncached-sky.png', tags: [] },
    ];
    const zones: Zone[] = [
      {
        id: 'z1',
        name: 'Zone 1',
        gridX: 0,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 3,
        parallaxLayers: [
          { id: 'far', depth: 100, assetRef: 'bg-uncached', scrollFactor: 0.25 },
        ],
      } as unknown as Zone,
    ];

    renderer.update(zones, assets);
    expect(renderer.container.children).toHaveLength(1);
    const layerContainer = renderer.container.children[0] as Container;
    expect(layerContainer.children).toHaveLength(1);
    expect(layerContainer.children[0].constructor.name).toBe('Graphics');
    expect(warnSpy).not.toHaveBeenCalled();

    renderer.destroy();
    warnSpy.mockRestore();
  });
});
