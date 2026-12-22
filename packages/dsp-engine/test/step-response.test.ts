import { describe, expect, it } from 'vitest';

import { computeDspReport } from '../src/dsp.js';
import { computeStepResponseReport } from '../src/stepResponse.js';
import type {
  GyroStreamInput,
  SetpointStreamInput,
  StepResponseAxis,
} from '../src/types.js';
import {
  buildGyro,
  buildSetpoint,
  buildThrottle,
  confirmedSegment,
  jitteredTimes,
  makeRng,
  rbs,
  simulateFirstOrder,
  simulateSecondOrder,
  uniformTimes,
} from './synth.js';

const FS = 1000;

/** Square-wave roll excitation: peak 400 deg/s, 5 Hz. */
function squareRoll(count: number): Float64Array {
  const x = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    x[i] = Math.floor(i / 100) % 2 === 0 ? 400 : -400;
  }
  return x;
}

/**
 * Pseudo-random binary excitation on all three axes (dense harmonics make the
 * regularized deconvolution well-conditioned).
 */
function rbsAxes(count: number): readonly Float64Array[] {
  return [
    rbs(count, 1, 400),
    rbs(count, 2, 400),
    rbs(count, 3, 400),
  ];
}

function plantStreams(
  gyroRoll: Float64Array,
  timeS: Float64Array,
  fullScaleDps: number | null,
): { gyro: GyroStreamInput; setpoint: SetpointStreamInput } {
  const x = squareRoll(timeS.length);
  const flat = new Float64Array(timeS.length);
  return {
    setpoint: buildSetpoint(timeS, x, flat, flat),
    gyro: buildGyro(timeS, [gyroRoll, flat, flat], { fullScaleDps }),
  };
}

const SEGMENTS = [confirmedSegment('seg', 'punch-outs', 0, 10)];

describe('Step Response: synthetic plants recover delay/rise/overshoot (docs/04 section 6)', () => {
  it('a first-order plant recovers delay, rise time, and bandwidth', () => {
    const count = 10 * FS; // 10 s
    const timeS = uniformTimes(count, FS);
    const sp = rbsAxes(count);
    const tau = 0.02; // 20 ms time constant
    const delaySamples = 30; // 30 ms pure delay
    const gyroAxes = [
      simulateFirstOrder(sp[0]!, FS, tau, delaySamples),
      simulateFirstOrder(sp[1]!, FS, tau, delaySamples),
      simulateFirstOrder(sp[2]!, FS, tau, delaySamples),
    ];
    const setpoint = buildSetpoint(timeS, sp[0]!, sp[1]!, sp[2]!);
    const gyro = buildGyro(timeS, gyroAxes, { fullScaleDps: 2000 });
    const report = computeStepResponseReport(setpoint, gyro, SEGMENTS);
    expect(report.quality.status).toBe('ok');
    expect(report.quality.reasons).toHaveLength(0);
    expect(report.sampleRateHz).toBe(FS);
    expect(report.windowS).toBe(0.5);
    expect(report.strideS).toBe(0.1);
    expect(report.resample).toEqual({
      sourceRateHz: FS,
      targetRateHz: FS,
      method: 'none',
    });
    expect(report.activeWindows).toBeGreaterThanOrEqual(3);
    const roll: StepResponseAxis = report.axes.roll!;
    expect(roll.quality.status).toBe('ok');
    // True delay 30 ms plus first-order t10 (~2.1 ms).
    expect(roll.delayMs!).toBeGreaterThan(15);
    expect(roll.delayMs!).toBeLessThan(60);
    // True rise time 2.2 * tau ~ 44 ms.
    expect(roll.riseTimeMs!).toBeGreaterThan(20);
    expect(roll.riseTimeMs!).toBeLessThan(80);
    // First order: no overshoot.
    expect(roll.overshootPct!).toBeLessThan(5);
    // True cutoff 1 / (2*pi*tau) ~ 7.96 Hz.
    expect(roll.bandwidthHz!).toBeGreaterThan(4);
    expect(roll.bandwidthHz!).toBeLessThan(16);
    // Deterministic plant: coherence near 1 on every excited axis.
    expect(roll.coherence!).toBeGreaterThan(0.8);
    expect(report.axes.pitch!.coherence!).toBeGreaterThan(0.8);
    expect(roll.trackingErrorRmsDps!).toBeGreaterThan(0);
  });

  it('a second-order underdamped plant recovers overshoot', () => {
    const count = 10 * FS;
    const timeS = uniformTimes(count, FS);
    const sp = rbsAxes(count);
    const zeta = 0.45;
    const wn = 2 * Math.PI * 12; // ~75.4 rad/s
    const gyroAxes = [
      simulateSecondOrder(sp[0]!, FS, zeta, wn, 10),
      simulateSecondOrder(sp[1]!, FS, zeta, wn, 10),
      simulateSecondOrder(sp[2]!, FS, zeta, wn, 10),
    ];
    const setpoint = buildSetpoint(timeS, sp[0]!, sp[1]!, sp[2]!);
    const gyro = buildGyro(timeS, gyroAxes, { fullScaleDps: 2000 });
    const report = computeStepResponseReport(setpoint, gyro, SEGMENTS);
    expect(report.quality.status).toBe('ok');
    const roll = report.axes.roll!;
    expect(roll.quality.status).toBe('ok');
    // Theoretical overshoot exp(-pi*zeta/sqrt(1-zeta^2)) ~ 20.5%.
    expect(roll.overshootPct!).toBeGreaterThan(8);
    expect(roll.overshootPct!).toBeLessThan(35);
    expect(roll.delayMs!).toBeGreaterThan(4);
    expect(roll.delayMs!).toBeLessThan(50);
    expect(roll.riseTimeMs!).toBeGreaterThan(8);
    expect(roll.riseTimeMs!).toBeLessThan(60);
  });
});

