/**
 * Project JSON export/import validation (docs/03-DATA-CONTRACTS.md sections
 * 11-12). The whole object is validated before it is accepted; there is no
 * partial import. Zero values survive validation; missing stays null; no
 * falsy default fills. Stick-First sessions with a plan require non-null
 * stickFirstAudit, stickCapture, and questionnaire.
 *
 * shortcut: dspReports sample arrays (Float64Array in memory, plain arrays
 * after JSON) are checked for shape and matching lengths but not for
 * value-level DSP correctness; v0.2 should define a JSON-safe spectrum
 * summary if full DSP round-trip is needed.
 */
import { checkChangePlanInvariants } from './plan.js';
import { STICK_FIRST_ITEM_ORDER } from './stick-first-audit.js';
import type {
  BetaflightFamily,
  ChangePlan,
  CraftProfile,
  FlightSymptomId,
  FlightGoal,
  ManeuverKind,
  PilotTuneProjectV1,
  ProjectImportResult,
  SessionRecordV1,
  StickFirstAuditItemId,
  SymptomSeverity,
  TuneMode,
} from './types.js';

const SHA256_RE = /^[0-9a-f]{64}$/;

const PROFILES: readonly CraftProfile[] = [
  '5-inch-racing',
  '5-inch-freestyle',
  'tinywhoop-1s',
  'unknown',
];
const MODES: readonly TuneMode[] = ['full-loop', 'stick-first'];
const FAMILIES: readonly BetaflightFamily[] = ['4.5', '2025.12', '2026.12+'];
const MANEUVERS: readonly ManeuverKind[] = [
  'hover',
  'slow-throttle-sweeps',
  'snap-rolls',
  'snap-flips',
  'yaw-spins',
  'punch-outs',
  'split-s',
  'land',
];
const SYMPTOM_IDS: readonly FlightSymptomId[] = [
  'propwash',
  'high-frequency-oscillation',
  'low-frequency-wobble',
  'hot-motors',
  'weak-punch',
  'yaw-twitch',
  'throttle-nonlinearity',
  'desync-or-dropout',
  'other',
];
const SYMPTOM_SEVERITIES: readonly SymptomSeverity[] = ['mild', 'moderate', 'severe'];
const GOALS: readonly FlightGoal[] = ['racing-precision', 'freestyle-flow', 'indoor-control', 'other'];
const DSP_GROUPS: readonly (string)[] = ['all', ...MANEUVERS];

class Validation {
  constructor(
    readonly code: 'UNSUPPORTED_SCHEMA_VERSION' | 'INVALID_PROJECT' | 'MISSING_FIELD',
    readonly message: string,
  ) {}
}

function fail(error: Validation): never {
  throw error;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Required property: absent or null is MISSING_FIELD. */
function requireField(container: Record<string, unknown>, key: string, path: string): unknown {
  const value = container[key];
  if (value === undefined || value === null) {
    fail(new Validation('MISSING_FIELD', `${path}.${key} is required`));
  }
  return value;
}

/** Nullable property: the key must exist, its value may be null. */
function requireKey(container: Record<string, unknown>, key: string, path: string): unknown {
  if (!(key in container)) {
    fail(new Validation('MISSING_FIELD', `${path}.${key} is required (may be null)`));
  }
  return container[key];
}

function asString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    fail(new Validation('INVALID_PROJECT', `${path} must be a string`));
  }
  return value;
}

function asFinite(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(new Validation('INVALID_PROJECT', `${path} must be a finite number`));
  }
  return value;
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    fail(new Validation('INVALID_PROJECT', `${path} must be a boolean`));
  }
  return value;
}

function asArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    fail(new Validation('INVALID_PROJECT', `${path} must be an array`));
  }
  return value;
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) {
    fail(new Validation('INVALID_PROJECT', `${path} must be an object`));
  }
  return value;
}

function asEnum<T extends string>(value: unknown, options: readonly T[], path: string): T {
  if (typeof value !== 'string' || !options.includes(value as T)) {
    fail(new Validation('INVALID_PROJECT', `${path} must be one of ${options.join(', ')}`));
  }
  return value as T;
}

function asSha256(value: unknown, path: string): string {
  const token = asString(value, path);
  if (!SHA256_RE.test(token)) {
    fail(new Validation('INVALID_PROJECT', `${path} must be 64 lowercase hex characters`));
  }
  return token;
}

/** Finite number or null; `0` is valid and survives. */
function asFiniteOrNull(value: unknown, path: string): number | null {
  if (value === null) return null;
  return asFinite(value, path);
}

function asStringOrNull(value: unknown, path: string): string | null {
  if (value === null) return null;
  return asString(value, path);
}

/** Typed-array-like sample column: Float64Array in memory, array in JSON. */
function asSampleArrayLike(value: unknown, path: string): readonly number[] | Float64Array {
  if (value instanceof Float64Array) return value;
  const array = asArray(value, path);
  for (const sample of array) asFinite(sample, `${path}[]`);
  return array as readonly number[];
}

function validateQuality(value: unknown, path: string): void {
  const quality = asObject(value, path);
  requireField(quality, 'status', path);
  asEnum(requireField(quality, 'status', path), ['ok', 'degraded', 'disabled'], `${path}.status`);
  const reasons = asArray(requireField(quality, 'reasons', path), `${path}.reasons`);
  for (const reason of reasons) asString(reason, `${path}.reasons[]`);
}

