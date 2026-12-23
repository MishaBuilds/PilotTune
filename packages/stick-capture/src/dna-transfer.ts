/**
 * Pilot DNA transfer (PR-17): carry Actual Rates from one quad class and
 * camera angle to another.
 *
 * The camera-angle part uses the flat coordinated-turn projection:
 * for a turn rate Omega about the world vertical with camera uptilt alpha,
 * the camera-frame components are `roll = Omega * sin(alpha)` and
 * `yaw = Omega * cos(alpha)`. Keeping the same turn rate, the yaw component
 * scales by `cos(alpha2) / cos(alpha1)`.
 *
 * [VERIFY] V-7: this geometry is exact only for a flat coordinated turn. It
 * is a starting point, not a substitute for how a build feels in the air.
 * Angles are clamped to [5, 75] degrees for the formula, and the yaw scale is
 * clamped to a safe corridor; both clamps are reported, never hidden.
 *
 * No hidden class magic: the class labels are metadata, and every rate change
 * comes from the explicit `centerScale` / `maxScale` multipliers (default 1).
 *
 * Zero rule: `expo = 0` is a valid value and is preserved.
 */
import type { RateAxisSettings } from './curves.js';

export const DNA_VERIFY_ID = 'V-7' as const;

export const DNA_ANGLE_MIN_DEG = 5;
export const DNA_ANGLE_MAX_DEG = 75;
export const YAW_SCALE_MIN = 0.6;
export const YAW_SCALE_MAX = 1.8;
export const DEFAULT_TILT_BLEND = 0.5;

export type DnaAxis = 'roll' | 'pitch' | 'yaw';
export const DNA_AXES: readonly DnaAxis[] = ['roll', 'pitch', 'yaw'];

export type DroneClass = '5-inch-racing' | '5-inch-freestyle' | 'tinywhoop-1s';
export const DRONE_CLASSES: readonly DroneClass[] = [
  '5-inch-racing',
  '5-inch-freestyle',
  'tinywhoop-1s',
];

/** One axis of Actual Rates; `expo` is percent and `0` is valid. */
export type DnaAxisRates = RateAxisSettings;
export type DnaRates = Readonly<Record<DnaAxis, DnaAxisRates>>;

export interface DnaTransferInput {
  readonly source: DnaRates;
  readonly sourceClass: DroneClass;
  readonly sourceCameraAngleDeg: number;
  readonly targetClass: DroneClass;
  readonly targetCameraAngleDeg: number;
  /** 0 = pure copy, 1 = full physical yaw correction, default 0.5. */
  readonly tiltCompensationBlend?: number;
  /** Explicit center sensitivity multiplier, `rcRate *= centerScale`. Default 1. */
  readonly centerScale?: number;
  /** Explicit max rate multiplier, `srate *= maxScale`. Default 1. */
  readonly maxScale?: number;
}

export interface DnaTransferResult {
  readonly target: DnaRates;
  /** Physical yaw factor before blending, from the camera-angle geometry. */
  readonly yawScaleRaw: number;
  /** Yaw factor actually applied after blending and the safety corridor. */
  readonly yawScale: number;
  /** True when the yaw factor hit `[YAW_SCALE_MIN, YAW_SCALE_MAX]`. */
  readonly clamped: boolean;
  readonly tiltBlend: number;
  /** Source angle actually used in the formula (clamped). */
  readonly sourceAngleUsedDeg: number;
  /** Target angle actually used in the formula (clamped). */
  readonly targetAngleUsedDeg: number;
  readonly centerScale: number;
  readonly maxScale: number;
  readonly warnings: readonly string[];
  readonly verifyId: typeof DNA_VERIFY_ID;
}

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function clampDeg(value: number): number {
  return clamp(value, DNA_ANGLE_MIN_DEG, DNA_ANGLE_MAX_DEG);
}

function cliInt(value: number, name: string): number {
  return clamp(Math.round(finite(value, name)), 1, 200);
}

function cliExpo(value: number, name: string): number {
  return clamp(Math.round(finite(value, name)), 0, 100);
}

/**
 * Yaw multiplier for moving the camera uptilt from `sourceDeg` to
 * `targetDeg` at the same turn rate: `cos(target) / cos(source)`.
 * Both angles are clamped to [5, 75] degrees first.
 */
