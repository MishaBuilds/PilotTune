# Data Contracts

| Field | Value |
| --- | --- |
| Status | Normative for PR-1…PR-6; version 0.1 |
| Date | 2026-12-22 |
| Language | TypeScript, strict |
| Related | `docs/02-ARCHITECTURE.md`, `docs/04-ALGORITHMS-AND-TESTPACK.md` |

This document is the source of truth for cross-module types. Each owning package mirrors these shapes in strict TypeScript. Runtime validators must enforce every invariant marked **must**.

## 0. Conventions

- `null` means absent or not measurable. Optional fields are avoided at boundaries; use `null` so serialized JSON never drops meaning.
- All numeric values **must** be finite (`Number.isFinite`). `0` is valid. Never replace a finite zero with a default via `||`, `&&`, or truthiness checks.
- CLI values are stored as raw strings. Parsed numeric values are an additional representation, never a replacement for the raw token.
- Times named `*S` are monotonic seconds (`Float64`) from the stream origin. Raw protocol times keep their original unit and name (`timeUs`).
- Sample arrays in one stream **must** have identical length and correspond by index. `timeS` **must** be strictly increasing.
- Rates are per second. Angles are degrees. Angular rates are `deg/s`. `camera_angle` is degrees of camera uptilt.
- No `any` in contracts. Trust-boundary input is `unknown` until validated.
- `PilotTuneProjectV1` is the only persisted v0.1 format. No IndexedDB schema exists in v0.1.

```ts
export type IsoDateTime = string; // UTC ISO-8601, e.g. 2026-12-22T15:38:13.488Z
export type Sha256Hex = string; // exactly 64 lowercase hex characters
export type Axis3 = 'roll' | 'pitch' | 'yaw';
export type CraftProfile =
  | '5-inch-racing'
  | '5-inch-freestyle'
  | 'tinywhoop-1s'
  | 'unknown';
export type TuneMode = 'full-loop' | 'stick-first';
```

## 1. Firmware and version gate

The version gate runs before any CLI key mapping or log column normalization.

- `4.5.x` maps to family `'4.5'`.
- `2025.12.x` maps to family `'2025.12'`.
- `2026.12.x` and later calendar versions map to family `'2026.12+'`.
- Any other version is rejected. A missing or unparseable version is rejected.
- The raw version text is always retained, including in rejection results.

```ts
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
```

**Invariant:** No `DTermSettings`, `FeedforwardSettings`, normalized stream, or parsed log column name exists until `VersionGateResult.ok === true`. A rejected command may still carry the raw text and `rawVersion`.

## 2. CLI snapshots, versioned adapters, and hardware audit

```ts
export type CliBackupKind = 'diff-all' | 'dump' | 'unknown';

export interface RawCliLine {
  readonly lineNumber: number; // 1-based
  readonly raw: string; // exact line without trailing newline
}

export interface CraftIdentity {
  readonly craftName: string | null;
  readonly buildDate: string | null;
  readonly gitHash: string | null;
}

/**
 * Version-agnostic snapshot. It is created before the version gate and keeps
 * the raw text even when the version is unsupported.
 */
export interface RawCliSnapshot {
  readonly kind: CliBackupKind;
  readonly rawText: string; // verbatim source text, line endings preserved
  readonly sha256: Sha256Hex; // SHA-256 of UTF-8 bytes of rawText
  readonly lines: readonly RawCliLine[];
  readonly rawVersion: string | null;
  readonly identity: CraftIdentity;
  readonly boardName: string | null;
}

/**
 * A diff all snapshot after the version gate accepted its firmware.
 * Only RawCliBackup may be passed to versioned adapters or a write plan.
 */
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
```

### 2.1 Typed settings

`NumericCliSetting.value` and `EnumCliSetting.value` are parsed from `rawValue` only when the version gate passed and the key is known to the selected adapter. A missing key is `null`; it is never populated from a documented default.

```ts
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
```

**D-term alias mapping (normative):**

| Semantic field | BF 4.5 key | BF 2025.12+ / 2026.12+ key |
| --- | --- | --- |
| `baseD` | `d_min_<axis>` | `d_<axis>` |
| `peakD` | `d_<axis>` | `d_max_<axis>` |

**Zero rule:** `feedforward_transition = 0`, `feedforward_jitter_factor = 0`, and a zero D value are valid. Test presence separately from value using `Number.isFinite`.