function validateVersion(value: unknown, path: string): void {
  const version = asObject(value, path);
  asEnum(requireField(version, 'family', path), FAMILIES, `${path}.family`);
  asString(requireField(version, 'raw', path), `${path}.raw`);
  asFinite(requireField(version, 'major', path), `${path}.major`);
  asFinite(requireField(version, 'minor', path), `${path}.minor`);
  const patch = requireKey(version, 'patch', path);
  if (patch !== null) asFinite(patch, `${path}.patch`);
}

function validateIdentity(value: unknown, path: string): void {
  const identity = asObject(value, path);
  asStringOrNull(requireKey(identity, 'craftName', path), `${path}.craftName`);
  asStringOrNull(requireKey(identity, 'buildDate', path), `${path}.buildDate`);
  asStringOrNull(requireKey(identity, 'gitHash', path), `${path}.gitHash`);
}

function validateRawCliBackup(value: unknown, path: string): void {
  const backup = asObject(value, path);
  const kind = asString(requireField(backup, 'kind', path), `${path}.kind`);
  if (kind !== 'diff-all') {
    fail(new Validation('INVALID_PROJECT', `${path}.kind must be 'diff-all'`));
  }
  asString(requireField(backup, 'rawText', path), `${path}.rawText`);
  asSha256(requireField(backup, 'sha256', path), `${path}.sha256`);
  const lines = asArray(requireField(backup, 'lines', path), `${path}.lines`);
  for (const line of lines) {
    const lineObject = asObject(line, `${path}.lines[]`);
    const lineNumber = asFinite(requireField(lineObject, 'lineNumber', path), `${path}.lines[].lineNumber`);
    if (!Number.isInteger(lineNumber) || lineNumber < 1) {
      fail(new Validation('INVALID_PROJECT', `${path}.lines[].lineNumber must be a positive integer`));
    }
    asString(requireField(lineObject, 'raw', path), `${path}.lines[].raw`);
  }
  asStringOrNull(requireKey(backup, 'rawVersion', path), `${path}.rawVersion`);
  validateIdentity(requireField(backup, 'identity', path), `${path}.identity`);
  asStringOrNull(requireKey(backup, 'boardName', path), `${path}.boardName`);
  validateVersion(requireField(backup, 'version', path), `${path}.version`);
}

function validateCliValueShape(value: unknown, path: string): void {
  const cliValue = asObject(value, path);
  const kind = asEnum(requireField(cliValue, 'kind', path), ['number', 'enum', 'boolean', 'string'], `${path}.kind`);
  asString(requireField(cliValue, 'raw', path), `${path}.raw`);
  if (kind === 'number') {
    asFinite(requireField(cliValue, 'value', path), `${path}.value`);
  } else if (kind === 'boolean') {
    asBoolean(requireField(cliValue, 'value', path), `${path}.value`);
  } else {
    asString(requireField(cliValue, 'value', path), `${path}.value`);
  }
}

function validateCliIssue(value: unknown, path: string): void {
  const issue = asObject(value, path);
  asEnum(
    requireField(issue, 'code', path),
    ['MISSING_CLI_KEY', 'NON_NUMERIC_CLI_VALUE', 'OUT_OF_RANGE_CLI_VALUE', 'UNSUPPORTED_ENUM_OPTION'],
    `${path}.code`,
  );
  asStringOrNull(requireKey(issue, 'key', path), `${path}.key`);
  asStringOrNull(requireKey(issue, 'rawValue', path), `${path}.rawValue`);
  asString(requireField(issue, 'message', path), `${path}.message`);
}

function validateHardwareAudit(value: unknown, path: string): void {
  const audit = asObject(value, path);
  const motorPoles = requireKey(audit, 'motorPoles', path);
  if (motorPoles !== null) {
    const setting = asObject(motorPoles, `${path}.motorPoles`);
    asString(requireField(setting, 'key', path), `${path}.motorPoles.key`);
    asString(requireField(setting, 'rawValue', path), `${path}.motorPoles.rawValue`);
    asFinite(requireField(setting, 'value', path), `${path}.motorPoles.value`);
    asFinite(requireField(setting, 'lineNumber', path), `${path}.motorPoles.lineNumber`);
  }
  asFiniteOrNull(requireKey(audit, 'expectedMotorPoles', path), `${path}.expectedMotorPoles`);
  asEnum(
    requireField(audit, 'motorPolesStatus', path),
    ['ok', 'unexpected-for-profile', 'unknown-profile', 'missing'],
    `${path}.motorPolesStatus`,
  );
  for (const issue of asArray(requireField(audit, 'issues', path), `${path}.issues`)) {
    validateCliIssue(issue, `${path}.issues[]`);
  }
}

