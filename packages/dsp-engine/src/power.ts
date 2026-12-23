/**
 * Power & battery-sag diagnostics (PR-16).
 *
 * Pure and deterministic: the caller supplies the raw `vbatLatest` / `vbat`
 * column, the normalized throttle column (pre- or post-curve is a caller
 * fact), an optional current column, and the CLI values it actually read.
 * Nothing is filled from a documented default: a missing CLI value is `null`
 * and stays `null` in the report. `0` is a valid CLI value everywhere.
 *
 * Raw vbat is Betaflight's centivolt interface value (0.01 V), so volts are
 * `raw / 100`. The cell count is only an estimate when
 * `force_battery_cell_count` is absent; the report says so explicitly.
 *
 * Internal resistance needs both a current channel and a verified amp scale.
 * Without them the report returns `null` and a reason; it never invents mOhm.
 */

import { linearInterpAt } from './resample.js';
import { median } from './timebase.js';
import type { ThrottleColumn } from './types.js';

/** Betaflight raw vbat unit: 0.01 V per count. */
export const VBAT_RAW_PER_VOLT = 100;

/** Standard pack sizes considered by the cell-count estimate. */
export const STANDARD_CELL_COUNTS = [1, 2, 3, 4, 6] as const;

/** Plausible per-cell window for a resting/sagging pack (LiHV max included). */
const CELL_PLAUSIBLE_MIN_V = 3.0;
const CELL_PLAUSIBLE_MAX_V = 4.35;
/** Middle of a typical 1S discharge curve, used only to rank candidates. */
const CELL_NOMINAL_V = 3.85;

export type VbatSource = 'vbatLatest' | 'vbat';
export type CurrentSource = 'amperageLatest' | 'current' | 'amperage';

export interface VbatColumn {
  readonly timeS: Float64Array;
  /** Raw centivolt values exactly as decoded from the log. */
  readonly raw: Float32Array;
  readonly source: VbatSource;
}

export interface CurrentColumn {
  readonly timeS: Float64Array;
  /** Raw current values exactly as decoded from the log. */
  readonly raw: Float32Array;
  readonly source: CurrentSource;
}

/** CLI values read by the caller; absent values stay null. */
export interface PowerCliValues {
  readonly vbatSagCompensation: number | null;
  readonly tpaMode: string | null;
  readonly tpaRate: number | null;
  readonly tpaBreakpoint: number | null;
  readonly thrustLinear: number | null;
  readonly forceBatteryCellCount: number | null;
}

export interface PowerAnalysisInput {
  readonly vbat: VbatColumn | null;
  /** Normalized 0..1 throttle. rcCommand[3] is post-throttle-curve. */
  readonly throttle: ThrottleColumn | null;
  readonly current: CurrentColumn | null;
  readonly cli: PowerCliValues;
}

export type PowerStatus = 'ok' | 'degraded' | 'insufficient-data';

export type PowerReason =
  | 'VBAT_UNAVAILABLE'
  | 'THROTTLE_UNAVAILABLE'
  | 'NO_HIGH_THROTTLE_SAMPLES'
  | 'NO_LOW_THROTTLE_SAMPLES'
  | 'CURRENT_CHANNEL_UNAVAILABLE'
  | 'CURRENT_SCALE_UNVERIFIED';

export type PowerHintCode =
  | 'SAG_WITH_COMPENSATION_OFF'
  | 'COMPENSATION_ACTIVE'
  | 'TPA_HIGH_RATE_LOW_BREAKPOINT'
  | 'TPA_DISABLED'
  | 'THRUST_LINEAR_HIGH'
  | 'MISSING_CLI_VALUE';

export interface PowerHint {
  readonly code: PowerHintCode;
  readonly severity: 'info' | 'caution';
  readonly message: string;
}

export interface PowerBin {
  /** Bin center in throttle percent: 5, 15, ... 95. */
  readonly throttlePct: number;
  /** Median pack voltage of the samples in this bin, or null when empty. */
  readonly packV: number | null;
  /** Pack median divided by the cell count, or null. */
  readonly cellV: number | null;
  readonly samples: number;
}

export type CellCountSource = 'cli' | 'estimated' | 'unavailable';

export interface PowerReport {
  readonly status: PowerStatus;
  readonly reasons: readonly PowerReason[];
  readonly sampleCount: number;
  readonly vbatSource: VbatSource | 'unavailable';
  readonly throttleSource: 'throttle' | 'unavailable';
  readonly packStartV: number | null;
  readonly packEndV: number | null;
  readonly packMinV: number | null;
  /** Low-throttle median minus high-throttle (>= 70%) median, in volts. */
  readonly sagDeltaV: number | null;
  readonly cellCount: number | null;
  readonly cellCountSource: CellCountSource;
  readonly cellMinV: number | null;
  readonly cellSagV: number | null;
  readonly bins: readonly PowerBin[];
  readonly currentAvailable: boolean;
  readonly internalResistanceMilliOhm: number | null;
  readonly internalResistanceReason:
    | 'CURRENT_CHANNEL_UNAVAILABLE'
    | 'CURRENT_SCALE_UNVERIFIED'
    | null;
  readonly cli: PowerCliValues;
  readonly hints: readonly PowerHint[];
}