**Partial D data:** `readD` returns `null` only when neither semantic field is present. If one key is present and the other is missing, return `DTermSettings` with the missing field set to `null`; never discard the present value or invent the missing one.

### 2.2 Hardware audit

```ts
export type MotorPolesStatus =
  | 'ok'
  | 'unexpected-for-profile'
  | 'unknown-profile'
  | 'missing';

export interface HardwareAudit {
  readonly motorPoles: NumericCliSetting | null; // CLI key: motor_poles
  readonly expectedMotorPoles: number | null; // advisory: 14 for 5-inch; 12 for tinywhoop-1s 0702/0802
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
```

`motor_poles` is critical for RPM filter checks. A mismatch is an advisory review flag, not automatic proof of a fault. `HardwareAudit` **must** be produced for both modes before filter-related rules run.

`StickFirstAudit` is required for Stick-First Mode. The version adapter resolves the exact CLI keys for each item (including all RPM-filter keys for that firmware family); generic code must not guess key names. `firmware-version` uses the gated version raw text. Missing required items keep `presence: 'missing'`, `rawSummary: null`, and a `MISSING_CLI_KEY` issue. The audit is diagnostic input: it never fills missing values with defaults.

## 3. Same-session gate

```ts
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
```

**Rules (must):**

1. Full Loop Mode requires a `RawCliBackup` (`kind: 'diff-all'`) and a gated log header.
2. Trim leading and trailing ASCII whitespace on all identity strings. Do not collapse or otherwise alter internal whitespace. Lowercase `gitHash`. Compare `craftName` and `buildDate` case-sensitively after trim.
3. The firmware families of backup and log must match. Different families produce `firmware-mismatch`.
4. Any field present on both sides with unequal values produces `mismatch`.
5. At least one identity field must be present on both sides. With zero comparable fields, status is `insufficient-identity`.
6. `verified` requires no contradictions, matching firmware families, and at least one comparable field.
7. `pairVerified === (status === 'verified')`.
8. `backupSha256` always equals `RawCliBackup.sha256`; every `ChangePlan` stores this hash.
9. Stick-First Mode has no log pair. It uses `status: 'not-applicable-stick-first'`, empty `fields`, `backupSha256` set, `backupFirmware` set, `logFirmware: null`, `pairVerified: false`. It is not a same-session verification.

## 4. Blackbox parsing and Worker boundary

```ts
export interface BlackboxLogHeader {
  readonly sessionIndex?: number; // 0-based session index in file order
  readonly version: BetaflightVersion;
  readonly rawVersion: string;
  readonly identity: CraftIdentity;
  readonly firmwareName: string | null;
  readonly boardInfo: string | null;
  readonly rawHeaders: Readonly<Record<string, string>>;
  readonly fieldNames: readonly string[]; // discovered names, not assumed
}

export interface BlackboxFrameBatch {
  readonly startIndex: number;
  readonly frameCount: number;
  readonly timeUs: Float64Array;
  /** Raw column names discovered from the gated header. Column arrays are transferable. */
  readonly columns: Readonly<Record<string, Float64Array>>;
}

export interface ParseIssue {
  readonly code:
    | 'DROPPED_FRAME'
    | 'MALFORMED_FRAME'
    | 'UNKNOWN_COLUMN'
    | 'MISSING_COLUMN'
    | 'UNSUPPORTED_FIELD_LAYOUT';
  readonly message: string;
  readonly frameIndex: number | null;
}

export interface BlackboxSessionSummary {
  readonly index: number;          // 0-based session index in file order
  readonly startIndex: number;     // global first frame index
  readonly frameCount: number;
  readonly firstTimeUs: number | null;
  readonly lastTimeUs: number | null;
  readonly sampleRateHz: number | null; // (frames - 1) / measured duration
  readonly maxThrottle: number | null;  // raw throttle or rcCommand[3]
  readonly minVbat: number | null;      // raw vbat column
  readonly maxGyro: number | null;      // max |raw gyro axis value|
}

export interface ParseSummary {
  readonly totalFrames: number;
  readonly firstTimeUs: number | null;
  readonly lastTimeUs: number | null;
  readonly issues: readonly ParseIssue[];
  /** Compact per-flight metadata; O(1) state, no second pass over the file. */
  readonly sessions: readonly BlackboxSessionSummary[];
}

export interface ParseOptions {
  readonly signal?: AbortSignal;
}

export interface BlackboxParseDiagnostic {
  readonly code:
    | 'VERSION_HEADER_MISSING'
    | 'VERSION_UNPARSEABLE'
    | 'VERSION_UNSUPPORTED'
    | 'MALFORMED_HEADER'
    | 'TRUNCATED_STREAM'
    | 'FIELD_MAPPING_UNAVAILABLE';
  readonly message: string;
  readonly rawVersion: string | null;
}

export type ParseEvent =
  | { readonly type: 'header'; readonly header: BlackboxLogHeader }
  | { readonly type: 'batch'; readonly batch: BlackboxFrameBatch }
  | { readonly type: 'summary'; readonly summary: ParseSummary }
  | { readonly type: 'error'; readonly error: BlackboxParseDiagnostic };

export interface IBlackboxParser {
  parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent>;
}
```

