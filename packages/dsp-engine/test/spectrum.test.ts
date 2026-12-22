import { describe, expect, it } from 'vitest';

import { computeFftReport, computeGyroSpectrum } from '../src/spectrum.js';
import type {
  FftReport,
  GyroStreamInput,
  ThrottleColumn,
} from '../src/types.js';
import {
  buildGyro,
  buildThrottle,
  confirmedSegment,
  makeRng,
  uniformTimes,
} from './synth.js';

const FS = 1000;
const N_FFT = 512; // 2^clamp(floor(log2(1000)), 8, 10)
const DF = FS / N_FFT;

function sineRollGyro(
  durationS: number,
  amplitude: number,
  freqHz: number,
  fullScaleDps: number | null,
  scaleSource: GyroStreamInput['scaleSource'] = 'verified-adapter',
): { gyro: GyroStreamInput; timeS: Float64Array } {
  const timeS = uniformTimes(Math.round(durationS * FS), FS);
  const roll = new Float64Array(timeS.length);
  for (let i = 0; i < timeS.length; i++) {
    roll[i] = amplitude * Math.sin(2 * Math.PI * freqHz * timeS[i]!);
  }
  const flat = new Float64Array(timeS.length);
  return {
    gyro: buildGyro(timeS, [roll, flat, flat], { fullScaleDps, scaleSource }),
    timeS,
  };
}

function fullLogSegment(durationS: number) {
  return [confirmedSegment('seg-all', 'hover', 0, durationS)];
}

function highThrottle(timeS: Float64Array): ThrottleColumn {
  return buildThrottle(timeS, new Float64Array(timeS.length).fill(0.5));
}

describe('FFT: known sine peak, PSD scaling, Parseval (docs/04 section 5)', () => {
  it('places an aligned sine peak at the exact bin with the analytic PSD value', () => {
    const amplitude = 50;
    const freqHz = 51 * DF; // exactly aligned: bin 51
    const { gyro, timeS } = sineRollGyro(8, amplitude, freqHz, 2000);
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(8),
    );
    expect(report.quality.status).toBe('ok');
    const roll = report.axes.roll!;
    expect(roll).not.toBeNull();
    const peak = roll.peaks[0]!;
    expect(Math.abs(peak.frequencyHz - freqHz)).toBeLessThan(DF);
    // Analytic Hann-windowed single-bin PSD: A^2 * N / (3 * fs).
    const expected = (amplitude * amplitude * N_FFT) / (3 * FS);
    expect(peak.psd).toBeGreaterThan(expected * 0.97);
    expect(peak.psd).toBeLessThan(expected * 1.03);
    expect(peak.prominenceDb).toBeGreaterThanOrEqual(6);
    // Band RMS over [40, 450] Hz carries the full sine power A^2 / 2.
    expect(roll.bandRmsDps!).toBeGreaterThan(amplitude / Math.SQRT2 * 0.95);
    expect(roll.bandRmsDps!).toBeLessThan(amplitude / Math.SQRT2 * 1.05);
  });

  it('finds an unaligned sine peak within one frequency bin', () => {
    const { gyro, timeS } = sineRollGyro(8, 40, 100, 2000);
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(8),
    );
    const peak = report.axes.roll!.peaks[0]!;
    expect(Math.abs(peak.frequencyHz - 100)).toBeLessThanOrEqual(DF);
  });

  it('satisfies Parseval: the one-sided PSD integrates to the signal variance', () => {
    const rng = makeRng(42);
    const count = N_FFT * 16; // exactly 16 non-overlapping windows
    const timeS = uniformTimes(count, FS);
    const roll = new Float64Array(count);
    let mean = 0;
    for (let i = 0; i < count; i++) {
      roll[i] = (rng() * 2 - 1) * 10;
      mean += roll[i]!;
    }
    mean /= count;
    let variance = 0;
    for (let i = 0; i < count; i++) {
      const d = roll[i]! - mean;
      variance += d * d;
    }
    variance /= count;
    const flat = new Float64Array(count);
    const gyro = buildGyro(timeS, [roll, flat, flat], { fullScaleDps: 2000 });
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(count / FS),
    );
    const psd = report.axes.roll!.psd;
    let integral = 0;
    for (let k = 0; k < psd.length; k++) {
      integral += psd[k]! * DF;
    }
    expect(integral).toBeGreaterThan(variance * 0.9);
    expect(integral).toBeLessThan(variance * 1.1);
  });
});

