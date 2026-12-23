import { describe, expect, it } from 'vitest';
import { migrateDiffAll } from '../src/index.js';

/**
 * PR-15 migration matrix. Every fixture is synthetic. `0` is a real value and
 * the D-term move must never zero an active D.
 */
function diff(family: '4.5' | '2025.12', body: readonly string[]): string {
  const version = family === '4.5' ? '4.5.0' : '2025.12.0';
  return [
    '# diff all',
    '',
    '# version',
    `# Betaflight / STM32F411 (SXR411) ${version} Jan 01 2025 / 00:00:00 (abc) MSP API: 1.46`,
    '',
    ...body,
  ].join('\n');
}

const activeSet = (script: string, key: string): string[] =>
  script
    .split('\n')
    .filter((line) => line.startsWith(`set ${key} = `))
    .map((line) => line.slice(`set ${key} = `.length));

describe('migration: D-term value move 4.5 -> 2025.12+', () => {
  it('moves d_min to d_ and d to d_max when Dynamic D is on', () => {
    const result = migrateDiffAll(
      diff('4.5', ['profile 0', 'set d_min_roll = 32', 'set d_roll = 40']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.ok).toBe(true);
    expect(activeSet(result.cliScript, 'd_roll')).toEqual(['32']);
    expect(activeSet(result.cliScript, 'd_max_roll')).toEqual(['40']);
    expect(result.renamed[0]?.key).toBe('d_roll / d_max_roll');
  });

  it('keeps active D when d_min is 0 (Dynamic D off), instead of a naive swap', () => {
    const result = migrateDiffAll(
      diff('4.5', ['profile 0', 'set d_min_pitch = 0', 'set d_pitch = 38']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.ok).toBe(true);
    expect(activeSet(result.cliScript, 'd_pitch')).toEqual(['38']);
    expect(activeSet(result.cliScript, 'd_max_pitch')).toEqual(['0']);
    expect(result.renamed[0]?.message).toContain('naive swap would zero out active D');
  });

  it('does not guess when only one key of the D pair is present', () => {
    const result = migrateDiffAll(
      diff('4.5', ['profile 0', 'set d_min_yaw = 20']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.ok).toBe(true);
    expect(result.needsManualReview).toHaveLength(1);
    expect(result.needsManualReview[0]?.message).toContain('dump all');
    expect(result.cliScript).toContain('# REVIEW');
    expect(result.cliScript.split('\n').some((line) => line.startsWith('set d_min_yaw'))).toBe(false);
  });

  it('keeps profile ownership and order across profile 0 and profile 1', () => {
    const result = migrateDiffAll(
      diff('4.5', [
        'profile 0',
        'set p_roll = 50',
        'profile 1',
        'set p_roll = 60',
      ]),
      { from: '4.5', to: '2025.12' },
    );
    const script = result.cliScript;
    expect(script.indexOf('profile 0')).toBeLessThan(script.indexOf('set p_roll = 50'));
    expect(script.indexOf('set p_roll = 50')).toBeLessThan(script.indexOf('profile 1'));
    expect(script.indexOf('profile 1')).toBeLessThan(script.indexOf('set p_roll = 60'));
  });
});

describe('migration: confirmed renames, removals, defaults', () => {
  it('renames simplified_dmax_gain to simplified_d_max_gain', () => {
    const result = migrateDiffAll(
      diff('4.5', ['profile 0', 'set simplified_dmax_gain = 40']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.cliScript).toContain('set simplified_d_max_gain = 40');
    expect(result.cliScript).not.toContain('set simplified_dmax_gain = 40');
  });

  it('renames dshot_idle_value to motor_idle and keeps the default reminder', () => {
    const result = migrateDiffAll(
      diff('4.5', ['set dshot_idle_value = 550']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.cliScript).toContain('set motor_idle = 550');
    expect(result.renamed[0]?.message).toContain('550');
    expect(result.renamed[0]?.message).toContain('brushed');
  });

  it('never replaces a real zero with a documented default', () => {
    const result = migrateDiffAll(
      diff('4.5', ['set dshot_idle_value = 0', 'profile 0', 'set d_min_roll = 30', 'set d_roll = 0']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.cliScript).toContain('set motor_idle = 0');
    expect(activeSet(result.cliScript, 'd_roll')).toEqual(['30']);
    expect(activeSet(result.cliScript, 'd_max_roll')).toEqual(['0']);
  });

  it('removes debug_mode = GYRO_SCALED and sends it to manual review', () => {
    const result = migrateDiffAll(
      diff('4.5', ['set debug_mode = GYRO_SCALED']),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.removed).toHaveLength(1);
    expect(result.needsManualReview.some((item) => item.key === 'debug_mode')).toBe(true);
    expect(
      result.needsManualReview.some(
        (item) => item.key === 'debug_mode' && item.message.includes('MULTI_GYRO_SCALED'),
      ),
    ).toBe(true);
    expect(result.cliScript).toContain('# REMOVED in 2025.12+: set debug_mode = GYRO_SCALED');
    expect(result.cliScript).not.toContain('set debug_mode = MULTI_GYRO_SCALED');
    expect(result.cliScript.split('\n').some((line) => line === 'set debug_mode = GYRO_SCALED')).toBe(false);
  });

  it('reports feedforward default shifts when the keys are absent', () => {
    const result = migrateDiffAll(diff('4.5', ['profile 0', 'set p_roll = 50']), {
      from: '4.5',
      to: '2025.12',
    });
    expect(result.changedDefaultsInfo.map((item) => item.key)).toEqual([
      'feedforward_smooth_factor',
      'feedforward_averaging',
    ]);
    expect(result.changedDefaultsInfo[0]?.message).toContain('65');
    expect(result.changedDefaultsInfo[1]?.message).toContain('2_POINT');
  });

  it('warns about the jitter/transition conflict', () => {
    const result = migrateDiffAll(
      diff('4.5', [
        'profile 0',
        'set feedforward_jitter_factor = 7',
        'set feedforward_transition = 20',
      ]),
      { from: '4.5', to: '2025.12' },
    );
    expect(result.warnings.some((warning) => warning.includes('feedforward_transition = 0'))).toBe(true);
  });

  it('adds the 2026.12 reset and physical-units header warnings', () => {
    const result = migrateDiffAll(diff('4.5', ['profile 0', 'set p_roll = 50']), {
      from: '4.5',
      to: '2026.12+',
    });
    expect(result.headerWarnings.some((warning) => warning.includes('resets settings to defaults'))).toBe(true);
    expect(result.headerWarnings.some((warning) => warning.includes('physical units'))).toBe(true);
  });
});

describe('migration: source gate and reverse direction', () => {
  it('rejects a source version that does not match the selected From', () => {
    const result = migrateDiffAll(diff('2025.12', ['profile 0', 'set d_roll = 32']), {
      from: '4.5',
      to: '2025.12',
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('not the selected 4.5');
    expect(result.cliScript).toBe('');
  });

  it('rejects a missing version header', () => {
    const result = migrateDiffAll('profile 0\nset p_roll = 50', { from: '4.5', to: '2025.12' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('# version');
  });

  it('migrates 2025.12+ back to 4.5 D-term keys', () => {
    const result = migrateDiffAll(
      diff('2025.12', [
        'profile 0',
        'set d_roll = 32',
        'set d_max_roll = 40',
        'set d_pitch = 38',
        'set d_max_pitch = 0',
      ]),
      { from: '2025.12', to: '4.5' },
    );
    expect(result.ok).toBe(true);
    expect(activeSet(result.cliScript, 'd_min_roll')).toEqual(['32']);
    expect(activeSet(result.cliScript, 'd_roll')).toEqual(['40']);
    expect(activeSet(result.cliScript, 'd_min_pitch')).toEqual(['0']);
    expect(activeSet(result.cliScript, 'd_pitch')).toEqual(['38']);
  });
});
