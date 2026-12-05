import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, newProject, prepare } from './helpers';

test('previews closed-path simplification, cancels, applies and undoes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await prepare(page);
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  for (const [x, y] of [
    [0.3, 0.3],
    [0.4, 0.3],
    [0.5, 0.3],
    [0.5, 0.4],
    [0.5, 0.5],
    [0.4, 0.5],
    [0.3, 0.5],
    [0.3, 0.3],
  ]) {
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  }
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  await page.getByTestId('tool-simplify').click();
  await expect(page.getByRole('img', { name: 'Path simplification preview' })).toBeVisible();
  await expect(page.getByTestId('simplify-count')).toContainText('7 → 4');
  await page.screenshot({ path: '/tmp/laserforge-simplify-preview.png' });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  await page.getByTestId('tool-simplify').click();
  await page.getByRole('button', { name: 'Apply simplification' }).click();
  await expect(page.getByTestId('path-node')).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  expect(errors).toEqual([]);
});

test('Escape closes the Simplify Path popover', async ({ page }) => {
  await prepare(page);
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.55, 0.55]);
  await page.getByTestId('tool-simplify').click();
  await expect(page.getByTestId('simplify-count')).toBeVisible();
  await page.locator('#simplify-tolerance').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('simplify-count')).toHaveCount(0);

  // Also from the toolbar button, and the first Escape only closes the panel.
  await page.getByTestId('tool-simplify').click();
  await expect(page.getByTestId('simplify-count')).toBeVisible();
  await page.getByTestId('tool-simplify').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('simplify-count')).toHaveCount(0);
  await expect(page.getByTestId('tool-simplify')).toBeEnabled();
});

/** A pen-drawn square with a node halfway along its top, right and bottom edges: seven nodes. */
async function sevenNodes(page: Page) {
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  for (const [x, y] of [
    [0.3, 0.3],
    [0.4, 0.3],
    [0.5, 0.3],
    [0.5, 0.4],
    [0.5, 0.5],
    [0.4, 0.5],
    [0.3, 0.5],
    [0.3, 0.3],
  ])
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  await page.getByTestId('tool-node').click();
  return box;
}

const picked = (page: Page) => page.locator('[data-testid="path-node"][aria-pressed="true"]');

/** Drag a box from empty bed round the top edge, picking its three nodes. */
async function pickTopEdge(page: Page, box: { x: number; y: number; width: number; height: number }) {
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.35, { steps: 6 });
  await page.mouse.up();
  await expect(picked(page)).toHaveCount(3);
}

test('in the Nodes tool, Simplify works on the picked nodes only, in one undo step', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await prepare(page);
  const box = await sevenNodes(page);
  await pickTopEdge(page, box);
  await page.getByTestId('tool-simplify').click();
  await expect(page.getByText('Simplify picked nodes')).toBeVisible();
  // The top edge's middle node goes; its corners are sharp, so they stay.
  await expect(page.getByTestId('simplify-count')).toHaveText('Picked nodes: 3 → 2');
  await page.screenshot({ path: '/tmp/laserforge-simplify-nodes.png' });
  await page.getByRole('button', { name: 'Apply simplification' }).click();
  // The middle nodes of the right and bottom edges were not picked, so they stay.
  await expect(page.getByTestId('path-node')).toHaveCount(6);
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.getByTestId('path-node')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('right-clicking picked nodes offers Simplify Nodes; with none picked Simplify takes the whole path', async ({
  page,
}) => {
  await prepare(page);
  const box = await sevenNodes(page);
  // No nodes picked: the whole path simplifies, as in the Select tool.
  await page.getByTestId('tool-simplify').click();
  await expect(page.getByText('Simplify path', { exact: true })).toBeVisible();
  await expect(page.getByTestId('simplify-count')).toHaveText('Nodes: 7 → 4');
  await page.keyboard.press('Escape');
  await pickTopEdge(page, box);
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.3, { button: 'right' });
  const simplify = page.getByTestId('menu-simplify');
  await expect(simplify).toHaveText('Simplify Nodes…');
  await simplify.click();
  await expect(page.getByTestId('simplify-count')).toHaveText('Picked nodes: 3 → 2');
  await page.getByRole('button', { name: 'Apply simplification' }).click();
  await expect(page.getByTestId('path-node')).toHaveCount(6);
});
