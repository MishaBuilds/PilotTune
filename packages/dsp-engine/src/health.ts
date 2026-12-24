/**
 * Mechanical Health Check (docs/04 section 8): computation and aggregation
 * only. Policy gating of tuning rules lives in tuner-rules.
 * Thresholds are initial defaults, pinned in tests.
 */

import { computeGyroSpectrum } from './spectrum.js';
import { linearInterpAt } from './resample.js';
import { median } from './timebase.js';
import type {
  FlightSegment,
  GyroStreamInput,
  HealthCheckCode,
  HealthStatus,
  MechanicalCheck,
  MechanicalHealthReport,
  MotorPolesAudit,
  MotorStreamInput,
  ParseEvidence,
  ThrottleColumn,
} from './types.js';

interface CheckInput {
  readonly gyro: GyroStreamInput | null;
  readonly motors: MotorStreamInput | null;
  readonly throttle: ThrottleColumn | null;
  readonly segments: readonly FlightSegment[];
  readonly parse: ParseEvidence | null;
  readonly motorPoles: MotorPolesAudit;
}

const THRESHOLDS = {
  signalMalformedFractionFail: 0.1,
  dropoutCautionShare: 0.005,
  dropoutFailShare: 0.05,
  dropoutGapFailS: 1.0,
  dropoutGapMinS: 0.1,
  dropoutGapMedianMultiple: 10,
  gyroClipFractionFail: 0.001,
  gyroClipFractionOfFullScale: 0.98,
  motorSaturationFractionFail: 0.02,
  motorSaturationFractionCaution: 0.005,
  motorSaturationLevel: 0.98,
  motorImbalanceSpreadFail: 0.15,
  motorImbalanceSpreadCaution: 0.08,
  motorImbalanceMinHoverS: 1.0,
  vibrationRmsFailDps: 500,
  vibrationRmsCautionDps: 200,
  vibrationProminenceCautionDb: 12,
  inFlightThrottleMin: 0.15,
} as const;

function check(
  code: HealthCheckCode,
  status: HealthStatus,
  measured: number | null,
  threshold: string | null,
  message: string,
): MechanicalCheck {
  return { code, status, measured, threshold, message };
}

function isStrictlyIncreasing(timeS: Float64Array): boolean {
  for (let i = 1; i < timeS.length; i++) {
    if (!(timeS[i]! > timeS[i - 1]!)) return false;
  }
  return true;
}

function clipColumnCount(
  column: Float32Array,
  timeS: Float64Array,
  inFlight: (i: number) => boolean,
  clipThreshold: number,
): { clipped: number; inFlightTotal: number } {
  let clipped = 0;
  let inFlightTotal = 0;
  const n = timeS.length;
  for (let i = 0; i < n; i++) {
    if (!inFlight(i)) continue;
    inFlightTotal++;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(column[3 * i + a]!) >= clipThreshold) {
        clipped++;
        break;
      }
    }
  }
  return { clipped, inFlightTotal };
}

/**
 * In-flight sample mask basis: throttle >= 0.15 when throttle is available;
 * otherwise confirmed non-land segments; otherwise the whole timeline
 * (documented fallback: more samples can only make clipping/saturation
 * detection more sensitive, never silently clean).
 */
function inFlightPredicate(
  timeS: Float64Array,
  throttle: ThrottleColumn | null,
  segments: readonly FlightSegment[],
): (i: number) => boolean {
  if (throttle !== null && throttle.timeS.length > 0) {
    return (i: number) =>
      linearInterpAt(throttle.timeS, throttle.throttle, timeS[i]!) >=
      THRESHOLDS.inFlightThrottleMin;
  }
  const ranges = segments.filter((s) => s.confirmedByPilot && s.kind !== 'land');
  if (ranges.length > 0) {
    return (i: number) => {
      const t = timeS[i]!;
      return ranges.some((s) => t >= s.startS && t <= s.endS);
    };
  }
  return () => true;
}

