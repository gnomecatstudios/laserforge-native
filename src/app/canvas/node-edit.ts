import {
  apply,
  applyLinear,
  cubicPoint,
  IDENTITY,
  invert,
  simplifyPath,
  type Mat2D,
  type PathData,
  type Vec2,
} from 'libopenlaser/geometry';

export interface NodeRef {
  path: number;
  index: number;
  control?: 'c1' | 'c2';
}

export function pathNodes(paths: PathData[]): (NodeRef & { point: Vec2 })[] {
  return paths.flatMap((p, path) => {
    const nodes: (NodeRef & { point: Vec2 })[] = [{ path, index: -1, point: p.start }];
    p.segments.forEach((s, index) => {
      const closing =
        p.closed && index === p.segments.length - 1 && s.to.x === p.start.x && s.to.y === p.start.y;
      if (!closing) nodes.push({ path, index, point: s.to });
      if (s.type === 'C') {
        nodes.push({ path, index, control: 'c1', point: s.c1 }, { path, index, control: 'c2', point: s.c2 });
      }
    });
    return nodes;
  });
}

/** Move an anchor with its adjacent handles; preserve explicit closing endpoints. */
export function moveNode(paths: PathData[], node: NodeRef, to: Vec2): PathData[] {
  return paths.map((original, i) => {
    if (i !== node.path) return original;
    const p = { ...original, segments: original.segments.map((segment) => ({ ...segment })) };
    const s = p.segments[node.index];
    if (node.control) {
      if (s?.type === 'C') s[node.control] = to;
      return p;
    }
    const before = node.index === -1 ? p.start : s.to;
    const delta = { x: to.x - before.x, y: to.y - before.y };
    const shift = (v: Vec2) => ({ x: v.x + delta.x, y: v.y + delta.y });
    const last = p.segments.at(-1);
    const closes = p.closed && last?.to.x === p.start.x && last?.to.y === p.start.y;
    if (node.index === -1) {
      if (closes && last) {
        last.to = to;
        if (last.type === 'C') last.c2 = shift(last.c2);
      }
      p.start = to;
    } else {
      s.to = to;
      if (s.type === 'C') s.c2 = shift(s.c2);
    }
    const next = p.segments[node.index + 1];
    if (next?.type === 'C') next.c1 = shift(next.c1);
    return p;
  });
}

/** Where an anchor sits in its object's own space, or null when there is no such anchor. */
export function anchorPoint(paths: PathData[], node: NodeRef): Vec2 | null {
  const path = paths[node.path];
  if (!path || node.control) return null;
  return node.index === -1 ? path.start : (path.segments[node.index]?.to ?? null);
}

/**
 * Move several anchors of one object by the same `delta`, each with its own curve handles, as a
 * group. Every handle belongs to one anchor, so none moves twice. Handles and unknown nodes are
 * ignored; returns `paths` itself when nothing moves.
 */
export function moveNodes(paths: PathData[], nodes: NodeRef[], delta: Vec2): PathData[] {
  let next = paths;
  for (const node of nodes) {
    // Read each anchor from the paths so far: no earlier move in the group touches it.
    const from = anchorPoint(next, node);
    if (!from) continue;
    next = moveNode(next, node, { x: from.x + delta.x, y: from.y + delta.y });
  }
  return next;
}

/**
 * Moves picked anchors on several objects by one bed-space `delta` (millimetres), so they keep
 * their places relative to each other on screen even when the objects are rotated or scaled.
 * Returns the new paths of each object that changed.
 */
export function moveGroup(
  targets: { paths: PathData[]; transform: Mat2D; nodes: NodeRef[]; id: string }[],
  delta: Vec2,
): Map<string, PathData[]> {
  const moved = new Map<string, PathData[]>();
  for (const target of targets) {
    const inverse = invert(target.transform);
    if (!inverse) continue;
    const paths = moveNodes(target.paths, target.nodes, applyLinear(inverse, delta));
    if (paths !== target.paths) moved.set(target.id, paths);
  }
  return moved;
}

