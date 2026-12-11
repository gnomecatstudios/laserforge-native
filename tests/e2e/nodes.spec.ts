import { expect, test, type Page } from '@playwright/test';
import { newProject, prepare, dragOnCanvas, importFile } from './helpers';
test.beforeEach(async ({ page }) => prepare(page));
test('draws a closed path, moves a node, undoes and unites shapes', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  const at = (x: number, y: number) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await at(0.4, 0.4);
  await at(0.6, 0.4);
  await at(0.5, 0.6);
  await at(0.4, 0.4);
  await expect(page.getByTestId('path-node')).toHaveCount(3);
  const node = page.getByTestId('path-node').first();
  const before = await node.getAttribute('style');
  const n = (await node.boundingBox())!;
  await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2);
  await page.mouse.down();
  await page.mouse.move(n.x + 30, n.y + 25);
  await page.mouse.up();
  await expect(node).not.toHaveAttribute('style', before!);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(node).toHaveAttribute('style', before!);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.65, 0.65]);
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByTestId('tool-unite').click();
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await expect(page.getByTestId('path-node').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
});
test('finishes open paths and cancels unfinished drawing', async ({ page }) => {
  await newProject(page);
  await page.keyboard.press('b');
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.click(box.x + 200, box.y + 200);
  await page.mouse.click(box.x + 300, box.y + 250);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('path-node')).toHaveCount(2);
  await page.keyboard.press('b');
  await page.mouse.click(box.x + 250, box.y + 300);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

test('double-clicking a vector opens its nodes', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await expect(page.getByTestId('tool-node')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('path-node')).toHaveCount(4);
});

test('clicking a selected path inserts a movable node and supports undo', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  await page.getByTestId('tool-node').click();
  await expect(page.getByTestId('path-node')).toHaveCount(4);
  const first = (await page.getByTestId('path-node').nth(0).boundingBox())!;
  const second = (await page.getByTestId('path-node').nth(1).boundingBox())!;
  await page.mouse.click(
    (first.x + second.x) / 2 + first.width / 2,
    (first.y + second.y) / 2 + first.height / 2,
  );
  await expect(page.getByTestId('path-node')).toHaveCount(5);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(4);
});

test('selecting a node and pressing Delete removes only that node', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  await page.getByTestId('tool-node').click();
  await expect(page.getByTestId('path-node')).toHaveCount(4);
  await page.getByTestId('path-node').nth(1).click();
  await expect(page.getByTestId('path-node').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('path-node')).toHaveCount(3);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page
    .getByTestId('path-node')
    .first()
    .click({ modifiers: ['Alt'] });
  await expect(page.getByTestId('path-node')).toHaveCount(2);
  // A path cannot keep a single node: removing one of its last two removes the path, and with
  // it the object that has no other path.
  await page
    .getByTestId('path-node')
    .first()
    .click({ modifiers: ['Alt'] });
  await expect(page.getByTestId('path-node')).toHaveCount(0);
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

test('Delete in the node tool with no nodes picked never removes the object', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.4, 0.4], [0.6, 0.6]);
  await page.getByTestId('tool-node').click();
  await page.getByTestId('path-node').nth(1).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('path-node')).toHaveCount(3);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page.getByTestId('path-node').nth(1).click();
  await page.keyboard.press('v');
  await page.getByTestId('tool-node').click();
  await expect(page.getByTestId('path-node').nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('path-node')).toHaveCount(3);
});

/** A closed seven-node path; finishing it leaves the node tool open on it. */
async function sevenNodes(page: Page) {
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  for (const [x, y] of [
    [0.3, 0.3],
    [0.4, 0.3],
    [0.5, 0.3],
    [0.5, 0.4],
    [0.5, 0.5],
    [0.4, 0.5],
    [0.3, 0.5],
    [0.3, 0.3],
  ])
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(page.getByTestId('path-node')).toHaveCount(7);
  return box;
}

const picked = (page: Page) => page.locator('[data-testid="path-node"][aria-pressed="true"]');

test('dragging a box picks several nodes and Delete removes them in one undo step', async ({ page }) => {
  const box = await sevenNodes(page);
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  // A box around the top row of three nodes, started on empty bed.
  await page.mouse.move(...at(0.25, 0.25));
  await page.mouse.down();
  await page.mouse.move(...at(0.4, 0.3), { steps: 4 });
  await page.mouse.move(...at(0.55, 0.35), { steps: 4 });
  await page.mouse.up();
  await expect(picked(page)).toHaveCount(3);
  // The path stays selected while its nodes are picked.
  await expect(page.getByTestId('status-bar')).toContainText('1 selected');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('path-node')).toHaveCount(4);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(7);
});

