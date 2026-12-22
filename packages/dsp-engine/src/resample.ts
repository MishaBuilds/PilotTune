/**
 * Uniform-grid resampling helpers (docs/04 sections 5-6 step 1).
 * fs_u = floor(native rate) and is never rounded up.
 */

export type ResampleMethod = 'none' | 'linear' | 'lowpass-linear';

/** Uniform-spacing tolerance: 1% of the mean interval (initial default). */
const UNIFORM_TOLERANCE = 0.01;

/**
 * True when every interval in [start, end) is within the tolerance of the
 * mean interval. Single- or zero-interval ranges are not uniform evidence.
 */
export function isUniformlySpaced(
  timeS: Float64Array,
  start: number,
  end: number,
): boolean {
  const n = end - start;
  if (n < 3) return false;
  let sum = 0;
  for (let i = start + 1; i < end; i++) sum += timeS[i]! - timeS[i - 1]!;
  const mean = sum / (n - 1);
  if (!(mean > 0)) return false;
  const tol = UNIFORM_TOLERANCE * mean;
  for (let i = start + 1; i < end; i++) {
    if (Math.abs(timeS[i]! - timeS[i - 1]! - mean) > tol) return false;
  }
  return true;
}

/**
 * Linear interpolation of values at time t. Outside the sample span the
 * nearest endpoint value is held (gating-only usage; analysis windows stay
 * inside runs, so clamping never fabricates interior data).
 */
export function linearInterpAt(
  timeS: Float64Array,
  values: ArrayLike<number>,
  t: number,
): number {
  const last = timeS.length - 1;
  if (last < 1) return values[0] ?? 0;
  if (t <= timeS[0]!) return values[0] ?? 0;
  if (t >= timeS[last]!) return values[last] ?? 0;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (timeS[mid]! <= t) lo = mid;
    else hi = mid;
  }
  const span = timeS[hi]! - timeS[lo]!;
  if (!(span > 0)) return values[lo] ?? 0;
  const f = (t - timeS[lo]!) / span;
  const a = values[lo] ?? 0;
  const b = values[hi] ?? 0;
  return a + f * (b - a);
}

/** First index in [start, end) whose time is >= t (end when none). */
export function lowerBoundTime(
  timeS: Float64Array,
  t: number,
  start: number = 0,
  end: number = timeS.length,
): number {
  let lo = start;
  let hi = end;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeS[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index in [start, end) whose time is > t (end when none). */
export function upperBoundTime(
  timeS: Float64Array,
  t: number,
  start: number = 0,
  end: number = timeS.length,
): number {
  let lo = start;
  let hi = end;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeS[mid]! <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
