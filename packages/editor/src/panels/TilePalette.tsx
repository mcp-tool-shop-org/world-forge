import type { CSSProperties } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { fallbackTileColor } from '../tile-render.js';
import { buttonBase } from '../ui/styles.js';
import { toSafeCssImageUrl } from '../ui/safe-css-url.js';
import type { Tileset, TileDefinition } from '@world-forge/schema';
import { EmptyState } from './shared.js';

/** Swatch background for a tile — the sliced sheet image when available, else its fallback color. */
export function tileSwatchStyle(tileset: Tileset, def: TileDefinition, size: number): CSSProperties {
  const safeUrl = toSafeCssImageUrl(tileset.imagePath);
  if (safeUrl) {
    const sheetW = (tileset.imageWidth ?? tileset.tileWidth) * (size / tileset.tileWidth);
    const sheetH = (tileset.imageHeight ?? tileset.tileHeight) * (size / tileset.tileHeight);
    return {
      width: size, height: size,
      backgroundImage: safeUrl,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: `-${def.col * size}px -${def.row * size}px`,
      backgroundSize: `${sheetW}px ${sheetH}px`,
      imageRendering: 'pixelated',
    };
  }
  return { width: size, height: size, background: fallbackTileColor(def.tags) };
}

/**
 * Tile Palette — pick the active tile / tileset / layer for the tile-paint brush.
 * Self-gating: renders only while the tile-paint tool is active. "New tileset"
 * seeds floor/wall/water/door tiles so the user can paint immediately without art.
 */
