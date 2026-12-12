/**
 * Machine connection and job control for the UI. All machine I/O goes through the driver and the
 * job runner (SPEC §3 rule 4). Safety checks before a job follow SPEC §11.
 */
import {
  GrblConnection,
  GRBL_MOVING_STATES,
  GrblDriver,
  JobRunner,
  WebSerialTransport,
  virtualGrblTransport,
  describeAlarm,
  isManualLaserOnCommand,
  numericSetting,
  BED_SIZE_TOLERANCE_MM,
  type ConsoleEntry,
  type HandshakeResult,
  type JogDirection,
  type JobOutcome,
  type JobProgress,
  type MachineState,
  type RealtimeCommand,
  type Transport,
} from 'libopenlaser/machine';
import type { LayerStart, MachineLimits, MoveList } from 'libopenlaser/cam';
import type { Vec2 } from 'libopenlaser/geometry';
import type { Id, YAxisMapping } from 'libopenlaser/project';
import { confirm } from '$lib/ui/confirm.svelte';
import { errorMessage, reportError } from '$lib/ui/errors';
import { toast } from '$lib/ui/toasts.svelte';
import { ui } from './ui.svelte';
import { activeAccessory, setJobSettings } from 'libopenlaser/project';
import { editor } from './editor.svelte';
import { boundsKey, jobSummary, type JobSummary } from '../lib/job-summary';
import { moveAtHead, movesBefore } from '../lib/head-follow';
import { defaultMachineProfile } from 'libopenlaser/project';
import { bestGuess, detectPresets, isGenericProfileName, type DetectedPreset } from 'libopenlaser/project';
import {
  fixedBedFor,
  machinePresetName,
  presetProfileFields,
  type MachinePreset,
} from 'libopenlaser/project';
import { appendCapped, ConsoleBatcher, JobWakeLock } from './machine-support';
import { preferences } from './preferences.svelte';
import { preview } from './preview.svelte';
import { frameOptions } from './frame.svelte';
import { planFrame } from '../lib/frame-plan';
import { profiles } from './profiles.svelte';
import { currentBed } from './work-area';
import { playJobSound, type JobSound } from '../lib/job-sounds';

const CONSOLE_UI_LIMIT = 2000;

/** Statuses where the machine is moving or paused mid-motion. */
const MOVING_STATES = GRBL_MOVING_STATES;

const IDLE_STATE: MachineState = {
  connection: 'disconnected',
  firmware: null,
  status: 'Unknown',
  subState: null,
  mpos: null,
  wpos: null,
  wco: null,
  feed: 0,
  spindle: 0,
  overrides: { feed: 100, rapid: 100, spindle: 100 },
  buffer: null,
  alarm: null,
  lastError: null,
  settings: {},
  homed: false,
};

const IDLE_PROGRESS: JobProgress = {
  phase: 'idle',
  kind: 'job',
  total: 0,
  sent: 0,
  acked: 0,
  elapsedMs: 0,
  remainingMs: null,
  error: null,
  failureReason: null,
};

export type ConnectionKind = 'webserial' | 'simulator';

/** How long homing may take before Frame gives up waiting: a large bed homes slowly. */
const HOMING_TIMEOUT_MS = 30_000;
export type SafetyChoice = 'start' | 'frame' | 'cancel';

export interface SafetyRequest {
  summary: JobSummary;
  /** The first job of the session asks for the safety checks to be confirmed. */
  firstThisSession: boolean;
  /** The job outline was traced since it last changed. */
  framed: boolean;
  resolve: (choice: SafetyChoice) => void;
}

export interface DetectRequest {
  candidates: DetectedPreset[];
  best: DetectedPreset | null;
  travelX: number | null;
  travelY: number | null;
  /** Raw handshake text, shown so users can see what the controller said. */
  info: string;
  resolve: (preset: MachinePreset | null) => void;
}

const DISMISSED_KEY = 'openlaser.detect.dismissed';

function dismissedFingerprints(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

function rememberDismissed(fingerprint: string): void {
  try {
    const all = [...dismissedFingerprints(), fingerprint].slice(-20);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(all));
  } catch {
    // Storage unavailable: the question may come up again next time.
  }
}