/** Split a line or cubic exactly; index === segments.length addresses implicit closure. */
export function insertNode(paths: PathData[], pathIndex: number, index: number, t: number): PathData[] {
  const path = paths[pathIndex];
  if (!path || !Number.isFinite(t) || t <= 1e-6 || t >= 1 - 1e-6 || index < 0 || index > path.segments.length)
    return paths;
  const segment = path.segments[index] ?? (path.closed ? { type: 'L' as const, to: path.start } : null);
  if (!segment) return paths;
  const from = index ? path.segments[index - 1].to : path.start;
  const lerp = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  let pieces: PathData['segments'];
  const skip = segment.skip ? { skip: true } : {};
  if (segment.type === 'L') pieces = [{ type: 'L', to: lerp(from, segment.to), ...skip }, segment];
  else {
    const a = lerp(from, segment.c1),
      b = lerp(segment.c1, segment.c2),
      c = lerp(segment.c2, segment.to);
    const d = lerp(a, b),
      e = lerp(b, c),
      point = lerp(d, e);
    pieces = [
      { type: 'C', c1: a, c2: d, to: point, ...skip },
      { type: 'C', c1: e, c2: c, to: segment.to, ...skip },
    ];
  }
  return paths.map((p, i) =>
    i === pathIndex
      ? { ...p, segments: [...p.segments.slice(0, index), ...pieces, ...p.segments.slice(index + 1)] }
      : p,
  );
}

type Segment = PathData['segments'][number];

/**
 * Join two consecutive segments into one, keeping the outer curve handles. The joined segment is
 * skipped only when both were: where one of them burned, it burns.
 */
function joinSegments(from: Vec2, a: Segment, b: Segment): Segment {
  const skip = a.skip && b.skip ? { skip: true } : {};
  if (a.type === 'L' && b.type === 'L') return { type: 'L', to: b.to, ...skip };
  return {
    type: 'C',
    c1: a.type === 'C' ? a.c1 : from,
    c2: b.type === 'C' ? b.c2 : b.to,
    to: b.to,
    ...skip,
  };
}

/** Anchors closer than this (in the object's own units, millimetres) are the same spot. */
const SAME_SPOT = 1e-6;

const sameSpot = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) <= SAME_SPOT;

/** A path as its anchors and the segment leaving each one; a closed path's last segment returns to anchor 0. */
interface Chain {
  anchors: Vec2[];
  segments: Segment[];
  closed: boolean;
}

/** Anchor `k` of the chain is `NodeRef.index` `k - 1`; an implicit closing line becomes a segment. */
function chainOf(path: PathData): Chain {
  const last = path.segments.at(-1);
  const explicitClose = path.closed && last?.to.x === path.start.x && last?.to.y === path.start.y;
  const anchors = [path.start, ...path.segments.map((s) => s.to)];
  const segments = [...path.segments];
  if (explicitClose) anchors.pop();
  else if (path.closed) segments.push({ type: 'L', to: path.start });
  return { anchors, segments, closed: path.closed };
}

/** The segments from anchor `from` forward to anchor `to`, wrapping round a closed chain. */
function run(chain: Chain, from: number, to: number): Segment[] {
  const out: Segment[] = [];
  for (let k = from; k !== to; k = (k + 1) % chain.anchors.length) out.push(chain.segments[k]);
  return out;
}

/** The same segment ending exactly at `to`, its end handle carried along. */
function landOn(segment: Segment, to: Vec2): Segment {
  if (segment.type === 'L') return { ...segment, to };
  const dx = to.x - segment.to.x,
    dy = to.y - segment.to.y;
  return { ...segment, c2: { x: segment.c2.x + dx, y: segment.c2.y + dy }, to };
}

/** The same run of segments walked the other way, from its last anchor back to `start`. */
function reversed(start: Vec2, segments: Segment[]): { start: Vec2; segments: Segment[] } {
  const anchors = [start, ...segments.map((s) => s.to)];
  return {
    start: anchors.at(-1)!,
    segments: segments
      .map((s, k): Segment => {
        const to = anchors[k];
        const skip = s.skip ? { skip: true } : {};
        return s.type === 'L' ? { type: 'L', to, ...skip } : { type: 'C', c1: s.c2, c2: s.c1, to, ...skip };
      })
      .reverse(),
  };
}

/**
 * A closed path along `segments` from `start`, back to `start` by a straight line (the implicit
 * closure), or landing exactly on it when the run already ends there. Null when the loop adds
 * nothing: a run that never leaves `start`, or one straight segment the closing line would only
 * retrace.
 */
