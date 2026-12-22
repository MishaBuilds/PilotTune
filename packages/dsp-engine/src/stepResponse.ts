/**
 * Step Response via regularized Wiener deconvolution (docs/04 section 6).
 * Inputs are SetpointStream (deg/s, body) and GyroStream (deg/s, body).
 * rcCommand is never an input. Pure and deterministic.
 */

import { fftInPlace, ifftInPlace, nextPowerOfTwo } from './fft.js';
import { zeroPhaseLowpass } from './filter.js';
import { makeQuality, uniqueReasons } from './quality.js';
import { isUniformlySpaced, linearInterpAt } from './resample.js';
import {
  GAP_S,
  measuredRateHz,
  measuredRateHzRange,
  snapMeasuredRate,
  splitContiguousRuns,
} from './timebase.js';
import type {
  Axis3,
  FlightSegment,
  GyroStreamInput,
  MetricQuality,
  MetricReason,
  ResampleInfo,
  SetpointStreamInput,
  StepResponseAxis,
  StepResponseReport,
} from './types.js';

const WINDOW_S = 0.5;
const STRIDE_S = 0.1;
const TRUNCATE_S = 0.25;
const MIN_FS_HZ = 400;
const FS_CAP_HZ = 2000;
const SETPOINT_PEAK_DPS = 100;
const CLIP_FRACTION = 0.98;
const WIENER_LAMBDA_FRACTION = 0.01;
const CUMSUM_MIN_ABS = 0.2;
const MIN_WINDOWS = 3;
const COHERENCE_MIN = 0.5;
const COHERENCE_LOW_HZ = 10;
const COHERENCE_HIGH_HZ = 100;
/** Transfer-estimate reference band: DC gain taken as the max magnitude below this frequency. */
const DC_REFERENCE_HZ = 10;

const AXIS_ORDER: readonly Axis3[] = ['roll', 'pitch', 'yaw'];

interface PairedGrid {
  readonly startTimeS: number;
  /** Setpoint per axis on the uniform fs_u grid. */
  readonly setpoint: readonly Float64Array[];
  /** Gyro per axis on the uniform fs_u grid. */
  readonly gyro: readonly Float64Array[];
}

interface WindowRef {
  readonly grid: PairedGrid;
  readonly startIdx: number;
}

interface AxisWindowResult {
  readonly step: Float64Array;
  readonly weight: number;
  readonly spectra: WindowSpectra;
  readonly errorSumSquares: number;
  readonly errorCount: number;
}

interface WindowSpectra {
  /** Cross-power sum contribution Y * conj(X), real and imaginary parts. */
  readonly sxyRe: Float64Array;
  readonly sxyIm: Float64Array;
  readonly sxx: Float64Array;
  readonly syy: Float64Array;
}

function meanOf(values: ArrayLike<number>, offset: number, count: number): number {
  let sum = 0;
  for (let k = 0; k < count; k++) sum += values[offset + k] ?? 0;
  return sum / count;
}

/**
 * Per-window regularized Wiener deconvolution (docs/04 section 6 steps 4-5).
 * Returns null when the window is discarded (|cumsum(h[last])| < 0.2).
 * Mean removal is applied to both signals per the spec; the transfer/coherence
 * spectra below use non-mean-removed Hann-windowed signals so the DC bin keeps
 * physical content (mean removal would zero it).
 */
function deconvolveWindow(
  x: Float64Array,
  y: Float64Array,
  startIdx: number,
  windowSamples: number,
  padSize: number,
  hann: Float64Array,
): Float64Array | null {
  const half = padSize / 2;
  const xMean = meanOf(x, startIdx, windowSamples);
  const yMean = meanOf(y, startIdx, windowSamples);
  const xRe = new Float64Array(padSize);
  const xIm = new Float64Array(padSize);
  const yRe = new Float64Array(padSize);
  const yIm = new Float64Array(padSize);
  for (let k = 0; k < windowSamples; k++) {
    xRe[k] = (x[startIdx + k]! - xMean) * hann[k]!;
    yRe[k] = (y[startIdx + k]! - yMean) * hann[k]!;
  }
  fftInPlace(xRe, xIm);
  fftInPlace(yRe, yIm);
  let maxPower = 0;
  for (let k = 0; k <= half; k++) {
    const power = xRe[k]! * xRe[k]! + xIm[k]! * xIm[k]!;
    if (power > maxPower) maxPower = power;
  }
  const lambda = WIENER_LAMBDA_FRACTION * maxPower;
  const hRe = new Float64Array(padSize);
  const hIm = new Float64Array(padSize);
  for (let k = 0; k <= half; k++) {
    const denom = xRe[k]! * xRe[k]! + xIm[k]! * xIm[k]! + lambda;
    if (!(denom > 0)) continue;
    // Y * conj(X)
    const nr = yRe[k]! * xRe[k]! + yIm[k]! * xIm[k]!;
    const ni = yIm[k]! * xRe[k]! - yRe[k]! * xIm[k]!;
    hRe[k] = nr / denom;
    hIm[k] = ni / denom;
  }
  // Build the full one-sided-conjugate spectrum, then irfft.
  hIm[0] = 0;
  if (half < padSize) hIm[half] = 0;
  for (let k = 1; k < half; k++) {
    hRe[padSize - k] = hRe[k]!;
    hIm[padSize - k] = -hIm[k]!;
  }
  ifftInPlace(hRe, hIm);
  return hRe;
}

