/**
 * Maneuver segmentation hints (docs/04 section 7).
 * Suggestions only: every candidate carries suggestedByHeuristic true and
 * confirmedByPilot false; confirmed segments are never overwritten.
 * Thresholds are versioned initial defaults, exported and pinned in tests.
 */

import { makeQuality } from './quality.js';
import { linearInterpAt } from './resample.js';
import {
  GAP_S,
  measuredRateHz,
  runTimeWeights,
  splitContiguousRuns,
  timeWeightedQuantile,
} from './timebase.js';
import type {
  FlightSegment,
  ManeuverKind,
  MetricQuality,
  MetricReason,
  SetpointStreamInput,
  ThrottleColumn,
} from './types.js';

export const HINT_THRESHOLDS_VERSION = 1;

export interface HintThresholds {
  /** Below this measured setpoint rate no hints are produced. */
  readonly minSampleRateHz: number;
  /** Fixed-window scan step in seconds. */
  readonly scanHopS: number;
  readonly hover: {
    readonly minDurationS: number;
    readonly rollPitchP95Dps: number;
    readonly yawP95Dps: number;
    readonly throttleMin: number;
    readonly throttleMax: number;
  };
  readonly slowSweep: {
    readonly minDurationS: number;
    readonly rollPitchP95Dps: number;
    readonly minNetChange: number;
    readonly monotonicRatio: number;
  };
  readonly snap: {
    readonly minDps: number;
    readonly extendBelowDps: number;
    readonly minDurationS: number;
    readonly maxDurationS: number;
    readonly crossAxisP95Dps: number;
  };
  readonly yawSpin: {
    readonly minDps: number;
    readonly extendBelowDps: number;
    readonly minDurationS: number;
    readonly rollPitchP95Dps: number;
  };
  readonly punch: {
    readonly riseAmount: number;
    readonly riseWindowS: number;
    readonly highThrottleMin: number;
    readonly highDurationS: number;
    readonly rollPitchP95Dps: number;
  };
  readonly splitS: {
    readonly windowS: number;
    readonly pitchMinDps: number;
    readonly rollMinDps: number;
    readonly throttleMax: number;
  };
  readonly land: {
    readonly nearEndFraction: number;
    readonly throttleMax: number;
    readonly minDurationS: number;
    readonly rateP95Dps: number;
  };
}

/** Initial defaults per docs/04 section 7; recalibration must be explicit. */
export const DEFAULT_HINT_THRESHOLDS: HintThresholds = {
  minSampleRateHz: 100,
  scanHopS: 0.1,
  hover: {
    minDurationS: 1.5,
    rollPitchP95Dps: 40,
    yawP95Dps: 40,
    throttleMin: 0.15,
    throttleMax: 0.75,
  },
  slowSweep: {
    minDurationS: 1.5,
    rollPitchP95Dps: 50,
    minNetChange: 0.25,
    monotonicRatio: 0.6,
  },
  snap: {
    minDps: 300,
    extendBelowDps: 150,
    minDurationS: 0.1,
    maxDurationS: 0.6,
    crossAxisP95Dps: 50,
  },
  yawSpin: {
    minDps: 200,
    extendBelowDps: 100,
    minDurationS: 0.3,
    rollPitchP95Dps: 100,
  },
  punch: {
    riseAmount: 0.35,
    riseWindowS: 0.25,
    highThrottleMin: 0.5,
    highDurationS: 0.5,
    rollPitchP95Dps: 100,
  },
  splitS: {
    windowS: 1.2,
    pitchMinDps: -150,
    rollMinDps: 150,
    throttleMax: 0.3,
  },
  land: {
    nearEndFraction: 0.2,
    throttleMax: 0.2,
    minDurationS: 1.0,
    rateP95Dps: 50,
  },
};

export interface ManeuverHintsInput {
  readonly setpoint: SetpointStreamInput | null;
  readonly throttle: ThrottleColumn | null;
  /** Existing segments; confirmed ones are never overwritten by hints. */
  readonly existingSegments: readonly FlightSegment[];
}

export interface ManeuverHintsResult {
  readonly hints: readonly FlightSegment[];
  readonly quality: MetricQuality;
}

