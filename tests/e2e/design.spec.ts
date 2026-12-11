import { expect, test } from '@playwright/test';
import { chooserFromKeys, dragOnCanvas, importFile, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => prepare(page));

test('draws shapes, edits numbers, undoes and redoes', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.55, 0.55]);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await expect(page.getByTestId('layer-row')).toHaveCount(1);

  const w = page.getByTestId('sel-w');
  await w.fill('50');
  await w.press('Enter');
  await expect(w).toHaveValue('50.000');

  await page.keyboard.press('ControlOrMeta+d');
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
});

test('imports an SVG with a color to layer mapping and an image', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'coaster.svg');
  const dialog = page.getByTestId('vector-import-dialog');
  await expect(dialog).toContainText('90.0 × 90.0 mm');
  await page.getByTestId('vector-import-confirm').click();
  await expect(page.getByTestId('layer-row').first()).toBeVisible();
  const before = await page.getByTestId('layer-row').count();
  expect(before).toBeGreaterThanOrEqual(2);

  await importFile(page, 'portrait.png');
  await expect(page.getByTestId('layer-row')).toHaveCount(before + 1);
  await expect(page.getByTestId('layer-algorithm')).toBeVisible();
  await page.getByTestId('layer-algorithm').selectOption('atkinson');
});

test('imports a DXF in its units with layer colors', async ({ page }) => {
  await newProject(page);
  await importFile(page, 'box.dxf');
  const dialog = page.getByTestId('vector-import-dialog');
  await expect(dialog).toContainText('60.0 × 40.0 mm');
  await expect(dialog).toContainText('#ff0000');
  await expect(dialog).toContainText('#0000ff');
  await expect(dialog).toContainText('1 × text');
  await dialog.getByTestId('dxf-units').getByRole('button', { name: 'cm' }).click();
  await expect(dialog).toContainText('600.0 × 400.0 mm');
  await dialog.getByTestId('dxf-units').getByRole('button', { name: 'mm' }).click();
  await page.getByTestId('vector-import-confirm').click();
  await expect(page.getByTestId('layer-row')).toHaveCount(2);
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
});

test('previews the job and scrubs through it', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  await page.getByTestId('view-preview').click();
  await expect(page.getByTestId('preview-lines')).not.toContainText('0 / 0', { timeout: 15_000 });
  await page.getByTestId('preview-scrubber').fill('3');
  await expect(page.getByTestId('preview-lines')).toContainText('/');
});

test('steps through all layers at once', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await page.getByTestId('view-preview').click();
  const lines = page.getByTestId('preview-lines');
  await expect(lines).not.toContainText('0 / 0', { timeout: 15_000 });
  // One layer runs the same either way.
  await expect(page.getByTestId('preview-step-all-layers')).toBeDisabled();

  // A second layer, with an ellipse on it.
  await page.getByTestId('view-design').click();
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.5, 0.5], [0.6, 0.6]);
  await page.getByTestId('new-layer').click();
  await page.getByRole('menuitem', { name: 'Fill layer' }).click();
  const rows = page.getByTestId('layer-row');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).hover();
  await rows
    .nth(1)
    .getByRole('button', { name: /Move selection to/ })
    .click();
  await expect(rows.nth(1).getByTestId('object-row')).toHaveCount(1);

  await page.getByTestId('view-preview').click();
  const all = page.getByTestId('preview-step-all-layers');
  await expect(all).toBeEnabled({ timeout: 15_000 });
  await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(lines).toHaveText('2 layers · 100% each');
  const scrubber = page.getByTestId('preview-scrubber');
  const steps = Number(await scrubber.getAttribute('max'));
  expect(steps).toBeGreaterThan(0);
  await scrubber.fill(String(Math.round(steps / 2)));
  await expect(lines).toHaveText(/^2 layers · (49|50|51)% each$/);

  // Back to run order: the slider stays where it was and counts lines again.
  await page.getByTestId('preview-step-in-order').click();
  await expect(page.getByTestId('preview-step-in-order')).toHaveAttribute('aria-pressed', 'true');
  await expect(lines).toContainText(' lines');
  await expect(lines).not.toContainText('0 / ');
});