**Parser invariants (must):**

- A successful parse emits `header` first. A version-gate failure emits a single final `error` event and no `header`, `batch`, or `summary`; no `batch` may ever follow an `error`.
- An `error` event is terminal. It is the direct-parser error channel; the Worker maps it to an `error` response and emits no further events for that parse.
- `columns` keys are raw discovered field names after the gate. PR-1 documents the field mapping for each accepted family; the 4.5 vs 2026.x header delta is `[VERIFY] V-3`.
- `columns[name].length === frameCount` for every column. `timeUs.length === frameCount`.
- The parser never fills a missing column with zeros or synthetic values.
- Raw version and raw headers are preserved. Successful parses end with `summary`; failed parses end with `error`.
- A multi-session log emits one `header` event per session. Consumers keep headers keyed by `sessionIndex` (or `session.index`) and use the selected session's header for identity, display, and stream building.

### 4.1 Worker protocol

```ts
export type ParserWorkerRequest =
  | { readonly type: 'start'; readonly options: ParseOptions }
  | { readonly type: 'chunk'; readonly sequence: number; readonly buffer: ArrayBuffer }
  | { readonly type: 'end' }
  | { readonly type: 'cancel' };

export type ParserWorkerResponse =
  | { readonly type: 'event'; readonly event: ParseEvent }
  | { readonly type: 'ack'; readonly sequence: number }
  | { readonly type: 'error'; readonly error: BlackboxParseDiagnostic };
```

- The main thread sends each `chunk.buffer` as a transferable. After transfer the main-thread `ArrayBuffer` is detached and must not be reused.
- The Worker sends `ack` after consuming a chunk. At most two unacknowledged chunks are in flight.
- The Worker returns batch column buffers as transferables. The main thread keeps bounded summaries, not a full decoded copy.
- `cancel` aborts the current parse and releases queued buffers.

## 5. Streams and timebase

```ts
export interface StreamTimebase {
  /** Measured mean sample/poll rate over valid non-gap intervals: N_valid / Σ Δt_valid (docs/04 §2.1). */
  readonly sampleRateHz: number;
  /**
   * Measured effective update rate:
   * - RawStickStream: measured unique axis-update rate (the RX-plateau
   *   analog); sampleRateHz stays the measured browser poll rate.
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

export type RxRateReliabilityReason =
  | 'OK'
  | 'RX_RATE_AT_OR_ABOVE_LOG_RATE'
  | 'TOO_FEW_UPDATES';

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

export interface GyroStream {
  readonly kind: 'gyro';
  readonly timeS: Float64Array;
  /**
   * Filtered gyro, body frame, deg/s. Layout: interleaved roll, pitch, yaw
   * samples, so length === 3 * timeS.length and sample i is at indices
   * 3*i, 3*i+1, 3*i+2. The same layout applies to unfilteredGyroDps.
   */
  readonly gyroDps: Float32Array;
  readonly unfilteredGyroDps: Float32Array | null; // if available in the log
  readonly frame: 'body';
  /** Positive full-scale gyro rate; null when the gated header/adapter cannot supply it (V-8). */
  readonly fullScaleDps: number | null;
  readonly scaleSource: ScaleSource;
  readonly timebase: StreamTimebase;
}

/**
 * Built only when motor outputs can be normalized to 0..1 from a verified
 * gated-header or adapter mapping (V-8). Otherwise no MotorStream exists and
 * motor checks report insufficient-data.
 */
export interface MotorStream {
  readonly kind: 'motor';
  readonly timeS: Float64Array;
  readonly motors: readonly Float32Array[]; // each 0..1 normalized output
  readonly scaleSource: Exclude<ScaleSource, 'unavailable'>;
  readonly timebase: StreamTimebase;
}

export interface QuadStickFrame {
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
  readonly throttle: number;
}
```

