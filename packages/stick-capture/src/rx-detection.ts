/**
 * RX update detection per docs/04-ALGORITHMS-AND-TESTPACK.md §3.
 *
 * `rcCommand[0..3]` changes when a new RX packet is applied; Blackbox frames
 * repeat held values between updates. The Blackbox log frame rate is never
 * used as `effectiveRxRateHz`.
 */
import type { RxUpdateDetection } from './types.js';
import { pick } from './timebase.js';

export interface RxCommandData {
  readonly timeS: ArrayLike<number>;
  readonly rcRoll: ArrayLike<number>;
  readonly rcPitch: ArrayLike<number>;
  readonly rcYaw: ArrayLike<number>;
  readonly rcThrottle: ArrayLike<number>;
}

const MAX_UPDATE_INTERVAL_S = 0.250; // gaps between updates
const MIN_UPDATES = 8;
const MIN_USED_DURATION_S = 0.5;
const PLATEAU_FRACTION_FLOOR = 0.02;

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const lo = sorted[mid - 1];
  const hi = sorted[mid];
  if (sorted.length % 2 === 1) return hi ?? null;
  if (lo === undefined || hi === undefined) return null;
  return (lo + hi) / 2;
}

/**
 * Exact algorithm of docs/04 §3:
 * 1. frame i is an RX update when its raw (rcCommand[0..3]) tuple differs
 *    from frame i-1; frame 0 is the origin update;
 * 2. update intervals > 250 ms are discarded as gaps;
 * 3. updateCount < 8 or used duration < 0.5 s -> TOO_FEW_UPDATES;
 * 4. effectiveRxRateHz = I_used / ΣΔt_used;
 * 5. plateauFraction < 0.02 -> RX_RATE_AT_OR_ABOVE_LOG_RATE (observed value
 *    is only a lower bound); otherwise reliable.
 */
export function detectRxUpdates(data: RxCommandData): RxUpdateDetection {
  const n = data.timeS.length;
  const isUpdate: boolean[] = new Array<boolean>(n).fill(false);
  let updateCount = 0;
  let prevRoll = 0;
  let prevPitch = 0;
  let prevYaw = 0;
  let prevThrottle = 0;
  for (let i = 0; i < n; i++) {
    const roll = pick(data.rcRoll, i);
    const pitch = pick(data.rcPitch, i);
    const yaw = pick(data.rcYaw, i);
    const throttle = pick(data.rcThrottle, i);
    const changed =
      i === 0 ||
      roll !== prevRoll ||
      pitch !== prevPitch ||
      yaw !== prevYaw ||
      // rcCommand[3] is part of the update tuple: throttle-only changes count.
      throttle !== prevThrottle;
    if (Number.isFinite(roll)) prevRoll = roll;
    if (Number.isFinite(pitch)) prevPitch = pitch;
    if (Number.isFinite(yaw)) prevYaw = yaw;
    if (Number.isFinite(throttle)) prevThrottle = throttle;
    isUpdate[i] = changed;
    if (changed) updateCount++;
  }

  // Intervals between consecutive updates; gap-excluded (> 250 ms).
  let usedIntervals = 0;
  let usedDuration = 0;
  let lastUpdateIndex = -1;
  for (let i = 0; i < n; i++) {
    if (!isUpdate[i]) continue;
    if (lastUpdateIndex >= 0) {
      const dt = pick(data.timeS, i) - pick(data.timeS, lastUpdateIndex);
      if (dt > 0 && dt <= MAX_UPDATE_INTERVAL_S) {
        usedIntervals++;
        usedDuration += dt;
      }
    }
    lastUpdateIndex = i;
  }
  const effectiveRxRateHz = usedIntervals > 0 && usedDuration > 0 ? usedIntervals / usedDuration : null;

  if (updateCount < MIN_UPDATES || usedDuration < MIN_USED_DURATION_S) {
    return {
      updateCount,
      effectiveRxRateHz,
      plateauFraction: n >= 2 ? clamp01((n - updateCount) / (n - 1)) : 0,
      medianPlateauMs: medianPlateauMsOf(data.timeS, isUpdate),
      reliable: false,
      reason: 'TOO_FEW_UPDATES',
    };
  }

  const plateauFraction = n >= 2 ? clamp01((n - updateCount) / (n - 1)) : 0;
  if (plateauFraction < PLATEAU_FRACTION_FLOOR) {
    return {
      updateCount,
      effectiveRxRateHz,
      plateauFraction,
      medianPlateauMs: medianPlateauMsOf(data.timeS, isUpdate),
      reliable: false,
      reason: 'RX_RATE_AT_OR_ABOVE_LOG_RATE',
    };
  }

  return {
    updateCount,
    effectiveRxRateHz,
    plateauFraction,
    medianPlateauMs: medianPlateauMsOf(data.timeS, isUpdate),
    reliable: true,
    reason: 'OK',
  };
}

/**
 * Median duration (ms) of runs of consecutive non-update frames. A run at
 * indices a..b is measured from the update frame before it (a-1, which
 * always exists because frame 0 is an update) to the run's last frame.
 */
function medianPlateauMsOf(timeS: ArrayLike<number>, isUpdate: readonly boolean[]): number | null {
  const durationsS: number[] = [];
  let i = 1;
  while (i < isUpdate.length) {
    if (isUpdate[i]) {
      i++;
      continue;
    }
    let end = i;
    while (end + 1 < isUpdate.length && !isUpdate[end + 1]) end++;
    const duration = pick(timeS, end) - pick(timeS, i - 1);
    if (duration > 0) durationsS.push(duration);
    i = end + 1;
  }
  return median(durationsS.map((d) => d * 1000));
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