function hannWindow(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
  return w;
}

export function computeStepResponseReport(
  setpoint: SetpointStreamInput,
  gyro: GyroStreamInput,
  segments: readonly FlightSegment[],
): StepResponseReport {
  const disabledReport = (reasons: readonly MetricReason[]): StepResponseReport => ({
    sampleRateHz: 0,
    windowS: WINDOW_S,
    strideS: STRIDE_S,
    activeWindows: 0,
    resample: { sourceRateHz: null, targetRateHz: 0, method: 'none' },
    axes: { roll: null, pitch: null, yaw: null },
    quality: makeQuality('disabled', reasons),
  });

  // Step 1: uniform grid choice; never round up.
  const gyroRate = snapMeasuredRate(measuredRateHz(gyro.timeS));
  const setpointRate = snapMeasuredRate(measuredRateHz(setpoint.timeS));
  const sourceRate = Math.min(gyroRate, setpointRate);
  if (!(sourceRate > 0)) return disabledReport(['INVALID_TIMEBASE']);
  const fsU = Math.min(FS_CAP_HZ, Math.floor(sourceRate));
  if (fsU < MIN_FS_HZ) return disabledReport(['SAMPLE_RATE_TOO_LOW']);

  const windowSamples = Math.round(WINDOW_S * fsU);
  const strideSamples = Math.max(1, Math.round(STRIDE_S * fsU));
  const truncateSamples = Math.max(1, Math.round(TRUNCATE_S * fsU));
  const padSize = nextPowerOfTwo(windowSamples);
  const half = padSize / 2;
  const hann = hannWindow(windowSamples);

  const fullScale = gyro.fullScaleDps;
  const scaleVerified =
    fullScale !== null &&
    Number.isFinite(fullScale) &&
    fullScale > 0 &&
    gyro.scaleSource !== 'unavailable';
  const clipThreshold =
    scaleVerified && fullScale !== null ? CLIP_FRACTION * fullScale : null;

  // Pair by timestamp within contiguous runs (docs/04 section 6 step 1).
  const gyroRuns = splitContiguousRuns(gyro.timeS, GAP_S);
  const setpointRuns = splitContiguousRuns(setpoint.timeS, GAP_S);
  const grids: PairedGrid[] = [];
  let sawLowpass = false;
  let sawLinear = false;
  let sawNone = false;
  for (const gr of gyroRuns) {
    for (const sr of setpointRuns) {
      const a = Math.max(gyro.timeS[gr.start]!, setpoint.timeS[sr.start]!);
      const b = Math.min(gyro.timeS[gr.end - 1]!, setpoint.timeS[sr.end - 1]!);
      const duration = b - a;
      if (duration * fsU + 1 < windowSamples) continue;
      const m = Math.floor(duration * fsU) + 1;
      const times = new Float64Array(m);
      for (let k = 0; k < m; k++) times[k] = a + k / fsU;

      const gyroRateRun = snapMeasuredRate(
        measuredRateHzRange(gyro.timeS, gr.start, gr.end, GAP_S),
      );
      const spRateRun = snapMeasuredRate(
        measuredRateHzRange(setpoint.timeS, sr.start, sr.end, GAP_S),
      );
      const gyroLowpass = fsU < gyroRateRun;
      const spLowpass = fsU < spRateRun;
      if (gyroLowpass || spLowpass) sawLowpass = true;
      else if (
        isUniformlySpaced(gyro.timeS, gr.start, gr.end) &&
        isUniformlySpaced(setpoint.timeS, sr.start, sr.end)
      ) {
        sawNone = true;
      } else {
        sawLinear = true;
      }

      const gyroTimes = gyro.timeS.slice(gr.start, gr.end);
      const spTimes = setpoint.timeS.slice(sr.start, sr.end);
      const gyroCols = [0, 1, 2].map((ax) =>
        extractInterleaved(gyro.gyroDps, ax, gr.start, gr.end),
      );
      const spCols = [
        setpoint.rollDps,
        setpoint.pitchDps,
        setpoint.yawDps,
      ].map((col) => extractPlain(col, sr.start, sr.end));
      if (gyroLowpass) {
        for (const col of gyroCols) zeroPhaseLowpass(col, 0.45 * fsU, gyroRateRun, 4);
      }
      if (spLowpass) {
        for (const col of spCols) zeroPhaseLowpass(col, 0.45 * fsU, spRateRun, 4);
      }
      const gyroGrid = gyroCols.map((col) => resampleColumn(col, gyroTimes, times));
      const spGrid = spCols.map((col) => resampleColumn(col, spTimes, times));
      grids.push({ startTimeS: a, setpoint: spGrid, gyro: gyroGrid });
    }
  }
  if (grids.length === 0) {
    return disabledReport(['INSUFFICIENT_ACTIVE_SAMPLES']);
  }
  const method: ResampleInfo['method'] = sawLowpass
    ? 'lowpass-linear'
    : sawLinear
      ? 'linear'
      : sawNone
        ? 'none'
        : 'linear';

  // Step 2: windows fully inside one confirmed segment; never crossing runs.
  const windows: WindowRef[] = [];
  for (const grid of grids) {
    const m = grid.gyro[0]!.length;
    for (const seg of segments) {
      let lo = Math.ceil((seg.startS - grid.startTimeS) * fsU);
      let hi = Math.floor((seg.endS - grid.startTimeS) * fsU);
      if (lo < 0) lo = 0;
      if (hi > m - 1) hi = m - 1;
      if (hi - lo + 1 < windowSamples) continue;
      for (let i = lo; i + windowSamples - 1 <= hi; i += strideSamples) {
        windows.push({ grid, startIdx: i });
      }
    }
  }

  // Steps 3-7 per axis.
  const axisReports: StepResponseAxis[] = [];
  const axisWindowCounts: number[] = [];
  for (let ax = 0; ax < 3; ax++) {
    const axis = AXIS_ORDER[ax]!;
    const baseReasons: MetricReason[] = [];
    if (!scaleVerified) baseReasons.push('INPUT_SCALE_UNAVAILABLE');

    const included: WindowRef[] = [];
    let hadClipping = false;
    for (const w of windows) {
      let peak = 0;
      const sp = w.grid.setpoint[ax]!;
      for (let k = 0; k < windowSamples; k++) {
        const v = Math.abs(sp[w.startIdx + k]!);
        if (v > peak) peak = v;
      }
      if (peak < SETPOINT_PEAK_DPS) continue;
      if (clipThreshold !== null) {
        const gy = w.grid.gyro[ax]!;
        let clipped = false;
        for (let k = 0; k < windowSamples; k++) {
          if (Math.abs(gy[w.startIdx + k]!) >= clipThreshold) {
            clipped = true;
            break;
          }
        }
        if (clipped) {
          hadClipping = true;
          continue;
        }
      }
      included.push(w);
    }

    // Steps 4-5: deconvolution per included window.
    const results: AxisWindowResult[] = [];
    for (const w of included) {
      const sp = w.grid.setpoint[ax]!;
      const gy = w.grid.gyro[ax]!;
      const h = deconvolveWindow(sp, gy, w.startIdx, windowSamples, padSize, hann);
      if (h === null) continue;
      let cum = 0;
      const cumSum = new Float64Array(truncateSamples);
      for (let n = 0; n < truncateSamples; n++) {
        cum += h[n]!;
        cumSum[n] = cum;
      }
      const endVal = cumSum[truncateSamples - 1]!;
      if (!Number.isFinite(endVal) || Math.abs(endVal) < CUMSUM_MIN_ABS) continue;
      const step = new Float64Array(truncateSamples);
      for (let n = 0; n < truncateSamples; n++) step[n] = cumSum[n]! / endVal;
      const spMean = meanOf(sp, w.startIdx, windowSamples);
      let weight = 0;
      for (let k = 0; k < windowSamples; k++) {
        const d = sp[w.startIdx + k]! - spMean;
        weight += d * d;
      }
      let errorSumSquares = 0;
      for (let k = 0; k < windowSamples; k++) {
        const e = gy[w.startIdx + k]! - sp[w.startIdx + k]!;
        errorSumSquares += e * e;
      }
      results.push({
        step,
        weight,
        spectra: windowSpectra(sp, gy, w.startIdx, windowSamples, padSize, hann),
        errorSumSquares,
        errorCount: windowSamples,
      });
    }

    if (results.length < MIN_WINDOWS) {
      const reasons: MetricReason[] = [...baseReasons];
      if (hadClipping) reasons.push('GYRO_CLIPPING');
      reasons.push('INSUFFICIENT_ACTIVE_SAMPLES');
      axisWindowCounts.push(0);
      axisReports.push({
        axis,
        delayMs: null,
        riseTimeMs: null,
        overshootPct: null,
        bandwidthHz: null,
        trackingErrorRmsDps: null,
        coherence: null,
        quality: makeQuality('disabled', reasons),
      });
      continue;
    }

    // Step 6: energy-weighted average and derived metrics.
    let weightTotal = 0;
    const stepAvg = new Float64Array(truncateSamples);
    for (const r of results) {
      weightTotal += r.weight;
      for (let n = 0; n < truncateSamples; n++) {
        stepAvg[n] = (stepAvg[n] ?? 0) + r.weight * r.step[n]!;
      }
    }
    if (weightTotal > 0) {
      for (let n = 0; n < truncateSamples; n++) stepAvg[n] = stepAvg[n]! / weightTotal;
    }

    const delayMs = firstCrossingMs(stepAvg, fsU, 0.1);
    const t10Idx = firstCrossingIdx(stepAvg, 0.1);
    const t90Idx = firstCrossingIdx(stepAvg, 0.9);
    const riseTimeMs =
      t10Idx !== null && t90Idx !== null ? ((t90Idx - t10Idx) / fsU) * 1000 : null;
    let maxStep = -Infinity;
    for (let n = 0; n < truncateSamples; n++) {
      if (stepAvg[n]! > maxStep) maxStep = stepAvg[n]!;
    }
    const overshootPct = Number.isFinite(maxStep)
      ? 100 * Math.max(0, maxStep - 1)
      : null;

    // Coherence and averaged transfer estimate from non-mean-removed spectra.
    const sxyRe = new Float64Array(half + 1);
    const sxyIm = new Float64Array(half + 1);
    const sxx = new Float64Array(half + 1);
    const syy = new Float64Array(half + 1);
    for (const r of results) {
      for (let k = 0; k <= half; k++) {
        sxyRe[k] = (sxyRe[k] ?? 0) + r.spectra.sxyRe[k]!;
        sxyIm[k] = (sxyIm[k] ?? 0) + r.spectra.sxyIm[k]!;
        sxx[k] = (sxx[k] ?? 0) + r.spectra.sxx[k]!;
        syy[k] = (syy[k] ?? 0) + r.spectra.syy[k]!;
      }
    }
    const df = fsU / padSize;
    let coherenceSum = 0;
    let coherenceCount = 0;
    for (let k = 1; k <= half; k++) {
      const f = k * df;
      if (f < COHERENCE_LOW_HZ || f > COHERENCE_HIGH_HZ) continue;
      const denom = sxx[k]! * syy[k]!;
      if (!(denom > 0)) continue;
      coherenceSum +=
        (sxyRe[k]! * sxyRe[k]! + sxyIm[k]! * sxyIm[k]!) / denom;
      coherenceCount++;
    }
    const coherence =
      coherenceCount > 0 ? coherenceSum / coherenceCount : null;

    let maxSxx = 0;
    for (let k = 0; k <= half; k++) {
      if (sxx[k]! > maxSxx) maxSxx = sxx[k]!;
    }
    const lambdaAvg = WIENER_LAMBDA_FRACTION * maxSxx;
    // Magnitude of the regularized averaged transfer estimate.
    const hMag = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) {
      const denom = sxx[k]! + lambdaAvg;
      hMag[k] = denom > 0 ? Math.hypot(sxyRe[k]!, sxyIm[k]!) / denom : 0;
    }
    // DC gain reference: max magnitude at the lowest reliable frequencies.
    // The DC bin itself is unreliable under Hann windowing of zero-mean-ish
    // excitation, so the reference band below DC_REFERENCE_HZ is used instead.
    let h0 = 0;
    for (let k = 1; k <= half; k++) {
      if (k * df > DC_REFERENCE_HZ) break;
      if (hMag[k]! > h0) h0 = hMag[k]!;
    }
    if (!(h0 > 0)) {
      for (let k = 1; k <= half; k++) {
        if (hMag[k]! > h0) h0 = hMag[k]!;
      }
    }
    let bandwidthHz: number | null = null;
    if (h0 > 0) {
      const threshold = h0 / Math.SQRT2;
      for (let k = 1; k <= half; k++) {
        const f = k * df;
        if (f > 0.45 * fsU) break;
        if (hMag[k]! <= threshold) {
          bandwidthHz = f;
          break;
        }
      }
    }

    let errorSum = 0;
    let errorCount = 0;
    for (const r of results) {
      errorSum += r.errorSumSquares;
      errorCount += r.errorCount;
    }
    const trackingError =
      errorCount > 0 ? Math.sqrt(errorSum / errorCount) : null;

    const reasons: MetricReason[] = [...baseReasons];
    if (hadClipping) reasons.push('GYRO_CLIPPING');
    if (coherence !== null && coherence < COHERENCE_MIN) {
      reasons.push('COHERENCE_BELOW_THRESHOLD');
    }
    axisWindowCounts.push(results.length);
    axisReports.push({
      axis,
      delayMs,
      riseTimeMs,
      overshootPct,
      bandwidthHz,
      trackingErrorRmsDps: trackingError,
      coherence,
      quality: makeQuality(reasons.length === 0 ? 'ok' : 'degraded', reasons),
    });
  }

  const activeWindows = axisWindowCounts.length
    ? Math.max(...axisWindowCounts)
    : 0;
  const allDisabled = axisReports.every((a) => a.quality.status === 'disabled');
  const reportReasons = uniqueReasons(
    axisReports.flatMap((a) => a.quality.reasons),
  );
  const status = allDisabled
    ? 'disabled'
    : reportReasons.length > 0
      ? 'degraded'
      : 'ok';
  const quality: MetricQuality = makeQuality(status, reportReasons);
  return {
    sampleRateHz: fsU,
    windowS: WINDOW_S,
    strideS: STRIDE_S,
    activeWindows,
    resample: { sourceRateHz: sourceRate, targetRateHz: fsU, method },
    axes: {
      roll: axisReports[0] ?? null,
      pitch: axisReports[1] ?? null,
      yaw: axisReports[2] ?? null,
    },
    quality,
  };
}

