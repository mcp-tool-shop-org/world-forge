import { readFileSync } from 'node:fs';
import { CHAPEL_PROJECT, expect, test } from './helpers';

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

  test('malformed autosave reaches the raw-rescue banner without being cleared', async ({ page }) => {
    const raw = '{this is not valid JSON';
    await page.goto('/');
    await page.evaluate((raw) => localStorage.setItem('wf-autosave', raw), raw);
    await page.reload();

    await expect(page.getByTestId('wf-recovery-failed-banner')).toBeVisible();
    await expect(page.getByTestId('wf-download-raw-autosave')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('wf-autosave'))).toBe(raw);
  });
});
