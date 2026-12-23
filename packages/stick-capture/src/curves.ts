/**
 * Pure stick-response math for the curve visualizer (PR-14):
 *
 * - Betaflight Actual Rates, the single formula shared by BF 4.3 through
 *   2026.x (public CLI semantics; clean-room, no GPL source copied).
 * - A throttle curve preview from `thr_mid` / `thr_expo`, with optional
 *   `throttle_limit_type` / `throttle_limit_percent` shaping. Exact
 *   Betaflight throttle-curve parity and `thr_hover` semantics are
 *   `[VERIFY] V-9`; this is a documented, monotonic preview, not firmware.
 * - A one-dimensional stick-deflection histogram with the mid-range
 *   (`MDI`) band highlighted.
 *
 * Zero rule: `expo = 0`, `thr_expo = 0`, and a zero `thr_mid` are valid
 * values. Missing input is never replaced by a default here; callers pass
 * only parsed, finite CLI values.
 */
import { computeRuns, pick, runTimeWeights } from './timebase.js';

// ---------- Actual Rates ----------

export interface RateAxisSettings {
  /** CLI `<axis>_rc_rate`; center sensitivity is `rcRate * 10` deg/s. */
  readonly rcRate: number;
  /** CLI `<axis>_srate`; max rate is `srate * 10` deg/s. */
  readonly srate: number;
  /** CLI `<axis>_expo`, percent 0..100. `0` is valid. */
  readonly expo: number;
}

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/**
 * Actual Rates in deg/s for one axis, per the public Betaflight formula:
 *
 *   expo    = rcExpo / 100
 *   expof   = |x| * (x^5 * expo + x * (1 - expo))
 *   center  = rcRate * 10
 *   max     = srate * 10
 *   move    = max(0, max - center)
 *   rate    = x * center + move * expof
 *
 * The slope at `x = 0` is `center`; at `x = ±1` the rate is `±max` when
 * `max >= center`. `x` is clamped to [-1, 1].
 */
export function actualRateDps(x: number, axis: RateAxisSettings): number {
  const stick = clamp(finite(x, 'x'), -1, 1);
  const rcRate = finite(axis.rcRate, 'rcRate');
  const srate = finite(axis.srate, 'srate');
  const expo = clamp(finite(axis.expo, 'expo') / 100, 0, 1);
  const expof = Math.abs(stick) * (Math.pow(stick, 5) * expo + stick * (1 - expo));
  const centerSensitivity = rcRate * 10;
  const maxRate = srate * 10;
  const stickMovement = Math.max(0, maxRate - centerSensitivity);
  return stick * centerSensitivity + stickMovement * expof;
}

/** Center sensitivity in deg/s (`rcRate * 10`). */
export function actualRateCenterDps(axis: RateAxisSettings): number {
  return finite(axis.rcRate, 'rcRate') * 10;
}

/** Max rate in deg/s (`srate * 10`), before the `max < center` clamp. */
export function actualRateMaxDps(axis: RateAxisSettings): number {
  return finite(axis.srate, 'srate') * 10;
}

// ---------- Throttle curve ----------

export interface ThrottleCurveSettings {
  /** CLI `thr_mid`, percent 0..100: throttle output at half stick. */
  readonly thrMid: number;
  /** CLI `thr_expo`, percent 0..100; `0` is linear around the midpoint. */
  readonly thrExpo: number;
}

export type ThrottleLimitType = 'OFF' | 'SCALE' | 'CLIP';

export interface ThrottleLimitSettings {
  readonly type: ThrottleLimitType;
  /** CLI `throttle_limit_percent`, 0..100. */
  readonly percent: number;
}

export const DEFAULT_THROTTLE_LIMIT: ThrottleLimitSettings = { type: 'OFF', percent: 100 };

function applyThrottleLimit(value: number, limit: ThrottleLimitSettings): number {
  const fraction = clamp(finite(limit.percent, 'throttleLimitPercent'), 0, 100) / 100;
  if (limit.type === 'SCALE') return value * fraction;
  if (limit.type === 'CLIP') return Math.min(value, fraction);
  return value;
}

/**
 * PilotTune's transparent throttle preview: a piecewise-linear map through
 * `(0, 0)`, `(0.5, thr_mid)`, `(1, 1)` with an expo exponent
 * `1 + thrExpo / 100` applied around the midpoint. Monotonic on [0, 1].
 * This is a documented preview, not a claim of exact Betaflight parity
 * (`[VERIFY] V-9`).
 */
export function throttleCurveOut(
  stick: number,
  settings: ThrottleCurveSettings,
  limit: ThrottleLimitSettings = DEFAULT_THROTTLE_LIMIT,
): number {
  const t = clamp(finite(stick, 'stick'), 0, 1);
  const mid = clamp(finite(settings.thrMid, 'thrMid') / 100, 0, 1);
  const expo = clamp(finite(settings.thrExpo, 'thrExpo') / 100, 0, 1);
  const u = 2 * t - 1;
  const shaped = Math.sign(u) * Math.pow(Math.abs(u), 1 + expo);
  const span = u < 0 ? mid : 1 - mid;
  const curved = clamp(mid + shaped * span, 0, 1);
  return applyThrottleLimit(curved, limit);
}

/**
 * Vertical `thr_hover` marker position as a stick percentage.
 *
 * The exact 2025.12+ `thr_hover` meaning is unconfirmed, so the marker only
 * places the numeric value on the stick axis and reports `verified: false`.
 * No inverse formula is invented (`[VERIFY] V-9`).
 */
