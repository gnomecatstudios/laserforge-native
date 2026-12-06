/**
 * Laying the sheets out on the bed to use as little material as possible. Every sheet of a box is
 * the same rectangle, so a grid is as tight as it gets: as many per bed as fit, turned a quarter
 * when that fits more, the rest on further sheets of material.
 */

export interface SheetSlot {
  /** Index into the pieces laid out. */
  index: number;
  /** Bottom-left corner on the bed, mm. */
  x: number;
  y: number;
  /** Turned a quarter: the piece's width runs along the bed's Y. */
  rotated: boolean;
}

export interface BedLayout {
  /** Pieces per bed load. 0 when one does not fit at all. */
  perBed: number;
  rotated: boolean;
  /** Bed loads, each the pieces on it. */
  beds: SheetSlot[][];
}

function grid(pieceW: number, pieceH: number, bedW: number, bedH: number, gap: number, margin: number) {
  const fit = (span: number, size: number) =>
    size <= 0 ? 0 : Math.max(0, Math.floor((span - 2 * margin + gap) / (size + gap)));
  const cols = fit(bedW, pieceW);
  const rows = fit(bedH, pieceH);
  return { cols, rows, count: cols * rows };
}

/** Grid layout of `count` pieces of `width` × `height` mm on a `bedWidth` × `bedHeight` bed. */
export function layoutOnBed(
  count: number,
  width: number,
  height: number,
  bedWidth: number,
  bedHeight: number,
  gap = 3,
  margin = 2,
): BedLayout {
  const upright = grid(width, height, bedWidth, bedHeight, gap, margin);
  const turned = grid(height, width, bedWidth, bedHeight, gap, margin);
  const rotated = turned.count > upright.count;
  const g = rotated ? turned : upright;
  if (g.count === 0) return { perBed: 0, rotated: false, beds: [] };
  const w = rotated ? height : width;
  const h = rotated ? width : height;
  const beds: SheetSlot[][] = [];
  for (let index = 0; index < count; index++) {
    const slot = index % g.count;
    if (slot === 0) beds.push([]);
    const col = slot % g.cols;
    const row = Math.floor(slot / g.cols);
    beds[beds.length - 1].push({ index, x: margin + col * (w + gap), y: margin + row * (h + gap), rotated });
  }
  return { perBed: g.count, rotated, beds };
}