describe('FFT: ResampleInfo method selection (docs/04 section 5 step 1)', () => {
  it('uses method none for uniform samples at an integer native rate', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, 2000);
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(4),
    );
    expect(report.resample).toEqual({
      sourceRateHz: FS,
      targetRateHz: FS,
      method: 'none',
    });
    expect(report.sampleRateHz).toBe(FS);
  });

  it('floors a fractional native rate 500.5 Hz to 500 and low-passes (lowpass-linear)', () => {
    const fsNative = 500.5;
    const count = 1600; // 3.196 s -> N_fft 256 at fs_u 500 -> >= 4 windows
    const timeS = new Float64Array(count);
    for (let i = 0; i < count; i++) timeS[i] = i / fsNative;
    const roll = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      roll[i] = 30 * Math.sin(2 * Math.PI * 100 * timeS[i]!);
    }
    const flat = new Float64Array(count);
    const gyro = buildGyro(timeS, [roll, flat, flat], { fullScaleDps: 2000 });
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      buildThrottle(timeS, new Float64Array(count).fill(0.5)),
      [confirmedSegment('seg', 'hover', 0, timeS[count - 1]!)],
    );
    expect(report.sampleRateHz).toBe(500);
    expect(report.resample.method).toBe('lowpass-linear');
    expect(report.resample.sourceRateHz).toBeCloseTo(500.5, 6);
    // The 100 Hz sine survives resampling well below the 225 Hz cutoff.
    const peak = report.axes.roll!.peaks[0]!;
    expect(Math.abs(peak.frequencyHz - 100)).toBeLessThan(
      500 / 256 + 0.5,
    );
  });

  it('uses method linear for non-uniform spacing at the native rate', () => {
    // Exact binary timestamps: n_i / 2^20 with base step 1024 units (fs 1024)
    // and +/-64 jitter units. The measured rate is exactly 1024 (integer
    // arithmetic through the whole span), so no low-pass is needed, but the
    // spacing is non-uniform -> linear resampling.
    const count = 4200;
    const timeS = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const jitter =
        i === 0 || i === count - 1 ? 0 : i % 2 === 0 ? 64 : -64;
      timeS[i] = (i * 1024 + jitter) / 2 ** 20;
    }
    const roll = new Float64Array(count).fill(0);
    const flat = new Float64Array(count);
    const gyro = buildGyro(timeS, [roll, flat, flat], { fullScaleDps: 2000 });
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      buildThrottle(timeS, new Float64Array(count).fill(0.5)),
      [confirmedSegment('seg', 'hover', 0, timeS[count - 1]!)],
    );
    expect(report.resample.method).toBe('linear');
    expect(report.resample.targetRateHz).toBe(1024);
  });
});

describe('FFT: missing-data paths (docs/04 section 5 step 5)', () => {
  it('fullScaleDps null computes the FFT degraded with INPUT_SCALE_UNAVAILABLE', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, null);
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(4),
    );
    expect(report.axes.roll).not.toBeNull();
    expect(report.quality.status).toBe('degraded');
    expect(report.quality.reasons).toContain('INPUT_SCALE_UNAVAILABLE');
  });

  it('scaleSource unavailable computes the FFT degraded with INPUT_SCALE_UNAVAILABLE', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, 2000, 'unavailable');
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(4),
    );
    expect(report.quality.status).toBe('degraded');
    expect(report.quality.reasons).toEqual(['INPUT_SCALE_UNAVAILABLE']);
  });

  it('missing throttle analyzes within confirmed segments degraded with THROTTLE_UNAVAILABLE', () => {
    const { gyro } = sineRollGyro(4, 20, 100, 2000);
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      null,
      fullLogSegment(4),
    );
    expect(report.axes.roll).not.toBeNull();
    expect(report.quality.status).toBe('degraded');
    expect(report.quality.reasons).toEqual(['THROTTLE_UNAVAILABLE']);
  });

  it('disables with SAMPLE_RATE_TOO_LOW below 400 Hz', () => {
    const fs = 399.6;
    const count = 2000;
    const timeS = new Float64Array(count);
    for (let i = 0; i < count; i++) timeS[i] = i / fs;
    const flat = new Float64Array(count);
    const gyro = buildGyro(timeS, [flat, flat, flat], { fullScaleDps: 2000 });
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      buildThrottle(timeS, new Float64Array(count).fill(0.5)),
      [confirmedSegment('seg', 'hover', 0, timeS[count - 1]!)],
    );
    expect(report.axes.roll).toBeNull();
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toEqual(['SAMPLE_RATE_TOO_LOW']);
  });
});