**Stream separation (must):**

- `RawStickStream` is pre-rates and pre-throttle-curve. It is the only input for Stick-First pilot metrics.
- `BlackboxRcCommandStream` axes 0–2 are pre-rates / pre-mixer. Throttle (`rcCommand[3]`) is post-throttle-curve.
- `SetpointStream` is post-rates and post-RC-smoothing, in `deg/s` body frame. It is the only pilot-rate input for Step Response and `Roll+Yaw`.
- `GyroStream` is the response signal. Never substitute gyro for setpoint or `rcCommand` for setpoint.
- A Blackbox stream **must** be built only after the version gate. Missing fields result in a typed diagnostic, not zeros.
- `RawStickStream.timebase.sampleRateHz` is the measured browser poll rate. `effectiveRxRateHz` is the measured unique axis-update rate for live capture (the RX-plateau analog); a producer without separate update evidence may set it equal to the measured sample rate. Neither is an assumed hardware rate. `BlackboxRcCommandStream.timebase.effectiveRxRateHz` equals `rx.effectiveRxRateHz`.
- `RcCommandScale`, gyro full scale, and motor normalization are raw-to-standard conversions. Their exact source/values are `[VERIFY] V-8`. A scale with `verified !== true`, `fullScaleDps === null`, or `scaleSource === 'unavailable'` is treated as unavailable, never as a guessed default.
- No stream mixes frames from different timebases without resampling and recording the resample step. `FftReport` and `StepResponseReport` carry a `ResampleInfo` record.

## 6. Maneuver segments

```ts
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
```

**Segmentation invariants (must):**

- `startS < endS`, both finite and inside the timeline.
- Only segments with `confirmedByPilot === true` may feed DSP reports, metrics, or tuning rules.
- An unconfirmed heuristic proposal always has `suggestedByHeuristic: true` and `confirmedByPilot: false`.
- If the pilot accepts a heuristic label unchanged, the segment keeps `suggestedByHeuristic: true` and becomes confirmed. If the pilot edits the label or boundaries, `suggestedByHeuristic` becomes `false`, `heuristicConfidence: null`, and `confirmedByPilot: true`.
- Heuristic processing never overwrites a confirmed segment.

## 7. Pilot metrics

```ts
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
  readonly timeShare: readonly number[]; // 20 values, sum ≈ 1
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
```

**Degradation rules (must):**

- `effectiveRxRateHz < 100` (or missing) disables tremor: `{ valuePct: null, quality: { status: 'disabled', reasons: ['LOW_EFFECTIVE_RX_RATE'] } }` (or `EFFECTIVE_RX_RATE_UNKNOWN`).
- `effectiveRxRateHz < 100` keeps the CMV value when computable, but sets `quality.status = 'degraded'` with `LOW_EFFECTIVE_RX_RATE`.
- At `>= 100 Hz`, tremor may be computed; insufficient piloting duration returns a disabled status with `INSUFFICIENT_ACTIVE_SAMPLES`.
- `cameraRollYaw` is `null` only when no `SetpointStream` exists (for example, Stick-First Mode). When a `SetpointStream` exists, always emit a `CameraRollYawMetric`: a missing/invalid angle keeps `cameraAngleDeg: null`, `angleSource: null`, values `null`, and `quality.status = 'disabled'` with `MISSING_CAMERA_ANGLE` or `INVALID_CAMERA_ANGLE`. `camera_angle = 0` is valid with `cli-backup` or `user` provenance and is never replaced by a missing value.
- A `BlackboxRcCommandStream` with `scale === null` or `scale.verified !== true` cannot produce stick-normalized metrics or a throttle curve. Those metrics return `valuePct` / `valueStickPerS` / values as `null` with `quality.status = 'disabled'` and `INPUT_SCALE_UNAVAILABLE`. Raw values and RX detection remain available.
- DSP quality uses the same `MetricQuality`/`MetricReason` shape: `SAMPLE_RATE_TOO_LOW`, `INSUFFICIENT_ACTIVE_SAMPLES`, `NO_CONFIRMED_SEGMENTS`, `INPUT_SCALE_UNAVAILABLE`, `GYRO_CLIPPING`, `COHERENCE_BELOW_THRESHOLD`, `THROTTLE_UNAVAILABLE`, and `INPUT_STREAM_UNAVAILABLE` map to the algorithm conditions in `docs/04-ALGORITHMS-AND-TESTPACK.md` §5–6.
- Formula definitions live in `docs/04-ALGORITHMS-AND-TESTPACK.md`. Raw-to-standard scale sources are `[VERIFY] V-8`; `Roll+Yaw` remains `[VERIFY] V-7`.

