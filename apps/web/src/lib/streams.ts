/**
 * Pure stream-building glue between the parser Worker output and the
 * analysis inputs (docs/02 section 6, docs/03 section 5).
 *
 * Scale policy ([VERIFY] V-8, ADR-006 amendment): a verified
 * `RcCommandScale` / gyro full scale / motor normalization exists ONLY for
 * the PilotTune-SYNTH-1 synthetic family, where the generator that defines
 * the raw ranges also writes the header. Any other or absent `Log format`
 * yields `null` scales; dependent metrics and checks then render explicit
 * disabled states (`INPUT_SCALE_UNAVAILABLE` / `insufficient-data`),
 * never guessed values.
 */
import type {
  BlackboxFrameBatch,
  BlackboxLogHeader,
  BlackboxSessionSummary,
} from '@pilottune/bb-parser';
import { measuredRateHz } from '@pilottune/dsp-engine';
import type {
  CurrentColumn,
  GyroStreamInput,
  MotorStreamInput,
  ThrottleColumn,
  VbatColumn,
} from '@pilottune/dsp-engine';
import {
  buildBlackboxRcCommandStream,
  computeDeflectionHistogram,
} from '@pilottune/stick-capture';
import type {
  BlackboxRcCommandStream,
  DeflectionHistogram,
  RcCommandScale,
  RxUpdateDetection,
  SetpointStream,
  StreamTimebase,
} from '@pilottune/stick-capture';

export const SYNTH_LOG_FORMAT = 'PilotTune-SYNTH-1';

