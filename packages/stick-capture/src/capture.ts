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
  readonly timeS: ArrayLike<number>;
  readonly rcRoll: ArrayLike<number>;
  readonly rcPitch: ArrayLike<number>;
  readonly rcYaw: ArrayLike<number>;
  readonly rcThrottle: ArrayLike<number>;
  /** Missing or unverified raw-to-normalized scale; never guessed ([VERIFY] V-8). */
  readonly scale: RcCommandScale | null;
}

function reuseOrFromFloat64(values: ArrayLike<number>): Float64Array {
  return values instanceof Float64Array ? values : Float64Array.from(values);
}

function reuseOrFromFloat32(values: ArrayLike<number>): Float32Array {
  return values instanceof Float32Array ? values : Float32Array.from(values);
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
    timeS: reuseOrFromFloat64(data.timeS),
    // Reuse already-typed arrays to avoid a redundant full-column copy.
    rcRoll: reuseOrFromFloat32(data.rcRoll),
    rcPitch: reuseOrFromFloat32(data.rcPitch),
    rcYaw: reuseOrFromFloat32(data.rcYaw),
    rcThrottle: reuseOrFromFloat32(data.rcThrottle),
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
  /** Capture source label; 'webhid' is used by the HID adapter. */
  readonly source?: 'gamepad' | 'webhid';
}

/** Below this unique axis-update rate, tremor is disabled and CMV degraded. */
export const LOW_STICK_RATE_HZ = 100;

/**
 * Honest capture rates: the browser poll rate (rAF or HID poll cadence) and
 * the rate of unique axis updates (the RX-plateau analog). A 1000 Hz poll
 * loop says nothing about how often the device actually changes its axes.
 */
export interface StickCaptureRates {
  readonly pollCount: number;
  readonly axisUpdateCount: number;
  readonly pollRateHz: number | null;
  readonly axisUpdateRateHz: number | null;
  /** True when the update rate is unknown or below LOW_STICK_RATE_HZ. */
  readonly lowRate: boolean;
}

/** User-facing warning for a low or unknown unique update rate; null when ok. */
export function stickRateWarning(rates: StickCaptureRates): string | null {
  if (rates.axisUpdateRateHz === null) {
    return `Unique stick update rate is unknown (${rates.pollCount} polls); tremor is disabled and CMV is marked degraded.`;
  }
  if (rates.axisUpdateRateHz < LOW_STICK_RATE_HZ) {
    return `Unique stick update rate ${rates.axisUpdateRateHz.toFixed(1)} Hz is below ${LOW_STICK_RATE_HZ} Hz; tremor is disabled and CMV is marked degraded.`;
  }
  return null;
}

function measuredRateHz(timeS: readonly number[]): number | null {
  if (timeS.length < 2) return null;
  const runs = computeRuns(timeS);
  const rate = computeSampleRateHz(timeS, runs);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export interface StickCaptureSession {
  /** Caller-driven tick: records one sample when `poll` returns a usable frame. */
  tick(): QuadStickFrame | null;
  /** Finish the capture and produce the RawStickStream with a measured timebase. */
  finish(): RawStickStream;
  readonly recordedCount: number;
  readonly skippedInvalidCount: number;
  /** Live snapshot of poll vs unique-update rates. */
  readonly rates: StickCaptureRates;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * Stick capture over injected poll/clock edges. Normalization clamps
 * roll/pitch/yaw to [-1, 1] and throttle to [0, 1]; frames with non-finite
 * values or non-increasing timestamps are skipped and counted, never stored.
 *
 * The two rates stay separate: `sampleRateHz` is the measured poll cadence,
 * `effectiveRxRateHz` is the measured cadence of unique axis tuples (the
 * RX-plateau analog). A high-frequency rAF loop therefore never claims a
 * high device update rate ([VERIFY] V-5).
 */
export function createGamepadCapture(options: GamepadCaptureOptions): StickCaptureSession {
  const source = options.source ?? 'gamepad';
  const timeS: number[] = [];
  const roll: number[] = [];
  const pitch: number[] = [];
  const yaw: number[] = [];
  const throttle: number[] = [];
  const pollTimes: number[] = [];
  const updateTimes: number[] = [];
  let lastPollTime = Number.NEGATIVE_INFINITY;
  let lastTime = Number.NEGATIVE_INFINITY;
  let lastFrame: QuadStickFrame | null = null;
  let skipped = 0;

  function ratesNow(): StickCaptureRates {
    const pollRateHz = measuredRateHz(pollTimes);
    const axisUpdateRateHz = measuredRateHz(updateTimes);
    return {
      pollCount: pollTimes.length,
      axisUpdateCount: updateTimes.length,
      pollRateHz,
      axisUpdateRateHz,
      lowRate: axisUpdateRateHz === null || axisUpdateRateHz < LOW_STICK_RATE_HZ,
    };
  }

  return {
    get recordedCount(): number {
      return timeS.length;
    },
    get skippedInvalidCount(): number {
      return skipped;
    },
    get rates(): StickCaptureRates {
      return ratesNow();
    },
    tick(): QuadStickFrame | null {
      const t = options.clock();
      // Poll cadence is measured even when poll() has no frame to offer.
      if (Number.isFinite(t) && t > lastPollTime) {
        pollTimes.push(t);
        lastPollTime = t;
      }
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
      if (
        lastFrame === null ||
        clamped.roll !== lastFrame.roll ||
        clamped.pitch !== lastFrame.pitch ||
        clamped.yaw !== lastFrame.yaw ||
        clamped.throttle !== lastFrame.throttle
      ) {
        updateTimes.push(t);
        lastFrame = clamped;
      }
      return clamped;
    },
    finish(): RawStickStream {
      const rates = ratesNow();
      return assembleRawStickStream(source, timeS, roll, pitch, yaw, throttle, {
        sampleRateHz: rates.pollRateHz ?? 0,
        effectiveRxRateHz: rates.axisUpdateRateHz,
      });
    },
  };
}