test('Shift+click adds and removes picked nodes; a click on empty bed deselects', async ({ page }) => {
  const box = await sevenNodes(page);
  const nodes = page.getByTestId('path-node');
  await nodes.nth(1).click();
  await nodes.nth(3).click({ modifiers: ['Shift'] });
  await nodes.nth(5).click({ modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(3);
  await nodes.nth(5).click({ modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(nodes).toHaveCount(5);
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.8);
  await expect(page.getByTestId('status-bar')).not.toContainText('selected');
});

/** A square with a small four-node speck inside it, as one object, open in the node tool. */
async function squareWithSpeck(page: Page) {
  await newProject(page);
  await importFile(page, 'speck.svg');
  await page.getByTestId('vector-import-confirm').click();
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('n');
  const nodes = page.getByTestId('path-node');
  await expect(nodes).toHaveCount(8);
  const centres = await Promise.all(
    (await nodes.all()).map(async (node) => {
      const b = (await node.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }),
  );
  return { nodes, centres };
}

async function dragBox(page: Page, points: { x: number; y: number }[], margin: number) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  await page.mouse.move(Math.min(...xs) - margin, Math.min(...ys) - margin);
  await page.mouse.down();
  await page.mouse.move(Math.max(...xs) + margin, Math.max(...ys) + margin, { steps: 6 });
  await page.mouse.up();
}

test('box-picking every node of a small inner path and pressing Delete removes it', async ({ page }) => {
  const { nodes, centres } = await squareWithSpeck(page);
  // The speck is the inner path: its four nodes sit inside the square's corners.
  await dragBox(page, centres.slice(4), 10);
  await expect(picked(page)).toHaveCount(4);
  await page.keyboard.press('Delete');
  await expect(nodes).toHaveCount(4);
  await expect(picked(page)).toHaveCount(0);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(nodes).toHaveCount(8);
});

test('box-picking every node of a shape and pressing Delete removes the shape', async ({ page }) => {
  const { nodes, centres } = await squareWithSpeck(page);
  await dragBox(page, centres, 20);
  await expect(picked(page)).toHaveCount(8);
  await page.keyboard.press('Delete');
  await expect(nodes).toHaveCount(0);
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});

/** The centre of every path node on screen, in document order. */
async function nodeCentres(page: Page) {
  return Promise.all(
    (await page.getByTestId('path-node').all()).map(async (node) => {
      const b = (await node.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }),
  );
}

async function dragFrom(page: Page, from: { x: number; y: number }, dx: number, dy: number, shift = false) {
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
}

/** Each node moved by (dx, dy) if its index is in `moved`, else stayed put, to within a pixel. */
function expectMoved(
  before: { x: number; y: number }[],
  after: { x: number; y: number }[],
  moved: number[],
  dx: number,
  dy: number,
) {
  expect(after).toHaveLength(before.length);
  before.forEach((b, i) => {
    const [ex, ey] = moved.includes(i) ? [b.x + dx, b.y + dy] : [b.x, b.y];
    expect(Math.abs(after[i].x - ex), `node ${i} x`).toBeLessThan(1);
    expect(Math.abs(after[i].y - ey), `node ${i} y`).toBeLessThan(1);
  });
}

test('dragging one of several Shift+clicked nodes moves them together, in one undo step', async ({
  page,
}) => {
  await sevenNodes(page);
  const nodes = page.getByTestId('path-node');
  await nodes.nth(1).click();
  await nodes.nth(2).click({ modifiers: ['Shift'] });
  await nodes.nth(3).click({ modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(3);
  const before = await nodeCentres(page);
  await dragFrom(page, before[2], 40, -30);
  await expect.poll(async () => (await nodeCentres(page))[2].x).toBeGreaterThan(before[2].x + 30);
  expectMoved(before, await nodeCentres(page), [1, 2, 3], 40, -30);
  // The picks survive the move, ready for another.
  await expect(picked(page)).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await nodeCentres(page))[2].x).toBeLessThan(before[2].x + 1);
  expectMoved(before, await nodeCentres(page), [], 0, 0);
});

test('Shift+drag moves the picked nodes; Shift+click without a drag still picks and unpicks', async ({
  page,
}) => {
  await sevenNodes(page);
  const nodes = page.getByTestId('path-node');
  await nodes.nth(4).click();
  const before = await nodeCentres(page);
  // Shift+drag on a node not yet picked adds it and moves both.
  await dragFrom(page, before[5], -25, 35, true);
  await expect(picked(page)).toHaveCount(2);
  await expect.poll(async () => (await nodeCentres(page))[5].y).toBeGreaterThan(before[5].y + 25);
  expectMoved(before, await nodeCentres(page), [4, 5], -25, 35);
  // Shift+drag on a node already picked moves the group again and keeps it picked.
  const middle = await nodeCentres(page);
  await dragFrom(page, middle[4], 20, 0, true);
  await expect.poll(async () => (await nodeCentres(page))[4].x).toBeGreaterThan(middle[4].x + 10);
  expectMoved(middle, await nodeCentres(page), [4, 5], 20, 0);
  await expect(picked(page)).toHaveCount(2);
  // A plain Shift+click on a picked node takes it out of the picks without moving anything.
  const settled = await nodeCentres(page);
  await nodes.nth(4).click({ modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(1);
  expectMoved(settled, await nodeCentres(page), [], 0, 0);
});

test('box-picked nodes on two shapes move together', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.3, 0.3], [0.45, 0.45]);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.5, 0.3], [0.65, 0.45]);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('n');
  await expect(page.getByTestId('path-node')).toHaveCount(8);
  const before = await nodeCentres(page);
  // A box around the right-hand nodes of the left rectangle and the left-hand nodes of the right one.
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  const inner = before
    .map((p, i) => ({ ...p, i }))
    .filter((p) => p.x > box.x + box.width * 0.4 && p.x < box.x + box.width * 0.55);
  expect(inner).toHaveLength(4);
  await dragBox(page, inner, 10);
  await expect(picked(page)).toHaveCount(4);
  await dragFrom(page, inner[0], 0, 50);
  await expect.poll(async () => (await nodeCentres(page))[inner[0].i].y).toBeGreaterThan(inner[0].y + 40);
  expectMoved(
    before,
    await nodeCentres(page),
    inner.map((p) => p.i),
    0,
    50,
  );
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await nodeCentres(page))[inner[0].i].y).toBeLessThan(inner[0].y + 1);
  await expect(page.getByTestId('status-bar')).toContainText('2 objects');
});

