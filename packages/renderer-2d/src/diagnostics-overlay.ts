// diagnostics-overlay.ts — INF-FT-003
// Developer/debug HUD for world-forge 2D renderers. Drop it into any stage,
// call setDiagnostics() with the latest snapshot, and it paints a
// semi-transparent info box listing each renderer's class name, child count,
// and destroyed flag. Palette matches the viewport (0x4a9eff / 0xcccccc).

import { Container, Graphics, Text } from 'pixi.js';
import type { DiagnosticInfo } from './diagnostics.js';

export interface DiagnosticsOverlayOptions {
  /** Top-left anchor in screen pixels (default 8, 8). */
  x?: number;
  y?: number;
  /** Width of the info box in pixels (default 280). Grows if a row is wider. */
  width?: number;
}

const DEFAULT_WIDTH = 280;
const PAD = 8;
const LINE_H = 18;
const TITLE_H = 20;
const CLASS_COL = 22;
const CH_COL = 8;
/** 10px monospace advance used when measuring / growing the box. */
const MONO_ADVANCE = 6;

/**
 * INF-FT-003: Renderer diagnostics overlay.
 *
 * Usage:
 *   const overlay = new DiagnosticsOverlay();
 *   app.stage.addChild(overlay.container);
 *   overlay.setDiagnostics([tileRenderer.getDiagnostics(), zoneRenderer.getDiagnostics(), ...]);
 *   // Later, when no longer needed:
 *   overlay.destroy();
 */
export class DiagnosticsOverlay {
  container: Container;
  private diagnostics: DiagnosticInfo[] = [];
  private opts: Required<DiagnosticsOverlayOptions>;
  private destroyed = false;

  constructor(opts: DiagnosticsOverlayOptions = {}) {
    const x = typeof opts.x === 'number' && Number.isFinite(opts.x) ? opts.x : 8;
    const y = typeof opts.y === 'number' && Number.isFinite(opts.y) ? opts.y : 8;
    const width = typeof opts.width === 'number' && Number.isFinite(opts.width) && opts.width > 0
      ? opts.width
      : DEFAULT_WIDTH;
    this.opts = { x, y, width };
    this.container = new Container();
  }

  /**
   * Replace the current diagnostic snapshot and re-render. Accepts any number
   * of DiagnosticInfo objects — one row per renderer.
   */
  setDiagnostics(diagnostics: DiagnosticInfo[]): void {
    if (this.destroyed) {
      console.warn('DiagnosticsOverlay.setDiagnostics: overlay has been destroyed — skipping. Create a new DiagnosticsOverlay instance to continue rendering.');
      return;
    }
    this.diagnostics = diagnostics;
    this.render();
  }

  /**
   * Lifecycle parity with the other renderers. After destroy(), setDiagnostics()
   * is a no-op (with a warning). Idempotent — safe to call multiple times.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
  }

  /** Lifecycle observability — same shape as renderers. */
  getDiagnostics(): DiagnosticInfo {
    return {
      className: 'DiagnosticsOverlay',
      destroyed: this.destroyed,
      childCount: this.container.children.length,
    };
  }

  private render(): void {
    // Tear down prior draw so PixiJS objects don't leak across updates.
    const removed = this.container.removeChildren();
    for (const child of removed) (child as { destroy: (opts: { children: boolean }) => void }).destroy({ children: true });

    const { x, y } = this.opts;
    const pad = PAD;
    const lineH = LINE_H;
    const titleH = TITLE_H;
    const rows = this.diagnostics.length;

    // F-c32b8141: Construct without wordWrap initially so unwrappedTextWidth()
    // measures true single-line glyph widths before computing the grown box width.
    const title = new Text({
      text: `Renderer Diagnostics (${rows})`,
      style: {
        fontSize: 11,
        fill: 0x4a9eff,
        fontFamily: 'monospace',
        wordWrap: false,
      },
    });

    const rowTexts: Text[] = [];
    if (rows === 0) {
      rowTexts.push(new Text({
        text: '(no renderers)',
        style: {
          fontSize: 10,
          fill: 0x8b949e,
          fontFamily: 'monospace',
          wordWrap: false,
        },
      }));
    } else {
      for (let i = 0; i < rows; i++) {
        const d = this.diagnostics[i];
        const valid = d !== null && typeof d === 'object';
        const className = valid && typeof d.className === 'string' && d.className.length > 0
          ? d.className
          : '(unknown)';
        const childCount = valid && typeof d.childCount === 'number' && Number.isFinite(d.childCount)
          ? d.childCount
          : 0;
        const destroyed = valid ? Boolean(d.destroyed) : false;
        const color = destroyed ? 0xf85149 : 0xcccccc;
        const destroyedTag = destroyed ? '[destroyed]' : '';
        const row = `${padRight(className, CLASS_COL)}${padRight(`ch:${childCount}`, CH_COL)}${destroyedTag}`.trimEnd();
        rowTexts.push(new Text({
          text: row,
          style: {
            fontSize: 10,
            fill: color,
            fontFamily: 'monospace',
            wordWrap: false,
          },
        }));
      }
    }

    const rowUnwrappedWidths = rowTexts.map((t) => unwrappedTextWidth(t));
    let measured = unwrappedTextWidth(title);
    for (let i = 0; i < rowUnwrappedWidths.length; i++) {
      if (rowUnwrappedWidths[i] > measured) {
        measured = rowUnwrappedWidths[i];
      }
    }
    const width = Math.max(this.opts.width, measured + 2 * pad);
    const grownInnerW = Math.max(1, width - 2 * pad);
    title.style.wordWrap = true;
    title.style.wordWrapWidth = grownInnerW;
    for (const t of rowTexts) {
      t.style.wordWrap = true;
      t.style.wordWrapWidth = grownInnerW;
    }
    const rowHeights = rowTexts.map((t, idx) => {
      const linesForRow = Math.max(1, Math.ceil(rowUnwrappedWidths[idx] / grownInnerW));
      const pixiH = typeof (t as { height?: number }).height === 'number'
        && Number.isFinite((t as { height?: number }).height)
        ? (t as { height: number }).height
        : 0;
      return Math.max(linesForRow * lineH, pixiH);
    });
    const totalRowsH = rowHeights.reduce((sum, h) => sum + h, 0);
    const boxH = titleH + pad + totalRowsH + pad;

    const bg = new Graphics();
    bg.rect(x, y, width, boxH).fill({ color: 0x000000, alpha: 0.75 });
    bg.rect(x, y, width, boxH).stroke({ width: 1, color: 0x30363d, alpha: 1 });
    this.container.addChild(bg);

    title.position.set(x + pad, y + pad);
    this.container.addChild(title);

    let curY = y + titleH + pad;
    for (let i = 0; i < rowTexts.length; i++) {
      rowTexts[i].position.set(x + pad, curY);
      this.container.addChild(rowTexts[i]);
      curY += rowHeights[i];
    }
  }
}

function padRight(s: string, n: number): string {
  return s.length >= n ? `${s} ` : s + ' '.repeat(n - s.length);
}

function unwrappedTextWidth(t: Text): number {
  const charEstimate = t.text.length * MONO_ADVANCE;
  const pixiWidth = typeof t.width === 'number' && Number.isFinite(t.width) && t.width > 0 ? t.width : 0;
  return Math.max(pixiWidth, charEstimate);
}