function loop(start: Vec2, segments: Segment[]): PathData | null {
  const last = segments.at(-1);
  if (!last) return null;
  if (sameSpot(last.to, start)) {
    if (segments.every((s) => s.type === 'L' && sameSpot(s.to, start))) return null;
    return { start, segments: [...segments.slice(0, -1), landOn(last, start)], closed: true };
  }
  if (segments.length === 1 && last.type === 'L') return null;
  return { start, segments, closed: true };
}

function openPiece(start: Vec2, segments: Segment[]): PathData[] {
  return segments.length ? [{ start, segments, closed: false }] : [];
}

/**
 * Joins anchors `i < j` of one path to each other. The stretch between them closes into a loop:
 * a closed path splits into two closed paths that share the new line, and an open path keeps its
 * parts before `i` and after `j` as open paths either side of the loop. Null when the anchors are
 * already neighbours on a straight segment, so there is nothing to add.
 */
function joinWithin(chain: Chain, i: number, j: number): PathData[] | null {
  const { anchors } = chain;
  const merging = sameSpot(anchors[i], anchors[j]);
  if (chain.closed) {
    const loops = [loop(anchors[i], run(chain, i, j)), loop(anchors[j], run(chain, j, i))];
    const kept = loops.filter((p): p is PathData => p !== null);
    // One side vanished: a straight segment already joins them, unless they merged onto one spot.
    if (!kept.length || (!merging && kept.length < 2)) return null;
    return kept;
  }
  const head = run(chain, 0, i);
  const body = loop(anchors[i], run(chain, i, j));
  const tail = run(chain, j, anchors.length - 1);
  if (!body) {
    // Neighbours on the same spot: drop the step between them and carry straight on.
    const rest = [...head, ...tail];
    return merging && rest.length ? openPiece(anchors[0], rest) : null;
  }
  return [...openPiece(anchors[0], head), body, ...openPiece(anchors[j], tail)];
}

/**
 * Connects two anchors of one object with a straight line, or merges them when they already sit
 * on the same spot. Paths stay closed where they were closed, so fills and kerf offsets still
 * work, and the laser can carry on from one piece into the next where they meet:
 *
 * - Two anchors on one path: the stretch between them closes into a loop. A closed outline splits
 *   into two closed outlines sharing the new line; the two ends of an open path close it.
 * - The ends of two open paths: the paths become one.
 * - The end of an open path and any other anchor: the open path reaches out to it.
 * - Otherwise the new line is a path of its own.
 *
 * Curve handles and unknown nodes are refused. Returns `paths` itself when nothing changes: the
 * anchors are refused, already neighbours on a straight segment, or already meet.
 */
export function joinNodes(paths: PathData[], a: NodeRef, b: NodeRef): PathData[] {
  if (a.control || b.control) return paths;
  const pa = paths[a.path],
    pb = paths[b.path];
  if (!pa || !pb) return paths;
  const ca = chainOf(pa),
    cb = chainOf(pb);
  let i = a.index + 1,
    j = b.index + 1;
  const valid = (c: Chain, k: number) => c.anchors.length >= 2 && k >= 0 && k < c.anchors.length;
  if (!valid(ca, i) || !valid(cb, j)) return paths;

  if (a.path === b.path) {
    if (i === j) return paths;
    const pieces = joinWithin(ca, Math.min(i, j), Math.max(i, j));
    return pieces ? paths.flatMap((p, k) => (k === a.path ? pieces : [p])) : paths;
  }

  const isEnd = (c: Chain, k: number) => !c.closed && (k === 0 || k === c.anchors.length - 1);
  // Lead with an open end when there is one, so `a` is the end that reaches out.
  let [first, second, firstChain, secondChain] = [a.path, b.path, ca, cb];
  if (!isEnd(ca, i) && isEnd(cb, j)) {
    [first, second, firstChain, secondChain] = [b.path, a.path, cb, ca];
    [i, j] = [j, i];
  }
  const target = secondChain.anchors[j];
  const merging = sameSpot(firstChain.anchors[i], target);

  if (!isEnd(firstChain, i)) {
    if (merging) return paths;
    return [...paths, { start: firstChain.anchors[i], segments: [{ type: 'L', to: target }], closed: false }];
  }
  if (!isEnd(secondChain, j)) {
    // The open path reaches out from its joined end, so walk it to finish there.
    const reach = endingAt(firstChain, i);
    const end = reach.segments.at(-1)!;
    if (merging && end.to.x === target.x && end.to.y === target.y) return paths;
    const segments = merging
      ? [...reach.segments.slice(0, -1), landOn(end, target)]
      : [...reach.segments, { type: 'L' as const, to: target }];
    return paths.map((p, k) => (k === first ? { start: reach.start, segments, closed: false } : p));
  }
  // Two open ends: one path. Lead with whichever needs fewer paths walked backwards (the earlier
  // path on a tie), so each keeps the way it was drawn where it can.
  let lead = { chain: firstChain, k: i, index: first };
  let follow = { chain: secondChain, k: j, index: second };
  const flips = (l: typeof lead, f: typeof lead) => Number(l.k === 0) + Number(f.k !== 0);
  const swapped = flips(follow, lead) - flips(lead, follow) || follow.index - lead.index;
  if (swapped < 0) [lead, follow] = [follow, lead];
  const head = endingAt(lead.chain, lead.k);
  const tail = startingAt(follow.chain, follow.k);
  const joined: PathData = {
    start: head.start,
    segments: [
      ...head.segments,
      ...(merging ? [] : [{ type: 'L' as const, to: tail.start }]),
      ...tail.segments,
    ],
    closed: false,
  };
  const keep = Math.min(first, second);
  const drop = Math.max(first, second);
  return paths.flatMap((p, k) => (k === keep ? [joined] : k === drop ? [] : [p]));
}