test('keyboard shortcuts stay out of text fields', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);
  const w = page.getByTestId('sel-w');
  await w.click();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

test('width and height edit independently, and drawing returns to Select', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.5]);
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-rect')).toHaveAttribute('aria-pressed', 'false');

  const w = page.getByTestId('sel-w');
  const h = page.getByTestId('sel-h');
  const hBefore = await h.inputValue();
  await w.click();
  await page.keyboard.type('100');
  await page.keyboard.press('Enter');
  await expect(w).toHaveValue('100.000');
  await expect(h).toHaveValue(hBefore);

  await h.click();
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect(h).toHaveValue('20.000');
  await expect(w).toHaveValue('100.000');

  await page.getByRole('button', { name: /Keep aspect ratio/ }).click();
  await w.click();
  await page.keyboard.type('50');
  await page.keyboard.press('Enter');
  await expect(h).toHaveValue('10.000');
});

test('scale multipliers resize the selection about its anchor', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.5]);
  const field = (id: string) => page.getByTestId(id);
  const enter = async (id: string, value: string) => {
    await field(id).fill(value);
    await field(id).press('Enter');
  };
  await enter('sel-w', '40');
  await enter('sel-h', '20');
  const x = await field('sel-x').inputValue();
  const y = await field('sel-y').inputValue();

  // A drawn rectangle stretches, so width and height have their own multipliers.
  await expect(field('sel-scale')).toHaveCount(0);
  await expect(field('sel-scale-x')).toHaveValue('1.000');
  await enter('sel-scale-x', '2');
  await expect(field('sel-w')).toHaveValue('80.000');
  await expect(field('sel-h')).toHaveValue('20.000');
  await expect(field('sel-scale-x')).toHaveValue('2.000');
  await enter('sel-scale-y', '0.5');
  await expect(field('sel-h')).toHaveValue('10.000');
  await expect(field('sel-w')).toHaveValue('80.000');
  // The bottom-left anchor stays put.
  await expect(field('sel-x')).toHaveValue(x);
  await expect(field('sel-y')).toHaveValue(y);

  // Factors are against the size when selected: 1 takes the width back.
  await enter('sel-scale-x', '1');
  await expect(field('sel-w')).toHaveValue('40.000');
  await expect(field('sel-scale-y')).toHaveValue('0.500');

  // Each entry is one undo step; a size the fields did not make shows 1 again.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field('sel-w')).toHaveValue('80.000');
  await expect(field('sel-scale-x')).toHaveValue('1.000');
  await expect(field('sel-scale-y')).toHaveValue('1.000');

  // With the aspect lock on, one multiplier scales both.
  await page.getByRole('button', { name: /Keep aspect ratio/ }).click();
  await expect(field('sel-scale-x')).toHaveCount(0);
  await expect(field('sel-scale')).toHaveValue('1.000');
  await enter('sel-scale', '0.5');
  await expect(field('sel-w')).toHaveValue('40.000');
  await expect(field('sel-h')).toHaveValue('5.000');
  await field('sel-scale-up').click();
  await expect(field('sel-scale')).toHaveValue('0.600');
  await expect(field('sel-w')).toHaveValue('48.000');
  await expect(field('sel-h')).toHaveValue('6.000');

  // A new selection starts at 1.
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await expect(field('sel-scale-x')).toHaveValue('1.000');
});

