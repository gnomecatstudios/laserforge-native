import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { FIXTURES, importFile, newProject, prepare } from './helpers';

// A stand-in depth model: the photo's brightness as depth (bright is near). The real model is
// downloaded once from Hugging Face; tests never reach it.
const STUB_MODEL = FIXTURES + 'stub-depth.onnx';

test.beforeEach(async ({ page }) => {
  await prepare(page);
  await page.route('https://huggingface.co/**', (route) => route.abort());
});

const pieces = (page: Page) =>
  page.getByTestId('shadowbox-piece').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.name));
const layerNames = (page: Page) => page.getByTestId('layer-name').allTextContents();
const piece = (page: Page, name: string) =>
  page.locator(`[data-testid="shadowbox-piece"][data-name="${name}"]`);

async function zipNames(page: Page, testId: string): Promise<string[]> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const files = unzipSync(new Uint8Array(await readFile((await download.path())!)));
  return Object.keys(files).sort();
}

test('a photo splits by depth and by hand into sheet layers, exported one job per sheet', async ({
  page,
}) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByRole('button', { name: 'Split for Shadow Box' }).click();
  // It opens in the Depth tab, on its Shadow box side.
  await expect(page.getByTestId('view-depth')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('depth-side-shadowbox')).toHaveAttribute('aria-pressed', 'true');

  // No model yet and no network: load one from a file.
  await expect(page.getByTestId('shadowbox-load-model')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('shadowbox-model-file').setInputFiles(STUB_MODEL);
  await expect(page.getByTestId('shadowbox-depth-track')).toBeVisible({ timeout: 30_000 });
  expect(await pieces(page)).toEqual(['Background', 'Midground', 'Foreground']);

  // Moving a cutoff changes the zones; undo puts it back, a run of key presses in one step.
  const share = () => page.locator('.zones li').first().textContent();
  const before = await share();
  await page.getByTestId('shadowbox-cutoff-0').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(share).not.toBe(before);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(share).toBe(before);

  // The wand picks the dark middle; it becomes its own layer, in front of the one it came from.
  await page.getByTestId('shadowbox-tool-wand').click();
  const stage = (await page.getByTestId('shadowbox-stage').boundingBox())!;
  await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await expect(page.getByTestId('shadowbox-pending')).toBeVisible();
  await page.getByTestId('shadowbox-focal-name').fill('Center');
  await page.getByTestId('shadowbox-make-focal').click();
  await expect.poll(() => pieces(page)).toEqual(['Background', 'Center', 'Midground', 'Foreground']);

  // Order and names are the user's.
  await piece(page, 'Center').getByTestId('shadowbox-piece-forward').click();
  await expect.poll(() => pieces(page)).toEqual(['Background', 'Midground', 'Center', 'Foreground']);
  await piece(page, 'Center').locator('.name').dblclick();
  await page.getByTestId('shadowbox-piece-name-input').fill('Eye');
  await page.getByTestId('shadowbox-piece-name-input').press('Enter');
  await expect.poll(() => pieces(page)).toEqual(['Background', 'Midground', 'Eye', 'Foreground']);

  // Each preview draws.
  for (const view of ['layer', 'flat'] as const) {
    await page.getByTestId(`shadowbox-stage-${view}`).click();
    await expect(page.getByTestId('shadowbox-sheet')).toBeVisible();
  }
  await page.getByTestId('shadowbox-stage-stacked').click();
  await expect(page.getByTestId('shadowbox-stacked').locator('img')).toHaveCount(4);

  // Layers: numbers first, then the back panel and the sheets back to front.
  await page.getByTestId('shadowbox-make-layers').click();
  await expect(page.getByText(/Made 4 sheet layers/)).toBeVisible({ timeout: 60_000 });
  expect(await layerNames(page)).toEqual([
    'Sheet numbers',
    'Back panel',
    '1 · Background',
    '2 · Midground',
    '3 · Eye',
    '4 · Foreground',
  ]);
  await expect(page.getByTestId('shadowbox-make-layers')).toHaveText(/Update layers/);
  // Each sheet has its own laser settings in the stack.
  await expect(piece(page, 'Eye').getByLabel('Power', { exact: true })).toBeVisible();

  expect(await zipNames(page, 'shadowbox-export-jobs')).toEqual([
    '01-back-panel.gcode',
    '02-background.gcode',
    '03-midground.gcode',
    '04-eye.gcode',
    '05-foreground.gcode',
  ]);
  const beds = await zipNames(page, 'shadowbox-export-bed');
  expect(beds.length).toBeGreaterThan(0);
  expect(beds[0]).toMatch(/^bed-1-of-\d+\.gcode$/);

  // The split is kept with the project: it comes back after a reload.
  await page.getByTestId('shadowbox-done').click();
  await expect(page.getByText('Saved in browser')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('view-depth').click();
  await page.getByTestId('depth-side-shadowbox').click();
  await expect(page.getByTestId('shadowbox-note')).toHaveText('Depth saved with the project.', {
    timeout: 30_000,
  });
  expect(await pieces(page)).toEqual(['Background', 'Midground', 'Eye', 'Foreground']);
});

test('without a model the zones can be painted by hand, with undo', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await page.getByTestId('app-menu').click();
  await page.getByTestId('menu-shadowbox').click();
  await page.getByTestId('shadowbox-paint-by-hand').click();
  await expect(page.getByTestId('shadowbox-add-depth')).toBeVisible();
  await expect(page.getByTestId('shadowbox-tool-brush')).toHaveAttribute('aria-checked', 'true');

  // Everything starts in the Background; the brush paints the chosen layer.
  const foreground = piece(page, 'Foreground');
  await expect(foreground).toContainText('empty');
  await foreground.click();
  const stage = (await page.getByTestId('shadowbox-stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width * 0.35, stage.y + stage.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width * 0.65, stage.y + stage.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await expect(foreground).not.toContainText('empty');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(foreground).toContainText('empty');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(foreground).not.toContainText('empty');

  // Empty layers are left out.
  await page.getByTestId('shadowbox-make-layers').click();
  await expect(page.getByText(/Made 2 sheet layers\. Left out, empty in the frame: Midground/)).toBeVisible({
    timeout: 60_000,
  });
  expect(await layerNames(page)).toEqual(['Sheet numbers', 'Back panel', '1 · Background', '2 · Foreground']);
});

test('the Depth tab holds relief maps and shadow boxes, and reopens on the side used last', async ({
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
  await expect(page.getByTestId('depth-side-relief')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('depth-import')).toBeVisible();

  // With no photo yet, the shadow box side invites an import.
  await page.getByTestId('depth-side-shadowbox').click();
  await expect(page.getByTestId('shadowbox-import')).toBeVisible();

  await page.getByTestId('view-design').click();
  await page.getByTestId('view-depth').click();
  await expect(page.getByTestId('depth-side-shadowbox')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('depth-side-relief').click();
  await expect(page.getByTestId('depth-import')).toBeVisible();

  // The menu goes straight to the shadow box side.
  await page.getByTestId('app-menu').click();
  await page.getByTestId('menu-shadowbox').click();
  await expect(page.getByTestId('shadowbox-import')).toBeVisible();
});