function validateStickFirstAudit(value: unknown, path: string): void {
  const audit = asObject(value, path);
  if (asString(requireField(audit, 'mode', path), `${path}.mode`) !== 'stick-first') {
    fail(new Validation('INVALID_PROJECT', `${path}.mode must be 'stick-first'`));
  }
  validateVersion(requireField(audit, 'version', path), `${path}.version`);
  const items = asArray(requireField(audit, 'items', path), `${path}.items`);
  const seen = new Set<StickFirstAuditItemId>();
  for (const item of items) {
    const itemObject = asObject(item, `${path}.items[]`);
    const id = asEnum(
      requireField(itemObject, 'id', path),
      STICK_FIRST_ITEM_ORDER as readonly StickFirstAuditItemId[],
      `${path}.items[].id`,
    );
    if (seen.has(id)) {
      fail(new Validation('INVALID_PROJECT', `${path}.items has a duplicate id ${id}`));
    }
    seen.add(id);
    for (const key of asArray(requireField(itemObject, 'cliKeys', path), `${path}.items[].cliKeys`)) {
      asString(key, `${path}.items[].cliKeys[]`);
    }
    for (const setting of asArray(requireField(itemObject, 'values', path), `${path}.items[].values`)) {
      const settingObject = asObject(setting, `${path}.items[].values[]`);
      asString(requireField(settingObject, 'key', path), `${path}.items[].values[].key`);
      asString(requireField(settingObject, 'rawValue', path), `${path}.items[].values[].rawValue`);
      validateCliValueShape(requireField(settingObject, 'value', path), `${path}.items[].values[].value`);
      asFinite(requireField(settingObject, 'lineNumber', path), `${path}.items[].values[].lineNumber`);
      asString(requireField(settingObject, 'rawLine', path), `${path}.items[].values[].rawLine`);
    }
    asStringOrNull(requireKey(itemObject, 'rawSummary', path), `${path}.items[].rawSummary`);
    asEnum(requireField(itemObject, 'presence', path), ['present', 'missing'], `${path}.items[].presence`);
    for (const issue of asArray(requireField(itemObject, 'issues', path), `${path}.items[].issues`)) {
      validateCliIssue(issue, `${path}.items[].issues[]`);
    }
  }
  for (const id of STICK_FIRST_ITEM_ORDER) {
    if (!seen.has(id)) {
      fail(new Validation('INVALID_PROJECT', `${path}.items is missing item ${id}`));
    }
  }
}

function validateSameSession(value: unknown, path: string): void {
  const check = asObject(value, path);
  const status = asEnum(
    requireField(check, 'status', path),
    ['verified', 'mismatch', 'insufficient-identity', 'firmware-mismatch', 'missing-backup', 'not-applicable-stick-first'],
    `${path}.status`,
  );
  asSha256OrNull(requireKey(check, 'backupSha256', path), `${path}.backupSha256`);
  asFamilyOrNull(requireKey(check, 'backupFirmware', path), `${path}.backupFirmware`);
  asFamilyOrNull(requireKey(check, 'logFirmware', path), `${path}.logFirmware`);
  const fields = asArray(requireField(check, 'fields', path), `${path}.fields`);
  for (const field of fields) {
    const fieldObject = asObject(field, `${path}.fields[]`);
    asEnum(requireField(fieldObject, 'field', path), ['craftName', 'buildDate', 'gitHash'], `${path}.fields[].field`);
    asStringOrNull(requireKey(fieldObject, 'backupValue', path), `${path}.fields[].backupValue`);
    asStringOrNull(requireKey(fieldObject, 'logValue', path), `${path}.fields[].logValue`);
    const match = requireKey(fieldObject, 'match', path);
    if (match !== null) asBoolean(match, `${path}.fields[].match`);
  }
  const pairVerified = asBoolean(requireField(check, 'pairVerified', path), `${path}.pairVerified`);
  if (pairVerified !== (status === 'verified')) {
    fail(new Validation('INVALID_PROJECT', `${path}.pairVerified must equal (status === 'verified')`));
  }
}

function asSha256OrNull(value: unknown, path: string): string | null {
  if (value === null) return null;
  return asSha256(value, path);
}

function asFamilyOrNull(value: unknown, path: string): BetaflightFamily | null {
  if (value === null) return null;
  return asEnum(value, FAMILIES, path);
}

function validateTimebase(value: unknown, path: string): void {
  const timebase = asObject(value, path);
  asFinite(requireField(timebase, 'sampleRateHz', path), `${path}.sampleRateHz`);
  asFiniteOrNull(requireKey(timebase, 'effectiveRxRateHz', path), `${path}.effectiveRxRateHz`);
}

function validateSegments(value: unknown, path: string): void {
  for (const segment of asArray(value, path)) {
    const segmentObject = asObject(segment, `${path}[]`);
    asString(requireField(segmentObject, 'id', path), `${path}[].id`);
    asEnum(requireField(segmentObject, 'kind', path), MANEUVERS, `${path}[].kind`);
    const startS = asFinite(requireField(segmentObject, 'startS', path), `${path}[].startS`);
    const endS = asFinite(requireField(segmentObject, 'endS', path), `${path}[].endS`);
    if (startS >= endS) {
      fail(new Validation('INVALID_PROJECT', `${path}[].startS must be less than endS`));
    }
    const suggested = asBoolean(requireField(segmentObject, 'suggestedByHeuristic', path), `${path}[].suggestedByHeuristic`);
    const confirmed = asBoolean(requireField(segmentObject, 'confirmedByPilot', path), `${path}[].confirmedByPilot`);
    const heuristicConfidence = requireKey(segmentObject, 'heuristicConfidence', path);
    if (!suggested && !confirmed) {
      // docs/03 section 6: an unconfirmed segment is always a heuristic
      // suggestion; a manual unconfirmed segment does not exist in the model.
      fail(new Validation('INVALID_PROJECT', `${path}[]: unconfirmed segments must be heuristic suggestions`));
    }
    if (suggested) {
      if (heuristicConfidence === null || !Number.isFinite(heuristicConfidence) || (heuristicConfidence as number) < 0 || (heuristicConfidence as number) > 1) {
        fail(new Validation('INVALID_PROJECT', `${path}[].heuristicConfidence must be finite in [0, 1] for suggestions`));
      }
    } else if (heuristicConfidence !== null) {
      fail(new Validation('INVALID_PROJECT', `${path}[].heuristicConfidence must be null for manual labels`));
    }
  }
}