test('fine-grained fields have up/down carets that step the value', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.5]);
  const w = page.getByTestId('sel-w');
  const start = Number(await w.inputValue());
  await page.getByTestId('sel-w-up').click();
  await expect.poll(async () => Number(await w.inputValue())).toBeCloseTo(start + 0.1, 3);
  await page.getByTestId('sel-w-down').click({ modifiers: ['Shift'] });
  await expect.poll(async () => Number(await w.inputValue())).toBeCloseTo(start - 0.9, 3);
  // One press is one undo step.
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Number(await w.inputValue())).toBeCloseTo(start + 0.1, 3);
  // Whole-number fields step too.
  const speed = page.getByTestId('layer-speed');
  const before = Number(await speed.inputValue());
  await page.getByTestId('layer-speed-up').click();
  await expect.poll(async () => Number(await speed.inputValue())).toBe(before + 10);
});

test('power has a preset dropdown and still takes typed values', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.5]);
  const power = page.getByTestId('layer-power');
  await page.getByTestId('layer-power-presets').click();
  await page.getByRole('menuitem', { name: '30%' }).click();
  await expect(power).toHaveValue('30');
  await power.fill('37');
  await power.press('Enter');
  await expect(power).toHaveValue('37');
  await expect(page.getByTestId('layer-row')).toContainText('37%');
});

test('layers hold objects: + adds a layer, rows list objects, delete asks where they go', async ({
  page,
}) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.2, 0.2], [0.3, 0.3]);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.5, 0.5], [0.6, 0.6]);
  const rows = page.getByTestId('layer-row');
  const objects = page.getByTestId('object-row');
  await expect(rows).toHaveCount(1);
  await expect(objects).toHaveCount(2);

  // + adds an empty layer; the selected ellipse moves there with the row's button.
  await page.getByTestId('new-layer').click();
  await page.getByRole('menuitem', { name: 'Fill layer' }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('Drag objects here');
  await objects.last().click();
  await rows.nth(1).hover();
  await rows
    .nth(1)
    .getByRole('button', { name: /Move selection to/ })
    .click();
  await expect(rows.nth(1).getByTestId('object-row')).toHaveCount(1);
  await expect(rows.first().getByTestId('object-row')).toHaveCount(1);

  // Dragging an object row onto another layer moves it; undo brings it back.
  await rows.first().getByTestId('object-row').dragTo(rows.nth(1));
  await expect(rows.nth(1).getByTestId('object-row')).toHaveCount(2);
  await expect(rows.first()).toContainText('Drag objects here');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(rows.first().getByTestId('object-row')).toHaveCount(1);

  // Clicking a layer selects what is on it; an object row selects that object.
  await rows.first().click();
  await expect(page.getByTestId('status-bar')).toContainText('1 selected');
  await rows.nth(1).getByTestId('object-row').click();
  await expect(page.getByTestId('status-bar')).toContainText('1 selected');

  // Deleting the last object on a layer keeps the layer.
  await page.keyboard.press('Delete');
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');

  // Deleting a layer with objects asks where they go.
  await rows.first().hover();
  await rows
    .first()
    .getByRole('button', { name: /^Delete/ })
    .click();
  const dialog = page.getByTestId('delete-layer-dialog');
  await expect(dialog).toContainText('Move its 1 object to');
  await expect(dialog.getByTestId('delete-layer-destination')).toHaveCount(1);
  await dialog.getByTestId('delete-layer-confirm').click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await expect(rows.first().getByTestId('object-row')).toHaveCount(1);

  // With no layer that fits, the dialog says the objects go too.
  await rows.first().hover();
  await rows
    .first()
    .getByRole('button', { name: /^Delete/ })
    .click();
  await expect(dialog).toContainText('will be deleted');
  await dialog.getByTestId('delete-layer-confirm').click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
});