test('a click on a node picks it without moving it', async ({ page }) => {
  await sevenNodes(page);
  const before = await nodeCentres(page);
  // A press that wanders less than the drag threshold is a click.
  await page.mouse.move(before[3].x, before[3].y);
  await page.mouse.down();
  await page.mouse.move(before[3].x + 2, before[3].y + 1);
  await page.mouse.up();
  await expect(picked(page)).toHaveCount(1);
  expectMoved(before, await nodeCentres(page), [], 0, 0);
});

/**
 * A closed outline round a leg that hangs from the top edge and stops short of the floor, drawn
 * with the pen in a 10 × 10 grid: the leg's left foot is at (4, 3), the floor node below it at
 * (4, 0). Returns where each grid point is on screen.
 */
async function leggedOutline(page: Page) {
  await newProject(page);
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('bed-canvas').boundingBox())!;
  const at = (x: number, y: number) => ({
    x: box.x + box.width * (0.3 + x * 0.03),
    y: box.y + box.height * (0.25 + (10 - y) * 0.04),
  });
  for (const [x, y] of [
    [0, 0],
    [4, 0],
    [10, 0],
    [10, 10],
    [6, 10],
    [6, 3],
    [4, 3],
    [4, 10],
    [0, 10],
    [0, 0],
  ]) {
    const p = at(x, y);
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.getByTestId('path-node')).toHaveCount(9);
  return at;
}

async function shiftClick(page: Page, point: { x: number; y: number }) {
  await page.keyboard.down('Shift');
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up('Shift');
}

/** How many path nodes sit within a few pixels of a screen point. */
async function nodesNear(page: Page, point: { x: number; y: number }) {
  return (await nodeCentres(page)).filter((c) => Math.hypot(c.x - point.x, c.y - point.y) < 3).length;
}

test('J joins a leg to the floor of the same outline, in one undo step', async ({ page }) => {
  const at = await leggedOutline(page);
  const foot = at(4, 3);
  const floor = at(4, 0);
  // One node picked: J says how to pick a second instead of doing anything.
  await page.mouse.click(foot.x, foot.y);
  await page.keyboard.press('j');
  await expect(page.getByText('Pick two nodes to join')).toBeVisible();
  await expect(page.getByTestId('path-node')).toHaveCount(9);

  await shiftClick(page, floor);
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('j');
  // The outline splits into two closed outlines along the new line, each with its own copy of
  // the foot and the floor node, and both copies of each stay picked.
  await expect(page.getByTestId('path-node')).toHaveCount(11);
  await expect(picked(page)).toHaveCount(4);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
  expect(await nodesNear(page, foot)).toBe(2);
  expect(await nodesNear(page, floor)).toBe(2);

  // Dragging the join moves every copy, so the outlines stay joined.
  await dragFrom(page, foot, 0, 20);
  expect(await nodesNear(page, { x: foot.x, y: foot.y + 20 })).toBe(2);
  expect(await nodesNear(page, foot)).toBe(0);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(11);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('path-node')).toHaveCount(9);
  expect(await nodesNear(page, foot)).toBe(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.getByTestId('path-node')).toHaveCount(11);
});

