import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  chooserFromKeys,
  closeMachineMenu,
  connectVirtual,
  dragOnCanvas,
  newProject,
  openMachine,
  prepare,
} from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

async function pickMachine(page: Page, search: string, name: RegExp) {
  await openMachine(page);
  await page.getByTestId('change-machine').click();
  await page.getByTestId('preset-search').fill(search);
  await page.getByRole('radio', { name }).click();
}

test('a Ruida CO₂ machine exports .rd files to run from a USB stick', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'nova 35', /Nova 35/);
  await expect(page.getByTestId('machine-name')).toHaveText('Thunder Laser Nova 35');
  await expect(page.getByTestId('machine-switcher')).toContainText('CO₂ · Ruida');

  // Nothing to connect to: the panel walks through the USB-stick flow instead.
  await expect(page.getByTestId('ruida-panel')).toBeVisible();
  await expect(page.getByTestId('topbar-connect')).toHaveCount(0);
  await expect(page.getByTestId('connect-virtual')).toHaveCount(0);
  await expect(page.getByTestId('console')).toHaveCount(0);
  await expect(page.getByTestId('export-gcode')).toHaveAttribute('aria-label', /^Export \.rd/);

  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);
  // CO₂ speeds read in mm/s.
  await expect(page.getByTestId('layer-speed')).toHaveValue(/^\d+(\.\d)?$/);
  await expect(page.getByText('mm/s').first()).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-rd').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.rd$/);
  const bytes = readFileSync((await download.path())!);
  // Swizzled with magic 0x88: the job opens with D8 10 and ends with D7.
  expect([...bytes.subarray(0, 2)]).toEqual([0xd2, 0x99]);
  expect(bytes.at(-1)).toBe(0x60);
});

test('a CO₂ machine on GRBL burns at constant power and asks about water cooling', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'k40', /GRBL board/);
  await expect(page.getByTestId('machine-switcher')).toContainText('CO₂');
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);

  await closeMachineMenu(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-gcode').click(),
  ]);
  const gcode = readFileSync((await download.path())!, 'utf8');
  expect(gcode.split('\n').slice(0, 3)).toEqual(['G90', 'G21', 'M3 S0']);
  expect(gcode).not.toMatch(/^M4/m);

  // Low power warns that a tube may not fire.
  const power = page.getByTestId('layer-power');
  await power.fill('5');
  await power.press('Enter');
  await expect(page.getByTestId('co2-power-hint')).toBeVisible();

  await connectVirtual(page);
  await page.getByTestId('start-job').click();
  const notHomed = page.getByRole('button', { name: 'Start anyway' });
  await page.getByTestId('safety-dialog').or(notHomed).first().waitFor();
  if (await notHomed.isVisible()) await notHomed.click();
  const dialog = page.getByTestId('safety-dialog');
  await expect(dialog).toContainText('Water cooling running');
  await expect(dialog.getByTestId('safety-hazard')).toHaveCount(5);
  // One tick covers every hazard, water cooling included.
  await expect(dialog.getByTestId('safety-check')).toHaveCount(1);
});

test('a K40 Plus never frames or starts a job that leaves its 300 × 200 mm bed', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'k40 plus', /Plus 45W/);
  await expect(page.getByTestId('machine-menu')).toContainText('300 × 200');
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  // Pushed past the right edge of the bed.
  await page.getByTestId('sel-x').fill('295');
  await page.getByTestId('sel-x').press('Enter');
  await connectVirtual(page);

  // Frame refuses before homing or moving.
  await page.getByTestId('frame').click();
  await expect(page.getByText(/The frame goes outside the 300 × 200 mm bed/)).toBeVisible();
  await expect(page.getByText('Homing…')).toHaveCount(0);
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i);

  // Start refuses too, with no "Start anyway".
  await page.getByTestId('start-job').click();
  await expect(
    page.getByText(/The job moves outside the 300 × 200 mm bed .*Move the design onto the bed/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start anyway' })).toHaveCount(0);
  await expect(page.getByTestId('safety-dialog')).toHaveCount(0);

  // Back on the bed, the job can start.
  await page.getByTestId('sel-x').fill('100');
  await page.getByTestId('sel-x').press('Enter');
  await page.getByTestId('start-job').click();
  const notHomed = page.getByRole('button', { name: 'Start anyway' });
  await page.getByTestId('safety-dialog').or(notHomed).first().waitFor();
  if (await notHomed.isVisible()) await notHomed.click();
  await expect(page.getByTestId('safety-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
});

test('a K40 Plus profile saved at 500 × 300 mm comes back to its 300 × 200 mm bed', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'k40 plus', /Plus 45W/);
  await expect(page.getByTestId('machine-menu')).toContainText('300 × 200');
  // The size a controller's stock $130/$131 put in the profile before the bed was held.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('openlaser');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const store = db.transaction('profiles', 'readwrite').objectStore('profiles');
          const all = store.getAll();
          all.onsuccess = () => {
            const k40 = (all.result as Array<{ name: string }>).find(
              (p) => p.name === 'K40 Plus 45W (OMTech K40+)',
            );
            if (!k40) return reject(new Error('No K40+ profile'));
            const put = store.put({ ...k40, bedWidth: 500, bedHeight: 300 });
            put.onsuccess = () => {
              db.close();
              resolve();
            };
            put.onerror = () => reject(put.error);
          };
        };
      }),
  );

  // A reload reopens the project, or the start page when its autosave had not landed yet.
  await page.reload();
  const start = page.getByTestId('new-project');
  await start.or(page.getByTestId('workspace')).first().waitFor();
  if (await start.isVisible()) await start.click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('machine-menu')).toContainText('300 × 200');
  await openMachine(page);
  await page.getByTestId('change-machine').click();
  await page.getByRole('button', { name: 'Edit machine profiles' }).click();
  const dialog = page.getByTestId('profiles-dialog');
  await expect(dialog.getByRole('button', { name: /K40 Plus 45W/ })).toContainText('300 × 200 mm');
  const width = dialog.getByLabel('Bed width', { exact: true });
  await expect(width).toHaveValue('300');
  // Typing past the case stops at it.
  await width.fill('500');
  await width.press('Enter');
  await expect(width).toHaveValue('300');
  await expect(dialog.getByLabel('Bed height', { exact: true })).toHaveValue('200');
});

