import { expect, test } from '@playwright/test';
import { connectVirtual, dragOnCanvas, newProject, openConsole, openMachine, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

test('connects to the virtual machine, jogs and homes', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await expect(page.getByTestId('stop')).toBeVisible();
  await page.getByTestId('jog-1-0').click();
  await expect(page.getByTestId('position')).toContainText('X 10.000', { timeout: 10_000 });
  await page.getByTestId('home').click();
  await expect(page.getByTestId('status-bar')).toContainText('Homed', { timeout: 10_000 });
});

test('frames, runs, pauses, resumes and stops a job', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.3, 0.3], [0.7, 0.7]);
  await connectVirtual(page);

  await page.getByTestId('frame').click();
  await page
    .getByRole('button', { name: 'Start anyway' })
    .click({ timeout: 2000 })
    .catch(() => undefined);
  await expect(page.getByTestId('job-progress')).toBeVisible();
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 30_000 });

  await page.getByTestId('start-job').click();
  const homed = page.getByRole('button', { name: 'Start anyway' });
  if (await homed.isVisible({ timeout: 1500 }).catch(() => false)) await homed.click();
  await expect(page.getByTestId('safety-dialog')).toBeVisible();
  await page.getByTestId('safety-check').check();
  await page.getByTestId('safety-confirm').click();

  await expect(page.getByTestId('pause')).toBeVisible();
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('machine-state')).toHaveText(/HOLD/i, { timeout: 10_000 });
  // The layer being burned is marked in the Layers panel while the job runs.
  await expect(page.getByTestId('layer-row').first()).toHaveAttribute('data-burning', 'true');
  await page.getByTestId('resume').click();
  await expect(page.getByTestId('machine-state')).toHaveText(/RUN/i, { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByText('Job stopped')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('start-job')).toBeVisible();
});

test('the console sends commands and shows replies', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await openConsole(page);
  await expect(page.getByTestId('console-input')).toBeVisible();
  await page.getByTestId('console-input').fill('$I');
  await page.getByTestId('console-input').press('Enter');
  await expect(page.getByTestId('console')).toContainText('[VER:');
});

test('framing loops until stopped, with low power after a warning', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await connectVirtual(page);

  await page.getByTestId('frame-power-presets').click();
  await page.getByRole('menuitem', { name: '1%' }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('safety glasses');
  await page.getByRole('button', { name: 'Frame with the laser on' }).click();
  await expect(page.getByTestId('frame-power')).toHaveValue('1.0');

  await page.getByTestId('frame-repeat').click();
  await expect(page.getByTestId('frame')).toHaveText(/Frame until stopped/);
  await page.getByTestId('frame').click();
  await expect(page.getByTestId('frame-panel')).toContainText('Pass 2', { timeout: 30_000 });
  await page.getByTestId('frame-stop-loop').click();
  await expect(page.getByTestId('frame')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 15_000 });
});

/** Clicks Frame, waits for the pass to end and returns where the head stopped (the frame's start). */
async function frameAndRead(page: import('@playwright/test').Page): Promise<{ x: number; y: number }> {
  await page.getByTestId('frame').click();
  const notHomed = page.getByRole('button', { name: 'Start anyway' });
  if (await notHomed.isVisible({ timeout: 1000 }).catch(() => false)) await notHomed.click();
  await expect(page.getByTestId('frame')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 15_000 });
  await page.waitForTimeout(600);
  const text = (await page.getByTestId('position').textContent()) ?? '';
  const [x, y] = [...text.matchAll(/-?\d+\.\d+/g)].map((m) => Number(m[0]));
  return { x, y };
}

