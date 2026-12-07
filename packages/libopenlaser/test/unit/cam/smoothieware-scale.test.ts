/**
 * A grayscale engraving for a Smoothieware machine (the OMTech K40+), which reads power as S0 to
 * S1.0. In whole numbers on that scale every gray is S0 or S1, off or full power: a depth map burned
 * as one solid shape. The job must keep its grays, and read back as the same powers.
 */
import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { DEFAULT_IMAGE_SETTINGS } from 'libopenlaser/cam/raster';
import type { RasterSource } from 'libopenlaser/cam/types';
import { parseGcode } from 'libopenlaser/import/gcode';
import { MACHINE_PRESETS, presetProfileFields } from 'libopenlaser/project/machine-presets';
import { compileInput, imageObject, layer, profile, project } from './fixtures';

/** 16 gray steps, black to light gray (240), one column each: all of them burn. */
function ramp(): RasterSource {
  const width = 16;
  const data = new Uint8ClampedArray(width * 4);
  for (let x = 0; x < width; x++) {
    const v = x * 16;
    data.set([v, v, v, 255], x * 4);
  }
  return { width, height: 1, data };
}

const k40plus = profile(presetProfileFields(MACHINE_PRESETS.find((p) => p.model.includes('K40+'))!));

function burnPowers(maxS: number): { gcode: string[]; powers: number[] } {
  const depth = layer({
    id: 'depth',
    mode: 'image',
    speed: 2400,
    power: 55,
    minPower: 0,
    image: {
      ...DEFAULT_IMAGE_SETTINGS,
      algorithm: 'grayscale',
      dpi: 25.4,
      overscan: 0,
      bidirectional: false,
    },
  });
  const plan = compileJob(
    compileInput(project([depth], [imageObject('i', 'depth', 'ramp', 16, 1)]), {
      assets: new Map([['ramp', ramp()]]),
      profile: { ...k40plus, maxS },
    }),
  );
  const moves = parseGcode(plan.gcode.join('\n'), { maxS });
  const powers: number[] = [];
  for (let i = 0; i < moves.count; i++) if (moves.power[i] > 0) powers.push(moves.power[i]);
  return { gcode: plan.gcode, powers };
}

describe('grayscale on Smoothieware’s S0 to S1 scale', () => {
  it('is the K40+ preset’s scale', () => {
    expect(k40plus.maxS).toBe(1);
  });

  it('keeps every gray as its own power, as on GRBL’s scale', () => {
    const smoothie = burnPowers(1);
    const grbl = burnPowers(1000);
    // Each gray burns at its own power, from 55 % on black down.
    expect(smoothie.powers).toHaveLength(16);
    expect(new Set(smoothie.powers).size).toBe(16);
    smoothie.powers.forEach((p, i) => expect(p).toBeCloseTo(grbl.powers[i], 3));
    expect(Math.max(...smoothie.powers)).toBeCloseTo(0.55, 3);
    // Every S word is a fraction of 1: none is a whole number past full power.
    const words = smoothie.gcode
      .join(' ')
      .match(/S[\d.]+/g)!
      .map((w) => Number(w.slice(1)));
    expect(Math.max(...words)).toBeLessThanOrEqual(0.55);
    expect(words.some((s) => s > 0 && s < 0.1)).toBe(true);
  });
});