export function cameraYawScale(sourceDeg: number, targetDeg: number): number {
  const a1 = (clampDeg(finite(sourceDeg, 'sourceCameraAngleDeg')) * Math.PI) / 180;
  const a2 = (clampDeg(finite(targetDeg, 'targetCameraAngleDeg')) * Math.PI) / 180;
  return Math.cos(a2) / Math.cos(a1);
}

function readAxis(rates: DnaRates, axis: DnaAxis): DnaAxisRates {
  const value = rates[axis];
  return {
    rcRate: finite(value.rcRate, `${axis}_rc_rate`),
    srate: finite(value.srate, `${axis}_srate`),
    expo: finite(value.expo, `${axis}_expo`),
  };
}

/**
 * Transfer Actual Rates to the target class and camera angle.
 *
 * Throws `RangeError` on a non-finite rate or multiplier. Angles, the blend
 * and the yaw factor are clamped and reported in the result.
 */
export function transferPilotDna(input: DnaTransferInput): DnaTransferResult {
  const tiltBlend = clamp(
    finite(input.tiltCompensationBlend ?? DEFAULT_TILT_BLEND, 'tiltCompensationBlend'),
    0,
    1,
  );
  const centerScale = finite(input.centerScale ?? 1, 'centerScale');
  const maxScale = finite(input.maxScale ?? 1, 'maxScale');
  if (centerScale < 0) throw new RangeError('centerScale must be >= 0');
  if (maxScale < 0) throw new RangeError('maxScale must be >= 0');

  const sourceAngleUsedDeg = clampDeg(finite(input.sourceCameraAngleDeg, 'sourceCameraAngleDeg'));
  const targetAngleUsedDeg = clampDeg(finite(input.targetCameraAngleDeg, 'targetCameraAngleDeg'));
  const yawScaleRaw = cameraYawScale(sourceAngleUsedDeg, targetAngleUsedDeg);
  const blended = 1 + tiltBlend * (yawScaleRaw - 1);
  const yawScale = clamp(blended, YAW_SCALE_MIN, YAW_SCALE_MAX);
  const clamped = yawScale !== blended;

  const warnings: string[] = [];
  if (
    clampDeg(input.sourceCameraAngleDeg) !== input.sourceCameraAngleDeg ||
    clampDeg(input.targetCameraAngleDeg) !== input.targetCameraAngleDeg
  ) {
    warnings.push(
      `Camera angle clamped to [${DNA_ANGLE_MIN_DEG}, ${DNA_ANGLE_MAX_DEG}] degrees for the projection formula.`,
    );
  }
  if (clamped) {
    warnings.push(
      `Yaw scale ${blended.toFixed(3)} clamped to [${YAW_SCALE_MIN}, ${YAW_SCALE_MAX}].`,
    );
  }

  const target = {} as Record<DnaAxis, DnaAxisRates>;
  for (const axis of DNA_AXES) {
    const source = readAxis(input.source, axis);
    const axisYawScale = axis === 'yaw' ? yawScale : 1;
    const rcRate = cliInt(source.rcRate * centerScale * axisYawScale, `${axis}_rc_rate`);
    const srate = cliInt(source.srate * maxScale * axisYawScale, `${axis}_srate`);
    target[axis] = { rcRate, srate, expo: cliExpo(source.expo, `${axis}_expo`) };
    if (srate < rcRate) {
      warnings.push(
        `${axis}_srate (${srate}) < ${axis}_rc_rate (${rcRate}): max rate is below center sensitivity, so Betaflight drops stick movement to 0.`,
      );
    }
  }

  return {
    target,
    yawScaleRaw,
    yawScale,
    clamped,
    tiltBlend,
    sourceAngleUsedDeg,
    targetAngleUsedDeg,
    centerScale,
    maxScale,
    warnings,
    verifyId: DNA_VERIFY_ID,
  };
}

// ---------- portable PilotDnaV1 JSON ----------

export interface PilotDnaV1 {
  readonly schema: 'PilotDnaV1';
  readonly schemaVersion: 1;
  readonly sourceClass: DroneClass;
  readonly cameraAngleDeg: number;
  readonly rates: DnaRates;
}