function signalValidity(input: CheckInput): MechanicalCheck {
  const streams: Float64Array[] = [];
  if (input.gyro !== null) streams.push(input.gyro.timeS);
  if (input.motors !== null) streams.push(input.motors.timeS);
  if (input.throttle !== null) streams.push(input.throttle.timeS);
  if (streams.length === 0) {
    return check(
      'SIGNAL_VALIDITY',
      'insufficient-data',
      null,
      'non-monotonic time or >10% malformed frames fails',
      'No stream timestamps available to verify signal validity.',
    );
  }
  const nonMonotonic = streams.some((t) => !isStrictlyIncreasing(t));
  if (nonMonotonic) {
    return check(
      'SIGNAL_VALIDITY',
      'fail',
      null,
      'non-monotonic time or >10% malformed frames fails',
      'Stream timestamps are not strictly increasing.',
    );
  }
  const parse = input.parse;
  if (parse === null || parse.totalFrames <= 0) {
    return check(
      'SIGNAL_VALIDITY',
      'insufficient-data',
      null,
      'non-monotonic time or >10% malformed frames fails',
      'Parse evidence unavailable; frame validity cannot be verified.',
    );
  }
  const malformedFraction = parse.malformedFrames / parse.totalFrames;
  if (malformedFraction > THRESHOLDS.signalMalformedFractionFail) {
    return check(
      'SIGNAL_VALIDITY',
      'fail',
      malformedFraction,
      '> 10% malformed frames fails',
      'More than 10% of frames are malformed.',
    );
  }
  if (parse.malformedFrames > 0 || parse.otherIssueCount > 0) {
    return check(
      'SIGNAL_VALIDITY',
      'caution',
      malformedFraction,
      'any parse issue is a caution',
      'Minor parse issues present in the log.',
    );
  }
  return check(
    'SIGNAL_VALIDITY',
    'pass',
    0,
    'non-monotonic time or >10% malformed frames fails',
    'Timestamps are monotonic and no parse issues were recorded.',
  );
}

function logDropouts(input: CheckInput): MechanicalCheck {
  const timeS =
    input.gyro?.timeS ?? input.motors?.timeS ?? input.throttle?.timeS ?? null;
  const thresholdText =
    'gap > max(100 ms, 10x median interval); >5% lost time or any gap >1.0 s fails';
  if (timeS === null || timeS.length < 3) {
    return check(
      'LOG_DROPOUTS',
      'insufficient-data',
      null,
      thresholdText,
      'No stream timeline available to measure log dropouts.',
    );
  }
  const intervals: number[] = [];
  for (let i = 1; i < timeS.length; i++) {
    const dt = timeS[i]! - timeS[i - 1]!;
    if (dt > 0) intervals.push(dt);
  }
  if (intervals.length === 0) {
    return check(
      'LOG_DROPOUTS',
      'insufficient-data',
      null,
      thresholdText,
      'No valid frame intervals to measure dropouts.',
    );
  }
  const medianInterval = median(intervals);
  const gapThreshold = Math.max(
    THRESHOLDS.dropoutGapMinS,
    THRESHOLDS.dropoutGapMedianMultiple * medianInterval,
  );
  const totalDuration = timeS[timeS.length - 1]! - timeS[0]!;
  let lostTime = 0;
  let maxGap = 0;
  for (const dt of intervals) {
    if (dt > gapThreshold) {
      lostTime += dt - medianInterval;
      if (dt > maxGap) maxGap = dt;
    }
  }
  const lostShare = totalDuration > 0 ? lostTime / totalDuration : 0;
  if (maxGap > THRESHOLDS.dropoutGapFailS || lostShare > THRESHOLDS.dropoutFailShare) {
    return check(
      'LOG_DROPOUTS',
      'fail',
      lostShare,
      thresholdText,
      maxGap > THRESHOLDS.dropoutGapFailS
        ? 'A log gap longer than 1.0 s was found.'
        : 'Lost-time share exceeds 5%.',
    );
  }
  if (lostShare > THRESHOLDS.dropoutCautionShare) {
    return check(
      'LOG_DROPOUTS',
      'caution',
      lostShare,
      thresholdText,
      'Lost-time share exceeds 0.5%.',
    );
  }
  return check(
    'LOG_DROPOUTS',
    'pass',
    lostShare,
    thresholdText,
    'No significant log dropouts detected.',
  );
}

