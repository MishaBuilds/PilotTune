/**
 * docs/04 §4.1-§4.4 pilot metrics: continuous-time invariance at 100/200/500
 * Hz (uniform and jittered), CPR edge cases, CMV threshold/degradation, and
 * MDI band coverage.
 */
import { describe, expect, it } from 'vitest';
import { computePilotMetrics, type RawStickStream } from '../src/index.js';
import { analyticMotion, jitteredTimes, makeRawStream, uniformTimes, withTimebase } from './helpers/streams.js';

function stickFirst(stream: RawStickStream) {
  return computePilotMetrics({ mode: 'stick-first', stream });
}

function motionStream(times: readonly number[]): RawStickStream {
  const m = analyticMotion(times);
  return makeRawStream(times, m.roll, m.pitch, m.yaw, m.throttle);
}

describe('docs/04 §10.4 continuous-time invariance across sample rates', () => {
  const variants: Array<{ label: string; times: number[] }> = [
    { label: '100 Hz uniform', times: uniformTimes(100, 20) },
    { label: '200 Hz uniform', times: uniformTimes(200, 20) },
    { label: '500 Hz uniform', times: uniformTimes(500, 20) },
    { label: '100 Hz jittered', times: jitteredTimes(100, 20) },
    { label: '500 Hz jittered', times: jitteredTimes(500, 20) },
  ];

  const reference = stickFirst(motionStream(uniformTimes(500, 20)));

  it.each(variants)('%s yields CPR/CMV/MDI within tolerance of the 500 Hz reference', ({ times }) => {
    const metrics = stickFirst(motionStream(times));
    expect(metrics.cpr.quality.status).toBe('ok');
    expect(metrics.cmv.quality.status).toBe('ok');
    expect(metrics.mdi.quality.status).toBe('ok');
    expect(Math.abs((metrics.cpr.valuePct ?? 0) - (reference.cpr.valuePct ?? 0))).toBeLessThan(1.0);
    expect(Math.abs((metrics.cmv.valueStickPerS ?? 0) - (reference.cmv.valueStickPerS ?? 0))).toBeLessThan(0.05);
    expect(Math.abs((metrics.mdi.valuePct ?? 0) - (reference.mdi.valuePct ?? 0))).toBeLessThan(1.0);
  });
});

describe('docs/04 §4.2 CPR center-band edge cases', () => {
  it('empty center band -> disabled INSUFFICIENT_CENTER_SAMPLES, no all-flight fallback', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.9), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    const { cpr } = stickFirst(stream);
    expect(cpr.valuePct).toBeNull();
    expect(cpr.quality).toEqual({ status: 'disabled', reasons: ['INSUFFICIENT_CENTER_SAMPLES'] });
  });

  it('exact band boundary r = 0.35 is inside; r = 0.36 is outside', () => {
    const times = uniformTimes(100, 2);
    const atEdge = makeRawStream(times, times.map(() => 0.35), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    expect(stickFirst(atEdge).cpr.valuePct).toBeCloseTo(35, 4);
    const justOutside = makeRawStream(times, times.map(() => 0.36), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    expect(stickFirst(justOutside).cpr.quality.status).toBe('disabled');
  });

  it('P90 is time-weighted, not sample-counted (mixed capture rates)', () => {
    // 2 s at 500 Hz with r = 0.10, then 1 s at 50 Hz with r = 0.30.
    // Time share of r = 0.10 is 2/3 < 0.9, so Q0.90 = 0.30 -> CPR = 30.
    // A sample-count quantile would return 0.10 -> CPR = 10.
    const fast = uniformTimes(500, 2);
    const slow = Array.from({ length: 50 }, (_, j) => 2 + j / 50);
    const times = [...fast, ...slow];
    const roll = [...fast.map(() => 0.1), ...slow.map(() => 0.3)];
    const zeros = times.map(() => 0);
    const stream = makeRawStream(times, roll, zeros, zeros, times.map(() => 0.5));
    expect(stickFirst(stream).cpr.valuePct).toBeCloseTo(30, 1);
  });

  it('center time < 0.5 s and center samples < 20 both disable', () => {
    const times = uniformTimes(100, 2);
    const shortCenter = makeRawStream(
      times,
      times.map((t) => (t < 1.6 ? 0.9 : 0.1)),
      times.map(() => 0),
      times.map(() => 0),
      times.map(() => 0.5),
    );
    expect(stickFirst(shortCenter).cpr.quality.reasons).toEqual(['INSUFFICIENT_CENTER_SAMPLES']);

    const sparse = uniformTimes(10, 2);
    const fewSamples = makeRawStream(
      sparse,
      sparse.map((t) => (t < 1.8 ? 0.9 : 0.1)),
      sparse.map(() => 0),
      sparse.map(() => 0),
      sparse.map(() => 0.5),
    );
    expect(stickFirst(fewSamples).cpr.quality.reasons).toEqual(['INSUFFICIENT_CENTER_SAMPLES']);
  });
});