function validateMetrics(value: unknown, path: string): void {
  const metrics = asObject(value, path);
  asEnum(requireField(metrics, 'inputSource', path), ['raw-stick', 'blackbox-rc-command'], `${path}.inputSource`);
  validateTimebase(requireField(metrics, 'timebase', path), `${path}.timebase`);
  for (const key of ['cpr', 'cmv', 'mdi', 'tremor'] as const) {
    const metric = asObject(requireField(metrics, key, path), `${path}.${key}`);
    asFiniteOrNull(requireKey(metric, key === 'cmv' ? 'valueStickPerS' : 'valuePct', path), `${path}.${key}.value`);
    validateQuality(requireField(metric, 'quality', path), `${path}.${key}.quality`);
  }
  const mdi = asObject(requireField(metrics, 'mdi', path), `${path}.mdi`);
  const mdiValue = requireKey(mdi, 'valuePct', path);
  if (mdiValue !== null) {
    const value = asFinite(mdiValue, `${path}.mdi.valuePct`);
    if (value < 0 || value > 100) {
      fail(new Validation('INVALID_PROJECT', `${path}.mdi.valuePct must be in [0, 100]`));
    }
  }
  const curve = asObject(requireField(metrics, 'throttleCurve', path), `${path}.throttleCurve`);
  asEnum(requireField(curve, 'phase', path), ['pre-throttle-curve', 'post-throttle-curve'], `${path}.throttleCurve.phase`);
  const binEdges = asArray(requireField(curve, 'binEdges', path), `${path}.throttleCurve.binEdges`);
  if (binEdges.length !== 21) {
    fail(new Validation('INVALID_PROJECT', `${path}.throttleCurve.binEdges must have 21 edges`));
  }
  const timeShare = asArray(requireField(curve, 'timeShare', path), `${path}.throttleCurve.timeShare`);
  if (timeShare.length !== 20) {
    fail(new Validation('INVALID_PROJECT', `${path}.throttleCurve.timeShare must have 20 bins`));
  }
  let shareSum = 0;
  for (const share of timeShare) {
    const value = asFinite(share, `${path}.throttleCurve.timeShare[]`);
    if (value < 0) {
      fail(new Validation('INVALID_PROJECT', `${path}.throttleCurve.timeShare[] must be >= 0`));
    }
    shareSum += value;
  }
  if (Math.abs(shareSum - 1) > 1e-6) {
    fail(new Validation('INVALID_PROJECT', `${path}.throttleCurve.timeShare must sum to 1 within tolerance`));
  }
  for (const key of ['p10', 'p50', 'p90'] as const) {
    const percentile = requireKey(curve, key, path);
    if (percentile !== null) {
      const value = asFinite(percentile, `${path}.throttleCurve.${key}`);
      if (value < 0 || value > 1) {
        fail(new Validation('INVALID_PROJECT', `${path}.throttleCurve.${key} must be in [0, 1]`));
      }
    }
  }
  validateQuality(requireField(curve, 'quality', path), `${path}.throttleCurve.quality`);
  const camera = requireKey(metrics, 'cameraRollYaw', path);
  if (camera !== null) {
    const cameraObject = asObject(camera, `${path}.cameraRollYaw`);
    const angle = requireKey(cameraObject, 'cameraAngleDeg', path);
    if (angle !== null) {
      const angleValue = asFinite(angle, `${path}.cameraRollYaw.cameraAngleDeg`);
      // Zero is valid; out-of-range or non-finite is invalid.
      if (angleValue < 0 || angleValue > 90) {
        fail(new Validation('INVALID_PROJECT', `${path}.cameraRollYaw.cameraAngleDeg must be in [0, 90]`));
      }
    }
    asEnumOrNull(requireKey(cameraObject, 'angleSource', path), ['cli-backup', 'user'], `${path}.cameraRollYaw.angleSource`);
    asFiniteOrNull(requireKey(cameraObject, 'rollCamAbsP95Dps', path), `${path}.cameraRollYaw.rollCamAbsP95Dps`);
    asFiniteOrNull(requireKey(cameraObject, 'yawCamAbsP95Dps', path), `${path}.cameraRollYaw.yawCamAbsP95Dps`);
    validateQuality(requireField(cameraObject, 'quality', path), `${path}.cameraRollYaw.quality`);
  }
}

function asEnumOrNull<T extends string>(value: unknown, options: readonly T[], path: string): T | null {
  if (value === null) return null;
  return asEnum(value, options, path);
}

function validateAxisSpectrum(value: unknown, path: string): void {
  const spectrum = asObject(value, path);
  asEnum(requireField(spectrum, 'axis', path), ['roll', 'pitch', 'yaw'], `${path}.axis`);
  const frequencies = asSampleArrayLike(requireField(spectrum, 'frequenciesHz', path), `${path}.frequenciesHz`);
  const psd = asSampleArrayLike(requireField(spectrum, 'psd', path), `${path}.psd`);
  if (frequencies.length !== psd.length) {
    fail(new Validation('INVALID_PROJECT', `${path}: frequenciesHz and psd lengths differ`));
  }
  for (const peak of asArray(requireField(spectrum, 'peaks', path), `${path}.peaks`)) {
    const peakObject = asObject(peak, `${path}.peaks[]`);
    asFinite(requireField(peakObject, 'frequencyHz', path), `${path}.peaks[].frequencyHz`);
    asFinite(requireField(peakObject, 'psd', path), `${path}.peaks[].psd`);
    asFinite(requireField(peakObject, 'prominenceDb', path), `${path}.peaks[].prominenceDb`);
  }
  asFiniteOrNull(requireKey(spectrum, 'bandRmsDps', path), `${path}.bandRmsDps`);
}