function gyroClipping(input: CheckInput): MechanicalCheck {
  const thresholdText =
    '>= 0.98 x full scale in >0.1% of in-flight samples fails; any sample cautions';
  const gyro = input.gyro;
  if (gyro === null) {
    return check(
      'GYRO_CLIPPING',
      'insufficient-data',
      null,
      thresholdText,
      'No GyroStream available to evaluate clipping.',
    );
  }
  const fullScale = gyro.fullScaleDps;
  const scaleVerified =
    fullScale !== null &&
    Number.isFinite(fullScale) &&
    fullScale > 0 &&
    gyro.scaleSource !== 'unavailable';
  if (!scaleVerified) {
    // V-8: unknown gyro scale never produces a clean result.
    return check(
      'GYRO_CLIPPING',
      'insufficient-data',
      null,
      thresholdText,
      'Gyro full scale is missing or unverified (V-8); clipping cannot be evaluated.',
    );
  }
  const clipThreshold = THRESHOLDS.gyroClipFractionOfFullScale * fullScale!;
  const inFlight = inFlightPredicate(gyro.timeS, input.throttle, input.segments);
  const columns: Float32Array[] = [gyro.gyroDps];
  if (gyro.unfilteredGyroDps !== null) columns.push(gyro.unfilteredGyroDps);
  let clipped = 0;
  let inFlightTotal = 0;
  for (const column of columns) {
    if (column.length !== gyro.timeS.length * 3) continue;
    const result = clipColumnCount(column, gyro.timeS, inFlight, clipThreshold);
    clipped += result.clipped;
    inFlightTotal = Math.max(inFlightTotal, result.inFlightTotal);
  }
  if (inFlightTotal === 0) {
    return check(
      'GYRO_CLIPPING',
      'insufficient-data',
      null,
      thresholdText,
      'No in-flight samples available to evaluate clipping.',
    );
  }
  const fraction = clipped / inFlightTotal;
  if (fraction > THRESHOLDS.gyroClipFractionFail) {
    return check(
      'GYRO_CLIPPING',
      'fail',
      fraction,
      thresholdText,
      'Gyro saturation in more than 0.1% of in-flight samples.',
    );
  }
  if (clipped > 0) {
    return check(
      'GYRO_CLIPPING',
      'caution',
      fraction,
      thresholdText,
      'At least one in-flight gyro sample reached the clipping threshold.',
    );
  }
  return check(
    'GYRO_CLIPPING',
    'pass',
    0,
    thresholdText,
    'No in-flight gyro sample reached the clipping threshold.',
  );
}

function motorSaturation(input: CheckInput): MechanicalCheck {
  const thresholdText = '>= 0.98 in >2% of in-flight samples fails; >0.5% cautions';
  const motors = input.motors;
  if (motors === null || motors.motors.length === 0) {
    return check(
      'MOTOR_SATURATION',
      'insufficient-data',
      null,
      thresholdText,
      'No MotorStream available (V-8 motor normalization unverified or absent).',
    );
  }
  const inFlight = inFlightPredicate(motors.timeS, input.throttle, input.segments);
  const n = motors.timeS.length;
  let saturated = 0;
  let inFlightTotal = 0;
  for (let i = 0; i < n; i++) {
    if (!inFlight(i)) continue;
    inFlightTotal++;
    for (const m of motors.motors) {
      if (m[i]! >= THRESHOLDS.motorSaturationLevel) {
        saturated++;
        break;
      }
    }
  }
  if (inFlightTotal === 0) {
    return check(
      'MOTOR_SATURATION',
      'insufficient-data',
      null,
      thresholdText,
      'No in-flight motor samples available.',
    );
  }
  const fraction = saturated / inFlightTotal;
  if (fraction > THRESHOLDS.motorSaturationFractionFail) {
    return check(
      'MOTOR_SATURATION',
      'fail',
      fraction,
      thresholdText,
      'Motor outputs at or above 0.98 in more than 2% of in-flight samples.',
    );
  }
  if (fraction > THRESHOLDS.motorSaturationFractionCaution) {
    return check(
      'MOTOR_SATURATION',
      'caution',
      fraction,
      thresholdText,
      'Motor outputs at or above 0.98 in more than 0.5% of in-flight samples.',
    );
  }
  return check(
    'MOTOR_SATURATION',
    'pass',
    fraction,
    thresholdText,
    'Motor outputs stay below the saturation threshold in flight.',
  );
}