/** An open chain walked so it finishes at its end anchor `k`. */
function endingAt(chain: Chain, k: number): { start: Vec2; segments: Segment[] } {
  return k === 0
    ? reversed(chain.anchors[0], chain.segments)
    : { start: chain.anchors[0], segments: chain.segments };
}

/** An open chain walked so it begins at its end anchor `k`. */
function startingAt(chain: Chain, k: number): { start: Vec2; segments: Segment[] } {
  return k === 0
    ? { start: chain.anchors[0], segments: chain.segments }
    : reversed(chain.anchors[0], chain.segments);
}

/** Every anchor sitting on one of `spots`, such as the copies of a joined node in each path it joins. */
export function anchorsAt(paths: PathData[], spots: Vec2[]): NodeRef[] {
  return pathNodes(paths)
    .filter((n) => !n.control && spots.some((spot) => sameSpot(spot, n.point)))
    .map(({ path, index }) => ({ path, index }));
}

/** A path's anchors: its start and each segment end, less an explicit closing copy of the start. */
export function anchorCount(path: PathData): number {
  const last = path.segments.at(-1);
  const explicitClose = path.closed && last?.to.x === path.start.x && last?.to.y === path.start.y;
  return path.segments.length + (explicitClose ? 0 : 1);
}

/**
 * Simplifies only the picked anchors, by the rules of Simplify Path (`simplifyPath`): a picked
 * anchor goes when the path stays within `tolerance` millimetres on the bed (through `transform`)
 * of where it ran, and sharp polyline corners and joins between curves stay. Every anchor that is
 * not picked stays exactly where it is, as do the two ends of an open path, so one rough stretch
 * of an outline smooths out and the rest is left alone. With every anchor of a path picked, the
 * path simplifies as Simplify Path would simplify it.
 *
 * A closed path keeps its seam where that anchor stays, and never folds into a line. Curve handles
 * and unknown nodes are ignored. Returns `paths` itself when no anchor goes.
 */
export function simplifyNodes(
  paths: PathData[],
  nodes: NodeRef[],
  tolerance: number,
  transform: Mat2D = IDENTITY,
): PathData[] {
  if (!Number.isFinite(tolerance) || tolerance <= 0) return paths;
  // Picked anchors of each path, as positions in its chain (`NodeRef.index` + 1).
  const picked = new Map<number, Set<number>>();
  for (const node of nodes) {
    const path = paths[node.path];
    if (!path || node.control || node.index < -1 || node.index > anchorCount(path) - 2) continue;
    if (!picked.has(node.path)) picked.set(node.path, new Set());
    picked.get(node.path)!.add(node.index + 1);
  }
  let changed = false;
  const next = paths.map((path, i) => {
    const anchors = picked.get(i);
    const result = anchors ? simplifyPicked(path, anchors, tolerance, transform) : path;
    if (result !== path) changed = true;
    return result;
  });
  return changed ? next : paths;
}