test('the Image tool sits with the other tools and takes SVG and images', async ({ page }) => {
  await newProject(page);
  const rail = page.getByRole('navigation', { name: 'Tools' });
  const tool = rail.getByTestId('tool-image');
  await expect(tool).toBeVisible();
  // A horizontal toolbar above the canvas, with Image between Text and Measure.
  const text = (await rail.getByTestId('tool-text').boundingBox())!;
  const measure = (await rail.getByTestId('tool-measure').boundingBox())!;
  const image = (await tool.boundingBox())!;
  const canvas = (await page.getByTestId('bed-canvas').boundingBox())!;
  expect(image.y).toBe(text.y);
  expect(image.y).toBe(measure.y);
  expect(image.y + image.height).toBeLessThanOrEqual(canvas.y);
  expect(image.x).toBeGreaterThan(text.x);
  expect(image.x).toBeLessThan(measure.x);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tool.click()]);
  const accept = (await chooser.element().getAttribute('accept')) ?? '';
  expect(accept).toContain('.svg');
  expect(accept).toContain('.dxf');
  expect(accept).toContain('.png');
  expect(accept).not.toContain('.olaser');
  expect(accept).not.toContain('.gcode');
  await expect(page.getByTestId('empty-hint')).toContainText('drop files here');
});

test('Scan art with phone sits right beside the Image upload', async ({ page }) => {
  await newProject(page);
  const rail = page.getByRole('navigation', { name: 'Tools' });
  const image = (await rail.getByTestId('tool-image').boundingBox())!;
  const phone = (await rail.getByTestId('phone-scan').boundingBox())!;
  const exportBtn = (await rail.getByTestId('export-gcode').boundingBox())!;
  expect(phone.y).toBe(image.y);
  // Next to Image, with no other tool in between, and ahead of Export.
  expect(phone.x).toBeGreaterThan(image.x);
  expect(phone.x - (image.x + image.width)).toBeLessThan(image.width / 2);
  expect(phone.x).toBeLessThan(exportBtn.x);
});

test('Open takes projects and G-code only', async ({ page }) => {
  await newProject(page);
  const chooser = await chooserFromKeys(page, 'ControlOrMeta+o');
  const accept = (await chooser.element().getAttribute('accept')) ?? '';
  expect(accept).toContain('.olaser');
  expect(accept).toContain('.gcode');
  expect(accept).not.toContain('.svg');
  expect(accept).not.toContain('.png');
});

test('the anchor button opens a grid of large targets', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);
  const trigger = page.getByTestId('anchor-trigger').first();
  await trigger.click();
  const cells = page.getByRole('radiogroup', { name: 'Anchor' }).getByRole('radio');
  await expect(cells).toHaveCount(9);
  const box = (await cells.first().boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  await page.getByRole('radio', { name: 'Anchor: bottom right' }).click();
  await expect(cells).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-label', 'Anchor: bottom right');

  await trigger.click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: 'Anchor: center' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-label', 'Anchor: center');
});

test('outlines several objects as one cut line', async ({ page }) => {
  await newProject(page);
  await expect(page.getByTestId('tool-outline')).toBeDisabled();
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.52, 0.56]);
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.545, 0.455], [0.58, 0.505]);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('o');
  const menu = page.getByTestId('outline-menu');
  await expect(menu).toContainText('2 objects');
  await menu.getByTestId('outline-offset').fill('10');
  await menu.getByTestId('outline-offset').press('Enter');
  await menu.getByTestId('outline-apply').click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('status-bar')).toContainText('3 objects');
  await expect(page.getByTestId('status-bar')).toContainText('1 selected');
  await expect(page.getByTestId('layer-row').filter({ hasText: 'Outline' })).toHaveCount(1);
});

test('imported art keeps its proportions by default; drawn shapes stretch', async ({ page }) => {
  await newProject(page);
  const lock = page.getByRole('button', { name: /Keep aspect ratio/ });
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.5, 0.5]);
  await expect(lock).toHaveAttribute('aria-pressed', 'false');

  await importFile(page, 'coaster.svg');
  await page.getByTestId('vector-import-confirm').click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  const w = page.getByTestId('sel-w');
  const h = page.getByTestId('sel-h');
  const ratio = Number(await w.inputValue()) / Number(await h.inputValue());
  await w.fill('45');
  await w.press('Enter');
  await expect
    .poll(async () => Number(await w.inputValue()) / Number(await h.inputValue()))
    .toBeCloseTo(ratio, 2);

  // Unlinking sticks for this selection.
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
});

