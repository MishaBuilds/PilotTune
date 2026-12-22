import { describe, expect, it } from 'vitest';
import {
  applyClamp,
  capForCategory,
  formatCliNumber,
  newTopologyBudget,
  tryReserveDiscrete,
} from '../src/index.js';

function clamp(
  key: string,
  category: Parameters<typeof applyClamp>[0]['category'],
  oldNumeric: number,
  requestedNumeric: number,
  options: {
    axis?: 'roll' | 'pitch' | 'yaw' | null;
    exempt?: boolean;
    otherBoundOld?: number | null;
  } = {},
) {
  return applyClamp(
    {
      key,
      oldNumeric,
      requestedNumeric,
      category,
      axis: options.axis ?? null,
      exemptFromCap: options.exempt ?? false,
      otherBoundOld: options.otherBoundOld ?? null,
    },
    newTopologyBudget(),
  );
}

/** docs/04 section 9.2: every hard clamp row and its boundaries. */
describe('hard clamps: D family', () => {
  it('cap is min(4, max(1, 0.10 * |old|))', () => {
    expect(capForCategory('d', 40)).toBe(4);
    expect(capForCategory('d', 20)).toBe(2);
    expect(capForCategory('d', 5)).toBe(1);
    expect(capForCategory('d', 0)).toBe(1);
  });

  it('exactly at cap is not clamped', () => {
    const result = clamp('d_roll', 'd', 40, 44);
    expect(result).toEqual({ outcome: 'delta', newNumeric: 44, newToken: '44', clamped: false });
  });

  it('one step over cap is clamped toward the old value', () => {
    const result = clamp('d_roll', 'd', 40, 44.5);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(44);
    expect(result.newToken).toBe('44');
  });

  it('old = 0 uses the max(1, ...) floor: proposal 0.8 stays within it', () => {
    const result = clamp('d_roll', 'd', 0, 0.8);
    expect(result).toEqual({ outcome: 'delta', newNumeric: 0.8, newToken: '0.8', clamped: false });
  });

  it('old = 0 proposal 3 is clamped to the floor 1', () => {
    const result = clamp('d_roll', 'd', 0, 3);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newToken).toBe('1');
  });

  it('negative direction clamps toward the old value', () => {
    const result = clamp('d_roll', 'd', 40, 30);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(36);
  });

  it('decimal formatting never exceeds the cap', () => {
    // old 12.35, cap = 0.10 * 12.35 = 1.235, requested 20 -> candidate 13.585.
    const result = clamp('d_pitch', 'd', 12.35, 20);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    const cap = 1.235;
    expect(Math.abs(result.newNumeric - 12.35)).toBeLessThanOrEqual(cap + 1e-9);
    expect(result.newToken).toBe('13.585');
  });

  it('a clamped result equal to the old value emits no delta', () => {
    // old 1, requested 1.0000001: within cap, but the CLI token collapses
    // back to the old value at the allowed precision.
    const result = clamp('d_roll', 'd', 1, 1.0000001);
    expect(result).toEqual({ outcome: 'no-delta', reason: 'equals-old' });
  });
});

describe('hard clamps: feedforward numeric keys', () => {
  it('cap is min(3, max(1, 0.10 * |old|))', () => {
    expect(capForCategory('ff', 7)).toBe(1);
    expect(capForCategory('ff', 40)).toBe(3);
    expect(capForCategory('ff', 0)).toBe(1);
  });

  it('a normal proposal within cap is untouched', () => {
    const result = clamp('feedforward_boost', 'ff', 15, 16);
    expect(result).toEqual({ outcome: 'delta', newNumeric: 16, newToken: '16', clamped: false });
  });

  it('over cap clamps to old + cap', () => {
    // old 15: cap = min(3, max(1, 1.5)) = 1.5 -> candidate 16.5.
    const result = clamp('feedforward_boost', 'ff', 15, 20);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(16.5);
    expect(result.newToken).toBe('16.5');
  });

  it('old = 0 uses the floor: proposal 0.5 survives, 2 clamps to 1', () => {
    expect(clamp('feedforward_boost', 'ff', 0, 0.5)).toEqual({
      outcome: 'delta',
      newNumeric: 0.5,
      newToken: '0.5',
      clamped: false,
    });
    const clamped = clamp('feedforward_boost', 'ff', 0, 2);
    expect(clamped.outcome).toBe('delta');
    if (clamped.outcome !== 'delta') return;
    expect(clamped.newToken).toBe('1');
    expect(clamped.clamped).toBe(true);
  });

  it('the transition safety reset is exempt from the cap', () => {
    const result = clamp('feedforward_transition', 'ff', 100, 0, { exempt: true });
    expect(result).toEqual({ outcome: 'delta', newNumeric: 0, newToken: '0', clamped: false });
  });
});

describe('hard clamps: P and I gains', () => {
  it('cap is min(5, max(1, 0.08 * |old|))', () => {
    expect(capForCategory('pi', 50)).toBe(4);
    expect(capForCategory('pi', 100)).toBe(5);
    expect(capForCategory('pi', 10)).toBe(1);
    expect(capForCategory('pi', 0)).toBe(1);
  });

  it('over cap clamps to old + cap', () => {
    const result = clamp('p_roll', 'pi', 50, 60);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(54);
  });

  it('old = 0 uses the max(1, ...) floor: proposal 2 clamps to 1', () => {
    const result = clamp('p_roll', 'pi', 0, 2);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(1);
  });
});

