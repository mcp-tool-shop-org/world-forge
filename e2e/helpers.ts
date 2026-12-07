/**
 * Shared Playwright helpers for editor e2e specs.
 *
 * F-03e207f6: fail when a Pixi/GPU exception or console.error fires after
 * goto. F-624ed964 / F-56ff55da: chapel fixture + export download bytes.
 */
import { test as base, expect, type Download, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const CHAPEL_PROJECT = resolve(here, '../dogfood/output/chapel-project.json');
export const CHAPEL_AI_RPG_PROJECT = resolve(here, '../dogfood/output/chapel-ai-rpg-project.json');
export const CHAPEL_ID = 'chapel-threshold';
export const CHAPEL_ZONE_COUNT = 5;

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    await use(page);
    expect(errors, errors.join('\n')).toEqual([]);
  },
});

export { expect };

export async function waitForCanvasReady(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 5000 });
  await expect.poll(async () => {
    const box = await canvas.boundingBox();
    return box && box.width > 0 && box.height > 0 ? box : null;
  }, { timeout: 5000 }).not.toBeNull();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  return box!;
}

export async function loadChapel(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles(CHAPEL_PROJECT);
  await expect(page.locator('text=Chapel Threshold')).toBeVisible({ timeout: 5000 });
  await waitForCanvasReady(page);
}

export async function loadChapelExportable(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles(CHAPEL_AI_RPG_PROJECT);
  await expect(page.locator('text=Chapel Threshold')).toBeVisible({ timeout: 5000 });
  await waitForCanvasReady(page);
}

export function computeFittedChapelZoneAnchor(
  zoneId: string,
  canvasBox: { width: number; height: number },
  offsetRatio: { rx?: number; ry?: number } = {},
): { sx: number; sy: number } {
  const chapel = JSON.parse(readFileSync(CHAPEL_PROJECT, 'utf-8')) as {
    map: { tileSize: number };
    zones: Array<{ id: string; gridX: number; gridY: number; gridWidth: number; gridHeight: number }>;
    entityPlacements: Array<{ zoneId: string; gridX?: number; gridY?: number }>;
    landmarks: Array<{ gridX: number; gridY: number }>;
    spawnPoints: Array<{ gridX: number; gridY: number }>;
  };
  const tileSize = chapel.map.tileSize;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const z of chapel.zones) {
    minX = Math.min(minX, z.gridX * tileSize);
    minY = Math.min(minY, z.gridY * tileSize);
    maxX = Math.max(maxX, (z.gridX + z.gridWidth) * tileSize);
    maxY = Math.max(maxY, (z.gridY + z.gridHeight) * tileSize);
  }
  for (const ep of chapel.entityPlacements) {
    const z = chapel.zones.find((zn) => zn.id === ep.zoneId);
    if (!z) continue;
    const ex = (ep.gridX ?? z.gridX + 2) * tileSize;
    const ey = (ep.gridY ?? z.gridY + 2) * tileSize;
    minX = Math.min(minX, ex);
    minY = Math.min(minY, ey);
    maxX = Math.max(maxX, ex);
    maxY = Math.max(maxY, ey);
  }
  for (const lm of chapel.landmarks) {
    minX = Math.min(minX, lm.gridX * tileSize);
    minY = Math.min(minY, lm.gridY * tileSize);
    maxX = Math.max(maxX, lm.gridX * tileSize);
    maxY = Math.max(maxY, lm.gridY * tileSize);
  }
  for (const sp of chapel.spawnPoints) {
    minX = Math.min(minX, sp.gridX * tileSize);
    minY = Math.min(minY, sp.gridY * tileSize);
    maxX = Math.max(maxX, sp.gridX * tileSize);
    maxY = Math.max(maxY, sp.gridY * tileSize);
  }
  const pad = 64;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const bw = maxX - minX;
  const bh = maxY - minY;
  const zoom = Math.min(Math.max(Math.min(canvasBox.width / bw, canvasBox.height / bh), 0.1), 5.0);
  const panX = minX - (canvasBox.width / zoom - bw) / 2;
  const panY = minY - (canvasBox.height / zoom - bh) / 2;

  const zone = chapel.zones.find((z) => z.id === zoneId);
  if (!zone) {
    const known = chapel.zones.map((z) => z.id).join(', ');
    throw new Error(
      `computeFittedChapelZoneAnchor: zone "${zoneId}" not found in ${CHAPEL_PROJECT} (available zones: ${known}).`,
    );
  }
  const rx = offsetRatio.rx ?? 0.5;
  const ry = offsetRatio.ry ?? 0.5;
  const rawSX = ((zone.gridX + zone.gridWidth * rx) * tileSize - panX) * zoom;
  const rawSY = ((zone.gridY + zone.gridHeight * ry) * tileSize - panY) * zoom;
  const maxW = Math.max(16, canvasBox.width - 8);
  const maxH = Math.max(16, canvasBox.height - 8);
  return {
    sx: Math.min(maxW, Math.max(8, rawSX)),
    sy: Math.min(maxH, Math.max(8, rawSY)),
  };
}

