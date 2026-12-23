/**
 * PR-18: offline test-pack conductor state machine.
 *
 * Zero dependencies and no DOM access, so it runs in Node tests. Time is
 * injected (`now`) and advanced with `tick(nowMs)`, which keeps jitter handling
 * deterministic. The UI drives it from a setInterval; tests drive it by hand.
 *
 * The eight Full Loop maneuvers stay in their documented order
 * (docs/04-ALGORITHMS-AND-TESTPACK.md), wrapped by `Arm & takeoff` and
 * `Disarm & save log`.
 */

export type ConductorStatus = 'idle' | 'running' | 'paused' | 'finished';
export type ConductorCueType = 'step_start' | 'countdown_tick' | 'finished' | 'stopped';
export type ConductorPresetId = 'race5' | 'tinywhoop1s';

export interface ConductorStep {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  /** Safe floor for an edited duration. */
  readonly minSec: number;
}

export interface ConductorPreset {
  readonly id: ConductorPresetId;
  readonly label: string;
  readonly summary: string;
  readonly safetyNote: string | null;
  readonly steps: readonly ConductorStep[];
  readonly defaultSec: Readonly<Record<string, number>>;
}

export interface ConductorCue {
  readonly type: ConductorCueType;
  readonly stepIndex: number;
  readonly stepId: string | null;
  readonly stepLabel: string | null;
  readonly countdownSec: number | null;
  readonly atSec: number;
}

export interface ConductorOptions {
  now?: () => number;
}

const TEST_PACK_STEPS: readonly ConductorStep[] = [
  {
    id: 'arm-takeoff',
    label: 'Arm & takeoff',
    hint: 'Arm, check modes, and take off to a stable hover at 2-3 m.',
    minSec: 3,
  },
  {
    id: 'hover',
    label: 'Hover',
    hint: 'Hold a steady hover. Correct gently, no big inputs.',
    minSec: 3,
  },
  {
    id: 'slow-throttle-sweeps',
    label: 'Slow throttle sweeps',
    hint: 'Sweep throttle slowly up and down. Keep it smooth.',
    minSec: 4,
  },
  {
    id: 'snap-rolls',
    label: 'Snap rolls',
    hint: 'Sharp roll flicks, then return to level.',
    minSec: 3,
  },
  {
    id: 'snap-flips',
    label: 'Snap flips',
    hint: 'Sharp pitch flips. Small, crisp inputs.',
    minSec: 3,
  },
  {
    id: 'yaw-spins',
    label: 'Yaw spins',
    hint: 'Full yaw one way, then the other. Hold altitude.',
    minSec: 3,
  },
  {
    id: 'punch-outs',
    label: 'Punch-outs',
    hint: 'Punch throttle, climb, then settle. Watch altitude.',
    minSec: 4,
  },
  {
    id: 'split-s',
    label: 'Split-S',
    hint: 'Climb, roll, pull through, and exit level. Keep it high.',
    minSec: 4,
  },
  {
    id: 'land',
    label: 'Land',
    hint: 'Fly back, line up, and touch down gently.',
    minSec: 3,
  },
  {
    id: 'disarm-save',
    label: 'Disarm & save log',
    hint: 'Disarm. Save the .bbl and capture `diff all`.',
    minSec: 2,
  },
];

const RACE_5_PRESET: ConductorPreset = {
  id: 'race5',
  label: '5" Race (~75s)',
  summary: 'Standard outdoor 5-inch pack. About 75 seconds.',
  safetyNote: null,
  steps: TEST_PACK_STEPS,
  defaultSec: {
    'arm-takeoff': 5,
    hover: 6,
    'slow-throttle-sweeps': 10,
    'snap-rolls': 8,
    'snap-flips': 8,
    'yaw-spins': 8,
    'punch-outs': 10,
    'split-s': 10,
    land: 6,
    'disarm-save': 4,
  },
};