describe('Step Response: degradation paths', () => {
  it('marks an axis degraded with COHERENCE_BELOW_THRESHOLD when coherence < 0.5', () => {
    const count = 10 * FS;
    const timeS = uniformTimes(count, FS);
    const rng = makeRng(99);
    const x = squareRoll(count);
    const noisy = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      // 0.7 gain tracking plus noise power above the signal power.
      const u = i >= 20 ? x[i - 20]! : 0;
      noisy[i] = 0.7 * u + (rng() * 2 - 1) * 600;
    }
    const { gyro, setpoint } = plantStreams(noisy, timeS, 2000);
    const report = computeStepResponseReport(setpoint, gyro, SEGMENTS);
    const roll = report.axes.roll!;
    expect(roll.coherence!).not.toBeNull();
    expect(roll.coherence!).toBeLessThan(0.5);
    expect(roll.quality.status).toBe('degraded');
    expect(roll.quality.reasons).toContain('COHERENCE_BELOW_THRESHOLD');
    expect(report.quality.status).toBe('degraded');
  });

  it('excludes clipped windows and marks the axis degraded GYRO_CLIPPING', () => {
    const count = 10 * FS;
    const timeS = uniformTimes(count, FS);
    const x = squareRoll(count);
    const y = simulateFirstOrder(x, FS, 0.02, 30);
    // Saturate the first 900 samples: windows starting at 0..400 are excluded.
    for (let i = 0; i < 900; i += 7) y[i] = 1990;
    const { gyro, setpoint } = plantStreams(y, timeS, 2000);
    const report = computeStepResponseReport(setpoint, gyro, SEGMENTS);
    const roll = report.axes.roll!;
    expect(roll.quality.status).toBe('degraded');
    expect(roll.quality.reasons).toContain('GYRO_CLIPPING');
    // Still computed from the remaining >= 3 windows.
    expect(roll.delayMs).not.toBeNull();
  });

  it('never claims clean clipping with an unverified scale: degraded INPUT_SCALE_UNAVAILABLE', () => {
    const count = 10 * FS;
    const timeS = uniformTimes(count, FS);
    const x = squareRoll(count);
    const y = simulateFirstOrder(x, FS, 0.02, 30);
    for (let i = 0; i < 900; i += 7) y[i] = 1990; // would clip if scale existed
    const { gyro, setpoint } = plantStreams(y, timeS, null);
    const report = computeStepResponseReport(setpoint, gyro, SEGMENTS);
    for (const axis of ['roll', 'pitch', 'yaw'] as const) {
      const a = report.axes[axis]!;
      if (a.quality.status === 'disabled') continue;
      expect(a.quality.reasons).toContain('INPUT_SCALE_UNAVAILABLE');
      expect(a.quality.reasons).not.toContain('GYRO_CLIPPING');
    }
    expect(report.axes.roll!.quality.status).toBe('degraded');
    expect(report.axes.roll!.quality.reasons).toEqual(['INPUT_SCALE_UNAVAILABLE']);
  });

  it('rejects flat windows: no setpoint peak means no accepted windows', () => {
    const count = 5 * FS;
    const timeS = uniformTimes(count, FS);
    const constant = new Float64Array(count).fill(50); // peak 50 < 100 deg/s
    const flat = new Float64Array(count);
    const setpoint = buildSetpoint(timeS, constant, flat, flat);
    const gyro = buildGyro(timeS, [constant, flat, flat], { fullScaleDps: 2000 });
    const report = computeStepResponseReport(setpoint, gyro, [
      confirmedSegment('seg', 'punch-outs', 0, 5),
    ]);
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toContain('INSUFFICIENT_ACTIVE_SAMPLES');
    expect(report.axes.roll!.delayMs).toBeNull();
  });

  it('disables with SAMPLE_RATE_TOO_LOW when 399.6 Hz floors to 399', () => {
    const fs = 399.6;
    const count = 2000;
    const timeS = new Float64Array(count);
    for (let i = 0; i < count; i++) timeS[i] = i / fs;
    const x = squareRoll(count);
    const y = simulateFirstOrder(x, fs, 0.02, 10);
    const { gyro, setpoint } = plantStreams(y, timeS, 2000);
    const report = computeStepResponseReport(setpoint, gyro, [
      confirmedSegment('seg', 'punch-outs', 0, count / fs),
    ]);
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toEqual(['SAMPLE_RATE_TOO_LOW']);
    expect(report.axes.roll).toBeNull();
  });
});

