/**
 * docs/04 §4.6 throttle curve: pre- vs post-throttle-curve phase labeling,
 * 20 equal bins with time shares summing to 1, and time-weighted quantiles.
 */
import { describe, expect, it } from 'vitest';
import { computePilotMetrics } from '../src/index.js';
import {
  VERIFIED_SCALE,
  makeBlackboxStream,
  makeRawStream,
  segment,
  uniformTimes,
} from './helpers/streams.js';

describe('docs/04 §4.6 throttle curve', () => {
  it('Stick-First input records the pre-throttle-curve phase', () => {
    const times = uniformTimes(100, 4);
    const stream = makeRawStream(times, times.map(() => 0.2), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    const { throttleCurve } = computePilotMetrics({ mode: 'stick-first', stream });
    expect(throttleCurve.phase).toBe('pre-throttle-curve');
  });

  it('Full Loop rcCommand[3] records the post-throttle-curve phase and uses the scale', () => {
    const times = uniformTimes(200, 4);
    const data = {
      timeS: times,
      rcRoll: times.map(() => 150),
      rcPitch: times.map(() => 0),
      rcYaw: times.map(() => 0),
      rcThrottle: times.map(() => 1500), // (1500-1000)/(2000-1000) = 0.5
    };
    const stream = makeBlackboxStream(data, VERIFIED_SCALE);
    const { throttleCurve } = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 4, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(throttleCurve.phase).toBe('post-throttle-curve');
    expect(throttleCurve.p50).toBeCloseTo(0.5, 6);
    expect(throttleCurve.timeShare[10]).toBeCloseTo(1, 9);
  });

  it('20 equal bins with 21 edges; a linear ramp fills every bin equally', () => {
    const times = uniformTimes(100, 10);
    const stream = makeRawStream(
      times,
      times.map(() => 0.2),
      times.map(() => 0),
      times.map(() => 0),
      times.map((t) => t / 10),
    );
    const { throttleCurve } = computePilotMetrics({ mode: 'stick-first', stream });
    expect(throttleCurve.binEdges).toHaveLength(21);
    expect(throttleCurve.binEdges[0]).toBe(0);
    expect(throttleCurve.binEdges[20]).toBe(1);
    expect(throttleCurve.timeShare).toHaveLength(20);
    expect(throttleCurve.timeShare.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    for (const share of throttleCurve.timeShare) {
      expect(share).toBeCloseTo(0.05, 2);
    }
  });

  it('p10/p50/p90 are time-weighted quantiles of the normalized throttle', () => {
    const times = uniformTimes(100, 10);
    const stream = makeRawStream(
      times,
      times.map(() => 0.2),
      times.map(() => 0),
      times.map(() => 0),
      times.map((t) => t / 10),
    );
    const { throttleCurve } = computePilotMetrics({ mode: 'stick-first', stream });
    expect(throttleCurve.p10).toBeCloseTo(0.1, 2);
    expect(throttleCurve.p50).toBeCloseTo(0.5, 2);
    expect(throttleCurve.p90).toBeCloseTo(0.9, 2);
  });

  it('clamps only for bin assignment: out-of-range values land in edge bins, quantiles stay raw', () => {
    // 1.2 s at -0.05, then 0.8 s at 1.05: the raw -0.05 holds the time majority.
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(
      times,
      times.map(() => 0.2),
      times.map(() => 0),
      times.map(() => 0),
      times.map((t) => (t < 1.2 ? -0.05 : 1.05)),
    );
    const { throttleCurve } = computePilotMetrics({ mode: 'stick-first', stream });
    expect(throttleCurve.timeShare[0]).toBeCloseTo(0.6, 1);
    expect(throttleCurve.timeShare[19]).toBeCloseTo(0.4, 1);
    // Quantiles use the normalized value as-is; clamping never touches them.
    expect(throttleCurve.p50).toBeCloseTo(-0.05, 5);
  });
});
