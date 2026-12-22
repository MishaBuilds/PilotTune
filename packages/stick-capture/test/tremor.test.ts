/**
 * docs/04 §4.5 tremor: 8 Hz oscillation detectable at >= 100 Hz, disabled at
 * 60 Hz, SAMPLE_RATE_TOO_LOW with high RX rate, edge trimming, duration
 * thresholds, run skipping, and unknown-rate reasons.
 */
import { describe, expect, it } from 'vitest';
import {
  computePilotMetrics,
  type BlackboxRcCommandStream,
  type RawStickStream,
} from '../src/index.js';
import {
  VERIFIED_SCALE,
  makeBlackboxStream,
  makeRawStream,
  segment,
  uniformTimes,
  withTimebase,
} from './helpers/streams.js';

function tremorStream(
  times: readonly number[],
  roll: readonly number[],
  pitch: readonly number[],
): RawStickStream {
  return makeRawStream(times, roll, pitch, times.map(() => 0), times.map(() => 0.5));
}

function tremorSignal(durationS: number, fs: number, oscAmplitude: number): { times: number[]; roll: number[]; pitch: number[] } {
  const times = uniformTimes(fs, durationS);
  const roll: number[] = [];
  const pitch: number[] = [];
  for (const t of times) {
    roll.push(0.3 * Math.sin(2 * Math.PI * 0.35 * t) + oscAmplitude * Math.sin(2 * Math.PI * 8 * t));
    pitch.push(0.3 * Math.cos(2 * Math.PI * 0.3 * t) + oscAmplitude * Math.sin(2 * Math.PI * 8 * t + 1.2));
  }
  return { times, roll, pitch };
}

function tremorOf(stream: RawStickStream): { valuePct: number | null; status: string; reasons: string[] } {
  const metrics = computePilotMetrics({ mode: 'stick-first', stream });
  return {
    valuePct: metrics.tremor.valuePct,
    status: metrics.tremor.quality.status,
    reasons: [...metrics.tremor.quality.reasons],
  };
}

describe('docs/04 §4.5 tremor analysis', () => {
  it('known 8 Hz oscillation at 200 Hz is detectable (TREMOR_PCT ≈ 20%)', () => {
    const { times, roll, pitch } = tremorSignal(6, 200, 0.06);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('ok');
    expect(t.reasons).toEqual([]);
    expect(t.valuePct).toBeGreaterThan(10);
    expect(t.valuePct).toBeLessThan(30);
  });

  it('clean slow motion yields a near-zero tremor ratio', () => {
    const { times, roll, pitch } = tremorSignal(6, 200, 0);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('ok');
    expect(t.valuePct).toBeLessThan(2);
  });

  it('8 Hz oscillation at exactly 100 Hz sample rate is still detectable', () => {
    const { times, roll, pitch } = tremorSignal(6, 100, 0.06);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('ok');
    expect(t.valuePct).toBeGreaterThan(8);
    expect(t.valuePct).toBeLessThan(32);
  });

  it('60 Hz capture disables tremor with LOW_EFFECTIVE_RX_RATE (and SAMPLE_RATE_TOO_LOW)', () => {
    const { times, roll, pitch } = tremorSignal(6, 60, 0.06);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('disabled');
    expect(t.reasons).toEqual(['LOW_EFFECTIVE_RX_RATE', 'SAMPLE_RATE_TOO_LOW']);
    expect(t.valuePct).toBeNull();
  });

  it('high effectiveRxRateHz with sampleRateHz < 100 -> SAMPLE_RATE_TOO_LOW only', () => {
    // Synthetic Full Loop stream: 80 Hz log timebase, 250 Hz declared RX rate.
    const times = uniformTimes(80, 4);
    const rc = times.map(() => 150);
    const data = { timeS: times, rcRoll: rc, rcPitch: times.map(() => 0), rcYaw: times.map(() => 0), rcThrottle: times.map(() => 1500) };
    const base = makeBlackboxStream(data, VERIFIED_SCALE);
    const stream: BlackboxRcCommandStream = {
      ...base,
      rx: { ...base.rx, effectiveRxRateHz: 250 },
      timebase: { sampleRateHz: 80, effectiveRxRateHz: 250 },
    };
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream,
      segments: [segment('s1', 'hover', 0, 4, true)],
      setpoint: null,
      cameraAngle: null,
    });
    expect(metrics.tremor.quality).toEqual({ status: 'disabled', reasons: ['SAMPLE_RATE_TOO_LOW'] });
  });

  it('unknown effective RX rate -> EFFECTIVE_RX_RATE_UNKNOWN', () => {
    const { times, roll, pitch } = tremorSignal(6, 200, 0.06);
    const stream = withTimebase(tremorStream(times, roll, pitch), { sampleRateHz: 200, effectiveRxRateHz: null });
    expect(tremorOf(stream).reasons).toEqual(['EFFECTIVE_RX_RATE_UNKNOWN']);
  });

  it('0.5 s edge trimming excludes bursts confined to the run edges', () => {
    // 8 Hz burst only in the first and last 0.25 s; the trimmed middle is clean.
    const times = uniformTimes(200, 4);
    const roll: number[] = [];
    const pitch: number[] = [];
    for (const t of times) {
      const burst = t < 0.25 || t > 3.75 ? 0.25 * Math.sin(2 * Math.PI * 8 * t) : 0;
      roll.push(0.3 * Math.sin(2 * Math.PI * 0.3 * t) + burst);
      pitch.push(0.3 * Math.cos(2 * Math.PI * 0.28 * t) + burst);
    }
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('ok');
    expect(t.valuePct).toBeLessThan(3);
  });

  it('runs shorter than 2.5 s are skipped; a lone 2.4 s run is insufficient', () => {
    const { times, roll, pitch } = tremorSignal(2.4, 200, 0.06);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('disabled');
    expect(t.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
  });

  it('a 3.0 s run passes: exactly 2.0 s remain after edge trimming', () => {
    const { times, roll, pitch } = tremorSignal(3, 200, 0.06);
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.status).toBe('ok');
    expect(t.valuePct).toBeGreaterThan(8);
  });

  it('RMS sums across runs: two gapped 3 s runs match the unbroken 6 s signal', () => {
    const single = tremorSignal(6, 200, 0.06);
    const splitTimes = [...single.times.slice(0, 600), ...single.times.slice(600).map((t) => t + 0.5)];
    const splitRoll = [...single.roll.slice(0, 600), ...single.roll.slice(600)];
    const splitPitch = [...single.pitch.slice(0, 600), ...single.pitch.slice(600)];
    const a = tremorOf(tremorStream(single.times, single.roll, single.pitch));
    const b = tremorOf(tremorStream(splitTimes, splitRoll, splitPitch));
    expect(b.status).toBe('ok');
    expect(Math.abs((b.valuePct ?? 0) - (a.valuePct ?? 0))).toBeLessThan(2);
  });

  it('two 2.4 s runs (each below the run minimum) are insufficient together', () => {
    const half = tremorSignal(2.4, 200, 0.06);
    const times = [...half.times, ...half.times.map((t) => t + 3)];
    const roll = [...half.roll, ...half.roll];
    const pitch = [...half.pitch, ...half.pitch];
    const t = tremorOf(tremorStream(times, roll, pitch));
    expect(t.reasons).toEqual(['INSUFFICIENT_ACTIVE_SAMPLES']);
  });
});
