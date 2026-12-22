/**
 * Stick capture adapters and stream builders.
 *
 * Browser APIs live only at thin injectable edges: `createGamepadCapture`
 * accepts an injected `poll` function and clock, so no test ever touches the
 * real Gamepad API, and the measured capture rate always comes from actual
 * timestamps, never a nominal device spec ([VERIFY] V-5).
 */
import type {
  BlackboxRcCommandStream,
  QuadStickFrame,
  RawStickStream,
  RcCommandScale,
  RxUpdateDetection,
  StreamTimebase,
} from './types.js';
import { computeRuns, computeSampleRateHz } from './timebase.js';
import { detectRxUpdates } from './rx-detection.js';

/**
 * WebHID stick capture seam (browser-edge extension, v0.1 stub).
 *
 * v0.1 ships no WebHID implementation; the 'webhid' source stays supported in
 * types so a later PR can plug a real HID adapter in here without contract
 * changes. A real adapter must inject poll/clock exactly like the gamepad
 * capture; measured rates remain authoritative.
 */
export interface WebHidStickAdapter {
  open(): Promise<void>;
  poll(): QuadStickFrame | null;
  close(): Promise<void>;
}

/** Assemble a RawStickStream with a caller-supplied (already validated) timebase. */
export function assembleRawStickStream(
  source: 'gamepad' | 'webhid',
  timeS: readonly number[],
  roll: readonly number[],
  pitch: readonly number[],
  yaw: readonly number[],
  throttle: readonly number[],
  timebase: StreamTimebase,
): RawStickStream {
  return {
    kind: 'raw-stick',
    source,
    timeS: Float64Array.from(timeS),
    roll: Float32Array.from(roll),
    pitch: Float32Array.from(pitch),
    yaw: Float32Array.from(yaw),
    throttle: Float32Array.from(throttle),
    stage: 'pre-rates-pre-throttle-curve',
    timebase,
  };
}

/**
 * Build a RawStickStream and measure its timebase from the actual timestamps
 * (docs/04 §2.1). For RawStickStream, `effectiveRxRateHz` is the measured
 * capture/poll rate; it is null when no valid rate exists.
 */
export function buildRawStickStream(
  source: 'gamepad' | 'webhid',
  timeS: readonly number[],
  roll: readonly number[],
  pitch: readonly number[],
  yaw: readonly number[],
  throttle: readonly number[],
): RawStickStream {
  const runs = computeRuns(timeS);
  const sampleRateHz = computeSampleRateHz(timeS, runs);
  const effectiveRxRateHz = Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz : null;
  return assembleRawStickStream(source, timeS, roll, pitch, yaw, throttle, {
    sampleRateHz,
    effectiveRxRateHz,
  });
}

export interface BlackboxRcCommandData {
  readonly timeS: readonly number[];
  readonly rcRoll: readonly number[];
  readonly rcPitch: readonly number[];
  readonly rcYaw: readonly number[];
  readonly rcThrottle: readonly number[];
  /** Missing or unverified raw-to-normalized scale; never guessed ([VERIFY] V-8). */
  readonly scale: RcCommandScale | null;
}

/**
 * Build a BlackboxRcCommandStream: measured log timebase plus RX update
 * detection on the raw rcCommand tuples. `timebase.effectiveRxRateHz`
 * equals `rx.effectiveRxRateHz` (docs/03 §5).
 */
export function buildBlackboxRcCommandStream(data: BlackboxRcCommandData): BlackboxRcCommandStream {
  const runs = computeRuns(data.timeS);
  const sampleRateHz = computeSampleRateHz(data.timeS, runs);
  const rx: RxUpdateDetection = detectRxUpdates(data);
  return {
    kind: 'blackbox-rc-command',
    timeS: Float64Array.from(data.timeS),
    rcRoll: Float32Array.from(data.rcRoll),
    rcPitch: Float32Array.from(data.rcPitch),
    rcYaw: Float32Array.from(data.rcYaw),
    rcThrottle: Float32Array.from(data.rcThrottle),
    stage: { rollPitchYaw: 'pre-rates-pre-mixer', throttle: 'post-throttle-curve' },
    scale: data.scale,
    rx,
    timebase: { sampleRateHz, effectiveRxRateHz: rx.effectiveRxRateHz },
  };
}

export interface GamepadCaptureOptions {
  /** Returns the current stick frame, or null when nothing changed/available. */
  readonly poll: () => QuadStickFrame | null;
  /** Monotonic clock in seconds; injected so tests never touch real timers. */
  readonly clock: () => number;
  /** Capture source label; 'webhid' is accepted for the future HID adapter. */
  readonly source?: 'gamepad' | 'webhid';
}

export interface StickCaptureSession {
  /** Caller-driven tick: records one sample when `poll` returns a usable frame. */
  tick(): QuadStickFrame | null;
  /** Finish the capture and produce the RawStickStream with a measured timebase. */
  finish(): RawStickStream;
  readonly recordedCount: number;
  readonly skippedInvalidCount: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * Gamepad stick capture over injected poll/clock edges. Normalization clamps
 * roll/pitch/yaw to [-1, 1] and throttle to [0, 1]; frames with non-finite
 * values or non-increasing timestamps are skipped and counted, never stored.
 */
export function createGamepadCapture(options: GamepadCaptureOptions): StickCaptureSession {
  const source = options.source ?? 'gamepad';
  const timeS: number[] = [];
  const roll: number[] = [];
  const pitch: number[] = [];
  const yaw: number[] = [];
  const throttle: number[] = [];
  let lastTime = Number.NEGATIVE_INFINITY;
  let skipped = 0;

  return {
    get recordedCount(): number {
      return timeS.length;
    },
    get skippedInvalidCount(): number {
      return skipped;
    },
    tick(): QuadStickFrame | null {
      const frame = options.poll();
      if (frame === null) return null;
      const usable =
        Number.isFinite(frame.roll) &&
        Number.isFinite(frame.pitch) &&
        Number.isFinite(frame.yaw) &&
        Number.isFinite(frame.throttle);
      if (!usable) {
        skipped++;
        return null;
      }
      const t = options.clock();
      // RawStickStream.timeS must be strictly increasing; hold-back duplicates.
      if (!(t > lastTime)) {
        skipped++;
        return null;
      }
      const clamped: QuadStickFrame = {
        roll: clamp(frame.roll, -1, 1),
        pitch: clamp(frame.pitch, -1, 1),
        yaw: clamp(frame.yaw, -1, 1),
        throttle: clamp(frame.throttle, 0, 1),
      };
      lastTime = t;
      timeS.push(t);
      roll.push(clamped.roll);
      pitch.push(clamped.pitch);
      yaw.push(clamped.yaw);
      throttle.push(clamped.throttle);
      return clamped;
    },
    finish(): RawStickStream {
      return buildRawStickStream(source, timeS, roll, pitch, yaw, throttle);
    },
  };
}
