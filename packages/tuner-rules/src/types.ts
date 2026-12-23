/**
 * Contract types mirrored from docs/03-DATA-CONTRACTS.md. The document is the
 * source of truth; these shapes must stay structurally compatible with it so
 * apps/web can pass bb-parser / dsp-engine / stick-capture objects directly.
 * No runtime dependency on those packages exists.
 * Zero rule: `0` is a valid value everywhere; absence is `null`, never a
 * default filled from documentation.
 */

// ---------- Section 0: conventions ----------

/** UTC ISO-8601 timestamp string. */
export type IsoDateTime = string;

/** Exactly 64 lowercase hex characters. */
export type Sha256Hex = string;

export type Axis3 = 'roll' | 'pitch' | 'yaw';

export type CraftProfile =
  | '5-inch-racing'
  | '5-inch-freestyle'
  | 'tinywhoop-1s'
  | 'unknown';

export type TuneMode = 'full-loop' | 'stick-first';

// ---------- Section 1: firmware version gate ----------

export type BetaflightFamily = '4.5' | '2025.12' | '2026.12+';

export interface BetaflightVersion {
  readonly family: BetaflightFamily;
  readonly raw: string; // exact version text found in the backup or log header
  readonly major: number;
  readonly minor: number;
  readonly patch: number | null;
}

export type VersionGateErrorCode =
  | 'VERSION_HEADER_MISSING'
  | 'VERSION_UNPARSEABLE'
  | 'VERSION_UNSUPPORTED';

export type VersionGateResult =
  | { readonly ok: true; readonly version: BetaflightVersion }
  | {
      readonly ok: false;
      readonly code: VersionGateErrorCode;
      readonly rawVersion: string | null;
    };

// ---------- Section 2: CLI snapshots, adapters, audits ----------

export type CliBackupKind = 'diff-all' | 'dump' | 'unknown';

export interface RawCliLine {
  readonly lineNumber: number; // 1-based
  readonly raw: string; // exact line content without the line terminator
}

export interface CraftIdentity {
  readonly craftName: string | null;
  readonly buildDate: string | null;
  readonly gitHash: string | null;
}

/** Version-agnostic snapshot; created before the version gate. */
export interface RawCliSnapshot {
  readonly kind: CliBackupKind;
  readonly rawText: string; // verbatim source text, line endings preserved
  readonly sha256: Sha256Hex; // SHA-256 of UTF-8 bytes of rawText
  readonly lines: readonly RawCliLine[];
  readonly rawVersion: string | null;
  readonly identity: CraftIdentity;
  readonly boardName: string | null;
}

/** A diff all snapshot after the version gate accepted its firmware. */
export interface RawCliBackup extends RawCliSnapshot {
  readonly kind: 'diff-all';
  readonly version: BetaflightVersion;
}

export type CliValue =
  | { readonly kind: 'number'; readonly raw: string; readonly value: number }
  | { readonly kind: 'enum'; readonly raw: string; readonly value: string }
  | { readonly kind: 'boolean'; readonly raw: string; readonly value: boolean }
  | { readonly kind: 'string'; readonly raw: string; readonly value: string };

export interface ParsedCliSetting {
  readonly key: string;
  readonly rawValue: string;
  readonly value: CliValue;
  readonly lineNumber: number;
  readonly rawLine: string;
}

export type CliIssueCode =
  | 'MISSING_CLI_KEY'
  | 'NON_NUMERIC_CLI_VALUE'
  | 'OUT_OF_RANGE_CLI_VALUE'
  | 'UNSUPPORTED_ENUM_OPTION';

export interface CliIssue {
  readonly code: CliIssueCode;
  readonly key: string | null;
  readonly rawValue: string | null;
  readonly message: string;
}

// ---------- Section 2.1: typed settings ----------

export interface NumericCliSetting {
  readonly key: string;
  readonly rawValue: string;
  readonly value: number; // finite
  readonly lineNumber: number;
}

export interface EnumCliSetting<TOption extends string = string> {
  readonly key: string;
  readonly rawValue: string;
  readonly value: TOption;
  readonly lineNumber: number;
}