export async function openExportModal(page: Page): Promise<void> {
  await page.locator('button', { hasText: 'Export' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible({ timeout: 3000 });
}

/**
 * Click an Export-modal target button and wait for a real browser download.
 * Races the download event against the ED-B-002 fallback anchor so recovery
 * completes well within 60s/90s suite timeouts if the synthetic click is swallowed.
 */
export async function clickExportAndDownload(page: Page, buttonText: string): Promise<Download> {
  const dialog = page.getByRole('dialog', { name: 'Export' });
  const button = dialog.getByRole('button', { name: buttonText, exact: true });
  await expect(button).toBeEnabled({ timeout: 5000 });
  const fallback = page.getByTestId('wf-export-fallback-link');

  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;

  const downloadPromise = page.waitForEvent('download', { timeout: 25_000 });
  downloadPromise.catch(() => undefined);

  // F-e68e5638: Keep fallbackReady pending if fallback.waitFor times out so it
  // never preempts the 25s downloadPromise, and clear the 1500ms settle timer on exit.
  const fallbackReady = new Promise<{ kind: 'fallback' }>((resolve) => {
    fallback
      .waitFor({ state: 'visible', timeout: 20_000 })
      .then(() => {
        if (settled) return;
        fallbackTimer = setTimeout(() => {
          if (!settled) resolve({ kind: 'fallback' });
        }, 1500);
      })
      .catch(() => {
        // Fallback anchor did not appear — let downloadPromise settle the race.
      });
  });

  let winner: { kind: 'download'; download: Download } | { kind: 'fallback' };
  try {
    await button.click();
    winner = await Promise.race([
      downloadPromise.then((download) => ({ kind: 'download' as const, download })),
      fallbackReady,
    ]);
  } finally {
    settled = true;
    if (fallbackTimer !== undefined) {
      clearTimeout(fallbackTimer);
    }
  }

  if (winner.kind === 'download') {
    return winner.download;
  }

  await expect(fallback).toBeVisible({ timeout: 5000 });
  const retry = page.waitForEvent('download', { timeout: 15_000 });
  await fallback.click();
  return await retry;
}

export async function readDownloadJson(download: Download): Promise<Record<string, unknown>> {
  const filePath = await download.path();
  expect(filePath, 'download has a path').toBeTruthy();
  const text = readFileSync(filePath as string, 'utf8');
  expect(text.length, 'download is non-empty').toBeGreaterThan(0);
  const parsed: unknown = JSON.parse(text);
  expect(parsed && typeof parsed === 'object' && !Array.isArray(parsed)).toBe(true);
  return parsed as Record<string, unknown>;
}

export function asRecord(value: unknown, label: string): Record<string, unknown> {
  expect(value && typeof value === 'object' && !Array.isArray(value), `${label} is an object`).toBe(true);
  return value as Record<string, unknown>;
}

export function asArray(value: unknown, label: string): unknown[] {
  expect(Array.isArray(value), `${label} is an array`).toBe(true);
  return value as unknown[];
}