class MachineController {
  state = $state.raw<MachineState>(IDLE_STATE);
  progress = $state.raw<JobProgress>(IDLE_PROGRESS);
  consoleEntries = $state.raw<ConsoleEntry[]>([]);
  handshake = $state.raw<HandshakeResult | null>(null);
  transportKind = $state<ConnectionKind | null>(null);
  transportLabel = $state<string | null>(null);
  connecting = $state(false);
  jogStep = $state(10);
  /** Pending "which machine is this?" question after connecting. */
  detectRequest = $state.raw<DetectRequest | null>(null);
  /** Pending pre-flight question before a job starts. */
  safetyRequest = $state.raw<SafetyRequest | null>(null);
  /** A frame (single or looping) is in progress. */
  framing = $state(false);
  /** Homing the app started (before a frame, or before or after a job) is in progress. */
  autoHoming = $state(false);
  /** Stop was pressed during that homing: it ends quietly, and the job does not start. */
  private homingStopped = false;
  /** A Frame press is planning, homing or checking the machine, and not tracing yet. */
  frameStarting = $state(false);
  /**
   * Offset of the running job or frame from the design, so the canvas can show where it burns
   * when the origin is the head or a user point. Null when nothing runs.
   */
  jobOffset = $state.raw<Vec2 | null>(null);
  /** Where each layer's lines start in the running job, for the burning-layer highlight. */
  private jobLayerStarts = $state.raw<LayerStart[]>([]);
  /** The running job's moves, to follow the head along them. Null for frames. */
  private jobMoves: MoveList | null = null;
  /** Head Y over move Y (a rotary's scale), or null when the head's Y does not follow the job. */
  private jobYScale: number | null = 1;
  /** Where the head stood when the job began, in the moves' frame: GRBL's first move starts there. */
  private jobStart: Vec2 | null = null;

  /** The layer whose lines the controller is working through, while a job runs. */
  get burningLayerId(): Id | null {
    const p = this.progress;
    if (p.kind !== 'job' || !this.jobActive) return null;
    let current: Id | null = null;
    for (const start of this.jobLayerStarts) {
      if (start.line > p.acked) break;
      current = start.layerId;
    }
    return current;
  }
  /** Planner blocks GRBL holds, learned from the largest free count a status report shows. */
  private plannerSize = 15;

  /** Lines acknowledged when the last status report with a planner count arrived. */
  private ackedAtStatus: number | null = null;
  /** The furthest line the head has reached in this run, so the estimate never steps back. */
  private burnedHigh = 0;
  /** The furthest move the head has reached in this run, when the job's moves are known. */
  private headMove = 0;

  /**
   * The line the head is burning now. GRBL acknowledges a line once it is queued, and keeps up to
   * a planner's worth of moves queued ahead, so the queued ones are taken off the acknowledged count.
   * The planner count only arrives with status reports while acks arrive between them, so the queue
   * is taken off the acknowledged count of that same report: mixing a fresh ack count with a stale
   * planner count jumped ahead and back on each report, and made the pass counter flicker.
   *
   * The queue is counted in moves, one planner block each, so lines that do not move (M5, S
   * changes) take no room in it. Once every line is acknowledged the count stops while the planner
   * still holds the last moves, a whole short layer or the last passes of one: without a planner
   * count (GRBL leaves Bf out of reports by default) the estimate froze there. So the head is also
   * followed by its reported position along the moves GRBL has taken.
   */
  private get burningLine(): number {
    const p = this.progress;
    const free = this.state.buffer?.plannerFree;
    if (free !== undefined && free > this.plannerSize) this.plannerSize = free;
    const reported = free !== undefined && this.ackedAtStatus !== null;
    const acked = reported ? Math.min(p.acked, this.ackedAtStatus!) : p.acked;
    const queued = reported ? Math.max(0, this.plannerSize - free) : this.plannerSize;
    const moves = this.jobMoves;
    let estimate: number;
    if (moves && moves.count > 0) {
      this.headMove = Math.max(this.headMove, movesBefore(moves, acked) - queued);
      const head = this.headInMoves();
      if (head) {
        const found = moveAtHead(moves, this.headMove, movesBefore(moves, p.acked), head, this.jobStart);
        if (found >= 0) this.headMove = found;
      }
      estimate = this.headMove < moves.count ? moves.line[this.headMove] : p.acked;
    } else {
      estimate = acked - queued;
    }
    this.burnedHigh = Math.max(this.burnedHigh, estimate);
    return Math.max(0, this.burnedHigh);
  }

  /** The reported head position in the running job's move coordinates, if they can be compared. */
  private headInMoves(): Vec2 | null {
    const head = this.position;
    if (!head || this.jobYScale === null) return null;
    return { x: head.x, y: head.y / this.jobYScale };
  }

  /**
   * Which pass is burning, while a job runs: within the current layer, and across the whole job.
   * Null when nothing runs or the job has only one pass in all.
   */
  get passProgress(): { pass: number; of: number; overall: number; total: number } | null {
    const p = this.progress;
    if (p.kind !== 'job' || !this.jobActive) return null;
    let total = 0;
    for (const start of this.jobLayerStarts) total += Math.max(1, start.passLines?.length ?? 1);
    if (total <= 1) return null;
    const line = this.burningLine;
    let pass = 1;
    let of = 1;
    let overall = 0;
    for (const start of this.jobLayerStarts) {
      if (start.line > line && overall > 0) break;
      const lines = start.passLines?.length ? start.passLines : [start.line];
      of = lines.length;
      pass = Math.max(1, lines.filter((l) => l <= line).length);
      overall += pass;
      // A layer still on its passes is the current one; finished layers count in full.
      if (pass < of) break;
    }
    return { pass, of, overall, total };
  }

