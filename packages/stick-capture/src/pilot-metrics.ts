/**
 * Pilot metrics in continuous time per docs/04-ALGORITHMS-AND-TESTPACK.md
 * §2-§4 and ADR-003. CPR, CMV, and MDI are PilotTune's own transparent
 * definitions (Center Precision Radius, Comfortable Max Velocity, Mid-range
 * Distribution Index); nothing is copied from proprietary sources.
 *
 * Stream separation (must): RawStickStream (pre-rates, pre-throttle-curve)
 * is the only Stick-First pilot input; BlackboxRcCommandStream axes 0-2 are
 * pre-rates/pre-mixer and rcCommand[3] is post-throttle-curve; SetpointStream
 * is the only Roll+Yaw input. No generic helper accepts a union and guesses.
 *
 * Raw-to-standard rcCommand scale is [VERIFY] V-8: `scale === null` or
 * `scale.verified !== true` disables stick-normalized metrics and the
 * throttle curve with INPUT_SCALE_UNAVAILABLE; raw values and RX detection
 * stay available.
 */
import type {
  BlackboxRcCommandStream,
  CameraAngleSource,
  CameraRollYawMetric,
  CmvMetric,
  CprMetric,
  FlightSegment,
  MetricQuality,
  MetricReason,
  MdiMetric,
  PilotMetrics,
  RawStickStream,
  SetpointStream,
  ThrottleCurveMetric,
  TremorMetric,
} from './types.js';
import { computeRuns, pick, runTimeWeights, timeWeightedQuantile, type Run } from './timebase.js';
import { designButterworthBandpass, designButterworthLowpass, filtfilt } from './filters.js';
import { applyCameraTransform } from './camera.js';

// ---------- normative constants (docs/04 §4) ----------

export const R_CENTER = 0.35; // CPR center band radius (stick units)
export const V_ACTIVE = 0.25; // CMV active speed threshold (stick/s)
export const R_ACTIVE_MIN = 0.05; // MDI active radius floor
export const R_MID_LOW = 0.2; // MDI mid band lower edge
export const R_MID_HIGH = 0.8; // MDI mid band upper edge
export const LOW_RATE_HZ = 100; // tremor/CMV degradation threshold
export const TREMOR_EPS = 0.01; // tremor denominator epsilon (stick units)
export const MIN_STICK_FIRST_CAPTURE_S = 1.0; // docs/04 §4.1 piloting-set minimum

const MIN_CENTER_S = 0.5;
const MIN_CENTER_SAMPLES = 20;
const MIN_ACTIVE_S = 0.5;
const MIN_ACTIVE_SAMPLES = 20;
const TREMOR_MIN_RUN_S = 2.5;
const TREMOR_TRIM_S = 0.5;
const TREMOR_MIN_TRIMMED_S = 2.0;
const TIME_EPS = 1e-9;

// ---------- inputs ----------

/** Camera angle with provenance; `deg` out of [0, 90] or non-finite is INVALID_CAMERA_ANGLE. */
export type CameraAngleInput = { readonly deg: number; readonly source: CameraAngleSource } | null;

export type PilotMetricsInput =
  | { readonly mode: 'stick-first'; readonly stream: RawStickStream }
  | {
      readonly mode: 'full-loop';
      readonly stream: BlackboxRcCommandStream;
      readonly segments: readonly FlightSegment[];
      readonly setpoint: SetpointStream | null;
      readonly cameraAngle: CameraAngleInput;
    };

// ---------- internal piloting view ----------

interface StickView {
  readonly time: readonly number[];
  readonly roll: readonly number[];
  readonly pitch: readonly number[];
  readonly throttle: readonly number[];
  readonly runs: readonly Run[];
  /** §2.2 local time weights, aligned with view indices, clipped at run ends. */
  readonly weights: readonly number[];
  readonly totalValidS: number;
}

function buildStickView(
  time: readonly number[],
  roll: readonly number[],
  pitch: readonly number[],
  throttle: readonly number[],
): StickView {
  const runs = computeRuns(time);
  const weights = new Array<number>(time.length).fill(0);
  let totalValidS = 0;
  for (const run of runs) {
    const w = runTimeWeights(time, run);
    for (let j = 0; j < w.length; j++) weights[run.start + j] = w[j] ?? 0;
    if (run.end > run.start) totalValidS += pick(time, run.end) - pick(time, run.start);
  }
  return { time, roll, pitch, throttle, runs, weights, totalValidS };
}

