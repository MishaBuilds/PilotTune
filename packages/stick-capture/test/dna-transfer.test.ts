/**
 * PR-17 Pilot DNA transfer: camera-angle yaw projection, blend, safety
 * clamps, zero safety, and the strict PilotDnaV1 JSON round-trip.
 */
import { describe, expect, it } from 'vitest';
import {
  cameraYawScale,
  createPilotDna,
  encodePilotDnaJson,
  parsePilotDnaJson,
  transferPilotDna,
  type DnaRates,
} from '../src/index.js';

const RATES: DnaRates = {
  roll: { rcRate: 50, srate: 80, expo: 20 },
  pitch: { rcRate: 50, srate: 80, expo: 20 },
  yaw: { rcRate: 50, srate: 80, expo: 10 },
};

function transfer(overrides: Partial<Parameters<typeof transferPilotDna>[0]> = {}) {
  return transferPilotDna({
    source: RATES,
    sourceClass: '5-inch-racing',
    sourceCameraAngleDeg: 55,
    targetClass: 'tinywhoop-1s',
    targetCameraAngleDeg: 25,
    ...overrides,
  });
}

describe('camera yaw projection', () => {
  it('is 1 for identical angles', () => {
    expect(cameraYawScale(55, 55)).toBeCloseTo(1, 12);
    expect(transfer({ targetCameraAngleDeg: 55 }).yawScale).toBeCloseTo(1, 12);
  });

  it('needs more yaw at a lower camera angle', () => {
    expect(cameraYawScale(55, 25)).toBeGreaterThan(1);
    expect(cameraYawScale(25, 55)).toBeLessThan(1);
    expect(cameraYawScale(55, 25) * cameraYawScale(25, 55)).toBeCloseTo(1, 12);
  });

  it('blend 0 is a pure copy, 0.5 is half, 1 is full', () => {
    const raw = cameraYawScale(55, 25);
    const copy = transfer({ tiltCompensationBlend: 0 });
    expect(copy.yawScale).toBe(1);
    expect(copy.target).toEqual(RATES);
    expect(transfer({ tiltCompensationBlend: 0.5 }).yawScale).toBeCloseTo(1 + 0.5 * (raw - 1), 12);
    expect(transfer({ tiltCompensationBlend: 1 }).yawScale).toBeCloseTo(raw, 12);
    expect(transfer({ tiltCompensationBlend: 0.5 }).yawScaleRaw).toBeCloseTo(raw, 12);
  });

  it('clamps extreme angles without NaN or Infinity', () => {
    for (const [from, to] of [
      [0, 89],
      [89, 0],
      [90, 90],
      [0, 0],
    ] as const) {
      const result = transfer({ sourceCameraAngleDeg: from, targetCameraAngleDeg: to });
      expect(Number.isFinite(result.yawScale)).toBe(true);
      expect(result.yawScale).toBeGreaterThanOrEqual(0.6);
      expect(result.yawScale).toBeLessThanOrEqual(1.8);
    }
    const extreme = transfer({
      sourceCameraAngleDeg: 0,
      targetCameraAngleDeg: 90,
      tiltCompensationBlend: 1,
    });
    expect(extreme.yawScale).toBe(0.6);
    expect(extreme.clamped).toBe(true);
    expect(extreme.sourceAngleUsedDeg).toBe(5);
    expect(extreme.targetAngleUsedDeg).toBe(75);
  });

  it('keeps expo = 0 valid', () => {
    const zero: DnaRates = {
      roll: { rcRate: 50, srate: 80, expo: 0 },
      pitch: { rcRate: 50, srate: 80, expo: 0 },
      yaw: { rcRate: 50, srate: 80, expo: 0 },
    };
    const result = transfer({ source: zero });
    expect(result.target.roll.expo).toBe(0);
    expect(result.target.pitch.expo).toBe(0);
    expect(result.target.yaw.expo).toBe(0);
  });
});

describe('rate transfer', () => {
  it('applies explicit scales and clamps to CLI limits', () => {
    const hot: DnaRates = {
      roll: { rcRate: 195, srate: 195, expo: 100 },
      pitch: { rcRate: 195, srate: 195, expo: 100 },
      yaw: { rcRate: 195, srate: 195, expo: 100 },
    };
    const result = transfer({ source: hot, centerScale: 2, maxScale: 2 });
    for (const axis of ['roll', 'pitch', 'yaw'] as const) {
      expect(result.target[axis].rcRate).toBe(200);
      expect(result.target[axis].srate).toBe(200);
      expect(result.target[axis].expo).toBe(100);
    }
  });

  it('warns when max is below center instead of silently bumping srate', () => {
    const lowMax: DnaRates = {
      roll: { rcRate: 100, srate: 50, expo: 0 },
      pitch: { rcRate: 50, srate: 80, expo: 0 },
      yaw: { rcRate: 50, srate: 80, expo: 0 },
    };
    const result = transfer({ source: lowMax, targetCameraAngleDeg: 55 });
    expect(result.target.roll.srate).toBe(50);
    expect(result.target.roll.rcRate).toBe(100);
    expect(result.warnings.some((w) => w.includes('roll_srate'))).toBe(true);
  });

  it('rejects non-finite input', () => {
    expect(() => transfer({ sourceCameraAngleDeg: Number.NaN })).toThrow(RangeError);
    expect(() => transfer({ centerScale: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });
});

describe('PilotDnaV1 JSON', () => {
  it('round-trips exactly', () => {
    const dna = createPilotDna('5-inch-freestyle', 30, RATES);
    const parsed = parsePilotDnaJson(encodePilotDnaJson(dna));
    expect(parsed).toEqual({ ok: true, dna });
  });

  it('rejects broken or invalid JSON', () => {
    const cases = [
      'not json',
      '{}',
      JSON.stringify({ schema: 'PilotDnaV1', schemaVersion: 2 }),
      JSON.stringify({ ...createPilotDna('5-inch-racing', 55, RATES), extra: 1 }),
      JSON.stringify(createPilotDna('5-inch-racing', 91, RATES)),
      JSON.stringify({
        ...createPilotDna('5-inch-racing', 55, RATES),
        rates: { ...RATES, yaw: { rcRate: 0, srate: 80, expo: 0 } },
      }),
    ];
    for (const text of cases) {
      const result = parsePilotDnaJson(text);
      expect(result.ok).toBe(false);
    }
    expect(parsePilotDnaJson('not json')).toMatchObject({ ok: false, code: 'INVALID_JSON' });
    expect(parsePilotDnaJson(cases[3] ?? '')).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    expect(parsePilotDnaJson(cases[4] ?? '')).toMatchObject({ ok: false, code: 'OUT_OF_RANGE' });
  });
});
