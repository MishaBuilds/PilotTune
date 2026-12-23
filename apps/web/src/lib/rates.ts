/**
 * Read the rates and throttle-curve CLI keys out of a gated `diff all`
 * snapshot (PR-14). Pure: no store or DOM access.
 *
 * Zero rule: an expo or mid of `0` is a valid value and stays `0`; a missing
 * key is `null`, never a Betaflight default. `rates_type` is read verbatim:
 * the curve is only drawn when it is `ACTUAL`.
 */
import type { RateAxisSettings, ThrottleCurveSettings, ThrottleLimitType } from '@pilottune/stick-capture';
import {
  findCliSetting,
  parseCliSettings,
  toNumericSetting,
  type ParsedCliSetting,
  type RawCliSnapshot,
} from '@pilottune/tuner-rules';

export const RATE_AXES = ['roll', 'pitch', 'yaw'] as const;
export type RateAxis = (typeof RATE_AXES)[number];

/** Minimal snapshot shape: the raw CLI lines are all this reader needs. */
export type CliLinesSource = Pick<RawCliSnapshot, 'lines'>;

export interface ThrottleLimitReadout {
  readonly type: ThrottleLimitType;
  /** `null` when the type needs a percent that the backup does not carry. */
  readonly percent: number | null;
}

export interface RatesCliReadout {
  readonly ratesType: string | null;
  readonly axes: Readonly<Record<RateAxis, RateAxisSettings | null>>;
  readonly throttle: ThrottleCurveSettings | null;
  readonly thrHover: number | null;
  readonly throttleLimit: ThrottleLimitReadout;
}

function numeric(settings: readonly ParsedCliSetting[], key: string): number | null {
  return toNumericSetting(findCliSetting(settings, key))?.value ?? null;
}

function rawToken(settings: readonly ParsedCliSetting[], key: string): string | null {
  const setting = findCliSetting(settings, key);
  return setting === null ? null : setting.rawValue.trim();
}

function readAxis(settings: readonly ParsedCliSetting[], axis: RateAxis): RateAxisSettings | null {
  const rcRate = numeric(settings, `${axis}_rc_rate`);
  const srate = numeric(settings, `${axis}_srate`);
  const expo = numeric(settings, `${axis}_expo`);
  if (rcRate === null || srate === null || expo === null) return null;
  return { rcRate, srate, expo };
}

function readLimitType(settings: readonly ParsedCliSetting[]): ThrottleLimitType {
  const token = rawToken(settings, 'throttle_limit_type');
  return token === 'SCALE' || token === 'CLIP' ? token : 'OFF';
}

/**
 * Read rates/throttle settings. `headerRaw` is checked only for a
 * `rates_type` header field; legacy header rate fields (`rates`, `rc_rates`,
 * `rc_expo`) are a different rate system and are never mapped onto Actual
 * Rates by guesswork.
 */
export function readRatesCli(
  backup: CliLinesSource | null,
  headerRaw: Readonly<Record<string, string>> | null = null,
): RatesCliReadout {
  const settings = backup === null ? [] : parseCliSettings(backup as RawCliSnapshot);
  const thrMid = numeric(settings, 'thr_mid');
  const thrExpo = numeric(settings, 'thr_expo');
  const limitType = readLimitType(settings);
  const limitPercent = numeric(settings, 'throttle_limit_percent');
  return {
    ratesType: rawToken(settings, 'rates_type') ?? headerRaw?.['rates_type']?.trim() ?? null,
    axes: {
      roll: readAxis(settings, 'roll'),
      pitch: readAxis(settings, 'pitch'),
      yaw: readAxis(settings, 'yaw'),
    },
    throttle: thrMid !== null && thrExpo !== null ? { thrMid, thrExpo } : null,
    thrHover: numeric(settings, 'thr_hover'),
    throttleLimit: {
      type: limitType,
      percent: limitType === 'OFF' ? null : limitPercent,
    },
  };
}

/** CLI integers as Betaflight expects them (whole numbers). */
export function cliInt(value: number): number {
  return Math.round(value);
}

export function ratePreviewCliLines(axis: RateAxis, values: RateAxisSettings): string[] {
  return [
    `set ${axis}_rc_rate = ${cliInt(values.rcRate)}`,
    `set ${axis}_srate = ${cliInt(values.srate)}`,
    `set ${axis}_expo = ${cliInt(values.expo)}`,
  ];
}

export function throttlePreviewCliLines(values: ThrottleCurveSettings): string[] {
  return [`set thr_mid = ${cliInt(values.thrMid)}`, `set thr_expo = ${cliInt(values.thrExpo)}`];
}
