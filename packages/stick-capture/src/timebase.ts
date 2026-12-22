/**
 * Continuous-time foundation per docs/04-ALGORITHMS-AND-TESTPACK.md §2.
 * All rates, quantiles, and bins use measured timestamps, never sample counts.
 * Zero rule: a finite zero is valid; nothing substitutes a default.
 */

/** Intervals longer than GAP_S seconds are capture/log gaps (docs/04 §2.1). */
export const GAP_S = 0.250;

/** Inclusive index range [start, end] of one gap-free contiguous run. */
export interface Run {
  readonly start: number;
  readonly end: number;
}

/**
 * Read for caller-checked indices on ArrayLike<number>. Out-of-range access
 * yields NaN so downstream Number.isFinite checks fail loudly instead of
 * silently substituting a default.
 */
export function pick(values: ArrayLike<number>, index: number): number {
  const value = values[index];
  return value === undefined ? Number.NaN : value;
}

/**
 * Split timestamps into contiguous runs. A new run starts whenever an
 * interval is non-positive (invalid) or exceeds GAP_S (gap). Intervals inside
 * a run are valid: 0 < Δt <= GAP_S.
 */
export function computeRuns(timeS: ArrayLike<number>): Run[] {
  const n = timeS.length;
  if (n === 0) return [];
  const runs: Run[] = [];
  let start = 0;
  for (let i = 1; i < n; i++) {
    const dt = pick(timeS, i) - pick(timeS, i - 1);
    if (!(dt > 0) || dt > GAP_S) {
      runs.push({ start, end: i - 1 });
      start = i;
    }
  }
  runs.push({ start, end: n - 1 });
  return runs;
}

/**
 * Measured mean sample rate over valid intervals: N_valid / Σ Δt_valid
 * (docs/04 §2.1). Returns 0 when no valid interval exists; callers treat
 * non-finite or 0 as INVALID_TIMEBASE.
 */
export function computeSampleRateHz(timeS: ArrayLike<number>, runs: readonly Run[]): number {
  let intervals = 0;
  let span = 0;
  for (const run of runs) {
    const length = run.end - run.start + 1;
    if (length >= 2) {
      intervals += length - 1;
      span += pick(timeS, run.end) - pick(timeS, run.start);
    }
  }
  return span > 0 ? intervals / span : 0;
}

/**
 * Local time weights per docs/04 §2.2, clipped at run boundaries:
 * w_i = (t_{i+1} - t_{i-1}) / 2 for interior samples,
 * w_first = (t_1 - t_0) / 2, w_last = (t_last - t_last-1) / 2.
 * A single-sample run has weight 0 (no neighbor exists).
 */
export function runTimeWeights(timeS: ArrayLike<number>, run: Run): number[] {
  const length = run.end - run.start + 1;
  const weights = new Array<number>(length).fill(0);
  if (length < 2) return weights;
  for (let j = 0; j < length; j++) {
    const i = run.start + j;
    if (j === 0) {
      weights[j] = (pick(timeS, i + 1) - pick(timeS, i)) / 2;
    } else if (j === length - 1) {
      weights[j] = (pick(timeS, i) - pick(timeS, i - 1)) / 2;
    } else {
      weights[j] = (pick(timeS, i + 1) - pick(timeS, i - 1)) / 2;
    }
  }
  return weights;
}

/**
 * Time-weighted quantile Q_q: the smallest sorted value whose cumulative
 * weight reaches q * Σw (docs/04 §2.2). Returns null when there are no
 * samples or the total weight is not positive.
 */
export function timeWeightedQuantile(
  values: readonly number[],
  weights: readonly number[],
  q: number,
): number | null {
  const n = values.length;
  if (n === 0 || weights.length !== n) return null;
  let total = 0;
  for (const w of weights) total += w;
  if (!(total > 0)) return null;
  const pairs: Array<{ v: number; w: number }> = [];
  for (let i = 0; i < n; i++) pairs.push({ v: pick(values, i), w: pick(weights, i) });
  pairs.sort((a, b) => a.v - b.v);
  let cumulative = 0;
  const target = q * total;
  for (const pair of pairs) {
    cumulative += pair.w;
    if (cumulative >= target) return pair.v;
  }
  // Floating-point shortfall: return the largest value.
  return pairs[n - 1]?.v ?? null;
}
