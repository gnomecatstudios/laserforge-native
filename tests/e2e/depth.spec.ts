import { expect, test, type Locator, type Page } from '@playwright/test';
import { importFile, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

const layerNames = (page: Page) => page.getByTestId('layer-name').allTextContents();

/** Waits for a preview canvas to be drawn, then reads whether every pixel is gray. */
async function drawnGray(canvas: Locator): Promise<boolean> {
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width), { timeout: 15_000 })
    .toBeGreaterThan(1);
  return canvas.evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
    return true;
  });
}

test('Depth sits between Bitmap and Preview and turns an image into a relief map on its own layer', async ({
  page,
}) => {
  await newProject(page);
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button')).toHaveText([
    'Design',
    'Bitmap',
    'Depth',
    'Preview',
  ]);

  await page.getByTestId('view-depth').click();
  await expect(page.getByTestId('depth-import')).toBeVisible();

  await page.getByTestId('view-design').click();
  await importFile(page, 'portrait.png');
  const before = await layerNames(page);
  await page.getByTestId('view-depth').click();

  const view = page.getByTestId('depth-view');
  await expect(view.getByRole('img', { name: /Original/ })).toBeVisible();
  // The depth map is gray: white stays untouched, black burns deepest.
  expect(await drawnGray(page.getByTestId('depth-map'))).toBe(true);
  await expect(page.getByTestId('depth-grid')).toContainText('map');

  // The relief is the lit, colored picture of what the map carves.
  await page.getByTestId('depth-compare-relief').click();
  expect(await drawnGray(page.getByTestId('depth-relief'))).toBe(false);
  await page.getByTestId('depth-compare-depth').click();

  // A style sets the method; changing a setting leaves the style.
  await page.getByTestId('depth-preset-dome').click();
  await expect(page.getByTestId('depth-method-shape')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('depth-bevel')).toBeVisible();
  await page.getByTestId('depth-carved').click();
  await expect(page.getByTestId('depth-preset-dome')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('depth-preset-photo').click();
  await expect(page.getByTestId('depth-method-photo')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('depth-detail')).toBeVisible();
  expect(await drawnGray(page.getByTestId('depth-map'))).toBe(true);

  // Add to design: a new Grayscale layer right after the photo's, the map selected over it.
  await page.getByTestId('depth-apply').click();
  await expect(page.getByTestId('view-design')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => layerNames(page)).toEqual([...before, 'Depth map']);
  await expect(page.getByTestId('layer-algorithm')).toHaveValue('grayscale');
  await expect(page.getByTestId('image-inspector')).toContainText('portrait depth');

  // The original stays, hidden, so another map can be made from it.
  await page.getByTestId('view-depth').click();
  await expect(page.getByRole('navigation', { name: 'Images' }).getByRole('button')).toHaveText([
    'portrait.png',
    'portrait depth',
  ]);

  // One undo takes the map and its layer away.
  await page.getByTestId('view-design').click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => layerNames(page)).toEqual(before);
});

test('An image opens in Depth mode from its settings, and Done goes back to Design', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'logo.png');
  await page.getByTestId('depth-image').click();
  await expect(page.getByTestId('view-depth')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('depth-panel')).toBeVisible();
  // Engraving settings stay in Design, as in Bitmap mode.
  await expect(page.getByTestId('layer-engrave-in-design')).toBeVisible();
  await page.getByTestId('depth-done').click();
  await expect(page.getByTestId('view-design')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('image-inspector')).toBeVisible();
});

/** The darkest gray in the drawn depth map preview: 0 is full depth. */
function darkest(page: Page): Promise<number> {
  return page.getByTestId('depth-map').evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let low = 255;
    for (let i = 0; i < data.length; i += 4) low = Math.min(low, data[i]);
    return low;
  });
}

/** Types a length or number into a depth panel field and commits it. */
async function enter(page: Page, testid: string, value: string) {
  const field = page.getByTestId(testid);
  await field.fill(value);
  await field.press('Enter');
}

test('The material’s thickness and max depth hold the relief, and are remembered', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByTestId('view-depth').click();
  await expect(page.getByTestId('depth-panel')).toBeVisible();
  await expect(page.getByTestId('depth-thickness')).toBeVisible();
  await expect(page.getByTestId('depth-max-mm')).toBeVisible();

  await enter(page, 'depth-thickness', '3');
  await enter(page, 'depth-max-mm', '1.5');
  // Until full power depth is measured, the max depth can't set the limit yet.
  await expect(page.getByTestId('depth-measure')).toBeVisible();
  await expect(page.getByTestId('depth-deepest')).toContainText('1.50 mm, leaving 1.50 mm of 3.00 mm');
  await expect(page.getByTestId('depth-max')).toHaveValue(/^100/);

  await expect.poll(() => darkest(page), { timeout: 15_000 }).toBeLessThan(40);
  await enter(page, 'depth-full', '3');
  await expect(page.getByTestId('depth-measure')).toHaveCount(0);
  await expect(page.getByTestId('depth-max')).toHaveValue(/^50/);
  await expect(page.getByTestId('depth-deepest')).toContainText('Deepest point: 1.50 mm');
  // The map itself goes no deeper than half: its darkest gray is mid-gray.
  await expect.poll(() => darkest(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(126);
  await page.getByTestId('depth-panel').screenshot({ path: '/tmp/laserforge-depth-material.png' });

  // The limit and the max depth stay in step either way round.
  await enter(page, 'depth-max', '25');
  await expect(page.getByTestId('depth-max-mm')).toHaveValue(/^0\.75/);

  // Too close to the back of the board.
  await enter(page, 'depth-max-mm', '2.8');
  await expect(page.getByTestId('depth-through')).toBeVisible();
  // No deeper than the board itself.
  await enter(page, 'depth-max-mm', '9');
  await expect(page.getByTestId('depth-max-mm')).toHaveValue(/^3\.00/);
  await enter(page, 'depth-max-mm', '1');
  await expect(page.getByTestId('depth-through')).toHaveCount(0);

  // Full power that can't reach the max depth.
  await enter(page, 'depth-full', '0.5');
  await expect(page.getByTestId('depth-short')).toContainText('0.50 mm');
  await enter(page, 'depth-full', '2');
  await expect(page.getByTestId('depth-short')).toHaveCount(0);

  // The material is remembered for the next session. Let the autosave land, so the reload
  // reopens the project with its image.
  await expect(page.getByText('Saved in browser')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('view-depth').click();
  await expect(page.getByTestId('depth-thickness')).toHaveValue(/^3\.00/);
  await expect(page.getByTestId('depth-max-mm')).toHaveValue(/^1\.00/);
  await expect(page.getByTestId('depth-full')).toHaveValue(/^2\.00/);
  await expect(page.getByTestId('depth-max')).toHaveValue(/^50/);
});
