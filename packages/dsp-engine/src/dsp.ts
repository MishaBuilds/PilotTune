/**
 * Group-level DSP report assembly (docs/03 section 8).
 * Hover, Punch-outs, and Split-S are separate groups; a report for one group
 * never includes windows from another.
 */

import { makeQuality, uniqueReasons } from './quality.js';
import { computeFftReport } from './spectrum.js';
import { computeStepResponseReport } from './stepResponse.js';
import type {
  DspGroup,
  DspReport,
  FlightSegment,
  FftReport,
  GyroStreamInput,
  MetricReason,
  MetricStatus,
  SetpointStreamInput,
  StepResponseReport,
  ThrottleColumn,
} from './types.js';

export interface DspReportInput {
  readonly group: DspGroup;
  readonly gyro: GyroStreamInput | null;
  readonly setpoint: SetpointStreamInput | null;
  readonly throttle: ThrottleColumn | null;
  /** Confirmed segments; unconfirmed suggestions never feed DSP reports. */
  readonly confirmedSegments: readonly FlightSegment[];
}

function isConfirmedForGroup(segment: FlightSegment, group: DspGroup): boolean {
  if (!segment.confirmedByPilot) return false;
  return group === 'all' || segment.kind === group;
}

export function computeDspReport(input: DspReportInput): DspReport {
  const { group, gyro, setpoint, throttle } = input;
  const segments = input.confirmedSegments.filter((s) =>
    isConfirmedForGroup(s, group),
  );

  if (segments.length === 0) {
    return {
      group,
      quality: makeQuality('disabled', ['NO_CONFIRMED_SEGMENTS']),
      fftFiltered: null,
      fftUnfiltered: null,
      stepResponse: null,
    };
  }

  const fftFiltered: FftReport | null =
    gyro === null ? null : computeFftReport(gyro, 'filtered-gyro', throttle, segments);
  const fftUnfiltered: FftReport | null =
    gyro === null || gyro.unfilteredGyroDps === null
      ? null
      : computeFftReport(gyro, 'unfiltered-gyro', throttle, segments);
  const stepResponse: StepResponseReport | null =
    gyro !== null && setpoint !== null
      ? computeStepResponseReport(setpoint, gyro, segments)
      : null;

  // Group-level aggregation (docs/03 section 8 grouping rules).
  const subs = [fftFiltered, fftUnfiltered, stepResponse].filter(
    (s): s is FftReport | StepResponseReport => s !== null,
  );
  const reasons: MetricReason[] = subs.flatMap((s) => s.quality.reasons);
  if (gyro === null || setpoint === null) {
    reasons.push('INPUT_STREAM_UNAVAILABLE');
  }
  const unique = uniqueReasons(reasons);

  let status: MetricStatus;
  if (subs.length === 0) {
    status = 'disabled';
  } else if (subs.every((s) => s.quality.status === 'disabled')) {
    status = 'disabled';
  } else if (unique.length > 0) {
    status = 'degraded';
  } else {
    status = 'ok';
  }

  return {
    group,
    quality: makeQuality(status, unique),
    fftFiltered,
    fftUnfiltered,
    stepResponse,
  };
}