test('frames only the selected objects, as a box or an outline', async ({ page }) => {
  test.setTimeout(60_000);
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.32, 0.35], [0.4, 0.45]);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.5, 0.35], [0.68, 0.62]);
  await connectVirtual(page);
  // The virtual machine moves in real time: trace quickly.
  await page.getByTestId('frame-speed').fill('20000');
  await page.getByTestId('frame-speed').press('Enter');

  // The ellipse just drawn is selected: frame only it, as a box, then as an outline.
  const selected = page.getByTestId('frame-target-selection');
  await expect(selected).toBeEnabled();
  await selected.click();
  await expect(page.getByTestId('frame')).toHaveText(/Frame selection/);
  await expect(page.getByTestId('frame-shape-box')).toHaveAttribute('aria-pressed', 'true');
  const box = await frameAndRead(page);

  await page.getByTestId('frame-shape-outline').click();
  const outline = await frameAndRead(page);
  // An outline starts at the ellipse's leftmost point, halfway up; a box at its corner.
  expect(Math.abs(outline.x - box.x)).toBeLessThan(0.5);
  expect(Math.abs(outline.y - box.y)).toBeGreaterThan(5);

  // A frame of the selection alone does not count as framing the job.
  await startJob(page);
  await expect(page.getByTestId('safety-dialog')).toContainText('Not framed yet');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // All frames the whole job, which reaches the rectangle further left.
  await page.getByTestId('frame-target-job').click();
  await expect(page.getByTestId('frame')).toHaveText(/^\s*Frame\s*$/);
  const all = await frameAndRead(page);
  expect(all.x).toBeLessThan(box.x - 20);

  // Clearing the selection falls back to All.
  await page.getByTestId('frame-target-selection').click();
  await page.getByTestId('tool-select').click();
  const bed = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(bed.x + bed.width * 0.1, bed.y + bed.height * 0.9);
  await expect(page.getByTestId('frame-target-selection')).toBeDisabled();
  await expect(page.getByTestId('frame-target-job')).toHaveAttribute('aria-pressed', 'true');
});

/** Start job, then accept the "not homed" question if the unhomed virtual machine asks it. */
async function startJob(page: import('@playwright/test').Page) {
  await page.getByTestId('start-job').click();
  const notHomed = page.getByRole('button', { name: 'Start anyway' });
  await page.getByTestId('safety-dialog').or(notHomed).first().waitFor();
  if (await notHomed.isVisible()) await notHomed.click();
}

test('the pre-flight shows the job, asks to frame first, and remembers checks', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await connectVirtual(page);

  await startJob(page);
  const dialog = page.getByTestId('safety-dialog');
  await expect(dialog).toContainText('Not framed yet');
  await expect(dialog).toContainText('% max');
  await expect(page.getByTestId('safety-confirm')).toBeDisabled();
  await page.getByTestId('safety-frame').click();
  await expect(dialog).toBeHidden();
  // Frame first homes, then traces: wait for the whole press, not just an Idle moment before it.
  await expect(page.getByTestId('frame')).toBeDisabled();
  await expect(page.getByTestId('frame')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 30_000 });
  await page.waitForTimeout(500);

  await startJob(page);
  await expect(dialog).toContainText('Framed.');
  // A single checkbox confirms all the hazards.
  await expect(dialog.getByTestId('safety-hazard')).toHaveCount(4);
  await expect(dialog.getByTestId('safety-check')).toHaveCount(1);
  await expect(page.getByTestId('safety-confirm')).toBeDisabled();
  await dialog.getByTestId('safety-check').click();
  await expect(dialog.getByTestId('safety-check')).toBeChecked();
  await page.getByTestId('safety-confirm').click();
  await expect(page.getByTestId('job-progress')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Job stopped')).toBeVisible({ timeout: 10_000 });

  // Second start in the session: the checkbox comes pre-ticked.
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE|ALARM/i, { timeout: 15_000 });
  if (/alarm/i.test((await page.getByTestId('machine-state').textContent()) ?? ''))
    await page.getByTestId('unlock').click();
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 15_000 });
  await startJob(page);
  await expect(page.getByTestId('safety-confirm')).toBeEnabled();
  await expect(dialog.getByTestId('safety-check')).toBeChecked();
  await expect(dialog).toContainText('Confirmed earlier this session');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('Stop is only active while something runs, and never strands the machine in Hold', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await openConsole(page);
  const stop = page.getByTestId('stop');
  await expect(stop).toBeDisabled();

  // A long jog: Stop cancels it and the machine settles at Idle.
  const input = page.getByTestId('console-input');
  await input.fill('$J=G91 G21 X300 F600');
  await input.press('Enter');
  await expect(page.getByTestId('machine-state')).toHaveText(/JOG/i, { timeout: 10_000 });
  await expect(stop).toBeEnabled();
  await stop.click();
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 10_000 });
  await expect(page.getByTestId('hold-banner')).toBeHidden();
  await expect(stop).toBeDisabled();

  // A manual move: Stop holds and resets, so nothing is left queued.
  await input.fill('G1 X200 F300');
  await input.press('Enter');
  await expect(page.getByTestId('machine-state')).toHaveText(/RUN/i, { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE|ALARM/i, { timeout: 10_000 });
  await expect(page.getByTestId('machine-state')).not.toHaveText(/HOLD/i);
});

