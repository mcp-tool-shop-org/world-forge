// entity-renderer.ts — entity placement icons

import { Container, Graphics, Text } from 'pixi.js';
import type { EntityPlacement, EntityRole } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';

export interface EntityRenderOptions {
  hoveredEntityId?: string;
  selectedEntityId?: string;
}

export type EntityMarkerShape = 'circle' | 'hexagon' | 'square' | 'triangle' | 'diamond' | 'boss-diamond';

const ROLE_COLORS: Record<EntityRole, number> = {
  'npc': 0x4a9eff,
  'enemy': 0xff4444,
  'merchant': 0xffd700,
  'quest-giver': 0x44ff44,
  'companion': 0x44ffaa,
  'boss': 0xff2222,
};

const ROLE_SHAPES: Record<EntityRole, EntityMarkerShape> = {
  'npc': 'circle',
  'enemy': 'diamond',
  'merchant': 'square',
  'quest-giver': 'triangle',
  'companion': 'hexagon',
  'boss': 'boss-diamond',
};

const MARKER_BORDER_STYLE = { width: 1.5, color: 0x0d1117, alpha: 0.9 };
const LABEL_FONT_SIZE = 11;
const LABEL_CHAR_ADVANCE = 0.6;
const CHIP_PAD_X = 4;
const CHIP_PAD_Y = 2;

export class EntityRenderer {
  container: Container;
  private tileSize: number;
  private destroyed = false;
  private opts: EntityRenderOptions = {};

  constructor(tileSize: number) {
    this.tileSize = tileSize;
    this.container = new Container();
  }

