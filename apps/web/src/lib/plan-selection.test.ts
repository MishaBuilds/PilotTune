import type { SettingDelta } from '@pilottune/tuner-rules';
import { describe, expect, it } from 'vitest';
import { dependentWarnings } from './plan-selection.js';

function delta(key: string, newValue: string): SettingDelta {
  return {
    key,
    oldValue: '1',
    newValue,
    oldNumeric: 1,
    newNumeric: Number(newValue),
    reasonCode: 'PROFILE_WEIGHT_DECISION',
    confidence: 0.5,
    riskLevel: 'low',
    clamped: false,
    requestedValue: null,
    evidence: [],
  };
}

describe('selective recommendation dependencies', () => {
  const deltas = [delta('feedforward_jitter_factor', '12'), delta('feedforward_transition', '0')];

  it('warns when the transition safety reset is unchecked but jitter stays', () => {
    const warnings = dependentWarnings(deltas, new Set(['feedforward_jitter_factor']));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('feedforward_transition = 0');
  });

  it('stays quiet when both are selected or the companion is not a reset', () => {
    expect(
      dependentWarnings(deltas, new Set(['feedforward_jitter_factor', 'feedforward_transition'])),
    ).toEqual([]);
    expect(
      dependentWarnings([delta('feedforward_jitter_factor', '12'), delta('feedforward_transition', '5')], new Set(['feedforward_jitter_factor'])),
    ).toEqual([]);
  });
});