export type FeedforwardAveraging = 'OFF' | '2_POINT' | '3_POINT' | '4_POINT';

/** Semantic D-term view. CLI keys differ by firmware family. */
export interface DTermSettings {
  readonly baseD: NumericCliSetting | null; // floor: BF 4.5 d_min_*; BF 2025.12+ d_*
  readonly peakD: NumericCliSetting | null; // peak:  BF 4.5 d_*;     BF 2025.12+ d_max_*
}

export interface FeedforwardSettings {
  readonly jitterFactor: NumericCliSetting | null; // feedforward_jitter_factor, 0..20
  readonly smoothFactor: NumericCliSetting | null; // feedforward_smooth_factor, 0..95
  readonly transition: NumericCliSetting | null; // feedforward_transition, 0..100
  readonly averaging: EnumCliSetting<FeedforwardAveraging> | null; // feedforward_averaging
  readonly boost: NumericCliSetting | null; // feedforward_boost, 0..50
  readonly maxRateLimit: NumericCliSetting | null; // feedforward_max_rate_limit, 0..200
  readonly yawHoldGain: NumericCliSetting | null; // BF 2025.12+ only; do not assume presence
  readonly yawHoldTime: NumericCliSetting | null; // BF 2025.12+ only; do not assume presence
}

export interface FirmwareAdapter {
  readonly family: BetaflightFamily;
  readD(backup: RawCliBackup, axis: Axis3): DTermSettings | null;
  readFeedforward(backup: RawCliBackup): FeedforwardSettings;
}

// ---------- Section 2.2: hardware audit ----------

export type MotorPolesStatus =
  | 'ok'
  | 'unexpected-for-profile'
  | 'unknown-profile'
  | 'missing';

export interface HardwareAudit {
  readonly motorPoles: NumericCliSetting | null; // CLI key: motor_poles
  readonly expectedMotorPoles: number | null; // advisory: 14 for 5-inch; 12 for tinywhoop-1s
  readonly motorPolesStatus: MotorPolesStatus;
  readonly issues: readonly CliIssue[];
}

export type StickFirstAuditItemId =
  | 'firmware-version'
  | 'rpm-filters'
  | 'motor-poles'
  | 'dyn-idle'
  | 'thrust-linear'
  | 'vbat-sag-compensation'
  | 'yaw-spin-recovery';

export interface StickFirstAuditItem {
  readonly id: StickFirstAuditItemId;
  readonly cliKeys: readonly string[]; // adapter-resolved exact keys; empty for firmware-version
  readonly values: readonly ParsedCliSetting[]; // raw settings actually found
  readonly rawSummary: string | null; // exact raw version or token summary; null when missing
  readonly presence: 'present' | 'missing';
  readonly issues: readonly CliIssue[]; // MISSING_CLI_KEY when required data is absent
}

export interface StickFirstAudit {
  readonly mode: 'stick-first';
  readonly version: BetaflightVersion;
  readonly items: readonly StickFirstAuditItem[]; // exactly one item per StickFirstAuditItemId
}

// ---------- Section 3: same-session gate ----------

export type IdentityField = 'craftName' | 'buildDate' | 'gitHash';

export interface IdentityFieldCheck {
  readonly field: IdentityField;
  readonly backupValue: string | null;
  readonly logValue: string | null;
  readonly match: boolean | null; // null when either side is missing
}

export type SameSessionStatus =
  | 'verified'
  | 'mismatch'
  | 'insufficient-identity'
  | 'firmware-mismatch'
  | 'missing-backup'
  | 'not-applicable-stick-first';

export interface SameSessionCheck {
  readonly status: SameSessionStatus;
  readonly backupSha256: Sha256Hex | null;
  readonly backupFirmware: BetaflightFamily | null;
  readonly logFirmware: BetaflightFamily | null;
  readonly fields: readonly IdentityFieldCheck[];
  /** True only for status === 'verified'. Always false for Stick-First. */
  readonly pairVerified: boolean;
}

// ---------- Section 5: stream timebase (JSON-safe part) ----------

