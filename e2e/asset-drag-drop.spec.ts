/**
 * Wave 4 / F-64efbf2f — HTML5 AssetPanel -> Canvas drag-and-drop asset binding E2E proof.
 *
 * Shared E2E contract with @world-forge/editor:
 *   - Canvas handles `dragover` + `drop` with `DataTransfer` MIME type
 *     `'application/x-wf-asset'` carrying JSON `{ id, kind }`.
 *   - Dropping a `'background'` asset over a zone updates `zone.backgroundId`,
 *     decrements the orphan/`unused` status in AssetPanel, and reverts on Ctrl+Z.
 *   - Dropping on an empty canvas corner outside all zones is a clean no-op.
 */

import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
  test,
  expect,
  CHAPEL_PROJECT,
  waitForCanvasReady,
  computeFittedChapelZoneAnchor,
} from './helpers';

const DRAG_ASSET_ID = 'asset-drag-bg';
const DRAG_ASSET_LABEL = 'Dragged Chapel Backdrop';
const TARGET_ZONE_ID = 'chapel-nave';

async function loadChapelWithUnusedBackgroundAsset(page: Page): Promise<void> {
  const base = JSON.parse(readFileSync(CHAPEL_PROJECT, 'utf-8')) as {
    assets?: Array<Record<string, unknown>>;
    zones: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  const project = {
    ...base,
    assets: [
      ...(base.assets ?? []),
      {
        id: DRAG_ASSET_ID,
        kind: 'background',
        label: DRAG_ASSET_LABEL,
        path: 'assets/dragged-chapel-bg.png',
        tags: ['e2e-drag'],
      },
    ],
    zones: base.zones.map((z) =>
      z.id === TARGET_ZONE_ID ? { ...z, backgroundId: undefined } : z,
    ),
  };

  await page.goto('/');
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'chapel-drag-fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project), 'utf-8'),
  });
  await expect(page.locator('text=Chapel Threshold')).toBeVisible({ timeout: 5000 });
  await waitForCanvasReady(page);
}

async function dispatchAssetDropOnCanvas(
  page: Page,
  clientX: number,
  clientY: number,
  payload: { id: string; kind: string },
): Promise<void> {
  await page.evaluate(
    ({ x, y, assetPayload }) => {
      const canvas = document.querySelector('canvas');
      if (!canvas) throw new Error('canvas element not found');
      const dt = new DataTransfer();
      dt.setData('application/x-wf-asset', JSON.stringify(assetPayload));
      dt.dropEffect = 'copy';

      const dragOver = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer: dt,
      });
      canvas.dispatchEvent(dragOver);

      const drop = new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer: dt,
      });
      canvas.dispatchEvent(drop);
    },
    { x: clientX, y: clientY, assetPayload: payload },
  );
}

test.describe('Asset drag-and-drop onto canvas zones (F-64efbf2f)', () => {
  test('binds background asset onto a zone on drop, clears orphan badge, undoes with Ctrl+Z, and ignores empty corner drops', async ({ page }) => {
    await loadChapelWithUnusedBackgroundAsset(page);
    const box = await waitForCanvasReady(page);

    // Verify asset starts as unused in Assets tab
    const tabBar = page.locator('[data-testid="wf-tab-bar"]');
    await tabBar.getByRole('tab', { name: /Assets/ }).click();
    const assetCardBtn = page.locator('button[aria-expanded]', { hasText: DRAG_ASSET_LABEL });
    await expect(assetCardBtn).toBeVisible({ timeout: 5000 });
    await expect(assetCardBtn).toContainText('unused');

    // Switch back to Map tab and select target zone to verify initial backgroundId is empty
    await tabBar.getByRole('tab', { name: /Map/ }).click();
    await page.getByTestId(`wf-minimap-zone-${TARGET_ZONE_ID}`).click();
    await expect(page.getByText('Zone Properties')).toBeVisible();
    const backgroundSelect = page.locator('#wf-tab-panel-map').getByLabel('Background');
    await expect(backgroundSelect).toHaveValue('');

    // 1. Re-fit viewport (minimap click centered on Chapel Nave) and drop onto Chapel Nave's fitted coordinates
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const fitBox = await waitForCanvasReady(page);
    const anchor = computeFittedChapelZoneAnchor(TARGET_ZONE_ID, fitBox);
    await dispatchAssetDropOnCanvas(page, fitBox.x + anchor.sx, fitBox.y + anchor.sy, {
      id: DRAG_ASSET_ID,
      kind: 'background',
    });

    // Ensure Chapel Nave is selected and its Background binding updated
    await page.getByTestId(`wf-minimap-zone-${TARGET_ZONE_ID}`).click();
    await expect(backgroundSelect).toHaveValue(DRAG_ASSET_ID);

    // AssetPanel no longer flags the bound asset as unused
    await tabBar.getByRole('tab', { name: /Assets/ }).click();
    await expect(assetCardBtn).not.toContainText('unused');

    // 2. Single-step Ctrl+Z undoes the drag-and-drop binding
    await tabBar.getByRole('tab', { name: /Map/ }).click();
    await page.locator('canvas').focus();
    await page.keyboard.press('Control+z');
    await page.getByTestId(`wf-minimap-zone-${TARGET_ZONE_ID}`).click();
    await expect(backgroundSelect).toHaveValue('');

    // 3. Re-fit viewport and verify dropping onto an empty canvas corner outside all zones is a clean no-op
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const cornerBox = await waitForCanvasReady(page);
    await dispatchAssetDropOnCanvas(page, cornerBox.x + 4, cornerBox.y + 4, {
      id: DRAG_ASSET_ID,
      kind: 'background',
    });
    await page.getByTestId(`wf-minimap-zone-${TARGET_ZONE_ID}`).click();
    await expect(backgroundSelect).toHaveValue('');
  });
});
