/**
 * Contract types mirrored from docs/03-DATA-CONTRACTS.md sections 5-9.
 * The document is the source of truth; these shapes must stay in sync with it.
 * dsp-engine has no runtime dependency on other packages: the stream inputs
 * below are structural subsets of the document's stream types, so real streams
 * are assignable to them without adapter code.
 * Zero rule: `0` is a valid value everywhere; absence is `null`, never a default.
 */

// ---------- Section 6: maneuver segments ----------

export type Axis3 = 'roll' | 'pitch' | 'yaw';

export type ManeuverKind =
  | 'hover'
  | 'slow-throttle-sweeps'
  | 'snap-rolls'
  | 'snap-flips'
  | 'yaw-spins'
  | 'punch-outs'
  | 'split-s'
  | 'land';

export interface FlightSegment {
  readonly id: string;
  readonly kind: ManeuverKind;
  readonly startS: number;
  readonly endS: number;
  readonly suggestedByHeuristic: boolean;
  readonly confirmedByPilot: boolean;
  readonly heuristicConfidence: number | null;
}

// ---------- Section 7: metric quality shape ----------

export type MetricStatus = 'ok' | 'degraded' | 'disabled';

export type MetricReason =
  | 'LOW_EFFECTIVE_RX_RATE'
  | 'EFFECTIVE_RX_RATE_UNKNOWN'
  | 'INSUFFICIENT_ACTIVE_SAMPLES'
  | 'INSUFFICIENT_CENTER_SAMPLES'
  | 'MISSING_CAMERA_ANGLE'
  | 'INVALID_CAMERA_ANGLE'
  | 'INVALID_TIMEBASE'
  | 'INPUT_SCALE_UNAVAILABLE'
  | 'INPUT_STREAM_UNAVAILABLE'
  | 'SAMPLE_RATE_TOO_LOW'
  | 'GYRO_CLIPPING'
  | 'COHERENCE_BELOW_THRESHOLD'
  | 'THROTTLE_UNAVAILABLE'
  | 'NO_CONFIRMED_SEGMENTS';

export interface MetricQuality {
  readonly status: MetricStatus;
  readonly reasons: readonly MetricReason[];
}

// ---------- Section 5: stream scale metadata ----------

export type ScaleSource = 'gated-header' | 'verified-adapter' | 'unavailable';

// ---------- Section 8: DSP reports ----------

export interface ResampleInfo {
  readonly sourceRateHz: number | null;
  readonly targetRateHz: number;
  readonly method: 'none' | 'linear' | 'lowpass-linear';
}

export interface SpectrumPeak {
  readonly frequencyHz: number;
  readonly psd: number;
  readonly prominenceDb: number;
}

export interface AxisSpectrum {
  readonly axis: Axis3;
  readonly frequenciesHz: Float64Array;
  readonly psd: Float64Array;
  readonly peaks: readonly SpectrumPeak[];
  readonly bandRmsDps: number | null;
}

export interface FftReport {
  readonly source: 'filtered-gyro' | 'unfiltered-gyro';
  readonly sampleRateHz: number;
  readonly segmentSamples: number;
  readonly resample: ResampleInfo;
  readonly axes: Readonly<Record<Axis3, AxisSpectrum | null>>;
  readonly quality: MetricQuality;
}

export interface StepResponseAxis {
  readonly axis: Axis3;
  readonly delayMs: number | null;
  readonly riseTimeMs: number | null;
  readonly overshootPct: number | null;
  readonly bandwidthHz: number | null;
  readonly trackingErrorRmsDps: number | null;
  readonly coherence: number | null;
  readonly quality: MetricQuality;
}

export interface StepResponseReport {
  readonly sampleRateHz: number;
  readonly windowS: number;
  readonly strideS: number;
  readonly activeWindows: number;
  readonly resample: ResampleInfo;
  readonly axes: Readonly<Record<Axis3, StepResponseAxis | null>>;
  readonly quality: MetricQuality;
}

export type DspGroup = 'all' | ManeuverKind;

export interface DspReport {
  readonly group: DspGroup;
  readonly quality: MetricQuality;
  readonly fftFiltered: FftReport | null;
  readonly fftUnfiltered: FftReport | null;
  readonly stepResponse: StepResponseReport | null;
}

// ---------- Section 9: mechanical health ----------

export type HealthStatus = 'pass' | 'caution' | 'fail' | 'insufficient-data';

export type HealthCheckCode =
  | 'SIGNAL_VALIDITY'
  | 'LOG_DROPOUTS'
  | 'GYRO_CLIPPING'
  | 'MOTOR_SATURATION'
  | 'MOTOR_IMBALANCE'
  | 'VIBRATION'
  | 'MOTOR_POLES';

export interface MechanicalCheck {
  readonly code: HealthCheckCode;
  readonly status: HealthStatus;
  readonly measured: number | null;
  readonly threshold: string | null;
  readonly message: string;
}

export type HealthScope = 'full-loop' | 'stick-first';

export interface MechanicalHealthReport {
  readonly scope: HealthScope;
  readonly status: HealthStatus;
  readonly checks: readonly MechanicalCheck[];
  /** True only when scope === 'full-loop' and overall status === 'pass'. */
  readonly aggressiveTuningAllowed: boolean;
}

// ---------- Section 2.2: hardware audit fields used by health ----------

export type MotorPolesStatus =
  | 'ok'
  | 'unexpected-for-profile'
  | 'unknown-profile'
  | 'missing';

/** Motor-poles audit fields mirrored from HardwareAudit (docs/03 section 2.2). */
export interface MotorPolesAudit {
  readonly motorPoles: number | null;
  readonly expectedMotorPoles: number | null;
  readonly motorPolesStatus: MotorPolesStatus;
}

// ---------- Structural stream inputs (docs/03 section 5 subsets) ----------

/** Structural mirror of ParseIssue (docs/03 section 4); code kept open. */
export interface ParseIssueInput {
  readonly code: string;
  readonly message: string;
  readonly frameIndex: number | null;
}

/** Parse evidence summary for the SIGNAL_VALIDITY check. */
export interface ParseEvidence {
  readonly totalFrames: number;
  readonly malformedFrames: number;
  readonly otherIssueCount: number;
}

/** Normalized 0..1 throttle column (pre- or post-curve); used only for gating. */
export interface ThrottleColumn {
  readonly timeS: Float64Array;
  readonly throttle: Float32Array;
}

/**
 * Structural subset of GyroStream (docs/03 section 5).
 * `gyroDps` and `unfilteredGyroDps` hold interleaved [roll, pitch, yaw]
 * triplets: element `3 * i + axis` for sample `i`.
 */
export interface GyroStreamInput {
  readonly kind: 'gyro';
  readonly timeS: Float64Array;
  readonly gyroDps: Float32Array;
  readonly unfilteredGyroDps: Float32Array | null;
  readonly fullScaleDps: number | null;
  readonly scaleSource: ScaleSource;
}

/** Structural subset of SetpointStream (docs/03 section 5), body frame deg/s. */
export interface SetpointStreamInput {
  readonly kind: 'setpoint';
  readonly timeS: Float64Array;
  readonly rollDps: Float32Array;
  readonly pitchDps: Float32Array;
  readonly yawDps: Float32Array;
}

/** Structural subset of MotorStream (docs/03 section 5); each motor 0..1. */
export interface MotorStreamInput {
  readonly kind: 'motor';
  readonly timeS: Float64Array;
  readonly motors: readonly Float32Array[];
}
