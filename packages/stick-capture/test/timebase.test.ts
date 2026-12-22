/**
 * docs/04 §2.1-2.2: contiguous runs, gap exclusion, measured sample rate,
 * and time-weighted quantiles/weights.
 */
import { describe, expect, it } from 'vitest';
import {
  GAP_S,
  computeRuns,
  computeSampleRateHz,
  pick,
  runTimeWeights,
  timeWeightedQuantile,
} from '../src/index.js';

describe('docs/04 §2.1 contiguous runs and gap exclusion', () => {
  it('splits runs at intervals longer than GAP_S and keeps exactly-GAP_S intervals', () => {
    expect(computeRuns([0, 0.01, 0.02, 0.02 + GAP_S + 0.01, 0.32 + 0.01])).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 4 },
    ]);
    // An interval of exactly GAP_S is not a gap (only > GAP_S is).
    expect(computeRuns([0, GAP_S, 2 * GAP_S])).toEqual([{ start: 0, end: 2 }]);
  });

  it('splits runs at non-positive intervals (invalid, never averaged into rates)', () => {
    expect(computeRuns([0, 0.01, 0.01, 0.02])).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ]);
  });

  it('returns a single run for gap-free input and none for empty input', () => {
    expect(computeRuns([0, 0.01])).toEqual([{ start: 0, end: 1 }]);
    expect(computeRuns([])).toEqual([]);
  });

  it('sampleRateHz is N_valid / ΣΔt_valid over non-uniform intervals', () => {
    const runs = computeRuns([0, 0.01, 0.03, 0.06]);
    expect(computeSampleRateHz([0, 0.01, 0.03, 0.06], runs)).toBeCloseTo(3 / 0.06, 10);
  });

  it('sampleRateHz is 0 when no valid interval exists', () => {
    expect(computeSampleRateHz([5], computeRuns([5]))).toBe(0);
  });
});

describe('docs/04 §2.2 time weights and time-weighted quantiles', () => {
  it('weights: ends get half-intervals, interior gets (t[i+1]-t[i-1])/2, singleton gets 0', () => {
    const weights = runTimeWeights([0, 0.1, 0.3], { start: 0, end: 2 });
    expect(weights).toHaveLength(3);
    expect(weights[0]).toBeCloseTo(0.05, 12);
    expect(weights[1]).toBeCloseTo(0.15, 12);
    expect(weights[2]).toBeCloseTo(0.1, 12);
    expect(runTimeWeights([7], { start: 0, end: 0 })).toEqual([0]);
  });

  it('quantile: constant input returns that constant', () => {
    expect(timeWeightedQuantile([3, 3, 3], [1, 1, 1], 0.9)).toBe(3);
  });

  it('quantile: smallest value whose cumulative weight reaches the target', () => {
    expect(timeWeightedQuantile([1, 2], [0.9, 0.1], 0.9)).toBe(1);
    expect(timeWeightedQuantile([1, 2], [0.9, 0.1], 0.91)).toBe(2);
  });

  it('quantile: returns null for empty input or zero total weight', () => {
    expect(timeWeightedQuantile([], [], 0.5)).toBeNull();
    expect(timeWeightedQuantile([1, 2], [0, 0], 0.5)).toBeNull();
  });

  it('pick: in-range reads pass through; out-of-range yields NaN, never a default', () => {
    expect(pick([0, 0], 1)).toBe(0);
    expect(Number.isNaN(pick([1], 5))).toBe(true);
  });
});
