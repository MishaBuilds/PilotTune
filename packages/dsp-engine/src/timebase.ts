/**
 * Continuous-time foundation per docs/04-ALGORITHMS-AND-TESTPACK.md section 2.
 * All rates and quantiles use measured timestamps, never sample counts.
 */

/** Gaps longer than this split data into contiguous runs (docs/04 section 2.1). */
export const GAP_S = 0.25;

/**
 * Float-robust measured rate: snaps to the nearest integer when the
 * difference is below 1e-9 relative. An integer-rate log must never take the
 * fractional-rate low-pass path (docs/04 section 5 step 1) because summing
 * thousands of intervals accumulates ~1e-13 relative floating error. True
 * fractional rates such as 500.5 Hz are unaffected.
 */
export function snapMeasuredRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return rate;
  const nearest = Math.round(rate);
  if (Math.abs(rate - nearest) <= 1e-9 * rate) return nearest;
  return rate;
}

/** Half-open index range [start, end) inside one stream's timeS. */
export interface ContiguousRun {
  readonly start: number;
  readonly end: number;
}

/**
 * Split timestamps into contiguous runs. A run breaks at a capture/log gap
 * (interval > gapS) and at a non-monotonic step (interval <= 0), because a
 * windowed algorithm may never build a window across either.
 */
export function splitContiguousRuns(
  timeS: Float64Array,
  gapS: number = GAP_S,
): ContiguousRun[] {
  const runs: ContiguousRun[] = [];
  if (timeS.length === 0) return runs;
  let start = 0;
  for (let i = 1; i < timeS.length; i++) {
    const dt = timeS[i]! - timeS[i - 1]!;
    if (dt <= 0 || dt > gapS) {
      runs.push({ start, end: i });
      start = i;
    }
  }
  runs.push({ start, end: timeS.length });
  return runs;
}

/**
 * Measured mean sample rate over valid intervals (docs/04 section 2.1):
 * N_valid / sum(dt_valid) where valid means 0 < dt <= gapS.
 * Returns 0 when no valid interval exists (an invalid timebase for callers).
 */
export function measuredRateHz(
  timeS: Float64Array,
  gapS: number = GAP_S,
): number {
  return measuredRateHzRange(timeS, 0, timeS.length, gapS);
}

/** Rate over the index range [start, end) of timeS. */
export function measuredRateHzRange(
  timeS: Float64Array,
  start: number,
  end: number,
  gapS: number = GAP_S,
): number {
  let sum = 0;
  let count = 0;
  for (let i = start + 1; i < end; i++) {
    const dt = timeS[i]! - timeS[i - 1]!;
    if (dt > 0 && dt <= gapS) {
      sum += dt;
      count++;
    }
  }
  return count > 0 && sum > 0 ? count / sum : 0;
}

/**
 * Local time weights per docs/04 section 2.2, clipped at run boundaries:
 * w_i = (t_{i+1} - t_{i-1}) / 2 for interior samples, half-intervals at run
 * ends. A single-sample run has zero weight (no interval evidence).
 */
export function runTimeWeights(
  timeS: Float64Array,
  run: ContiguousRun,
): Float64Array {
  const n = run.end - run.start;
  const weights = new Float64Array(n);
  if (n < 2) return weights;
  for (let i = run.start; i < run.end; i++) {
    const prev = i === run.start ? timeS[run.start]! : timeS[i - 1]!;
    const next = i === run.end - 1 ? timeS[run.end - 1]! : timeS[i + 1]!;
    weights[i - run.start] = (next - prev) / 2;
  }
  return weights;
}

/**
 * Time-weighted quantile Q_q (docs/04 section 2.2): the smallest sorted value
 * whose cumulative weight reaches q * sum(weights). Returns null when there is
 * no positive weight (insufficient interval evidence), never a guessed value.
 */
export function timeWeightedQuantile(
  values: ArrayLike<number>,
  weights: ArrayLike<number>,
  q: number,
): number | null {
  const n = values.length;
  if (n === 0 || weights.length < n) return null;
  const indices = Array.from({ length: n }, (_, i) => i);
  let total = 0;
  for (let i = 0; i < n; i++) total += weights[i]!;
  if (!(total > 0)) return null;
  indices.sort((a, b) => values[a]! - values[b]!);
  const target = q * total;
  let cumulative = 0;
  for (const i of indices) {
    cumulative += weights[i]!;
    if (cumulative >= target) return values[i]!;
  }
  return values[indices[n - 1]!]!;
}

/**
 * Time-weighted histogram shares over uniform-width bins defined by binEdges.
 * Values are clamped into [first edge, last edge] for bin assignment only.
 * Returns null when total weight is not positive.
 */
export function timeWeightedBinShares(
  values: ArrayLike<number>,
  weights: ArrayLike<number>,
  binEdges: readonly number[],
): number[] | null {
  const binCount = binEdges.length - 1;
  if (binCount < 1 || values.length === 0 || weights.length < values.length) {
    return null;
  }
  const sums = new Array<number>(binCount).fill(0);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    total += weights[i]!;
  }
  if (!(total > 0)) return null;
  for (let i = 0; i < values.length; i++) {
    const w = weights[i]!;
    if (!(w > 0)) continue;
    let v = values[i]!;
    const lo = binEdges[0]!;
    const hi = binEdges[binCount]!;
    if (v < lo) v = lo;
    if (v > hi) v = hi;
    let bin = binCount - 1;
    for (let b = 0; b < binCount; b++) {
      if (v < binEdges[b + 1]!) {
        bin = b;
        break;
      }
    }
    sums[bin]! += w;
  }
  return sums.map((sum) => sum / total);
}

/** Median of a non-empty array (linear interpolation on even counts is not used; lower middle). */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}