export function TilePalette() {
  const { project, addTileset, updateTileset, addTileLayer, removeTileLayer } = useProjectStore(useShallow((s) => ({
    project: s.project,
    addTileset: s.addTileset,
    updateTileset: s.updateTileset,
    addTileLayer: s.addTileLayer,
    removeTileLayer: s.removeTileLayer,
  })));
  const {
    activeTool, activeTilesetId, activeTileId, activeTileLayerId, tileEraseMode,
    setActiveTileset, setActiveTile, setActiveTileLayer, toggleTileEraseMode,
  } = useEditorStore(useShallow((s) => ({
    activeTool: s.activeTool,
    activeTilesetId: s.activeTilesetId,
    activeTileId: s.activeTileId,
    activeTileLayerId: s.activeTileLayerId,
    tileEraseMode: s.tileEraseMode,
    setActiveTileset: s.setActiveTileset,
    setActiveTile: s.setActiveTile,
    setActiveTileLayer: s.setActiveTileLayer,
    toggleTileEraseMode: s.toggleTileEraseMode,
  })));

  if (activeTool !== 'tile-paint') return null;

  const tilesets = project.tilesets ?? [];
  const layers = project.tileLayers ?? [];
  const activeTileset = tilesets.find((t) => t.id === activeTilesetId) ?? tilesets[0];
  const activeLayerId = activeTileLayerId ?? layers[0]?.id ?? null;

  const createTileset = () => {
    const id = `tileset-${Date.now()}`;
    addTileset({
      id, name: `Tileset ${tilesets.length + 1}`,
      tileWidth: project.map.tileSize, tileHeight: project.map.tileSize,
      tiles: [
        { id: `${id}-floor`, tilesetId: id, row: 0, col: 0, tags: ['floor'], walkable: true, opacity: 1 },
        { id: `${id}-wall`, tilesetId: id, row: 0, col: 1, tags: ['wall'], walkable: false, opacity: 1 },
        { id: `${id}-water`, tilesetId: id, row: 0, col: 2, tags: ['water'], walkable: false, opacity: 1 },
        { id: `${id}-door`, tilesetId: id, row: 0, col: 3, tags: ['door'], walkable: true, opacity: 1 },
      ],
    });
    setActiveTileset(id);
    setActiveTile(`${id}-floor`);
  };

  const createLayer = () => {
    const id = `tile-layer-${Date.now()}`;
    addTileLayer({ id, name: `Layer ${layers.length + 1}`, zIndex: layers.length, tiles: [] });
    setActiveTileLayer(id);
  };

  const row = (active: boolean): CSSProperties => ({
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '3px 6px', marginBottom: 2, fontSize: 12, cursor: 'pointer', borderRadius: 3,
    background: active ? 'color-mix(in srgb, var(--wf-accent) 20%, transparent)' : 'var(--wf-bg-control)',
    border: `1px solid ${active ? 'var(--wf-accent)' : 'var(--wf-border-default)'}`,
    color: 'var(--wf-text-primary)',
  });
  const addBtn: CSSProperties = { ...buttonBase, padding: '2px 6px', fontSize: 11, borderRadius: 3, marginTop: 2 };
  const sectionLabel: CSSProperties = { marginTop: 12, fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 };

  return (
    <div style={{ marginTop: 12 }} data-testid="wf-tile-palette">
      <div style={{ ...sectionLabel, marginTop: 0 }}>Tile Layers</div>
      {layers.length === 0 && (
        <EmptyState
          title="No tile layers"
          description="Painting creates a layer, or add one here to start."
          icon={'\u25A6'}
          actions={[{ label: '+ New layer', onClick: createLayer }]}
        />
      )}
      {layers.map((l) => (
        <div key={l.id} style={{ ...row(l.id === activeLayerId), cursor: 'default', gap: 4, minWidth: 0 }}>
          <button
            type="button"
            aria-pressed={l.id === activeLayerId}
            onClick={() => setActiveTileLayer(l.id)}
            style={{
              flex: 1, minWidth: 0, textAlign: 'left', background: 'transparent', border: 'none', padding: 0,
              cursor: 'pointer', font: 'inherit', color: 'inherit', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}
          >
            {l.name} <span style={{ color: 'var(--wf-text-muted)' }}>({l.tiles.length})</span>
          </button>
          <button
            type="button"
            title="Delete layer"
            aria-label={`Delete layer ${l.name}`}
            style={{ ...buttonBase, padding: '0 5px', fontSize: 12, flexShrink: 0 }}
            onClick={() => { removeTileLayer(l.id); if (activeTileLayerId === l.id) setActiveTileLayer(null); }}
          >×</button>
        </div>
      ))}
      <button type="button" style={addBtn} onClick={createLayer}>+ New layer</button>

      <div style={sectionLabel}>Tilesets</div>
      {tilesets.length === 0 && <div style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>No tilesets — create one to start painting.</div>}
      {tilesets.map((ts) => {
        const tsActive = ts.id === (activeTilesetId ?? tilesets[0]?.id);
        return (
          <button
            key={ts.id}
            type="button"
            aria-pressed={tsActive}
            style={{ ...row(tsActive), width: '100%', textAlign: 'left', font: 'inherit', gap: 4, minWidth: 0 }}
            onClick={() => setActiveTileset(ts.id)}
          >
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {ts.name} <span style={{ color: 'var(--wf-text-muted)' }}>({ts.tiles.length})</span>
            </span>
            <span style={{ color: ts.imagePath ? 'var(--wf-success-text)' : 'var(--wf-text-muted)', fontSize: 10, flexShrink: 0 }}>{ts.imagePath ? 'img' : 'color'}</span>
          </button>
        );
      })}
      <button type="button" style={addBtn} onClick={createTileset}>+ New tileset</button>

      {activeTileset && (
        <>
          <div style={sectionLabel}>Tiles — {activeTileset.name}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {activeTileset.tiles.map((t) => {
              const active = t.id === activeTileId;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Select tile ${t.tags.join(', ') || 'tile'} (${t.row}, ${t.col})`}
                  title={`${t.tags.join(', ') || 'tile'} (r${t.row} c${t.col})`}
                  onClick={() => setActiveTile(t.id)}
                  style={{
                    padding: 0, cursor: 'pointer', lineHeight: 0, background: 'none',
                    border: `2px solid ${active ? 'var(--wf-accent)' : 'var(--wf-border-default)'}`, borderRadius: 3,
                  }}
                >
                  <span style={{ display: 'block', ...tileSwatchStyle(activeTileset, t, 28) }} />
                </button>
              );
            })}
          </div>
          {(() => {
            const activeTile = activeTileset.tiles.find((t) => t.id === activeTileId);
            if (!activeTile) return null;
            return (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!activeTile.walkable}
                  onChange={() => updateTileset(activeTileset.id, {
                    tiles: activeTileset.tiles.map((t) => t.id === activeTile.id ? { ...t, walkable: !t.walkable } : t),
                  })}
                /> Solid <span style={{ color: 'var(--wf-text-muted)', fontSize: 10 }}>(blocks movement — exports collision)</span>
              </label>
            );
          })()}
        </>
      )}

      <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 12, cursor: 'pointer' }}>
        <input type="checkbox" checked={tileEraseMode} onChange={toggleTileEraseMode} /> Erase mode
        <span style={{ color: 'var(--wf-text-muted)', fontSize: 10 }}>(or hold Alt)</span>
      </label>
      <div style={{ marginTop: 6, fontSize: 10, color: 'var(--wf-text-muted)' }}>Use Quick Create for one cell or drag to paint the active layer.</div>
    </div>
  );
}
