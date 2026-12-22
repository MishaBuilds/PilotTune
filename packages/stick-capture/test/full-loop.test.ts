/**
 * docs/04 §4.1 Full Loop: scale gates ([VERIFY] V-8), confirmed-segment
 * piloting set excluding `land`, raw + RX detection staying available, and
 * normalization through the verified scale.
 */
import { describe, expect, it } from 'vitest';
import {
  computePilotMetrics,
  confirmedPilotingWindows,
  type BlackboxRcCommandStream,
} from '../src/index.js';
import {
  UNVERIFIED_SCALE,
  VERIFIED_SCALE,
  makeBlackboxStream,
  makeRcCommandData,
  segment,
} from './helpers/streams.js';

function gatedStream(scale: BlackboxRcCommandStream['scale']): BlackboxRcCommandStream {
  const data = makeRcCommandData(500, 2, 2);
  return makeBlackboxStream(data, scale);
}

describe('docs/04 §10.4 scale gates ([VERIFY] V-8)', () => {
  it('scale === null disables normalized metrics and throttle curve with INPUT_SCALE_UNAVAILABLE', () => {
    const stream = gatedStream(null);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality).toEqual({ status: 'disabled', reasons: ['INPUT_SCALE_UNAVAILABLE'] });
    expect(metrics.cmv.quality).toEqual({ status: 'disabled', reasons: ['INPUT_SCALE_UNAVAILABLE'] });
    expect(metrics.mdi.quality).toEqual({ status: 'disabled', reasons: ['INPUT_SCALE_UNAVAILABLE'] });
    expect(metrics.tremor.quality).toEqual({ status: 'disabled', reasons: ['INPUT_SCALE_UNAVAILABLE'] });
    expect(metrics.throttleCurve.quality).toEqual({ status: 'disabled', reasons: ['INPUT_SCALE_UNAVAILABLE'] });
    expect(metrics.throttleCurve.p10).toBeNull();
    expect(metrics.throttleCurve.p50).toBeNull();
    expect(metrics.throttleCurve.p90).toBeNull();
  });

  it('scale.verified !== true behaves exactly like a missing scale', () => {
    const stream = gatedStream(UNVERIFIED_SCALE);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality.reasons).toEqual(['INPUT_SCALE_UNAVAILABLE']);
    expect(metrics.throttleCurve.quality.reasons).toEqual(['INPUT_SCALE_UNAVAILABLE']);
  });

  it('raw values and RX detection remain available when the scale is missing', () => {
    const stream = gatedStream(null);
    // RX detection is computed from the raw tuples and stays intact.
    expect(stream.rx.reason).toBe('OK');
    expect(stream.rx.effectiveRxRateHz).toBeCloseTo(250, 1);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.inputSource).toBe('blackbox-rc-command');
    expect(metrics.timebase).toEqual(stream.timebase);
  });
});

describe('docs/04 §4.1 Full Loop piloting set', () => {
  it('confirmed segments excluding land define the piloting set', () => {
    // rcRoll 250 -> normalized 0.5 (mid band) for t < 2; rcRoll 475 -> 0.95 (edge) after.
    const times = Array.from({ length: 801 }, (_, i) => i / 200);
    const data = {
      timeS: times,
      rcRoll: times.map((t) => (t <= 2 ? 250 : 475)),
      rcPitch: times.map(() => 0),
      rcYaw: times.map(() => 0),
      rcThrottle: times.map(() => 1500),
    };
    const stream = makeBlackboxStream(data, VERIFIED_SCALE);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [
        segment('hover', 'hover', 0, 2, true),
        segment('land', 'land', 2, 4, true),
      ],
      setpoint: null,
      cameraAngle: null,
    });
    // Only the hover window counts: r = 0.5 the whole time -> MDI = 100.
    // If land were wrongly included, MDI would drop toward 50.
    expect(metrics.mdi.quality.status).toBe('ok');
    expect(metrics.mdi.valuePct).toBeGreaterThan(99);
    expect(metrics.mdi.valuePct).toBeLessThanOrEqual(100);
  });

  it('no confirmed piloting segment -> NO_CONFIRMED_SEGMENTS', () => {
    const stream = gatedStream(VERIFIED_SCALE);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 2, false)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality.reasons).toEqual(['NO_CONFIRMED_SEGMENTS']);
    expect(metrics.mdi.quality.reasons).toEqual(['NO_CONFIRMED_SEGMENTS']);
  });

  it('only confirmed land segments -> NO_CONFIRMED_SEGMENTS', () => {
    const stream = gatedStream(VERIFIED_SCALE);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'land', 0, 2, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality.reasons).toEqual(['NO_CONFIRMED_SEGMENTS']);
  });

  it('missing scale AND no confirmed segments report both reasons in order', () => {
    const stream = gatedStream(null);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality.reasons).toEqual(['INPUT_SCALE_UNAVAILABLE', 'NO_CONFIRMED_SEGMENTS']);
  });

  it('normalization flows through the verified scale (rcRoll 150/500 -> 0.3)', () => {
    const times = Array.from({ length: 401 }, (_, i) => i / 200);
    const data = {
      timeS: times,
      rcRoll: times.map(() => 150),
      rcPitch: times.map(() => 0),
      rcYaw: times.map(() => 0),
      rcThrottle: times.map(() => 1500),
    };
    const stream = makeBlackboxStream(data, VERIFIED_SCALE);
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.cpr.quality.status).toBe('ok');
    expect(metrics.cpr.valuePct).toBeCloseTo(30, 4);
  });
});

describe('confirmedPilotingWindows merging', () => {
  it('confirmed non-land segments merge when overlapping or touching', () => {
    const windows = confirmedPilotingWindows([
      segment('a', 'hover', 0, 2, true),
      segment('b', 'punch-outs', 2, 4, true),
      segment('c', 'snap-rolls', 3, 3.5, true),
      segment('d', 'hover', 10, 12, true),
      segment('unconfirmed', 'hover', 20, 22, false),
      segment('landing', 'land', 12, 14, true),
    ]);
    expect(windows).toEqual([
      { startS: 0, endS: 4 },
      { startS: 10, endS: 12 },
    ]);
  });
});
