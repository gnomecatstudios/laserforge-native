import { beforeEach, describe, expect, it } from 'vitest';
import { canvas } from '$app/state/canvas.svelte';
import { bedToScreen, fitBed, type BedFrame } from '$app/canvas/viewport';

const k40: BedFrame = { width: 300, height: 200, originCorner: 'tl' };

/** Screen centre of the bed, to check it stays centred. */
const bedCentre = () => bedToScreen(canvas.view, k40, { x: 150, y: 100 });

describe('canvas view on resize', () => {
  beforeEach(() => {
    canvas.fitted = false;
    canvas.followsBed = false;
    canvas.size = { width: 0, height: 0 };
  });

  it('fits the bed the first time the canvas has a size', () => {
    canvas.resize({ width: 800, height: 600 }, k40);
    expect(canvas.view).toEqual(fitBed({ width: 800, height: 600 }, k40, 40));
  });

  it('refits a fitted bed as the window grows and shrinks', () => {
    // The app window opens at a default size, then maximizes.
    canvas.resize({ width: 700, height: 465 }, k40);
    canvas.resize({ width: 1560, height: 895 }, k40);
    expect(canvas.view).toEqual(fitBed({ width: 1560, height: 895 }, k40, 40));
    canvas.resize({ width: 700, height: 465 }, k40);
    expect(canvas.view).toEqual(fitBed({ width: 700, height: 465 }, k40, 40));
  });

  it('keeps a zoom the user chose, with what was in the middle still in the middle', () => {
    canvas.resize({ width: 800, height: 600 }, k40);
    canvas.zoomBy(2);
    const zoom = canvas.view.zoom;
    canvas.resize({ width: 1200, height: 800 }, k40);
    expect(canvas.view.zoom).toBe(zoom);
    expect(bedCentre().x).toBeCloseTo(600);
    expect(bedCentre().y).toBeCloseTo(400);
  });

  it('stops following the bed once panned, and follows it again after Fit bed', () => {
    canvas.resize({ width: 800, height: 600 }, k40);
    canvas.view = { ...canvas.view, offsetX: canvas.view.offsetX + 50 };
    canvas.resize({ width: 1000, height: 600 }, k40);
    expect(canvas.view.zoom).toBe(fitBed({ width: 800, height: 600 }, k40, 40).zoom);

    canvas.fit(k40);
    canvas.resize({ width: 1400, height: 900 }, k40);
    expect(canvas.view).toEqual(fitBed({ width: 1400, height: 900 }, k40, 40));
  });

  it('leaves the view alone while the canvas is hidden', () => {
    canvas.resize({ width: 800, height: 600 }, k40);
    const view = canvas.view;
    canvas.resize({ width: 0, height: 0 }, k40);
    expect(canvas.view).toEqual(view);
  });
});
