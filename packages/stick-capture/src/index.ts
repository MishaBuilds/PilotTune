/**
 * @pilottune/stick-capture public surface.
 *
 * PR-3: RawStickStream capture (Gamepad/WebHID seam), continuous-time pilot
 * metrics (CPR/CMV/MDI/tremor/throttle curve), Roll+Yaw camera transform
 * ([VERIFY] V-7), RX update detection, and StickCaptureRecord validation
 * (docs/03-DATA-CONTRACTS.md §5-§7, §11-§12; docs/04 §2-§4).
 */
export const STICK_CAPTURE_PACKAGE = '@pilottune/stick-capture' as const;

export type {
  IsoDateTime,
  StreamTimebase,
  RawStickStream,
  RxRateReliabilityReason,
  RxUpdateDetection,
  ScaleSource,
  RcCommandScale,
  BlackboxRcCommandStream,
  SetpointStream,
  QuadStickFrame,
  ManeuverKind,
  FlightSegment,
  MetricStatus,
  MetricReason,
  MetricQuality,
  CprMetric,
  CmvMetric,
  MdiMetric,
  TremorMetric,
  ThrottleCurveMetric,
  CameraAngleSource,
  CameraRollYawMetric,
  PilotMetrics,
  CapturedStickColumns,
  StickCaptureRecord,
} from './types.js';

export { GAP_S, computeRuns, computeSampleRateHz, runTimeWeights, timeWeightedQuantile, pick } from './timebase.js';
export type { Run } from './timebase.js';

export { detectRxUpdates } from './rx-detection.js';
export type { RxCommandData } from './rx-detection.js';

export {
  actualRateDps,
  actualRateCenterDps,
  actualRateMaxDps,
  throttleCurveOut,
  throttleHoverMarker,
  computeDeflectionHistogram,
  DEFAULT_THROTTLE_LIMIT,
  DEFLECTION_BIN_COUNT,
  MDI_ZONE_LOW,
  MDI_ZONE_HIGH,
} from './curves.js';
export type {
  RateAxisSettings,
  ThrottleCurveSettings,
  ThrottleLimitType,
  ThrottleLimitSettings,
  ThrottleHoverMarker,
  DeflectionHistogramInput,
  DeflectionZoneShares,
  DeflectionHistogram,
} from './curves.js';

export {
  designButterworthLowpass,
  designButterworthBandpass,
  filtfilt,
} from './filters.js';
export type { Biquad } from './filters.js';

export { applyCameraTransform, CAMERA_TRANSFORM_VERIFY_ID } from './camera.js';
export type { CameraRates } from './camera.js';

export {
  transferPilotDna,
  cameraYawScale,
  createPilotDna,
  encodePilotDnaJson,
  parsePilotDnaJson,
  DNA_VERIFY_ID,
  DNA_ANGLE_MIN_DEG,
  DNA_ANGLE_MAX_DEG,
  YAW_SCALE_MIN,
  YAW_SCALE_MAX,
  DEFAULT_TILT_BLEND,
  DNA_AXES,
  DRONE_CLASSES,
} from './dna-transfer.js';
export type {
  DnaAxis,
  DnaAxisRates,
  DnaRates,
  DnaTransferInput,
  DnaTransferResult,
  DroneClass,
  PilotDnaV1,
  PilotDnaErrorCode,
  PilotDnaParseResult,
} from './dna-transfer.js';

export {
  assembleRawStickStream,
  buildRawStickStream,
  buildBlackboxRcCommandStream,
  createGamepadCapture,
  LOW_STICK_RATE_HZ,
  stickRateWarning,
} from './capture.js';
export type {
  BlackboxRcCommandData,
  GamepadCaptureOptions,
  StickCaptureRates,
  StickCaptureSession,
  WebHidStickAdapter,
} from './capture.js';

export {
  createWebHidStickCapture,
  isWebHidSupported,
  parseSigned16AxisReport,
  WebHidError,
} from './webhid.js';
export type {
  HidDeviceFilter,
  HidDeviceLike,
  HidInputReport,
  HidLike,
  WebHidCaptureOptions,
  WebHidErrorCode,
  WebHidStatus,
  WebHidStickCapture,
} from './webhid.js';

export { validateStickCaptureRecord, stickCaptureRecordFromStream } from './record.js';
export type { StickRecordErrorCode, StickRecordMeta, StickRecordValidation } from './record.js';

export {
  computePilotMetrics,
  confirmedPilotingWindows,
  R_CENTER,
  V_ACTIVE,
  R_ACTIVE_MIN,
  R_MID_LOW,
  R_MID_HIGH,
  LOW_RATE_HZ,
  TREMOR_EPS,
  MIN_STICK_FIRST_CAPTURE_S,
} from './pilot-metrics.js';
export type { CameraAngleInput, PilotMetricsInput, TimeWindow } from './pilot-metrics.js';
