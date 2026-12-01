/**
 * Paths drawn node by node with the pen, as when tracing a reference image by hand. A click
 * places a corner; a drag pulls a smooth node's handle out in the direction the line continues,
 * with the incoming handle mirrored. Pure, so the geometry is tested without a canvas.
 */
import type { PathData, Segment, Vec2 } from 'libopenlaser/geometry';

/** A node placed with the pen, in bed mm. */
export interface PenNode {
  point: Vec2;
  /** Outgoing Bézier handle; the incoming one mirrors it. Unset on a corner. */
  out?: Vec2;
}

/** A drag shorter than this (screen px) is a click: the node stays a corner. */
export const HANDLE_MIN_PX = 3;

/** The handle on the side the line arrives from: the outgoing one mirrored through the node. */
export function incoming(node: PenNode): Vec2 | undefined {
  return node.out && { x: 2 * node.point.x - node.out.x, y: 2 * node.point.y - node.out.y };
}

/** The node with its handle pulled to `handle`, or made a corner when `handle` is null. */
export function withHandle(node: PenNode, handle: Vec2 | null): PenNode {
  return handle ? { point: node.point, out: { ...handle } } : { point: node.point };
}

function segment(from: PenNode, to: PenNode): Segment {
  const c2 = incoming(to);
  const end = { ...to.point };
  if (!from.out && !c2) return { type: 'L', to: end };
  return { type: 'C', c1: { ...(from.out ?? from.point) }, c2: c2 ?? { ...to.point }, to: end };
}

/** Three nodes make a closed shape; two do when a curve bends between them. */
export function canClose(nodes: readonly PenNode[]): boolean {
  return nodes.length >= 3 || (nodes.length === 2 && nodes.some((n) => n.out));
}

/**
 * The drawn path, or null when there are too few nodes for it. Straight closes stay implicit; a
 * curved close gets an explicit segment back to the start, which the node editor keeps closed.
 */
export function penPath(nodes: readonly PenNode[], closed: boolean): PathData | null {
  if (closed ? !canClose(nodes) : nodes.length < 2) return null;
  const segments = nodes.slice(1).map((node, i) => segment(nodes[i], node));
  if (closed) {
    const closing = segment(nodes[nodes.length - 1], nodes[0]);
    if (closing.type === 'C') segments.push(closing);
  }
  return { start: { ...nodes[0].point }, segments, closed };
}

/**
 * SVG path data for the overlay: the nodes so far, then a rubber band to the cursor that
 * leaves the last node along its handle, as the next segment will.
 */
export function penPreviewD(
  nodes: readonly PenNode[],
  cursor: Vec2 | null,
  toScreen: (p: Vec2) => Vec2,
): string {
  if (!nodes.length) return '';
  const s = (p: Vec2) => {
    const q = toScreen(p);
    return `${q.x} ${q.y}`;
  };
  let d = `M ${s(nodes[0].point)}`;
  const curve = (from: PenNode, to: PenNode) => {
    const seg = segment(from, to);
    d += seg.type === 'L' ? ` L ${s(seg.to)}` : ` C ${s(seg.c1)} ${s(seg.c2)} ${s(seg.to)}`;
  };
  for (let i = 1; i < nodes.length; i++) curve(nodes[i - 1], nodes[i]);
  if (cursor) curve(nodes[nodes.length - 1], { point: cursor });
  return d;
}
