/**
 * Welch PSD over gated, resampled gyro runs (docs/04 section 5).
 * Pure, deterministic, typed-array only; Web-Worker ready.
 */

import { fftInPlace } from './fft.js';
import { zeroPhaseLowpass } from './filter.js';
import { makeQuality } from './quality.js';
import { linearInterpAt, isUniformlySpaced, lowerBoundTime, upperBoundTime } from './resample.js';
import {
  GAP_S,
  measuredRateHz,
  measuredRateHzRange,
  snapMeasuredRate,
  splitContiguousRuns,
} from './timebase.js';
import type {
  Axis3,
  AxisSpectrum,
  FftReport,
  FlightSegment,
  GyroStreamInput,
  MetricQuality,
  MetricReason,
  ResampleInfo,
  SpectrumPeak,
  ThrottleColumn,
} from './types.js';

const AXIS_ORDER: readonly Axis3[] = ['roll', 'pitch', 'yaw'];

/** Minimum FFT window size at the minimum accepted rate (400 Hz -> 256). */
const MIN_WINDOW_SAMPLES = 256;
/** In-flight throttle gate (docs/04 section 5 step 3). */
const IN_FLIGHT_THROTTLE_MIN = 0.15;
/** Minimum averaged windows for an ok PSD (docs/04 section 5 step 4). */
const MIN_WINDOWS = 4;
/** Peak search band and prominence rules (docs/04 section 5 step 6). */
const PEAK_MIN_HZ = 40;
const PEAK_PROMINENCE_DB = 6;
/** Prominence is capped so reported numbers stay finite (zero floor guard). */
const PROMINENCE_DB_CAP = 60;
const MAX_PEAKS = 5;
/** Clipping threshold fraction of verified full scale. */
const CLIP_FRACTION = 0.98;

export interface TimeRange {
  readonly startS: number;
  readonly endS: number;
}

/** N_fft = 2^clamp(floor(log2(fs)), 8, 10) per docs/04 section 5 step 2. */
export function fftWindowSize(fsHz: number): number {
  if (!(fsHz > 0)) return MIN_WINDOW_SAMPLES;
  const exponent = Math.min(10, Math.max(8, Math.floor(Math.log2(fsHz))));
  return 2 ** exponent;
}

export function segmentsToRanges(segments: readonly FlightSegment[]): TimeRange[] {
  return segments.map((s) => ({ startS: s.startS, endS: s.endS }));
}

interface RunGrid {
  /** Sample times: the uniform fs_u grid, or original times when method is 'none'. */
  readonly times: Float64Array;
  /** Per-axis values aligned with times. */
  readonly axisValues: readonly Float64Array[];
  readonly method: 'none' | 'linear' | 'lowpass-linear';
}

interface WindowRef {
  readonly grid: RunGrid;
  readonly startIdx: number;
}

export interface AxisSpectrumResult {
  readonly axis: Axis3;
  readonly spectrum: AxisSpectrum;
  readonly maxProminenceDb: number;
}

export type SpectrumComputation =
  | {
      readonly kind: 'computed';
      readonly fsHz: number;
      readonly resample: ResampleInfo;
      readonly windowCount: number;
      readonly segmentSamples: number;
      readonly axes: readonly AxisSpectrumResult[];
      readonly quality: MetricQuality;
    }
  | {
      readonly kind: 'disabled';
      readonly reasons: readonly MetricReason[];
    };

function extractAxisColumn(
  interleaved: Float32Array,
  axis: number,
  start: number,
  end: number,
): Float64Array {
  const n = end - start;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = interleaved[3 * (start + i) + axis]!;
  return out;
}

/** PSD value at frequency f by linear interpolation between bins (0 outside band). */
function psdAt(freq: Float64Array, psd: Float64Array, f: number): number {
  if (freq.length < 2) return 0;
  if (f < freq[0]! || f > freq[freq.length - 1]!) return 0;
  const step = freq[1]! - freq[0]!;
  const pos = f / step;
  const k = Math.min(freq.length - 2, Math.max(0, Math.floor(pos)));
  const frac = pos - k;
  return psd[k]! + frac * (psd[k + 1]! - psd[k]!);
}

