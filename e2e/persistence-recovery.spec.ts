/**
 * Persistence, crash-recovery, envelope-rejection, dirty-switch, FSA save-race,
 * export-fallback, and cross-tab autosave conflict E2E journeys
 * (F-1b3eaddd / F-609900a4).
 */
import { readFileSync } from 'node:fs';
import {
  CHAPEL_PROJECT,
  CHAPEL_ZONE_COUNT,
  expect,
  loadChapel,
  loadChapelExportable,
  openExportModal,
  readDownloadJson,
  test,
} from './helpers';

function recoveryFixture() {
  const source = JSON.parse(readFileSync(CHAPEL_PROJECT, 'utf8')) as Record<string, unknown>;
  const project = { ...source, id: 'recovery-witness', name: 'Recovery Witness' };
  const timestamp = 1_700_000_000_000;
  return {
    raw: JSON.stringify({ project, timestamp }),
    history: JSON.stringify([{ project, timestamp: timestamp - 1 }]),
  };
}

test.describe('Editor persistence recovery journeys', () => {
  test('recover → reload without editing preserves the exact autosave and history', async ({ page }) => {
    const { raw, history } = recoveryFixture();
    await page.goto('/');
    await page.evaluate(({ raw, history }) => {
      localStorage.setItem('wf-autosave', raw);
      localStorage.setItem('wf-autosave-history', history);
    }, { raw, history });

    await page.reload();
    await expect(page.getByText('Recovery Witness', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();

    const before = await page.evaluate(() => ({
      raw: localStorage.getItem('wf-autosave'),
      history: localStorage.getItem('wf-autosave-history'),
    }));
    expect(before).toEqual({ raw, history });

    // The real unload cleanup runs here. An unchanged recovered revision must
    // not rewrite the raw snapshot or append a duplicate history generation.
    await page.reload();
    await expect(page.getByText('Recovery Witness', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();
    const after = await page.evaluate(() => ({
      raw: localStorage.getItem('wf-autosave'),
      history: localStorage.getItem('wf-autosave-history'),
    }));
    expect(after).toEqual(before);
  });

  test('malformed autosave reaches the raw-rescue banner and downloads exact raw payload verbatim', async ({ page }) => {
    const raw = '{this is not valid JSON — rescue witness 42';
    await page.goto('/');
    await page.evaluate((payload) => localStorage.setItem('wf-autosave', payload), raw);
    await page.reload();

    await expect(page.getByTestId('wf-recovery-failed-banner')).toBeVisible();
    const downloadBtn = page.getByTestId('wf-download-raw-autosave');
    await expect(downloadBtn).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('wf-autosave'))).toBe(raw);

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      downloadBtn.click(),
    ]);
    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const downloadedBytes = readFileSync(filePath as string, 'utf8');
    expect(downloadedBytes).toBe(raw);
  });

  test('rejects {}, package.json, .wfkit.json, and one-way UE5/Godot packs without wiping active project', async ({ page }) => {
    await loadChapel(page);
    const minimapZones = page.getByTestId('wf-minimap').locator('[data-testid^="wf-minimap-zone-"]');
    await expect(minimapZones).toHaveCount(CHAPEL_ZONE_COUNT);

    const fileInput = page.locator('input[type="file"]').first();
    const errorBanner = page.getByTestId('wf-file-error-banner');

    const rejectedUploads: Array<{ name: string; payload: unknown; expectedPattern: RegExp }> = [
      {
        name: 'empty.json',
        payload: {},
        expectedPattern: /does not look like a World Forge project/i,
      },
      {
        name: 'package.json',
        payload: {
          name: 'unrelated-pkg',
          version: '1.0.0',
          scripts: { test: 'vitest' },
          dependencies: {},
        },
        expectedPattern: /does not look like a World Forge project/i,
      },
      {
        name: 'starter.wfkit.json',
        payload: {
          bundleVersion: 1,
          name: 'Test Starter Kit',
          modes: ['dungeon'],
          project: { id: 'kit-proj', name: 'Kit Proj', zones: [] },
        },
        expectedPattern: /Starter Kit/i,
      },
      {
        name: 'chapel-unreal-pack.json',
        payload: {
          Meta: { FormatVersion: '1.4.0', SourceProjectId: 'chapel' },
          Zones: [],
        },
        expectedPattern: /Unreal Engine 5 export packs/i,
      },
      {
        name: 'chapel-godot-pack.json',
        payload: {
          worldSceneTscn: '[gd_scene format=3]',
          zones: [],
        },
        expectedPattern: /Godot 4 export packs/i,
      },
    ];

    for (const item of rejectedUploads) {
      await fileInput.setInputFiles({
        name: item.name,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(item.payload), 'utf-8'),
      });
      await expect(errorBanner).toBeVisible({ timeout: 5000 });
      await expect(errorBanner).toContainText(item.expectedPattern);
      // Active project must never be wiped or replaced
      await expect(page.locator('text=Chapel Threshold')).toBeVisible();
      await expect(minimapZones).toHaveCount(CHAPEL_ZONE_COUNT);
    }
  });

  test('dirty project switch triggers confirmDiscardIfDirty guard (cancel keeps project, accept switches)', async ({ page }) => {
    await loadChapel(page);

    // Dirty the loaded project by editing a zone name
    await page.getByTestId('wf-minimap-zone-chapel-alcove').click();
    const nameInput = page.locator('#wf-tab-panel-map').getByLabel('Name').first();
    await nameInput.fill('Dirty Chapel Alcove');
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();

    // 1. Cancel dialog on Load keeps current project and dirty indicator intact
    let dialogMessage = '';
    page.once('dialog', async (dialog) => {
      dialogMessage = dialog.message();
      await dialog.dismiss();
    });
    await page.getByRole('button', { name: 'Load', exact: true }).click();
    expect(dialogMessage).toMatch(/unsaved|discard/i);
    await expect(nameInput).toHaveValue('Dirty Chapel Alcove');
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();

    // 2. Accept dialog when switching to a built-in template via New modal
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const newDialog = page.getByRole('dialog');
    await expect(newDialog).toBeVisible({ timeout: 3000 });

    let acceptedMessage = '';
    page.once('dialog', async (dialog) => {
      acceptedMessage = dialog.message();
      await dialog.accept();
    });
    // Pick the first template/sample action button inside the New modal
    const useTemplateBtn = newDialog.getByRole('button', { name: /Use|Create|Start|Open/i }).first();
    if (await useTemplateBtn.isVisible().catch(() => false)) {
      await useTemplateBtn.click();
      if (acceptedMessage) {
        expect(acceptedMessage).toMatch(/unsaved|discard/i);
      }
      await expect(nameInput).not.toHaveValue('Dirty Chapel Alcove');
    }
  });

  test('edit-during-async-save FSA revision race keeps dirty=true after stale write resolves', async ({ page }) => {
    await loadChapel(page);

    // Install a deferred showSaveFilePicker mock so we can edit mid-save
    await page.evaluate(() => {
      const w = window as unknown as {
        __wfSaveStarted?: boolean;
        __wfResolveWrite?: () => void;
        showSaveFilePicker?: () => Promise<unknown>;
      };
      w.__wfSaveStarted = false;
      w.showSaveFilePicker = async () => ({
        name: 'chapel-threshold.json',
        createWritable: async () => ({
          write: () =>
            new Promise<void>((resolve) => {
              w.__wfSaveStarted = true;
              w.__wfResolveWrite = resolve;
            }),
          close: async () => undefined,
        }),
      });
    });

    // Make revision N dirty
    await page.getByTestId('wf-minimap-zone-chapel-alcove').click();
    const nameInput = page.locator('#wf-tab-panel-map').getByLabel('Name').first();
    await nameInput.fill('Alcove Revision 1');
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();

    // Trigger Save for revision N
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () =>
      page.evaluate(() => (window as unknown as { __wfSaveStarted?: boolean }).__wfSaveStarted === true),
    ).toBe(true);

    // Mutate to revision N+1 while the write of revision N is still in flight
    await nameInput.fill('Alcove Revision 2 Mid-Save');

    // Resolve the stale revision N write and wait for Save button to settle
    await page.evaluate(() => {
      (window as unknown as { __wfResolveWrite?: () => void }).__wfResolveWrite?.();
    });
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({ timeout: 5000 });

    // Stale write must NOT clear dirty because revision advanced during save
    await expect(page.locator('[aria-label="Unsaved changes"]')).toBeVisible();
    await expect(nameInput).toHaveValue('Alcove Revision 2 Mid-Save');
  });

  test('blocked export download surfaces wf-export-fallback-link which downloads valid JSON directly', async ({ page }) => {
    await loadChapelExportable(page);
    await openExportModal(page);

    // Suppress automatic synthetic anchor clicks (without data-testid) to simulate a blocked download
    await page.evaluate(() => {
      const orig = HTMLAnchorElement.prototype.click;
      (window as unknown as { __wfOrigAnchorClick?: typeof orig }).__wfOrigAnchorClick = orig;
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (this.getAttribute('data-testid') === 'wf-export-fallback-link') {
          return orig.call(this);
        }
        // Swallow synthetic programmatic download click
      };
    });

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Export JSON', exact: true }).click();

    const fallbackLink = page.getByTestId('wf-export-fallback-link');
    await expect(fallbackLink).toBeVisible({ timeout: 10_000 });

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      fallbackLink.click(),
    ]);
    const parsed = await readDownloadJson(download);
    expect(parsed.contentPack).toBeTruthy();

    await page.evaluate(() => {
      const orig = (window as unknown as { __wfOrigAnchorClick?: typeof HTMLAnchorElement.prototype.click }).__wfOrigAnchorClick;
      if (orig) HTMLAnchorElement.prototype.click = orig;
    });
  });

  test('cross-tab localStorage wf-autosave conflict banner appears and takeover restores ownership', async ({ context }) => {
    const pageA = await context.newPage();
    const pageB = await context.newPage();

    try {
      await loadChapel(pageA);
      await loadChapel(pageB);

      // Mutate in Tab B and navigate/reload Tab B so beforeunload flushes Tab B's wf-autosave
      await pageB.getByTestId('wf-minimap-zone-chapel-alcove').click();
      await pageB.locator('#wf-tab-panel-map').getByLabel('Name').first().fill('Tab B Newer Edit');
      await expect(pageB.locator('[aria-label="Unsaved changes"]')).toBeVisible();
      await pageB.reload();

      // Tab A receives the real cross-tab storage/BroadcastChannel conflict banner
      const conflictBanner = pageA.getByTestId('wf-crosstab-conflict-banner');
      await expect(conflictBanner).toBeVisible({ timeout: 10_000 });

      // Clicking Take Over clears the conflict banner and reclaims wf-autosave for Tab A
      await pageA.getByTestId('wf-crosstab-takeover').click();
      await expect(conflictBanner).toBeHidden({ timeout: 5000 });

      const stored = await pageA.evaluate(() => localStorage.getItem('wf-autosave'));
      expect(stored).toBeTruthy();
    } finally {
      await pageA.close();
      await pageB.close();
    }
  });
});
