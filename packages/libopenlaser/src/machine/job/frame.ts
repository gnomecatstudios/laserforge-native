import type { Rect, Vec2 } from '../../geometry/types';
import { formatS, powerToS } from '../../project/power-scale';
import type { MachineProfile } from '../../project/types';
import { formatNumber } from '../grbl/gcode-format';

/** Framing never fires above this, whatever the profile says (SPEC §7.4, §11.1). */
export const MAX_FRAME_POWER_PERCENT = 5;

/**
 * G-code that traces the job's bounding rectangle at the profile frame speed (SPEC §7.4).
 * Default is laser off: `G1 … S0` with M5, so the speed is honoured while nothing fires. With
 * framePowerPercent > 0 (clamped to 5%), M3 constant power at that level and M5 right after.
 */
export function buildFrameGcode(
  bounds: Rect,
  profile: MachineProfile,
  yAxis: { letter: 'Y' | 'A'; scale: number } | null = null,
): string[] {
  const ring = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  return buildOutlineFrameGcode(ring, profile, yAxis);
}

/**
 * G-code that traces a closed ring (an outline frame: the convex hull of what burns) back to its
 * first point, with the same speed, power and safety rules as `buildFrameGcode`.
 */
export function buildOutlineFrameGcode(
  ring: readonly Vec2[],
  profile: MachineProfile,
  yAxis: { letter: 'Y' | 'A'; scale: number } | null = null,
): string[] {
  if (ring.length === 0) throw new Error('Nothing to frame.');
  // On a rotary, Y goes out scaled or on the A axis, as the job does.
  const Y = yAxis?.letter ?? 'Y';
  const scale = yAxis?.scale ?? 1;
  const at = (p: Vec2) => `X${formatNumber(p.x)} ${Y}${formatNumber(p.y * scale)}`;
  const percent = Math.min(MAX_FRAME_POWER_PERCENT, Math.max(0, profile.framePowerPercent));
  const power = powerToS(percent, profile.maxS);
  const feed = formatNumber(Math.max(1, profile.frameSpeed), 0);

  const lines = ['G90', 'G21', 'M5 S0', `G0 ${at(ring[0])}`];
  if (power > 0) lines.push(`M3 S${formatS(power, profile.maxS)}`);
  const s = power > 0 ? '' : ' S0';
  const path = [...ring.slice(1), ring[0]];
  path.forEach((p, i) => lines.push(i === 0 ? `G1 ${at(p)} F${feed}${s}` : `G1 ${at(p)}`));
  lines.push('M5 S0');
  return lines;
}
