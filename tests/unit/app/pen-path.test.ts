import { describe, expect, it } from 'vitest';
import { cursorFor } from '$app/canvas/tools';
import { pathNodes } from '$app/canvas/node-edit';
import { canClose, incoming, penPath, penPreviewD, withHandle, type PenNode } from '$app/canvas/pen-path';

const corner = (x: number, y: number): PenNode => ({ point: { x, y } });
const smooth = (x: number, y: number, hx: number, hy: number): PenNode => ({
  point: { x, y },
  out: { x: hx, y: hy },
});

describe('pen paths for tracing by hand', () => {
  it('joins clicked corners with straight lines, as before', () => {
    const path = penPath([corner(0, 0), corner(10, 0), corner(10, 10)], false)!;
    expect(path).toEqual({
      start: { x: 0, y: 0 },
      closed: false,
      segments: [
        { type: 'L', to: { x: 10, y: 0 } },
        { type: 'L', to: { x: 10, y: 10 } },
      ],
    });
    // A straight close stays implicit, as the pen always made it.
    expect(penPath([corner(0, 0), corner(10, 0), corner(10, 10)], true)!.segments).toHaveLength(2);
  });

  it('mirrors a dragged handle into the incoming side', () => {
    expect(incoming(smooth(10, 10, 15, 12))).toEqual({ x: 5, y: 8 });
    expect(incoming(corner(1, 1))).toBeUndefined();
  });

  it('bends segments around dragged nodes with mirrored handles', () => {
    const path = penPath([corner(0, 0), smooth(10, 10, 15, 10), corner(20, 0)], false)!;
    expect(path.segments).toEqual([
      { type: 'C', c1: { x: 0, y: 0 }, c2: { x: 5, y: 10 }, to: { x: 10, y: 10 } },
      { type: 'C', c1: { x: 15, y: 10 }, c2: { x: 20, y: 0 }, to: { x: 20, y: 0 } },
    ]);
  });

  it('closes a curve with an explicit segment ending on the start', () => {
    const nodes = [smooth(0, 0, 0, -5), smooth(10, 0, 10, 5)];
    expect(canClose(nodes)).toBe(true);
    const path = penPath(nodes, true)!;
    expect(path.closed).toBe(true);
    const closing = path.segments.at(-1)!;
    expect(closing).toEqual({ type: 'C', c1: { x: 10, y: 5 }, c2: { x: 0, y: 5 }, to: { x: 0, y: 0 } });
    // The node editor sees the closing endpoint as the start: two nodes, not three.
    expect(pathNodes([path]).filter((n) => !n.control)).toHaveLength(2);
  });

  it('needs three corners, or two with a curve, to close', () => {
    expect(canClose([corner(0, 0), corner(1, 0)])).toBe(false);
    expect(penPath([corner(0, 0), corner(1, 0)], true)).toBeNull();
    expect(penPath([corner(0, 0)], false)).toBeNull();
    expect(canClose([corner(0, 0), corner(1, 0), corner(1, 1)])).toBe(true);
  });

  it('turns a node back into a corner when its handle is cleared', () => {
    const node = smooth(1, 2, 3, 4);
    expect(withHandle(node, null)).toEqual({ point: { x: 1, y: 2 } });
    expect(withHandle(corner(1, 2), { x: 5, y: 6 })).toEqual(smooth(1, 2, 5, 6));
  });

  it('copies points, so later edits to a node never reach a finished path', () => {
    const nodes = [corner(0, 0), smooth(10, 0, 12, 0)];
    const path = penPath(nodes, false)!;
    nodes[1].point.x = 99;
    nodes[1].out!.x = 99;
    expect(path.segments[0]).toMatchObject({ to: { x: 10, y: 0 } });
  });

  it('previews the nodes and a rubber band leaving along the last handle', () => {
    const id = (p: { x: number; y: number }) => p;
    expect(penPreviewD([], { x: 1, y: 1 }, id)).toBe('');
    expect(penPreviewD([corner(0, 0), corner(10, 0)], { x: 10, y: 10 }, id)).toBe('M 0 0 L 10 0 L 10 10');
    expect(penPreviewD([smooth(0, 0, 5, 0)], { x: 10, y: 10 }, id)).toBe('M 0 0 C 5 0 10 10 10 10');
    expect(penPreviewD([corner(0, 0), corner(10, 0)], null, id)).toBe('M 0 0 L 10 0');
  });

  it('shows a crosshair, so nodes go where they are aimed', () => {
    expect(cursorFor({ drag: null, panning: false, tool: 'pen', handle: null })).toBe('crosshair');
  });
});