describe('hard clamps: cutoff frequencies in Hz', () => {
  it('old > 0: cap is 0.15 * |old|; exactly at cap is not clamped', () => {
    const atCap = clamp('rpm_filter_lpf_hz', 'cutoff-hz', 100, 85);
    expect(atCap).toEqual({ outcome: 'delta', newNumeric: 85, newToken: '85', clamped: false });
  });

  it('old > 0: over cap clamps toward the old value', () => {
    const result = clamp('rpm_filter_lpf_hz', 'cutoff-hz', 100, 80);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBe(85);
  });

  it('old = 0: enable is a discrete change with no numeric cap (allowed once)', () => {
    const budget = newTopologyBudget();
    const first = applyClamp(
      {
        key: 'gyro_lowpass_hz',
        oldNumeric: 0,
        requestedNumeric: 150,
        category: 'cutoff-hz',
        axis: 'roll',
        exemptFromCap: false,
        otherBoundOld: null,
      },
      budget,
    );
    expect(first).toEqual({ outcome: 'delta', newNumeric: 150, newToken: '150', clamped: false });
    // A second discrete change on the same axis is rejected.
    const second = applyClamp(
      {
        key: 'gyro_lowpass2_hz',
        oldNumeric: 0,
        requestedNumeric: 200,
        category: 'cutoff-hz',
        axis: 'roll',
        exemptFromCap: false,
        otherBoundOld: null,
      },
      budget,
    );
    expect(second).toEqual({ outcome: 'no-delta', reason: 'discrete-budget' });
  });

  it('old = 0: an invalid (non-positive) cutoff is rejected', () => {
    const result = clamp('gyro_lowpass_hz', 'cutoff-hz', 0, -5);
    expect(result).toEqual({ outcome: 'no-delta', reason: 'invalid-value' });
  });

  it('a cutoff increase cannot combine with a discrete change on the same axis', () => {
    const budget = newTopologyBudget();
    expect(tryReserveDiscrete('roll', budget)).toBe(true);
    const result = applyClamp(
      {
        key: 'gyro_lowpass_hz',
        oldNumeric: 100,
        requestedNumeric: 115,
        category: 'cutoff-hz',
        axis: 'roll',
        exemptFromCap: false,
        otherBoundOld: null,
      },
      budget,
    );
    expect(result).toEqual({ outcome: 'no-delta', reason: 'discrete-budget' });
  });

  it('a cutoff decrease is a normal clamped change with no discrete accounting', () => {
    const budget = newTopologyBudget();
    expect(tryReserveDiscrete('roll', budget)).toBe(true);
    const result = applyClamp(
      {
        key: 'gyro_lowpass_hz',
        oldNumeric: 100,
        requestedNumeric: 80,
        category: 'cutoff-hz',
        axis: 'roll',
        exemptFromCap: false,
        otherBoundOld: null,
      },
      budget,
    );
    expect(result.outcome).toBe('delta');
  });
});

describe('hard clamps: multipliers and range bounds', () => {
  it('multiplier cap is max(0.05, 0.10 * |old|)', () => {
    expect(capForCategory('multiplier', 0.4)).toBeCloseTo(0.05);
    expect(capForCategory('multiplier', 2)).toBeCloseTo(0.2);
    expect(capForCategory('multiplier', 0)).toBeCloseTo(0.05);
  });

  it('multiplier over cap clamps to old - cap', () => {
    const result = clamp('dyn_notch_q', 'multiplier', 0.4, 0.5);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBeCloseTo(0.45);
  });

  it('multiplier old = 0 proposal 0.06 clamps to the floor 0.05', () => {
    const result = clamp('dyn_notch_q', 'multiplier', 0, 0.06);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(true);
    expect(result.newNumeric).toBeCloseTo(0.05);
  });

  it('range bounds cannot cross the paired bound', () => {
    // Lowering the max bound below the current min bound is rejected.
    const result = clamp('dyn_notch_max_hz', 'range', 80, 55, { otherBoundOld: 60 });
    expect(result).toEqual({ outcome: 'no-delta', reason: 'crosses-bound' });
  });

  it('range changes within the cap and not crossing the bound are allowed', () => {
    // old 80, cap = max(0.05, 8) = 8; requested 74 is within the cap.
    const result = clamp('dyn_notch_max_hz', 'range', 80, 74, { otherBoundOld: 60 });
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(false);
    expect(result.newNumeric).toBe(74);
  });

  it('range old = 0 uses the max(0.05, ...) floor; zero stays valid data', () => {
    const result = clamp('dyn_notch_min_hz', 'range', 0, 0.01);
    expect(result.outcome).toBe('delta');
    if (result.outcome !== 'delta') return;
    expect(result.clamped).toBe(false);
    expect(result.newNumeric).toBeCloseTo(0.01);
  });
});

describe('CLI number formatting', () => {
  it('zero formats as "0", never as "0.0" or "-0"', () => {
    expect(formatCliNumber(0)).toBe('0');
    expect(formatCliNumber(-0)).toBe('0');
  });

  it('shortest exact representation wins', () => {
    expect(formatCliNumber(44)).toBe('44');
    expect(formatCliNumber(0.8)).toBe('0.8');
    expect(formatCliNumber(13.585)).toBe('13.585');
  });
});