function finiteNumberOrNull(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Verified rcCommand scale, only for the PilotTune-SYNTH-1 family with a
 * finite positive full scale and throttleMax > throttleMin. Otherwise null.
 */
export function resolveRcCommandScale(
  rawHeaders: Readonly<Record<string, string>>,
): RcCommandScale | null {
  if (rawHeaders['Log format'] !== SYNTH_LOG_FORMAT) return null;
  const fullScale = finiteNumberOrNull(rawHeaders['rc_full_scale']);
  const throttleMin = finiteNumberOrNull(rawHeaders['throttle_min']);
  const throttleMax = finiteNumberOrNull(rawHeaders['throttle_max']);
  if (fullScale === null || !(fullScale > 0)) return null;
  if (throttleMin === null || throttleMax === null || !(throttleMax > throttleMin)) {
    return null;
  }
  return {
    rollFullScale: fullScale,
    pitchFullScale: fullScale,
    yawFullScale: fullScale,
    throttleMin,
    throttleMax,
    source: 'verified-adapter',
    verified: true,
  };
}

/** Gyro full scale in deg/s for the synthetic family; null otherwise (V-8). */
export function resolveGyroFullScaleDps(
  rawHeaders: Readonly<Record<string, string>>,
): number | null {
  if (rawHeaders['Log format'] !== SYNTH_LOG_FORMAT) return null;
  const fullScale = finiteNumberOrNull(rawHeaders['gyro_full_scale_dps']);
  return fullScale !== null && fullScale > 0 ? fullScale : null;
}

export interface MotorScale {
  readonly min: number;
  readonly max: number;
}

/** Motor output normalization range for the synthetic family; null otherwise. */
export function resolveMotorScale(
  rawHeaders: Readonly<Record<string, string>>,
): MotorScale | null {
  if (rawHeaders['Log format'] !== SYNTH_LOG_FORMAT) return null;
  const min = finiteNumberOrNull(rawHeaders['motor_min']);
  const max = finiteNumberOrNull(rawHeaders['motor_max']);
  if (min === null || max === null || !(max > min)) return null;
  return { min, max };
}

export function synthFamilyScaleSource(
  rawHeaders: Readonly<Record<string, string>>,
): 'verified-adapter' | 'unavailable' {
  return rawHeaders['Log format'] === SYNTH_LOG_FORMAT ? 'verified-adapter' : 'unavailable';
}

// ---------- batch-to-typed-array readers ----------

function hasColumn(batches: readonly BlackboxFrameBatch[], name: string): boolean {
  return batches.some((batch) => batch.columns[name] !== undefined);
}

function combineFloat32Column(
  batches: readonly BlackboxFrameBatch[],
  name: string,
  totalFrames: number,
): Float32Array | null {
  if (!hasColumn(batches, name)) return null;
  const out = new Float32Array(totalFrames);
  let offset = 0;
  for (const batch of batches) {
    const values = batch.columns[name];
    if (values !== undefined) out.set(values, offset);
    offset += batch.frameCount;
  }
  return out;
}

function fillTimeSeconds(
  batches: readonly BlackboxFrameBatch[],
  totalFrames: number,
): Float64Array {
  const timeS = new Float64Array(totalFrames);
  let offset = 0;
  for (const batch of batches) {
    for (let i = 0; i < batch.frameCount; i++) {
      timeS[offset + i] = (batch.timeUs[i] ?? 0) / 1e6;
    }
    offset += batch.frameCount;
  }
  return timeS;
}

function interleaveGyro(
  batches: readonly BlackboxFrameBatch[],
  totalFrames: number,
): Float32Array | null {
  const names = ['gyroADC[0]', 'gyroADC[1]', 'gyroADC[2]'] as const;
  if (!names.every((name) => hasColumn(batches, name))) return null;
  const gyroDps = new Float32Array(totalFrames * 3);
  let offset = 0;
  for (const batch of batches) {
    const roll = batch.columns[names[0]];
    const pitch = batch.columns[names[1]];
    const yaw = batch.columns[names[2]];
    for (let i = 0; i < batch.frameCount; i++) {
      const index = offset + i;
      gyroDps[3 * index] = roll?.[i] ?? 0;
      gyroDps[3 * index + 1] = pitch?.[i] ?? 0;
      gyroDps[3 * index + 2] = yaw?.[i] ?? 0;
    }
    offset += batch.frameCount;
  }
  return gyroDps;
}

function normalizedMotorColumn(
  batches: readonly BlackboxFrameBatch[],
  name: string,
  totalFrames: number,
  min: number,
  max: number,
): Float32Array | null {
  if (!hasColumn(batches, name)) return null;
  const out = new Float32Array(totalFrames);
  const span = max - min;
  let offset = 0;
  for (const batch of batches) {
    const values = batch.columns[name];
    if (values !== undefined) {
      for (let i = 0; i < batch.frameCount; i++) {
        out[offset + i] = ((values[i] ?? 0) - min) / span;
      }
    }
    offset += batch.frameCount;
  }
  return out;
}

/** Batches belonging to one session; null keeps every batch. */
export function batchesForSession(
  batches: readonly BlackboxFrameBatch[],
  session: BlackboxSessionSummary | null,
): readonly BlackboxFrameBatch[] {
  if (session === null) return batches;
  const end = session.startIndex + session.frameCount;
  return batches.filter(
    (batch) => batch.startIndex >= session.startIndex && batch.startIndex < end,
  );
}

/** Build streams for one selected flight without re-parsing the file. */
export function buildSessionStreams(
  batches: readonly BlackboxFrameBatch[],
  header: BlackboxLogHeader,
  session: BlackboxSessionSummary | null,
): LogStreams {
  return buildLogStreams(batchesForSession(batches, session), header);
}

function timebaseOf(timeS: Float64Array, effectiveRxRateHz: number | null): StreamTimebase {
  return { sampleRateHz: measuredRateHz(timeS), effectiveRxRateHz };
}

// ---------- stream assembly ----------

export interface LogStreams {
  /** Seconds since first frame; strictly increasing per the log timebase. */
  readonly timeS: Float64Array;
  readonly rc: BlackboxRcCommandStream;
  readonly setpoint: SetpointStream | null;
  readonly gyro: GyroStreamInput | null;
  /** Present only with the verified synthetic motor normalization. */
  readonly motors: MotorStreamInput | null;
  /** Normalized 0..1 throttle column; null when the scale is unverified. */
  readonly throttle: ThrottleColumn | null;
  /** Raw vbat column (centivolts); null when the log has none. */
  readonly vbat: VbatColumn | null;
  /** Raw current column; null when the log has none. */
  readonly current: CurrentColumn | null;
  readonly rcScale: RcCommandScale | null;
}

/**
 * Build all streams from parser batches and the gated header. Missing
 * columns produce null streams (typed absence, never zero-filled).
 */
export function buildLogStreams(
  batches: readonly BlackboxFrameBatch[],
  header: BlackboxLogHeader,
): LogStreams {
  const totalFrames = batches.reduce((sum, batch) => sum + batch.frameCount, 0);

  // Build each needed stream directly from the selected session's batches.
  // No full-log intermediate column map and no redundant Array.from copies.
  const timeS = fillTimeSeconds(batches, totalFrames);

  const scale = resolveRcCommandScale(header.rawHeaders);

  const rcRoll = combineFloat32Column(batches, 'rcCommand[0]', totalFrames);
  const rcPitch = combineFloat32Column(batches, 'rcCommand[1]', totalFrames);
  const rcYaw = combineFloat32Column(batches, 'rcCommand[2]', totalFrames);
  const rcThrottle = combineFloat32Column(batches, 'rcCommand[3]', totalFrames);
  let rc: BlackboxRcCommandStream | null = null;
  if (rcRoll !== null && rcPitch !== null && rcYaw !== null && rcThrottle !== null) {
    rc = buildBlackboxRcCommandStream({
      // Keep rc.timeS decoupled from the shared setpoint/gyro time buffer.
      timeS: timeS.slice(),
      rcRoll,
      rcPitch,
      rcYaw,
      rcThrottle,
      scale,
    });
  }

  const spRoll = combineFloat32Column(batches, 'setpoint[0]', totalFrames);
  const spPitch = combineFloat32Column(batches, 'setpoint[1]', totalFrames);
  const spYaw = combineFloat32Column(batches, 'setpoint[2]', totalFrames);
  let setpoint: SetpointStream | null = null;
  if (spRoll !== null && spPitch !== null && spYaw !== null) {
    setpoint = {
      kind: 'setpoint',
      timeS,
      rollDps: spRoll,
      pitchDps: spPitch,
      yawDps: spYaw,
      frame: 'body',
      stage: 'post-rates-post-rc-smoothing',
      timebase: timebaseOf(timeS, null),
    };
  }

  // Interleaved layout (docs/03 section 5): length 3N, sample i axes at
  // 3i, 3i+1, 3i+2. Unfiltered gyro is null when absent from the log.
  const gyroDps = interleaveGyro(batches, totalFrames);
  let gyro: GyroStreamInput | null = null;
  if (gyroDps !== null) {
    gyro = {
      kind: 'gyro',
      timeS,
      gyroDps,
      unfilteredGyroDps: null,
      fullScaleDps: resolveGyroFullScaleDps(header.rawHeaders),
      scaleSource: synthFamilyScaleSource(header.rawHeaders),
    };
  }

  const motorScale = resolveMotorScale(header.rawHeaders);
  let motors: MotorStreamInput | null = null;
  if (
    motorScale !== null &&
    [0, 1, 2, 3].every((m) => hasColumn(batches, `motor[${m}]`))
  ) {
    const normalized: Float32Array[] = [0, 1, 2, 3].map(
      (m) =>
        normalizedMotorColumn(
          batches,
          `motor[${m}]`,
          totalFrames,
          motorScale.min,
          motorScale.max,
        )!,
    );
    motors = { kind: 'motor', timeS, motors: normalized };
  }

  let throttle: ThrottleColumn | null = null;
  if (scale !== null && rc !== null) {
    const normalized = new Float32Array(totalFrames);
    const span = scale.throttleMax - scale.throttleMin;
    for (let i = 0; i < totalFrames; i++) {
      normalized[i] = ((rc.rcThrottle[i] ?? 0) - scale.throttleMin) / span;
    }
    throttle = { timeS, throttle: normalized };
  }

  // Raw power columns: exact first-known name, no unit guessing beyond the
  // documented Betaflight centivolt/centiamp interface values.
  let vbat: VbatColumn | null = null;
  const vbatLatestRaw = combineFloat32Column(batches, 'vbatLatest', totalFrames);
  const vbatPlainRaw =
    vbatLatestRaw === null ? combineFloat32Column(batches, 'vbat', totalFrames) : null;
  if (vbatLatestRaw !== null) {
    vbat = { timeS, raw: vbatLatestRaw, source: 'vbatLatest' };
  } else if (vbatPlainRaw !== null) {
    vbat = { timeS, raw: vbatPlainRaw, source: 'vbat' };
  }

  let current: CurrentColumn | null = null;
  const amperageLatestRaw = combineFloat32Column(batches, 'amperageLatest', totalFrames);
  const currentPlainRaw =
    amperageLatestRaw === null
      ? combineFloat32Column(batches, 'current', totalFrames)
      : null;
  const amperagePlainRaw =
    amperageLatestRaw === null && currentPlainRaw === null
      ? combineFloat32Column(batches, 'amperage', totalFrames)
      : null;
  if (amperageLatestRaw !== null) {
    current = { timeS, raw: amperageLatestRaw, source: 'amperageLatest' };
  } else if (currentPlainRaw !== null) {
    current = { timeS, raw: currentPlainRaw, source: 'current' };
  } else if (amperagePlainRaw !== null) {
    current = { timeS, raw: amperagePlainRaw, source: 'amperage' };
  }

  if (rc === null) {
    // Without rcCommand there is no RX timeline to analyze; a typed empty
    // stream keeps downstream code total without guessing values.
    const rx: RxUpdateDetection = {
      updateCount: 0,
      effectiveRxRateHz: null,
      plateauFraction: 0,
      medianPlateauMs: null,
      reliable: false,
      reason: 'TOO_FEW_UPDATES',
    };
    rc = {
      kind: 'blackbox-rc-command',
      timeS,
      rcRoll: new Float32Array(0),
      rcPitch: new Float32Array(0),
      rcYaw: new Float32Array(0),
      rcThrottle: new Float32Array(0),
      stage: { rollPitchYaw: 'pre-rates-pre-mixer', throttle: 'post-throttle-curve' },
      scale: null,
      rx,
      timebase: timebaseOf(timeS, null),
    };
  }

  return { timeS, rc, setpoint, gyro, motors, throttle, vbat, current, rcScale: scale };
}

/**
 * Time-weighted Roll/Pitch/Yaw deflection histogram for the MDI heatmap.
 *
 * Only normalized stick axes are meaningful: without a verified
 * `rcCommand` scale this returns `null` instead of guessing a range
 * ([VERIFY] V-8). `rcCommand[3]` is deliberately excluded: it is throttle
 * after the throttle curve, not a stick deflection.
 */
export function buildStickDeflection(streams: LogStreams): DeflectionHistogram | null {
  const scale = streams.rcScale;
  if (scale === null || !scale.verified) return null;
  const rc = streams.rc;
  const n = rc.timeS.length;
  const roll = new Array<number>(n);
  const pitch = new Array<number>(n);
  const yaw = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    roll[i] = (rc.rcRoll[i] ?? 0) / scale.rollFullScale;
    pitch[i] = (rc.rcPitch[i] ?? 0) / scale.pitchFullScale;
    yaw[i] = (rc.rcYaw[i] ?? 0) / scale.yawFullScale;
  }
  return computeDeflectionHistogram({ timeS: rc.timeS, roll, pitch, yaw });
}