describe('Step Response: resampling and report metadata', () => {
  it('caps at 2000 Hz with a low-pass when the native rate is higher (lowpass-linear)', () => {
    const fs = 2500;
    const count = 8 * fs;
    const timeS = uniformTimes(count, fs);
    const x = rbs(count, 5, 400);
    const y = simulateFirstOrder(x, fs, 0.02, 50); // 20 ms pure delay
    const flat = new Float64Array(count);
    const setpoint = buildSetpoint(timeS, x, flat, flat);
    const gyro = buildGyro(timeS, [y, flat, flat], { fullScaleDps: 2000 });
    const report = computeStepResponseReport(setpoint, gyro, [
      confirmedSegment('seg', 'punch-outs', 0, 8),
    ]);
    expect(report.sampleRateHz).toBe(2000);
    expect(report.resample.method).toBe('lowpass-linear');
    expect(report.resample.sourceRateHz).toBeCloseTo(fs, 6);
    const roll = report.axes.roll!;
    expect(roll.quality.status).toBe('ok');
    expect(roll.delayMs!).toBeGreaterThan(10);
    expect(roll.delayMs!).toBeLessThan(45);
  });

  it('uses method linear for jittered timestamps at the native rate', () => {
    const rng = makeRng(5);
    const count = 8 * FS;
    const timeS = jitteredTimes(count, FS, 2e-4, rng);
    const x = rbs(count, 6, 400);
    const y = simulateFirstOrder(x, FS, 0.02, 30);
    const flat = new Float64Array(count);
    const setpoint = buildSetpoint(timeS, x, flat, flat);
    const gyro = buildGyro(timeS, [y, flat, flat], { fullScaleDps: 2000 });
    const report = computeStepResponseReport(setpoint, gyro, [
      confirmedSegment('seg', 'punch-outs', 0, 8),
    ]);
    expect(report.resample.method).toBe('linear');
    expect(report.sampleRateHz).toBe(FS);
  });
});

describe('Step Response: missing input streams at the DspReport level', () => {
  const count = 10 * FS;
  const timeS = uniformTimes(count, FS);
  const x = squareRoll(count);
  const y = simulateFirstOrder(x, FS, 0.02, 30);
  const { gyro, setpoint } = plantStreams(y, timeS, 2000);
  const throttle = buildThrottle(timeS, new Float64Array(count).fill(0.5));
  const segments = SEGMENTS;

  it('stepResponse is null with INPUT_STREAM_UNAVAILABLE when setpoint is missing', () => {
    const report = computeDspReport({
      group: 'punch-outs',
      gyro,
      setpoint: null,
      throttle,
      confirmedSegments: segments,
    });
    expect(report.stepResponse).toBeNull();
    expect(report.fftFiltered).not.toBeNull();
    expect(report.quality.status).toBe('degraded');
    expect(report.quality.reasons).toContain('INPUT_STREAM_UNAVAILABLE');
  });

  it('the whole group is disabled with INPUT_STREAM_UNAVAILABLE when both streams are missing', () => {
    const report = computeDspReport({
      group: 'punch-outs',
      gyro: null,
      setpoint: null,
      throttle,
      confirmedSegments: segments,
    });
    expect(report.stepResponse).toBeNull();
    expect(report.fftFiltered).toBeNull();
    expect(report.fftUnfiltered).toBeNull();
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toEqual(['INPUT_STREAM_UNAVAILABLE']);
  });

  it('computes an fftUnfiltered report when the unfiltered column exists', () => {
    const flat = new Float64Array(count);
    const gyroUnfiltered = buildGyro(timeS, [y, flat, flat], {
      fullScaleDps: 2000,
      unfilteredAxes: [y, flat, flat],
    });
    const report = computeDspReport({
      group: 'punch-outs',
      gyro: gyroUnfiltered,
      setpoint,
      throttle,
      confirmedSegments: segments,
    });
    expect(report.fftUnfiltered).not.toBeNull();
    expect(report.fftUnfiltered!.source).toBe('unfiltered-gyro');
    expect(report.stepResponse).not.toBeNull();
  });
});