  /**
   * INF-A-009: Tear down the renderer and release all PixiJS resources.
   * Destroys the container and every Graphics/Text child recursively.
   * After calling destroy(), subsequent update() calls are no-ops (with a warning).
   * Idempotent — safe to call multiple times.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
  }

  /**
   * INF-B-008: Lifecycle observability. Safe to call at any time, including
   * after destroy(). Never mutates state.
   */
  getDiagnostics(): DiagnosticInfo {
    return {
      className: 'EntityRenderer',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  update(
    entities: EntityPlacement[],
    zonePositions: Map<string, { x: number; y: number; elevation?: number }>,
    opts?: Partial<EntityRenderOptions>,
  ): void {
    if (this.destroyed) {
      console.warn('EntityRenderer.update: renderer has been destroyed — skipping. Create a new EntityRenderer instance to continue rendering.');
      return;
    }
    if (opts) Object.assign(this.opts, opts);
    // INF-A-002: destroy removed children so Graphics + Text objects don't leak.
    const removed = this.container.removeChildren();
    for (const child of removed) child.destroy({ children: true });
    if (!Number.isFinite(this.tileSize) || this.tileSize <= 0) return;

    // R2D-B-002: Aggregate missing-zone refs into a single warning per update
    // rather than per entity. The log stays readable when many entities share
    // the same orphan zone, and a high-churn scene no longer drowns
    // diagnostics.
    const missingByZone = new Map<string, string[]>();
    const { hoveredEntityId, selectedEntityId } = this.opts;
    const pendingLabels: Array<{
      x: number;
      y: number;
      size: number;
      text: string;
      isSelected: boolean;
    }> = [];

    for (const ep of entities) {
      const zonePos = zonePositions.get(ep.zoneId);
      if (!zonePos) {
        let bucket = missingByZone.get(ep.zoneId);
        if (!bucket) {
          bucket = [];
          missingByZone.set(ep.zoneId, bucket);
        }
        bucket.push(ep.entityId);
        continue;
      }

      const rawGx = ep.gridX ?? zonePos.x + 2;
      const rawGy = ep.gridY ?? zonePos.y + 2;
      if (!Number.isFinite(rawGx) || !Number.isFinite(rawGy)) continue;
      const x = rawGx * this.tileSize;
      const elev = typeof zonePos.elevation === 'number' && Number.isFinite(zonePos.elevation)
        ? zonePos.elevation
        : 0;
      const y = rawGy * this.tileSize - Math.min(Math.max(elev, -10), 10) * 0.8;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const color = Object.prototype.hasOwnProperty.call(ROLE_COLORS, ep.role)
        ? ROLE_COLORS[ep.role]
        : 0xcccccc;
      const shape = Object.prototype.hasOwnProperty.call(ROLE_SHAPES, ep.role)
        ? ROLE_SHAPES[ep.role]
        : 'circle';
      const size = ep.role === 'boss' ? 10 : 6;
      const isSelected = ep.entityId === selectedEntityId;
      const isHovered = ep.entityId === hoveredEntityId;

      const g = new Graphics();

      if (isSelected || isHovered) {
        const ringR = size + (isSelected ? 4 : 3);
        g.circle(x, y, ringR).stroke({ width: 3.5, color: 0x0d1117, alpha: 0.75 });
        g.circle(x, y, ringR).stroke({
          width: isSelected ? 2 : 1.5,
          color: isSelected ? 0xf0f6fc : 0x79c0ff,
          alpha: isSelected ? 0.95 : 0.9,
        });
      }

      if (shape === 'circle') {
        g.circle(x, y, size).fill(color).stroke(MARKER_BORDER_STYLE);
      } else if (shape === 'hexagon') {
        const hexR = size + 1;
        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3 - Math.PI / 2;
          const vx = x + hexR * Math.cos(angle);
          const vy = y + hexR * Math.sin(angle);
          if (i === 0) g.moveTo(vx, vy);
          else g.lineTo(vx, vy);
        }
        g.closePath();
        g.fill(color).stroke(MARKER_BORDER_STYLE);
      } else if (shape === 'diamond' || shape === 'boss-diamond') {
        g.moveTo(x, y - size);
        g.lineTo(x + size, y);
        g.lineTo(x, y + size);
        g.lineTo(x - size, y);
        g.closePath();
        g.fill(color).stroke(MARKER_BORDER_STYLE);
        if (shape === 'boss-diamond') {
          const inner = size * 0.55;
          g.moveTo(x, y - inner);
          g.lineTo(x + inner, y);
          g.lineTo(x, y + inner);
          g.lineTo(x - inner, y);
          g.closePath();
          g.stroke({ width: 1.5, color: 0xf0f6fc, alpha: 0.9 });
        }
      } else if (shape === 'triangle') {
        // F-9347649b: quest-giver vs companion by shape, not only hue.
        g.moveTo(x, y - size);
        g.lineTo(x + size, y + size);
        g.lineTo(x - size, y + size);
        g.closePath();
        g.fill(color).stroke(MARKER_BORDER_STYLE);
      } else {
        g.rect(x - size, y - size, size * 2, size * 2).fill(color).stroke(MARKER_BORDER_STYLE);
      }

      this.container.addChild(g);

      if (isHovered || isSelected) {
        const trimmedName = typeof ep.name === 'string' ? ep.name.trim() : '';
        const text = trimmedName.length > 0 ? trimmedName : ep.entityId;
        pendingLabels.push({ x, y, size, text, isSelected });
      }
    }

    // F-33d7fd17: Render hovered/selected label chips in a foreground pass after
    // all entity markers so sibling glyphs never occlude labels.
    for (const item of pendingLabels) {
      const label = new Text({
        text: item.text,
        style: { fontSize: LABEL_FONT_SIZE, fill: 0xf0f6fc, fontFamily: 'monospace' },
      });
      const pixiW = typeof (label as { width?: number }).width === 'number'
        && Number.isFinite((label as { width?: number }).width)
        && (label as { width: number }).width > 0
        ? (label as { width: number }).width
        : 0;
      const textW = Math.max(pixiW, item.text.length * LABEL_FONT_SIZE * LABEL_CHAR_ADVANCE);
      const chipW = textW + CHIP_PAD_X * 2;
      const chipH = LABEL_FONT_SIZE + CHIP_PAD_Y * 2 + 2;
      const chipX = item.x + item.size + 4;
      const chipY = item.y - chipH / 2;

      const chipBg = new Graphics();
      chipBg.rect(chipX, chipY, chipW, chipH).fill({ color: 0x000000, alpha: 0.8 });
      chipBg.rect(chipX, chipY, chipW, chipH).stroke({
        width: 1,
        color: item.isSelected ? 0xf0f6fc : 0x30363d,
        alpha: 0.9,
      });
      this.container.addChild(chipBg);

      label.position.set(chipX + CHIP_PAD_X, chipY + CHIP_PAD_Y);
      this.container.addChild(label);
    }

    // R2D-B-002: emit one consolidated warning summarising all orphan entities.
    if (missingByZone.size > 0) {
      const totalEntities = Array.from(missingByZone.values()).reduce((n, b) => n + b.length, 0);
      const parts = Array.from(missingByZone.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([zoneId, ids]) => {
          const preview = ids.slice(0, 5).map((id) => `"${id}"`).join(', ');
          const more = ids.length > 5 ? ` … (+${ids.length - 5} more)` : '';
          return `  - zone "${zoneId}" (${ids.length} entit${ids.length === 1 ? 'y' : 'ies'}): ${preview}${more}`;
        })
        .join('\n');
      console.warn(
        `EntityRenderer.update: ${totalEntities} entit${totalEntities === 1 ? 'y' : 'ies'} reference ${missingByZone.size} missing zone${missingByZone.size === 1 ? '' : 's'} (no position registered) — skipping placement.\n${parts}\nCheck that each zone exists and is registered in zonePositions.`,
      );
    }
  }
}