## 8. DSP reports

```ts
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
  readonly sourceRateHz: number | null; // measured native rate before resampling; null if unknown
  readonly targetRateHz: number; // uniform processing rate, never above floor(sourceRateHz)
  readonly method: 'none' | 'linear' | 'lowpass-linear';
}

export interface FftReport {
  readonly source: 'filtered-gyro' | 'unfiltered-gyro';
  readonly sampleRateHz: number; // uniform processing rate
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
  readonly sampleRateHz: number; // uniform processing rate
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
  /** Group-level quality; carries reasons for null sub-reports such as INPUT_STREAM_UNAVAILABLE. */
  readonly quality: MetricQuality;
  readonly fftFiltered: FftReport | null;
  readonly fftUnfiltered: FftReport | null;
  readonly stepResponse: StepResponseReport | null;
}
```

**Grouping (must):**

- `Hover`, `Punch-outs`, and `Split-S` are separate groups. A report for one group never includes windows from another group.
- If no confirmed segments exist for a group, the group's report is `null` or has `quality.status = 'disabled'` with `NO_CONFIRMED_SEGMENTS`; it is never silently computed from whole-flight data under a maneuver label.
- `all` is optional and clearly separate from maneuver-group reports.
- DSP results carry `sampleRateHz`, `ResampleInfo`, and quality; a low-rate, clipped, low-coherence, or missing-throttle condition degrades or disables the result with the matching `MetricReason`. Step Response `quality` applies to the report; each `StepResponseAxis` also carries its own `quality` (for example, `COHERENCE_BELOW_THRESHOLD` on one axis).
- `DspReport.quality` is the group-level aggregate. If FFT or Step Response is `null` because its input stream is missing, `DspReport.quality` includes `INPUT_STREAM_UNAVAILABLE` (`disabled` when no DSP result exists in the group, otherwise `degraded`). A missing/unverified gyro full scale leaves FFT present but adds `INPUT_SCALE_UNAVAILABLE` to that FFT report's quality.

## 9. Mechanical health and hardware checks

```ts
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
```

**Invariants (must):**

- `aggressiveTuningAllowed === (scope === 'full-loop' && status === 'pass')`.
- `scope === 'stick-first'` reports only backup-derived checks, always has `status: 'insufficient-data'` (no flight-dynamics evidence), and never allows aggressive tuning.
- Full Loop aggregation: any `fail` check -> overall `fail`; else any `insufficient-data` -> `insufficient-data`; else any `caution` -> `caution`; else `pass`. Stick-First overall status is always `insufficient-data` regardless of individual backup-derived checks.
- `MOTOR_POLES` is evaluated from `HardwareAudit`. Any non-`pass` status blocks all aggressive rules, including RPM-filter rules; an RPM-filter rule additionally requires `motorPolesStatus === 'ok'`.
- The Mechanical Health Check runs before aggressive tuning rules are evaluated.

## 10. Tuner output

```ts
export type RiskLevel = 'low' | 'medium' | 'high';

export type ReasonCode =
  | 'BACKUP_MISSING'
  | 'FF_TRANSITION_RESET_FOR_JITTER'
  | 'D_BASE_PEAK_RENAME'
  | 'MECHANICAL_HEALTH_BLOCK'
  | 'SAME_SESSION_MISMATCH'
  | 'SAME_SESSION_INSUFFICIENT_IDENTITY'
  | 'MISSING_CLI_VALUE'
  | 'STEP_LIMIT_CLAMPED'
  | 'D_GAIN_STEP_CLAMPED'
  | 'FILTER_STEP_CLAMPED'
  | 'FEEDFORWARD_STEP_CLAMPED'
  | 'PI_STEP_CLAMPED'
  | 'LOW_EFFECTIVE_RX_RATE'
  | 'MOTOR_POLES_REVIEW'
  | 'RPM_FILTER_MOTOR_POLES'
  | 'CONFLICT_NO_CHANGE'
  | 'PROFILE_WEIGHT_DECISION'
  | 'NO_CONFIRMED_SEGMENTS';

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
```

