import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { newProject, prepare } from './helpers';

const TTF = readFileSync(
  new URL('../../packages/libopenlaser/test/fixtures/fonts/geist-latin-400-normal.ttf', import.meta.url),
);

test.beforeEach(async ({ page }) => prepare(page));

async function openTest(page: Page) {
  await page.getByTestId('app-menu').click();
  await page.getByTestId('menu-material-test').click();
  await expect(page.getByTestId('material-test-dialog')).toBeVisible();
}

async function setField(page: Page, testid: string, value: string) {
  const field = page.getByTestId(testid);
  await field.fill(value);
  await field.press('Enter');
}

test('a material test grid adds a layer per square, labelled, as one undo step', async ({ page }) => {
  await newProject(page);
  await openTest(page);
  const dialog = page.getByTestId('material-test-dialog');
  await expect(dialog.getByTestId('test-summary')).toContainText('25 squares');
  await expect(dialog.getByTestId('test-preview').locator('rect')).toHaveCount(25);

  await dialog.getByTestId('test-create').click();
  await expect(dialog).toBeHidden();

  const rows = page.getByTestId('layer-row');
  await expect(rows).toHaveCount(26);
  await expect(page.getByTestId('layer-name').first()).toHaveText('20% · 1000 mm/min');
  await expect(page.getByTestId('layer-name').last()).toHaveText('Test labels');
  // The first square's layer is active, with its own settings.
  await expect(page.getByTestId('layer-power')).toHaveValue('20');
  await expect(page.getByTestId('layer-speed')).toHaveValue('1000');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(rows).toHaveCount(0);
});

test('the test grid steps through passes for a cut, and refuses a grid larger than the bed', async ({
  page,
}) => {
  await newProject(page);
  await openTest(page);
  const dialog = page.getByTestId('material-test-dialog');

  await dialog.getByTestId('test-mode-line').click();
  await dialog.getByTestId('test-rows-parameter').selectOption('passes');
  await setField(page, 'test-rows-to', '3');
  await setField(page, 'test-columns-steps', '4');
  await expect(dialog.getByTestId('test-summary')).toContainText('12 squares');
  // The speed no axis steps through applies to every square.
  await expect(dialog.getByTestId('test-base-speed')).toBeVisible();

  await setField(page, 'test-cell-width', '150');
  await expect(dialog.getByTestId('test-too-big')).toBeVisible();
  await expect(dialog.getByTestId('test-create')).toBeDisabled();
  await setField(page, 'test-cell-width', '8');
  await expect(dialog.getByTestId('test-too-big')).toHaveCount(0);

  await dialog.getByTestId('test-labels').click();
  await expect(dialog.getByTestId('test-summary')).not.toContainText('label layer');
  await dialog.getByTestId('test-create').click();

  await expect(page.getByTestId('layer-row')).toHaveCount(12);
  await expect(page.getByTestId('layer-name').first()).toHaveText('60% · 1 pass');
  await expect(page.getByTestId('layer-name').last()).toHaveText('100% · 3 passes');
  await expect(page.getByTestId('mode-line')).toHaveAttribute('aria-pressed', 'true');
});

test('the settings are kept for the next test in the session', async ({ page }) => {
  await newProject(page);
  await openTest(page);
  await setField(page, 'test-columns-steps', '3');
  await page.getByTestId('material-test-dialog').getByRole('button', { name: 'Cancel' }).click();
  await openTest(page);
  await expect(page.getByTestId('test-summary')).toContainText('15 squares');
});

test('labels are outlined as they are added, so the whole test burns', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/fontsource/**', (route) =>
    route.fulfill({ body: TTF, contentType: 'font/ttf' }),
  );
  await newProject(page);
  await openTest(page);
  await page.getByTestId('test-create').click();
  await expect(page.getByTestId('layer-row')).toHaveCount(26);
  await expect(page.getByText(/Added a 25-square material test/)).toBeVisible();

  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-lines')).toBeVisible();
  const bar = page.getByTestId('preview-bar');
  await expect(bar.locator('.warn.blocking')).toHaveCount(0);
});

test('without the label font, the labels can be removed so the squares still run', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/fontsource/**', (route) => route.abort());
  await newProject(page);
  await openTest(page);
  await page.getByTestId('test-create').click();
  await expect(page.getByTestId('layer-row')).toHaveCount(26);
  await page.getByRole('button', { name: 'Remove labels' }).click();
  await expect(page.getByTestId('layer-row')).toHaveCount(25);
  await expect(page.getByTestId('layer-name').last()).toHaveText('100% · 5000 mm/min');

  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-lines')).toBeVisible();
  await expect(page.getByTestId('preview-bar').locator('.warn.blocking')).toHaveCount(0);
});

test('the right-click menu opens the material test too, with or without a selection', async ({ page }) => {
  await newProject(page);
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.8, { button: 'right' });
  await page.getByTestId('menu-canvas-material-test').click();
  const dialog = page.getByTestId('material-test-dialog');
  await expect(dialog).toBeVisible();
  // The dialog keeps focus once the menu has closed, so Escape closes it.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByTestId('tool-rect').click();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 6 });
  await page.mouse.up();
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.45, { button: 'right' });
  await page.getByTestId('menu-canvas-material-test').click();
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('test-create').click();
  await expect(page.getByTestId('layer-row')).toHaveCount(27);
});