function motorImbalance(input: CheckInput): MechanicalCheck | null {
  // Required only when a Hover segment is confirmed (docs/04 section 8).
  const hoverSegments = input.segments.filter(
    (s) => s.confirmedByPilot && s.kind === 'hover',
  );
  if (hoverSegments.length === 0) return null;
  const thresholdText =
    'per-motor mean spread over confirmed Hover (>=1 s total): >=0.15 fails, >=0.08 cautions';
  const motors = input.motors;
  if (motors === null || motors.motors.length === 0) {
    return check(
      'MOTOR_IMBALANCE',
      'insufficient-data',
      null,
      thresholdText,
      'Hover is labeled but no MotorStream is available.',
    );
  }
  let totalDuration = 0;
  for (const s of hoverSegments) totalDuration += s.endS - s.startS;
  if (totalDuration < THRESHOLDS.motorImbalanceMinHoverS) {
    return check(
      'MOTOR_IMBALANCE',
      'insufficient-data',
      null,
      thresholdText,
      'Confirmed Hover time is below 1.0 s.',
    );
  }
  const sums = new Array<number>(motors.motors.length).fill(0);
  let count = 0;
  const n = motors.timeS.length;
  for (let i = 0; i < n; i++) {
    const t = motors.timeS[i]!;
    const inside = hoverSegments.some((s) => t >= s.startS && t <= s.endS);
    if (!inside) continue;
    for (let m = 0; m < motors.motors.length; m++) {
      sums[m]! += motors.motors[m]![i]!;
    }
    count++;
  }
  if (count === 0) {
    return check(
      'MOTOR_IMBALANCE',
      'insufficient-data',
      null,
      thresholdText,
      'No motor samples inside the confirmed Hover segments.',
    );
  }
  const means = sums.map((sum) => sum / count);
  const spread = Math.max(...means) - Math.min(...means);
  if (spread >= THRESHOLDS.motorImbalanceSpreadFail) {
    return check(
      'MOTOR_IMBALANCE',
      'fail',
      spread,
      thresholdText,
      'Per-motor mean spread in Hover reaches the failure threshold.',
    );
  }
  if (spread >= THRESHOLDS.motorImbalanceSpreadCaution) {
    return check(
      'MOTOR_IMBALANCE',
      'caution',
      spread,
      thresholdText,
      'Per-motor mean spread in Hover reaches the caution threshold.',
    );
  }
  return check(
    'MOTOR_IMBALANCE',
    'pass',
    spread,
    thresholdText,
    'Per-motor means in Hover are balanced.',
  );
}

function vibration(input: CheckInput): MechanicalCheck {
  const thresholdText =
    '40 Hz-0.45 fs RMS >500 deg/s fails; >200 deg/s or peak prominence >=12 dB cautions';
  const gyro = input.gyro;
  if (gyro === null) {
    return check(
      'VIBRATION',
      'insufficient-data',
      null,
      thresholdText,
      'No GyroStream available to evaluate vibration.',
    );
  }
  const scaleVerified =
    gyro.fullScaleDps !== null &&
    Number.isFinite(gyro.fullScaleDps) &&
    gyro.fullScaleDps > 0 &&
    gyro.scaleSource !== 'unavailable';
  if (!scaleVerified) {
    return check(
      'VIBRATION',
      'insufficient-data',
      null,
      thresholdText,
      'Gyro full scale is missing or unverified (V-8); vibration deg/s cannot be evaluated.',
    );
  }
  const useUnfiltered = gyro.unfilteredGyroDps !== null;
  const result = computeGyroSpectrum(
    gyro,
    useUnfiltered,
    input.throttle,
    null,
  );
  if (result.kind === 'disabled') {
    const reasons = result.reasons.join(', ');
    return check(
      'VIBRATION',
      'insufficient-data',
      null,
      thresholdText,
      `Vibration spectrum unavailable: ${reasons}.`,
    );
  }
  let maxRms = 0;
  let maxProminence = 0;
  for (const axis of result.axes) {
    const rms = axis.spectrum.bandRmsDps;
    if (rms !== null && rms > maxRms) maxRms = rms;
    if (axis.maxProminenceDb > maxProminence) maxProminence = axis.maxProminenceDb;
  }
  if (maxRms > THRESHOLDS.vibrationRmsFailDps) {
    return check(
      'VIBRATION',
      'fail',
      maxRms,
      thresholdText,
      'Band RMS exceeds 500 deg/s on at least one axis.',
    );
  }
  if (
    maxRms > THRESHOLDS.vibrationRmsCautionDps ||
    maxProminence >= THRESHOLDS.vibrationProminenceCautionDb
  ) {
    return check(
      'VIBRATION',
      'caution',
      maxRms,
      thresholdText,
      maxRms > THRESHOLDS.vibrationRmsCautionDps
        ? 'Band RMS exceeds 200 deg/s on at least one axis.'
        : 'A narrowband peak with at least 12 dB prominence was found.',
    );
  }
  return check(
    'VIBRATION',
    'pass',
    maxRms,
    thresholdText,
    'Vibration band RMS and peak prominence stay within thresholds.',
  );
}

