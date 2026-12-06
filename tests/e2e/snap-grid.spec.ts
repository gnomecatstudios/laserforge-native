import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

const num = async (page: Page, id: string) => Number(await page.getByTestId(id).inputValue());
const bounds = async (page: Page) =>
  Promise.all(['sel-x', 'sel-y', 'sel-w', 'sel-h'].map((id) => num(page, id)));
/** True when `value` (as the fields show it, to 3 decimals) is a whole number of `step`s. */
const onGrid = (value: number, step: number) => Math.abs(value / step - Math.round(value / step)) < 1e-3;

async function canvasPoint(page: Page, fx: number, fy: number) {
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

async function dragBy(page: Page, from: { x: number; y: number }, dx: number, dy: number, alt = false) {
  await page.mouse.move(from.x, from.y);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
}

test('snap to grid puts drawn shapes and moved selections on the grid; Alt places freely', async ({
  page,
}) => {
  await newProject(page);
  const snap = page.getByTestId('snap-to-grid');
  await expect(snap).toHaveAttribute('aria-pressed', 'false');

  // Drawn with snapping off, then dragged by its top edge with it on (G).
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  const [, , w, h] = await bounds(page);
  await page.keyboard.press('g');
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Snap to grid on, every 10 mm')).toBeVisible();
  // Clear of the handles: the top edge's middle one sits at 0.25.
  const edge = await canvasPoint(page, 0.225, 0.2);
  await dragBy(page, edge, 113, 71);
  const [x, y, w2, h2] = await bounds(page);
  // The anchor (bottom left by default) lands on the 10 mm grid; the size does not change.
  expect(onGrid(x, 10) && onGrid(y, 10)).toBe(true);
  expect([w2, h2]).toEqual([w, h]);

  // Alt moves freely.
  await page.keyboard.press('ControlOrMeta+z');
  await dragBy(page, edge, 113, 71, true);
  const [freeX, freeY] = await bounds(page);
  expect(onGrid(freeX, 10) && onGrid(freeY, 10)).toBe(false);

  // A shape drawn with snapping on has its corners on the grid.
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.55, 0.55], [0.68, 0.66]);
  expect((await bounds(page)).every((v) => onGrid(v, 10))).toBe(true);

  // A finer grid from the spacing beside the magnet, kept after a reload.
  await page.getByTestId('grid-spacing').click();
  const spacing = page.getByTestId('grid-spacing-field');
  await spacing.fill('5');
  await spacing.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('grid-spacing')).toHaveText('5 mm');
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.4, 0.62], [0.47, 0.71]);
  const ellipse = await bounds(page);
  expect(ellipse.every((v) => onGrid(v, 5))).toBe(true);
  expect(ellipse.every((v) => onGrid(v, 10))).toBe(false);

  // Pen nodes land on grid points too.
  await page.keyboard.press('b');
  for (const [fx, fy] of [
    [0.72, 0.2],
    [0.83, 0.23],
    [0.79, 0.34],
  ]) {
    const point = await canvasPoint(page, fx, fy);
    await page.mouse.click(point.x, point.y);
  }
  await page.keyboard.press('Enter');
  expect((await bounds(page)).every((v) => onGrid(v, 5))).toBe(true);

  // The setting is a preference: it holds whether or not the session's project is restored.
  await page.reload();
  const start = page.getByTestId('new-project');
  await start.or(page.getByTestId('workspace')).first().waitFor();
  if (await start.isVisible()) await start.click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('grid-spacing')).toHaveText('5 mm');

  // G again turns it off.
  await page.getByTestId('bed-canvas').focus();
  await page.keyboard.press('g');
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Snap to grid off')).toBeVisible();
});

test('a dragged edge lands on the grid while the opposite edge stays put', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.3, 0.3], [0.45, 0.45]);
  const [x] = await bounds(page);
  const canvas = page.getByTestId('bed-canvas');

  // The right-hand (east) handle sits just outside the rectangle's right edge, halfway down.
  const right = await canvasPoint(page, 0.45, 0.375);
  let handle: { x: number; y: number } | null = null;
  for (let dx = -4; dx <= 20 && !handle; dx++) {
    await page.mouse.move(right.x + dx, right.y);
    if ((await canvas.evaluate((el) => el.style.cursor)) === 'ew-resize')
      handle = { x: right.x + dx, y: right.y };
  }
  expect(handle).not.toBeNull();

  // Snapping off: the left edge stays exactly where it was.
  await dragBy(page, handle!, 37, 0);
  const [freeX, , freeW] = await bounds(page);
  expect(freeX).toBeCloseTo(x, 3);
  expect(onGrid(freeX + freeW, 10)).toBe(false);
  await page.keyboard.press('ControlOrMeta+z');

  // Snapping on: the right edge lands on a grid line, the left edge still stays.
  await page.getByTestId('snap-to-grid').click();
  await dragBy(page, handle!, 37, 0);
  const [snappedX, , snappedW] = await bounds(page);
  expect(snappedX).toBeCloseTo(x, 3);
  expect(onGrid(snappedX + snappedW, 10)).toBe(true);
});