/** Twice the signed area of a polygon. */
function area(points: Vec2[]): number {
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
}

/** `simplifyNodes` for one path, with its picked anchors as chain positions. */
function simplifyPicked(path: PathData, picked: Set<number>, tolerance: number, transform: Mat2D): PathData {
  const chain = chainOf(path);
  const n = chain.anchors.length;
  if (n < 3) return path;
  const held = chain.anchors.map((_, k) => !picked.has(k) || (!chain.closed && (k === 0 || k === n - 1)));
  let stops = held.flatMap((hold, k) => (hold ? [k] : []));
  if (!stops.length) return simplifyPath(path, tolerance, transform);
  if (chain.closed && stops.length === 1) {
    // A loop held by one anchor also keeps the picked anchor farthest from it, as Simplify Path
    // does, so the loop has two sides to simplify and never folds into a line.
    const world = chain.anchors.map((p) => apply(transform, p));
    const from = world[stops[0]];
    let farthest = -1;
    let reach = -1;
    world.forEach((p, k) => {
      const d = Math.hypot(p.x - from.x, p.y - from.y);
      if (k !== stops[0] && d > reach) [farthest, reach] = [k, d];
    });
    stops = [stops[0], farthest].sort((a, b) => a - b);
  }
  // Simplify each stretch from one held anchor to the next, all the way round a closed path; the
  // held anchors are a stretch's ends, so they stay put.
  if (chain.closed) stops = [...stops, stops[0] + n];
  const segments: Segment[] = [];
  for (let s = 0; s + 1 < stops.length; s++) {
    const stretch = Array.from(
      { length: stops[s + 1] - stops[s] },
      (_, t) => chain.segments[(stops[s] + t) % n],
    );
    const start = chain.anchors[stops[s] % n];
    segments.push(
      ...simplifyPath({ start, segments: stretch, closed: false }, tolerance, transform).segments,
    );
  }
  if (segments.length === chain.segments.length) return path;
  if (!chain.closed) return { ...path, segments };

  // The loop runs from the first held anchor. A loop of straight lines needs three corners and
  // must keep its winding, or it has folded.
  const corners = segments.map((s) => s.to);
  if (segments.every((s) => s.type === 'L')) {
    if (corners.length < 3) return path;
    if (chain.segments.every((s) => s.type === 'L') && area(corners) * area(chain.anchors) <= 0) return path;
  }
  // Start where the path started when that anchor stays, so its seam and the laser's way in stay.
  const first = chain.anchors[stops[0]];
  const at = (r: number) => (r ? segments[r - 1].to : first);
  let r = segments.findIndex((_, q) => at(q).x === path.start.x && at(q).y === path.start.y);
  if (r < 0) r = 0;
  let loop = [...segments.slice(r), ...segments.slice(0, r)];
  // An implicit closing line stays implicit; a curve back to the start closes it explicitly.
  const last = path.segments.at(-1);
  const explicit = last?.to.x === path.start.x && last?.to.y === path.start.y;
  if (!explicit && loop.at(-1)!.type === 'L' && !loop.at(-1)!.skip) loop = loop.slice(0, -1);
  return { ...path, start: at(r), segments: loop };
}

/**
 * Remove several anchors at once. A path left with fewer than two anchors cannot be drawn, so it
 * goes entirely: picking every node of a small speck and deleting them removes the speck. Curve
 * handles and unknown nodes are ignored. Returns `paths` itself when nothing is removed, and can
 * return no paths at all when every one goes.
 */
export function deleteNodes(paths: PathData[], nodes: NodeRef[]): PathData[] {
  const picked = new Map<number, Set<number>>();
  for (const node of nodes) {
    const path = paths[node.path];
    if (!path || node.control || node.index < -1 || node.index > anchorCount(path) - 2) continue;
    if (!picked.has(node.path)) picked.set(node.path, new Set());
    picked.get(node.path)!.add(node.index);
  }
  if (!picked.size) return paths;
  return paths.flatMap((path, i) => {
    const indices = picked.get(i);
    if (!indices) return [path];
    if (anchorCount(path) - indices.size < 2) return [];
    // Later anchors first, so removing one never shifts the index of another still to go.
    let next = [path];
    for (const index of [...indices].sort((a, b) => b - a)) next = deleteNode(next, { path: 0, index });
    return next;
  });
}

