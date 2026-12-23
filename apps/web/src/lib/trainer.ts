/**
 * PR-19 in-browser 2D stick trainer engine.
 *
 * Pure, dependency-free state machine (except for the shared stick-capture
 * adapters): six deterministic exercises, target coordinates as a pure
 * function of elapsed time, running RMS error and in-zone time share, and an
 * honest RawStickStream recorded through the same capture adapter as the
 * Stick-First panel. No CPR/CMV/MDI math is duplicated here; the stream feeds
 * the existing metric functions unchanged.
 */
import {
  createGamepadCapture,
  type QuadStickFrame,
  type RawStickStream,
  type StickCaptureRates,
  type StickCaptureSession,
} from '@pilottune/stick-capture';

export type TrainerState = 'idle' | 'running' | 'paused' | 'finished';

export type TrainerExerciseId =
  | 'center-hold'
  | 'throttle-sweep'
  | 'snap-stops'
  | 'gate-slalom'
  | 'yaw-turns'
  | 'free-warmup';

export type TrainerSelection = TrainerExerciseId | 'full-session';

export interface TrainerExercise {
  readonly id: TrainerExerciseId;
  readonly title: string;
  readonly durationS: number;
  readonly zone: number;
  readonly description: string;
}

/** Target tolerance is in the same units as the exercise error metric. */
export const TRAINER_EXERCISES: readonly TrainerExercise[] = [
  {
    id: 'center-hold',
    title: 'Center Hold',
    durationS: 10,
    zone: 0.08,
    description: 'Hold the crosshair inside the small center ring (checks CPR).',
  },
  {
    id: 'throttle-sweep',
    title: 'Throttle Sweep',
    durationS: 10,
    zone: 0.05,
    description: 'Track the throttle marker smoothly 15% -> 85% -> 15%.',
  },
  {
    id: 'snap-stops',
    title: 'Snap Stops',
    durationS: 12,
    zone: 0.12,
    description: 'The target jumps sides; transition sharply and stop exactly (CMV).',
  },
  {
    id: 'gate-slalom',
    title: 'Gate Slalom',
    durationS: 15,
    zone: 0.1,
    description: 'Weave smoothly through moving 2D gates in the 30-70% MDI band.',
  },
  {
    id: 'yaw-turns',
    title: 'Yaw Turns',
    durationS: 12,
    zone: 0.1,
    description: 'Hold and change yaw rate to follow the running target.',
  },
  {
    id: 'free-warmup',
    title: 'Free Warmup',
    durationS: 15,
    zone: 2,
    description: 'Free flight with a live trail and stick-zone bars.',
  },
];

export function findExercise(id: TrainerExerciseId): TrainerExercise {
  const found = TRAINER_EXERCISES.find((exercise) => exercise.id === id);
  if (found === undefined) throw new Error(`unknown trainer exercise: ${id}`);
  return found;
}

export interface TrainerTarget {
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
  readonly throttle: number;
}

const CENTER: TrainerTarget = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 };

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Deterministic target for an exercise at a given elapsed time. Pure: the
 * same (id, time) always returns the same coordinates, which is what makes a
 * perfect-tracking test run reproducible.
 */
export function exerciseTarget(id: TrainerExerciseId, elapsedS: number): TrainerTarget {
  const exercise = findExercise(id);
  const t = clamp(Number.isFinite(elapsedS) ? elapsedS : 0, 0, exercise.durationS);
  switch (id) {
    case 'center-hold':
      return CENTER;
    case 'throttle-sweep': {
      const phase = t / exercise.durationS;
      const throttle = 0.15 + 0.7 * (1 - Math.abs(2 * phase - 1));
      return { ...CENTER, throttle };
    }
    case 'snap-stops': {
      const corners: readonly TrainerTarget[] = [
        { ...CENTER, roll: 0.6 },
        { ...CENTER, pitch: 0.6 },
        { ...CENTER, roll: -0.6 },
        { ...CENTER, pitch: -0.6 },
      ];
      const index = Math.floor(t / 2) % corners.length;
      return corners[index] ?? CENTER;
    }
    case 'gate-slalom': {
      const radius = 0.5 + 0.2 * Math.sin((2 * Math.PI * t) / 5);
      const angle = (2 * Math.PI * t) / 7.5;
      return {
        ...CENTER,
        roll: radius * Math.cos(angle),
        pitch: radius * Math.sin(angle),
      };
    }
    case 'yaw-turns': {
      // Triangle wave between -0.7 and 0.7 with a 3 s period.
      const phase = (t % 3) / 3;
      const yaw = phase < 0.5 ? -0.7 + 2.8 * phase : 0.7 - 2.8 * (phase - 0.5);
      return { ...CENTER, yaw };
    }
    case 'free-warmup':
      return CENTER;
  }
}