function motorPolesCheck(input: CheckInput): MechanicalCheck {
  const thresholdText =
    'missing = insufficient-data; mismatch vs profile expectation = caution';
  const audit = input.motorPoles;
  const measured = audit.motorPoles;
  switch (audit.motorPolesStatus) {
    case 'ok':
      return check(
        'MOTOR_POLES',
        'pass',
        measured,
        thresholdText,
        'motor_poles matches the profile expectation.',
      );
    case 'unexpected-for-profile':
      return check(
        'MOTOR_POLES',
        'caution',
        measured,
        thresholdText,
        'motor_poles differs from the profile expectation; review before RPM-filter advice.',
      );
    case 'unknown-profile':
      return check(
        'MOTOR_POLES',
        'insufficient-data',
        measured,
        thresholdText,
        'Profile unknown; no motor_poles expectation can be compared.',
      );
    case 'missing':
    default:
      return check(
        'MOTOR_POLES',
        'insufficient-data',
        null,
        thresholdText,
        'motor_poles is missing from the hardware audit.',
      );
  }
}

function aggregateFullLoop(checks: readonly MechanicalCheck[]): HealthStatus {
  if (checks.some((c) => c.status === 'fail')) return 'fail';
  if (checks.some((c) => c.status === 'insufficient-data')) return 'insufficient-data';
  if (checks.some((c) => c.status === 'caution')) return 'caution';
  return 'pass';
}

/**
 * Full Loop Mechanical Health (docs/04 section 8).
 * MOTOR_IMBALANCE is included only when a Hover segment is confirmed.
 */
export function computeFullLoopHealth(input: CheckInput): MechanicalHealthReport {
  const checks: MechanicalCheck[] = [
    signalValidity(input),
    logDropouts(input),
    gyroClipping(input),
    motorSaturation(input),
    vibration(input),
    motorPolesCheck(input),
  ];
  const imbalance = motorImbalance(input);
  if (imbalance !== null) checks.push(imbalance);
  const status = aggregateFullLoop(checks);
  return {
    scope: 'full-loop',
    status,
    checks,
    aggressiveTuningAllowed: status === 'pass',
  };
}

/**
 * Stick-First Mechanical Health: only backup-derived checks (MOTOR_POLES from
 * the audit); overall status is always insufficient-data and aggressive tuning
 * is never allowed (docs/03 section 9 invariants).
 */
export function buildStickFirstHealthReport(
  motorPoles: MotorPolesAudit,
): MechanicalHealthReport {
  const checks: MechanicalCheck[] = [
    motorPolesCheck({
      gyro: null,
      motors: null,
      throttle: null,
      segments: [],
      parse: null,
      motorPoles,
    }),
  ];
  return {
    scope: 'stick-first',
    status: 'insufficient-data',
    checks,
    aggressiveTuningAllowed: false,
  };
}

export type { CheckInput as MechanicalHealthInput };
