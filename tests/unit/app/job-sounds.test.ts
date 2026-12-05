import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JOB_SOUND_FADE_IN,
  JOB_SOUND_FADE_OUT,
  JOB_SOUND_LEVEL,
  JOB_SOUNDS,
  playJobSound,
  resetJobSoundsForTest,
} from '$app/lib/job-sounds';

/** One gain automation step: [value, time]. */
type Step = [number, number];

/** A stand-in AudioContext that records the oscillators a cue starts. */
class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  oscillators: Array<{ type: string; freq: number; started: number; stopped: number }> = [];
  /** Each note's gain automation, in the order the notes were made. */
  envelopes: Step[][] = [];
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
    const steps: Step[] = [];
    this.envelopes.push(steps);
    const record = (v: number, t: number) => void steps.push([v, t]);
    return {
      gain: {
        setValueAtTime: record,
        linearRampToValueAtTime: record,
        exponentialRampToValueAtTime: record,
      },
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

  it('plays every note at full scale and holds it, so only the system volume sets loudness', () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    for (const sound of ['start', 'complete', 'stopped', 'failed'] as const) playJobSound(sound);
    const ctx = FakeAudioContext.last!;
    expect(JOB_SOUND_LEVEL).toBe(1);
    ctx.envelopes.forEach((steps, i) => {
      const { started } = ctx.oscillators[i];
      const full = steps.filter(([v]) => v === JOB_SOUND_LEVEL).map(([, t]) => t);
      const end = steps[steps.length - 1][1];
      // Silent at both ends, so nothing clicks.
      expect(steps[0]).toEqual([0, started]);
      expect(steps[steps.length - 1][0]).toBe(0);
      // Full level from the end of the fade-in to the start of the fade-out, square waves too.
      expect(Math.max(...steps.map(([v]) => v))).toBe(JOB_SOUND_LEVEL);
      expect(Math.min(...full)).toBeCloseTo(started + JOB_SOUND_FADE_IN, 9);
      expect(Math.max(...full)).toBeCloseTo(end - JOB_SOUND_FADE_OUT, 9);
    });
  });

  it('never overlaps notes in a cue, so full-scale notes cannot add up and clip', () => {
    for (const notes of Object.values(JOB_SOUNDS)) {
      for (const note of notes) expect(note.length).toBeGreaterThan(JOB_SOUND_FADE_IN + JOB_SOUND_FADE_OUT);
      for (let i = 1; i < notes.length; i++) {
        expect(notes[i].at).toBeGreaterThanOrEqual(notes[i - 1].at + notes[i - 1].length - 1e-9);
      }
    }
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