test('the console follows new lines, and auto-scroll can be turned off', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await openConsole(page);
  const input = page.getByTestId('console-input');
  const log = page.getByTestId('console').getByRole('log');
  const gap = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

  for (let i = 0; i < 3; i++) {
    await input.fill('$$');
    await input.press('Enter');
  }
  await expect.poll(gap).toBeLessThan(4);

  await page.getByTestId('console-autoscroll').click();
  await expect(page.getByTestId('console-autoscroll')).toHaveAttribute('aria-pressed', 'false');
  await log.evaluate((el) => (el.scrollTop = 0));
  await input.fill('$$');
  await input.press('Enter');
  await page.waitForTimeout(600);
  expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
});

test('walks through a laser that is not showing up', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await openMachine(page);
  await page.getByTestId('connect-help-open').click();
  const dialog = page.getByTestId('connect-help-dialog');
  await expect(dialog).toContainText('Power on the laser');
  await dialog.getByRole('button', { name: 'Bluetooth' }).click();
  await expect(dialog).toContainText('Pair the laser');
  await dialog.getByTestId('connect-platform').getByRole('button', { name: 'Linux' }).click();
  await expect(dialog).toContainText('sudo usermod -aG dialout $USER');
  await dialog.getByTestId('connect-platform').getByRole('button', { name: 'Windows' }).click();
  await expect(dialog).toContainText('Device Manager');
  await dialog.getByRole('button', { name: 'Try the virtual machine' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('machine-state')).toHaveText(/ALARM|IDLE/i, { timeout: 15_000 });
});

test('Frame homes first only while the machine has not homed', async ({ page }) => {
  test.setTimeout(90_000);
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.55, 0.55]);
  await connectVirtual(page);
  await openConsole(page);
  const log = page.getByTestId('console');
  const input = page.getByTestId('console-input');

  // Frame only homes when the firmware does ($22=1); the simulator should, but make sure.
  await input.fill('$$');
  await input.press('Enter');
  await expect(log).toContainText('$130=');
  if (!((await log.textContent()) ?? '').includes('$22=1')) {
    await input.fill('$22=1');
    await input.press('Enter');
  }

  await openMachine(page);
  await expect(page.getByTestId('origin-select')).toHaveValue('absolute');
  await expect(page.getByTestId('home-before-frame')).toHaveCount(0);

  // Each line the console sent as exactly "$H" (not the "'$H'|'$X' to unlock" hint).
  const homes = log.locator('.entry').filter({ hasText: /\$H\s*$/ });
  const before = await homes.count();
  const frame = page.getByTestId('frame');

  // The first press homes the unhomed machine.
  await frame.click();
  await expect(page.getByTestId('frame-homing')).toBeVisible();
  await expect(frame).toHaveText(/Homing…/);
  await expect(frame).toBeEnabled({ timeout: 30_000 });
  await expect(homes).toHaveCount(before + 1);
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i, { timeout: 15_000 });

  // Once homed, Frame traces at once.
  await frame.click();
  await expect(page.getByTestId('frame-panel')).toContainText('Tracing', { timeout: 10_000 });
  await expect(frame).toBeEnabled({ timeout: 30_000 });
  await expect(homes).toHaveCount(before + 1);
  await expect(page.getByTestId('frame-homing')).toHaveCount(0);
});

