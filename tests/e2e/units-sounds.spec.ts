import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

const percent = async (page: Page) =>
  Number((await page.getByTestId('zoom-percent').textContent())!.replace('%', ''));

async function openPreferences(page: Page) {
  await page.getByTestId('app-menu').click();
  await page.getByRole('menuitem', { name: 'Preferences' }).click();
  await expect(page.getByTestId('preferences-dialog')).toBeVisible();
}

test('Zoom to item sits beside Fit bed and zooms in on the selection', async ({ page }) => {
  await newProject(page);
  const zoomToItem = page.getByTestId('zoom-to-item');
  await expect(zoomToItem).toBeDisabled();
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await expect(zoomToItem).toBeEnabled();
  const before = await percent(page);
  await zoomToItem.click();
  expect(await percent(page)).toBeGreaterThan(before);
  // Fit bed undoes it.
  await page.getByRole('button', { name: 'Fit bed' }).click();
  expect(await percent(page)).toBe(before);
});

test('imperial units show inches and convert typed values back to millimetres', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);

  await openPreferences(page);
  const picker = page.getByTestId('units-picker');
  await picker.getByRole('button', { name: 'Imperial' }).click();
  await expect(picker.getByRole('button', { name: 'Imperial' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // 2 in typed into W is 50.8 mm stored; switching back to metric shows it.
  const width = page.getByTestId('sel-w');
  await width.fill('2');
  await width.press('Enter');
  await expect(width).toHaveValue('2.0000');
  await expect(page.locator('.size-pill')).toContainText('in');
  await expect(page.getByTestId('machine-menu')).toContainText(' in');

  await openPreferences(page);
  await page.getByTestId('units-picker').getByRole('button', { name: 'Metric' }).click();
  await page.keyboard.press('Escape');
  await expect(width).toHaveValue('50.800');
  await expect(page.getByTestId('machine-menu')).toContainText(' mm');
});

test('job sounds can be turned off in Preferences', async ({ page }) => {
  await newProject(page);
  await openPreferences(page);
  const toggle = page.getByTestId('job-sounds');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('group', { name: 'Try the job sounds' })).toBeVisible();
  await expect(page.getByText("your computer's volume sets how loud they are")).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await openPreferences(page);
  await expect(page.getByTestId('job-sounds')).toHaveAttribute('aria-checked', 'false');
});