/**
 * Remove one anchor, joining its two neighbouring segments. Curve handles are not deletable.
 * Returns `paths` unchanged when the node is invalid or the path would fall below two anchors.
 */
export function deleteNode(paths: PathData[], node: NodeRef): PathData[] {
  const path = paths[node.path];
  if (!path || node.control) return paths;
  const last = path.segments.at(-1);
  const explicitClose = path.closed && last?.to.x === path.start.x && last?.to.y === path.start.y;
  // Anchors and the segments leaving each one; closed paths wrap around.
  const anchors = [path.start, ...path.segments.map((s) => s.to)];
  const segments = [...path.segments];
  if (explicitClose) anchors.pop();
  else if (path.closed) segments.push({ type: 'L', to: path.start });
  const j = node.index + 1;
  if (j < 0 || j >= anchors.length || anchors.length <= 2) return paths;

  let next: PathData;
  if (!path.closed) {
    if (j === 0) next = { ...path, start: anchors[1], segments: segments.slice(1) };
    else if (j === anchors.length - 1) next = { ...path, segments: segments.slice(0, -1) };
    else {
      const joined = joinSegments(anchors[j - 1], segments[j - 1], segments[j]);
      next = { ...path, segments: [...segments.slice(0, j - 1), joined, ...segments.slice(j + 1)] };
    }
  } else {
    const m = anchors.length;
    const inIndex = (j - 1 + m) % m;
    const joined = joinSegments(anchors[inIndex], segments[inIndex], segments[j]);
    const kept = segments.map((s, i) => (i === inIndex ? joined : s)).filter((_, i) => i !== j);
    const start = j === 0 ? anchors[1] : path.start;
    // Keep an implicit closure implicit when the closing segment is still a straight line that burns.
    const tail = kept.at(-1);
    const result = !explicitClose && tail?.type === 'L' && !tail.skip ? kept.slice(0, -1) : kept;
    next = { ...path, start, segments: result };
  }
  return paths.map((p, i) => (i === node.path ? next : p));
}

/** How far a run of a chain's segments reaches on the bed, through `transform`. */
function stretchLength(chain: Chain, run: number[], transform: Mat2D): number {
  let total = 0;
  for (const k of run) {
    const from = apply(transform, chain.anchors[k]);
    const segment = chain.segments[k];
    const to = apply(transform, segment.to);
    if (segment.type === 'L') {
      total += Math.hypot(to.x - from.x, to.y - from.y);
      continue;
    }
    // An affine map of a cubic is the cubic of the mapped points, so sample it on the bed.
    const c1 = apply(transform, segment.c1),
      c2 = apply(transform, segment.c2);
    let last = from;
    for (let step = 1; step <= 32; step++) {
      const point = cubicPoint(from, c1, c2, to, step / 32);
      total += Math.hypot(point.x - last.x, point.y - last.y);
      last = point;
    }
  }
  return total;
}

/** The segments from chain position `from` forward to `to`, as segment numbers. */
function runIndices(chain: Chain, from: number, to: number): number[] {
  const out: number[] = [];
  for (let k = from; k !== to; k = (k + 1) % chain.anchors.length) out.push(k);
  return out;
}

/** Which segments of one chain go, for its picked anchors (chain positions). */
function segmentsBetween(chain: Chain, picked: Set<number>, transform: Mat2D): Set<number> {
  const n = chain.anchors.length;
  if (picked.size === 2) {
    const [i, j] = [...picked].sort((a, b) => a - b);
    const forward = runIndices(chain, i, j);
    if (!chain.closed) return new Set(forward);
    // Round a closed path there are two ways from one node to the other. Neighbours mean the
    // segment between them; otherwise the shorter way goes, the gap rather than the rest.
    const back = runIndices(chain, j, i);
    if (forward.length === 1 && back.length !== 1) return new Set(forward);
    if (back.length === 1 && forward.length !== 1) return new Set(back);
    return new Set(
      stretchLength(chain, forward, transform) <= stretchLength(chain, back, transform) ? forward : back,
    );
  }
  const gone = new Set<number>();
  chain.segments.forEach((_, k) => {
    if (picked.has(k) && picked.has((k + 1) % n)) gone.add(k);
  });
  return gone;
}