// ---------- timeline downsampling ----------

export interface DownsampledSeries {
  /** Uniformly strided sample times (seconds). */
  readonly t: readonly number[];
  /** Values aligned with `t`. */
  readonly v: readonly number[];
}

/** Stride-decimate a column for timeline rendering (bounded point count). */
export function downsample(
  timeS: ArrayLike<number>,
  values: ArrayLike<number>,
  maxPoints: number,
): DownsampledSeries {
  const n = timeS.length;
  if (n === 0) return { t: [], v: [] };
  const stride = Math.max(1, Math.ceil(n / maxPoints));
  const t: number[] = [];
  const v: number[] = [];
  for (let i = 0; i < n; i += stride) {
    t.push(timeS[i] ?? 0);
    v.push(values[i] ?? 0);
  }
  return { t, v };
}

export interface TimelineData {
  readonly durationS: number;
  readonly stick: Readonly<Record<'roll' | 'pitch' | 'yaw' | 'throttle', DownsampledSeries>>;
  readonly setpoint: Readonly<Record<'roll' | 'pitch' | 'yaw', DownsampledSeries>>;
  readonly gyro: Readonly<Record<'roll' | 'pitch' | 'yaw', DownsampledSeries>>;
  /** True when stick lanes show raw units (unverified scale). */
  readonly stickNormalized: boolean;
}

