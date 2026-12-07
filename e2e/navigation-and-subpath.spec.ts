/**
 * Wave 18 — Navigation, minimap selection, keyboard zone cycling, and boot asset checks (F-05574ee4).
 *
 * Covers:
 *   1. ED-FT-008: Minimap click-to-select & Shift+Click multi-selection
 *   2. INF-FT-009: `[` / `]` keyboard zone cycling when canvas is focused
 *   3. First-run studio boot & welcome actions with zero >= 400 asset responses
 */

import {
  test,
  expect,
  loadChapel,
  waitForCanvasReady,
} from './helpers';

const CHAPEL_ZONE_NAMES = [
  'Chapel Entrance',
  'Chapel Nave',
  'Chapel Alcove',
  'Vestry Door',
  'Crypt Chamber',
];

test.describe('Minimap selection, keyboard zone cycling, and boot assets (F-05574ee4)', () => {
  test('ED-FT-008: minimap click-to-select selects a zone and Shift+Click toggles multi-selection', async ({ page }) => {
    await loadChapel(page);

    const minimap = page.getByTestId('wf-minimap');
    await expect(minimap).toBeVisible();

    const alcovePin = minimap.getByTestId('wf-minimap-zone-chapel-alcove');
    const cryptPin = minimap.getByTestId('wf-minimap-zone-crypt-chamber');
    await expect(alcovePin).toBeVisible();
    await expect(cryptPin).toBeVisible();

    // Single click selects the zone and populates Zone Properties in the right sidebar
    await alcovePin.click();
    await expect(alcovePin).toHaveAttribute('data-selected', 'true');
    await expect(page.getByText('Zone Properties')).toBeVisible();
    await expect(page.locator('#wf-tab-panel-map').getByLabel('Name').first()).toHaveValue('Chapel Alcove');
    await expect(page.getByTestId('wf-status-line')).toContainText('Selected: 1');

    // Shift+Click adds a second zone to multi-selection
    await cryptPin.click({ modifiers: ['Shift'] });
    await expect(alcovePin).toHaveAttribute('data-selected', 'true');
    await expect(cryptPin).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('wf-status-line')).toContainText('Selected: 2');

    // Shift+Click again toggles the second zone back off
    await cryptPin.click({ modifiers: ['Shift'] });
    await expect(cryptPin).not.toHaveAttribute('data-selected', 'true');
    await expect(alcovePin).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('wf-status-line')).toContainText('Selected: 1');
  });

  test('INF-FT-009: pressing ] and [ on focused canvas cycles through visible zones', async ({ page }) => {
    await loadChapel(page);

    const canvas = page.locator('canvas');
    await canvas.focus();

    const minimap = page.getByTestId('wf-minimap');
    const zoneNameInput = page.locator('#wf-tab-panel-map').getByLabel('Name').first();

    // Pressing ] selects a zone and shows it in Zone Properties + minimap
    await page.keyboard.press('BracketRight');
    await expect(page.getByText('Zone Properties')).toBeVisible();
    const firstZoneName = await zoneNameInput.inputValue();
    expect(CHAPEL_ZONE_NAMES).toContain(firstZoneName);
    await expect(minimap.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(page.getByTestId('wf-status-line')).toContainText('Selected: 1');

    // Pressing ] again advances to a different zone
    await page.keyboard.press('BracketRight');
    await expect(zoneNameInput).not.toHaveValue(firstZoneName);
    const secondZoneName = await zoneNameInput.inputValue();
    expect(CHAPEL_ZONE_NAMES).toContain(secondZoneName);
    await expect(minimap.locator('[data-selected="true"]')).toHaveCount(1);

    // Pressing [ cycles back to the previous zone
    await page.keyboard.press('BracketLeft');
    await expect(zoneNameInput).toHaveValue(firstZoneName);
    await expect(minimap.locator('[data-selected="true"]')).toHaveCount(1);
  });

  test('first-run studio boot renders welcome actions with zero 404 static asset responses', async ({ page }) => {
    const failedLocalResponses: Array<{ url: string; status: number }> = [];
    const localUrls: string[] = [];

    page.on('response', (res) => {
      const url = res.url();
      if (!url.startsWith('http://localhost:') && !url.startsWith('http://127.0.0.1:')) return;
      localUrls.push(url);
      if (res.status() >= 400) {
        failedLocalResponses.push({ url, status: res.status() });
      }
    });

    await page.goto('/');

    const welcome = page.getByTestId('wf-first-run-welcome');
    await expect(welcome).toBeVisible();
    await expect(welcome.getByRole('button', { name: 'New template' })).toBeVisible();
    await expect(welcome.getByRole('button', { name: 'Load' })).toBeVisible();
    await expect(welcome.getByRole('button', { name: 'Import' })).toBeVisible();
    const openSample = welcome.getByTestId('wf-open-sample');
    await expect(openSample).toBeVisible();

    // Verify mark.svg rendered cleanly without broken image / 404
    const markImg = welcome.locator('img');
    await expect(markImg).toBeVisible();
    await expect.poll(async () => {
      return await markImg.evaluate((el) => {
        const img = el as HTMLImageElement;
        return img.complete && img.naturalWidth > 0;
      });
    }).toBe(true);

    // Verify favicon.svg resolves with HTTP < 400
    const iconHref = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(iconHref).toBeTruthy();
    const iconUrl = new URL(iconHref!, page.url()).href;
    const iconRes = await page.request.get(iconUrl);
    expect(iconRes.status(), `favicon ${iconUrl}`).toBeLessThan(400);

    // Assert zero >=400 network responses for local static assets & JS/CSS bundles
    expect(failedLocalResponses, JSON.stringify(failedLocalResponses)).toEqual([]);
    expect(localUrls.some((u) => u.includes('mark.svg'))).toBe(true);
    expect(localUrls.some((u) => /\.(?:[cm]?js|tsx?|css)(?:\?|$)/i.test(u))).toBe(true);

    // Clicking "Open sample" loads a world and dismisses the welcome card
    await openSample.click();
    await expect(welcome).toHaveCount(0);
    await waitForCanvasReady(page);
    await expect(page.getByTestId('wf-minimap')).toBeVisible();
  });
});
