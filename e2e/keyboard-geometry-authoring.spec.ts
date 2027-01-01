/**
 * Wave 4 / F-d0b046a2 — Pointer-free keyboard geometry authoring E2E proof.
 *
 * Shared E2E contract with @world-forge/editor:
 *   - `[data-testid="wf-create-zone-btn"]` (keyboard focus + Enter creates a zone)
 *   - `[data-testid="wf-zone-grid-x"]`, `[data-testid="wf-zone-grid-y"]`,
 *     `[data-testid="wf-zone-grid-width"]`, `[data-testid="wf-zone-grid-height"]`
 *   - `[data-testid="wf-create-spawn-btn"]` (keyboard focus + Enter creates a spawn)
 *   - `[data-testid="wf-spawn-grid-x"]`, `[data-testid="wf-spawn-grid-y"]`
 *
 * Zero `page.mouse` calls throughout the entire spec.
 */

import type { Page } from '@playwright/test';
import { test, expect, loadChapel } from './helpers';

test('place and move a landmark, prop and tile without dragging', async ({ page }) => {
  await loadChapel(page);
  const activate = async (name: string | RegExp) => {
    const button = page.getByRole('button', { name, exact: typeof name === 'string' });
    await button.focus();
    await page.keyboard.press('Enter');
  };
  const move = async (kind: string) => {
    const form = page.getByRole('form', { name: 'Move ' + kind });
    const x = form.getByRole('spinbutton', { name: 'Grid X' });
    const next = String(Number(await x.inputValue()) + 1);
    await x.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(next);
    await activate('Move ' + kind);
    await expect(x).toHaveValue(next);
    await expect(x).toHaveAttribute('value', next);
  };
  await activate('Place landmark');
  await move('landmark');
  await activate(/^Prop\s+O$/);
  await activate('+ New prop');
  await activate('Place prop');
  await move('prop');
  await activate(/^Tiles\s+T$/);
  await activate('+ New tileset');
  await activate('Paint tile');
  await move('tile');
  for (const direction of ['left', 'up', 'down', 'right']) {
    await activate('Pan ' + direction);
  }
});

async function editNumberInputByKeyboard(
  page: Page,
  testId: string,
  nextValue: string,
): Promise<void> {
  const input = page.getByTestId(testId);
  await expect(input).toBeVisible({ timeout: 5000 });
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(nextValue);
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue(nextValue);
}

test.describe('Pointer-free keyboard geometry authoring (F-d0b046a2)', () => {
  test('creates zone and spawn via keyboard, edits numeric geometry, verifies Undo/Redo, nudging, and input guard', async ({ page }) => {
    await loadChapel(page);

    // 1. Trigger zone creation strictly via keyboard focus + Enter
    const createZoneBtn = page.getByTestId('wf-create-zone-btn');
    await expect(createZoneBtn).toBeVisible({ timeout: 5000 });
    await createZoneBtn.focus();
    await page.keyboard.press('Enter');

    await expect(page.getByText('Zone Properties')).toBeVisible({ timeout: 5000 });

    const gridXInput = page.getByTestId('wf-zone-grid-x');
    const gridYInput = page.getByTestId('wf-zone-grid-y');
    const gridWInput = page.getByTestId('wf-zone-grid-width');
    const gridHInput = page.getByTestId('wf-zone-grid-height');

    await expect(gridXInput).toBeVisible();
    await expect(gridYInput).toBeVisible();
    await expect(gridWInput).toBeVisible();
    await expect(gridHInput).toBeVisible();

    const initX = Number(await gridXInput.inputValue());
    const initY = Number(await gridYInput.inputValue());
    const initW = Number(await gridWInput.inputValue());
    const initH = Number(await gridHInput.inputValue());

    const targetX = String(initX + 3);
    const targetY = String(initY + 2);
    const targetW = String(Math.max(2, initW + 2));
    const targetH = String(Math.max(2, initH + 2));

    // 2. Edit zone numeric geometry strictly via keyboard
    await editNumberInputByKeyboard(page, 'wf-zone-grid-x', targetX);
    await editNumberInputByKeyboard(page, 'wf-zone-grid-y', targetY);
    await editNumberInputByKeyboard(page, 'wf-zone-grid-width', targetW);
    await editNumberInputByKeyboard(page, 'wf-zone-grid-height', targetH);

    // 3. Focus canvas and verify Ctrl+Z / Ctrl+Y undo & redo the last geometry edit
    const canvas = page.locator('canvas');
    await canvas.focus();
    await page.keyboard.press('Control+z');
    await expect(gridHInput).toHaveValue(String(initH));

    await page.keyboard.press('Control+y');
    await expect(gridHInput).toHaveValue(targetH);
    await expect(gridXInput).toHaveValue(targetX);
    await expect(gridYInput).toHaveValue(targetY);
    await expect(gridWInput).toHaveValue(targetW);

    // 4. Verify keyboard canvas nudging (ArrowRight +1, Shift+ArrowDown +5)
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await expect(gridXInput).toHaveValue(String(Number(targetX) + 1));

    await page.keyboard.press('Shift+ArrowDown');
    await expect(gridYInput).toHaveValue(String(Number(targetY) + 5));

    // 5. Verify input-safe hotkey guard: Delete/Arrow inside numeric input does not delete the zone
    await gridXInput.focus();
    await page.keyboard.press('Delete');
    await expect(page.getByText('Zone Properties')).toBeVisible();
    await expect(gridXInput).toBeVisible();

    // Restore clean value before moving to spawn authoring
    await editNumberInputByKeyboard(page, 'wf-zone-grid-x', String(Number(targetX) + 1));

    // 6. Trigger spawn creation strictly via keyboard focus + Enter and edit spawn coordinates
    const createSpawnBtn = page.getByTestId('wf-create-spawn-btn');
    await expect(createSpawnBtn).toBeVisible({ timeout: 5000 });
    await createSpawnBtn.focus();
    await page.keyboard.press('Enter');

    const spawnXInput = page.getByTestId('wf-spawn-grid-x');
    const spawnYInput = page.getByTestId('wf-spawn-grid-y');
    await expect(spawnXInput).toBeVisible({ timeout: 5000 });
    await expect(spawnYInput).toBeVisible({ timeout: 5000 });

    const initSpawnX = Number(await spawnXInput.inputValue());
    const initSpawnY = Number(await spawnYInput.inputValue());
    const nextSpawnX = String(initSpawnX + 2);
    const nextSpawnY = String(initSpawnY + 1);

    await editNumberInputByKeyboard(page, 'wf-spawn-grid-x', nextSpawnX);
    await editNumberInputByKeyboard(page, 'wf-spawn-grid-y', nextSpawnY);

    await canvas.focus();
    await page.keyboard.press('Control+z');
    await expect(spawnYInput).toHaveValue(String(initSpawnY));

    await page.keyboard.press('Control+y');
    await expect(spawnXInput).toHaveValue(nextSpawnX);
    await expect(spawnYInput).toHaveValue(nextSpawnY);
  });
});