const TIMELINE_POINTS = 600;

/** Build the bounded timeline view before streams are transferred away. */
export function buildTimeline(streams: LogStreams): TimelineData {
  const rc = streams.rc;
  const n = rc.timeS.length;
  const scale = streams.rcScale;
  const stickNormalized = scale !== null;
  const mapStick = (values: ArrayLike<number>, axis: 0 | 1 | 2 | 3): number[] => {
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const raw = values[i] ?? 0;
      if (scale === null || axis === 3) {
        out[i] = raw;
        continue;
      }
      const full = axis === 0 ? scale.rollFullScale : axis === 1 ? scale.pitchFullScale : scale.yawFullScale;
      out[i] = raw / full;
    }
    return out;
  };
  const throttleSeries: number[] = new Array<number>(n);
  if (streams.throttle !== null) {
    for (let i = 0; i < n; i++) throttleSeries[i] = streams.throttle.throttle[i] ?? 0;
  } else {
    for (let i = 0; i < n; i++) throttleSeries[i] = rc.rcThrottle[i] ?? 0;
  }
  const set = streams.setpoint;
  const gyro = streams.gyro;
  return {
    durationS: n > 1 ? (rc.timeS[n - 1] ?? 0) - (rc.timeS[0] ?? 0) : 0,
    stick: {
      roll: downsample(rc.timeS, mapStick(rc.rcRoll, 0), TIMELINE_POINTS),
      pitch: downsample(rc.timeS, mapStick(rc.rcPitch, 1), TIMELINE_POINTS),
      yaw: downsample(rc.timeS, mapStick(rc.rcYaw, 2), TIMELINE_POINTS),
      throttle: downsample(rc.timeS, throttleSeries, TIMELINE_POINTS),
    },
    setpoint: {
      roll: downsample(set?.timeS ?? [], set?.rollDps ?? [], TIMELINE_POINTS),
      pitch: downsample(set?.timeS ?? [], set?.pitchDps ?? [], TIMELINE_POINTS),
      yaw: downsample(set?.timeS ?? [], set?.yawDps ?? [], TIMELINE_POINTS),
    },
    gyro: {
      roll: downsample(gyro?.timeS ?? [], sampled3(gyro, 0), TIMELINE_POINTS),
      pitch: downsample(gyro?.timeS ?? [], sampled3(gyro, 1), TIMELINE_POINTS),
      yaw: downsample(gyro?.timeS ?? [], sampled3(gyro, 2), TIMELINE_POINTS),
    },
    stickNormalized,
  };
}