test('Start job homes before the job and again after it finishes, but not after Stop', async ({ page }) => {
  test.setTimeout(90_000);
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await connectVirtual(page);
  await openConsole(page);
  const log = page.getByTestId('console');
  const input = page.getByTestId('console-input');
  await input.fill('$$');
  await input.press('Enter');
  await expect(log).toContainText('$130=');
  if (!((await log.textContent()) ?? '').includes('$22=1')) {
    await input.fill('$22=1');
    await input.press('Enter');
  }

  // Each line the console sent as exactly "$H" (not the "'$H'|'$X' to unlock" hint).
  const homes = log.locator('.entry').filter({ hasText: /\$H\s*$/ });
  const before = await homes.count();
  const start = page.getByTestId('start-job');

  // No "not homed" question: the job homes first, once the safety check is confirmed.
  await start.click();
  const dialog = page.getByTestId('safety-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start anyway' })).toHaveCount(0);
  await expect(homes).toHaveCount(before);
  await dialog.getByTestId('safety-check').click();
  await page.getByTestId('safety-confirm').click();
  await expect(start).toHaveText(/Homing…/);
  await expect(start).toBeDisabled();
  await expect(page.getByTestId('job-progress')).toBeVisible({ timeout: 15_000 });
  await expect(homes).toHaveCount(before + 1);

  // Finished: it homes again, then Start is ready for the next job.
  await expect(page.getByText('Job complete')).toBeVisible({ timeout: 30_000 });
  await expect(homes).toHaveCount(before + 2, { timeout: 10_000 });
  await expect(start).toHaveText(/Start job/, { timeout: 15_000 });
  await expect(page.getByTestId('machine-state')).toHaveText(/IDLE/i);

  // Stopped: it homed before, but leaves the head where it stopped.
  await start.click();
  await page.getByTestId('safety-confirm').click();
  await expect(page.getByTestId('job-progress')).toBeVisible({ timeout: 15_000 });
  await expect(homes).toHaveCount(before + 3);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Job stopped')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(2000);
  await expect(homes).toHaveCount(before + 3);
});

test('stopping a frame homes the machine; a single frame that ends on its own does not', async ({ page }) => {
  test.setTimeout(120_000);
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await connectVirtual(page);
  await openConsole(page);
  const log = page.getByTestId('console');
  const input = page.getByTestId('console-input');
  await input.fill('$$');
  await input.press('Enter');
  await expect(log).toContainText('$130=');
  if (!((await log.textContent()) ?? '').includes('$22=1')) {
    await input.fill('$22=1');
    await input.press('Enter');
  }

  // Each line the console sent as exactly "$H" (not the "'$H'|'$X' to unlock" hint).
  const homes = log.locator('.entry').filter({ hasText: /\$H\s*$/ });
  const before = await homes.count();
  const frame = page.getByTestId('frame');
  const state = page.getByTestId('machine-state');
  await openMachine(page);
  await page.getByTestId('frame-repeat').click();
  await expect(frame).toHaveText(/Frame until stopped/);

  // Stop during a repeating frame: it homed first (the machine was not homed), then homes again.
  await frame.click();
  await expect(page.getByTestId('frame-panel')).toContainText('Pass 1', { timeout: 30_000 });
  await expect(homes).toHaveCount(before + 1);
  await page.getByTestId('stop').click();
  await expect(homes).toHaveCount(before + 2, { timeout: 15_000 });
  await expect(frame).toBeEnabled({ timeout: 30_000 });
  await expect(state).toHaveText(/IDLE/i, { timeout: 15_000 });

  // "Stop after this pass" ends the loop, then homes. Homed already, so no homing before it.
  await frame.click();
  await expect(page.getByTestId('frame-panel')).toContainText('Pass 2', { timeout: 30_000 });
  await expect(homes).toHaveCount(before + 2);
  await page.getByTestId('frame-stop-loop').click();
  await expect(homes).toHaveCount(before + 3, { timeout: 30_000 });
  await expect(frame).toBeEnabled({ timeout: 30_000 });
  await expect(state).toHaveText(/IDLE/i, { timeout: 15_000 });

  // A single frame ends on its own and leaves the head at the frame.
  await page.getByTestId('frame-repeat').click();
  await expect(frame).not.toHaveText(/Frame until stopped/);
  await frame.click();
  await expect(page.getByTestId('frame-panel')).toContainText('Tracing', { timeout: 10_000 });
  await expect(frame).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(homes).toHaveCount(before + 3);
});