export interface TimeWindow {
  readonly startS: number;
  readonly endS: number;
}

/**
 * Merged, non-overlapping windows of the Full Loop piloting set: confirmed
 * segments excluding `land` (docs/04 §4.1). Unconfirmed heuristics and
 * invalid intervals are dropped; touching windows merge.
 */
export function confirmedPilotingWindows(segments: readonly FlightSegment[]): TimeWindow[] {
  const usable = segments
    .filter(
      (s) =>
        s.confirmedByPilot &&
        s.kind !== 'land' &&
        Number.isFinite(s.startS) &&
        Number.isFinite(s.endS) &&
        s.endS > s.startS,
    )
    .sort((a, b) => a.startS - b.startS);
  const merged: TimeWindow[] = [];
  for (const s of usable) {
    const last = merged[merged.length - 1];
    if (last && s.startS <= last.endS) {
      if (s.endS > last.endS) merged[merged.length - 1] = { startS: last.startS, endS: s.endS };
    } else {
      merged.push({ startS: s.startS, endS: s.endS });
    }
  }
  return merged;
}

/** Indices of samples inside [startS, endS] of any window; each sample once. */
function selectIndices(timeS: ArrayLike<number>, windows: readonly TimeWindow[]): number[] {
  const out: number[] = [];
  let w = 0;
  for (let i = 0; i < timeS.length; i++) {
    const t = pick(timeS, i);
    while (w < windows.length && (windows[w]?.endS ?? Number.NEGATIVE_INFINITY) < t) w++;
    const win = windows[w];
    if (win !== undefined && t >= win.startS && t <= win.endS) out.push(i);
  }
  return out;
}

// ---------- helpers ----------

function knownRate(value: number | null): number | null {
  return value !== null && Number.isFinite(value) ? value : null;
}

function ok(reasons: readonly MetricReason[] = []): MetricQuality {
  return { status: 'ok', reasons };
}

function disabled(reasons: readonly MetricReason[]): MetricQuality {
  return { status: 'disabled', reasons };
}

function stickRadius(view: StickView, i: number): number {
  return Math.hypot(pick(view.roll, i), pick(view.pitch, i));
}

// ---------- CPR (docs/04 §4.2) ----------

function computeCpr(view: StickView): CprMetric {
  const rs: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < view.roll.length; i++) {
    const r = stickRadius(view, i);
    if (r <= R_CENTER) {
      rs.push(r);
      ws.push(pick(view.weights, i));
    }
  }
  let centerTime = 0;
  for (const w of ws) centerTime += w;
  if (rs.length < MIN_CENTER_SAMPLES || centerTime < MIN_CENTER_S - TIME_EPS) {
    // Empty center band, short center time, or too few center samples:
    // never fall back to all-flight radius.
    return { valuePct: null, quality: disabled(['INSUFFICIENT_CENTER_SAMPLES']) };
  }
  const q = timeWeightedQuantile(rs, ws, 0.9);
  if (q === null) return { valuePct: null, quality: disabled(['INSUFFICIENT_CENTER_SAMPLES']) };
  return { valuePct: 100 * q, quality: ok() };
}

// ---------- CMV (docs/04 §4.3) ----------

