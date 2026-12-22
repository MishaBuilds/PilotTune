/**
 * Deterministic inline fixtures for tuner-rules tests. Everything is
 * synthetic; no real pilot data. Tests never depend on wall-clock time.
 */
import { createHash } from 'node:crypto';
import type {
  BetaflightFamily,
  BetaflightVersion,
  CraftIdentity,
  DspReport,
  FlightSegment,
  FlightSymptomQuestionnaire,
  MechanicalHealthReport,
  PilotMetrics,
  RawCliBackup,
  StickCaptureRecord,
} from '../src/index.js';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function makeVersion(family: BetaflightFamily): BetaflightVersion {
  switch (family) {
    case '4.5':
      return { family, raw: '4.5.0', major: 4, minor: 5, patch: 0 };
    case '2025.12':
      return { family, raw: '2025.12.0', major: 2025, minor: 12, patch: 0 };
    case '2026.12+':
      return { family, raw: '2026.12.1', major: 2026, minor: 12, patch: 1 };
  }
}

export const NO_IDENTITY: CraftIdentity = {
  craftName: null,
  buildDate: null,
  gitHash: null,
};

export function makeBackup(
  lines: readonly string[],
  family: BetaflightFamily,
  identity: CraftIdentity = NO_IDENTITY,
): RawCliBackup {
  const rawText = `${lines.join('\n')}\n`;
  return {
    kind: 'diff-all',
    rawText,
    sha256: sha256Hex(rawText),
    lines: lines.map((raw, index) => ({ lineNumber: index + 1, raw })),
    rawVersion: makeVersion(family).raw,
    identity,
    boardName: null,
    version: makeVersion(family),
  };
}

export function healthPass(): MechanicalHealthReport {
  return {
    scope: 'full-loop',
    status: 'pass',
    checks: [],
    aggressiveTuningAllowed: true,
  };
}

export function healthStatus(status: 'caution' | 'fail' | 'insufficient-data'): MechanicalHealthReport {
  return { scope: 'full-loop', status, checks: [], aggressiveTuningAllowed: false };
}

export function makeSegment(
  id: string,
  kind: FlightSegment['kind'],
  confirmed: boolean,
): FlightSegment {
  return {
    id,
    kind,
    startS: 0,
    endS: 10,
    suggestedByHeuristic: !confirmed,
    confirmedByPilot: confirmed,
    heuristicConfidence: confirmed ? null : 0.8,
  };
}

export function makeStepReport(overshootPct: number | null, group: DspReport['group']): DspReport {
  return {
    group,
    quality: { status: 'ok', reasons: [] },
    fftFiltered: null,
    fftUnfiltered: null,
    stepResponse: {
      sampleRateHz: 2000,
      windowS: 0.5,
      strideS: 0.1,
      activeWindows: 5,
      resample: { sourceRateHz: 2000, targetRateHz: 2000, method: 'none' },
      axes: {
        roll: {
          axis: 'roll',
          delayMs: 20,
          riseTimeMs: 80,
          overshootPct,
          bandwidthHz: 120,
          trackingErrorRmsDps: 50,
          coherence: 0.8,
          quality: { status: 'ok', reasons: [] },
        },
        pitch: null,
        yaw: null,
      },
      quality: { status: 'ok', reasons: [] },
    },
  };
}

export function makeFftReport(bandRmsDps: number | null, group: DspReport['group']): DspReport {
  const frequencies = Float64Array.from([100, 150, 200]);
  return {
    group,
    quality: { status: 'ok', reasons: [] },
    fftFiltered: {
      source: 'filtered-gyro',
      sampleRateHz: 2000,
      segmentSamples: 1024,
      resample: { sourceRateHz: 2000, targetRateHz: 2000, method: 'none' },
      axes: {
        roll: {
          axis: 'roll',
          frequenciesHz: frequencies,
          psd: Float64Array.from([1, 4, 2]),
          peaks: [{ frequencyHz: 150, psd: 4, prominenceDb: 14 }],
          bandRmsDps,
        },
        pitch: null,
        yaw: null,
      },
      quality: { status: 'ok', reasons: [] },
    },
    fftUnfiltered: null,
    stepResponse: null,
  };
}

export function makeMetrics(tremorPct: number | null): PilotMetrics {
  return {
    inputSource: 'blackbox-rc-command',
    timebase: { sampleRateHz: 1000, effectiveRxRateHz: 250 },
    cpr: { valuePct: 12, quality: { status: 'ok', reasons: [] } },
    cmv: { valueStickPerS: 1.2, quality: { status: 'ok', reasons: [] } },
    mdi: { valuePct: 55, quality: { status: 'ok', reasons: [] } },
    tremor:
      tremorPct === null
        ? { valuePct: null, quality: { status: 'disabled', reasons: ['LOW_EFFECTIVE_RX_RATE'] } }
        : { valuePct: tremorPct, quality: { status: 'ok', reasons: [] } },
    throttleCurve: {
      phase: 'post-throttle-curve',
      binEdges: Array.from({ length: 21 }, (_, index) => index / 20),
      timeShare: Array.from({ length: 20 }, () => 0.05),
      p10: 0.1,
      p50: 0.5,
      p90: 0.9,
      quality: { status: 'ok', reasons: [] },
    },
    cameraRollYaw: null,
  };
}

export function makeQuestionnaire(
  answers: FlightSymptomQuestionnaire['answers'],
  goals: FlightSymptomQuestionnaire['goals'] = [],
): FlightSymptomQuestionnaire {
  return { schemaVersion: 1, answers, goals, otherNotes: null };
}

export function makeCapture(sampleCount = 4): StickCaptureRecord {
  const timeS = Array.from({ length: sampleCount }, (_, index) => index * 0.01);
  return {
    id: 'capture-1',
    capturedAt: '2026-12-22T12:00:00.000Z',
    source: 'gamepad',
    deviceLabel: 'RadioMaster Pocket',
    timebase: { sampleRateHz: 250, effectiveRxRateHz: 250 },
    sampleCount,
    durationS: timeS[sampleCount - 1] ?? 0,
    columns: {
      timeS,
      roll: Array.from({ length: sampleCount }, () => 0),
      pitch: Array.from({ length: sampleCount }, () => 0),
      yaw: Array.from({ length: sampleCount }, () => 0),
      throttle: Array.from({ length: sampleCount }, () => 0),
    },
  };
}

export const LOG_IDENTITY = {
  identity: { craftName: 'Mach1', buildDate: '2026-01-01', gitHash: 'abc123' },
  family: '4.5' as const,
};