  /** Keep tracing the outline until stopped. */
  frameLoop = $state(false);
  /** The Frame button repeats until stopped (the toggle next to it). */
  frameRepeat = $state(false);
  framePass = $state(0);
  /** Bounds of the last completed frame, to tell whether this job was framed. */
  private framedKey: string | null = null;

  connection: GrblConnection | null = null;
  driver: GrblDriver | null = null;
  runner: JobRunner | null = null;
  private unsubscribers: Array<() => void> = [];
  private consoleBatch = new ConsoleBatcher(
    (more) => (this.consoleEntries = appendCapped(this.consoleEntries, more, CONSOLE_UI_LIMIT)),
  );
  private wakeLock = new JobWakeLock();
  private safetyConfirmed = false;
  private manualLaserWarned = false;

  get connected(): boolean {
    return this.state.connection === 'connected';
  }

  get jobActive(): boolean {
    const p = this.progress.phase;
    return p === 'running' || p === 'paused' || p === 'error-hold' || p === 'stopping';
  }

  /** Work position in bed space. */
  get position(): Vec2 | null {
    const p = this.state.wpos ?? this.state.mpos;
    return p ? { x: p.x, y: p.y } : null;
  }

  get headPosition(): Vec2 | null {
    return this.connected ? this.position : null;
  }

  get limits(): MachineLimits | undefined {
    const s = this.state.settings;
    if (!Object.keys(s).length) return undefined;
    const pick = (n: number) => numericSetting(s, n) ?? undefined;
    return { maxRateX: pick(110), maxRateY: pick(111), accelX: pick(120), accelY: pick(121) };
  }

  // ------------------------------------------------------------ connection

