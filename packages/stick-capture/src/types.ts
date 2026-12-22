/**
 * Contract types mirrored from docs/03-DATA-CONTRACTS.md sections 0, 5, 6, 7
 * and 11. The document is the source of truth; these shapes must stay in sync
 * with it. Zero rule: `0` is a valid value everywhere; absence is `null`,
 * never a default. No runtime dependency on other packages.
 */

export type IsoDateTime = string; // UTC ISO-8601, e.g. 2026-12-22T15:38:13.488Z

// ---------- Section 5: streams and timebase ----------

export interface StreamTimebase {
  /** Measured mean sample/poll rate over valid non-gap intervals: N_valid / Σ Δt_valid (docs/04 §2.1). */
  readonly sampleRateHz: number;
  /**
   * Measured effective update rate:
   * - RawStickStream: measured unique axis-update rate (RX-plateau analog);
   *   `sampleRateHz` remains the measured browser poll rate.
   * - BlackboxRcCommandStream: RX update rate from plateau detection.
   * - SetpointStream / GyroStream: null unless an update rate is measurable.
   */
  readonly effectiveRxRateHz: number | null;
}

export interface RawStickStream {
  readonly kind: 'raw-stick';
  readonly source: 'gamepad' | 'webhid';
  readonly timeS: Float64Array;
  readonly roll: Float32Array; // normalized -1..1
  readonly pitch: Float32Array; // normalized -1..1
  readonly yaw: Float32Array; // normalized -1..1
  readonly throttle: Float32Array; // normalized 0..1
  readonly stage: 'pre-rates-pre-throttle-curve';
  readonly timebase: StreamTimebase;
}

export type RxRateReliabilityReason = 'OK' | 'RX_RATE_AT_OR_ABOVE_LOG_RATE' | 'TOO_FEW_UPDATES';

export interface RxUpdateDetection {
  readonly updateCount: number;
  readonly effectiveRxRateHz: number | null;
  readonly plateauFraction: number; // 0..1
  readonly medianPlateauMs: number | null;
  readonly reliable: boolean;
  readonly reason: RxRateReliabilityReason;
}

export type ScaleSource = 'gated-header' | 'verified-adapter' | 'unavailable';

/**
 * Raw-to-normalized rcCommand scale. Its exact values and source are
 * [VERIFY] V-8; only verified scale metadata may be used for metrics.
 */
export interface RcCommandScale {
  readonly rollFullScale: number; // finite > 0; raw value mapped to -1..1
  readonly pitchFullScale: number; // finite > 0
  readonly yawFullScale: number; // finite > 0
  readonly throttleMin: number; // finite
  readonly throttleMax: number; // finite, > throttleMin
  readonly source: Exclude<ScaleSource, 'unavailable'>;
  readonly verified: boolean; // true only with evidence accepted under V-8
}

export interface BlackboxRcCommandStream {
  readonly kind: 'blackbox-rc-command';
  readonly timeS: Float64Array;
  readonly rcRoll: Float32Array; // rcCommand[0], pre-rates / pre-mixer raw units
  readonly rcPitch: Float32Array; // rcCommand[1]
  readonly rcYaw: Float32Array; // rcCommand[2]
  readonly rcThrottle: Float32Array; // rcCommand[3], post-throttle-curve raw units
  readonly stage: {
    readonly rollPitchYaw: 'pre-rates-pre-mixer';
    readonly throttle: 'post-throttle-curve';
  };
  /** Missing or unverified raw-to-normalized scale; never guessed. */
  readonly scale: RcCommandScale | null;
  readonly rx: RxUpdateDetection;
  readonly timebase: StreamTimebase;
}

export interface SetpointStream {
  readonly kind: 'setpoint';
  readonly timeS: Float64Array;
  readonly rollDps: Float32Array;
  readonly pitchDps: Float32Array;
  readonly yawDps: Float32Array;
  readonly frame: 'body';
  readonly stage: 'post-rates-post-rc-smoothing';
  readonly timebase: StreamTimebase;
}

export interface QuadStickFrame {
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
  readonly throttle: number;
}

// ---------- Section 6: maneuver segments ----------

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
  /** True when the current label originated from a heuristic suggestion. */
  readonly suggestedByHeuristic: boolean;
  /** True only after explicit pilot confirmation or manual creation. */
  readonly confirmedByPilot: boolean;
  /** 0..1 for heuristic suggestions; null for manual labels. */
  readonly heuristicConfidence: number | null;
}

// ---------- Section 7: pilot metrics ----------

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

export interface CprMetric {
  readonly valuePct: number | null; // percent of one-axis full scale
  readonly quality: MetricQuality;
}

export interface CmvMetric {
  readonly valueStickPerS: number | null; // normalized stick units per second
  readonly quality: MetricQuality;
}

export interface MdiMetric {
  readonly valuePct: number | null; // 0..100
  readonly quality: MetricQuality;
}

export interface TremorMetric {
  readonly valuePct: number | null; // ratio, percent
  readonly quality: MetricQuality;
}

export interface ThrottleCurveMetric {
  readonly phase: 'pre-throttle-curve' | 'post-throttle-curve';
  readonly binEdges: readonly number[]; // 21 edges in 0..1 => 20 bins
  readonly timeShare: readonly number[]; // 20 values, sum ≈ 1 when computed
  readonly p10: number | null; // 0..1
  readonly p50: number | null;
  readonly p90: number | null;
  readonly quality: MetricQuality;
}

export type CameraAngleSource = 'cli-backup' | 'user';

export interface CameraRollYawMetric {
  readonly cameraAngleDeg: number | null; // 0..90; zero is valid; null when missing/invalid
  readonly angleSource: CameraAngleSource | null; // null when no valid angle was supplied
  readonly rollCamAbsP95Dps: number | null;
  readonly yawCamAbsP95Dps: number | null;
  readonly quality: MetricQuality;
}

export interface PilotMetrics {
  readonly inputSource: 'raw-stick' | 'blackbox-rc-command';
  readonly timebase: StreamTimebase;
  readonly cpr: CprMetric;
  readonly cmv: CmvMetric;
  readonly mdi: MdiMetric;
  readonly tremor: TremorMetric;
  readonly throttleCurve: ThrottleCurveMetric;
  readonly cameraRollYaw: CameraRollYawMetric | null;
}

// ---------- Section 11: stick capture persistence (JSON-safe shapes) ----------

/** JSON-safe columns for a raw stick capture (pre-rates, pre-throttle-curve). */
export interface CapturedStickColumns {
  readonly timeS: readonly number[];
  readonly roll: readonly number[];
  readonly pitch: readonly number[];
  readonly yaw: readonly number[];
  readonly throttle: readonly number[];
}

/**
 * Persisted stick capture. Runtime code converts this to RawStickStream typed
 * arrays after validation; do not store typed arrays directly in project JSON.
 */
export interface StickCaptureRecord {
  readonly id: string;
  readonly capturedAt: IsoDateTime;
  readonly source: 'gamepad' | 'webhid';
  readonly deviceLabel: string | null; // user-visible label only; no serial/device id
  readonly timebase: StreamTimebase;
  readonly sampleCount: number;
  readonly durationS: number;
  readonly columns: CapturedStickColumns; // every column length === sampleCount
}
