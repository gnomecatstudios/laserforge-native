/**
 * Laser power as S words, on the controller's scale (`MachineProfile.maxS`, the S that means 100%).
 *
 * GRBL reads S0 to $30 (1000 by default) and 8-bit firmware S0 to 255: whole numbers, as they
 * always were. Smoothieware reads S0 to S1.0, so a whole number there is either off or full power:
 * a grayscale engraving would burn as one solid shape. Scales under 100 get decimals instead, enough
 * for about a thousand steps from off to full (S0.553 on a scale of 1).
 */

/** S words keep this many steps from off to full power, at least, on scales under 100. */
const STEPS = 1000;
/** Scales from here up are written in whole numbers. */
const WHOLE_FROM = 100;
const MAX_DECIMALS = 4;

/** Decimal places of an S word on a scale of `maxS`: 0 from 100 up, 3 on Smoothieware's 1. */
export function sDecimals(maxS: number): number {
  if (!(maxS > 0) || maxS >= WHOLE_FROM) return 0;
  let places = 0;
  // Counted, not taken from log10, which can land a hair under a whole number.
  while (places < MAX_DECIMALS && maxS * 10 ** places < STEPS) places++;
  return places;
}

/** Power percent to the controller's S range, clamped to 0–100% and rounded to the S word's places. */
export function powerToS(percent: number, maxS: number): number {
  const clamped = Math.min(100, Math.max(0, percent));
  const factor = 10 ** sDecimals(maxS);
  return Math.round((clamped / 100) * maxS * factor) / factor;
}

/** An S value as written in G-code: whole numbers from 100 up, else decimals without trailing zeros. */
export function formatS(value: number, maxS: number): string {
  const text = value.toFixed(sDecimals(maxS));
  const trimmed = text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
  return trimmed === '-0' ? '0' : trimmed;
}