describe('FFT: throttle gating and clipping exclusion', () => {
  it('drops windows with fewer than 50% in-flight samples and disables below 4 windows', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, 2000);
    const lowThrottle = buildThrottle(
      timeS,
      new Float64Array(timeS.length).fill(0.1),
    );
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      lowThrottle,
      fullLogSegment(4),
    );
    expect(report.axes.roll).toBeNull();
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toContain('INSUFFICIENT_ACTIVE_SAMPLES');
  });

  it('excludes clipped windows and disables with GYRO_CLIPPING when fewer than 4 remain', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, 2000);
    // Push the whole roll channel past 0.98 * 2000.
    for (let i = 0; i < gyro.gyroDps.length; i += 3) {
      gyro.gyroDps[i] = 1990;
    }
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(4),
    );
    expect(report.axes.roll).toBeNull();
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toEqual(['GYRO_CLIPPING']);
  });

  it('keeps computing (degraded) rather than excluding when the scale is unverified', () => {
    const { gyro, timeS } = sineRollGyro(4, 20, 100, null);
    for (let i = 0; i < gyro.gyroDps.length; i += 3) {
      gyro.gyroDps[i] = 50000; // would clip if a scale existed
    }
    const report = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      fullLogSegment(4),
    );
    expect(report.axes.roll).not.toBeNull();
    expect(report.quality.reasons).toContain('INPUT_SCALE_UNAVAILABLE');
    expect(report.quality.reasons).not.toContain('GYRO_CLIPPING');
  });
});

describe('FFT: windows never straddle segment or group boundaries', () => {
  const durationS = 5.12;
  const count = Math.round(durationS * FS);

  function twoToneGyro(): { gyro: GyroStreamInput; timeS: Float64Array } {
    const timeS = uniformTimes(count, FS);
    const roll = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const t = timeS[i]!;
      // 250 Hz tone only during the second segment [2.56, 5.12).
      roll[i] = t >= 2.56 ? 200 * Math.sin(2 * Math.PI * 250 * t) : 0;
    }
    const flat = new Float64Array(count);
    return {
      gyro: buildGyro(timeS, [roll, flat, flat], { fullScaleDps: 2000 }),
      timeS,
    };
  }

  it('tiles non-overlapping windows per segment with exact sample counts', () => {
    const { gyro, timeS } = twoToneGyro();
    const report: FftReport = computeFftReport(
      gyro,
      'filtered-gyro',
      highThrottle(timeS),
      [
        confirmedSegment('a', 'hover', 0, 2.56),
        confirmedSegment('b', 'punch-outs', 2.56, 5.12),
      ],
    );
    // 2560 samples per segment -> exactly 5 windows of 512 each.
    expect(report.segmentSamples).toBe(10 * N_FFT);
    // Energy is entirely inside the second segment's windows.
    const roll = report.axes.roll!;
    // Tone power 200^2/2 split over half the windows -> band RMS ~ 100.
    expect(roll.bandRmsDps!).toBeGreaterThan(90);
  });

  it('reports each group separately and never pools Hover, Punch-outs, Split-S', () => {
    const timeS6 = uniformTimes(Math.round(7.68 * FS), FS);
    const rollLong = new Float64Array(timeS6.length);
    for (let i = 0; i < timeS6.length; i++) {
      const t = timeS6[i]!;
      rollLong[i] = t >= 2.56 && t < 5.12 ? 200 * Math.sin(2 * Math.PI * 250 * t) : 0;
    }
    const flat = new Float64Array(timeS6.length);
    const gyroLong = buildGyro(timeS6, [rollLong, flat, flat], {
      fullScaleDps: 2000,
    });
    const throttle = buildThrottle(
      timeS6,
      new Float64Array(timeS6.length).fill(0.5),
    );

    const hover = computeGyroSpectrum(gyroLong, false, throttle, [
      { startS: 0, endS: 2.56 },
    ]);
    const punch = computeGyroSpectrum(gyroLong, false, throttle, [
      { startS: 2.56, endS: 5.12 },
    ]);
    const splits = computeGyroSpectrum(gyroLong, false, throttle, [
      { startS: 5.12, endS: 7.68 },
    ]);
    expect(hover.kind).toBe('computed');
    expect(punch.kind).toBe('computed');
    expect(splits.kind).toBe('computed');
    if (hover.kind === 'computed' && punch.kind === 'computed' && splits.kind === 'computed') {
      const hoverRms = hover.axes[0]!.spectrum.bandRmsDps!;
      const punchRms = punch.axes[0]!.spectrum.bandRmsDps!;
      const splitsRms = splits.axes[0]!.spectrum.bandRmsDps!;
      expect(punchRms).toBeGreaterThan(100);
      expect(hoverRms).toBeLessThan(1e-6);
      expect(splitsRms).toBeLessThan(1e-6);
      // Window counts prove no pooling: 5 windows per group of 2560 samples.
      expect(hover.windowCount).toBe(5);
      expect(punch.windowCount).toBe(5);
      expect(splits.windowCount).toBe(5);
    }
  });
});