/** Trapezoidal integral of PSD between f0 and f1 (both inside the band). */
function trapezoidIntegral(
  freq: Float64Array,
  psd: Float64Array,
  f0: number,
  f1: number,
): number {
  if (!(f1 > f0)) return 0;
  let sum = 0;
  let prevF = f0;
  let prevP = psdAt(freq, psd, f0);
  const step = freq.length > 1 ? freq[1]! - freq[0]! : 0;
  if (!(step > 0)) return 0;
  let k = Math.floor(f0 / step) + 1;
  for (; k < freq.length && freq[k]! < f1; k++) {
    sum += ((prevP + psd[k]!) / 2) * (freq[k]! - prevF);
    prevF = freq[k]!;
    prevP = psd[k]!;
  }
  const endP = psdAt(freq, psd, f1);
  sum += ((prevP + endP) / 2) * (f1 - prevF);
  return sum;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Peak prominence vs a running median floor (docs/04 section 5 step 6):
 * floor bins lie within +/- max(20 Hz, 10*df) of the candidate, excluding
 * +/- max(3*df, 5 Hz) around it. Returns null when the floor is empty.
 * Prominence is capped at PROMINENCE_DB_CAP so a near-zero floor still
 * yields a finite number.
 */
function prominenceDb(
  freq: Float64Array,
  psd: Float64Array,
  k: number,
  df: number,
): number | null {
  const f = freq[k]!;
  const half = Math.max(20, 10 * df);
  const exclude = Math.max(3 * df, 5);
  const floor: number[] = [];
  for (let j = 0; j < freq.length; j++) {
    const d = Math.abs(freq[j]! - f);
    if (d > exclude && d <= half) floor.push(psd[j]!);
  }
  if (floor.length === 0) return null;
  const medianFloor = medianOf(floor);
  const peak = psd[k]!;
  if (!(medianFloor > 0)) return PROMINENCE_DB_CAP;
  if (!(peak > 0)) return -PROMINENCE_DB_CAP;
  return Math.min(PROMINENCE_DB_CAP, 10 * Math.log10(peak / medianFloor));
}

function findPeaks(
  freq: Float64Array,
  psd: Float64Array,
  fsHz: number,
): { peaks: SpectrumPeak[]; maxProminenceDb: number } {
  const df = freq.length > 1 ? freq[1]! - freq[0]! : 1;
  const fMax = 0.45 * fsHz;
  const candidates: SpectrumPeak[] = [];
  let maxProminence = 0;
  for (let k = 1; k + 1 < psd.length; k++) {
    const f = freq[k]!;
    if (f < PEAK_MIN_HZ || f > fMax) continue;
    if (!(psd[k]! > psd[k - 1]!) || !(psd[k]! > psd[k + 1]!)) continue;
    const prom = prominenceDb(freq, psd, k, df);
    if (prom === null) continue;
    if (prom > maxProminence) maxProminence = prom;
    if (prom >= PEAK_PROMINENCE_DB) {
      candidates.push({ frequencyHz: f, psd: psd[k]!, prominenceDb: prom });
    }
  }
  candidates.sort((a, b) => {
    if (a.psd !== b.psd) return b.psd - a.psd;
    return a.frequencyHz - b.frequencyHz;
  });
  return { peaks: candidates.slice(0, MAX_PEAKS), maxProminenceDb: maxProminence };
}

/**
 * Core spectrum computation over one gyro column.
 * segmentRanges === null means whole runs (Mechanical Health VIBRATION);
 * otherwise windows must lie fully inside one range.
 */
export function computeGyroSpectrum(
  gyro: GyroStreamInput,
  useUnfiltered: boolean,
  throttle: ThrottleColumn | null,
  segmentRanges: readonly TimeRange[] | null,
): SpectrumComputation {
  const column =
    (useUnfiltered ? gyro.unfilteredGyroDps : gyro.gyroDps) ?? null;
  if (column === null || column.length !== gyro.timeS.length * 3) {
    return { kind: 'disabled', reasons: ['INPUT_STREAM_UNAVAILABLE'] };
  }
  const overallRate = snapMeasuredRate(measuredRateHz(gyro.timeS));
  if (!(overallRate > 0)) {
    return { kind: 'disabled', reasons: ['INVALID_TIMEBASE'] };
  }

  // Step 1: runs, per-run native rate, fs_u = floor(rate), min across runs.
  const runs = splitContiguousRuns(gyro.timeS, GAP_S);
  const runInfos: { start: number; end: number; rate: number; fs: number }[] = [];
  for (const run of runs) {
    const samples = run.end - run.start;
    if (samples < MIN_WINDOW_SAMPLES) continue; // can never hold a window
    const rate = snapMeasuredRate(
      measuredRateHzRange(gyro.timeS, run.start, run.end, GAP_S),
    );
    if (!(rate > 0)) continue;
    const fs = Math.floor(rate);
    if (fs < 400) {
      return { kind: 'disabled', reasons: ['SAMPLE_RATE_TOO_LOW'] };
    }
    runInfos.push({ start: run.start, end: run.end, rate, fs });
  }
  if (runInfos.length === 0) {
    return { kind: 'disabled', reasons: ['INSUFFICIENT_ACTIVE_SAMPLES'] };
  }
  let fsU = Number.POSITIVE_INFINITY;
  for (const runInfo of runInfos) {
    if (runInfo.fs < fsU) fsU = runInfo.fs;
  }
  const nFft = fftWindowSize(fsU);

  // Step 1 (resampling per docs/04 section 5 step 1 and section 6 step 1).
  const grids: RunGrid[] = [];
  let sawLinear = false;
  let sawLowpass = false;
  for (const info of runInfos) {
    const uniform = isUniformlySpaced(gyro.timeS, info.start, info.end);
    const needLowpass = fsU < info.rate;
    if (!needLowpass && fsU === Math.floor(info.rate) && uniform) {
      const times = gyro.timeS.slice(info.start, info.end);
      grids.push({
        times,
        axisValues: [0, 1, 2].map((a) =>
          extractAxisColumn(column, a, info.start, info.end),
        ),
        method: 'none',
      });
      continue;
    }
    const duration = gyro.timeS[info.end - 1]! - gyro.timeS[info.start]!;
    const m = Math.floor(duration * fsU) + 1;
    if (m < MIN_WINDOW_SAMPLES) continue;
    const times = new Float64Array(m);
    for (let k = 0; k < m; k++) times[k] = gyro.timeS[info.start]! + k / fsU;
    const runTimes = gyro.timeS.slice(info.start, info.end);
    const axisValues = [0, 1, 2].map((a) => {
      const source = extractAxisColumn(column, a, info.start, info.end);
      if (needLowpass) {
        zeroPhaseLowpass(source, 0.45 * fsU, info.rate, 4);
        sawLowpass = true;
      } else {
        sawLinear = true;
      }
      const out = new Float64Array(m);
      for (let k = 0; k < m; k++) {
        out[k] = linearInterpAt(runTimes, source, times[k]!);
      }
      return out;
    });
    grids.push({ times, axisValues, method: needLowpass ? 'lowpass-linear' : 'linear' });
  }
  if (grids.length === 0) {
    return { kind: 'disabled', reasons: ['INSUFFICIENT_ACTIVE_SAMPLES'] };
  }
  const method: ResampleInfo['method'] = sawLowpass
    ? 'lowpass-linear'
    : sawLinear
      ? 'linear'
      : 'none';

  // Step 4: windows inside confirmed ranges; never straddling.
  const ranges: readonly TimeRange[] =
    segmentRanges ??
    grids.map((g) => ({
      startS: g.times[0]!,
      endS: g.times[g.times.length - 1]!,
    }));
  const windows: WindowRef[] = [];
  for (const grid of grids) {
    for (const range of ranges) {
      const lo = lowerBoundTime(grid.times, range.startS);
      const hiBound = upperBoundTime(grid.times, range.endS);
      const hi = hiBound - 1;
      for (let i = lo; i + nFft - 1 <= hi; i += nFft) {
        windows.push({ grid, startIdx: i });
      }
    }
  }

  // Step 3: in-flight throttle gating.
  const throttleUnavailable = throttle === null;
  const gated: WindowRef[] = [];
  if (throttle === null) {
    gated.push(...windows);
  } else {
    for (const w of windows) {
      let count = 0;
      for (let k = 0; k < nFft; k++) {
        const t = w.grid.times[w.startIdx + k]!;
        const th = linearInterpAt(throttle.timeS, throttle.throttle, t);
        if (th >= IN_FLIGHT_THROTTLE_MIN) count++;
      }
      if (count * 2 >= nFft) gated.push(w);
    }
  }
  if (gated.length < MIN_WINDOWS) {
    const reasons: MetricReason[] = ['INSUFFICIENT_ACTIVE_SAMPLES'];
    if (throttleUnavailable) reasons.push('THROTTLE_UNAVAILABLE');
    return { kind: 'disabled', reasons };
  }

  // Step 5: clipping exclusion only with a verified full scale (V-8).
  const fullScale = gyro.fullScaleDps;
  const scaleVerified =
    fullScale !== null &&
    Number.isFinite(fullScale) &&
    fullScale > 0 &&
    gyro.scaleSource !== 'unavailable';
  const clipThreshold =
    scaleVerified && fullScale !== null ? CLIP_FRACTION * fullScale : null;
  const kept: WindowRef[] = [];
  for (const w of gated) {
    if (clipThreshold !== null) {
      let clipped = false;
      for (let a = 0; a < 3 && !clipped; a++) {
        const vals = w.grid.axisValues[a]!;
        for (let k = 0; k < nFft; k++) {
          if (Math.abs(vals[w.startIdx + k]!) >= clipThreshold) {
            clipped = true;
            break;
          }
        }
      }
      if (clipped) {
        continue;
      }
    }
    kept.push(w);
  }
  if (kept.length < MIN_WINDOWS) {
    return { kind: 'disabled', reasons: ['GYRO_CLIPPING'] };
  }

  // Steps 5-7: Welch PSD, peaks, band RMS.
  const half = nFft / 2;
  const hann = new Float64Array(nFft);
  let w2Sum = 0;
  for (let n = 0; n < nFft; n++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / nFft));
    hann[n] = w;
    w2Sum += w * w;
  }
  const psdSum = [0, 1, 2].map(() => new Float64Array(half + 1));
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  for (const w of kept) {
    for (let a = 0; a < 3; a++) {
      const vals = w.grid.axisValues[a]!;
      let mean = 0;
      for (let k = 0; k < nFft; k++) mean += vals[w.startIdx + k]!;
      mean /= nFft;
      for (let k = 0; k < nFft; k++) {
        re[k] = (vals[w.startIdx + k]! - mean) * hann[k]!;
        im[k] = 0;
      }
      fftInPlace(re, im);
      const sum = psdSum[a]!;
      for (let k = 0; k <= half; k++) {
        const power = re[k]! * re[k]! + im[k]! * im[k]!;
        const doubled = k === 0 || k === half ? 1 : 2;
        sum[k] = (sum[k] ?? 0) + (doubled * power) / (fsU * w2Sum);
      }
    }
  }
  const windowCount = kept.length;
  const axes: AxisSpectrumResult[] = AXIS_ORDER.map((axis, a) => {
    const psd = new Float64Array(half + 1);
    const sum = psdSum[a]!;
    for (let k = 0; k <= half; k++) psd[k] = sum[k]! / windowCount;
    const freq = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) freq[k] = (k * fsU) / nFft;
    const { peaks, maxProminenceDb } = findPeaks(freq, psd, fsU);
    const integral = trapezoidIntegral(freq, psd, PEAK_MIN_HZ, 0.45 * fsU);
    const bandRms = Number.isFinite(integral) && integral >= 0 ? Math.sqrt(integral) : null;
    return {
      axis,
      spectrum: { axis, frequenciesHz: freq, psd, peaks, bandRmsDps: bandRms },
      maxProminenceDb,
    };
  });

  const reasons: MetricReason[] = [];
  if (throttleUnavailable) reasons.push('THROTTLE_UNAVAILABLE');
  if (!scaleVerified) reasons.push('INPUT_SCALE_UNAVAILABLE');
  const quality = makeQuality(reasons.length === 0 ? 'ok' : 'degraded', reasons);
  return {
    kind: 'computed',
    fsHz: fsU,
    resample: { sourceRateHz: overallRate, targetRateHz: fsU, method },
    windowCount,
    segmentSamples: windowCount * nFft,
    axes,
    quality,
  };
}