export type PilotDnaErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_SCHEMA'
  | 'INVALID_FIELD'
  | 'OUT_OF_RANGE';

export type PilotDnaParseResult =
  | { readonly ok: true; readonly dna: PilotDnaV1 }
  | { readonly ok: false; readonly code: PilotDnaErrorCode; readonly message: string };

export function createPilotDna(
  sourceClass: DroneClass,
  cameraAngleDeg: number,
  rates: DnaRates,
): PilotDnaV1 {
  return {
    schema: 'PilotDnaV1',
    schemaVersion: 1,
    sourceClass,
    cameraAngleDeg: finite(cameraAngleDeg, 'cameraAngleDeg'),
    rates,
  };
}

/** Stable, human-readable JSON. No raw log or backup text is embedded. */
export function encodePilotDnaJson(dna: PilotDnaV1): string {
  return JSON.stringify(dna, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function intInRange(value: unknown, lo: number, hi: number): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value < lo || value > hi) return null;
  return value;
}

function parseAxis(value: unknown, axis: string): DnaAxisRates | string {
  if (!isRecord(value) || !hasExactKeys(value, ['rcRate', 'srate', 'expo'])) {
    return `${axis}: expected exactly rcRate, srate, expo.`;
  }
  const rcRate = intInRange(value.rcRate, 1, 200);
  const srate = intInRange(value.srate, 1, 200);
  const expo = intInRange(value.expo, 0, 100);
  if (rcRate === null) return `${axis}_rc_rate must be an integer in 1..200.`;
  if (srate === null) return `${axis}_srate must be an integer in 1..200.`;
  if (expo === null) return `${axis}_expo must be an integer in 0..100.`;
  return { rcRate, srate, expo };
}

/**
 * Strict PilotDnaV1 reader: exact keys only, integers in CLI ranges, no
 * unknown fields, no defaults for missing values.
 */
export function parsePilotDnaJson(text: string): PilotDnaParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'INVALID_JSON', message: 'Not valid JSON.' };
  }
  if (
    !isRecord(parsed) ||
    !hasExactKeys(parsed, ['schema', 'schemaVersion', 'sourceClass', 'cameraAngleDeg', 'rates'])
  ) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      message: 'Expected exactly schema, schemaVersion, sourceClass, cameraAngleDeg, rates.',
    };
  }
  if (parsed.schema !== 'PilotDnaV1' || parsed.schemaVersion !== 1) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA',
      message: 'schema must be PilotDnaV1 and schemaVersion must be 1.',
    };
  }
  if (
    typeof parsed.sourceClass !== 'string' ||
    !(DRONE_CLASSES as readonly string[]).includes(parsed.sourceClass)
  ) {
    return {
      ok: false,
      code: 'INVALID_FIELD',
      message: `sourceClass must be one of ${DRONE_CLASSES.join(', ')}.`,
    };
  }
  if (typeof parsed.cameraAngleDeg !== 'number' || !Number.isFinite(parsed.cameraAngleDeg)) {
    return { ok: false, code: 'INVALID_FIELD', message: 'cameraAngleDeg must be a finite number.' };
  }
  if (parsed.cameraAngleDeg < 0 || parsed.cameraAngleDeg > 90) {
    return { ok: false, code: 'OUT_OF_RANGE', message: 'cameraAngleDeg must be in 0..90.' };
  }
  const rates = parsed.rates;
  if (!isRecord(rates) || !hasExactKeys(rates, ['roll', 'pitch', 'yaw'])) {
    return {
      ok: false,
      code: 'INVALID_FIELD',
      message: 'rates must contain exactly roll, pitch, yaw.',
    };
  }
  const axes = {} as Record<DnaAxis, DnaAxisRates>;
  for (const axis of DNA_AXES) {
    const result = parseAxis(rates[axis], axis);
    if (typeof result === 'string') {
      return { ok: false, code: 'OUT_OF_RANGE', message: result };
    }
    axes[axis] = result;
  }
  return {
    ok: true,
    dna: {
      schema: 'PilotDnaV1',
      schemaVersion: 1,
      sourceClass: parsed.sourceClass as DroneClass,
      cameraAngleDeg: parsed.cameraAngleDeg,
      rates: axes,
    },
  };
}