  async connect(kind: ConnectionKind, transport?: Transport): Promise<void> {
    if (this.connected || this.connecting) return;
    let t = transport;
    try {
      if (!t) {
        if (kind === 'simulator') {
          t = virtualGrblTransport(profiles.active);
        } else {
          t = await WebSerialTransport.request();
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        // Picker closed: often because the laser was missing from it.
        toast.info('No port chosen.', {
          action: { label: 'Laser not showing up?', run: () => (ui.connectHelpOpen = true) },
        });
        return;
      }
      toast.error(`Could not open the port: ${errorMessage(error)}`);
      return;
    }

    this.connecting = true;
    const connection = new GrblConnection({ driver: { statusPollMs: preferences.value.statusPollMs } });
    const driver = connection.driver;
    this.attach(driver);
    try {
      const handshake = await connection.connect(t, profiles.active);
      this.connection = connection;
      this.driver = driver;
      this.runner = connection.runner;
      if (!this.runner) throw new Error('The machine is not connected.');
      this.unsubscribers.push(this.runner.progress.subscribe((p) => (this.progress = p)));
      this.unsubscribers.push(this.runner.onEvent((e) => this.onJobEvent(e)));
      this.handshake = handshake;
      this.transportKind = kind;
      this.transportLabel = kind === 'simulator' ? 'Virtual machine' : (t.label ?? 'USB serial');
      await this.afterHandshake(handshake);
    } catch (error) {
      this.detach();
      await driver.disconnect().catch(() => undefined);
      toast.error(`Could not connect: ${errorMessage(error)}`);
    } finally {
      this.connecting = false;
    }
  }

  /** Reconnects to a port granted earlier, without the picker. */
  async reconnect(): Promise<void> {
    const [port] = await WebSerialTransport.grantedPorts();
    if (port) await this.connect('webserial', port);
    else await this.connect('webserial');
  }

  async hasGrantedPort(): Promise<boolean> {
    return (await WebSerialTransport.grantedPorts()).length > 0;
  }

  private attach(driver: GrblDriver): void {
    this.unsubscribers.push(driver.state.subscribe((s) => this.onState(s)));
    this.unsubscribers.push(driver.onConsole((entry) => this.queueConsole(entry)));
  }

  private detach(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers = [];
    this.connection = null;
    this.driver = null;
    this.runner = null;
    this.handshake = null;
    this.transportKind = null;
    this.transportLabel = null;
    this.state = IDLE_STATE;
    this.progress = IDLE_PROGRESS;
    void this.wakeLock.release();
  }

  async disconnect(): Promise<void> {
    if (this.jobActive) {
      const ok = await confirm({
        title: 'Disconnect during a job?',
        message: 'The job stops and the laser halts.',
        confirmLabel: 'Stop and disconnect',
        tone: 'danger',
      });
      if (!ok) return;
      await this.stop();
    }
    const driver = this.driver;
    this.detach();
    await driver?.disconnect().catch((error: unknown) => reportError(error, 'Disconnect'));
  }

  private onState(s: MachineState): void {
    const wasConnected = this.state.connection === 'connected';
    if (s.buffer?.plannerFree !== undefined) this.ackedAtStatus = this.progress.acked;
    this.state = s;
    if (wasConnected && s.connection === 'disconnected' && this.driver) {
      toast.error('The machine disconnected.');
      this.detach();
    }
  }

  private async afterHandshake(h: HandshakeResult): Promise<void> {
    toast.success(
      `Connected to ${h.firmware.name === 'grbl' ? 'GRBL' : h.firmware.name} ${h.firmware.version}`,
    );
    const travelX = numericSetting(h.settings, 130);
    const travelY = numericSetting(h.settings, 131);
    const identified = await this.identifyMachine(travelX, travelY);
    const profile = profiles.active;
    const maxS = numericSetting(h.settings, 30);
    if (maxS && maxS !== profile.maxS) await profiles.save({ ...profiles.active, maxS });
    const mismatch =
      travelX !== null &&
      travelY !== null &&
      (Math.abs(travelX - profile.bedWidth) > BED_SIZE_TOLERANCE_MM ||
        Math.abs(travelY - profile.bedHeight) > BED_SIZE_TOLERANCE_MM);
    // A machine whose case fixes its bed keeps it: more travel than that is the controller's stock
    // $130/$131, not the machine, so offer to correct the controller instead.
    const fixed = fixedBedFor(profiles.active);
    if (
      fixed &&
      travelX !== null &&
      travelY !== null &&
      (travelX > fixed.width + BED_SIZE_TOLERANCE_MM || travelY > fixed.height + BED_SIZE_TOLERANCE_MM)
    ) {
      this.warnTravelPastBed(travelX, travelY, fixed);
    } else if (mismatch && !identified) {
      const ok = await confirm({
        title: 'Update the bed size?',
        message: `The machine reports ${travelX} × ${travelY} mm of travel. Your profile says ${profile.bedWidth} × ${profile.bedHeight} mm.`,
        confirmLabel: 'Use machine size',
        cancelLabel: 'Keep profile',
      });
      if (ok) await profiles.save({ ...profiles.active, bedWidth: travelX, bedHeight: travelY });
    }
    if (h.laserModeOff && profiles.active.laserModeRequired) {
      toast.warning('Laser mode is off ($32=0). The laser stays on during travel moves.', {
        duration: 0,
        action: { label: 'Enable $32=1', run: () => void this.enableLaserMode() },
      });
    }
  }

  /** Text the controller sent while connecting: welcome line, [VER:…] build info, [OPT:…], messages. */
  private handshakeText(): string {
    const entries = this.driver?.console.entries() ?? [];
    return entries
      .filter(
        (e) =>
          e.direction === 'received' &&
          (e.kind === 'welcome' || e.kind === 'feedback' || e.kind === 'unknown'),
      )
      .map((e) => e.text)
      .join('\n');
  }

  /**
   * Asks which machine this is when the profile is generic, or when the controller looks like a
   * different preset. Returns true when the user picked a machine (its size is then settled).
   */
  private async identifyMachine(travelX: number | null, travelY: number | null): Promise<boolean> {
    if (this.transportKind === 'simulator') return false;
    const info = this.handshakeText();
    const candidates = detectPresets({ text: info, travelX, travelY });
    const best = bestGuess(candidates);
    const active = profiles.active;
    const generic = isGenericProfileName(active.name);
    if (!generic && (!best || machinePresetName(best.preset) === active.name)) return false;
    const fingerprint = `${active.id}|${travelX}|${travelY}|${info.length}`;
    if (!generic && dismissedFingerprints().has(fingerprint)) return false;

    const chosen = await new Promise<MachinePreset | null>((resolve) => {
      this.detectRequest = { candidates, best, travelX, travelY, info, resolve };
    });
    this.detectRequest = null;
    if (!chosen) {
      rememberDismissed(fingerprint);
      return false;
    }
    const name = machinePresetName(chosen);
    const existing = profiles.list.find((p) => p.name === name);
    // The controller's own travel is the truth for soft limits; the preset fills the rest. A
    // machine whose case fixes its bed never grows past it (profiles.save holds it there).
    const size = travelX && travelY ? { bedWidth: travelX, bedHeight: travelY } : {};
    if (existing) {
      await profiles.save({ ...existing, ...size });
      await profiles.activate(existing.id);
    } else {
      const profile = defaultMachineProfile({ ...presetProfileFields(chosen), ...size });
      await profiles.save(profile);
      await profiles.activate(profile.id);
    }
    toast.success(`Machine set to ${name}`);
    return true;
  }

  /** The controller reports more travel than the machine's fixed bed; the profile keeps the bed. */
  private warnTravelPastBed(travelX: number, travelY: number, bed: { width: number; height: number }): void {
    toast.warning(
      `The controller's travel ($130/$131) is ${travelX} × ${travelY} mm, but the ${profiles.active.name} bed is ${bed.width} × ${bed.height} mm. The profile stays at ${bed.width} × ${bed.height}.`,
      { duration: 0, action: { label: 'Fix controller', run: () => void this.writeTravel(bed) } },
    );
  }

  /** Writes a bed size to $130/$131, which GRBL's homing and soft limits use. */
  async writeTravel(bed: { width: number; height: number }): Promise<boolean> {
    const ok = await confirm({
      title: 'Set the controller travel?',
      message: `This writes $130=${bed.width} and $131=${bed.height} to the controller, so its homing and soft limits match the ${bed.width} × ${bed.height} mm bed.`,
      confirmLabel: 'Set travel',
    });
    if (!ok || !this.driver) return false;
    try {
      await this.driver.writeSetting(130, String(bed.width));
      await this.driver.writeSetting(131, String(bed.height));
      toast.success(`Controller travel set to ${bed.width} × ${bed.height} mm`);
      return true;
    } catch (error) {
      toast.error(`Could not set the travel: ${errorMessage(error)}`);
      return false;
    }
  }

  async enableLaserMode(): Promise<boolean> {
    const ok = await confirm({
      title: 'Enable laser mode?',
      message:
        'This writes $32=1 to the controller. In laser mode GRBL turns the laser off during travel moves and keeps motion smooth through power changes.',
      confirmLabel: 'Enable laser mode',
    });
    if (!ok || !this.driver) return false;
    try {
      await this.driver.writeSetting(32, '1');
      toast.success('Laser mode enabled');
      return true;
    } catch (error) {
      toast.error(`Could not enable laser mode: ${errorMessage(error)}`);
      return false;
    }
  }

  // ------------------------------------------------------------ console

  private queueConsole(entry: ConsoleEntry): void {
    // Batched: status reports arrive every 100–200 ms.
    this.consoleBatch.push(entry);
  }

  clearConsole(): void {
    this.driver?.console.clear();
    this.consoleEntries = [];
  }

  async sendManual(line: string): Promise<void> {
    const driver = this.driver;
    if (!driver) return;
    if (!this.manualLaserWarned && isManualLaserOnCommand(line, this.state.spindle)) {
      const ok = await confirm({
        title: 'Turn the laser on?',
        message: `"${line}" fires the laser. Wear eye protection and keep the beam on the material.`,
        confirmLabel: 'Send',
        tone: 'danger',
      });
      if (!ok) return;
      this.manualLaserWarned = true;
    }
    try {
      const result = await driver.sendCommand(line);
      if (!result.ok) toast.error(`${line}: ${result.message}`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  // ------------------------------------------------------------ motion

  private guard(): GrblDriver | null {
    if (!this.driver || this.jobActive) return null;
    return this.driver;
  }

  async jog(dx: number, dy: number): Promise<void> {
    const driver = this.guard();
    if (!driver) return;
    try {
      await driver.jog({ x: dx, y: dy }, profiles.active.defaultJogSpeed);
    } catch (error) {
      toast.error(`Jog failed: ${errorMessage(error)}`);
    }
  }

  startContinuousJog(dx: number, dy: number): void {
    const driver = this.guard();
    if (!driver) return;
    const direction: JogDirection = {};
    if (dx) direction.x = dx > 0 ? 1 : -1;
    if (dy) direction.y = dy > 0 ? 1 : -1;
    driver
      .startContinuousJog(direction, profiles.active.defaultJogSpeed)
      .catch((error: unknown) => toast.error(`Jog failed: ${errorMessage(error)}`));
  }

  cancelJog(): void {
    this.driver?.cancelJog();
  }

  async home(): Promise<void> {
    const driver = this.guard();
    if (!driver) return;
    try {
      await driver.home();
    } catch (error) {
      toast.error(`Homing failed: ${errorMessage(error)}`);
    }
  }

  async unlock(): Promise<void> {
    if (!this.driver) return;
    try {
      await this.driver.unlock();
    } catch (error) {
      toast.error(`Unlock failed: ${errorMessage(error)}`);
    }
  }

  /** Sets the project's user origin to the current head position. The Job origin row shows it. */
  setUserOriginHere(): void {
    const position = this.position;
    if (!position || !editor.project) return;
    editor.commit((p) => setJobSettings(p, { userOrigin: position }));
  }

  /** Moves to the user origin with the laser off. */
  async goToOrigin(): Promise<void> {
    const target = editor.project?.jobSettings.userOrigin;
    if (!target) return;
    const driver = this.guard();
    if (!driver) return;
    const feed = profiles.active.defaultJogSpeed;
    await this.sendManual(`$J=G90 G21 X${target.x.toFixed(3)} Y${target.y.toFixed(3)} F${Math.round(feed)}`);
  }

  realtime(cmd: RealtimeCommand): void {
    this.driver?.realtime(cmd);
  }

  // ------------------------------------------------------------ jobs

  private async preflight(): Promise<boolean> {
    if (!this.driver || !this.runner) {
      toast.error('Connect a machine first.');
      return false;
    }
    if (this.state.alarm) {
      toast.error(
        `The machine is in alarm: ${describeAlarm(this.state.alarm.code).name}. Unlock or home it first.`,
      );
      return false;
    }
    if (this.state.status !== 'Idle') {
      toast.error(`The machine is ${this.state.status}. Wait until it is Idle.`);
      return false;
    }
    return true;
  }

  /**
   * Traces the job outline. With `loop`, it keeps tracing until Stop (or "Stop framing"), so you can
   * walk to the machine and line things up. Each pass is its own mini-job through the runner, so
   * Stop behaves exactly as during a job. Stopping a frame then homes the machine.
   */
  async frame(options: { loop?: boolean; wholeJob?: boolean } = {}): Promise<void> {
    if (this.framing || this.frameStarting) return;
    // Busy from the press itself, so a second click cannot start another frame meanwhile.
    this.frameStarting = true;
    let prepared: Awaited<ReturnType<typeof this.prepareFrame>>;
    try {
      prepared = await this.prepareFrame(options.wholeJob ?? false);
      if (prepared) this.framing = true;
    } finally {
      this.frameStarting = false;
    }
    if (!prepared) return;
    const { job, bounds, plan } = prepared;
    this.frameLoop = options.loop ?? false;
    this.framePass = 0;
    let outcome: JobOutcome | null;
    try {
      do {
        this.framePass++;
        outcome = await this.run(plan.lines, 'frame', { offset: job.offset });
        if (outcome !== 'completed') break;
        // Only a frame of the whole job counts as "framed" in the pre-flight.
        if (plan.wholeJob) this.framedKey = boundsKey(bounds);
        // The machine reports Idle a moment after the last move; wait for it before the next pass.
        if (this.frameLoop) await this.waitForIdle();
      } while (this.frameLoop && this.connected && !this.state.alarm);
    } finally {
      this.framing = false;
      this.frameLoop = false;
    }
    // Stopping a frame homes the machine, ready for the job: Stop (whose reset out of the hold
    // usually leaves GRBL in ALARM:3 with its position lost), or "Stop after this pass" on a
    // repeating frame. A single frame that ends on its own, or a failed one, stays put.
    const stopped =
      outcome === 'aborted' || (options.loop === true && outcome === 'completed' && !this.state.alarm);
    if (stopped && this.connected && this.canAutoHome()) await this.autoHome();
  }

  /**
   * Everything a Frame press does before tracing: plans the frame, homes if asked to, then runs
   * the pre-flight. Planning comes first, so an empty design does not home, and once homed the
   * frame starts at once. Null when the frame should not run (the reason is already shown).
   */
  private async prepareFrame(wholeJob: boolean) {
    const job = await preview.ensure();
    const bounds = job?.bounds ?? null;
    if (!job || !bounds) {
      toast.warning('Nothing to frame yet.');
      return null;
    }
    // The selected objects or the whole job, as a box or an outline (see frame-plan.ts).
    const selection = wholeJob ? null : frameOptions.selection;
    const plan = planFrame(job, profiles.active, frameOptions.shape, selection, currentBed());
    if ('error' in plan) {
      toast.warning(plan.error);
      return null;
    }
    // Home before the pre-flight: at power-up GRBL with homing on sits in Alarm, which the
    // pre-flight refuses. At most once per press: a repeating frame does not home between passes.
    if (!(await this.homeIfNeeded())) return null;
    if (!(await this.preflight())) return null;
    return { job, bounds, plan };
  }

  /**
   * Homes the machine before a frame when it has not homed since it connected or reset, the job
   * is placed in machine coordinates (Absolute origin, or a G-code file) and the firmware homes
   * ($22=1). Once homed, frames start at once. True when there was nothing to do or homing ended
   * Idle with no alarm.
   */
  private async homeIfNeeded(): Promise<boolean> {
    if (this.state.homed) return true;
    const absolute = editor.gcode !== null || editor.project?.jobSettings.origin === 'absolute';
    if (!absolute || !this.canAutoHome()) return true;
    return this.autoHome();
  }

  /**
   * The app may home on its own: the firmware homes ($22=1) and no rotary is fitted. A rotary
   * takes the Y axis's place, with no limit switch, and its object sits under the head where it
   * was set up: homing would turn it, or move the head away from it.
   */
  private canAutoHome(): boolean {
    if (numericSetting(this.state.settings, 22) !== 1) return false;
    return activeAccessory(profiles.active, editor.project?.jobSettings)?.kind !== 'rotary';
  }

  /** Runs a homing cycle and waits for Idle. True when it ended Idle with no alarm. */
  private async autoHome(): Promise<boolean> {
    // Not connected: the pre-flight that follows says so.
    const driver = this.driver;
    if (!driver) return true;
    if (this.autoHoming || this.jobActive) return false;
    this.autoHoming = true;
    this.homingStopped = false;
    try {
      // GRBL takes $H when Idle or in Alarm (as Stop often leaves it), not while moves are still
      // finishing.
      await this.waitForIdle(3000, true);
      toast.info('Homing…');
      await driver.home();
      // The controller reports Idle a moment after the homing cycle ends.
      await this.waitForIdle(HOMING_TIMEOUT_MS);
    } catch (error) {
      if (!this.homingStopped) toast.error(`Homing failed: ${errorMessage(error)}`);
      return false;
    } finally {
      this.autoHoming = false;
    }
    if (this.homingStopped) return false;
    if (this.state.status !== 'Idle' || this.state.alarm) {
      toast.error('Homing did not finish. Check the limit switches, then home or unlock the machine.');
      return false;
    }
    return true;
  }

  /** Ends a framing loop after the current pass. Stop halts it at once. */
  stopFramingLoop(): void {
    this.frameLoop = false;
  }

  /** Waits for Idle, or with `orAlarm` for Alarm too, up to the timeout. */
  private async waitForIdle(timeoutMs = 3000, orAlarm = false): Promise<void> {
    const start = Date.now();
    const settled = () => this.state.status === 'Idle' || (orAlarm && this.state.status === 'Alarm');
    while (this.connected && !settled() && Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async startJob(): Promise<void> {
    if (!(await this.preflight())) return;
    const job = await preview.ensure();
    if (!job) {
      toast.error(preview.error ?? 'The job could not be compiled.');
      return;
    }
    if (job.lines.length === 0) {
      toast.warning('The job is empty. Turn on output for a layer with objects.');
      return;
    }
    // A job that leaves the bed would drive the head into the machine's frame: no Start anyway.
    const outside = job.warnings.find((w) => w.code === 'out-of-bounds');
    if (outside) {
      const fix = editor.gcode
        ? 'Check that the file was made for this machine and its bed size.'
        : 'Move the design onto the bed before starting.';
      toast.error(`${outside.message} ${fix}`);
      return;
    }
    const blocking = job.warnings.filter((w) => w.blocking);
    if (blocking.length) {
      const ok = await confirm({
        title: 'Start with warnings?',
        message: blocking.map((w) => `• ${w.message}`).join('\n'),
        confirmLabel: 'Start anyway',
        tone: 'danger',
      });
      if (!ok) return;
    }
    const origin = editor.project?.jobSettings.origin;
    if (origin === 'user-origin' && !editor.project?.jobSettings.userOrigin) {
      toast.error('Set a user origin first.');
      return;
    }
    // Machines that home are homed before and after every job; this asks only when that is off.
    const autoHome = this.canAutoHome();
    if (
      !autoHome &&
      (origin === 'absolute' || editor.gcode) &&
      !this.state.homed &&
      numericSetting(this.state.settings, 22) === 1
    ) {
      const ok = await confirm({
        title: 'Machine not homed',
        message: 'Absolute positions assume a homed machine. Start anyway?',
        confirmLabel: 'Start anyway',
      });
      if (!ok) return;
    }
    if (
      profiles.active.laserModeRequired &&
      this.state.settings[32] !== undefined &&
      this.state.settings[32] !== '1'
    ) {
      const fixed = await this.enableLaserMode();
      if (!fixed) {
        toast.warning('Without laser mode ($32=1) the laser stays on during travel moves.');
        return;
      }
    }
    // Every start shows the pre-flight: hazards plus what is about to burn (SPEC §11.7, stricter).
    const choice = await new Promise<SafetyChoice>((resolve) => {
      this.safetyRequest = {
        summary: jobSummary(job, editor.project),
        firstThisSession: !this.safetyConfirmed,
        framed: this.framedKey === boundsKey(job.bounds),
        resolve,
      };
    });
    this.safetyRequest = null;
    if (choice === 'frame') {
      await this.frame({ wholeJob: true });
      return;
    }
    if (choice !== 'start') return;
    this.safetyConfirmed = true;
    // Home first, so the job burns where it shows on the bed even if the head was bumped or
    // lost steps. Only after the safety check: the head moves once the user has confirmed.
    if (autoHome && !(await this.autoHome())) return;
    const outcome = await this.run(job.lines, 'job', {
      estimatedSeconds: job.stats?.estimatedSeconds,
      offset: job.offset,
      layerStarts: job.layerStarts,
      moves: job.moves,
      yAxis: job.yAxis,
    });
    // Home again once the job has finished, ready for the next. Not after Stop or a failure:
    // the head stays where it stopped so the user can see why.
    if (autoHome && outcome === 'completed' && this.connected) await this.autoHome();
  }

  private async run(
    lines: string[],
    kind: 'job' | 'frame',
    job: {
      estimatedSeconds?: number;
      offset?: Vec2;
      layerStarts?: LayerStart[];
      /** The job's moves in line order, to follow the head along them. */
      moves?: MoveList;
      yAxis?: YAxisMapping | null;
    } = {},
  ): Promise<JobOutcome | null> {
    const runner = this.runner;
    if (!runner) return null;
    const { estimatedSeconds, offset, layerStarts = [], moves, yAxis } = job;
    this.jobOffset = offset ?? null;
    this.jobLayerStarts = layerStarts;
    this.jobMoves = moves ?? null;
    // An A-axis rotary turns the work instead of moving Y, so the reported Y says nothing.
    this.jobYScale = yAxis?.letter === 'A' ? null : yAxis?.scale || 1;
    this.jobStart = moves ? this.headInMoves() : null;
    this.ackedAtStatus = null;
    this.burnedHigh = 0;
    this.headMove = 0;
    if (kind === 'job') await this.wakeLock.acquire();
    try {
      const outcome = await runner.run(lines, {
        kind,
        errorPolicy: preferences.value.errorPolicy,
        estimatedSeconds,
      });
      if (kind === 'job' && outcome === 'completed') toast.success('Job complete');
      return outcome;
    } catch (error) {
      toast.error(errorMessage(error));
      return null;
    } finally {
      this.jobOffset = null;
      this.jobLayerStarts = [];
      this.jobMoves = null;
      await this.wakeLock.release();
    }
  }

  /** Kind of the run in progress, so only real jobs chime (a looping frame would beep every pass). */
  private runKind: 'job' | 'frame' | null = null;

  private onJobEvent(event: Parameters<Parameters<JobRunner['onEvent']>[0]>[0]): void {
    switch (event.type) {
      case 'started':
        this.runKind = event.kind;
        this.chime('start');
        break;
      case 'completed':
        this.chime('complete');
        this.runKind = null;
        break;
      case 'failed':
        toast.error(`Job failed: ${event.reason}`, { duration: 0 });
        this.chime('failed');
        this.runKind = null;
        break;
      case 'aborted':
        toast.info('Job stopped');
        this.chime('stopped');
        this.runKind = null;
        break;
    }
  }

  /** Job start and stop sounds (Preferences → Job sounds). */
  private chime(sound: JobSound): void {
    if (this.runKind === 'job' && preferences.value.jobSounds) playJobSound(sound);
  }

  pause(): void {
    this.runner?.pause();
  }

  resume(): void {
    this.runner?.resume();
  }

  continueAfterError(): void {
    this.runner?.continueAfterError();
  }

  /** Something is moving or held, so Stop has work to do. */
  get canStop(): boolean {
    if (!this.connected) return false;
    if (this.jobActive || this.framing) return true;
    return MOVING_STATES.has(this.state.status);
  }

  /** Stop: no confirmation, it must be instant (SPEC §9.6, §11). */
  async stop(): Promise<void> {
    this.frameLoop = false;
    if (this.autoHoming) this.homingStopped = true;
    // Jobs stop through the runner; a jog is cancelled; other motion is held, then reset.
    await this.connection?.stop().catch((error: unknown) => reportError(error, 'Stop'));
  }

  /** Resumes a hold that did not come from a job (machine button, door, earlier pause). */
  resumeHold(): void {
    this.driver?.realtime('cycle-start');
  }

  /** Clears a hold by resetting the controller: queued motion is dropped. */
  async clearHold(): Promise<void> {
    await this.driver?.softReset('user').catch((error: unknown) => reportError(error, 'Reset'));
  }

  /** beforeunload during a job: hold motion while the browser asks to leave. */
  pauseForUnload(): void {
    this.runner?.pause();
  }

  async onVisibilityChange(): Promise<void> {
    await this.wakeLock.onVisibilityChange();
  }
}

export const machine = new MachineController();

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => void machine.onVisibilityChange());
}