function sampled3(gyro: GyroStreamInput | null, axis: number): number[] {
  if (gyro === null) return [];
  const out = new Array<number>(gyro.timeS.length);
  for (let i = 0; i < gyro.timeS.length; i++) out[i] = gyro.gyroDps[3 * i + axis] ?? 0;
  return out;
}

/**
 * Every distinct ArrayBuffer backing the streams, for the transfer list of
 * the DSP worker `run` message. Streams share the single `timeS` buffer by
 * construction, so the set deduplicates it.
 */
export function collectStreamBuffers(streams: LogStreams): ArrayBuffer[] {
  const seen = new Set<ArrayBuffer>();
  const add = (view: ArrayLike<number> | null): void => {
    if (view === null) return;
    const buffer = (view as Float64Array | Float32Array).buffer;
    if (buffer !== undefined) seen.add(buffer as ArrayBuffer);
  };
  add(streams.timeS);
  add(streams.rc.timeS);
  add(streams.rc.rcRoll);
  add(streams.rc.rcPitch);
  add(streams.rc.rcYaw);
  add(streams.rc.rcThrottle);
  if (streams.setpoint !== null) {
    add(streams.setpoint.rollDps);
    add(streams.setpoint.pitchDps);
    add(streams.setpoint.yawDps);
  }
  if (streams.gyro !== null) {
    add(streams.gyro.gyroDps);
    add(streams.gyro.unfilteredGyroDps);
  }
  if (streams.throttle !== null) add(streams.throttle.throttle);
  if (streams.vbat !== null) add(streams.vbat.raw);
  if (streams.current !== null) add(streams.current.raw);
  if (streams.motors !== null) {
    for (const motor of streams.motors.motors) add(motor);
  }
  return [...seen];
}
