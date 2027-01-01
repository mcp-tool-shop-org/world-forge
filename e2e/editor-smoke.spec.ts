/**
 * Phase 7 — Automated Browser Regression
 *
 * This Playwright smoke test locks in the Phase 5E verification:
 *   1. Editor boots without crashes
 *   2. A project can be loaded via the file input
 *   3. Issues tab opens
 *   4. Suggestions toggle is accessible
 *   5. Export modal opens
 *   6. AI RPG, UE5, and Godot export buttons are visible
 *   7. Pre-export advisories section is visible (when applicable)
 *   8. F-624ed964: each export target is clicked and yields a non-empty
 *      download (chapel id + zone count; Godot also ships a .tscn scene)
 *
 * Prevents regressions on node:*, sidebar z-index, and export UI parity.
 * Visibility of the three buttons does not substitute for the download.
 */

import {
  test,
  expect,
  CHAPEL_ID,
  CHAPEL_ZONE_COUNT,
  loadChapel,
  loadChapelExportable,
  openExportModal,
  clickExportAndDownload,
  readDownloadJson,
  asRecord,
  asArray,
} from './helpers';

test.describe('Editor browser smoke', () => {
  test('landmarks, skip links and notification channels survive narrow reflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'World Forge' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Authoring tools' })).toBeVisible();
    const canvas = page.getByRole('main', { name: 'World canvas' });
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const host = page.getByTestId('wf-toast-host');
    await expect(host.locator('[role="status"]')).toHaveAttribute('aria-live', 'polite');
    await expect(host.locator('[role="alert"]')).toHaveAttribute('aria-live', 'assertive');
    await page.getByRole('link', { name: 'Skip to world canvas' }).focus();
    await page.keyboard.press('Enter');
    await expect(canvas).toBeFocused();
    await page.getByRole('link', { name: 'Skip to inspector' }).focus();
    await page.keyboard.press('Enter');
    await expect(inspector).toBeFocused();
    await page.addStyleTag({ content: 'body { font-size: 200% } footer *, header button { font-size: 1em !important }' });
    const status = page.getByRole('contentinfo');
    await status.scrollIntoViewIfNeeded();
    await expect(status).toBeInViewport();
    for (const region of [page.locator('.wf-workbench'), status, canvas, inspector]) {
      expect(await region.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    expect(await status.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  });

  test('boots and renders the top bar', async ({ page }) => {
    await page.goto('/');
    // The top bar should contain the World Forge logo/label
    await expect(page.locator('strong').filter({ hasText: 'World Forge' })).toBeVisible();
  });

  test('loads chapel project via file input', async ({ page }) => {
    await loadChapel(page);
  });

  test('Issues tab opens and shows validation panel', async ({ page }) => {
    await loadChapel(page);

    // Click the Issues tab
    const tabBar = page.locator('[data-testid="wf-tab-bar"]');
    await tabBar.locator('text=Issues').click();

    // The validation panel should render (look for the suggestions toggle)
    await expect(page.locator('[data-testid="wf-suggestions-toggle"]')).toBeVisible({ timeout: 3000 });
  });

  test('Suggestions toggle is a focusable button', async ({ page }) => {
    await loadChapel(page);

    const tabBar = page.locator('[data-testid="wf-tab-bar"]');
    await tabBar.locator('text=Issues').click();

    const toggle = page.locator('[data-testid="wf-suggestions-toggle"]');
    await expect(toggle).toBeVisible({ timeout: 3000 });
    // Must be a <button> for accessibility
    await expect(toggle).toHaveRole('button');
  });

  test('Export modal opens with all three target buttons', async ({ page }) => {
    await loadChapel(page);

    // Click the Export button in the top bar
    await page.locator('button', { hasText: 'Export' }).first().click();

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // All three export buttons should be visible inside the Export dialog
    await expect(dialog.getByRole('button', { name: 'Export JSON', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Export Unreal Engine 5', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Export Godot 4', exact: true })).toBeVisible();
  });

  test('Export modal shows pre-export advisories when applicable', async ({ page }) => {
    await loadChapel(page);

    await page.locator('button', { hasText: 'Export' }).first().click();

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // Chapel Threshold's fixture (dogfood/output/chapel-project.json) has zero
    // zones with `elevation`/`elevationRange` and zero zones with
    // `parallaxLayers` — both trip an advisory in ExportModal's `advisories`
    // useMemo (packages/editor/src/panels/ExportModal.tsx), so this fixture
    // is guaranteed to render the Advisories section. Assert it unconditionally:
    // a `.catch(() => false)` soft-check here (as this test previously had)
    // means a fully broken advisory renderer would still pass, because the
    // conditional body simply never runs. See F-002.
    const advisories = dialog.getByText('Advisories', { exact: true }).first();
    await expect(advisories).toBeVisible({ timeout: 3000 });

    // Modal still renders correctly alongside the advisories section.
    await expect(dialog.getByRole('button', { name: 'Export JSON', exact: true })).toBeVisible();
  });

  test('layout and theme tokens render without horizontal overflow at 1280x720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await loadChapel(page);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

    const canvasBox = await page.locator('canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(canvasBox!.width).toBeGreaterThan(0);
    expect(canvasBox!.height).toBeGreaterThan(0);

    const leftSidebarBox = await page
      .getByRole('button', { name: /(?:Collapse|Expand) left sidebar/ })
      .locator('..')
      .boundingBox();
    expect(leftSidebarBox).not.toBeNull();
    expect(leftSidebarBox!.width).toBeGreaterThan(0);
    expect(leftSidebarBox!.height).toBeGreaterThan(0);

    const rightSidebarBox = await page
      .getByRole('button', { name: /(?:Collapse|Expand) right sidebar/ })
      .locator('..')
      .boundingBox();
    expect(rightSidebarBox).not.toBeNull();
    expect(rightSidebarBox!.width).toBeGreaterThan(0);
    expect(rightSidebarBox!.height).toBeGreaterThan(0);

    const theme = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      return {
        bgToken: rootStyle.getPropertyValue('--wf-bg-app').trim(),
        textToken: rootStyle.getPropertyValue('--wf-text-primary').trim(),
        bodyBg: bodyStyle.backgroundColor,
        bodyColor: bodyStyle.color,
      };
    });
    const transparentPattern = /^(?:transparent|rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\))$/i;
    expect(theme.bgToken).not.toBe('');
    expect(theme.bgToken).not.toMatch(transparentPattern);
    expect(theme.textToken).not.toBe('');
    expect(theme.textToken).not.toMatch(transparentPattern);
    expect(theme.bodyBg).not.toMatch(transparentPattern);
    expect(theme.bodyColor).not.toMatch(transparentPattern);
  });
});

