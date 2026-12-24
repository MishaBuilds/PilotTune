/**
 * Message protocol between the app and the DSP Web Worker. Pure types only;
 * both sides import this module so the shapes cannot drift.
 */
import type {
  CurrentColumn,
  DspReport,
  FlightSegment,
  GyroStreamInput,
  MechanicalHealthReport,
  MetricQuality,
  MotorPolesAudit,
  MotorStreamInput,
  ParseEvidence,
  PowerCliValues,
  PowerReport,
  SetpointStreamInput,
  ThrottleColumn,
  VbatColumn,
} from '@pilottune/dsp-engine';
import type {
  BlackboxRcCommandStream,
  CameraAngleSource,
  PilotMetrics,
} from '@pilottune/stick-capture';

/** Analysis groups always computed for Full Loop (docs/03 section 8). */
export const DSP_GROUPS: readonly ('all' | 'hover' | 'punch-outs' | 'split-s')[] = [
  'all',
  'hover',
  'punch-outs',
  'split-s',
];

export interface CameraAnglePayload {
  readonly deg: number;
  readonly source: CameraAngleSource;
}

export interface DspRunRequest {
  readonly type: 'run';
  readonly gyro: GyroStreamInput | null;
  readonly setpoint: SetpointStreamInput | null;
  readonly throttle: ThrottleColumn | null;
  readonly vbat: VbatColumn | null;
  readonly current: CurrentColumn | null;
  /** CLI values actually read from the backup; absent ones are null. */
  readonly powerCli: PowerCliValues;
  readonly motors: MotorStreamInput | null;
  /** Full Loop rcCommand stream; enables pilot metrics in the worker. */
  readonly rc: BlackboxRcCommandStream | null;
  readonly segments: readonly FlightSegment[];
  readonly motorPoles: MotorPolesAudit;
  readonly parse: ParseEvidence;
  readonly cameraAngle: CameraAnglePayload | null;
}

/** Re-run analysis after segment, camera-angle, or profile edits; streams stay in the worker. */
export interface DspRecomputeRequest {
  readonly type: 'recompute';
  readonly segments: readonly FlightSegment[];
  readonly cameraAngle: CameraAnglePayload | null;
  /** Refreshed on profile change: MOTOR_POLES expectations depend on it. */
  readonly motorPoles: MotorPolesAudit;
  /** Re-read on backup change so power hints never use stale CLI values. */
  readonly powerCli: PowerCliValues;
}

export type DspWorkerRequest = DspRunRequest | DspRecomputeRequest;

export interface DspWorkerResultResponse {
  readonly type: 'result';
  readonly reports: readonly DspReport[];
  readonly health: MechanicalHealthReport | null;
  readonly metrics: PilotMetrics | null;
  readonly hints: readonly FlightSegment[];
  readonly hintsQuality: MetricQuality;
  readonly power: PowerReport | null;
  /** Set when no streams were ever supplied (stick-first or pre-parse). */
  readonly emptyReason: 'NO_STREAMS' | null;
}

export interface DspWorkerErrorResponse {
  readonly type: 'error';
  readonly message: string;
}

export type DspWorkerResponse = DspWorkerResultResponse | DspWorkerErrorResponse;
