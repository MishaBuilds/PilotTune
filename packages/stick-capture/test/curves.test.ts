/**
 * PR-14 pure curve math: Actual Rates invariants, throttle-curve preview
 * boundaries and zero safety, and the time-weighted deflection histogram.
 */
import { describe, expect, it } from 'vitest';
import {
  actualRateDps,
  computeDeflectionHistogram,
  throttleCurveOut,
  throttleHoverMarker,
} from '../src/index.js';

const AXIS = { rcRate: 50, srate: 80, expo: 0 };

describe('Actual Rates', () => {
  it('is zero at center and reaches ±maxRate at full deflection', () => {
    expect(actualRateDps(0, AXIS)).toBe(0);
    expect(actualRateDps(1, AXIS)).toBeCloseTo(800, 9);
    expect(actualRateDps(-1, AXIS)).toBeCloseTo(-800, 9);
  });

  it('has slope centerSensitivity at zero', () => {
    const h = 1e-6;
    const slope = (actualRateDps(h, AXIS) - actualRateDps(-h, AXIS)) / (2 * h);
    expect(slope).toBeCloseTo(500, 2);
  });

  it('expo = 0 and expo = 1 are numerically pinned at x = 0.5', () => {
    // center 500, max 800, movement 300.
    expect(actualRateDps(0.5, { ...AXIS, expo: 0 })).toBeCloseTo(325, 9);
    expect(actualRateDps(0.5, { ...AXIS, expo: 100 })).toBeCloseTo(254.6875, 9);
  });

  it('clamps stickMovement to zero when maxRate < centerSensitivity', () => {
    const axis = { rcRate: 100, srate: 50, expo: 50 };
    // movement = max(0, 500 - 1000) = 0, so full stick equals center.
    expect(actualRateDps(1, axis)).toBeCloseTo(1000, 9);
    expect(actualRateDps(0.5, axis)).toBeCloseTo(500, 9);
  });

  it('is odd and clamps the input to [-1, 1]', () => {
    const axis = { rcRate: 70, srate: 90, expo: 30 };
    expect(actualRateDps(0.4, axis)).toBeCloseTo(-actualRateDps(-0.4, axis), 9);
    expect(actualRateDps(5, axis)).toBeCloseTo(actualRateDps(1, axis), 9);
  });

  it('rejects non-finite settings instead of substituting a default', () => {
    expect(() => actualRateDps(0.5, { ...AXIS, expo: Number.NaN })).toThrow(RangeError);
  });
});

describe('Throttle curve preview', () => {
  const MID = { thrMid: 50, thrExpo: 0 };

  it('hits the 0 and 1 boundaries', () => {
    for (const settings of [MID, { thrMid: 20, thrExpo: 80 }, { thrMid: 0, thrExpo: 100 }]) {
      expect(throttleCurveOut(0, settings)).toBe(0);
      expect(throttleCurveOut(1, settings)).toBe(1);
    }
  });

  it('is linear when thr_mid = 50 and thr_expo = 0', () => {
    expect(throttleCurveOut(0.25, MID)).toBeCloseTo(0.25, 9);
    expect(throttleCurveOut(0.75, MID)).toBeCloseTo(0.75, 9);
  });

  it('keeps zero thr_mid and zero thr_expo valid', () => {
    const zeroMid = { thrMid: 0, thrExpo: 0 };
    expect(throttleCurveOut(0.5, zeroMid)).toBe(0);
    expect(throttleCurveOut(0.75, zeroMid)).toBeCloseTo(0.5, 9);
  });

  it('passes through thr_mid at half stick', () => {
    expect(throttleCurveOut(0.5, { thrMid: 35, thrExpo: 60 })).toBeCloseTo(0.35, 9);
  });

  it('applies SCALE and CLIP limits, and OFF leaves the curve', () => {
    const settings = { thrMid: 50, thrExpo: 0 };
    expect(throttleCurveOut(1, settings, { type: 'SCALE', percent: 50 })).toBeCloseTo(0.5, 9);
    expect(throttleCurveOut(1, settings, { type: 'CLIP', percent: 50 })).toBeCloseTo(0.5, 9);
    expect(throttleCurveOut(0.75, settings, { type: 'CLIP', percent: 50 })).toBeCloseTo(0.5, 9);
    expect(throttleCurveOut(0.25, settings, { type: 'CLIP', percent: 50 })).toBeCloseTo(0.25, 9);
    expect(throttleCurveOut(0.25, settings, { type: 'OFF', percent: 50 })).toBeCloseTo(0.25, 9);
  });

  it('marks thr_hover as an unverified stick-axis marker', () => {
    const marker = throttleHoverMarker(35);
    expect(marker?.stickPct).toBe(35);
    expect(marker?.verified).toBe(false);
    expect(throttleHoverMarker(120)?.stickPct).toBe(100);
    expect(throttleHoverMarker(Number.NaN)).toBeNull();
  });
});

describe('Stick-deflection histogram / MDI band', () => {
  const times = [0, 0.1, 0.2, 0.3, 0.4];

  it('normalizes each axis and the pooled distribution to 100%', () => {
    const hist = computeDeflectionHistogram({
      timeS: times,
      roll: times.map(() => 0.5),
      pitch: times.map(() => 0.5),
      yaw: times.map(() => 0.5),
    });
    const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
    expect(sum(hist.perAxis.roll)).toBeCloseTo(1, 9);
    expect(sum(hist.perAxis.pitch)).toBeCloseTo(1, 9);
    expect(sum(hist.perAxis.yaw)).toBeCloseTo(1, 9);
    expect(sum(hist.combined)).toBeCloseTo(1, 9);
    expect(hist.zones.midPct).toBeCloseTo(100, 9);
    expect(hist.activeTimeS).toBeGreaterThan(0);
  });

  it('returns all zeros for an empty stream', () => {
    const hist = computeDeflectionHistogram({
      timeS: [],
      roll: [],
      pitch: [],
      yaw: [],
    });
    expect(hist.combined).toHaveLength(20);
    expect(hist.combined.every((value) => value === 0)).toBe(true);
    expect(hist.zones).toEqual({ centerPct: 0, midPct: 0, edgePct: 0 });
    expect(hist.activeTimeS).toBe(0);
  });

  it('partitions active time into < 30%, 30–70%, and > 70%', () => {
    const center = computeDeflectionHistogram({
      timeS: times,
      roll: times.map(() => 0.1),
      pitch: times.map(() => 0.1),
      yaw: times.map(() => 0.1),
    });
    expect(center.zones.centerPct).toBeCloseTo(100, 9);
    const mid = computeDeflectionHistogram({
      timeS: times,
      roll: times.map(() => 0.5),
      pitch: times.map(() => 0.5),
      yaw: times.map(() => 0.5),
    });
    expect(mid.zones.midPct).toBeCloseTo(100, 9);
    const edge = computeDeflectionHistogram({
      timeS: times,
      roll: times.map(() => 0.95),
      pitch: times.map(() => 0.95),
      yaw: times.map(() => 0.95),
    });
    expect(edge.zones.edgePct).toBeCloseTo(100, 9);
  });

  it('clamps out-of-range deflection into the edge bin', () => {
    const hist = computeDeflectionHistogram({
      timeS: times,
      roll: times.map(() => 1.8),
      pitch: times.map(() => -1.8),
      yaw: times.map(() => 0),
    });
    expect(hist.perAxis.roll[19]).toBeCloseTo(1, 9);
    expect(hist.perAxis.pitch[19]).toBeCloseTo(1, 9);
  });
});
