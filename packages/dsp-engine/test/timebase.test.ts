import { describe, expect, it } from 'vitest';

import {
  GAP_S,
  measuredRateHz,
  measuredRateHzRange,
  runTimeWeights,
  snapMeasuredRate,
  splitContiguousRuns,
  timeWeightedBinShares,
  timeWeightedQuantile,
} from '../src/timebase.js';

describe('timebase: contiguous runs split at gaps > 0.250 s', () => {
  it('keeps an interval of exactly 0.250 s inside one run', () => {
    const timeS = Float64Array.from([0, 0.25, 0.5]);
    const runs = splitContiguousRuns(timeS);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ start: 0, end: 3 });
  });

  it('splits at an interval longer than 0.250 s', () => {
    const timeS = Float64Array.from([0, 0.1, 0.351, 0.451]);
    const runs = splitContiguousRuns(timeS);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual({ start: 0, end: 2 });
    expect(runs[1]).toEqual({ start: 2, end: 4 });
  });

  it('splits at non-monotonic timestamps so windows never span them', () => {
    const timeS = Float64Array.from([0, 0.1, 0.1, 0.2]);
    const runs = splitContiguousRuns(timeS);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual({ start: 0, end: 2 });
    expect(runs[1]).toEqual({ start: 2, end: 4 });
  });
});

describe('timebase: measured rate is N_valid / sum(dt_valid)', () => {
  it('computes the weighted mean rate over valid intervals', () => {
    // 3 valid intervals of exactly 0.250 s (the gap boundary is inclusive).
    const timeS = Float64Array.from([0, 0.25, 0.5, 0.75]);
    expect(measuredRateHz(timeS)).toBeCloseTo(4, 10);
  });

  it('excludes gap intervals longer than 0.250 s from rate statistics', () => {
    const timeS = Float64Array.from([0, 0.01, 5.0, 5.01]);
    expect(measuredRateHz(timeS)).toBeCloseTo(100, 6);
  });

  it('returns 0 (invalid timebase) when no valid interval exists', () => {
    expect(measuredRateHz(Float64Array.from([1]))).toBe(0);
    expect(measuredRateHz(new Float64Array(0))).toBe(0);
  });

  it('measures a range independently of samples outside it', () => {
    const timeS = Float64Array.from([0, 0.1, 0.2, 9.0]);
    expect(measuredRateHzRange(timeS, 0, 3)).toBeCloseTo(10, 6);
  });
});

describe('timebase: time-weighted quantiles per docs/04 section 2.2', () => {
  const timeS = Float64Array.from([0, 1, 2, 3, 4]);
  const run = { start: 0, end: 5 };

  it('uses trapezoid weights clipped at run boundaries', () => {
    const w = runTimeWeights(timeS, run);
    // w0 = (t1-t0)/2 = 0.5, interior = 1, wN = 0.5
    expect(Array.from(w)).toEqual([0.5, 1, 1, 1, 0.5]);
  });

  it('returns the smallest value whose cumulative weight reaches the target', () => {
    const values = [10, 20, 30, 40, 50];
    const weights = [1, 1, 1, 1, 1];
    expect(timeWeightedQuantile(values, weights, 0.9)).toBe(50);
    expect(timeWeightedQuantile(values, weights, 0)).toBe(10);
    expect(timeWeightedQuantile(values, weights, 0.5)).toBe(30);
  });

  it('preserves finite zeros instead of replacing them', () => {
    const values = [0, 0, 0, 7];
    const weights = [1, 1, 1, 1];
    expect(timeWeightedQuantile(values, weights, 0.5)).toBe(0);
    expect(timeWeightedQuantile(values, weights, 0.75)).toBe(0);
    expect(timeWeightedQuantile(values, weights, 0.76)).toBe(7);
  });

  it('returns null when total weight is not positive', () => {
    expect(timeWeightedQuantile([1, 2], [0, 0], 0.5)).toBeNull();
  });

  it('gives a single-sample run zero weight (no interval evidence)', () => {
    const w = runTimeWeights(Float64Array.from([5]), { start: 0, end: 1 });
    expect(w[0]).toBe(0);
  });
});

describe('timebase: time-weighted histogram bins', () => {
  it('shares sum to 1 and clamp values into the bin range', () => {
    const values = [-0.5, 0.02, 0.52, 1.5];
    const weights = [1, 1, 1, 1];
    const edges = Array.from({ length: 21 }, (_, i) => i / 20);
    const shares = timeWeightedBinShares(values, weights, edges);
    expect(shares).not.toBeNull();
    const sum = shares!.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 12);
    // -0.5 clamps into bin 0; 0.02 in bin 0; 0.52 in bin 10; 1.5 clamps into bin 19.
    expect(shares![0]).toBeCloseTo(0.5, 12);
    expect(shares![10]).toBeCloseTo(0.25, 12);
    expect(shares![19]).toBeCloseTo(0.25, 12);
  });

  it('returns null without positive weight', () => {
    expect(timeWeightedBinShares([0.5], [0], [0, 0.5, 1])).toBeNull();
  });
});

describe('timebase: gap constant is exported and pinned', () => {
  it('GAP_S is exactly 0.250 s', () => {
    expect(GAP_S).toBe(0.25);
  });
});

describe('timebase: float-robust rate snapping', () => {
  it('snaps measurement error around an integer rate but keeps true fractional rates', () => {
    expect(snapMeasuredRate(999.9999999999999)).toBe(1000);
    expect(snapMeasuredRate(1000.0000000000002)).toBe(1000);
    expect(snapMeasuredRate(500.5)).toBe(500.5);
    expect(snapMeasuredRate(0)).toBe(0);
    expect(snapMeasuredRate(Number.NaN)).toBeNaN();
  });
});
