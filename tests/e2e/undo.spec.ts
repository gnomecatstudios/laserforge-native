import { expect, test, type Page } from '@playwright/test';
import { dragOnCanvas, newProject, prepare } from './helpers';
test.beforeEach(async ({ page }) => prepare(page));

const status = (page: Page) => page.getByTestId('status-bar');
const x = (page: Page) => page.getByTestId('sel-x');

test('nudges of two objects picked one after the other undo one at a time', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.2], [0.55, 0.3]);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.6], [0.55, 0.7]);
  await page.keyboard.press('v');
  await dragOnCanvas(page, [0.4, 0.15], [0.6, 0.35]);
  const before = await x(page).inputValue();
  await page.keyboard.press('ArrowRight');
  const nudged = await x(page).inputValue();
  expect(nudged).not.toBe(before);
  await dragOnCanvas(page, [0.4, 0.55], [0.6, 0.75]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ControlOrMeta+z');
  await dragOnCanvas(page, [0.4, 0.15], [0.6, 0.35]);
  await expect(x(page)).toHaveValue(nudged);
});

test('Ctrl+Z while drawing takes back the last pen node, not the shape before it', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await page.keyboard.press('b');
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(status(page)).toContainText('1 object');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('2 objects');
  await expect(page.getByTestId('path-node')).toHaveCount(2);
});

test('undoing a delete brings the object back selected', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await page.keyboard.press('Delete');
  await expect(status(page)).toContainText('0 objects');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(status(page)).toContainText('1 object· 1 selected');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(status(page)).toContainText('0 objects');
});

test('Ctrl+Z works on a Cyrillic keyboard layout', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await expect(status(page)).toContainText('1 object');
  // Chrome reports Ctrl+Z on a Russian layout as key "я" on the physical Z key.
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'я',
        code: 'KeyZ',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await expect(status(page)).toContainText('0 objects');
});
