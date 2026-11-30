/**
 * Short chimes for the job lifecycle, synthesised with Web Audio so they need no sound files and
 * work offline. Start rises, a finished job plays a bright three-note arpeggio, a stop falls, and
 * a failure is a low double buzz, so each can be told apart from across the room.
 */

export type JobSound = 'start' | 'complete' | 'stopped' | 'failed';

interface Note {
  /** Hz. */
  freq: number;
  /** Seconds after the cue starts. */
  at: number;
  /** Seconds. */
  length: number;
  wave?: OscillatorType;
}

export const JOB_SOUNDS: Record<JobSound, Note[]> = {
  // A4 → E5: a rising fifth, "here we go".
  start: [
    { freq: 440, at: 0, length: 0.14 },
    { freq: 659.25, at: 0.13, length: 0.22 },
  ],
  // C5 E5 G5 C6: a bright major arpeggio, "done".
  complete: [
    { freq: 523.25, at: 0, length: 0.14 },
    { freq: 659.25, at: 0.12, length: 0.14 },
    { freq: 783.99, at: 0.24, length: 0.14 },
    { freq: 1046.5, at: 0.36, length: 0.32 },
  ],
  // E5 → A4: the start cue reversed, "stopped".
  stopped: [
    { freq: 659.25, at: 0, length: 0.14 },
    { freq: 440, at: 0.13, length: 0.26 },
  ],
  // Two low buzzes, "something went wrong".
  failed: [
    { freq: 220, at: 0, length: 0.18, wave: 'square' },
    { freq: 196, at: 0.24, length: 0.3, wave: 'square' },
  ],
};

/** Peak loudness, 0–1. Quiet enough not to startle, loud enough to hear over a fan. */
const VOLUME = 0.18;
/** Square waves sound much louder than sines at the same gain. */
const SQUARE_SCALE = 0.35;

type AudioContextConstructor = new () => AudioContext;

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (context) return context;
  const g = globalThis as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    context = null;
  }
  return context;
}

/**
 * Plays a cue. Never throws: a browser without Web Audio, or one that blocks audio before the
 * page has been clicked, simply stays silent.
 */
export function playJobSound(sound: JobSound): void {
  const ctx = audioContext();
  if (!ctx) return;
  try {
    // Contexts start suspended until the page has had a click; jobs always start from one.
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const start = ctx.currentTime + 0.02;
    for (const note of JOB_SOUNDS[sound]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.wave ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, start + note.at);
      const peak = VOLUME * (osc.type === 'square' ? SQUARE_SCALE : 1);
      const t0 = start + note.at;
      const t1 = t0 + note.length;
      // Quick attack and an exponential tail, so notes don't click.
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.02);
    }
  } catch {
    // Audio is a nicety; a job must never fail because of it.
  }
}

/** For tests: forget the shared context so a fresh mock is picked up. */
export function resetJobSoundsForTest(): void {
  context = null;
}
