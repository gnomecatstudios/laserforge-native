import { describe, expect, it } from 'vitest';
import { formatS, powerToS, sDecimals } from 'libopenlaser/project/power-scale';

describe('S scale', () => {
  it('keeps whole numbers on scales from 100 up', () => {
    for (const maxS of [100, 255, 1000, 100000]) expect(sDecimals(maxS)).toBe(0);
    expect(powerToS(80, 1000)).toBe(800);
    expect(powerToS(33.3, 255)).toBe(85);
    expect(formatS(800, 1000)).toBe('800');
  });

  it('gives Smoothieware’s 0 to 1 scale a thousand steps', () => {
    expect(sDecimals(1)).toBe(3);
    expect(sDecimals(10)).toBe(2);
    expect(sDecimals(50)).toBe(2);
    expect(powerToS(55.3, 1)).toBe(0.553);
    expect(powerToS(55.34, 1)).toBe(0.553);
    expect(powerToS(0.05, 1)).toBe(0.001);
    expect(formatS(0.553, 1)).toBe('0.553');
    expect(formatS(0.5, 1)).toBe('0.5');
    expect(formatS(1, 1)).toBe('1');
    expect(formatS(0, 1)).toBe('0');
  });

  it('clamps power to 0–100 % on every scale', () => {
    expect(powerToS(150, 1000)).toBe(1000);
    expect(powerToS(-5, 1000)).toBe(0);
    expect(powerToS(150, 1)).toBe(1);
    expect(powerToS(-5, 1)).toBe(0);
  });

  it('treats a missing or broken scale as whole numbers', () => {
    expect(sDecimals(0)).toBe(0);
    expect(sDecimals(Number.NaN)).toBe(0);
  });
});
