import { describe, expect, it } from 'vitest';
import {
  distanceLabel,
  fromLength,
  lengthDecimals,
  lengthLabel,
  lengthStep,
  lengthUnit,
  sizeText,
  speedFromUnit,
  speedLabel,
  speedToUnit,
  speedUnitLabel,
  toLength,
} from '$app/lib/units';
import { layerSummary } from '$app/lib/layers';
import { defaultLayer } from 'libopenlaser/project';
import { defaultPreferences, normalizePreferences } from '$lib/storage/preferences';

describe('speed units', () => {
  it('converts between stored mm/min and mm/s', () => {
    expect(speedToUnit(3000, 'mm/s')).toBe(50);
    expect(speedFromUnit(50, 'mm/s')).toBe(3000);
    expect(speedToUnit(3000, 'mm/min')).toBe(3000);
    expect(speedFromUnit(3000, 'mm/min')).toBe(3000);
  });

  it('labels speeds compactly', () => {
    expect(speedLabel(3000, 'mm/s')).toBe('50');
    expect(speedLabel(150, 'mm/s')).toBe('2.5');
    expect(speedLabel(1234.4, 'mm/min')).toBe('1234');
  });

  it('shows LaserPecker speeds as depth', () => {
    expect(speedToUnit(2400, 'depth')).toBe(10);
    expect(speedFromUnit(10, 'depth')).toBe(2400);
    expect(speedLabel(2400, 'depth')).toBe('depth 10');
  });

  it('shows layer summaries in the machine’s unit', () => {
    const layer = defaultLayer({ id: 'a', mode: 'line', speed: 1200, power: 60 });
    expect(layerSummary(layer, 'mm/s')).toBe('Line · 20 · 60% · ×1');
    expect(layerSummary(layer)).toBe('Line · 1200 · 60% · ×1');
  });
});

describe('length units', () => {
  it('converts millimetres to inches and back', () => {
    expect(toLength(25.4, 'imperial')).toBe(1);
    expect(fromLength(2, 'imperial')).toBeCloseTo(50.8, 9);
    expect(toLength(12.5, 'metric')).toBe(12.5);
    expect(fromLength(12.5, 'metric')).toBe(12.5);
    expect(lengthUnit('imperial')).toBe('in');
    expect(lengthUnit('metric')).toBe('mm');
  });

  it('adds decimals and picks round steps for inches', () => {
    expect(lengthDecimals(0, 'imperial')).toBe(2);
    expect(lengthDecimals(1, 'imperial')).toBe(3);
    expect(lengthDecimals(3, 'imperial')).toBe(4);
    expect(lengthDecimals(3, 'metric')).toBe(3);
    expect(lengthStep(0.1, 'imperial')).toBe(0.005);
    expect(lengthStep(1, 'imperial')).toBe(0.05);
    expect(lengthStep(10, 'imperial')).toBe(0.5);
    expect(lengthStep(100, 'imperial')).toBe(5);
    expect(lengthStep(0.5, 'metric')).toBe(0.5);
  });

  it('labels lengths, sizes and distances', () => {
    expect(lengthLabel(12.5, 'metric')).toBe('12.5 mm');
    expect(lengthLabel(25.4, 'imperial')).toBe('1.000 in');
    expect(sizeText(120, 45.54, 'metric')).toBe('120.0 × 45.5 mm');
    expect(sizeText(400, 400, 'metric', 0)).toBe('400 × 400 mm');
    expect(sizeText(254, 127, 'imperial', 0)).toBe('10.00 × 5.00 in');
    expect(distanceLabel(84.4, 'metric')).toBe('84 mm');
    expect(distanceLabel(6200, 'metric')).toBe('6.2 m');
    expect(distanceLabel(84.4, 'imperial')).toBe('3.3 in');
    expect(distanceLabel(6200, 'imperial')).toBe('20.3 ft');
  });

  it('shows speeds per inch when imperial', () => {
    expect(speedUnitLabel('mm/min', 'imperial')).toBe('in/min');
    expect(speedUnitLabel('mm/s', 'imperial')).toBe('in/s');
    expect(speedUnitLabel('depth', 'imperial')).toBe('depth');
    expect(speedUnitLabel('mm/s')).toBe('mm/s');
    expect(speedToUnit(2540, 'mm/min', 'imperial')).toBeCloseTo(100, 9);
    expect(speedToUnit(1524, 'mm/s', 'imperial')).toBeCloseTo(1, 9);
    expect(speedFromUnit(100, 'mm/min', 'imperial')).toBeCloseTo(2540, 9);
    expect(speedFromUnit(1, 'mm/s', 'imperial')).toBeCloseTo(1524, 9);
    // Depth is the machine's own scale and ignores the unit system.
    expect(speedToUnit(2400, 'depth', 'imperial')).toBe(10);
    expect(speedLabel(3000, 'mm/min', 'imperial')).toBe('118');
    expect(speedLabel(3000, 'mm/s', 'imperial')).toBe('1.97');
  });

  it('shows imperial layer summaries', () => {
    const layer = defaultLayer({ id: 'a', mode: 'line', speed: 2540, power: 60 });
    expect(layerSummary(layer, 'mm/min', 'imperial')).toBe('Line · 100 · 60% · ×1');
  });
});

describe('unit and sound preferences', () => {
  it('default to metric with job sounds on, and survive bad stored values', () => {
    expect(defaultPreferences().units).toBe('metric');
    expect(defaultPreferences().jobSounds).toBe(true);
    // Preferences saved before these settings existed get the defaults.
    expect(normalizePreferences({ theme: 'dark' }).units).toBe('metric');
    expect(normalizePreferences({ theme: 'dark' }).jobSounds).toBe(true);
    expect(normalizePreferences({ units: 'imperial', jobSounds: false })).toMatchObject({
      units: 'imperial',
      jobSounds: false,
    });
    expect(normalizePreferences({ units: 'furlongs', jobSounds: 'yes' })).toMatchObject({
      units: 'metric',
      jobSounds: true,
    });
  });
});

describe('home before framing preference', () => {
  it('defaults to on, keeps a stored choice, and survives bad stored values', () => {
    expect(defaultPreferences().homeBeforeFrame).toBe(true);
    // Preferences saved before the setting existed get the default.
    expect(normalizePreferences({ theme: 'dark' }).homeBeforeFrame).toBe(true);
    expect(normalizePreferences({ homeBeforeFrame: false }).homeBeforeFrame).toBe(false);
    expect(normalizePreferences({ homeBeforeFrame: true }).homeBeforeFrame).toBe(true);
    for (const bad of ['no', 0, 1, null, {}]) {
      expect(normalizePreferences({ homeBeforeFrame: bad }).homeBeforeFrame).toBe(true);
    }
  });
});
