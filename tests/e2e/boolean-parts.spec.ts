import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => {
  await prepare(page);
  await newProject(page);
});

async function combine(page: Page, operation: string) {
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.3, 0.3], [0.5, 0.5]);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  await page.keyboard.press('ControlOrMeta+a');
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.45, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Boolean', exact: true }).hover();
  await page.locator('[data-canvas-menu]').last().getByRole('menuitem', { name: operation }).click();
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
}

async function dblclick(page: Page, x: number, y: number) {
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width * x, box.y + box.height * y);
}

const width = (page: Page) => page.getByTestId('canvas-size-width').inputValue().then(Number);

for (const operation of ['Intersect', 'Subtract']) {
  test(`${operation}: double-click opens the parts, which move without redoing it`, async ({ page }) => {
    await combine(page, operation);
    const before = await width(page);
    await dblclick(page, operation === 'Intersect' ? 0.45 : 0.35, operation === 'Intersect' ? 0.45 : 0.35);
    const bar = page.getByRole('navigation', { name: 'Boolean parts' });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: operation })).toHaveAttribute('aria-pressed', 'true');
    // The second square: pick it on its right edge, where it is alone, and drag it right.
    await dragOnCanvas(page, [0.6, 0.55], [0.64, 0.55]);
    await bar.getByRole('button', { name: 'Done' }).click();
    await expect(bar).toHaveCount(0);
    await expect(page.getByTestId('status-bar')).toContainText('1 object');
    const after = await width(page);
    if (operation === 'Intersect') expect(after).toBeLessThan(before);
    else expect(after).toBeCloseTo(before, 1);
    // One undo puts the part back.
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+a');
    expect(await width(page)).toBeCloseTo(before, 1);
  });
}

test('Release separates the parts again', async ({ page }) => {
  await combine(page, 'Intersect');
  await dblclick(page, 0.45, 0.45);
  await page
    .getByRole('navigation', { name: 'Boolean parts' })
    .getByRole('button', { name: 'Release' })
    .click();
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
});