function errorOf(id: TrainerExerciseId, input: QuadStickFrame, target: TrainerTarget): number {
  switch (id) {
    case 'throttle-sweep':
      return Math.abs(input.throttle - target.throttle);
    case 'yaw-turns':
      return Math.abs(input.yaw - target.yaw);
    case 'free-warmup':
      return 0;
    default:
      return Math.hypot(input.roll - target.roll, input.pitch - target.pitch);
  }
}

function sanitizeFrame(input: QuadStickFrame): QuadStickFrame {
  return {
    roll: clamp(finiteOrZero(input.roll), -1, 1),
    pitch: clamp(finiteOrZero(input.pitch), -1, 1),
    yaw: clamp(finiteOrZero(input.yaw), -1, 1),
    throttle: clamp(finiteOrZero(input.throttle), 0, 1),
  };
}

export interface TrainerExerciseResult {
  readonly exerciseId: TrainerExerciseId;
  readonly durationS: number;
  readonly rms: number;
  readonly inZonePct: number;
}

export interface TrainerSnapshot {
  readonly state: TrainerState;
  readonly exercise: TrainerExercise | null;
  readonly selection: TrainerSelection;
  readonly exerciseElapsedS: number;
  readonly exerciseDurationS: number;
  readonly target: TrainerTarget | null;
  readonly rms: number;
  readonly inZonePct: number;
  readonly overallRms: number;
  readonly overallInZonePct: number;
  readonly completed: readonly TrainerExerciseResult[];
  readonly rates: StickCaptureRates;
}

export interface TrainerOptions {
  /** Capture source label; demo input still records under a real transport. */
  readonly source?: 'gamepad' | 'webhid';
}

export interface Trainer {
  readonly state: TrainerState;
  readonly selection: TrainerSelection;
  readonly rates: StickCaptureRates;
  readonly completed: readonly TrainerExerciseResult[];
  start(selection?: TrainerSelection): void;
  pause(): void;
  resume(): void;
  skip(): void;
  stop(): void;
  reset(): void;
  step(dtSec: number, input: QuadStickFrame): TrainerSnapshot;
  /** The recorded RawStickStream with measured (never nominal) rates. */
  captureStream(): RawStickStream;
}