function validateFftReport(value: unknown, path: string): void {
  const report = asObject(value, path);
  asEnum(requireField(report, 'source', path), ['filtered-gyro', 'unfiltered-gyro'], `${path}.source`);
  const sampleRate = asFinite(requireField(report, 'sampleRateHz', path), `${path}.sampleRateHz`);
  if (sampleRate <= 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.sampleRateHz must be > 0`));
  }
  const segmentSamples = asFinite(requireField(report, 'segmentSamples', path), `${path}.segmentSamples`);
  if (!Number.isInteger(segmentSamples) || segmentSamples < 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.segmentSamples must be a non-negative integer`));
  }
  validateResample(requireField(report, 'resample', path), `${path}.resample`);
  const axes = asObject(requireField(report, 'axes', path), `${path}.axes`);
  for (const axis of ['roll', 'pitch', 'yaw'] as const) {
    const axisValue = requireKey(axes, axis, path);
    if (axisValue !== null) validateAxisSpectrum(axisValue, `${path}.axes.${axis}`);
  }
  validateQuality(requireField(report, 'quality', path), `${path}.quality`);
}

function validateResample(value: unknown, path: string): void {
  const resample = asObject(value, path);
  asFiniteOrNull(requireKey(resample, 'sourceRateHz', path), `${path}.sourceRateHz`);
  const target = asFinite(requireField(resample, 'targetRateHz', path), `${path}.targetRateHz`);
  if (target <= 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.targetRateHz must be > 0`));
  }
  asEnum(requireField(resample, 'method', path), ['none', 'linear', 'lowpass-linear'], `${path}.method`);
}

function validateStepResponse(value: unknown, path: string): void {
  const report = asObject(value, path);
  const sampleRate = asFinite(requireField(report, 'sampleRateHz', path), `${path}.sampleRateHz`);
  if (sampleRate <= 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.sampleRateHz must be > 0`));
  }
  const windowS = asFinite(requireField(report, 'windowS', path), `${path}.windowS`);
  const strideS = asFinite(requireField(report, 'strideS', path), `${path}.strideS`);
  if (windowS <= 0 || strideS <= 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.windowS and strideS must be > 0`));
  }
  const activeWindows = asFinite(requireField(report, 'activeWindows', path), `${path}.activeWindows`);
  if (!Number.isInteger(activeWindows) || activeWindows < 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.activeWindows must be a non-negative integer`));
  }
  validateResample(requireField(report, 'resample', path), `${path}.resample`);
  const axes = asObject(requireField(report, 'axes', path), `${path}.axes`);
  for (const axis of ['roll', 'pitch', 'yaw'] as const) {
    const axisValue = requireKey(axes, axis, path);
    if (axisValue === null) continue;
    const axisReport = asObject(axisValue, `${path}.axes.${axis}`);
    asEnum(requireField(axisReport, 'axis', path), ['roll', 'pitch', 'yaw'], `${path}.axes.${axis}.axis`);
    asFiniteOrNull(requireKey(axisReport, 'delayMs', path), `${path}.axes.${axis}.delayMs`);
    asFiniteOrNull(requireKey(axisReport, 'riseTimeMs', path), `${path}.axes.${axis}.riseTimeMs`);
    asFiniteOrNull(requireKey(axisReport, 'overshootPct', path), `${path}.axes.${axis}.overshootPct`);
    asFiniteOrNull(requireKey(axisReport, 'bandwidthHz', path), `${path}.axes.${axis}.bandwidthHz`);
    asFiniteOrNull(requireKey(axisReport, 'trackingErrorRmsDps', path), `${path}.axes.${axis}.trackingErrorRmsDps`);
    const coherence = requireKey(axisReport, 'coherence', path);
    if (coherence !== null) {
      const coherenceValue = asFinite(coherence, `${path}.axes.${axis}.coherence`);
      if (coherenceValue < 0 || coherenceValue > 1) {
        fail(new Validation('INVALID_PROJECT', `${path}.axes.${axis}.coherence must be in [0, 1]`));
      }
    }
    validateQuality(requireField(axisReport, 'quality', path), `${path}.axes.${axis}.quality`);
  }
  validateQuality(requireField(report, 'quality', path), `${path}.quality`);
}

function validateDspReports(value: unknown, path: string): void {
  for (const report of asArray(value, path)) {
    const reportObject = asObject(report, `${path}[]`);
    asEnum(requireField(reportObject, 'group', path), DSP_GROUPS, `${path}[].group`);
    validateQuality(requireField(reportObject, 'quality', path), `${path}[].quality`);
    const fftFiltered = requireKey(reportObject, 'fftFiltered', path);
    if (fftFiltered !== null) validateFftReport(fftFiltered, `${path}[].fftFiltered`);
    const fftUnfiltered = requireKey(reportObject, 'fftUnfiltered', path);
    if (fftUnfiltered !== null) validateFftReport(fftUnfiltered, `${path}[].fftUnfiltered`);
    const stepResponse = requireKey(reportObject, 'stepResponse', path);
    if (stepResponse !== null) validateStepResponse(stepResponse, `${path}[].stepResponse`);
  }
}