interface HintCandidate {
  readonly kind: ManeuverKind;
  readonly startS: number;
  readonly endS: number;
  readonly confidence: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

export function computeManeuverHints(
  input: ManeuverHintsInput,
  thresholds: HintThresholds = DEFAULT_HINT_THRESHOLDS,
): ManeuverHintsResult {
  const { setpoint, throttle, existingSegments } = input;
  if (setpoint === null || setpoint.timeS.length !== setpoint.rollDps.length) {
    return {
      hints: [],
      quality: makeQuality('disabled', ['INPUT_STREAM_UNAVAILABLE']),
    };
  }
  const rate = measuredRateHz(setpoint.timeS);
  if (!(rate > 0)) {
    return { hints: [], quality: makeQuality('disabled', ['INVALID_TIMEBASE']) };
  }
  if (rate < thresholds.minSampleRateHz) {
    return {
      hints: [],
      quality: makeQuality('disabled', ['SAMPLE_RATE_TOO_LOW']),
    };
  }
  const throttleUnavailable = throttle === null;
  const reasons: MetricReason[] = throttleUnavailable
    ? ['THROTTLE_UNAVAILABLE']
    : [];

  // Throttle sampled at setpoint timestamps (used only for heuristics).
  const th = throttle ? sampleThrottle(throttle, setpoint.timeS) : null;

  const timeS = setpoint.timeS;
  const n = timeS.length;
  if (n < 2) {
    return { hints: [], quality: makeQuality('degraded', reasons) };
  }
  const totalEnd = timeS[n - 1]!;
  const runs = splitContiguousRuns(timeS, GAP_S);
  const candidates: HintCandidate[] = [];

  for (const run of runs) {
    const count = run.end - run.start;
    if (count < 2) continue;
    const weights = runTimeWeights(timeS, run);
    const absRoll = absColumn(setpoint.rollDps, run);
    const absPitch = absColumn(setpoint.pitchDps, run);
    const absYaw = absColumn(setpoint.yawDps, run);
    const roll = plainColumn(setpoint.rollDps, run);
    const pitch = plainColumn(setpoint.pitchDps, run);
    const runTh = th === null ? null : th.slice(run.start, run.end);

    const p95 = (values: Float64Array, i0: number, i1: number): number => {
      const lo = i0 - run.start;
      const hi = i1 - run.start + 1;
      return (
        timeWeightedQuantile(
          values.subarray(lo, hi),
          weights.subarray(lo, hi),
          0.95,
        ) ?? 0
      );
    };

    /** Slide fixed windows at scanHopS; merge qualifying runs; emit ranges. */
    const scanWindows = (
      kind: ManeuverKind,
      durationS: number,
      onlyNearEnd: boolean,
      qualify: (i0: number, i1: number) => number | null,
    ): void => {
      const windowSamples = Math.round(durationS * rate);
      if (windowSamples < 2) return;
      const hop = Math.max(1, Math.round(thresholds.scanHopS * rate));
      const nearEndStart = totalEnd * (1 - thresholds.land.nearEndFraction);
      let current: { startIdx: number; endIdx: number; conf: number } | null =
        null;
      const flush = (): void => {
        if (current === null) return;
        const startS = timeS[current.startIdx]!;
        const endS = timeS[current.endIdx]!;
        if (endS > startS) {
          candidates.push({
            kind,
            startS,
            endS,
            confidence: clamp01(current.conf),
          });
        }
        current = null;
      };
      for (
        let i0 = run.start;
        i0 + windowSamples - 1 < run.end;
        i0 += hop
      ) {
        const i1 = i0 + windowSamples - 1;
        if (onlyNearEnd && timeS[i0]! < nearEndStart) continue;
        const conf = qualify(i0, i1);
        if (conf !== null) {
          if (current !== null && i0 - current.endIdx <= hop + 1) {
            current = {
              startIdx: current.startIdx,
              endIdx: i1,
              conf: Math.max(current.conf, conf),
            };
          } else {
            flush();
            current = { startIdx: i0, endIdx: i1, conf };
          }
        } else {
          flush();
        }
      }
      flush();
    };

    if (runTh !== null) {
      // Hover.
      scanWindows('hover', thresholds.hover.minDurationS, false, (i0, i1) => {
        const p95rp = Math.max(p95(absRoll, i0, i1), p95(absPitch, i0, i1));
        const p95y = p95(absYaw, i0, i1);
        if (p95rp >= thresholds.hover.rollPitchP95Dps) return null;
        if (p95y >= thresholds.hover.yawP95Dps) return null;
        const lo = i0 - run.start;
        const hi = i1 - run.start + 1;
        const thLow = timeWeightedQuantile(
          runTh.subarray(lo, hi),
          weights.subarray(lo, hi),
          0.1,
        );
        const thHigh = timeWeightedQuantile(
          runTh.subarray(lo, hi),
          weights.subarray(lo, hi),
          0.9,
        );
        if (thLow === null || thHigh === null) return null;
        if (thLow < thresholds.hover.throttleMin) return null;
        if (thHigh > thresholds.hover.throttleMax) return null;
        const margin =
          1 - Math.max(p95rp, p95y) / thresholds.hover.rollPitchP95Dps;
        return 0.5 + 0.4 * clamp01(margin);
      });

      // Slow throttle sweeps.
      scanWindows(
        'slow-throttle-sweeps',
        thresholds.slowSweep.minDurationS,
        false,
        (i0, i1) => {
          const p95rp = Math.max(p95(absRoll, i0, i1), p95(absPitch, i0, i1));
          if (p95rp >= thresholds.slowSweep.rollPitchP95Dps) return null;
          let tv = 0;
          for (let i = i0 + 1; i <= i1; i++) {
            tv += Math.abs(runTh[i - run.start]! - runTh[i - 1 - run.start]!);
          }
          const net = Math.abs(
            runTh[i1 - run.start]! - runTh[i0 - run.start]!,
          );
          if (net < thresholds.slowSweep.minNetChange) return null;
          if (tv <= 0 || net / tv < thresholds.slowSweep.monotonicRatio) {
            return null;
          }
          return 0.5 + 0.3 * clamp01(net / 0.5);
        },
      );

      // Punch-outs.
      collectPunchOuts(
        runTh,
        absRoll,
        absPitch,
        timeS,
        weights,
        run,
        rate,
        thresholds.punch,
        (startS, endS, conf) =>
          candidates.push({
            kind: 'punch-outs',
            startS,
            endS,
            confidence: conf,
          }),
      );

      // Split-S.
      scanWindows('split-s', thresholds.splitS.windowS, false, (i0, i1) => {
        let minPitch = Infinity;
        let maxRoll = 0;
        let minTh = Infinity;
        for (let i = i0; i <= i1; i++) {
          const p = pitch[i - run.start]!;
          const r = roll[i - run.start]!;
          const t = runTh[i - run.start]!;
          if (p < minPitch) minPitch = p;
          if (Math.abs(r) > maxRoll) maxRoll = Math.abs(r);
          if (t < minTh) minTh = t;
        }
        if (minPitch > thresholds.splitS.pitchMinDps) return null;
        if (maxRoll < thresholds.splitS.rollMinDps) return null;
        if (minTh >= thresholds.splitS.throttleMax) return null;
        return 0.6;
      });

      // Land (always a suggestion, lower confidence).
      scanWindows('land', thresholds.land.minDurationS, true, (i0, i1) => {
        let maxTh = 0;
        for (let i = i0; i <= i1; i++) {
          const t = runTh[i - run.start]!;
          if (t > maxTh) maxTh = t;
        }
        if (maxTh >= thresholds.land.throttleMax) return null;
        const p95max = Math.max(
          p95(absRoll, i0, i1),
          p95(absPitch, i0, i1),
          p95(absYaw, i0, i1),
        );
        if (p95max >= thresholds.land.rateP95Dps) return null;
        return 0.4;
      });
    }

    // Snap rolls and snap flips (setpoint-only).
    collectPulses(
      absRoll,
      absPitch,
      timeS,
      run,
      thresholds.snap,
      (startS, endS, conf) =>
        candidates.push({ kind: 'snap-rolls', startS, endS, confidence: conf }),
    );
    collectPulses(
      absPitch,
      absRoll,
      timeS,
      run,
      thresholds.snap,
      (startS, endS, conf) =>
        candidates.push({ kind: 'snap-flips', startS, endS, confidence: conf }),
    );

    // Yaw spins (setpoint-only).
    collectSustained(
      absYaw,
      absRoll,
      absPitch,
      timeS,
      weights,
      run,
      thresholds.yawSpin,
      (startS, endS, conf) =>
        candidates.push({ kind: 'yaw-spins', startS, endS, confidence: conf }),
    );
  }

  // Merge overlapping candidates of the same kind.
  const byKind = new Map<ManeuverKind, HintCandidate[]>();
  for (const c of candidates) {
    const list = byKind.get(c.kind) ?? [];
    list.push(c);
    byKind.set(c.kind, list);
  }
  const merged: HintCandidate[] = [];
  for (const list of byKind.values()) {
    list.sort((a, b) => a.startS - b.startS);
    let current: HintCandidate | null = null;
    for (const c of list) {
      if (
        current !== null &&
        c.startS <= current.endS + thresholds.scanHopS
      ) {
        current = {
          kind: current.kind,
          startS: current.startS,
          endS: Math.max(current.endS, c.endS),
          confidence: Math.max(current.confidence, c.confidence),
        };
      } else {
        if (current !== null) merged.push(current);
        current = c;
      }
    }
    if (current !== null) merged.push(current);
  }
  merged.sort((a, b) => a.startS - b.startS);

  // Never overwrite confirmed segments: drop any overlapping hint.
  const confirmed = existingSegments.filter((s) => s.confirmedByPilot);
  const hints: FlightSegment[] = [];
  for (const c of merged) {
    const overlapsConfirmed = confirmed.some(
      (s) => c.startS < s.endS && s.startS < c.endS,
    );
    if (overlapsConfirmed) continue;
    hints.push({
      id: `heuristic-${c.kind}-${hints.length}`,
      kind: c.kind,
      startS: c.startS,
      endS: c.endS,
      suggestedByHeuristic: true,
      confirmedByPilot: false,
      heuristicConfidence: clamp01(c.confidence),
    });
  }

  return {
    hints,
    quality: makeQuality(reasons.length === 0 ? 'ok' : 'degraded', reasons),
  };
}

function sampleThrottle(
  throttle: ThrottleColumn,
  timeS: Float64Array,
): Float64Array {
  const out = new Float64Array(timeS.length);
  for (let i = 0; i < timeS.length; i++) {
    out[i] = linearInterpAt(throttle.timeS, throttle.throttle, timeS[i]!);
  }
  return out;
}

function absColumn(
  source: Float32Array,
  run: { start: number; end: number },
): Float64Array {
  const out = new Float64Array(run.end - run.start);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.abs(source[run.start + i]!);
  }
  return out;
}