export interface StreamTimebase {
  /** Measured mean sample/poll rate over valid non-gap intervals. */
  readonly sampleRateHz: number;
  /** Measured effective update rate; null when not measurable. */
  readonly effectiveRxRateHz: number | null;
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

// ---------- Section 7: pilot metrics (structural mirror) ----------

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
  readonly valuePct: number | null;
  readonly quality: MetricQuality;
}

export interface CmvMetric {
  readonly valueStickPerS: number | null;
  readonly quality: MetricQuality;
}

export interface MdiMetric {
  readonly valuePct: number | null; // 0..100
  readonly quality: MetricQuality;
}

export interface TremorMetric {
  readonly valuePct: number | null;
  readonly quality: MetricQuality;
}

export interface ThrottleCurveMetric {
  readonly phase: 'pre-throttle-curve' | 'post-throttle-curve';
  readonly binEdges: readonly number[]; // 21 edges in 0..1 => 20 bins
  readonly timeShare: readonly number[]; // 20 values, sum ~ 1
  readonly p10: number | null; // 0..1
  readonly p50: number | null;
  readonly p90: number | null;
  readonly quality: MetricQuality;
}

export type CameraAngleSource = 'cli-backup' | 'user';

export interface CameraRollYawMetric {
  readonly cameraAngleDeg: number | null; // 0..90; zero is valid; null when missing/invalid
  readonly angleSource: CameraAngleSource | null;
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

// ---------- Section 8: DSP reports (structural mirror) ----------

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

export interface ResampleInfo {
  readonly sourceRateHz: number | null;
  readonly targetRateHz: number;
  readonly method: 'none' | 'linear' | 'lowpass-linear';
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
  readonly coherence: number | null; // 0..1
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

// ---------- Section 10: tuner output ----------

export type RiskLevel = 'low' | 'medium' | 'high';

/** Runtime list of every reason code, for exhaustive UI descriptions. */
export const REASON_CODES = [
  'BACKUP_MISSING',
  'FF_TRANSITION_RESET_FOR_JITTER',
  'D_BASE_PEAK_RENAME',
  'MECHANICAL_HEALTH_BLOCK',
  'SAME_SESSION_MISMATCH',
  'SAME_SESSION_INSUFFICIENT_IDENTITY',
  'MISSING_CLI_VALUE',
  'STEP_LIMIT_CLAMPED',
  'D_GAIN_STEP_CLAMPED',
  'FILTER_STEP_CLAMPED',
  'FEEDFORWARD_STEP_CLAMPED',
  'PI_STEP_CLAMPED',
  'LOW_EFFECTIVE_RX_RATE',
  'MOTOR_POLES_REVIEW',
  'RPM_FILTER_MOTOR_POLES',
  'CONFLICT_NO_CHANGE',
  'PROFILE_WEIGHT_DECISION',
  'NO_CONFIRMED_SEGMENTS',
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

export interface EvidenceRef {
  readonly kind:
    | 'segment'
    | 'metric'
    | 'fft'
    | 'step-response'
    | 'health-check'
    | 'cli-backup'
    | 'hardware-audit'
    | 'stick-first-audit'
    | 'stick-capture'
    | 'questionnaire';
  readonly ref: string; // id, rule id, axis, or CLI key
}

export interface SettingDelta {
  readonly key: string; // canonical CLI key for the session's firmware family
  readonly oldValue: string; // raw CLI token; zero is "0"
  readonly newValue: string; // raw CLI token; zero is "0"
  readonly oldNumeric: number | null; // finite when numeric
  readonly newNumeric: number | null; // finite when numeric
  readonly reasonCode: ReasonCode;
  readonly confidence: number; // finite, 0..1
  readonly riskLevel: RiskLevel;
  readonly clamped: boolean;
  readonly requestedValue: string | null; // raw token before clamping, or null
  readonly evidence: readonly EvidenceRef[];
}

export interface PlanBlocker {
  readonly code: ReasonCode;
  readonly message: string;
}

/** Non-blocking rule diagnostics (for example skipped rules or conflict ties). */
export interface PlanDiagnostic {
  readonly code: ReasonCode;
  readonly severity: 'info' | 'warning';
  readonly key: string | null;
  readonly message: string;
}

export interface ChangePlan {
  readonly id: string;
  readonly createdAt: IsoDateTime;
  readonly mode: TuneMode;
  readonly profile: CraftProfile;
  readonly firmware: BetaflightVersion;
  readonly backupSha256: Sha256Hex;
  readonly sameSession: SameSessionCheck;
  readonly hardwareAudit: HardwareAudit;
  readonly stickFirstAudit: StickFirstAudit | null; // required for stick-first; null for full-loop
  readonly mechanicalHealth: MechanicalHealthReport;
  /** One delta per CLI key. Empty when writeRecommendationsAllowed is false. */
  readonly deltas: readonly SettingDelta[];
  /** Newline-separated `set key = value` lines. Empty when blocked or no deltas. */
  readonly cliBlock: string;
  /** Exact old values as `set key = value` lines. Empty when blocked or no deltas. */
  readonly rollbackCliBlock: string;
  readonly diagnostics: readonly PlanDiagnostic[];
  readonly blockers: readonly PlanBlocker[];
  readonly writeRecommendationsAllowed: boolean;
}

// ---------- Section 11: project export / import ----------

export interface LogReference {
  readonly fileName: string;
  readonly byteLength: number;
  readonly sha256: Sha256Hex;
}

export type FlightSymptomId =
  | 'propwash'
  | 'high-frequency-oscillation'
  | 'low-frequency-wobble'
  | 'hot-motors'
  | 'weak-punch'
  | 'yaw-twitch'
  | 'throttle-nonlinearity'
  | 'desync-or-dropout'
  | 'other';

export type SymptomSeverity = 'mild' | 'moderate' | 'severe';

export interface SymptomAnswer {
  readonly id: FlightSymptomId;
  readonly severity: SymptomSeverity;
  readonly notes: string | null;
}

export type FlightGoal = 'racing-precision' | 'freestyle-flow' | 'indoor-control' | 'other';

/** Structured symptom questionnaire. Exactly one answer per selected symptom id. */
export interface FlightSymptomQuestionnaire {
  readonly schemaVersion: 1;
  readonly answers: readonly SymptomAnswer[]; // ids unique; empty is a valid "no symptoms" answer
  readonly goals: readonly FlightGoal[]; // unique
  readonly otherNotes: string | null;
}

/** JSON-safe columns for a raw stick capture (pre-rates, pre-throttle-curve). */
export interface CapturedStickColumns {
  readonly timeS: readonly number[];
  readonly roll: readonly number[];
  readonly pitch: readonly number[];
  readonly yaw: readonly number[];
  readonly throttle: readonly number[];
}

/** Persisted stick capture; JSON-safe by contract (no typed arrays). */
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

export interface SessionRecordV1 {
  readonly id: string;
  readonly createdAt: IsoDateTime;
  readonly profile: CraftProfile;
  readonly mode: TuneMode;
  readonly logReference: LogReference | null;
  readonly rawCliBackup: RawCliBackup | null;
  readonly sameSession: SameSessionCheck | null;
  readonly hardwareAudit: HardwareAudit | null;
  readonly stickFirstAudit: StickFirstAudit | null;
  readonly stickCapture: StickCaptureRecord | null;
  readonly questionnaire: FlightSymptomQuestionnaire | null;
  readonly segments: readonly FlightSegment[];
  readonly metrics: PilotMetrics | null;
  readonly dspReports: readonly DspReport[];
  readonly mechanicalHealth: MechanicalHealthReport | null;
  readonly plan: ChangePlan | null;
}

export interface PilotTuneProjectV1 {
  readonly schemaVersion: 1;
  readonly appVersion: string;
  readonly exportedAt: IsoDateTime;
  readonly sessions: readonly SessionRecordV1[];
}

export type ProjectImportResult =
  | { readonly ok: true; readonly project: PilotTuneProjectV1 }
  | {
      readonly ok: false;
      readonly code: 'UNSUPPORTED_SCHEMA_VERSION' | 'INVALID_PROJECT' | 'MISSING_FIELD';
      readonly message: string;
    };
