import { describe, expect, it } from 'vitest';
import {
  boxIssues,
  bridgeIslands,
  canDraw,
  components,
  DEFAULT_BOX_SETTINGS,
  distanceTransform,
  drawBridge,
  fillHoles,
  floatingIslands,
  frameCuts,
  heightForAspect,
  holeCenters,
  layoutOnBed,
  normalizeBox,
  photoCrop,
  polygonMask,
  spacerCuts,
  strokeText,
  thinSpots,
  wandSelect,
  windowRect,
} from 'libopenlaser/shadowbox';

/** A w×h mask from rows of '#' (set) and '.' (clear). */
function grid(rows: string[]): { mask: Uint8Array; w: number; h: number } {
  const w = rows[0].length;
  const mask = new Uint8Array(w * rows.length);
  rows.forEach((row, y) => [...row].forEach((c, x) => (mask[y * w + x] = c === '#' ? 1 : 0)));
  return { mask, w, h: rows.length };
}

describe('distance transform', () => {
  it('matches brute force distances and nearest sites', () => {
    const { mask, w, h } = grid(['#.......', '........', '.....#..', '........', '........']);
    const { dist2, nearest } = distanceTransform(mask, w, h);
    const sites = [...mask.keys()].filter((i) => mask[i]);
    for (let i = 0; i < w * h; i++) {
      const [x, y] = [i % w, Math.floor(i / w)];
      const best = Math.min(...sites.map((s) => (x - (s % w)) ** 2 + (y - Math.floor(s / w)) ** 2));
      expect(dist2[i]).toBe(best);
      const n = nearest[i];
      expect((x - (n % w)) ** 2 + (y - Math.floor(n / w)) ** 2).toBe(best);
    }
  });
});

describe('floating pieces', () => {
  const sheet = grid([
    '############',
    '#..........#',
    '#..###.....#',
    '#..###..#..#',
    '#..........#',
    '############',
  ]);

  it('finds material that the frame does not hold', () => {
    const islands = floatingIslands(sheet.mask, sheet.w, sheet.h);
    expect(islands.map((i) => i.pixels)).toEqual([6, 1]);
    expect(floatingIslands(sheet.mask, sheet.w, sheet.h, 2)).toHaveLength(1);
  });

  it('treats corner-only contact as not joined', () => {
    const { mask, w, h } = grid(['#...', '.#..', '....']);
    expect(components(mask, w, h).sizes).toEqual([1, 1]);
  });

  it('bridges every island so nothing falls out', () => {
    const { bridges, left } = bridgeIslands(sheet.mask, sheet.w, sheet.h, 1);
    expect(left).toBe(0);
    expect(bridges).toHaveLength(2);
    const bridged = sheet.mask.slice();
    for (const b of bridges) drawBridge(bridged, sheet.w, sheet.h, b.a, b.b, 1);
    expect(floatingIslands(bridged, sheet.w, sheet.h)).toEqual([]);
  });

  it('flags parts narrower than the material can take', () => {
    // A thick block joined to the frame by a one-pixel neck.
    const { mask, w, h } = grid([
      '......................',
      '......................',
      '..........#######.....',
      '..........#######.....',
      '###########################'.slice(0, 22),
      '..........#######.....',
      '..........#######.....',
      '......................',
    ]);
    const { spots } = thinSpots(mask, w, h, 3);
    expect(spots.length).toBeGreaterThan(0);
    expect(thinSpots(mask, w, h, 0).spots).toEqual([]);
  });
});

