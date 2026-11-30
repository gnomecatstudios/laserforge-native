import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOB_SOUNDS, playJobSound, resetJobSoundsForTest } from '$app/lib/job-sounds';

/** A stand-in AudioContext that records the oscillators a cue starts. */
class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  oscillators: Array<{ type: string; freq: number; started: number; stopped: number }> = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });

  constructor() {
    FakeAudioContext.last = this;
  }

  createOscillator() {
    const record = { type: 'sine', freq: 0, started: -1, stopped: -1 };
    this.oscillators.push(record);
    return {
      set type(v: string) {
        record.type = v;
      },
      get type() {
        return record.type;
      },
      frequency: { setValueAtTime: (f: number) => (record.freq = f) },
      connect: () => undefined,
      start: (t: number) => (record.started = t),
      stop: (t: number) => (record.stopped = t),
    };
  }

  createGain() {
    return {
      gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
      connect: () => undefined,
    };
  }
}

describe('job sounds', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetJobSoundsForTest();
    FakeAudioContext.last = null;
  });

  it('stays silent without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(() => playJobSound('start')).not.toThrow();
  });

  it('plays each cue as its notes and wakes a suspended context', () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    for (const sound of ['start', 'complete', 'stopped', 'failed'] as const) {
      playJobSound(sound);
    }
    const ctx = FakeAudioContext.last!;
    expect(ctx.resume).toHaveBeenCalled();
    const total = Object.values(JOB_SOUNDS).reduce((n, notes) => n + notes.length, 0);
    expect(ctx.oscillators).toHaveLength(total);
    for (const o of ctx.oscillators) expect(o.stopped).toBeGreaterThan(o.started);
  });

  it('tells start and finish apart: start rises, stopped falls', () => {
    const [a, b] = JOB_SOUNDS.start;
    expect(b.freq).toBeGreaterThan(a.freq);
    const [c, d] = JOB_SOUNDS.stopped;
    expect(d.freq).toBeLessThan(c.freq);
    expect(JOB_SOUNDS.failed.every((n) => n.wave === 'square')).toBe(true);
  });

  it('never throws when the audio graph fails', () => {
    class Broken extends FakeAudioContext {
      override createOscillator(): never {
        throw new Error('no audio device');
      }
    }
    vi.stubGlobal('AudioContext', Broken);
    expect(() => playJobSound('complete')).not.toThrow();
  });
});