test('outlines a photo clipped to an ellipse, and its depth map, by their shape, not their frame', async ({
  page,
}) => {
  await newProject(page);
  await importFile(page, 'portrait.png');
  await expect(page.getByTestId('image-inspector')).toBeVisible();
  const field = (id: string) => page.getByTestId(id);
  const value = async (id: string) => Number(await field(id).inputValue());
  await expect.poll(() => value('sel-w')).toBeGreaterThan(0);
  const frame = {
    x: await value('sel-x'),
    y: await value('sel-y'),
    w: await value('sel-w'),
    h: await value('sel-h'),
  };

  // An ellipse filling the photo's frame.
  await page.getByTestId('tool-ellipse').click();
  await dragOnCanvas(page, [0.1, 0.1], [0.2, 0.2]);
  for (const [id, v] of [
    ['sel-w', frame.w],
    ['sel-h', frame.h],
    ['sel-x', frame.x],
    ['sel-y', frame.y],
  ] as const) {
    await expect(async () => {
      await field(id).fill(String(v));
      await field(id).press('Enter');
      expect(await value(id)).toBeCloseTo(v, 2);
    }).toPass({ timeout: 10_000 });
  }
  await page.getByTestId('tool-select').click();
  // Select all keeps the stacking order, so the photo comes first and Intersect clips it.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+Shift+i');
  await expect(page.getByTestId('status-bar')).toContainText('1 object', { timeout: 15_000 });
  await expect(page.getByTestId('image-inspector')).toBeVisible();

  /**
   * Outlines the selection right on its edge, then reads the outline in the node editor: its node
   * count, and how far it strays from an ellipse in its own bounds (x² + y² with both scaled to
   * ±1 over the outline's width and height: 1 all round for an ellipse, up to 2 for a box).
   */
  async function outline(): Promise<{ nodes: number; roundness: { min: number; max: number } }> {
    await page.keyboard.press('o');
    const menu = page.getByTestId('outline-menu');
    await menu.getByTestId('outline-offset').fill('0');
    await menu.getByTestId('outline-offset').press('Enter');
    await menu.getByTestId('outline-apply').click();
    await expect(menu).toBeHidden();
    await page.keyboard.press('n');
    await expect(page.getByTestId('path-node').first()).toBeVisible();
    const nodes = await page.getByTestId('path-node').count();
    const roundness = await page.getByTestId('path-segment').evaluateAll((segments) => {
      const points: { x: number; y: number }[] = [];
      for (const segment of segments as SVGPathElement[]) {
        const length = segment.getTotalLength();
        for (let i = 0; i <= 8; i++) points.push(segment.getPointAtLength((length * i) / 8));
      }
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const r = points.map((p) => {
        const x = (2 * (p.x - left)) / (right - left) - 1;
        const y = (2 * (p.y - top)) / (bottom - top) - 1;
        return x * x + y * y;
      });
      return { min: Math.min(...r), max: Math.max(...r) };
    });
    await page.keyboard.press('v');
    return { nodes, roundness };
  }

  // A frame would be a four-node rectangle; the ellipse takes many, and is round all the way.
  const clipped = await outline();
  expect(clipped.nodes).toBeGreaterThan(12);
  expect(clipped.roundness.min).toBeGreaterThan(0.9);
  expect(clipped.roundness.max).toBeLessThan(1.1);

  // The depth map of the clipped photo keeps its shape, and is outlined by it too.
  await page.getByTestId('view-depth').click();
  await expect(page.getByTestId('depth-apply')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('depth-apply').click();
  await expect(page.getByTestId('view-design')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('image-inspector')).toContainText('depth');
  // Light grays blurred past the edge used to burn, making the outline a rounded box.
  const map = await outline();
  expect(map.nodes).toBeGreaterThan(12);
  expect(map.roundness.min).toBeGreaterThan(0.9);
  expect(map.roundness.max).toBeLessThan(1.1);
});
