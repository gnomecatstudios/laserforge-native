/**
 * Display units. Projects, profiles and G-code always store millimetres and mm/min; these helpers
 * only change what the screen shows and how typed values are read back.
 *
 * Speeds: CO₂ users think in mm/s, LaserPecker users in depth (1–100, deeper is slower). The
 * unit system then picks the length part, so mm/min reads as in/min and mm/s as in/s.
 */
import { depthFromSpeed, speedFromDepth } from 'libopenlaser/project';
import type { SpeedUnit } from 'libopenlaser/project';
import type { UnitSystem } from '$lib/storage/preferences';

export type { UnitSystem };

export const MM_PER_INCH = 25.4;

// ------------------------------------------------------------------ lengths

export type LengthUnit = 'mm' | 'in';

export function lengthUnit(system: UnitSystem): LengthUnit {
  return system === 'imperial' ? 'in' : 'mm';
}

/** Millimetres to the display unit. */
export function toLength(mm: number, system: UnitSystem): number {
  return system === 'imperial' ? mm / MM_PER_INCH : mm;
}

/** A typed display value back to millimetres. */
export function fromLength(value: number, system: UnitSystem): number {
  return system === 'imperial' ? value * MM_PER_INCH : value;
}

/**
 * Decimals for a field written for millimetres. An inch is 25.4 mm, so imperial needs about two
 * more places for the same precision (1 mm ≈ 0.04 in, 0.1 mm ≈ 0.004 in), capped at four.
 */
export function lengthDecimals(mmDecimals: number, system: UnitSystem): number {
  return system === 'imperial' ? Math.min(4, mmDecimals + 2) : mmDecimals;
}

const INCH_STEPS = [0.001, 0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 50, 100];

/** A round inch step close to a millimetre step: 0.1 mm → 0.005 in, 1 mm → 0.05 in, 10 mm → 0.5 in. */
export function lengthStep(mmStep: number, system: UnitSystem): number {
  if (system !== 'imperial') return mmStep;
  const target = mmStep / MM_PER_INCH;
  return INCH_STEPS.find((s) => s >= target * 0.9) ?? INCH_STEPS[INCH_STEPS.length - 1];
}

/** A length as a number in the display unit, without the unit: "12.5" or "0.492". */
export function lengthNumber(mm: number, system: UnitSystem, mmDecimals = 1): string {
  return toLength(mm, system).toFixed(lengthDecimals(mmDecimals, system));
}

/** A length with its unit: "12.5 mm" or "0.492 in". */
export function lengthLabel(mm: number, system: UnitSystem, mmDecimals = 1): string {
  return `${lengthNumber(mm, system, mmDecimals)} ${lengthUnit(system)}`;
}

/** A length with its unit and no trailing zeros: "10 mm", "0.5 mm", "0.25 in". */
export function shortLength(mm: number, system: UnitSystem, mmDecimals = 2): string {
  return `${Number(lengthNumber(mm, system, mmDecimals))} ${lengthUnit(system)}`;
}

/** A size with its unit: "120.0 × 45.5 mm" or "4.724 × 1.791 in". */
export function sizeText(width: number, height: number, system: UnitSystem, mmDecimals = 1): string {
  return `${lengthNumber(width, system, mmDecimals)} × ${lengthNumber(height, system, mmDecimals)} ${lengthUnit(system)}`;
}

/** Long distances for summaries: "84 mm", "6.2 m"; imperial "3.3 in", "20.3 ft". */
export function distanceLabel(mm: number, system: UnitSystem): string {
  if (system === 'imperial') {
    const inches = mm / MM_PER_INCH;
    if (inches >= 120) return `${(inches / 12).toFixed(1)} ft`;
    return `${inches.toFixed(1)} in`;
  }
  if (mm >= 1000) return `${(mm / 1000).toFixed(1)} m`;
  return `${Math.round(mm)} mm`;
}

// ------------------------------------------------------------------ speeds

/** The label a speed field shows: mm/min, mm/s, in/min, in/s or depth. */
export function speedUnitLabel(unit: SpeedUnit, system: UnitSystem = 'metric'): string {
  if (unit === 'depth' || system !== 'imperial') return unit;
  return unit === 'mm/s' ? 'in/s' : 'in/min';
}

export function speedToUnit(mmPerMin: number, unit: SpeedUnit, system: UnitSystem = 'metric'): number {
  if (unit === 'depth') return depthFromSpeed(mmPerMin);
  const perMin = toLength(mmPerMin, system);
  return unit === 'mm/s' ? perMin / 60 : perMin;
}

export function speedFromUnit(value: number, unit: SpeedUnit, system: UnitSystem = 'metric'): number {
  if (unit === 'depth') return speedFromDepth(value);
  return fromLength(unit === 'mm/s' ? value * 60 : value, system);
}

/** Decimals for a speed field: whole mm/min, one place in mm/s or in/min, two in in/s. */
export function speedDecimals(unit: SpeedUnit, system: UnitSystem = 'metric'): number {
  if (unit === 'depth') return 0;
  if (system === 'imperial') return unit === 'mm/s' ? 2 : 1;
  return unit === 'mm/s' ? 1 : 0;
}

/** Arrow-key step for a speed field: 10 mm/min, 1 mm/s, 1 in/min, 0.1 in/s. */
export function speedStep(unit: SpeedUnit, system: UnitSystem = 'metric'): number {
  if (unit === 'depth') return 1;
  if (system === 'imperial') return unit === 'mm/s' ? 0.1 : 1;
  return unit === 'mm/s' ? 1 : 10;
}

/** "3000" in mm/min, "50" in mm/s, "118" in in/min, "1.97" in in/s: rounded for a compact summary. */
export function speedLabel(mmPerMin: number, unit: SpeedUnit, system: UnitSystem = 'metric'): string {
  const v = speedToUnit(mmPerMin, unit, system);
  if (unit === 'depth') return `depth ${v}`;
  if (system === 'imperial' && unit === 'mm/s') return String(Math.round(v * 100) / 100);
  // Slow per-second speeds keep a decimal (2.5 mm/s); everything else rounds to whole numbers.
  return String(v < 10 && unit === 'mm/s' ? Math.round(v * 10) / 10 : Math.round(v));
}

/** CO₂ tubes need roughly this much power before they fire reliably. */
export const CO2_MIN_FIRING_PERCENT = 10;