test('right-clicking a picked node offers Join Nodes', async ({ page }) => {
  const at = await leggedOutline(page);
  const foot = at(4, 3);
  const floor = at(4, 0);
  await page.mouse.click(foot.x, foot.y);
  await shiftClick(page, floor);
  await page.mouse.click(floor.x, floor.y, { button: 'right' });
  const join = page.getByTestId('menu-join-nodes');
  await expect(join).toBeEnabled();
  await join.click();
  await expect(page.getByTestId('path-node')).toHaveCount(11);
  // Neighbours on a straight edge are joined already: nothing changes.
  const corner = at(10, 0);
  const next = at(10, 10);
  await page.mouse.click(corner.x, corner.y);
  await shiftClick(page, next);
  await page.keyboard.press('j');
  await expect(page.getByText('Those nodes are already joined.')).toBeVisible();
  await expect(page.getByTestId('path-node')).toHaveCount(11);
});

test('D marks the line between two picked nodes for the laser to skip, and D again burns it', async ({
  page,
}) => {
  const at = await leggedOutline(page);
  const segments = page.getByTestId('path-segment');
  const skipped = page.locator('[data-testid="path-segment"][data-skip]');
  await expect(segments).toHaveCount(9);
  const floor = at(4, 0);
  const corner = at(10, 0);
  // One node picked: D says how to pick a second instead of doing anything.
  await page.mouse.click(floor.x, floor.y);
  await page.keyboard.press('d');
  await expect(page.getByText('Pick two nodes to skip the line between them')).toBeVisible();
  await expect(skipped).toHaveCount(0);

  // The floor between the two nodes is skipped: it stays in the design, nodes and all.
  await shiftClick(page, corner);
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('d');
  await expect(skipped).toHaveCount(1);
  await expect(segments).toHaveCount(9);
  await expect(page.getByTestId('path-node')).toHaveCount(9);
  await expect(picked(page)).toHaveCount(2);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');

  // The nodes stay picked, so the menu offers to burn it again.
  await page.mouse.click(corner.x, corner.y, { button: 'right' });
  const item = page.getByTestId('menu-skip-segment');
  await expect(item).toContainText('Burn Segment');
  await item.click();
  await expect(skipped).toHaveCount(0);

  // Right-click › Skip Segment along the top, then undo and redo it.
  const top = at(10, 10);
  const leg = at(6, 10);
  await page.mouse.click(top.x, top.y);
  await shiftClick(page, leg);
  await page.mouse.click(leg.x, leg.y, { button: 'right' });
  await expect(item).toContainText('Skip Segment');
  await item.click();
  await expect(skipped).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(skipped).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(skipped).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(skipped).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(skipped).toHaveCount(1);
  await expect(segments).toHaveCount(9);
});

test('Shift+D inverts what the laser skips, between picked nodes or of the whole shape', async ({ page }) => {
  const at = await leggedOutline(page);
  const segments = page.getByTestId('path-segment');
  const skipped = page.locator('[data-testid="path-segment"][data-skip]');
  const floor = at(4, 0);
  const corner = at(10, 0);
  const top = at(10, 10);

  // Between picked nodes: the floor is skipped, then burns again, and the nodes stay picked.
  await page.mouse.click(floor.x, floor.y);
  await shiftClick(page, corner);
  await page.keyboard.press('Shift+D');
  await expect(skipped).toHaveCount(1);
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('Shift+D');
  await expect(skipped).toHaveCount(0);

  // A stretch with a skipped and a burned line flips each one.
  await page.keyboard.press('d');
  await expect(skipped).toHaveCount(1);
  await shiftClick(page, top);
  await expect(picked(page)).toHaveCount(3);
  await page.mouse.click(top.x, top.y, { button: 'right' });
  const item = page.getByTestId('menu-invert-skip');
  await expect(item).toContainText('Invert Skip');
  await item.click();
  await expect(skipped).toHaveCount(1);
  await expect(page.locator('[data-testid="path-segment"][data-skip]').first()).toHaveAttribute(
    'aria-label',
    /segment 3 \(the laser skips it\)/,
  );

  // The whole shape from the Select tool: the one line that burned is skipped, the rest burn.
  await page.keyboard.press('v');
  const side = at(0, 5);
  await page.mouse.click(side.x, side.y, { button: 'right' });
  await expect(item).toBeEnabled();
  await item.click();
  // An open menu keeps plain keys for itself, so wait for it to close before pressing N.
  await expect(item).toBeHidden();
  await page.keyboard.press('n');
  await expect(segments).toHaveCount(9);
  await expect(skipped).toHaveCount(8);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(skipped).toHaveCount(1);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');
});