/** A segment of a path by its place in the path's chain: `segment` k runs from anchor k to the next. */
export interface SegmentRef {
  path: number;
  segment: number;
}

/**
 * The segments between picked anchors, for skipping (see `setSkipped`):
 *
 * - Two anchors on one path: the stretch between them. Neighbours give the segment between them.
 *   Round a closed path the shorter way is taken (measured on the bed through `transform`), so a
 *   stretch can straddle a node of its own.
 * - Three or more on one path: every segment between two picked neighbours.
 *
 * Each path is worked on its own. Curve handles and unknown nodes are ignored. A closed path's
 * implicit closing line is the segment after its last anchor.
 */
export function segmentsBetweenPicks(
  paths: PathData[],
  nodes: NodeRef[],
  transform: Mat2D = IDENTITY,
): SegmentRef[] {
  const picked = new Map<number, Set<number>>();
  for (const node of nodes) {
    const path = paths[node.path];
    if (!path || node.control || node.index < -1 || node.index > anchorCount(path) - 2) continue;
    if (!picked.has(node.path)) picked.set(node.path, new Set());
    picked.get(node.path)!.add(node.index + 1);
  }
  const out: SegmentRef[] = [];
  for (const [index, anchors] of [...picked].sort((a, b) => a[0] - b[0])) {
    const chain = chainOf(paths[index]);
    if (anchors.size < 2 || chain.anchors.length < 2) continue;
    for (const segment of [...segmentsBetween(chain, anchors, transform)].sort((a, b) => a - b))
      out.push({ path: index, segment });
  }
  return out;
}

/**
 * Every segment of the paths, a closed path's implicit closing line included: a whole shape, for
 * inverting what the laser skips of it (see `invertSkipped`). Paths of a single node have none.
 */
export function allSegments(paths: PathData[]): SegmentRef[] {
  return paths.flatMap((path, index) => {
    const chain = chainOf(path);
    return chain.anchors.length < 2 ? [] : chain.segments.map((_, segment) => ({ path: index, segment }));
  });
}

/** Whether the laser skips a segment. A closed path's implicit closing line always burns. */
export function segmentSkipped(paths: PathData[], ref: SegmentRef): boolean {
  return !!paths[ref.path]?.segments[ref.segment]?.skip;
}

/**
 * Inverts what the laser skips of the segments: each burned one is skipped, and each skipped one
 * burns again (see `setSkipped`). Inverting a whole shape (`allSegments`) twice leaves it as it
 * was, but for a closed path's implicit closing line, which stays written out. Returns `paths`
 * itself when nothing changes.
 */
export function invertSkipped(paths: PathData[], refs: SegmentRef[]): PathData[] {
  const burned = refs.filter((r) => !segmentSkipped(paths, r));
  const skipped = refs.filter((r) => segmentSkipped(paths, r));
  // Skipped segments are never an implicit closing line, so writing one out first moves none of them.
  return setSkipped(setSkipped(paths, burned, true), skipped, false);
}

/**
 * Marks segments for the laser to skip (`skip`) or burn again. Nothing moves: the design keeps
 * every line, and a skipped one is drawn dashed. A closed path's implicit closing line is written
 * out as a segment of its own to carry the mark. Returns `paths` itself when nothing changes.
 */
export function setSkipped(paths: PathData[], refs: SegmentRef[], skip: boolean): PathData[] {
  let changed = false;
  const next = paths.map((path, i) => {
    const mine = new Set(refs.filter((r) => r.path === i).map((r) => r.segment));
    if (!mine.size) return path;
    const count = path.segments.length;
    const segments = [...path.segments];
    let touched = false;
    for (const k of mine) {
      if (k === count && skip && chainOf(path).segments.length > count) {
        segments.push({ type: 'L', to: path.start, skip: true });
        touched = true;
      } else if (k < count && !!segments[k].skip !== skip) {
        const segment = { ...segments[k] };
        if (skip) segment.skip = true;
        else delete segment.skip;
        segments[k] = segment;
        touched = true;
      }
    }
    if (!touched) return path;
    changed = true;
    return { ...path, segments };
  });
  return changed ? next : paths;
}