const TINYWHOOP_1S_PRESET: ConductorPreset = {
  id: 'tinywhoop1s',
  label: '1S TinyWhoop (~55s)',
  summary: 'Short indoor pack. About 55 seconds.',
  safetyNote:
    'Indoor whoop: mind the ceiling and people. Keep Punch-outs and Split-S shallow.',
  steps: TEST_PACK_STEPS,
  defaultSec: {
    'arm-takeoff': 4,
    hover: 5,
    'slow-throttle-sweeps': 7,
    'snap-rolls': 5,
    'snap-flips': 5,
    'yaw-spins': 5,
    'punch-outs': 8,
    'split-s': 8,
    land: 4,
    'disarm-save': 4,
  },
};

export const CONDUCTOR_PRESETS: readonly ConductorPreset[] = [
  RACE_5_PRESET,
  TINYWHOOP_1S_PRESET,
];

export function conductorPresetById(id: ConductorPresetId): ConductorPreset {
  return id === 'tinywhoop1s' ? TINYWHOOP_1S_PRESET : RACE_5_PRESET;
}

/** Finite, non-negative, rounded to 0.1 s, never below the step's safe floor. */
export function clampStepDuration(value: number, minSec: number): number {
  const floor = Number.isFinite(minSec) ? Math.max(0, minSec) : 0;
  if (!Number.isFinite(value)) return floor;
  return Math.max(floor, Math.round(Math.max(0, value) * 10) / 10);
}