function validateMechanicalHealth(value: unknown, path: string): void {
  const report = asObject(value, path);
  const scope = asEnum(requireField(report, 'scope', path), ['full-loop', 'stick-first'], `${path}.scope`);
  const status = asEnum(
    requireField(report, 'status', path),
    ['pass', 'caution', 'fail', 'insufficient-data'],
    `${path}.status`,
  );
  for (const check of asArray(requireField(report, 'checks', path), `${path}.checks`)) {
    const checkObject = asObject(check, `${path}.checks[]`);
    asEnum(
      requireField(checkObject, 'code', path),
      ['SIGNAL_VALIDITY', 'LOG_DROPOUTS', 'GYRO_CLIPPING', 'MOTOR_SATURATION', 'MOTOR_IMBALANCE', 'VIBRATION', 'MOTOR_POLES'],
      `${path}.checks[].code`,
    );
    asEnum(requireField(checkObject, 'status', path), ['pass', 'caution', 'fail', 'insufficient-data'], `${path}.checks[].status`);
    asFiniteOrNull(requireKey(checkObject, 'measured', path), `${path}.checks[].measured`);
    asStringOrNull(requireKey(checkObject, 'threshold', path), `${path}.checks[].threshold`);
    asString(requireField(checkObject, 'message', path), `${path}.checks[].message`);
  }
  const aggressive = asBoolean(requireField(report, 'aggressiveTuningAllowed', path), `${path}.aggressiveTuningAllowed`);
  if (aggressive !== (scope === 'full-loop' && status === 'pass')) {
    fail(new Validation('INVALID_PROJECT', `${path}.aggressiveTuningAllowed must equal (scope === 'full-loop' && status === 'pass')`));
  }
  if (scope === 'stick-first' && status !== 'insufficient-data') {
    fail(new Validation('INVALID_PROJECT', `${path}: stick-first health is always insufficient-data`));
  }
}

function validateEvidence(value: unknown, path: string): void {
  const evidence = asObject(value, path);
  asEnum(
    requireField(evidence, 'kind', path),
    ['segment', 'metric', 'fft', 'step-response', 'health-check', 'cli-backup', 'hardware-audit', 'stick-first-audit', 'stick-capture', 'questionnaire'],
    `${path}.kind`,
  );
  asString(requireField(evidence, 'ref', path), `${path}.ref`);
}

function validatePlan(value: unknown, path: string): void {
  const plan = asObject(value, path);
  asString(requireField(plan, 'id', path), `${path}.id`);
  asString(requireField(plan, 'createdAt', path), `${path}.createdAt`);
  const mode = asEnum(requireField(plan, 'mode', path), MODES, `${path}.mode`);
  asEnum(requireField(plan, 'profile', path), PROFILES, `${path}.profile`);
  validateVersion(requireField(plan, 'firmware', path), `${path}.firmware`);
  asSha256(requireField(plan, 'backupSha256', path), `${path}.backupSha256`);
  validateSameSession(requireField(plan, 'sameSession', path), `${path}.sameSession`);
  validateHardwareAudit(requireField(plan, 'hardwareAudit', path), `${path}.hardwareAudit`);
  const stickFirstAudit = requireKey(plan, 'stickFirstAudit', path);
  if (stickFirstAudit !== null) validateStickFirstAudit(stickFirstAudit, `${path}.stickFirstAudit`);
  validateMechanicalHealth(requireField(plan, 'mechanicalHealth', path), `${path}.mechanicalHealth`);
  const deltas = asArray(requireField(plan, 'deltas', path), `${path}.deltas`);
  const deltaKeys = new Set<string>();
  for (const delta of deltas) {
    const deltaObject = asObject(delta, `${path}.deltas[]`);
    const key = asString(requireField(deltaObject, 'key', path), `${path}.deltas[].key`);
    if (deltaKeys.has(key)) {
      fail(new Validation('INVALID_PROJECT', `${path}.deltas has a duplicate key ${key}`));
    }
    deltaKeys.add(key);
    asString(requireField(deltaObject, 'oldValue', path), `${path}.deltas[].oldValue`);
    asString(requireField(deltaObject, 'newValue', path), `${path}.deltas[].newValue`);
    asFiniteOrNull(requireKey(deltaObject, 'oldNumeric', path), `${path}.deltas[].oldNumeric`);
    asFiniteOrNull(requireKey(deltaObject, 'newNumeric', path), `${path}.deltas[].newNumeric`);
    asEnum(
      requireField(deltaObject, 'reasonCode', path),
      [
        'BACKUP_MISSING', 'FF_TRANSITION_RESET_FOR_JITTER', 'D_BASE_PEAK_RENAME',
        'MECHANICAL_HEALTH_BLOCK', 'SAME_SESSION_MISMATCH', 'SAME_SESSION_INSUFFICIENT_IDENTITY',
        'MISSING_CLI_VALUE', 'STEP_LIMIT_CLAMPED', 'D_GAIN_STEP_CLAMPED', 'FILTER_STEP_CLAMPED',
        'FEEDFORWARD_STEP_CLAMPED', 'PI_STEP_CLAMPED', 'LOW_EFFECTIVE_RX_RATE', 'MOTOR_POLES_REVIEW',
        'RPM_FILTER_MOTOR_POLES', 'CONFLICT_NO_CHANGE', 'PROFILE_WEIGHT_DECISION', 'NO_CONFIRMED_SEGMENTS',
      ],
      `${path}.deltas[].reasonCode`,
    );
    const confidence = asFinite(requireField(deltaObject, 'confidence', path), `${path}.deltas[].confidence`);
    if (confidence < 0 || confidence > 1) {
      fail(new Validation('INVALID_PROJECT', `${path}.deltas[].confidence must be in [0, 1]`));
    }
    asEnum(requireField(deltaObject, 'riskLevel', path), ['low', 'medium', 'high'], `${path}.deltas[].riskLevel`);
    const clamped = asBoolean(requireField(deltaObject, 'clamped', path), `${path}.deltas[].clamped`);
    const requestedValue = asStringOrNull(requireKey(deltaObject, 'requestedValue', path), `${path}.deltas[].requestedValue`);
    if (clamped && (requestedValue === null || requestedValue === asString(requireField(deltaObject, 'newValue', path), `${path}.deltas[].newValue`))) {
      fail(new Validation('INVALID_PROJECT', `${path}.deltas[]: clamped requires requestedValue non-null and different from newValue`));
    }
    if (!clamped && requestedValue !== null) {
      fail(new Validation('INVALID_PROJECT', `${path}.deltas[]: unclamped requires requestedValue null`));
    }
    for (const ref of asArray(requireField(deltaObject, 'evidence', path), `${path}.deltas[].evidence`)) {
      validateEvidence(ref, `${path}.deltas[].evidence[]`);
    }
  }
  asString(requireField(plan, 'cliBlock', path), `${path}.cliBlock`);
  asString(requireField(plan, 'rollbackCliBlock', path), `${path}.rollbackCliBlock`);
  for (const diagnostic of asArray(requireField(plan, 'diagnostics', path), `${path}.diagnostics`)) {
    const diagnosticObject = asObject(diagnostic, `${path}.diagnostics[]`);
    asString(requireField(diagnosticObject, 'code', path), `${path}.diagnostics[].code`);
    asEnum(requireField(diagnosticObject, 'severity', path), ['info', 'warning'], `${path}.diagnostics[].severity`);
    asStringOrNull(requireKey(diagnosticObject, 'key', path), `${path}.diagnostics[].key`);
    asString(requireField(diagnosticObject, 'message', path), `${path}.diagnostics[].message`);
  }
  for (const blocker of asArray(requireField(plan, 'blockers', path), `${path}.blockers`)) {
    const blockerObject = asObject(blocker, `${path}.blockers[]`);
    asString(requireField(blockerObject, 'code', path), `${path}.blockers[].code`);
    asString(requireField(blockerObject, 'message', path), `${path}.blockers[].message`);
  }
  asBoolean(requireField(plan, 'writeRecommendationsAllowed', path), `${path}.writeRecommendationsAllowed`);
  // Full contract invariants (docs/03 section 10) via the shared checker.
  const violations = checkChangePlanInvariants(value as ChangePlan);
  if (violations.length > 0) {
    fail(new Validation('INVALID_PROJECT', `${path} violates plan invariants: ${violations.join('; ')}`));
  }
  if (mode === 'full-loop' && stickFirstAudit !== null) {
    fail(new Validation('INVALID_PROJECT', `${path}: full-loop plan must carry no stickFirstAudit`));
  }
  if (mode === 'stick-first' && stickFirstAudit === null) {
    fail(new Validation('INVALID_PROJECT', `${path}: stick-first plan requires stickFirstAudit`));
  }
}

