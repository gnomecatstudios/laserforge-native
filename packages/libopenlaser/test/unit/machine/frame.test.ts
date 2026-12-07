import { describe, expect, it } from 'vitest';
import { buildFrameGcode, buildOutlineFrameGcode } from 'libopenlaser/machine/job/frame';
import { createRig, testProfile } from './helpers';

const bounds = { minX: 20, minY: 30, maxX: 120, maxY: 80 };

describe('framing through the JobRunner', () => {
  it('traces the bounds with the laser off by default', async () => {
    const rig = await createRig();
    const events: string[] = [];
    rig.runner.onEvent((e) => e.type === 'started' && events.push(e.kind));
    const outcome = await rig.run(rig.runner.run(buildFrameGcode(bounds, testProfile()), { kind: 'frame' }));
    expect(outcome).toBe('completed');
    expect(events).toEqual(['frame']);
    expect(rig.runner.progress.get().kind).toBe('frame');
    expect(rig.sim.burns).toEqual([]);
    expect(rig.sim.position).toEqual({ x: 20, y: 30, z: 0 });
  });

  it('fires at most 5 % with M3 when frame power is enabled', async () => {
    const rig = await createRig();
    const lines = buildFrameGcode(bounds, testProfile({ framePowerPercent: 50, maxS: 1000 }));
    await rig.run(rig.runner.run(lines, { kind: 'frame' }));
    expect(rig.sim.burns).toHaveLength(4);
    for (const burn of rig.sim.burns) expect(burn).toMatchObject({ power: 50, mode: 'M3', feed: 3000 });
    expect(rig.sim.modal.spindle).toBe('M5');
  });

  it('can be stopped like any job', async () => {
    const rig = await createRig();
    const frame = rig.runner.run(buildFrameGcode(bounds, testProfile({ frameSpeed: 600 })), {
      kind: 'frame',
    });
    await rig.clock.advance(3000);
    await rig.run(rig.runner.stop());
    expect(await frame).toBe('aborted');
  });

  it('fires at frame power on Smoothieware’s 0 to 1 scale', () => {
    expect(buildFrameGcode(bounds, testProfile({ framePowerPercent: 50, maxS: 1 }))).toContain('M3 S0.05');
    expect(buildFrameGcode(bounds, testProfile({ framePowerPercent: 1, maxS: 1 }))).toContain('M3 S0.01');
    // Off stays off: no M3 at all.
    expect(buildFrameGcode(bounds, testProfile({ maxS: 1 })).some((l) => l.startsWith('M3'))).toBe(false);
  });

  it('traces an outline through every corner and back to the start', async () => {
    const rig = await createRig();
    const ring = [
      { x: 20, y: 30 },
      { x: 60, y: 25 },
      { x: 90, y: 50 },
      { x: 40, y: 80 },
    ];
    const lines = buildOutlineFrameGcode(ring, testProfile({ framePowerPercent: 1, maxS: 1000 }));
    expect(lines.filter((l) => l.startsWith('G0') || l.startsWith('G1'))).toEqual([
      'G0 X20 Y30',
      'G1 X60 Y25 F3000',
      'G1 X90 Y50',
      'G1 X40 Y80',
      'G1 X20 Y30',
    ]);
    expect(await rig.run(rig.runner.run(lines, { kind: 'frame' }))).toBe('completed');
    expect(rig.sim.burns).toHaveLength(4);
    for (const burn of rig.sim.burns) expect(burn).toMatchObject({ power: 10, mode: 'M3' });
    expect(rig.sim.position).toEqual({ x: 20, y: 30, z: 0 });
  });

  it('frames a rectangle exactly as before', () => {
    expect(buildFrameGcode(bounds, testProfile())).toEqual([
      'G90',
      'G21',
      'M5 S0',
      'G0 X20 Y30',
      'G1 X120 Y30 F3000 S0',
      'G1 X120 Y80',
      'G1 X20 Y80',
      'G1 X20 Y30',
      'M5 S0',
    ]);
  });
});
