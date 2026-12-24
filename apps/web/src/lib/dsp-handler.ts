/**
 * Pure DSP Worker handler: consumes `DspWorkerRequest` messages and produces
 * one `DspWorkerResponse` per request. No DOM and no Worker construction —
 * the browser edge lives in `workers/dsp.worker.ts`, tests drive this
 * handler through a fake port.
 *
 * Stream arrays arrive as transferables on `run` and stay owned by the
 * handler afterwards; `recompute` reuses them so the main thread never has
 * to post the full log twice.
 */
import {
  computeDspReport,
  computeFullLoopHealth,
  computeManeuverHints,
  computePowerReport,
  measuredRateHz,
} from '@pilottune/dsp-engine';
import type {
  DspReport,
  FlightSegment,
  MechanicalHealthReport,
  MotorPolesAudit,
  ParseEvidence,
  PowerCliValues,
  PowerReport,
} from '@pilottune/dsp-engine';
import { computePilotMetrics } from '@pilottune/stick-capture';
import type {
  CameraAngleSource,
  PilotMetrics,
  SetpointStream,
} from '@pilottune/stick-capture';
import type {
  CameraAnglePayload,
  DspRecomputeRequest,
  DspRunRequest,
  DspWorkerRequest,
  DspWorkerResponse,
  DspWorkerResultResponse,
} from './dsp-protocol.js';
import { DSP_GROUPS } from './dsp-protocol.js';

interface StoredStreams {
  readonly gyro: DspRunRequest['gyro'];
  readonly setpoint: DspRunRequest['setpoint'];
  readonly throttle: DspRunRequest['throttle'];
  readonly vbat: DspRunRequest['vbat'];
  readonly current: DspRunRequest['current'];
  readonly motors: DspRunRequest['motors'];
  readonly rc: DspRunRequest['rc'];
  readonly motorPoles: MotorPolesAudit;
  readonly parse: ParseEvidence;
}

function asSetpointStream(
  input: DspRunRequest['setpoint'],
): SetpointStream | null {
  if (input === null) return null;
  // SetpointStreamInput is a structural subset of SetpointStream; the
  // metric input needs the full stage/frame/timebase contract fields.
  return {
    kind: 'setpoint',
    timeS: input.timeS,
    rollDps: input.rollDps,
    pitchDps: input.pitchDps,
    yawDps: input.yawDps,
    frame: 'body',
    stage: 'post-rates-post-rc-smoothing',
    timebase: { sampleRateHz: measuredRateHz(input.timeS), effectiveRxRateHz: null },
  };
}

function cameraInput(
  payload: CameraAnglePayload | null,
): { deg: number; source: CameraAngleSource } | null {
  if (payload === null) return null;
  if (!Number.isFinite(payload.deg) || payload.deg < 0 || payload.deg > 90) return null;
  return { deg: payload.deg, source: payload.source };
}

export interface DspWorkerHandler {
  handleMessage(message: DspWorkerRequest): void;
}

/**
 * Compute everything for the stored streams. Synchronous on purpose: the
 * worker thread may block; the UI keeps its own busy flag until the response
 * arrives.
 */
export function createDspWorkerHandler(
  postResponse: (message: DspWorkerResponse) => void,
): DspWorkerHandler {
  let stored: StoredStreams | null = null;

  const analyze = (
    segments: readonly FlightSegment[],
    cameraAngle: CameraAnglePayload | null,
    motorPoles: MotorPolesAudit,
    powerCli: PowerCliValues,
  ): DspWorkerResultResponse => {
    if (stored === null) {
      return {
        type: 'result',
        reports: [],
        health: null,
        metrics: null,
        hints: [],
        hintsQuality: { status: 'disabled', reasons: ['INPUT_STREAM_UNAVAILABLE'] },
        power: null,
        emptyReason: 'NO_STREAMS',
      };
    }
    const { gyro, setpoint, throttle, vbat, current, motors, rc, parse } = stored;
    const reports: DspReport[] = DSP_GROUPS.map((group) =>
      computeDspReport({ group, gyro, setpoint, throttle, confirmedSegments: segments }),
    );
    const health: MechanicalHealthReport = computeFullLoopHealth({
      gyro,
      motors,
      throttle,
      segments,
      parse,
      motorPoles,
    });
    const metrics: PilotMetrics | null =
      rc === null
        ? null
        : computePilotMetrics({
            mode: 'full-loop',
            stream: rc,
            segments,
            setpoint: asSetpointStream(setpoint),
            cameraAngle: cameraInput(cameraAngle),
          });
    const hintResult = computeManeuverHints({ setpoint, throttle, existingSegments: segments });
    const power: PowerReport = computePowerReport({
      vbat,
      throttle,
      current,
      cli: powerCli,
    });
    return {
      type: 'result',
      reports,
      health,
      metrics,
      hints: hintResult.hints,
      hintsQuality: hintResult.quality,
      power,
      emptyReason: null,
    };
  };

  const safeAnalyze = (
    segments: readonly FlightSegment[],
    cameraAngle: CameraAnglePayload | null,
    motorPoles: MotorPolesAudit,
    powerCli: PowerCliValues,
  ): DspWorkerResponse => {
    try {
      return analyze(segments, cameraAngle, motorPoles, powerCli);
    } catch (error) {
      return {
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  };

  return {
    handleMessage(message: DspWorkerRequest): void {
      if (message.type === 'run') {
        stored = {
          gyro: message.gyro,
          setpoint: message.setpoint,
          throttle: message.throttle,
          vbat: message.vbat,
          current: message.current,
          motors: message.motors,
          rc: message.rc,
          motorPoles: message.motorPoles,
          parse: message.parse,
        };
        postResponse(
          safeAnalyze(message.segments, message.cameraAngle, message.motorPoles, message.powerCli),
        );
        return;
      }
      const recompute = message as DspRecomputeRequest;
      postResponse(
        safeAnalyze(recompute.segments, recompute.cameraAngle, recompute.motorPoles, recompute.powerCli),
      );
    },
  };
}
