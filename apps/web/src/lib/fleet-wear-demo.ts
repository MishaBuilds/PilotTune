/**
 * One-click Fleet Wear demo data: two FFT snapshots of the same synthetic
 * quad, a healthy baseline and a worn-bearing follow-up whose noise rises
 * 12-18 dB around 350 Hz. Pure and deterministic so the comparison can be
 * tested without IndexedDB; `FleetPanel` only persists the result.
 */
import type { SessionRecordV1 } from '@pilottune/tuner-rules';
import type { FftAxisSnapshot, FftSnapshot, QuadRecord, StoredSession } from './fleet-db.js';

const FREQ_START_HZ = 20;
const FREQ_STEP_HZ = 5;
const FREQ_COUNT = 117; // 20..600 Hz
const BAND_CENTER_HZ = 350;
const BAND_SIGMA_HZ = 100;
const WEAR_AMP_DB = { roll: 15, pitch: 14, yaw: 13 } as const;

function frequencies(): number[] {
  return Array.from({ length: FREQ_COUNT }, (_, index) => FREQ_START_HZ + index * FREQ_STEP_HZ);
}

/** Baseline PSD with a mild low-frequency slope, never zero. */
function baselinePsd(hz: number): number {
  return 1e-6 * (1 + 0.4 * Math.cos(hz / 60));
}

function axisSnapshot(worn: boolean, ampDb: number): FftAxisSnapshot {
  const frequenciesHz = frequencies();
  const psd = frequenciesHz.map((hz) => {
    const base = baselinePsd(hz);
    if (!worn) return base;
    const bumpDb = ampDb * Math.exp(-0.5 * ((hz - BAND_CENTER_HZ) / BAND_SIGMA_HZ) ** 2);
    return base * 10 ** (bumpDb / 10);
  });
  return { frequenciesHz, psd };
}

function snapshot(worn: boolean): FftSnapshot {
  return {
    group: 'all',
    sampleRateHz: 2000,
    axes: {
      roll: axisSnapshot(worn, WEAR_AMP_DB.roll),
      pitch: axisSnapshot(worn, WEAR_AMP_DB.pitch),
      yaw: axisSnapshot(worn, WEAR_AMP_DB.yaw),
    },
  };
}

export function wearDemoSnapshots(): { fresh: FftSnapshot; worn: FftSnapshot } {
  return { fresh: snapshot(false), worn: snapshot(true) };
}

function demoRecord(id: string, createdAt: string): SessionRecordV1 {
  return {
    id,
    createdAt,
    profile: '5-inch-racing',
    mode: 'full-loop',
    logReference: null,
    rawCliBackup: null,
    sameSession: null,
    hardwareAudit: null,
    stickFirstAudit: null,
    stickCapture: null,
    questionnaire: null,
    segments: [],
    metrics: null,
    dspReports: [],
    mechanicalHealth: null,
    plan: null,
  };
}

/**
 * Fixed ids make the demo idempotent: clicking again overwrites the same
 * quad and its two sessions instead of piling up duplicates.
 */
export function buildWearDemoSessions(nowIso: string): {
  quad: QuadRecord;
  sessions: [StoredSession, StoredSession];
} {
  const { fresh, worn } = wearDemoSnapshots();
  const quad: QuadRecord = {
    id: 'demo-wear-quad',
    name: 'PT-DEMO-WEAR 5"',
    craftClass: '5-inch-racing',
    notes: 'synthetic fleet wear demo',
    createdAt: nowIso,
  };
  return {
    quad,
    sessions: [
      {
        id: 'demo-wear-fresh',
        quadId: quad.id,
        savedAt: '2026-12-20T10:00:00.000Z',
        record: demoRecord('demo-wear-fresh', '2026-12-20T10:00:00.000Z'),
        fft: fresh,
      },
      {
        id: 'demo-wear-worn',
        quadId: quad.id,
        savedAt: nowIso,
        record: demoRecord('demo-wear-worn', nowIso),
        fft: worn,
      },
    ],
  };
}
