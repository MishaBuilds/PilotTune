import { describe, expect, it } from 'vitest';

import {
  fftInPlace,
  ifftInPlace,
  isPowerOfTwo,
  nextPowerOfTwo,
} from '../src/fft.js';
import {
  applyBiquad,
  designButterworthLowpass,
  zeroPhaseLowpass,
} from '../src/filter.js';
import {
  isUniformlySpaced,
  linearInterpAt,
  lowerBoundTime,
  upperBoundTime,
} from '../src/resample.js';
import { fftWindowSize } from '../src/spectrum.js';
import { makeRng, uniformTimes } from './synth.js';

describe('FFT kernel: radix-2 Cooley-Tukey round trip', () => {
  it('reconstructs a random signal through fft then ifft', () => {
    const rng = makeRng(7);
    const n = 512;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = rng() * 2 - 1;
    const original = Array.from(re);
    fftInPlace(re, im);
    ifftInPlace(re, im);
    for (let i = 0; i < n; i++) {
      expect(re[i]!).toBeCloseTo(original[i]!, 10);
      expect(Math.abs(im[i]!)).toBeLessThan(1e-10);
    }
  });

  it('places a pure cosine bin at the exact frequency index', () => {
    const n = 256;
    const k0 = 37;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      re[i] = Math.cos((2 * Math.PI * k0 * i) / n);
    }
    fftInPlace(re, im);
    let best = 0;
    for (let k = 1; k < n; k++) {
      if (re[k]! * re[k]! + im[k]! * im[k]! > re[best]! * re[best]! + im[best]! * im[best]!) {
        best = k;
      }
    }
    expect(best).toBe(k0);
    // Real cosine: two-sided split magnitude n/2.
    expect(Math.hypot(re[k0]!, im[k0]!)).toBeCloseTo(n / 2, 6);
  });

  it('rejects non-power-of-two sizes', () => {
    expect(() => fftInPlace(new Float64Array(3), new Float64Array(3))).toThrow();
    expect(isPowerOfTwo(512)).toBe(true);
    expect(isPowerOfTwo(500)).toBe(false);
    expect(nextPowerOfTwo(500)).toBe(512);
    expect(nextPowerOfTwo(1000)).toBe(1024);
  });
});

describe('Butterworth design from first principles', () => {
  it('has DC gain exactly 1 once the filter reaches steady state', () => {
    const sections = designButterworthLowpass(300, 2000, 4);
    const values = new Float64Array(64).fill(5.25); // arbitrary constant, 0 not special
    for (const s of sections) applyBiquad(values, s);
    expect(values[63]).toBeCloseTo(5.25, 8);
  });

  it('attenuates a sine well above cutoff while preserving a low-frequency sine', () => {
    const fs = 2000;
    const n = 4000;
    const low = new Float64Array(n);
    const high = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      low[i] = 3 * Math.sin((2 * Math.PI * 10 * i) / fs);
      high[i] = 3 * Math.sin((2 * Math.PI * 800 * i) / fs);
    }
    zeroPhaseLowpass(low, 300, fs, 4);
    zeroPhaseLowpass(high, 300, fs, 4);
    const rms = (a: Float64Array): number => {
      let s = 0;
      for (const v of a) s += v * v;
      return Math.sqrt(s / a.length);
    };
    // A clean amplitude-3 sine has RMS 3/sqrt(2) ~ 2.12.
    // 800 Hz vs 300 Hz 4th-order Butterworth squared by zero phase: ~-72 dB.
    expect(rms(high)).toBeLessThan(0.02);
    // 10 Hz passes with negligible attenuation and no phase shift.
    expect(rms(low)).toBeGreaterThan(2.0);
  });
});

describe('resampling helpers', () => {
  it('detects uniform spacing and rejects jitter', () => {
    const uniform = uniformTimes(1000, 1000);
    expect(isUniformlySpaced(uniform, 0, uniform.length)).toBe(true);
    const rng = makeRng(3);
    const jittered = new Float64Array(1000);
    for (let i = 0; i < 1000; i++) jittered[i] = i / 1000 + (rng() - 0.5) * 0.0004;
    expect(isUniformlySpaced(jittered, 0, jittered.length)).toBe(false);
  });

  it('interpolates linearly and clamps at the endpoints', () => {
    const timeS = Float64Array.from([0, 1, 2]);
    const values = [10, 20, 30];
    expect(linearInterpAt(timeS, values, 0.5)).toBeCloseTo(15, 12);
    expect(linearInterpAt(timeS, values, 5)).toBe(30);
    expect(linearInterpAt(timeS, values, -5)).toBe(10);
  });

  it('bounds time searches inclusively below and exclusively above', () => {
    const timeS = uniformTimes(10, 10); // 0, 0.1, ..., 0.9
    expect(lowerBoundTime(timeS, 0.1)).toBe(1);
    expect(upperBoundTime(timeS, 0.1)).toBe(2);
    expect(lowerBoundTime(timeS, 0.05)).toBe(1);
  });
});

describe('FFT window size selection per docs/04 section 5 step 2', () => {
  it('selects 256, 512, or 1024 by clamped floor(log2(fs))', () => {
    expect(fftWindowSize(400)).toBe(256);
    expect(fftWindowSize(511)).toBe(256);
    expect(fftWindowSize(512)).toBe(512);
    expect(fftWindowSize(1023)).toBe(512);
    expect(fftWindowSize(1024)).toBe(1024);
    expect(fftWindowSize(1025)).toBe(1024);
    expect(fftWindowSize(2000)).toBe(1024);
    expect(fftWindowSize(100000)).toBe(1024);
  });
});