/**
 * Sets the K40+ profile's S scale in storage, as a version before Smoothieware's scale left it;
 * `refix` also forgets that saved profiles were already moved to their machine's scale.
 */
async function storeK40PlusMaxS(page: Page, maxS: number, refix: boolean) {
  await page.evaluate(
    ({ maxS, refix }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('openlaser');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['profiles', 'settings'], 'readwrite');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
          if (refix) tx.objectStore('settings').delete('profilesSScaleFixed');
          const profiles = tx.objectStore('profiles');
          const all = profiles.getAll();
          all.onsuccess = () => {
            const k40 = (all.result as Array<{ name: string }>).find(
              (p) => p.name === 'K40 Plus 45W (OMTech K40+)',
            );
            if (!k40) return reject(new Error('No K40+ profile'));
            profiles.put({ ...k40, maxS });
          };
        };
      }),
    { maxS, refix },
  );
  // A reload reopens the project, or the start page when its autosave had not landed yet.
  await page.reload();
  const start = page.getByTestId('new-project');
  await start.or(page.getByTestId('workspace')).first().waitFor();
  if (await start.isVisible()) await start.click();
  await expect(page.getByTestId('workspace')).toBeVisible();
}

async function k40PlusMaxS(page: Page) {
  await openMachine(page);
  await page.getByTestId('change-machine').click();
  await page.getByRole('button', { name: 'Edit machine profiles' }).click();
  const dialog = page.getByTestId('profiles-dialog');
  await dialog.getByRole('button', { name: /K40 Plus 45W/ }).click();
  const value = await dialog.getByLabel('Max S ($30)', { exact: true }).inputValue();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  return value;
}

test('a K40 Plus burns on Smoothieware’s S0 to S1 scale, older profiles included', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'k40 plus', /Plus 45W/);
  // Saved by an older version, on GRBL's 1000: whole numbers that Smoothieware reads as full power.
  await storeK40PlusMaxS(page, 1000, true);
  expect(await k40PlusMaxS(page)).toBe('1');

  await closeMachineMenu(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  const power = page.getByTestId('layer-power');
  await power.fill('55');
  await power.press('Enter');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-gcode').click(),
  ]);
  const gcode = readFileSync((await download.path())!, 'utf8');
  // 55 % is S0.55, and no S word goes past 1.
  expect(gcode).toMatch(/ S0\.55$/m);
  const powers = [...gcode.matchAll(/S([\d.]+)/g)].map((m) => Number(m[1]));
  expect(Math.max(...powers)).toBe(0.55);

  // Only once: a K40+ that reports GRBL's $30 = 1000 on connect keeps it.
  await storeK40PlusMaxS(page, 1000, false);
  expect(await k40PlusMaxS(page)).toBe('1000');
});

test('a G-code file that runs past the K40 Plus bed is refused', async ({ page }) => {
  await newProject(page);
  await pickMachine(page, 'k40 plus', /Plus 45W/);
  const chooser = await chooserFromKeys(page, 'ControlOrMeta+o');
  await chooser.setFiles({
    name: 'other-machine.gcode',
    mimeType: 'text/plain',
    buffer: Buffer.from('G21\nG90\nG0 X320 Y50\nG1 X330 Y50 S500 F1000\nM5\n'),
  });
  await connectVirtual(page);
  await page.getByTestId('start-job').click();
  await expect(
    page.getByText(/The job moves outside the 300 × 200 mm bed .*made for this machine and its bed size/),
  ).toBeVisible();
  await expect(page.getByTestId('safety-dialog')).toHaveCount(0);
});
