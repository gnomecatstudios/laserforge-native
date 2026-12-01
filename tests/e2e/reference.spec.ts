import { expect, test, type Page } from '@playwright/test';
import { importFile, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

/** The bed canvas, and a point on it given as fractions of its size. */
async function bed(page: Page) {
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  return (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
}

/** Lines in the job, from the Preview bar's "n / total lines". */
async function jobLines(page: Page): Promise<number> {
  const text = (await page.getByTestId('preview-lines').textContent()) ?? '';
  return Number(/\/\s*([\d,]+)/.exec(text)?.[1].replace(/,/g, '') ?? NaN);
}

test('a reference image is traced by hand and never burns', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await expect(page.getByTestId('image-inspector')).toBeVisible();

  await page.getByTestId('trace-by-hand').click();
  await expect(page.getByTestId('reference-badge')).toBeVisible();
  await expect(page.getByTestId('pen-hint')).toContainText('Tracing portrait.png. Click for a corner');
  await expect.poll(() => page.getByTestId('layer-name').allTextContents()).toContain('Reference');
  await expect(page.getByTestId('reference-layer-note')).toBeVisible();

  // Only the reference: nothing burns.
  await page.keyboard.press('Escape');
  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-bar')).toContainText('Nothing to burn');
  await page.getByTestId('view-design').click();

  await page.getByTestId('object-row').first().click();
  await page.getByTestId('trace-by-hand').click();
  const at = await bed(page);
  // A corner, a curve node dragged out, another corner, then the first node to close.
  let p = at(0.4, 0.4);
  await page.mouse.click(p.x, p.y);
  p = at(0.6, 0.4);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  const handle = at(0.66, 0.5);
  await page.mouse.move(handle.x, handle.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('pen-overlay').locator('circle.handle')).toHaveCount(2);
  p = at(0.5, 0.6);
  await page.mouse.click(p.x, p.y);
  p = at(0.4, 0.4);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
  // The pen stays out for the next outline.
  await expect(page.getByTestId('pen-hint')).toContainText('Tracing portrait.png');

  // Backspace takes back a node; Esc drops the path, then stops tracing.
  p = at(0.3, 0.3);
  await page.mouse.click(p.x, p.y);
  p = at(0.35, 0.3);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId('pen-overlay').locator('circle.node')).toHaveCount(2);
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('pen-overlay').locator('circle.node')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pen-overlay').locator('circle.node')).toHaveCount(0);
  await expect(page.getByTestId('pen-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pen-hint')).toBeHidden();
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');

  // The job burns the traced shape alone: a handful of lines, no photo raster.
  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-lines')).not.toContainText('/ 0 lines', { timeout: 15_000 });
  await expect(page.getByTestId('preview-bar')).not.toContainText('Nothing to burn');
  expect(await jobLines(page)).toBeLessThan(200);
});

test('the reference tag comes off from the context menu, and the image burns again', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByTestId('image-reference').click();
  await expect(page.getByTestId('image-reference')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('reference-opacity')).toHaveValue('50');
  await page.getByTestId('reference-opacity').fill('30');
  await expect(page.getByTestId('image-inspector')).toContainText('30%');

  // Zoom to the image, so the middle of the bed canvas is on it, then right-click it there.
  await page.getByTestId('zoom-to-item').click();
  const centre = (await bed(page))(0.5, 0.5);
  await page.mouse.click(centre.x, centre.y, { button: 'right' });
  await page.getByTestId('menu-engrave-reference').click();
  await expect(page.getByTestId('reference-badge')).toHaveCount(0);
  await expect.poll(() => page.getByTestId('layer-name').allTextContents()).not.toContain('Reference');
  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-bar')).not.toContainText('Nothing to burn', { timeout: 15_000 });
});

test('a double-click ends the traced path without leaving the tracing', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByTestId('zoom-to-item').click();
  await page.getByTestId('trace-by-hand').click();
  const at = await bed(page);
  let p = at(0.4, 0.4);
  await page.mouse.click(p.x, p.y);
  // The reference is under the pointer: a double-click must not open it in Bitmap mode.
  p = at(0.5, 0.45);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.getByTestId('view-design')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pen-hint')).toContainText('Tracing portrait.png');
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
  // Its second click added no duplicate node: the path has two.
  await page.keyboard.press('Escape');
  await page.getByTestId('object-row').filter({ hasText: 'Traced path' }).click();
  await page.keyboard.press('n');
  await expect(page.getByTestId('path-node')).toHaveCount(2);
});

test('a box over the reference picks the traced lines and leaves the photo in place', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByTestId('zoom-to-item').click();
  // The selection bar's first field is X.
  const fieldX = async () =>
    (await page.getByTestId('selection-bar').locator('input').first().inputValue()).trim();
  const before = await fieldX();
  await page.getByTestId('trace-by-hand').click();
  const at = await bed(page);
  for (const [px, py] of [
    [0.45, 0.45],
    [0.55, 0.45],
    [0.5, 0.55],
    [0.45, 0.45],
  ]) {
    const p = at(px, py);
    await page.mouse.click(p.x, p.y);
  }
  await page.keyboard.press('Escape');

  // Starting on the photo, a drag draws a box: it selects the traced shape and moves nothing.
  let p = at(0.4, 0.4);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  p = at(0.6, 0.6);
  await page.mouse.move(p.x, p.y, { steps: 8 });
  await page.mouse.up();
  const rows = page.getByTestId('object-row');
  await expect(rows.filter({ hasText: 'Traced shape' })).toHaveAttribute('aria-selected', 'true');
  await expect(rows.filter({ hasText: 'portrait.png' })).toHaveAttribute('aria-selected', 'false');

  // A plain click on the photo selects it, where it was; then it drags like anything else.
  p = at(0.3, 0.3);
  await page.mouse.click(p.x, p.y);
  await expect(rows.filter({ hasText: 'portrait.png' })).toHaveAttribute('aria-selected', 'true');
  expect(await fieldX()).toBe(before);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  p = at(0.35, 0.3);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.up();
  expect(await fieldX()).not.toBe(before);
});