function validateQuestionnaire(value: unknown, path: string): void {
  const questionnaire = asObject(value, path);
  const schemaVersion = requireField(questionnaire, 'schemaVersion', path);
  if (schemaVersion !== 1) {
    fail(new Validation('INVALID_PROJECT', `${path}.schemaVersion must be 1`));
  }
  const ids = new Set<string>();
  for (const answer of asArray(requireField(questionnaire, 'answers', path), `${path}.answers`)) {
    const answerObject = asObject(answer, `${path}.answers[]`);
    const id = asEnum(requireField(answerObject, 'id', path), SYMPTOM_IDS, `${path}.answers[].id`);
    if (ids.has(id)) {
      fail(new Validation('INVALID_PROJECT', `${path}.answers has a duplicate symptom id ${id}`));
    }
    ids.add(id);
    asEnum(requireField(answerObject, 'severity', path), SYMPTOM_SEVERITIES, `${path}.answers[].severity`);
    asStringOrNull(requireKey(answerObject, 'notes', path), `${path}.answers[].notes`);
  }
  const goals = new Set<string>();
  for (const goal of asArray(requireField(questionnaire, 'goals', path), `${path}.goals`)) {
    const goalValue = asEnum(goal, GOALS, `${path}.goals[]`);
    if (goals.has(goalValue)) {
      fail(new Validation('INVALID_PROJECT', `${path}.goals has a duplicate goal ${goalValue}`));
    }
    goals.add(goalValue);
  }
  asStringOrNull(requireKey(questionnaire, 'otherNotes', path), `${path}.otherNotes`);
}