**Plan invariants (must):**

1. `deltas` keys are unique. `cliBlock` and `rollbackCliBlock` are generated from `deltas`, in the same order.
2. `oldValue`, `newValue`, and `requestedValue` are raw CLI tokens, never pre-formatted numbers that lose zero or enum text.
3. If `writeRecommendationsAllowed === false`, then `deltas`, `cliBlock`, and `rollbackCliBlock` are empty and `blockers` is non-empty.
4. `writeRecommendationsAllowed` is true only when `blockers` is empty, a valid `backupSha256` exists, and:
   - Full Loop: `sameSession.status === 'verified'`; `stickFirstAudit === null`.
   - Stick-First: `sameSession.status === 'not-applicable-stick-first'`; `stickFirstAudit` covers all `StickFirstAuditItemId` items. Stick-First never emits aggressive rules regardless of health.
5. `diagnostics` is non-blocking and never empties deltas or CLI blocks. A skipped rule due to `MISSING_CLI_VALUE`, a tie resolved as `CONFLICT_NO_CHANGE`, or a suppressed aggressive rule records a diagnostic. A plan may be allowed with zero deltas and zero CLI blocks; it still reports its diagnostics.
6. `confidence` and `riskLevel` are present for every delta. `STEP_LIMIT_CLAMPED` (or the specific clamp code) is included when a rule request was reduced.
7. `clamped === true` requires `requestedValue !== null` and `requestedValue !== newValue`.
8. `feedforward_transition` conflict rule: when `feedforward_jitter_factor` is finite and `> 0`, a delta targeting `feedforward_transition` with a non-zero old value must set it to `"0"` with `FF_TRANSITION_RESET_FOR_JITTER`. If the factor is `0` or missing, no such forced reset.
9. The CLI block is plain text for clipboard copy. It is never executed automatically.

## 11. Project export / import

```ts
export interface LogReference {
  readonly fileName: string;
  readonly byteLength: number;
  readonly sha256: Sha256Hex;
}

// ---------- Stick-First inputs (JSON-safe persistence shapes) ----------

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
```

- Export does not embed raw `.bbl` / `.bfl` bytes. `LogReference` lets the UI ask for the same file again and verify its SHA-256.
- `RawCliBackup` is embedded so the report and backup hash remain reproducible.
- `StickCaptureRecord` and `FlightSymptomQuestionnaire` are embedded as JSON-safe data so Stick-First inputs round-trip. A Stick-First session that has a `plan` must have non-null `stickFirstAudit`, `stickCapture`, and `questionnaire`; validation rejects the combination otherwise. Stick-First capture is independent of `.bbl` data and never pretends to be a log.
- Import validates the entire object before replacing current state. No partial import.
- Unsupported or missing `schemaVersion` is rejected.

## 12. Runtime validation checklist

Every trust boundary must validate:

- [ ] `schemaVersion`, enum values, required fields, and finite numbers.
- [ ] Zero values survive validation; no falsy default fills.
- [ ] `timeS` is monotonic and all sample arrays share one length.
- [ ] No NaN/Infinity in `confidence`, `sampleRateHz`, `effectiveRxRateHz`, angles, or gains.
- [ ] `cameraAngleDeg` is finite and in `[0, 90]`; `0` is valid; missing angle is `null`, never `0`.
- [ ] `suggestedByHeuristic` and `confirmedByPilot` invariant from section 6.
- [ ] Every `ChangePlan` without `writeRecommendationsAllowed` has empty deltas and CLI blocks and non-empty `blockers`; `diagnostics` may be present in either case.
- [ ] `backupSha256` matches `rawCliBackup.sha256` when a backup exists.
- [ ] Stick-First plan/session has `stickFirstAudit`, `stickCapture`, and `questionnaire` non-null; audit items contain exactly one entry per `StickFirstAuditItemId`; capture columns all have length `sampleCount` and finite values; questionnaire symptom IDs and goals are unique.
- [ ] `MechanicalHealthReport.aggressiveTuningAllowed` equals `(scope === 'full-loop' && status === 'pass')`; Stick-First reports always have `scope: 'stick-first'` and `status: 'insufficient-data'`.
- [ ] Unverified scales (`RcCommandScale.verified !== true`, `GyroStream.scaleSource === 'unavailable'`, or absent `MotorStream`) are never used as numeric inputs.
