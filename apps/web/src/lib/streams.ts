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

// ---------- batch concatenation ----------

function concatColumns(
  batches: readonly BlackboxFrameBatch[],
  totalFrames: number,
): Map<string, Float64Array> {
  const columns = new Map<string, Float64Array>();
  let offset = 0;
  for (const batch of batches) {
    for (const [name, values] of Object.entries(batch.columns)) {
      let target = columns.get(name);
      if (target === undefined) {
        target = new Float64Array(totalFrames);
        columns.set(name, target);
      }
      // A session view is a contiguous slice, so pack by running offset
      // instead of the global batch start index.
      target.set(values, offset);
    }
    offset += batch.frameCount;
  }
  return columns;
}

function concatTimeUs(batches: readonly BlackboxFrameBatch[], totalFrames: number): Float64Array {
  const timeUs = new Float64Array(totalFrames);
  let offset = 0;
  for (const batch of batches) {
    timeUs.set(batch.timeUs, offset);
    offset += batch.frameCount;
  }
  return timeUs;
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
  const timeUs = concatTimeUs(batches, totalFrames);
  const timeS = new Float64Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) timeS[i] = (timeUs[i] ?? 0) / 1e6;
  const columns = concatColumns(batches, totalFrames);

  const scale = resolveRcCommandScale(header.rawHeaders);
  const column = (name: string): Float64Array | null => columns.get(name) ?? null;

  const rcRoll = column('rcCommand[0]');
  const rcPitch = column('rcCommand[1]');
  const rcYaw = column('rcCommand[2]');
  const rcThrottle = column('rcCommand[3]');
  let rc: BlackboxRcCommandStream | null = null;
  if (rcRoll !== null && rcPitch !== null && rcYaw !== null && rcThrottle !== null) {
    rc = buildBlackboxRcCommandStream({
      // The builder's input contract is plain arrays; the copy also decouples
      // the rc stream buffers from the shared setpoint/gyro timeS buffer.
      timeS: Array.from(timeS),
      rcRoll: Array.from(rcRoll),
      rcPitch: Array.from(rcPitch),
      rcYaw: Array.from(rcYaw),
      rcThrottle: Array.from(rcThrottle),
      scale,
    });
  }

  const spRoll = column('setpoint[0]');
  const spPitch = column('setpoint[1]');
  const spYaw = column('setpoint[2]');
  let setpoint: SetpointStream | null = null;
  if (spRoll !== null && spPitch !== null && spYaw !== null) {
    setpoint = {
      kind: 'setpoint',
      timeS,
      rollDps: Float32Array.from(spRoll),
      pitchDps: Float32Array.from(spPitch),
      yawDps: Float32Array.from(spYaw),
      frame: 'body',
      stage: 'post-rates-post-rc-smoothing',
      timebase: timebaseOf(timeS, null),
    };
  }

  const gRoll = column('gyroADC[0]');
  const gPitch = column('gyroADC[1]');
  const gYaw = column('gyroADC[2]');
  let gyro: GyroStreamInput | null = null;
  if (gRoll !== null && gPitch !== null && gYaw !== null) {
    // Interleaved layout (docs/03 section 5): length 3N, sample i axes at
    // 3i, 3i+1, 3i+2. Unfiltered gyro is null when absent from the log.
    const gyroDps = new Float32Array(totalFrames * 3);
    for (let i = 0; i < totalFrames; i++) {
      gyroDps[3 * i] = gRoll[i] ?? 0;
      gyroDps[3 * i + 1] = gPitch[i] ?? 0;
      gyroDps[3 * i + 2] = gYaw[i] ?? 0;
    }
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
  const motorColumns: Float64Array[] = [];
  for (let m = 0; m < 4; m++) {
    const values = column(`motor[${m}]`);
    if (values === null) {
      motorColumns.length = 0;
      break;
    }
    motorColumns.push(values);
  }
  if (motorScale !== null && motorColumns.length === 4) {
    motors = {
      kind: 'motor',
      timeS,
      motors: motorColumns.map((values) => {
        const out = new Float32Array(values.length);
        for (let i = 0; i < values.length; i++) {
          out[i] = ((values[i] ?? 0) - motorScale.min) / (motorScale.max - motorScale.min);
        }
        return out;
      }),
    };
  }

  let throttle: ThrottleColumn | null = null;
  if (scale !== null && rc !== null && rcThrottle !== null) {
    const normalized = new Float32Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      normalized[i] =
        ((rcThrottle[i] ?? 0) - scale.throttleMin) / (scale.throttleMax - scale.throttleMin);
    }
    throttle = { timeS, throttle: normalized };
  }

  // Raw power columns: exact first-known name, no unit guessing beyond the
  // documented Betaflight centivolt/centiamp interface values.
  let vbat: VbatColumn | null = null;
  const vbatLatest = column('vbatLatest');
  const vbatPlain = vbatLatest === null ? column('vbat') : null;
  if (vbatLatest !== null) {
    vbat = { timeS, raw: Float32Array.from(vbatLatest), source: 'vbatLatest' };
  } else if (vbatPlain !== null) {
    vbat = { timeS, raw: Float32Array.from(vbatPlain), source: 'vbat' };
  }

  let current: CurrentColumn | null = null;
  const amperageLatest = column('amperageLatest');
  const currentPlain = amperageLatest === null ? column('current') : null;
  const amperagePlain =
    amperageLatest === null && currentPlain === null ? column('amperage') : null;
  if (amperageLatest !== null) {
    current = { timeS, raw: Float32Array.from(amperageLatest), source: 'amperageLatest' };
  } else if (currentPlain !== null) {
    current = { timeS, raw: Float32Array.from(currentPlain), source: 'current' };
  } else if (amperagePlain !== null) {
    current = { timeS, raw: Float32Array.from(amperagePlain), source: 'amperage' };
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
