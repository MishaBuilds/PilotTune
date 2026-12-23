/**
 * PR-16 1S TinyWhoop preset references: chemistry ceiling, idle-key mapping
 * by firmware family, and motor-pole warnings. Synthetic, no real craft data.
 */
import { describe, expect, it } from 'vitest';
import { buildWhoopPresetReference } from '../src/power-presets.js';

describe('1S TinyWhoop preset reference', () => {
  it('uses 4.40 V/cell for LiHV and 4.30 V/cell for LiPo', () => {
    const lihv = buildWhoopPresetReference({
      chemistry: '1s-lihv-4.35',
      frame: '65mm-0702',
      family: '4.5',
    });
    const lipo = buildWhoopPresetReference({
      chemistry: '1s-lipo-4.20',
      frame: '65mm-0702',
      family: '4.5',
    });
    expect(lihv.cliLines).toContain('set vbat_max_cell_voltage = 440');
    expect(lipo.cliLines).toContain('set vbat_max_cell_voltage = 430');
    expect(lihv.checklist.map((item) => item.key)).toEqual([
      'vbat_max_cell_voltage',
      'vbat_warning_cell_voltage',
      'vbat_min_cell_voltage',
    ]);
    // Warning/min stay commented guidance, never active writes.
    expect(lihv.checklist.find((item) => item.key === 'vbat_warning_cell_voltage')?.active).toBe(false);
  });

  it('maps dshot_idle_value (4.5) vs motor_idle (2025.12+)', () => {
    const old = buildWhoopPresetReference({
      chemistry: '1s-lipo-4.20',
      frame: '75mm-0802',
      family: '4.5',
    });
    const modern = buildWhoopPresetReference({
      chemistry: '1s-lipo-4.20',
      frame: '75mm-0802',
      family: '2025.12',
    });
    expect(old.idleKey).toBe('dshot_idle_value');
    expect(old.cliLines).toContain('set dshot_idle_value = 550');
    expect(old.cliLines.some((line) => line.startsWith('set motor_idle'))).toBe(false);
    expect(modern.idleKey).toBe('motor_idle');
    expect(modern.cliLines).toContain('set motor_idle = 550');
    expect(modern.cliLines.some((line) => line.startsWith('set dshot_idle_value'))).toBe(false);
  });

  it('keeps motor_poles as a commented, datasheet-verified reminder', () => {
    const preset = buildWhoopPresetReference({
      chemistry: '1s-lihv-4.35',
      frame: '75-85mm-1002',
      family: '2026.12+',
    });
    expect(
      preset.cliLines.some((line) => line === '# set motor_poles = 12'),
    ).toBe(true);
    expect(preset.cliLines.some((line) => line === 'set motor_poles = 12')).toBe(false);
    expect(preset.cliLines.join('\n')).toContain('VERIFY ON MOTOR DATASHEET');
  });

  it('changes the reference text between frame classes', () => {
    const small = buildWhoopPresetReference({
      chemistry: '1s-lipo-4.20',
      frame: '65mm-0702',
      family: '4.5',
    });
    const large = buildWhoopPresetReference({
      chemistry: '1s-lipo-4.20',
      frame: '75-85mm-1002',
      family: '4.5',
    });
    expect(small.cliLines.join('\n')).not.toBe(large.cliLines.join('\n'));
    expect(small.title).toContain('65mm');
    expect(large.title).toContain('1002');
  });
});
