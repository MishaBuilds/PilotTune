/**
 * @pilottune/dsp-engine: pure deterministic DSP for PilotTune v0.1.
 * Contracts: docs/03-DATA-CONTRACTS.md sections 5-9; algorithms:
 * docs/04-ALGORITHMS-AND-TESTPACK.md sections 2, 5-8.
 */

export type {
  Axis3,
  AxisSpectrum,
  DspGroup,
  DspReport,
  FftReport,
  FlightSegment,
  GyroStreamInput,
  HealthCheckCode,
  HealthScope,
  HealthStatus,
  ManeuverKind,
  MechanicalCheck,
  MechanicalHealthReport,
  MetricQuality,
  MetricReason,
  MetricStatus,
  MotorPolesAudit,
  MotorPolesStatus,
  MotorStreamInput,
  ParseEvidence,
  ParseIssueInput,
  ResampleInfo,
  ScaleSource,
  SetpointStreamInput,
  SpectrumPeak,
  StepResponseAxis,
  StepResponseReport,
  ThrottleColumn,
} from './types.js';

export {
  GAP_S,
  median,
  measuredRateHz,
  measuredRateHzRange,
  runTimeWeights,
  snapMeasuredRate,
  splitContiguousRuns,
  timeWeightedBinShares,
  timeWeightedQuantile,
} from './timebase.js';
export type { ContiguousRun } from './timebase.js';

export { fftInPlace, ifftInPlace, isPowerOfTwo, nextPowerOfTwo } from './fft.js';
export {
  applyBiquad,
  designButterworthLowpass,
  zeroPhaseLowpass,
} from './filter.js';
export type { BiquadSection } from './filter.js';

export {
  isUniformlySpaced,
  linearInterpAt,
  lowerBoundTime,
  upperBoundTime,
} from './resample.js';
export type { ResampleMethod } from './resample.js';

export {
  computeFftReport,
  computeGyroSpectrum,
  fftWindowSize,
  segmentsToRanges,
} from './spectrum.js';
export type {
  AxisSpectrumResult,
  SpectrumComputation,
  TimeRange,
} from './spectrum.js';

export { computeStepResponseReport } from './stepResponse.js';

export {
  computeManeuverHints,
  DEFAULT_HINT_THRESHOLDS,
  HINT_THRESHOLDS_VERSION,
} from './hints.js';
export type {
  HintThresholds,
  ManeuverHintsInput,
  ManeuverHintsResult,
} from './hints.js';

export {
  buildStickFirstHealthReport,
  computeFullLoopHealth,
} from './health.js';
export type { MechanicalHealthInput } from './health.js';

export { computeDspReport } from './dsp.js';
export type { DspReportInput } from './dsp.js';

export {
  computePowerReport,
  estimateCellCount,
  rawVbatToVolts,
  STANDARD_CELL_COUNTS,
  VBAT_RAW_PER_VOLT,
} from './power.js';
export type {
  CellCountSource,
  CurrentColumn,
  CurrentSource,
  PowerAnalysisInput,
  PowerBin,
  PowerCliValues,
  PowerHint,
  PowerHintCode,
  PowerReason,
  PowerReport,
  PowerStatus,
  VbatColumn,
  VbatSource,
} from './power.js';

export { makeQuality, uniqueReasons, worstStatus } from './quality.js';

/** Package identity retained from the PR-0 scaffold. */
export const DSP_ENGINE_PACKAGE = '@pilottune/dsp-engine' as const;