function plainColumn(
  source: Float32Array,
  run: { start: number; end: number },
): Float64Array {
  const out = new Float64Array(run.end - run.start);
  for (let i = 0; i < out.length; i++) out[i] = source[run.start + i]!;
  return out;
}

/**
 * Snap roll / flip pulses: a region where |primary| >= minDps, extended while
 * |primary| >= extendBelowDps, with duration in [min, max] and low cross-axis
 * activity (docs/04 section 7 table).
 */
function collectPulses(
  primary: Float64Array,
  cross: Float64Array,
  times: Float64Array,
  run: { start: number; end: number },
  cfg: HintThresholds['snap'],
  emit: (startS: number, endS: number, confidence: number) => void,
): void {
  const n = primary.length;
  let i = 0;
  while (i < n) {
    if (primary[i]! < cfg.minDps) {
      i++;
      continue;
    }
    let lo = i;
    while (lo > 0 && primary[lo - 1]! >= cfg.extendBelowDps) lo--;
    let hi = i;
    while (hi + 1 < n && primary[hi + 1]! >= cfg.extendBelowDps) hi++;
    const startIdx = run.start + lo;
    const endIdx = run.start + hi;
    const duration = times[endIdx]! - times[startIdx]!;
    let peak = 0;
    for (let k = lo; k <= hi; k++) {
      if (primary[k]! > peak) peak = primary[k]!;
    }
    if (
      duration >= cfg.minDurationS &&
      duration <= cfg.maxDurationS &&
      peak >= cfg.minDps
    ) {
      // Low cross-axis activity over the pulse region (sampled scan).
      let checked = 0;
      let above = 0;
      const step = Math.max(1, Math.floor((hi - lo) / 50));
      for (let k = lo; k <= hi; k += step) {
        checked++;
        if (cross[k]! >= cfg.crossAxisP95Dps) above++;
      }
      if (checked === 0 || above / checked <= 0.05) {
        const conf = 0.5 + 0.4 * clamp01((peak - cfg.minDps) / cfg.minDps);
        emit(times[startIdx]!, times[endIdx]!, conf);
      }
    }
    i = hi + 1;
  }
}

