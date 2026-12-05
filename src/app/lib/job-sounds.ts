/**
 * Short chimes for the job lifecycle, synthesised with Web Audio so they need no sound files and
 * work offline. Start rises, a finished job plays a bright three-note arpeggio, a stop falls, and
 * a failure is a low double buzz, so each can be told apart from across the room.
 *
 * Every note plays at full scale and holds it, so cues are as loud as the computer's volume
 * allows and that volume alone sets how loud they are. Notes in a cue never overlap, so they
 * never add up past full scale and clip.
 */

export type JobSound = 'start' | 'complete' | 'stopped' | 'failed';

interface Note {
  /** Hz. */
  freq: number;
  /** Seconds after the cue starts. */
  at: number;
  /** Seconds, fades included. A note ends at or before the next one starts. */
  length: number;
  wave?: OscillatorType;
}

export const JOB_SOUNDS: Record<JobSound, Note[]> = {
  // A4 → E5: a rising fifth, "here we go".
  start: [
    { freq: 440, at: 0, length: 0.13 },
    { freq: 659.25, at: 0.13, length: 0.22 },
  ],
  // C5 E5 G5 C6: a bright major arpeggio, "done".
  complete: [
    { freq: 523.25, at: 0, length: 0.12 },
    { freq: 659.25, at: 0.12, length: 0.12 },
    { freq: 783.99, at: 0.24, length: 0.12 },
    { freq: 1046.5, at: 0.36, length: 0.32 },
  ],
  // E5 → A4: the start cue reversed, "stopped".
  stopped: [
    { freq: 659.25, at: 0, length: 0.13 },
    { freq: 440, at: 0.13, length: 0.26 },
  ],
  // Two low buzzes, "something went wrong".
  failed: [
    { freq: 220, at: 0, length: 0.18, wave: 'square' },
    { freq: 196, at: 0.24, length: 0.3, wave: 'square' },
  ],
};

/** Full scale: the loudest level the app can hand the system, for every note and wave. */
export const JOB_SOUND_LEVEL = 1;
/** Seconds to fade each note in and out, so it starts and stops without a click. */
export const JOB_SOUND_FADE_IN = 0.01;
export const JOB_SOUND_FADE_OUT = 0.04;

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
      const t0 = start + note.at;
      const t1 = t0 + note.length;
      // Fade in, hold full level, fade out: loud for the whole note, with no click at either end.
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(JOB_SOUND_LEVEL, t0 + JOB_SOUND_FADE_IN);
      gain.gain.setValueAtTime(JOB_SOUND_LEVEL, t1 - JOB_SOUND_FADE_OUT);
      gain.gain.linearRampToValueAtTime(0, t1);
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