function validateCapture(value: unknown, path: string): void {
  const capture = asObject(value, path);
  asString(requireField(capture, 'id', path), `${path}.id`);
  asString(requireField(capture, 'capturedAt', path), `${path}.capturedAt`);
  asEnum(requireField(capture, 'source', path), ['gamepad', 'webhid'], `${path}.source`);
  asStringOrNull(requireKey(capture, 'deviceLabel', path), `${path}.deviceLabel`);
  validateTimebase(requireField(capture, 'timebase', path), `${path}.timebase`);
  const sampleCount = asFinite(requireField(capture, 'sampleCount', path), `${path}.sampleCount`);
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.sampleCount must be a non-negative integer`));
  }
  asFinite(requireField(capture, 'durationS', path), `${path}.durationS`);
  const columns = asObject(requireField(capture, 'columns', path), `${path}.columns`);
  const timeS = asArray(requireField(columns, 'timeS', path), `${path}.columns.timeS`);
  if (timeS.length !== sampleCount) {
    fail(new Validation('INVALID_PROJECT', `${path}.columns.timeS length must equal sampleCount`));
  }
  let previous: number | null = null;
  for (const sample of timeS) {
    const value = asFinite(sample, `${path}.columns.timeS[]`);
    if (previous !== null && value <= previous) {
      fail(new Validation('INVALID_PROJECT', `${path}.columns.timeS must be strictly increasing`));
    }
    previous = value;
  }
  for (const key of ['roll', 'pitch', 'yaw', 'throttle'] as const) {
    const column = asArray(requireField(columns, key, path), `${path}.columns.${key}`);
    if (column.length !== sampleCount) {
      fail(new Validation('INVALID_PROJECT', `${path}.columns.${key} length must equal sampleCount`));
    }
    for (const sample of column) asFinite(sample, `${path}.columns.${key}[]`);
  }
}

function validateLogReference(value: unknown, path: string): void {
  const reference = asObject(value, path);
  asString(requireField(reference, 'fileName', path), `${path}.fileName`);
  const byteLength = asFinite(requireField(reference, 'byteLength', path), `${path}.byteLength`);
  if (byteLength < 0) {
    fail(new Validation('INVALID_PROJECT', `${path}.byteLength must be >= 0`));
  }
  asSha256(requireField(reference, 'sha256', path), `${path}.sha256`);
}

function validateSession(value: unknown, path: string): SessionRecordV1 {
  const session = asObject(value, path);
  asString(requireField(session, 'id', path), `${path}.id`);
  asString(requireField(session, 'createdAt', path), `${path}.createdAt`);
  asEnum(requireField(session, 'profile', path), PROFILES, `${path}.profile`);
  const mode = asEnum(requireField(session, 'mode', path), MODES, `${path}.mode`);  const logReference = requireKey(session, 'logReference', path);
  if (logReference !== null) validateLogReference(logReference, `${path}.logReference`);
  const rawCliBackup = requireKey(session, 'rawCliBackup', path);
  if (rawCliBackup !== null) validateRawCliBackup(rawCliBackup, `${path}.rawCliBackup`);
  const sameSession = requireKey(session, 'sameSession', path);
  if (sameSession !== null) validateSameSession(sameSession, `${path}.sameSession`);
  const hardwareAudit = requireKey(session, 'hardwareAudit', path);
  if (hardwareAudit !== null) validateHardwareAudit(hardwareAudit, `${path}.hardwareAudit`);
  const stickFirstAudit = requireKey(session, 'stickFirstAudit', path);
  if (stickFirstAudit !== null) validateStickFirstAudit(stickFirstAudit, `${path}.stickFirstAudit`);
  const stickCapture = requireKey(session, 'stickCapture', path);
  if (stickCapture !== null) validateCapture(stickCapture, `${path}.stickCapture`);
  const questionnaire = requireKey(session, 'questionnaire', path);
  if (questionnaire !== null) validateQuestionnaire(questionnaire, `${path}.questionnaire`);
  validateSegments(requireField(session, 'segments', path), `${path}.segments`);
  const metrics = requireKey(session, 'metrics', path);
  if (metrics !== null) validateMetrics(metrics, `${path}.metrics`);
  validateDspReports(requireField(session, 'dspReports', path), `${path}.dspReports`);
  const mechanicalHealth = requireKey(session, 'mechanicalHealth', path);
  if (mechanicalHealth !== null) validateMechanicalHealth(mechanicalHealth, `${path}.mechanicalHealth`);
  const plan = requireKey(session, 'plan', path);
  if (plan !== null) {
    validatePlan(plan, `${path}.plan`);
    // Stick-First session with a plan must persist all three inputs
    // (docs/03 section 11).
    if (mode === 'stick-first' && (stickFirstAudit === null || stickCapture === null || questionnaire === null)) {
      fail(new Validation('INVALID_PROJECT', `${path}: stick-first session with a plan requires stickFirstAudit, stickCapture, and questionnaire`));
    }
    // backupSha256 binding: the plan hash must match the embedded backup.
    if (rawCliBackup !== null) {
      const backupObject = asObject(rawCliBackup, `${path}.rawCliBackup`);
      const backupSha = asSha256(requireField(backupObject, 'sha256', path), `${path}.rawCliBackup.sha256`);
      const planObject = asObject(plan, `${path}.plan`);
      const planSha = asSha256(requireField(planObject, 'backupSha256', path), `${path}.plan.backupSha256`);
      if (backupSha !== planSha) {
        fail(new Validation('INVALID_PROJECT', `${path}.plan.backupSha256 does not match rawCliBackup.sha256`));
      }
    }
  }
  return value as SessionRecordV1;
}

/**
 * Validate an unknown parsed JSON value as a PilotTuneProjectV1. The entire
 * object is checked before it is accepted; nothing is imported on failure.
 */
export function validateProjectJson(input: unknown): ProjectImportResult {
  if (!isObject(input)) {
    return { ok: false, code: 'INVALID_PROJECT', message: 'project must be a JSON object' };
  }
  if (!('schemaVersion' in input)) {
    return { ok: false, code: 'MISSING_FIELD', message: 'schemaVersion is required' };
  }
  if (input.schemaVersion !== 1) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `schemaVersion ${String(input.schemaVersion)} is not supported; expected 1`,
    };
  }
  try {
    if (!('appVersion' in input)) {
      fail(new Validation('MISSING_FIELD', 'appVersion is required'));
    }
    asString(input.appVersion, 'appVersion');
    if (!('exportedAt' in input)) {
      fail(new Validation('MISSING_FIELD', 'exportedAt is required'));
    }
    asString(input.exportedAt, 'exportedAt');
    if (!('sessions' in input)) {
      fail(new Validation('MISSING_FIELD', 'sessions is required'));
    }
    const sessions = asArray(input.sessions, 'sessions');
    for (let index = 0; index < sessions.length; index++) {
      const session = sessions[index];
      if (session === undefined) continue;
      validateSession(session, `sessions[${index}]`);
    }
  } catch (error) {
    if (error instanceof Validation) {
      return { ok: false, code: error.code, message: error.message };
    }
    throw error;
  }
  return { ok: true, project: input as unknown as PilotTuneProjectV1 };
}