describe('docs/04 §4.3 CMV active threshold and low-rate degradation', () => {
  it('zero-motion input -> disabled INSUFFICIENT_ACTIVE_SAMPLES', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.2), times.map(() => 0.1), times.map(() => 0), times.map(() => 0.5));
    const { cmv } = stickFirst(stream);
    expect(cmv.valueStickPerS).toBeNull();
    expect(cmv.quality.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
  });

  it('ramp just below V_ACTIVE (0.24 stick/s) -> disabled; just above (0.26) -> ok', () => {
    const below = uniformTimes(100, 4);
    const belowStream = makeRawStream(below, below.map((t) => 0.24 * t), below.map(() => 0), below.map(() => 0), below.map(() => 0.5));
    expect(stickFirst(belowStream).cmv.quality.status).toBe('disabled');

    const above = uniformTimes(100, 4);
    const aboveStream = makeRawStream(above, above.map((t) => 0.26 * t), above.map(() => 0), above.map(() => 0), above.map(() => 0.5));
    const { cmv } = stickFirst(aboveStream);
    expect(cmv.quality.status).toBe('ok');
    expect(cmv.valueStickPerS).toBeCloseTo(0.26, 2);
  });

  it('60 Hz capture keeps the CMV value with degraded LOW_EFFECTIVE_RX_RATE', () => {
    const times = uniformTimes(60, 4);
    const stream = makeRawStream(times, times.map((t) => 0.26 * t), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    const { cmv } = stickFirst(stream);
    expect(cmv.valueStickPerS).toBeCloseTo(0.26, 2);
    expect(cmv.quality).toEqual({ status: 'degraded', reasons: ['LOW_EFFECTIVE_RX_RATE'] });
  });

  it('unknown effective RX rate keeps the value with degraded EFFECTIVE_RX_RATE_UNKNOWN', () => {
    const times = uniformTimes(100, 4);
    const stream = withTimebase(
      makeRawStream(times, times.map((t) => 0.26 * t), times.map(() => 0), times.map(() => 0), times.map(() => 0.5)),
      { sampleRateHz: 100, effectiveRxRateHz: null },
    );
    const { cmv } = stickFirst(stream);
    expect(cmv.valueStickPerS).toBeCloseTo(0.26, 2);
    expect(cmv.quality).toEqual({ status: 'degraded', reasons: ['EFFECTIVE_RX_RATE_UNKNOWN'] });
  });

  it('a capture gap splits runs; velocities never cross the gap', () => {
    const clean = uniformTimes(100, 4);
    const gapped = [...clean.slice(0, 200), ...clean.slice(200).map((t) => t + 0.5)];
    const roll = clean.map((t) => 0.26 * t);
    const a = stickFirst(makeRawStream(clean, roll, clean.map(() => 0), clean.map(() => 0), clean.map(() => 0.5)));
    const b = stickFirst(makeRawStream(gapped, roll, clean.map(() => 0), clean.map(() => 0), clean.map(() => 0.5)));
    expect(b.cmv.quality.status).toBe('ok');
    expect(b.cmv.valueStickPerS).toBeCloseTo(a.cmv.valueStickPerS ?? 0, 2);
  });
});

describe('docs/04 §4.4 MDI mid-range distribution', () => {
  it('all active time at the edges -> MDI = 0', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.9), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    const { mdi } = stickFirst(stream);
    expect(mdi.quality.status).toBe('ok');
    expect(mdi.valuePct).toBeCloseTo(0, 6);
  });

  it('all active time in the mid band -> MDI = 100', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.5), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    expect(stickFirst(stream).mdi.valuePct).toBeCloseTo(100, 6);
  });

  it('mixed band usage: half mid, half edge -> MDI = 50', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(
      times,
      times.map((t) => (t < 1 ? 0.5 : 0.9)),
      times.map(() => 0),
      times.map(() => 0),
      times.map(() => 0.5),
    );
    expect(stickFirst(stream).mdi.valuePct).toBeGreaterThan(49);
    expect(stickFirst(stream).mdi.valuePct).toBeLessThan(51);
  });

  it('active time below 0.05 stick radius excluded from the denominator', () => {
    // 1.2 s capture: only 0.3 s at r = 0.5, the rest at r = 0.01 (inactive).
    const times = uniformTimes(100, 1.2);
    const stream = makeRawStream(
      times,
      times.map((t) => (t < 0.3 ? 0.5 : 0.01)),
      times.map(() => 0),
      times.map(() => 0),
      times.map(() => 0.5),
    );
    const { mdi } = stickFirst(stream);
    expect(mdi.valuePct).toBeNull();
    expect(mdi.quality.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
  });

  it('fully inactive capture (r < 0.05) -> disabled', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.01), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    expect(stickFirst(stream).mdi.quality.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
  });
});

describe('docs/04 §4.1 Stick-First piloting-set gates', () => {
  it('capture shorter than 1.0 s disables every stick metric with INSUFFICIENT_ACTIVE_SAMPLES', () => {
    const times = uniformTimes(100, 0.5);
    const stream = makeRawStream(times, times.map(() => 0.5), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    const metrics = stickFirst(stream);
    for (const metric of [metrics.cpr, metrics.cmv, metrics.mdi, metrics.tremor]) {
      expect(metric.quality).toEqual({ status: 'disabled', reasons: ['INSUFFICIENT_ACTIVE_SAMPLES'] });
    }
    expect(metrics.throttleCurve.quality.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
    expect(metrics.throttleCurve.phase).toBe('pre-throttle-curve');
  });

  it('non-positive measured sample rate disables rate-dependent metrics with INVALID_TIMEBASE', () => {
    const stream = makeRawStream([1], [0], [0], [0], [0.5]);
    const metrics = stickFirst(stream);
    expect(metrics.cpr.quality.reasons).toEqual(['INVALID_TIMEBASE']);
    expect(metrics.tremor.quality.reasons).toEqual(['INVALID_TIMEBASE']);
  });

  it('Stick-First never has a SetpointStream: cameraRollYaw is null', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0.3), times.map(() => 0), times.map(() => 0), times.map(() => 0.5));
    expect(stickFirst(stream).cameraRollYaw).toBeNull();
  });
});