export function formatConductorClock(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function formatChecklistText(
  preset: ConductorPreset,
  durationsSec?: readonly number[],
): string {
  const durations = preset.steps.map((step, index) =>
    clampStepDuration(durationsSec?.[index] ?? preset.defaultSec[step.id] ?? step.minSec, step.minSec),
  );
  const total = durations.reduce((sum, value) => sum + value, 0);
  const lines = [
    `PilotTune test pack - ${preset.label}`,
    `Total: ${formatConductorClock(total)}`,
    '',
  ];
  preset.steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.label} - ${formatConductorClock(durations[index] ?? step.minSec)}`);
    lines.push(`   ${step.hint}`);
  });
  if (preset.safetyNote !== null) {
    lines.push('', `Safety: ${preset.safetyNote}`);
  }
  lines.push('', 'After landing: load the .bbl and `diff all` into Full Loop.');
  return lines.join('\n');
}

export class Conductor {
  readonly preset: ConductorPreset;
  private readonly now: () => number;
  private readonly durations: number[];
  private statusValue: ConductorStatus = 'idle';
  private index = 0;
  private elapsedInStep = 0;
  private anchorMs: number | null = null;
  private lastCountdown = Number.POSITIVE_INFINITY;
  private events: ConductorCue[] = [];

  constructor(preset: ConductorPreset, options: ConductorOptions = {}) {
    this.preset = preset;
    this.now = options.now ?? (() => Date.now());
    this.durations = preset.steps.map((step) =>
      clampStepDuration(preset.defaultSec[step.id] ?? step.minSec, step.minSec),
    );
  }

  get status(): ConductorStatus {
    return this.statusValue;
  }

  get stepIndex(): number {
    return this.index;
  }

  get currentStep(): ConductorStep | null {
    return this.preset.steps[this.index] ?? null;
  }

  get nextStep(): ConductorStep | null {
    return this.preset.steps[this.index + 1] ?? null;
  }

  get durationsSec(): readonly number[] {
    return [...this.durations];
  }

  get remainingStepSec(): number {
    return Math.max(0, this.stepDuration(this.index) - this.elapsedInStep);
  }

  get totalElapsedSec(): number {
    let sum = 0;
    for (let i = 0; i < this.index; i += 1) sum += this.stepDuration(i);
    return sum + Math.min(this.elapsedInStep, this.stepDuration(this.index));
  }

  get totalDurationSec(): number {
    return this.durations.reduce((sum, value) => sum + value, 0);
  }

  get progressPct(): number {
    const total = this.totalDurationSec;
    if (total <= 0) return 0;
    return Math.min(100, Math.max(0, (this.totalElapsedSec / total) * 100));
  }

  start(): void {
    if (this.statusValue === 'running') return;
    if (this.statusValue === 'paused') {
      this.resume();
      return;
    }
    if (this.statusValue === 'finished') {
      this.index = 0;
      this.elapsedInStep = 0;
    }
    this.statusValue = 'running';
    this.anchorMs = this.now();
    this.lastCountdown = Number.POSITIVE_INFINITY;
    this.emit('step_start');
  }

  pause(): void {
    if (this.statusValue !== 'running') return;
    this.tick();
    if (this.statusValue !== 'running') return;
    this.statusValue = 'paused';
    this.anchorMs = null;
  }

  resume(): void {
    if (this.statusValue !== 'paused') return;
    this.statusValue = 'running';
    this.anchorMs = this.now();
  }

  skip(): void {
    if (this.statusValue !== 'running' && this.statusValue !== 'paused') return;
    if (this.index >= this.preset.steps.length - 1) {
      this.elapsedInStep = this.stepDuration(this.index);
      this.finish();
      return;
    }
    this.index += 1;
    this.elapsedInStep = 0;
    this.lastCountdown = Number.POSITIVE_INFINITY;
    this.emit('step_start');
  }

  prev(): void {
    if (this.statusValue !== 'running' && this.statusValue !== 'paused') return;
    if (this.index > 0) this.index -= 1;
    this.elapsedInStep = 0;
    this.lastCountdown = Number.POSITIVE_INFINITY;
    this.emit('step_start');
  }

  restart(): void {
    this.index = 0;
    this.elapsedInStep = 0;
    this.lastCountdown = Number.POSITIVE_INFINITY;
    this.statusValue = 'running';
    this.anchorMs = this.now();
    this.emit('step_start');
  }

  stop(): void {
    if (this.statusValue === 'idle' && this.index === 0 && this.elapsedInStep === 0) return;
    this.statusValue = 'idle';
    this.index = 0;
    this.elapsedInStep = 0;
    this.anchorMs = null;
    this.lastCountdown = Number.POSITIVE_INFINITY;
    this.emit('stopped');
  }

  setStepDuration(index: number, valueSec: number): void {
    const step = this.preset.steps[index];
    if (step === undefined) return;
    this.durations[index] = clampStepDuration(valueSec, step.minSec);
  }

  /** Advance the clock. Safe to call with jittered or repeated timestamps. */
  tick(nowMs: number = this.now()): void {
    if (this.statusValue !== 'running') return;
    if (this.anchorMs === null) {
      this.anchorMs = nowMs;
      return;
    }
    const deltaSec = Math.max(0, (nowMs - this.anchorMs) / 1000);
    this.anchorMs = nowMs;
    if (deltaSec === 0) return;
    this.elapsedInStep += deltaSec;
    this.advance();
  }

  drainEvents(): ConductorCue[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  private stepDuration(index: number): number {
    return this.durations[index] ?? 0;
  }

  private advance(): void {
    for (;;) {
      const duration = this.stepDuration(this.index);
      const remaining = duration - this.elapsedInStep;
      if (remaining > 0) {
        this.emitCountdowns(remaining);
        return;
      }
      const overflow = -remaining;
      if (this.index >= this.preset.steps.length - 1) {
        this.elapsedInStep = duration;
        this.finish();
        return;
      }
      this.index += 1;
      this.elapsedInStep = overflow;
      this.lastCountdown = Number.POSITIVE_INFINITY;
      this.emit('step_start');
    }
  }

  private emitCountdowns(remainingSec: number): void {
    const duration = this.stepDuration(this.index);
    for (const threshold of [3, 2, 1] as const) {
      if (duration <= threshold) continue;
      if (remainingSec <= threshold && this.lastCountdown > threshold) {
        this.lastCountdown = threshold;
        this.emit('countdown_tick', threshold);
      }
    }
  }

  private finish(): void {
    this.statusValue = 'finished';
    this.anchorMs = null;
    this.emit('finished');
  }

  private emit(type: ConductorCueType, countdownSec: number | null = null): void {
    const step = this.currentStep;
    this.events.push({
      type,
      stepIndex: this.index,
      stepId: step?.id ?? null,
      stepLabel: step?.label ?? null,
      countdownSec,
      atSec: this.totalElapsedSec,
    });
  }
}