export interface ThrottleHoverMarker {
  readonly stickPct: number;
  readonly verified: false;
  readonly note: string;
}

export function throttleHoverMarker(thrHoverPct: number): ThrottleHoverMarker | null {
  if (!Number.isFinite(thrHoverPct)) return null;
  return {
    stickPct: clamp(thrHoverPct, 0, 100),
    verified: false,
    note: 'thr_hover semantics are unconfirmed [VERIFY]',
  };
}

// ---------- Stick-deflection histogram / MDI band ----------

export const DEFLECTION_BIN_COUNT = 20;
/** Mid-range band edges as a fraction of full deflection. */
export const MDI_ZONE_LOW = 0.3;
export const MDI_ZONE_HIGH = 0.7;

export interface DeflectionHistogramInput {
  readonly timeS: ArrayLike<number>;
  /** Normalized stick axes in [-1, 1] (magnitude is used). */
  readonly roll: ArrayLike<number>;
  readonly pitch: ArrayLike<number>;
  readonly yaw: ArrayLike<number>;
}

export interface DeflectionZoneShares {
  /** Share of active time at deflection < 30%, in percent. */
  readonly centerPct: number;
  /** Share at 30%..70% (the MDI band), in percent. */
  readonly midPct: number;
  /** Share above 70%, in percent. */
  readonly edgePct: number;
}

export interface DeflectionHistogram {
  readonly binEdges: readonly number[]; // 21 edges 0..1
  readonly perAxis: Readonly<Record<'roll' | 'pitch' | 'yaw', readonly number[]>>;
  readonly combined: readonly number[];
  readonly zones: DeflectionZoneShares;
  readonly zonesByAxis: Readonly<Record<'roll' | 'pitch' | 'yaw', DeflectionZoneShares>>;
  /** Weighted active time of one axis, in seconds. */
  readonly activeTimeS: number;
  readonly sampleCount: number;
}

interface Accumulator {
  readonly bins: number[];
  center: number;
  mid: number;
  edge: number;
  total: number;
}

function emptyAccumulator(): Accumulator {
  return { bins: new Array<number>(DEFLECTION_BIN_COUNT).fill(0), center: 0, mid: 0, edge: 0, total: 0 };
}

function zoneShares(acc: Accumulator): DeflectionZoneShares {
  if (!(acc.total > 0)) return { centerPct: 0, midPct: 0, edgePct: 0 };
  return {
    centerPct: (100 * acc.center) / acc.total,
    midPct: (100 * acc.mid) / acc.total,
    edgePct: (100 * acc.edge) / acc.total,
  };
}

function normalizedShares(bins: readonly number[], total: number): number[] {
  if (!(total > 0)) return new Array<number>(DEFLECTION_BIN_COUNT).fill(0);
  return bins.map((value) => value / total);
}

function addSample(acc: Accumulator, value: number, weight: number): void {
  if (!Number.isFinite(value) || !(weight > 0)) return;
  const deflection = clamp(Math.abs(value), 0, 1);
  const bin = Math.min(DEFLECTION_BIN_COUNT - 1, Math.floor(deflection * DEFLECTION_BIN_COUNT));
  acc.bins[bin] = (acc.bins[bin] ?? 0) + weight;
  if (deflection < MDI_ZONE_LOW) acc.center += weight;
  else if (deflection <= MDI_ZONE_HIGH) acc.mid += weight;
  else acc.edge += weight;
  acc.total += weight;
}

/**
 * Time-weighted 1D deflection histogram for Roll/Pitch/Yaw.
 *
 * Uses docs/04 §2.2 local time weights, so uniform resampling does not change
 * the shares. Zones partition active time: `< 30%`, `30%..70%` (MDI band),
 * `> 70%`. Each axis and the pooled combination are normalized to 100% when
 * any weight exists; an empty stream returns all zeros, never NaN.
 */
export function computeDeflectionHistogram(input: DeflectionHistogramInput): DeflectionHistogram {
  const roll = emptyAccumulator();
  const pitch = emptyAccumulator();
  const yaw = emptyAccumulator();
  const combined = emptyAccumulator();
  const axes: ReadonlyArray<{
    values: ArrayLike<number>;
    acc: Accumulator;
  }> = [
    { values: input.roll, acc: roll },
    { values: input.pitch, acc: pitch },
    { values: input.yaw, acc: yaw },
  ];
  const runs = computeRuns(input.timeS);
  let sampleCount = 0;
  for (const run of runs) {
    const weights = runTimeWeights(input.timeS, run);
    for (let j = 0; j < weights.length; j++) {
      const i = run.start + j;
      const weight = weights[j] ?? 0;
      if (!(weight > 0)) continue;
      for (const axis of axes) {
        const value = pick(axis.values, i);
        if (!Number.isFinite(value)) continue;
        addSample(axis.acc, value, weight);
        addSample(combined, value, weight);
        sampleCount++;
      }
    }
  }
  return {
    binEdges: Array.from({ length: DEFLECTION_BIN_COUNT + 1 }, (_, i) => i / DEFLECTION_BIN_COUNT),
    perAxis: {
      roll: normalizedShares(roll.bins, roll.total),
      pitch: normalizedShares(pitch.bins, pitch.total),
      yaw: normalizedShares(yaw.bins, yaw.total),
    },
    combined: normalizedShares(combined.bins, combined.total),
    zones: zoneShares(combined),
    zonesByAxis: {
      roll: zoneShares(roll),
      pitch: zoneShares(pitch),
      yaw: zoneShares(yaw),
    },
    activeTimeS: combined.total,
    sampleCount,
  };
}