/** Yaw spins: |primary| >= minDps sustained, low roll/pitch activity. */
function collectSustained(
  primary: Float64Array,
  crossA: Float64Array,
  crossB: Float64Array,
  times: Float64Array,
  weights: Float64Array,
  run: { start: number; end: number },
  cfg: HintThresholds['yawSpin'],
  emit: (startS: number, endS: number, confidence: number) => void,
): void {
  const n = primary.length;
  let i = 0;
  while (i < n) {
    if (primary[i]! < cfg.minDps) {
      i++;
      continue;
    }
    let lo = i;
    while (lo > 0 && primary[lo - 1]! >= cfg.extendBelowDps) lo--;
    let hi = i;
    while (hi + 1 < n && primary[hi + 1]! >= cfg.extendBelowDps) hi++;
    const startIdx = run.start + lo;
    const endIdx = run.start + hi;
    const duration = times[endIdx]! - times[startIdx]!;
    if (duration >= cfg.minDurationS) {
      const p95A =
        timeWeightedQuantile(
          crossA.subarray(lo, hi + 1),
          weights.subarray(lo, hi + 1),
          0.95,
        ) ?? 0;
      const p95B =
        timeWeightedQuantile(
          crossB.subarray(lo, hi + 1),
          weights.subarray(lo, hi + 1),
          0.95,
        ) ?? 0;
      if (Math.max(p95A, p95B) < cfg.rollPitchP95Dps) {
        const conf = 0.6 + 0.3 * clamp01(duration / 1.0);
        emit(times[startIdx]!, times[endIdx]!, conf);
      }
    }
    i = hi + 1;
  }
}