function computeCmv(view: StickView, rxRateHz: number | null): CmvMetric {
  const vs: number[] = [];
  const ws: number[] = [];
  for (const run of view.runs) {
    const length = run.end - run.start + 1;
    if (length < 2) continue;
    for (let i = run.start; i <= run.end; i++) {
      let v: number | null = null;
      if (i === run.start) {
        const dt = pick(view.time, i + 1) - pick(view.time, i);
        if (dt > 0) {
          v = Math.hypot(
            (pick(view.roll, i + 1) - pick(view.roll, i)) / dt,
            (pick(view.pitch, i + 1) - pick(view.pitch, i)) / dt,
          );
        }
      } else if (i === run.end) {
        const dt = pick(view.time, i) - pick(view.time, i - 1);
        if (dt > 0) {
          v = Math.hypot(
            (pick(view.roll, i) - pick(view.roll, i - 1)) / dt,
            (pick(view.pitch, i) - pick(view.pitch, i - 1)) / dt,
          );
        }
      } else {
        // Central difference for interior samples; never divides by zero.
        const dt = pick(view.time, i + 1) - pick(view.time, i - 1);
        if (dt > 0) {
          v = Math.hypot(
            (pick(view.roll, i + 1) - pick(view.roll, i - 1)) / dt,
            (pick(view.pitch, i + 1) - pick(view.pitch, i - 1)) / dt,
          );
        }
      }
      if (v === null) {
        // Invalid interval (non-positive Δt): skipped, never substituted.
        continue;
      }
      if (v >= V_ACTIVE) {
        vs.push(v);
        ws.push(pick(view.weights, i));
      }
    }
  }
  let activeTime = 0;
  for (const w of ws) activeTime += w;
  if (vs.length < MIN_ACTIVE_SAMPLES || activeTime < MIN_ACTIVE_S - TIME_EPS) {
    return { valueStickPerS: null, quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']) };
  }
  const q = timeWeightedQuantile(vs, ws, 0.95);
  if (q === null) return { valueStickPerS: null, quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']) };
  // Low-rate rule (docs/04 §2.3): keep the value, flag the rate.
  if (rxRateHz === null) {
    return { valueStickPerS: q, quality: { status: 'degraded', reasons: ['EFFECTIVE_RX_RATE_UNKNOWN'] } };
  }
  if (rxRateHz < LOW_RATE_HZ) {
    return { valueStickPerS: q, quality: { status: 'degraded', reasons: ['LOW_EFFECTIVE_RX_RATE'] } };
  }
  return { valueStickPerS: q, quality: ok() };
}

// ---------- MDI (docs/04 §4.4) ----------

function computeMdi(view: StickView): MdiMetric {
  let activeW = 0;
  let midW = 0;
  for (let i = 0; i < view.roll.length; i++) {
    const r = stickRadius(view, i);
    if (r >= R_ACTIVE_MIN) {
      activeW += pick(view.weights, i);
      if (r >= R_MID_LOW && r <= R_MID_HIGH) midW += pick(view.weights, i);
    }
  }
  if (activeW < MIN_ACTIVE_S - TIME_EPS) {
    return { valuePct: null, quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']) };
  }
  return { valuePct: (100 * midW) / activeW, quality: ok() };
}

// ---------- Tremor (docs/04 §4.5) ----------

/** Linear resample of one run onto a uniform fs_u grid. */
function resampleRun(time: ArrayLike<number>, values: readonly number[], run: Run, fsU: number): Float64Array {
  const t0 = pick(time, run.start);
  const t1 = pick(time, run.end);
  const n = Math.floor((t1 - t0) * fsU) + 1;
  const out = new Float64Array(Math.max(n, 1));
  let lo = run.start;
  for (let j = 0; j < out.length; j++) {
    const tj = t0 + j / fsU;
    while (lo + 1 < run.end && pick(time, lo + 1) <= tj) lo++;
    const ta = pick(time, lo);
    const tb = pick(time, lo + 1);
    const va = pick(values, lo);
    const vb = pick(values, lo + 1);
    const dt = tb - ta;
    out[j] = dt > 0 ? va + ((vb - va) * (tj - ta)) / dt : va;
  }
  return out;
}

function computeTremor(view: StickView, rxRateHz: number | null, sampleRateHz: number): TremorMetric {
  // Collect all applicable reasons (docs/04 §4.5), in doc order.
  const reasons: MetricReason[] = [];
  if (rxRateHz === null) reasons.push('EFFECTIVE_RX_RATE_UNKNOWN');
  else if (rxRateHz < LOW_RATE_HZ) reasons.push('LOW_EFFECTIVE_RX_RATE');
  if (!(sampleRateHz >= LOW_RATE_HZ)) reasons.push('SAMPLE_RATE_TOO_LOW');

  const fsU = Math.floor(Math.min(200, sampleRateHz));
  const trimSteps = Math.ceil(TREMOR_TRIM_S * fsU - TIME_EPS);
  let trimmedSamples = 0;
  for (const run of view.runs) {
    const duration = pick(view.time, run.end) - pick(view.time, run.start);
    if (duration < TREMOR_MIN_RUN_S - TIME_EPS) continue; // runs < 2.5 s are skipped
    const gridLength = Math.floor(duration * fsU) + 1;
    const keep = gridLength - 2 * trimSteps;
    if (keep > 0) trimmedSamples += keep;
  }
  if (trimmedSamples / fsU < TREMOR_MIN_TRIMMED_S - TIME_EPS) {
    reasons.push('INSUFFICIENT_ACTIVE_SAMPLES');
  }
  if (reasons.length > 0) return { valuePct: null, quality: disabled(reasons) };

  // Zero-phase 4th-order Butterworth low-pass 2 Hz and band-pass 4-15 Hz.
  const lpSos = designButterworthLowpass(fsU, 2, 4);
  const bpSos = designButterworthBandpass(fsU, 4, 15, 4);
  let lpRollSq = 0;
  let lpPitchSq = 0;
  let bpRollSq = 0;
  let bpPitchSq = 0;
  let count = 0;
  for (const run of view.runs) {
    const duration = pick(view.time, run.end) - pick(view.time, run.start);
    if (duration < TREMOR_MIN_RUN_S - TIME_EPS) continue;
    const gridRoll = resampleRun(view.time, view.roll, run, fsU);
    const gridPitch = resampleRun(view.time, view.pitch, run, fsU);
    const lpRoll = filtfilt(gridRoll, lpSos);
    const bpRoll = filtfilt(gridRoll, bpSos);
    const lpPitch = filtfilt(gridPitch, lpSos);
    const bpPitch = filtfilt(gridPitch, bpSos);
    const jStart = trimSteps;
    const jEnd = lpRoll.length - 1 - trimSteps;
    for (let j = jStart; j <= jEnd; j++) {
      const lr = lpRoll[j] ?? Number.NaN;
      const br = bpRoll[j] ?? Number.NaN;
      const lp2 = lpPitch[j] ?? Number.NaN;
      const bp2 = bpPitch[j] ?? Number.NaN;
      lpRollSq += lr * lr;
      bpRollSq += br * br;
      lpPitchSq += lp2 * lp2;
      bpPitchSq += bp2 * bp2;
      count++;
    }
  }
  if (count === 0) {
    return { valuePct: null, quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']) };
  }
  const rmsLpRoll = Math.sqrt(lpRollSq / count);
  const rmsLpPitch = Math.sqrt(lpPitchSq / count);
  const rmsBpRoll = Math.sqrt(bpRollSq / count);
  const rmsBpPitch = Math.sqrt(bpPitchSq / count);
  const value =
    100 *
    Math.sqrt(
      (rmsBpRoll * rmsBpRoll + rmsBpPitch * rmsBpPitch) /
        (rmsLpRoll * rmsLpRoll + rmsLpPitch * rmsLpPitch + TREMOR_EPS * TREMOR_EPS),
    );
  return { valuePct: value, quality: ok() };
}

// ---------- Throttle curve (docs/04 §4.6) ----------

const THROTTLE_BIN_EDGES: readonly number[] = Array.from({ length: 21 }, (_, i) => i * 0.05);

function emptyThrottleCurve(phase: 'pre-throttle-curve' | 'post-throttle-curve'): ThrottleCurveMetric {
  return {
    phase,
    binEdges: THROTTLE_BIN_EDGES,
    timeShare: new Array<number>(20).fill(0),
    p10: null,
    p50: null,
    p90: null,
    quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']),
  };
}

function computeThrottleCurve(
  view: StickView,
  phase: 'pre-throttle-curve' | 'post-throttle-curve',
): ThrottleCurveMetric {
  if (view.throttle.length === 0) return emptyThrottleCurve(phase);
  const shares = new Array<number>(20).fill(0);
  let totalW = 0;
  const vs: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < view.throttle.length; i++) {
    const v = pick(view.throttle, i);
    const w = pick(view.weights, i);
    // Clamp only for histogram bin assignment; quantiles use the value as-is.
    const bin = Math.min(19, Math.max(0, Math.floor(v * 20)));
    shares[bin] = (shares[bin] ?? 0) + w;
    totalW += w;
    vs.push(v);
    ws.push(w);
  }
  if (!(totalW > 0)) return emptyThrottleCurve(phase);
  const timeShare = shares.map((s) => s / totalW);
  const p10 = timeWeightedQuantile(vs, ws, 0.1);
  const p50 = timeWeightedQuantile(vs, ws, 0.5);
  const p90 = timeWeightedQuantile(vs, ws, 0.9);
  if (p10 === null || p50 === null || p90 === null) return emptyThrottleCurve(phase);
  return { phase, binEdges: THROTTLE_BIN_EDGES, timeShare, p10, p50, p90, quality: ok() };
}

// ---------- Roll+Yaw under camera_angle (docs/04 §4.7, [VERIFY] V-7) ----------

function computeCameraRollYaw(
  setpoint: SetpointStream | null,
  windows: readonly TimeWindow[],
  angle: CameraAngleInput,
): CameraRollYawMetric | null {
  // No SetpointStream (for example Stick-First Mode): cameraRollYaw is null.
  if (setpoint === null) return null;
  if (angle === null) {
    return {
      cameraAngleDeg: null,
      angleSource: null,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: disabled(['MISSING_CAMERA_ANGLE']),
    };
  }
  const deg = angle.deg;
  if (!Number.isFinite(deg) || deg < 0 || deg > 90) {
    // The angle is never replaced with zero; 0 is valid, out-of-range is not.
    return {
      cameraAngleDeg: null,
      angleSource: null,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: disabled(['INVALID_CAMERA_ANGLE']),
    };
  }
  if (windows.length === 0) {
    return {
      cameraAngleDeg: deg,
      angleSource: angle.source,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: disabled(['NO_CONFIRMED_SEGMENTS']),
    };
  }
  const selected = selectIndices(setpoint.timeS, windows);
  if (selected.length === 0) {
    return {
      cameraAngleDeg: deg,
      angleSource: angle.source,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']),
    };
  }
  const time = selected.map((i) => pick(setpoint.timeS, i));
  const pCamAbs: number[] = [];
  const rCamAbs: number[] = [];
  for (const i of selected) {
    // [VERIFY] V-7: FRD body + positive uptilt convention, unvalidated.
    const cam = applyCameraTransform(pick(setpoint.rollDps, i), pick(setpoint.yawDps, i), deg);
    pCamAbs.push(Math.abs(cam.pCam));
    rCamAbs.push(Math.abs(cam.rCam));
  }
  const runs = computeRuns(time);
  const weights = new Array<number>(time.length).fill(0);
  for (const run of runs) {
    const w = runTimeWeights(time, run);
    for (let j = 0; j < w.length; j++) weights[run.start + j] = w[j] ?? 0;
  }
  const rollP95 = timeWeightedQuantile(pCamAbs, weights, 0.95);
  const yawP95 = timeWeightedQuantile(rCamAbs, weights, 0.95);
  if (rollP95 === null || yawP95 === null) {
    return {
      cameraAngleDeg: deg,
      angleSource: angle.source,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: disabled(['INSUFFICIENT_ACTIVE_SAMPLES']),
    };
  }
  return {
    cameraAngleDeg: deg,
    angleSource: angle.source,
    rollCamAbsP95Dps: rollP95,
    yawCamAbsP95Dps: yawP95,
    quality: ok(),
  };
}

// ---------- entry points ----------

function fiveDisabledStickMetrics(
  reasons: readonly MetricReason[],
  phase: 'pre-throttle-curve' | 'post-throttle-curve',
): { cpr: CprMetric; cmv: CmvMetric; mdi: MdiMetric; tremor: TremorMetric; throttleCurve: ThrottleCurveMetric } {
  return {
    cpr: { valuePct: null, quality: disabled(reasons) },
    cmv: { valueStickPerS: null, quality: disabled(reasons) },
    mdi: { valuePct: null, quality: disabled(reasons) },
    tremor: { valuePct: null, quality: disabled(reasons) },
    throttleCurve: {
      phase,
      binEdges: THROTTLE_BIN_EDGES,
      timeShare: new Array<number>(20).fill(0),
      p10: null,
      p50: null,
      p90: null,
      quality: disabled(reasons),
    },
  };
}

function computeStickFirst(stream: RawStickStream): PilotMetrics {
  const sampleRateHz = stream.timebase.sampleRateHz;
  const rxRateHz = knownRate(stream.timebase.effectiveRxRateHz);
  const view = buildStickView(
    Array.from(stream.timeS),
    Array.from(stream.roll),
    Array.from(stream.pitch),
    Array.from(stream.throttle),
  );
  // Stick-First piloting set is the whole capture; < 1.0 s is insufficient.
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    const five = fiveDisabledStickMetrics(['INVALID_TIMEBASE'], 'pre-throttle-curve');
    return { inputSource: 'raw-stick', timebase: stream.timebase, ...five, cameraRollYaw: null };
  }
  if (view.totalValidS < MIN_STICK_FIRST_CAPTURE_S - TIME_EPS) {
    const five = fiveDisabledStickMetrics(['INSUFFICIENT_ACTIVE_SAMPLES'], 'pre-throttle-curve');
    return { inputSource: 'raw-stick', timebase: stream.timebase, ...five, cameraRollYaw: null };
  }
  return {
    inputSource: 'raw-stick',
    timebase: stream.timebase,
    cpr: computeCpr(view),
    cmv: computeCmv(view, rxRateHz),
    mdi: computeMdi(view),
    tremor: computeTremor(view, rxRateHz, sampleRateHz),
    throttleCurve: computeThrottleCurve(view, 'pre-throttle-curve'),
    // Stick-First has no SetpointStream: cameraRollYaw is null by contract.
    cameraRollYaw: null,
  };
}

function computeFullLoop(input: Extract<PilotMetricsInput, { mode: 'full-loop' }>): PilotMetrics {
  const stream = input.stream;
  const sampleRateHz = stream.timebase.sampleRateHz;
  const rxRateHz = knownRate(stream.rx.effectiveRxRateHz);
  const windows = confirmedPilotingWindows(input.segments);
  // [VERIFY] V-8: unverified scale never yields stick-normalized metrics.
  const scaleOk = stream.scale !== null && stream.scale.verified === true;

  const gateReasons: MetricReason[] = [];
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) gateReasons.push('INVALID_TIMEBASE');
  if (!scaleOk) gateReasons.push('INPUT_SCALE_UNAVAILABLE');
  if (windows.length === 0) gateReasons.push('NO_CONFIRMED_SEGMENTS');

  let metrics: {
    cpr: CprMetric;
    cmv: CmvMetric;
    mdi: MdiMetric;
    tremor: TremorMetric;
    throttleCurve: ThrottleCurveMetric;
  };
  if (gateReasons.length > 0) {
    metrics = fiveDisabledStickMetrics(gateReasons, 'post-throttle-curve');
  } else {
    const scale = stream.scale;
    if (scale === null) throw new Error('unreachable: scaleOk implies scale !== null');
    const selected = selectIndices(stream.timeS, windows);
    const time: number[] = [];
    const roll: number[] = [];
    const pitch: number[] = [];
    const throttle: number[] = [];
    for (const i of selected) {
      time.push(pick(stream.timeS, i));
      roll.push(pick(stream.rcRoll, i) / scale.rollFullScale);
      pitch.push(pick(stream.rcPitch, i) / scale.pitchFullScale);
      throttle.push(
        (pick(stream.rcThrottle, i) - scale.throttleMin) / (scale.throttleMax - scale.throttleMin),
      );
    }
    const view = buildStickView(time, roll, pitch, throttle);
    metrics = {
      cpr: computeCpr(view),
      cmv: computeCmv(view, rxRateHz),
      mdi: computeMdi(view),
      tremor: computeTremor(view, rxRateHz, sampleRateHz),
      throttleCurve: computeThrottleCurve(view, 'post-throttle-curve'),
    };
  }
  return {
    inputSource: 'blackbox-rc-command',
    timebase: stream.timebase,
    ...metrics,
    cameraRollYaw: computeCameraRollYaw(input.setpoint, windows, input.cameraAngle),
  };
}

/** Compute PilotMetrics for a Stick-First capture or a Full Loop session. */
export function computePilotMetrics(input: PilotMetricsInput): PilotMetrics {
  if (input.mode === 'stick-first') return computeStickFirst(input.stream);
  return computeFullLoop(input);
}
