/**
 * @pilottune/tuner-rules public surface.
 *
 * Versioned Betaflight firmware adapters, the same-session gate, the
 * hardware / Stick-First audits, the deterministic rule engine with hard
 * change-step clamps, the BF 4.5 <-> 2025.12/2026.12+ `diff all` migration
 * wizard, and project JSON export/import validation.
 * Pure TypeScript: no DOM, no Node-only APIs, no runtime dependency on
 * other workspace packages.
 */
export {
  adapterForFamily,
  bf2025Adapter,
  bf2026Adapter,
  bf45Adapter,
  dTermKeyNames,
  stickFirstCliKeys,
  motorIdleKeyName,
  MOTOR_IDLE_KEYS,
  FF_KEYS,
  AXES,
} from './adapters.js';
export { asciiTrim } from './ascii.js';
export {
  capForCategory,
  clampReasonCode,
  formatClampedToken,
  formatCliNumber,
  applyClamp,
  newTopologyBudget,
  tryReserveDiscrete,
} from './clamps.js';
export type {
  ClampCategory,
  ClampOutcome,
  ClampProposal,
  ClampNoDeltaReason,
  TopologyBudget,
} from './clamps.js';
export type { DTermKeys } from './adapters.js';
export {
  findCliSetting,
  parseCliSettings,
  parseCliValue,
  toNumericSetting,
} from './cli-settings.js';
export { buildHardwareAudit, EXPECTED_MOTOR_POLES, MOTOR_POLES_KEY } from './hardware-audit.js';
export { normalizeMechanicalHealth, stickFirstHealthReport } from './health.js';
export { diffAllFamily, diffAllVersionToken, migrateDiffAll } from './migration.js';
export type { MigrationEntry, MigrationOptions, MigrationResult } from './migration.js';
export {
  buildWhoopPresetReference,
  WHOOP_CHEMISTRY_PRESETS,
  WHOOP_FRAME_PRESETS,
} from './power-presets.js';
export type {
  WhoopBatteryChemistry,
  WhoopChemistryPreset,
  WhoopFrameClass,
  WhoopFramePreset,
  WhoopPresetChecklistItem,
  WhoopPresetInput,
  WhoopPresetReference,
} from './power-presets.js';
export {
  buildChangePlan,
  checkChangePlanInvariants,
} from './plan.js';
export type { ChangePlanInput, BuildChangePlanResult } from './plan.js';
export { validateProjectJson } from './project.js';
export {
  evaluateAggressiveRules,
  ffConflictRule,
  motorPolesDiagnostics,
  questionnaireRules,
  resolveProposals,
  thrustLinearRule,
  orderedReports,
  PROFILE_WEIGHTS,
  D_OVERSHOOT_PCT_THRESHOLD,
  VIBRATION_BAND_RMS_DPS_THRESHOLD,
  TREMOR_PCT_THRESHOLD,
  FF_JITTER_FACTOR_MAX,
} from './rules.js';
export type { ProfileWeights, RuleProposal, RuleEvaluation } from './rules.js';
export { matchSameSession, stickFirstSameSession } from './same-session.js';
export type { LogIdentitySource } from './same-session.js';
export {
  STICK_FIRST_ITEM_ORDER,
  buildStickFirstAudit,
  isStickFirstAuditComplete,
} from './stick-first-audit.js';
export { TUNER_RULES_PACKAGE } from './version.js';
export type {
  Axis3,
  BetaflightFamily,
  BetaflightVersion,
  CameraAngleSource,
  CameraRollYawMetric,
  CapturedStickColumns,
  ChangePlan,
  CliBackupKind,
  CliIssue,
  CliIssueCode,
  CliValue,
  CmvMetric,
  CraftIdentity,
  CraftProfile,
  CprMetric,
  DspGroup,
  DspReport,
  DTermSettings,
  EnumCliSetting,
  EvidenceRef,
  FftReport,
  FeedforwardAveraging,
  FeedforwardSettings,
  FirmwareAdapter,
  FlightGoal,
  FlightSegment,
  FlightSymptomId,
  FlightSymptomQuestionnaire,
  HardwareAudit,
  HealthCheckCode,
  HealthScope,
  HealthStatus,
  IdentityField,
  IdentityFieldCheck,
  IsoDateTime,
  LogReference,
  ManeuverKind,
  MechanicalCheck,
  MechanicalHealthReport,
  MetricQuality,
  MetricReason,
  MetricStatus,
  MdiMetric,
  MotorPolesStatus,
  AxisSpectrum,
  ParsedCliSetting,
  PilotMetrics,
  PilotTuneProjectV1,
  PlanBlocker,
  PlanDiagnostic,
  ProjectImportResult,
  RawCliBackup,
  RawCliLine,
  RawCliSnapshot,
  ReasonCode,
  ResampleInfo,
  RiskLevel,
  SameSessionCheck,
  SameSessionStatus,
  SessionRecordV1,
  SettingDelta,
  Sha256Hex,
  SpectrumPeak,
  StepResponseAxis,
  StepResponseReport,
  StickCaptureRecord,
  StickFirstAudit,
  StickFirstAuditItem,
  StickFirstAuditItemId,
  StreamTimebase,
  SymptomAnswer,
  SymptomSeverity,
  ThrottleCurveMetric,
  TuneMode,
  VersionGateErrorCode,
  VersionGateResult,
} from './types.js';

export { REASON_CODES } from './types.js';
