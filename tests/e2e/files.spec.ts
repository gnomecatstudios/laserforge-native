import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { chooserFromKeys, dragOnCanvas, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

test('saves a project as .olaser and opens it again', async ({ page }, testInfo) => {
  await newProject(page);
  await page.getByTestId('project-name').click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Coaster set');
  await page.keyboard.press('Enter');
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.55, 0.55]);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('ControlOrMeta+s'),
  ]);
  expect(download.suggestedFilename()).toBe('Coaster set.olaser');
  // Kept under the name the browser gives it: a project opens under its file's name.
  const path = join(testInfo.outputDir, download.suggestedFilename());
  await download.saveAs(path);
  expect(readFileSync(path).subarray(0, 2).toString()).toBe('PK');

  await page.keyboard.press('ControlOrMeta+n');
  await expect(page.getByTestId('project-name')).toHaveText('Untitled');

  const chooser = await chooserFromKeys(page, 'ControlOrMeta+o');
  await chooser.setFiles(path);
  await expect(page.getByTestId('project-name')).toHaveText('Coaster set');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

test('a project opens under its file name', async ({ page }, testInfo) => {
  await newProject(page);
  await page.getByTestId('project-name').click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Coaster set');
  await page.keyboard.press('Enter');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('ControlOrMeta+s'),
  ]);
  // The same file, renamed outside the app.
  const renamed = join(testInfo.outputDir, 'Workshop sign.olaser');
  await download.saveAs(renamed);

  await page.keyboard.press('ControlOrMeta+n');
  const chooser = await chooserFromKeys(page, 'ControlOrMeta+o');
  await chooser.setFiles(renamed);
  await expect(page.getByTestId('project-name')).toHaveText('Workshop sign');
  await expect(page).toHaveTitle('Workshop sign · Laser Forge');

  // The start screen lists it by that name too.
  await page.getByRole('button', { name: 'Back to start' }).click();
  const recents = page.locator('.recents');
  await expect(recents.getByRole('button', { name: /^Workshop sign/ })).toBeVisible();
  await expect(recents.getByText('Coaster set')).toHaveCount(0);
});

test('saving under a new name in the save dialog renames the project', async ({ page }) => {
  // Runs after prepare(), which removes the pickers: put back a save dialog where "Workshop sign"
  // is typed, writing to memory.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showOpenFilePicker = async () => {
      throw new DOMException('cancelled', 'AbortError');
    };
    w.showSaveFilePicker = async () => ({
      name: 'Workshop sign.olaser',
      createWritable: async () => ({
        write: async (blob: Blob) => void (w.savedBytes = (await blob.arrayBuffer()).byteLength),
        close: async () => undefined,
      }),
    });
  });
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.55, 0.55]);
  await expect(page.getByTestId('project-name')).toHaveText('Untitled');

  await page.keyboard.press('ControlOrMeta+Shift+s');
  await expect(page.getByTestId('project-name')).toHaveText('Workshop sign');
  await expect(page).toHaveTitle('Workshop sign · Laser Forge');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  expect(
    await page.evaluate(() => (window as unknown as { savedBytes?: number }).savedBytes),
  ).toBeGreaterThan(0);

  // The name is not an edit: undo takes back the rectangle and keeps the name.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
  await expect(page.getByTestId('project-name')).toHaveText('Workshop sign');
});

test('reload restores the open project', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.55, 0.55]);
  await expect(page.getByText('Saved in browser')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

test('exports G-code', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-gcode').click(),
  ]);
  expect(download.suggestedFilename()).toBe('Untitled.gcode');
  const text = readFileSync(await download.path(), 'utf8');
  expect(text.startsWith('G90\nG21\nM4 S0')).toBe(true);
});

test('native pickers open on a filter that accepts every kind they take', async ({ page }) => {
  // Runs after prepare(), which removes the picker: put back a stub that records its filters.
  await page.addInitScript(() => {
    (window as unknown as { showOpenFilePicker: (o: unknown) => Promise<never> }).showOpenFilePicker = async (
      options,
    ) => {
      (window as unknown as { pickerOptions: unknown[] }).pickerOptions ??= [];
      (window as unknown as { pickerOptions: unknown[] }).pickerOptions.push(options);
      throw new DOMException('cancelled', 'AbortError');
    };
  });
  await newProject(page);
  await page.getByTestId('tool-image').click();
  await page.keyboard.press('ControlOrMeta+o');
  const firstFilters = await page.evaluate(() =>
    (
      window as unknown as { pickerOptions: Array<{ types: Array<{ accept: Record<string, string[]> }> }> }
    ).pickerOptions.map((o) => Object.values(o.types[0]!.accept).flat()),
  );
  expect(firstFilters[0]).toEqual(expect.arrayContaining(['.svg', '.dxf', '.png', '.jpg', '.jpeg', '.webp']));
  expect(firstFilters[1]).toEqual(expect.arrayContaining(['.olaser', '.gcode', '.nc']));
});
