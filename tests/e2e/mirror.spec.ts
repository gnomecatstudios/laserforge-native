import { expect, test, type Page } from '@playwright/test';
import { newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

type Point = { x: number; y: number };

/** A closed right triangle drawn with the pen, right angle at the top left as seen on screen. */
async function triangle(page: Page) {
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  for (const [x, y] of [
    [0.4, 0.4],
    [0.6, 0.4],
    [0.4, 0.6],
    [0.4, 0.4],
  ])
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(page.getByTestId('path-node')).toHaveCount(3);
  await page.keyboard.press('v');
}

/** The triangle's node centres on screen, read in the node tool. */
async function corners(page: Page): Promise<Point[]> {
  await page.keyboard.press('n');
  await expect(page.getByTestId('path-node')).toHaveCount(3);
  const points = await Promise.all(
    (await page.getByTestId('path-node').all()).map(async (node) => {
      const b = (await node.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }),
  );
  await page.keyboard.press('v');
  return points;
}

/** `after` is `before` mirrored across the middle of its own bounds, to within a pixel. */
function expectMirrored(before: Point[], after: Point[], axis: 'x' | 'y') {
  const values = before.map((p) => p[axis]);
  const sum = Math.min(...values) + Math.max(...values);
  const other = axis === 'x' ? 'y' : 'x';
  before.forEach((p, i) => {
    expect(Math.abs(after[i][axis] - (sum - p[axis])), `node ${i} ${axis}`).toBeLessThan(1);
    expect(Math.abs(after[i][other] - p[other]), `node ${i} ${other}`).toBeLessThan(1);
  });
}

test('mirrors from the keyboard, the right-click menu and the Layout panel, with undo', async ({ page }) => {
  await triangle(page);
  const start = await corners(page);

  // Shift+H: the right angle moves from the left to the right.
  await page.keyboard.press('Shift+H');
  const flipped = await corners(page);
  expectMirrored(start, flipped, 'x');

  // Right-click on the top edge, then Mirror > Mirror Vertically.
  const top = flipped.filter((p) => Math.abs(p.y - Math.min(...flipped.map((q) => q.y))) < 1);
  await page.mouse.click((top[0].x + top[1].x) / 2, top[0].y, { button: 'right' });
  await page.getByTestId('menu-mirror').hover();
  await page.getByTestId('menu-mirror-vertical').click();
  await expect(page.locator('[data-canvas-menu]')).toHaveCount(0);
  const upsideDown = await corners(page);
  expectMirrored(flipped, upsideDown, 'y');

  // The Layout panel's Mirror V puts it the right way up again.
  await page.getByTestId('mirror-vertical').click();
  expectMirrored(upsideDown, await corners(page), 'y');

  // Each mirror is one undo step.
  await page.keyboard.press('ControlOrMeta+z');
  expectMirrored(flipped, await corners(page), 'y');
  await page.keyboard.press('ControlOrMeta+z');
  expectMirrored(upsideDown, await corners(page), 'y');
  await page.keyboard.press('ControlOrMeta+z');
  // Back where it started.
  const end = await corners(page);
  start.forEach((p, i) => expect(Math.hypot(end[i].x - p.x, end[i].y - p.y)).toBeLessThan(1));
});

test('mirror commands are listed in the shortcuts and are off with nothing selected', async ({ page }) => {
  await newProject(page);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toContainText('Mirror horizontally');
  await expect(page.getByRole('dialog')).toContainText('Mirror vertically');
  await page.keyboard.press('Escape');
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.8, { button: 'right' });
  await expect(page.getByTestId('menu-mirror')).toHaveAttribute('data-disabled');
});