/**
 * Punch-outs: throttle rises by >= riseAmount within <= riseWindowS and stays
 * >= highThrottleMin for >= highDurationS, with low roll/pitch activity.
 */
function collectPunchOuts(
  th: Float64Array,
  absRoll: Float64Array,
  absPitch: Float64Array,
  times: Float64Array,
  weights: Float64Array,
  run: { start: number; end: number },
  rate: number,
  cfg: HintThresholds['punch'],
  emit: (startS: number, endS: number, confidence: number) => void,
): void {
  const n = th.length;
  const riseSamples = Math.max(1, Math.round(cfg.riseWindowS * rate));
  const highSamples = Math.max(1, Math.round(cfg.highDurationS * rate));
  let emittedUntil = -1;
  for (let i = 0; i < n; i++) {
    if (i <= emittedUntil) continue;
    let riseEnd = -1;
    for (let j = i; j < Math.min(n, i + riseSamples + 1); j++) {
      if (th[j]! - th[i]! >= cfg.riseAmount) {
        riseEnd = j;
        break;
      }
    }
    if (riseEnd < 0) continue;
    let highEnd = riseEnd;
    while (
      highEnd + 1 < n &&
      th[highEnd + 1]! >= cfg.highThrottleMin &&
      highEnd + 1 - riseEnd <= highSamples
    ) {
      highEnd++;
    }
    const highDuration = times[run.start + highEnd]! - times[run.start + riseEnd]!;
    if (highDuration < cfg.highDurationS) continue;
    const endRel = Math.min(n - 1, riseEnd + highSamples);
    const endIdx = run.start + endRel;
    const p95R =
      timeWeightedQuantile(
        absRoll.subarray(i, endRel + 1),
        weights.subarray(i, endRel + 1),
        0.95,
      ) ?? 0;
    const p95P =
      timeWeightedQuantile(
        absPitch.subarray(i, endRel + 1),
        weights.subarray(i, endRel + 1),
        0.95,
      ) ?? 0;
    if (Math.max(p95R, p95P) >= cfg.rollPitchP95Dps) continue;
    const rise = th[riseEnd]! - th[i]!;
    const conf = 0.6 + 0.3 * clamp01((rise - cfg.riseAmount) / cfg.riseAmount);
    emit(times[run.start + i]!, times[endIdx]!, conf);
    emittedUntil = endRel;
  }
}