function firstCrossingIdx(step: Float64Array, level: number): number | null {
  for (let n = 0; n < step.length; n++) {
    if (step[n]! >= level) return n;
  }
  return null;
}

function firstCrossingMs(
  step: Float64Array,
  fsU: number,
  level: number,
): number | null {
  const idx = firstCrossingIdx(step, level);
  return idx === null ? null : (idx / fsU) * 1000;
}

/** Non-mean-removed Hann-windowed spectra for coherence and transfer estimate. */
function windowSpectra(
  x: Float64Array,
  y: Float64Array,
  startIdx: number,
  windowSamples: number,
  padSize: number,
  hann: Float64Array,
): WindowSpectra {
  const half = padSize / 2;
  const xRe = new Float64Array(padSize);
  const xIm = new Float64Array(padSize);
  const yRe = new Float64Array(padSize);
  const yIm = new Float64Array(padSize);
  for (let k = 0; k < windowSamples; k++) {
    xRe[k] = x[startIdx + k]! * hann[k]!;
    yRe[k] = y[startIdx + k]! * hann[k]!;
  }
  fftInPlace(xRe, xIm);
  fftInPlace(yRe, yIm);
  const sxyRe = new Float64Array(half + 1);
  const sxyIm = new Float64Array(half + 1);
  const sxx = new Float64Array(half + 1);
  const syy = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    sxyRe[k] = yRe[k]! * xRe[k]! + yIm[k]! * xIm[k]!;
    sxyIm[k] = yIm[k]! * xRe[k]! - yRe[k]! * xIm[k]!;
    sxx[k] = xRe[k]! * xRe[k]! + xIm[k]! * xIm[k]!;
    syy[k] = yRe[k]! * yRe[k]! + yIm[k]! * yIm[k]!;
  }
  return { sxyRe, sxyIm, sxx, syy };
}

function extractInterleaved(
  source: Float32Array,
  axis: number,
  start: number,
  end: number,
): Float64Array {
  const n = end - start;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = source[3 * (start + i) + axis]!;
  return out;
}

function extractPlain(
  source: Float32Array,
  start: number,
  end: number,
): Float64Array {
  const n = end - start;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = source[start + i]!;
  return out;
}

function resampleColumn(
  values: Float64Array,
  times: Float64Array,
  gridTimes: Float64Array,
): Float64Array {
  const out = new Float64Array(gridTimes.length);
  for (let k = 0; k < gridTimes.length; k++) {
    out[k] = linearInterpAt(times, values, gridTimes[k]!);
  }
  return out;
}