/** Raw centivolts to volts. `0` stays `0`; absence is handled by the caller. */
export function rawVbatToVolts(raw: number): number {
  return raw / VBAT_RAW_PER_VOLT;
}

/**
 * Standard pack size whose per-cell voltage is plausible and closest to a
 * nominal cell. A 12.6 V start is 3S (4.2 V/cell), not a nearly-empty 4S
 * (3.15 V/cell). Null when no standard size fits.
 */
export function estimateCellCount(packV: number): number | null {
  if (!Number.isFinite(packV) || packV <= 0) return null;
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const cells of STANDARD_CELL_COUNTS) {
    const perCell = packV / cells;
    if (perCell < CELL_PLAUSIBLE_MIN_V || perCell > CELL_PLAUSIBLE_MAX_V) continue;
    const distance = Math.abs(perCell - CELL_NOMINAL_V);
    if (distance < bestDistance) {
      best = cells;
      bestDistance = distance;
    }
  }
  return best;
}

function finiteAt(values: ArrayLike<number>, index: number): number | null {
  const value = values[index];
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/** Same-grid fast path, interpolation otherwise. */
function sampleSeriesAt(
  timeS: Float64Array,
  values: ArrayLike<number>,
  targetTimeS: Float64Array,
  targetIndex: number,
): number | null {
  if (
    targetTimeS.length === timeS.length &&
    targetTimeS[0] === timeS[0] &&
    targetTimeS[targetTimeS.length - 1] === timeS[timeS.length - 1]
  ) {
    return finiteAt(values, targetIndex);
  }
  const t = targetTimeS[targetIndex];
  if (t === undefined || !Number.isFinite(t) || timeS.length === 0) return null;
  const sampled = linearInterpAt(timeS, values, t);
  return Number.isFinite(sampled) ? sampled : null;
}

export function computePowerReport(input: PowerAnalysisInput): PowerReport {
  const { vbat, throttle, current, cli } = input;
  const reasons: PowerReason[] = [];
  const hints: PowerHint[] = [];

  const currentAvailable = current !== null && current.raw.length > 0;
  const internalResistanceReason = currentAvailable
    ? ('CURRENT_SCALE_UNVERIFIED' as const)
    : ('CURRENT_CHANNEL_UNAVAILABLE' as const);

  if (!currentAvailable) reasons.push('CURRENT_CHANNEL_UNAVAILABLE');

  if (vbat === null || vbat.raw.length === 0) {
    reasons.push('VBAT_UNAVAILABLE');
    pushCliHints(hints, cli);
    return {
      status: 'insufficient-data',
      reasons,
      sampleCount: 0,
      vbatSource: 'unavailable',
      throttleSource: throttle === null ? 'unavailable' : 'throttle',
      packStartV: null,
      packEndV: null,
      packMinV: null,
      sagDeltaV: null,
      cellCount: null,
      cellCountSource: 'unavailable',
      cellMinV: null,
      cellSagV: null,
      bins: [],
      currentAvailable,
      internalResistanceMilliOhm: null,
      internalResistanceReason,
      cli,
      hints,
    };
  }

  const n = Math.min(vbat.timeS.length, vbat.raw.length);
  let packStartV: number | null = null;
  let packEndV: number | null = null;
  let packMinV: number | null = null;
  for (let i = 0; i < n; i++) {
    const raw = finiteAt(vbat.raw, i);
    if (raw === null) continue;
    const volts = rawVbatToVolts(raw);
    if (packStartV === null) packStartV = volts;
    packEndV = volts;
    packMinV = packMinV === null ? volts : Math.min(packMinV, volts);
  }

  const cellCountFromCli =
    cli.forceBatteryCellCount !== null &&
    Number.isFinite(cli.forceBatteryCellCount) &&
    cli.forceBatteryCellCount > 0
      ? Math.round(cli.forceBatteryCellCount)
      : null;
  const estimated = packStartV === null ? null : estimateCellCount(packStartV);
  const cellCount = cellCountFromCli ?? estimated;
  const cellCountSource: CellCountSource =
    cellCountFromCli !== null ? 'cli' : estimated !== null ? 'estimated' : 'unavailable';

  const binValues: number[][] = Array.from({ length: 10 }, () => []);
  const lowValues: number[] = [];
  const highValues: number[] = [];
  let sampleCount = 0;
  let throttleSource: 'throttle' | 'unavailable' = 'unavailable';

  if (throttle !== null && throttle.timeS.length > 0) {
    throttleSource = 'throttle';
    for (let i = 0; i < n; i++) {
      const raw = finiteAt(vbat.raw, i);
      if (raw === null) continue;
      const t = sampleSeriesAt(throttle.timeS, throttle.throttle, vbat.timeS, i);
      if (t === null) continue;
      const clamped = Math.min(1, Math.max(0, t));
      const volts = rawVbatToVolts(raw);
      sampleCount++;
      const bin = Math.min(9, Math.floor(clamped * 10));
      binValues[bin]!.push(volts);
      if (clamped < 0.3) lowValues.push(volts);
      if (clamped >= 0.7) highValues.push(volts);
    }
  } else {
    reasons.push('THROTTLE_UNAVAILABLE');
  }

  const bins: PowerBin[] = binValues.map((values, index) => {
    if (values.length === 0) {
      return { throttlePct: index * 10 + 5, packV: null, cellV: null, samples: 0 };
    }
    const packV = median(values);
    return {
      throttlePct: index * 10 + 5,
      packV,
      cellV: cellCount === null ? null : packV / cellCount,
      samples: values.length,
    };
  });

  let sagDeltaV: number | null = null;
  if (lowValues.length === 0) reasons.push('NO_LOW_THROTTLE_SAMPLES');
  if (highValues.length === 0) reasons.push('NO_HIGH_THROTTLE_SAMPLES');
  if (lowValues.length > 0 && highValues.length > 0) {
    sagDeltaV = median(lowValues) - median(highValues);
  }

  const cellMinV = packMinV === null || cellCount === null ? null : packMinV / cellCount;
  const cellSagV = sagDeltaV === null || cellCount === null ? null : sagDeltaV / cellCount;

  // Hints are advisory text only; none of them changes a setting.
  if (cli.vbatSagCompensation === null) {
    hints.push({
      code: 'MISSING_CLI_VALUE',
      severity: 'info',
      message: 'vbat_sag_compensation is absent from the backup; sag compensation cannot be audited.',
    });
  } else if (cli.vbatSagCompensation === 0) {
    if (cellSagV !== null && cellSagV >= 0.15) {
      hints.push({
        code: 'SAG_WITH_COMPENSATION_OFF',
        severity: 'caution',
        message: `Per-cell sag is ${cellSagV.toFixed(2)} V while vbat_sag_compensation = 0. Compensation is off; the throttle response will droop under load.`,
      });
    }
  } else {
    hints.push({
      code: 'COMPENSATION_ACTIVE',
      severity: 'info',
      message: `vbat_sag_compensation = ${cli.vbatSagCompensation} is active. It boosts throttle under sag; it does not add battery power.`,
    });
  }

  if (cli.tpaRate !== null && cli.tpaBreakpoint !== null) {
    if (cli.tpaRate === 0) {
      hints.push({
        code: 'TPA_DISABLED',
        severity: 'info',
        message: 'tpa_rate = 0: TPA is disabled (0 is a valid value, not a missing one).',
      });
    } else if (cli.tpaRate >= 50 && cli.tpaBreakpoint <= 1300) {
      hints.push({
        code: 'TPA_HIGH_RATE_LOW_BREAKPOINT',
        severity: 'info',
        message: `tpa_rate = ${cli.tpaRate} with tpa_breakpoint = ${cli.tpaBreakpoint}: attenuation starts early and strong. Check that it does not soften the whole throttle range.`,
      });
    }
  } else {
    hints.push({
      code: 'MISSING_CLI_VALUE',
      severity: 'info',
      message: 'tpa_mode / tpa_rate / tpa_breakpoint are incomplete in the backup; TPA cannot be audited.',
    });
  }

  if (cli.thrustLinear !== null && cli.thrustLinear >= 50) {
    hints.push({
      code: 'THRUST_LINEAR_HIGH',
      severity: 'info',
      message: `thrust_linear = ${cli.thrustLinear} is high: low throttle gets a large boost. Verify hover feel before raising it further.`,
    });
  }

  const status: PowerStatus =
    throttle === null || bins.every((bin) => bin.samples === 0) || sagDeltaV === null
      ? 'degraded'
      : 'ok';

  return {
    status,
    reasons,
    sampleCount,
    vbatSource: vbat.source,
    throttleSource,
    packStartV,
    packEndV,
    packMinV,
    sagDeltaV,
    cellCount,
    cellCountSource,
    cellMinV,
    cellSagV,
    bins,
    currentAvailable,
    internalResistanceMilliOhm: null,
    internalResistanceReason,
    cli,
    hints,
  };
}

function pushCliHints(hints: PowerHint[], cli: PowerCliValues): void {
  if (cli.vbatSagCompensation === null) {
    hints.push({
      code: 'MISSING_CLI_VALUE',
      severity: 'info',
      message: 'vbat_sag_compensation is absent from the backup.',
    });
  }
}