describe('selection tools', () => {
  it('fills a lasso polygon', () => {
    const mask = polygonMask(10, 10, [
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 8 },
      { x: 2, y: 8 },
    ]);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(36);
  });

  it('the wand follows depth across a color change', () => {
    // Left half near (subject), right half far; colors alternate in stripes.
    const w = 8;
    const h = 4;
    const lab = new Float32Array(w * h * 3);
    const depth = new Float32Array(w * h);
    const opaque = new Uint8Array(w * h).fill(1);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        lab[i * 3] = y % 2 ? 0.2 : 0.8;
        depth[i] = x < 4 ? 0.9 : 0.1;
      }
    const byDepth = wandSelect(
      lab,
      depth,
      opaque,
      w,
      h,
      { x: 1, y: 0 },
      { tolerance: 30, depthWeight: 1, contiguous: true },
    );
    expect(byDepth.reduce((a, b) => a + b, 0)).toBe(16);
    const byColor = wandSelect(
      lab,
      depth,
      opaque,
      w,
      h,
      { x: 1, y: 0 },
      { tolerance: 10, depthWeight: 0, contiguous: false },
    );
    expect(byColor.reduce((a, b) => a + b, 0)).toBe(16);
  });

  it('fills holes in a selection', () => {
    const { mask, w, h } = grid(['#####', '#...#', '#####', '.....']);
    expect([...fillHoles(mask, w, h)].reduce((a, b) => a + b, 0)).toBe(15);
  });
});

describe('box geometry', () => {
  it('keeps the window in the photo’s proportions when locked', () => {
    const s = normalizeBox({ ...DEFAULT_BOX_SETTINGS, width: 200, frameWidth: 10 }, 4 / 3);
    const window = windowRect(s);
    expect(window.width / window.height).toBeCloseTo(4 / 3, 6);
    expect(s.height).toBeCloseTo(heightForAspect(200, 10, 4 / 3), 6);
  });

  it('crops the photo to fill an unlocked window', () => {
    expect(photoCrop(400, 300, 1)).toEqual({ x: 50, y: 0, width: 300, height: 300 });
    expect(photoCrop(300, 400, 1)).toEqual({ x: 0, y: 50, width: 300, height: 300 });
    expect(photoCrop(400, 300, 4 / 3)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });

  it('puts the alignment holes in the middle of the frame corners', () => {
    expect(holeCenters({ width: 100, height: 80, frameWidth: 10 })).toEqual([
      { x: 5, y: 5 },
      { x: 95, y: 5 },
      { x: 95, y: 75 },
      { x: 5, y: 75 },
    ]);
    const s = { ...DEFAULT_BOX_SETTINGS, holes: true };
    expect(frameCuts(s)).toHaveLength(5);
    expect(frameCuts({ ...s, holes: false })).toHaveLength(1);
    expect(spacerCuts({ ...s, holes: false })).toHaveLength(2);
  });

  it('reports a frame too narrow for its holes', () => {
    expect(boxIssues({ ...DEFAULT_BOX_SETTINGS, frameWidth: 4, holeDiameter: 3 })).toHaveLength(1);
    expect(boxIssues(DEFAULT_BOX_SETTINGS)).toEqual([]);
  });

  it('draws sheet numbers with the stroke font', () => {
    expect(canDraw('12')).toBe(true);
    expect(canDraw('B')).toBe(true);
    expect(canDraw('x')).toBe(false);
    const paths = strokeText('10', { x: 50, y: 5 }, 4);
    expect(paths).toHaveLength(3);
    for (const p of paths) {
      expect(p.closed).toBe(false);
      for (const s of p.segments) {
        expect(s.to.y).toBeGreaterThanOrEqual(3 - 1e-9);
        expect(s.to.y).toBeLessThanOrEqual(7 + 1e-9);
      }
    }
  });
});

describe('bed layout', () => {
  it('fits as many sheets per bed as a grid allows', () => {
    const layout = layoutOnBed(5, 100, 80, 300, 200, 2, 0);
    expect(layout.perBed).toBe(4);
    expect(layout.beds.map((b) => b.length)).toEqual([4, 1]);
    expect(layout.beds[0][1]).toMatchObject({ x: 102, y: 0 });
  });

  it('turns sheets a quarter when more fit that way', () => {
    const layout = layoutOnBed(3, 60, 100, 300, 70, 0, 0);
    expect(layout.rotated).toBe(true);
    expect(layout.perBed).toBe(3);
  });

  it('reports a sheet bigger than the bed', () => {
    expect(layoutOnBed(1, 500, 500, 300, 200).perBed).toBe(0);
  });
});
