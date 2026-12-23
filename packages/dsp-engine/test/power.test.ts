/**
 * PR-16 power/sag diagnostics: binning, sag delta, honest absence, cell-count
 * estimate, and zero-safety of the CLI hints. All data is synthetic.
 */
import { describe, expect, it } from 'vitest';
import {
  computePowerReport,
  estimateCellCount,
  rawVbatToVolts,
  type PowerCliValues,
  type VbatColumn,
} from '../src/power.js';

function rampInput(options: { readonly vbat?: boolean; readonly current?: boolean } = {}) {
  const n = 100;
  const timeS = Float64Array.from({ length: n }, (_, i) => i / 1000);
  const throttle = Float32Array.from({ length: n }, (_, i) => i / (n - 1));
  const vbat: VbatColumn | null =
    options.vbat === false
      ? null
      : { timeS, raw: Float32Array.from({ length: n }, (_, i) => 1680 - 200 * (i / (n - 1))), source: 'vbatLatest' };
  const current =
    options.current === true
      ? { timeS, raw: Float32Array.from({ length: n }, () => 1000), source: 'amperageLatest' as const }
      : null;
  const cli: PowerCliValues = {
    vbatSagCompensation: 0,
    tpaMode: 'D',
    tpaRate: 65,
    tpaBreakpoint: 1350,
    thrustLinear: 0,
    forceBatteryCellCount: null,
  };
  return { vbat, throttle: { timeS, throttle }, current, cli };
}

describe('computePowerReport', () => {
  it('bins vbat against throttle percent with per-bin medians', () => {
    const report = computePowerReport(rampInput());
    expect(report.bins).toHaveLength(10);
    expect(report.bins.every((bin) => bin.samples === 10)).toBe(true);
    expect(report.bins[0]?.packV).toBeGreaterThan(report.bins[9]?.packV ?? Infinity);
    expect(report.bins[0]?.throttlePct).toBe(5);
    expect(report.bins[9]?.throttlePct).toBe(95);
    expect(report.status).toBe('ok');
    expect(report.packStartV).toBeCloseTo(16.8, 6);
    expect(report.packMinV).toBeCloseTo(14.8, 6);
  });

  it('computes sagDeltaV as low-throttle median minus high-throttle median', () => {
    const report = computePowerReport(rampInput());
    expect(report.sagDeltaV).not.toBeNull();
    expect(report.sagDeltaV ?? 0).toBeGreaterThan(1);
    expect(report.cellCount).toBe(4);
    expect(report.cellCountSource).toBe('estimated');
    expect(report.cellSagV).toBeCloseTo((report.sagDeltaV ?? 0) / 4, 6);
  });

  it('reports insufficient-data when the log has no vbat, without inventing values', () => {
    const report = computePowerReport(rampInput({ vbat: false }));
    expect(report.status).toBe('insufficient-data');
    expect(report.reasons).toContain('VBAT_UNAVAILABLE');
    expect(report.packStartV).toBeNull();
    expect(report.bins).toHaveLength(0);
  });

  it('never invents mOhm when the current channel is absent', () => {
    const report = computePowerReport(rampInput());
    expect(report.currentAvailable).toBe(false);
    expect(report.internalResistanceMilliOhm).toBeNull();
    expect(report.internalResistanceReason).toBe('CURRENT_CHANNEL_UNAVAILABLE');
  });

  it('keeps mOhm null when current exists but its scale is unverified', () => {
    const report = computePowerReport(rampInput({ current: true }));
    expect(report.currentAvailable).toBe(true);
    expect(report.internalResistanceMilliOhm).toBeNull();
    expect(report.internalResistanceReason).toBe('CURRENT_SCALE_UNVERIFIED');
  });

  it('uses force_battery_cell_count when present and marks the source', () => {
    const input = rampInput();
    const report = computePowerReport({
      ...input,
      cli: { ...input.cli, forceBatteryCellCount: 6 },
    });
    expect(report.cellCount).toBe(6);
    expect(report.cellCountSource).toBe('cli');
  });

  it('estimates the cell count from pack voltage only when needed', () => {
    expect(estimateCellCount(4.2)).toBe(1);
    expect(estimateCellCount(8.4)).toBe(2);
    expect(estimateCellCount(12.6)).toBe(3);
    expect(estimateCellCount(16.8)).toBe(4);
    expect(estimateCellCount(25.2)).toBe(6);
    expect(estimateCellCount(0)).toBeNull();
  });

  it('treats vbat_sag_compensation = 0 as a real value, not a missing one', () => {
    const report = computePowerReport(rampInput());
    expect(report.cli.vbatSagCompensation).toBe(0);
    const codes = report.hints.map((hint) => hint.code);
    expect(codes).toContain('SAG_WITH_COMPENSATION_OFF');
    expect(codes).not.toContain('MISSING_CLI_VALUE');
  });

  it('treats tpa_rate = 0 as disabled, not missing', () => {
    const input = rampInput();
    const report = computePowerReport({ ...input, cli: { ...input.cli, tpaRate: 0 } });
    const codes = report.hints.map((hint) => hint.code);
    expect(codes).toContain('TPA_DISABLED');
    expect(codes).not.toContain('TPA_HIGH_RATE_LOW_BREAKPOINT');
  });

  it('converts raw centivolts to volts and keeps 0 as 0', () => {
    expect(rawVbatToVolts(1680)).toBeCloseTo(16.8, 9);
    expect(rawVbatToVolts(0)).toBe(0);
  });
});
