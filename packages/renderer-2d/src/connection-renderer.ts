// connection-renderer.ts — zone connection lines/arrows

import { Container, Graphics } from 'pixi.js';
import type { Zone, ZoneConnection } from '@world-forge/schema';
import type { DiagnosticInfo } from './diagnostics.js';

/** F-52c90207: upper bound on dash segments per connection line. */
const MAX_DASH_SEGMENTS = 4096;

export class ConnectionRenderer {
  container: Container;
  private tileSize: number;
  private destroyed = false;

  constructor(tileSize: number) {
    this.tileSize = tileSize;
    this.container = new Container();
  }

  /**
   * INF-A-010: Tear down the renderer and release all PixiJS resources.
   * Destroys the container and every Graphics child recursively.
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
      className: 'ConnectionRenderer',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  update(zones: Zone[], connections: ZoneConnection[]): void {
    if (this.destroyed) {
      console.warn('ConnectionRenderer.update: renderer has been destroyed — skipping. Create a new ConnectionRenderer instance to continue rendering.');
      return;
    }
    // INF-A-003: destroy removed children so Graphics objects don't leak.
    const removed = this.container.removeChildren();
    for (const child of removed) child.destroy({ children: true });
    if (!Number.isFinite(this.tileSize) || this.tileSize <= 0) return;
    const zoneMap = new Map(zones.map((z) => [z.id, z]));

    // F-77095738: aggregate missing from/to zone ids into one warning per
    // update, matching EntityRenderer.update / TileLayerRenderer.update.
    const missingByZone = new Map<string, number>();
    let skipped = 0;

    for (const conn of connections) {
      const from = zoneMap.get(conn.fromZoneId);
      const to = zoneMap.get(conn.toZoneId);
      if (!from || !to) {
        skipped += 1;
        if (!from) missingByZone.set(conn.fromZoneId, (missingByZone.get(conn.fromZoneId) ?? 0) + 1);
        if (!to) missingByZone.set(conn.toZoneId, (missingByZone.get(conn.toZoneId) ?? 0) + 1);
        continue;
      }

      if (
        !Number.isFinite(from.gridX) || !Number.isFinite(from.gridY)
        || !Number.isFinite(from.gridWidth) || !Number.isFinite(from.gridHeight)
        || !Number.isFinite(to.gridX) || !Number.isFinite(to.gridY)
        || !Number.isFinite(to.gridWidth) || !Number.isFinite(to.gridHeight)
      ) {
        continue;
      }

      const fx = (from.gridX + from.gridWidth / 2) * this.tileSize;
      const fy = (from.gridY + from.gridHeight / 2) * this.tileSize;
      const tx = (to.gridX + to.gridWidth / 2) * this.tileSize;
      const ty = (to.gridY + to.gridHeight / 2) * this.tileSize;
      if (
        !Number.isFinite(fx) || !Number.isFinite(fy)
        || !Number.isFinite(tx) || !Number.isFinite(ty)
      ) {
        continue;
      }

      const g = new Graphics();
      const isDashed = !!conn.condition;
      // F-8a7e82c7 / F-77f54440: unconditional stroke >=3:1 on navy 0x1a1a2e;
      // conditional amber-gold stroke at 2px / 0.9 alpha for >=3:1 visibility over walls/doors.
      const style = {
        width: isDashed ? 2 : 1,
        color: isDashed ? 0xffcc33 : 0xb0b0b0,
        alpha: 0.9,
      };

      const dx = tx - fx;
      const dy = ty - fy;
      const dist = Math.hypot(dx, dy);

      if (isDashed) {
        // F-7f5f8d32: PixiJS v8 Graphics has no setLineDash — draw dash
        // segments along (fx,fy)→(tx,ty), same loop as ZoneOverlayRenderer.
        const dashLen = Math.max(4, Math.floor(this.tileSize / 4));
        const gapLen = Math.max(3, Math.floor(dashLen * 0.6));
        this.drawDashedLine(g, fx, fy, tx, ty, dashLen, gapLen, style);
      } else {
        g.moveTo(fx, fy);
        g.lineTo(tx, ty);
        g.stroke(style);
      }

      // F-77f54440: Arrowhead for one-way connections, pulled back from target
      // center so converging arrows remain legible, and skipped on self-connections.
      if (!conn.bidirectional && Number.isFinite(dist) && dist > 0) {
        const ux = dx / dist;
        const uy = dy / dist;
        const tipBack = Math.min(Math.max(this.tileSize * 0.45, 10), dist * 0.35);
        const ax = tx - ux * tipBack;
        const ay = ty - uy * tipBack;
        const angle = Math.atan2(dy, dx);
        const headLen = Math.min(8, dist * 0.35);
        g.moveTo(ax, ay);
        g.lineTo(
          ax - headLen * Math.cos(angle - Math.PI / 6),
          ay - headLen * Math.sin(angle - Math.PI / 6),
        );
        g.moveTo(ax, ay);
        g.lineTo(
          ax - headLen * Math.cos(angle + Math.PI / 6),
          ay - headLen * Math.sin(angle + Math.PI / 6),
        );
        g.stroke(style);
      }

      this.container.addChild(g);
    }

    if (missingByZone.size > 0) {
      const parts = Array.from(missingByZone.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([zoneId, count]) => `"${zoneId}" (${count})`)
        .join(', ');
      console.warn(
        `ConnectionRenderer.update: ${skipped} connection${skipped === 1 ? '' : 's'} reference ${missingByZone.size} missing zone${missingByZone.size === 1 ? '' : 's'} — skipping lines for ${parts}. Check that each endpoint zone exists.`,
      );
    }
  }

  /**
   * Draw a dashed segment along (x1,y1)→(x2,y2). PixiJS v8 Graphics has no
   * setLineDash, so each dash is its own stroked moveTo/lineTo.
   */
  private drawDashedLine(
    g: Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    dashLen: number,
    gapLen: number,
    style: { width: number; color: number; alpha: number },
  ): void {
    if (
      !Number.isFinite(x1) || !Number.isFinite(y1)
      || !Number.isFinite(x2) || !Number.isFinite(y2)
      || !Number.isFinite(dashLen) || dashLen <= 0
      || !Number.isFinite(gapLen) || gapLen < 0
    ) {
      return;
    }
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len <= 0) return;
    const stride = dashLen + gapLen;
    if (!Number.isFinite(stride) || stride <= 0) return;
    const ux = dx / len;
    const uy = dy / len;
    const scale = len / stride > MAX_DASH_SEGMENTS
      ? (len / MAX_DASH_SEGMENTS) / stride
      : 1;
    const effDash = dashLen * scale;
    const effStride = stride * scale;
    let drew = false;
    for (let i = 0, d = 0; d < len && i < MAX_DASH_SEGMENTS; i++, d += effStride) {
      const segLen = Math.min(effDash, len - d);
      const sx = x1 + ux * d;
      const sy = y1 + uy * d;
      const ex = x1 + ux * (d + segLen);
      const ey = y1 + uy * (d + segLen);
      g.moveTo(sx, sy).lineTo(ex, ey);
      drew = true;
    }
    if (drew) {
      g.stroke(style);
    }
  }
}