function emptyFrame(): QuadStickFrame {
  return { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
}

export function createTrainer(options: TrainerOptions = {}): Trainer {
  const source = options.source ?? 'gamepad';
  let state: TrainerState = 'idle';
  let selection: TrainerSelection = 'full-session';
  let queue: TrainerExercise[] = [];
  let active: TrainerExercise | null = null;
  let exerciseElapsedS = 0;
  let sumErr2 = 0;
  let inZoneS = 0;
  let totalS = 0;
  let overallSumErr2 = 0;
  let overallInZoneS = 0;
  let overallTotalS = 0;
  const completed: TrainerExerciseResult[] = [];

  let simClockS = 0;
  let pollFrame: QuadStickFrame = emptyFrame();
  let capture: StickCaptureSession = newCapture();

  function newCapture(): StickCaptureSession {
    simClockS = 0;
    pollFrame = emptyFrame();
    return createGamepadCapture({
      source,
      poll: () => pollFrame,
      clock: () => simClockS,
    });
  }

  function resetActiveMetrics(): void {
    exerciseElapsedS = 0;
    sumErr2 = 0;
    inZoneS = 0;
    totalS = 0;
  }

  function currentRms(): number {
    return totalS > 0 ? Math.sqrt(sumErr2 / totalS) : 0;
  }

  function currentInZonePct(): number {
    return totalS > 0 ? (100 * inZoneS) / totalS : 0;
  }

  function overallRms(): number {
    return overallTotalS > 0 ? Math.sqrt(overallSumErr2 / overallTotalS) : 0;
  }

  function overallInZonePct(): number {
    return overallTotalS > 0 ? (100 * overallInZoneS) / overallTotalS : 0;
  }

  function snapshot(target: TrainerTarget | null = null): TrainerSnapshot {
    return {
      state,
      exercise: active,
      selection,
      exerciseElapsedS,
      exerciseDurationS: active?.durationS ?? 0,
      target,
      rms: currentRms(),
      inZonePct: currentInZonePct(),
      overallRms: overallRms(),
      overallInZonePct: overallInZonePct(),
      completed: [...completed],
      rates: capture.rates,
    };
  }

  function finishActive(): void {
    if (active === null) return;
    completed.push({
      exerciseId: active.id,
      durationS: active.durationS,
      rms: currentRms(),
      inZonePct: currentInZonePct(),
    });
  }

  function advance(): boolean {
    finishActive();
    const next = queue.shift();
    if (next === undefined) {
      active = null;
      state = 'finished';
      return false;
    }
    active = next;
    resetActiveMetrics();
    return true;
  }

  return {
    get state(): TrainerState {
      return state;
    },
    get selection(): TrainerSelection {
      return selection;
    },
    get rates(): StickCaptureRates {
      return capture.rates;
    },
    get completed(): readonly TrainerExerciseResult[] {
      return completed;
    },
    start(nextSelection: TrainerSelection = selection): void {
      capture = newCapture();
      completed.length = 0;
      overallSumErr2 = 0;
      overallInZoneS = 0;
      overallTotalS = 0;
      resetActiveMetrics();
      selection = nextSelection;
      queue =
        nextSelection === 'full-session'
          ? [...TRAINER_EXERCISES]
          : [findExercise(nextSelection)];
      active = null;
      state = 'running';
      advance();
    },
    pause(): void {
      if (state === 'running') state = 'paused';
    },
    resume(): void {
      if (state === 'paused') state = 'running';
    },
    skip(): void {
      if (active === null || state === 'finished' || state === 'idle') return;
      advance();
    },
    stop(): void {
      if (state === 'idle' || state === 'finished') return;
      finishActive();
      active = null;
      queue = [];
      state = 'finished';
    },
    reset(): void {
      capture = newCapture();
      queue = [];
      active = null;
      completed.length = 0;
      overallSumErr2 = 0;
      overallInZoneS = 0;
      overallTotalS = 0;
      resetActiveMetrics();
      state = 'idle';
    },
    step(dtSec: number, input: QuadStickFrame): TrainerSnapshot {
      // Zero-safety: no time passes, nothing is recorded or scored.
      if (state !== 'running' || active === null || !Number.isFinite(dtSec) || dtSec <= 0) {
        return snapshot(active === null ? null : exerciseTarget(active.id, exerciseElapsedS));
      }
      const exercise = active;
      const frame = sanitizeFrame(input);
      const dt = dtSec;
      simClockS += dt;
      pollFrame = frame;
      // Same adapter as Stick-First: measured poll vs unique axis updates.
      capture.tick();

      exerciseElapsedS = Math.min(exercise.durationS, exerciseElapsedS + dt);
      const target = exerciseTarget(exercise.id, exerciseElapsedS);
      const error = errorOf(exercise.id, frame, target);
      const err2 = error * error;
      sumErr2 += err2 * dt;
      overallSumErr2 += err2 * dt;
      totalS += dt;
      overallTotalS += dt;
      if (error <= exercise.zone) {
        inZoneS += dt;
        overallInZoneS += dt;
      }

      const completedNow = exerciseElapsedS >= exercise.durationS;
      if (completedNow) advance();
      // The target belongs to the exercise just stepped; drop it once the
      // active exercise changed so the HUD never mixes two exercises.
      return snapshot(completedNow ? null : target);
    },
    captureStream(): RawStickStream {
      return capture.finish();
    },
  };
}