test('the Job origin is one compact row with Absolute and User; only User shows the anchor and origin buttons', async ({
  page,
}) => {
  await newProject(page);
  await connectVirtual(page);
  const select = page.getByTestId('origin-select');
  await expect(select).toHaveValue('absolute');
  await expect(select).toHaveAttribute('title', /Bed coordinates/);
  await expect(select.locator('option')).toHaveText(['Absolute', 'User']);
  await expect(page.getByTestId('home-before-frame')).toHaveCount(0);
  await expect(page.getByTestId('set-origin')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Job anchor/ })).toHaveCount(0);

  await select.selectOption('user-origin');
  await expect(page.getByRole('button', { name: /^Job anchor/ })).toBeVisible();
  // Nothing to go to until an origin is set.
  const goTo = page.getByTestId('go-to-origin');
  await expect(goTo).toBeDisabled();
  await page.getByTestId('set-origin').click();
  // The row shows the origin; no toast repeats it.
  await expect(page.getByTestId('job-origin')).toContainText('0.000, 0.000');
  await expect(page.getByText(/Origin set to/)).toHaveCount(0);
  await expect(goTo).toBeEnabled();
});

test('counts the passes of a multi-pass job as it runs', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  // More passes than GRBL's planner holds, so the counter has burned lines to count.
  const passes = page.getByTestId('layer-passes');
  await passes.fill('10');
  await passes.press('Enter');
  await connectVirtual(page);

  await startJob(page);
  const dialog = page.getByTestId('safety-dialog');
  await dialog.getByTestId('safety-check').click();
  await page.getByTestId('safety-confirm').click();
  const counter = page.getByTestId('pass-counter');
  await expect(counter).toContainText('Pass 1 of 10');
  await expect(counter).toContainText(/Pass [2-9] of 10/, { timeout: 60_000 });
  // The pass only ever moves forward: it must not flicker back between status reports.
  let last = 0;
  for (let i = 0; i < 40; i++) {
    const text = (await counter.textContent()) ?? '';
    const match = /Pass (\d+) of 10/.exec(text);
    if (!match) break;
    const pass = Number(match[1]);
    expect(pass).toBeGreaterThanOrEqual(last);
    last = pass;
    await page.waitForTimeout(50);
  }
  await page.screenshot({ path: 'test-results/pass-counter.png' });
  await page.getByTestId('stop').click();
});

test('counts the passes of a short last layer after every line is queued', async ({ page }) => {
  // The virtual machine burns in real time: about 25 s for the circle and three passes of the square.
  test.setTimeout(120_000);
  await newProject(page);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.3, 0.3], [0.4, 0.4]);
  await page.getByTestId('new-layer').click();
  await page.getByRole('menuitem', { name: 'Line layer' }).click();
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.5, 0.5], [0.55, 0.55]);
  const rows = page.getByTestId('layer-row');
  await expect(rows.nth(1)).toContainText('Rectangle');
  await rows.nth(1).click();
  // A square's pass is 4 lines, so all three sit inside GRBL's 15-block planner at the end of the
  // job: every line is acknowledged before they burn, and the virtual machine sends no Bf.
  const passes = page.getByTestId('layer-passes');
  await passes.fill('3');
  await passes.press('Enter');
  await expect(rows.nth(1)).toContainText('×3');
  await connectVirtual(page);

  await startJob(page);
  const dialog = page.getByTestId('safety-dialog');
  await dialog.getByTestId('safety-check').click();
  await page.getByTestId('safety-confirm').click();
  const counter = page.getByTestId('pass-counter');
  await expect(counter).toContainText('1 of 4 in job');
  await expect(counter).toContainText(/Pass 2 of 3.*3 of 4 in job/, { timeout: 60_000 });
  await expect(counter).toContainText(/Pass 3 of 3.*4 of 4 in job/, { timeout: 30_000 });
});

test('the Frame section folds to its heading, leaving Start job, and stays folded', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  const panel = page.getByTestId('frame-panel');
  const toggle = page.getByTestId('frame-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('frame')).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('frame')).toHaveCount(0);
  await expect(page.getByTestId('frame-power')).toHaveCount(0);
  await expect(page.getByTestId('frame-repeat')).toHaveCount(0);
  // The heading line keeps the laser status; Start job and Stop stay put.
  await expect(panel).toContainText('Laser stays off');
  await expect(page.getByTestId('start-job')).toBeVisible();
  await expect(page.getByTestId('stop')).toBeVisible();

  // The choice is remembered.
  await page.reload();
  const start = page.getByTestId('new-project');
  await start.or(page.getByTestId('workspace')).first().waitFor();
  if (await start.isVisible()) await start.click();
  await connectVirtual(page);
  await expect(page.getByTestId('frame-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('frame')).toHaveCount(0);
  await page.getByTestId('frame-toggle').click();
  await expect(page.getByTestId('frame')).toBeVisible();
});
