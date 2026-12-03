import { expect, test, type Page } from '@playwright/test';
import { connectVirtual, dragOnCanvas, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

/** Every top bar control sits inside the window, and nothing in the top bar overflows. */
async function expectTopBarInView(page: Page, width: number): Promise<void> {
  const controls = [
    page.getByTestId('app-menu'),
    page.getByTestId('project-name'),
    page.getByTestId('save-project'),
    page.getByTestId('machine-menu'),
    page.getByTestId('view-design'),
    page.getByTestId('view-preview'),
    page.getByTestId('topbar-connect'),
    page.getByRole('button', { name: 'Help' }),
  ];
  for (const control of controls) {
    const box = (await control.boundingBox())!;
    const label = `${control} at ${width}px`;
    expect(box.x, label).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, label).toBeLessThanOrEqual(width);
  }
  const overflow = await page.locator('header.topbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('the workspace fits a Raspberry Pi 7" screen (800 × 480) without scrolling sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 480 });
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(800);
  await expectTopBarInView(page, 800);
  // The Connect button keeps only its icon, but is still named for screen readers.
  await expect(page.getByTestId('topbar-connect-main')).toContainText('Connect laser');
  // The layer keeps its name readable in the narrower side panel.
  const name = (await page.getByTestId('layer-name').boundingBox())!;
  expect(name.width).toBeGreaterThan(40);

  // The Machine panel floats over the bed instead of squeezing it.
  const before = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.getByTestId('machine-menu').click();
  await expect(page.getByTestId('machine-panel')).toBeVisible();
  const after = (await page.getByTestId('bed-canvas').boundingBox())!;
  expect(after.width).toBe(before.width);
  expect(before.width).toBeGreaterThan(400);
});

test('the machine pill keeps its icon and state at every width, down to 800 px', async ({ page }) => {
  await newProject(page);
  for (const width of [800, 1024, 1100, 1101, 1200, 1280, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    const pill = page.getByTestId('machine-menu');
    // Before, near 1100 px, the pill shrank to an outline and its state spilled over the views.
    const fits = await pill.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits, `pill at ${width}px`).toBe(true);
    const icon = (await pill.locator('svg').first().boundingBox())!;
    expect(icon.width, `icon at ${width}px`).toBeGreaterThanOrEqual(15);
    await expectTopBarInView(page, width);
  }
});

test('the pre-flight keeps its checkbox and Start job reachable on an 800 × 480 screen', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 480 });
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await connectVirtual(page);
  await page.getByTestId('start-job').click();
  const notHomed = page.getByRole('button', { name: 'Start anyway' });
  await page.getByTestId('safety-dialog').or(notHomed).first().waitFor();
  if (await notHomed.isVisible()) await notHomed.click();

  // The hazard list scrolls; the title and the Start job footer stay on screen.
  const dialog = page.getByTestId('safety-dialog');
  await expect(dialog.getByText('Before the laser fires')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('safety-confirm')).toBeInViewport({ ratio: 1 });
  await dialog.getByTestId('safety-check').click();
  await expect(dialog.getByTestId('safety-check')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('safety-confirm')).toBeEnabled();
  await expect(page.getByTestId('safety-confirm')).toBeInViewport({ ratio: 1 });
});