/**
 * FftReport per docs/03 section 8. A disabled computation still returns a
 * report object (axes null, sampleRateHz 0) so the disabling reason is
 * explicit; only a missing input stream produces a null report at the
 * DspReport level.
 */
export function computeFftReport(
  gyro: GyroStreamInput,
  source: 'filtered-gyro' | 'unfiltered-gyro',
  throttle: ThrottleColumn | null,
  segments: readonly FlightSegment[],
): FftReport {
  const result = computeGyroSpectrum(
    gyro,
    source === 'unfiltered-gyro',
    throttle,
    segmentsToRanges(segments),
  );
  if (result.kind === 'disabled') {
    const nativeRate = snapMeasuredRate(measuredRateHz(gyro.timeS));
    return {
      source,
      sampleRateHz: 0,
      segmentSamples: 0,
      resample: {
        sourceRateHz: nativeRate > 0 ? nativeRate : null,
        targetRateHz: 0,
        method: 'none',
      },
      axes: { roll: null, pitch: null, yaw: null },
      quality: makeQuality('disabled', result.reasons),
    };
  }
  return {
    source,
    sampleRateHz: result.fsHz,
    segmentSamples: result.segmentSamples,
    resample: result.resample,
    axes: {
      roll: result.axes[0]?.spectrum ?? null,
      pitch: result.axes[1]?.spectrum ?? null,
      yaw: result.axes[2]?.spectrum ?? null,
    },
    quality: result.quality,
  };
}
