/**
 * Phase 8 / F-1b3eaddd / F-609900a4 — Import / Round-Trip UI (F-56ff55da)
 *
 * Load Chapel Threshold → Export AI RPG JSON → Dirty the active project →
 * Import the download via the Import modal → deterministically assert
 * Confirm Import visibility → Import Summary fidelity UI + Diff "No changes since import".
 */
import { rmSync } from 'node:fs';
import {
  test,
  expect,
  loadChapelExportable,
  openExportModal,
  clickExportAndDownload,
} from './helpers';

test.describe('Import / round-trip UI (F-56ff55da)', () => {
  test.describe.configure({ timeout: 60_000 });

  test('Load Chapel → Export JSON → Dirty → Import (deterministic Confirm Import) → fidelity report and Diff unchanged', async ({ page }, testInfo) => {
    await loadChapelExportable(page);
    await openExportModal(page);

    const download = await clickExportAndDownload(page, 'Export JSON');
    const dest = testInfo.outputPath(download.suggestedFilename() || 'chapel-threshold-engine-pack.json');
    await download.saveAs(dest);

    try {
      await page.getByRole('dialog', { name: 'Export' }).getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Export' })).toBeHidden();

      // Deterministically dirty the loaded project so the Confirm Import guard MUST trigger
      await page.getByTestId('wf-minimap-zone-chapel-alcove').click();
      await page.locator('#wf-tab-panel-map').getByLabel('Name').first().fill('Chapel Alcove (Dirty)');
      await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();

      await page.getByRole('button', { name: 'Import', exact: true }).click();
      const importDialog = page.getByRole('dialog', { name: 'Import Project' });
      await expect(importDialog).toBeVisible({ timeout: 3000 });

      await importDialog.locator('input[type="file"]').setInputFiles(dest);
      await expect(importDialog.getByText('ExportResult (lossy)')).toBeVisible({ timeout: 10_000 });

      await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
      const confirm = importDialog.getByRole('button', { name: 'Confirm Import', exact: true });
      await expect(confirm).toBeVisible({ timeout: 3000 });
      await confirm.click();
      await expect(importDialog).toBeHidden({ timeout: 10_000 });

      const tabBar = page.locator('[data-testid="wf-tab-bar"]');
      await tabBar.getByRole('tab', { name: /Import/ }).click();
      await expect(page.getByText('Import Summary')).toBeVisible({ timeout: 5000 });
      await expect(page.getByText('ExportResult (lossy)')).toBeVisible();
      await expect(page.getByText(/Overall: (\d+% lossless|unmeasured)/)).toBeVisible();
      await expect(page.getByText(/Lossless:/)).toBeVisible();

      await tabBar.getByRole('tab', { name: 'Diff' }).click();
      await expect(page.getByText('No changes since import.')).toBeVisible({ timeout: 5000 });
    } finally {
      rmSync(dest, { force: true });
    }
  });
});