test.describe('Editor export downloads (F-624ed964)', () => {
  test.describe.configure({ timeout: 90_000 });

  test('Export JSON downloads a non-empty chapel engine pack', async ({ page }) => {
    await loadChapelExportable(page);
    await openExportModal(page);

    const download = await clickExportAndDownload(page, 'Export JSON');
    expect(download.suggestedFilename()).toBe(`${CHAPEL_ID}-engine-pack.json`);

    const json = await readDownloadJson(download);
    expect(asRecord(json.packMeta, 'packMeta').id).toBe(CHAPEL_ID);
    expect(asRecord(json.manifest, 'manifest').id).toBe(CHAPEL_ID);
    expect(asArray(asRecord(json.contentPack, 'contentPack').zones, 'contentPack.zones')).toHaveLength(CHAPEL_ZONE_COUNT);
  });

  test('Chapel as authored disables Export JSON and names the blocked encounterType', async ({ page }) => {
    await loadChapel(page);
    await openExportModal(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog.getByRole('button', { name: 'Export JSON', exact: true })).toBeDisabled();
    await expect(dialog.getByText(/crypt-encounter.*combat/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Export Unreal Engine 5', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: 'Export Godot 4', exact: true })).toBeEnabled();
  });

  test('Export Unreal Engine 5 downloads a non-empty chapel pack', async ({ page }) => {
    await loadChapel(page);
    await openExportModal(page);

    const download = await clickExportAndDownload(page, 'Export Unreal Engine 5');
    expect(download.suggestedFilename()).toBe(`${CHAPEL_ID}-unreal-pack.json`);

    const json = await readDownloadJson(download);
    const pack = asRecord(json.contentPack, 'contentPack');
    const meta = asRecord(pack.Meta, 'contentPack.Meta');
    expect(meta.Id).toBe(CHAPEL_ID);
    expect(meta.SourceProjectId).toBe(CHAPEL_ID);
    expect(asArray(pack.Zones, 'contentPack.Zones')).toHaveLength(CHAPEL_ZONE_COUNT);
  });

  // F-0e4859f3: Re-enabled with off-thread serialization and fast fallback race in clickExportAndDownload.
  test('Export Godot 4 downloads a non-empty chapel pack with a world scene', async ({ page }) => {
    await loadChapel(page);
    await openExportModal(page);

    const download = await clickExportAndDownload(page, 'Export Godot 4');
    expect(download.suggestedFilename()).toBe(`${CHAPEL_ID}-godot-pack.json`);

    const json = await readDownloadJson(download);
    const pack = asRecord(json.contentPack, 'contentPack');
    expect(asRecord(pack.meta, 'contentPack.meta').sourceProjectId).toBe(CHAPEL_ID);
    expect(asArray(pack.zones, 'contentPack.zones')).toHaveLength(CHAPEL_ZONE_COUNT);
    expect(typeof pack.worldSceneTscn).toBe('string');
    expect(String(pack.worldSceneTscn).length).toBeGreaterThan(0);
    expect(String(pack.worldSceneTscn)).toContain('[gd_scene');
  });

  test('Editing Dialogue Speakers input in the UI updates readiness blockers', async ({ page }) => {
    await loadChapelExportable(page);
    const tabBar = page.locator('[data-testid="wf-tab-bar"]');
    await tabBar.locator('text=Dialogue').click();
    await page.getByText('pilgrim-talk', { exact: true }).click();
    const speakersInput = page.getByTestId('wf-dialogue-speakers-input');
    await expect(speakersInput).toBeVisible();
    await speakersInput.fill('fence-marlo, Tavern Keeper');

    await openExportModal(page);
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog.getByRole('button', { name: 'Export JSON', exact: true })).toBeDisabled();
    await expect(dialog.getByText(/Tavern Keeper/)).toBeVisible();
  });
});
