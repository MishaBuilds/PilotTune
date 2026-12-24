import { describe, expect, it } from 'vitest';
import type { PowerHintCode } from '@pilottune/dsp-engine';
import { conductorPresetById } from '../conductor';
import {
  formatLocalizedChecklistText,
  localizeCaptureMessage,
  localizeDemoMessage,
  localizeFleetBand,
  localizeHealthMessage,
  localizeHealthThreshold,
  localizeMigrationMessage,
  localizeMigrationSection,
  localizeMode,
  localizePowerHint,
  localizePowerPresetNote,
  localizePowerPresetWarning,
  localizeProfile,
} from './dynamic';

describe('dynamic health localization', () => {
  it('maps known and dynamic messages, keeps unknown English fallback', () => {
    expect(localizeHealthMessage('Stream timestamps are not strictly increasing.', 'ru')).toBe(
      'Метки времени потока не строго возрастают.',
    );
    expect(localizeHealthMessage('Vibration spectrum unavailable: low-rate RX.', 'ru')).toBe(
      'Спектр вибраций недоступен: low-rate RX.',
    );
    expect(localizeHealthMessage('motor_poles status: unexpected-for-profile', 'ru')).toBe(
      'статус motor_poles: unexpected-for-profile',
    );
    expect(localizeHealthMessage('Unknown future check message', 'ru')).toBe(
      'Unknown future check message',
    );
    expect(localizeHealthMessage('No GyroStream available to evaluate clipping.', 'en')).toBe(
      'No GyroStream available to evaluate clipping.',
    );
  });

  it('maps thresholds and returns dash for null', () => {
    expect(localizeHealthThreshold(null, 'ru')).toBe('-');
    expect(localizeHealthThreshold('>= 0.98 in >2% of in-flight samples fails; >0.5% cautions', 'ru')).toBe(
      '>= 0.98 в >2% выборок в полёте — отказ; >0.5% — предупреждение',
    );
    expect(localizeHealthThreshold('custom threshold', 'ru')).toBe('custom threshold');
  });
});

describe('dynamic power localization', () => {
  it('maps every power hint code and keeps numbers', () => {
    expect(localizePowerHint('SAG_WITH_COMPENSATION_OFF', 'Per-cell sag is 0.21 V while vbat_sag_compensation = 0. Compensation is off; the throttle response will droop under load.', 'ru')).toContain('0.21');
    expect(localizePowerHint('SAG_WITH_COMPENSATION_OFF', 'Per-cell sag is 0.21 V while vbat_sag_compensation = 0. Compensation is off; the throttle response will droop under load.', 'ru')).toContain('Компенсация выключена');
    expect(localizePowerHint('COMPENSATION_ACTIVE', 'vbat_sag_compensation = 30 is active. It boosts throttle under sag; it does not add battery power.', 'ru')).toContain('30');
    expect(localizePowerHint('TPA_HIGH_RATE_LOW_BREAKPOINT', 'tpa_rate = 50 with tpa_breakpoint = 1300: attenuation starts early and strong. Check that it does not soften the whole throttle range.', 'ru')).toContain('50');
    expect(localizePowerHint('TPA_HIGH_RATE_LOW_BREAKPOINT', 'tpa_rate = 50 with tpa_breakpoint = 1300: attenuation starts early and strong. Check that it does not soften the whole throttle range.', 'ru')).toContain('1300');
    expect(localizePowerHint('TPA_DISABLED', 'tpa_rate = 0: TPA is disabled (0 is a valid value, not a missing one).', 'ru')).toContain('TPA');
    expect(localizePowerHint('THRUST_LINEAR_HIGH', 'thrust_linear = 60 is high: low throttle gets a large boost. Verify hover feel before raising it further.', 'ru')).toContain('60');
    expect(localizePowerHint('MISSING_CLI_VALUE', 'vbat_sag_compensation is absent from the backup; sag compensation cannot be audited.', 'ru')).toContain('нельзя проверить');
    expect(localizePowerHint('MISSING_CLI_VALUE', 'vbat_sag_compensation is absent from the backup.', 'ru')).toContain('отсутствует');
    expect(
      localizePowerHint(
        'MISSING_CLI_VALUE',
        'tpa_mode / tpa_rate / tpa_breakpoint are incomplete in the backup; TPA cannot be audited.',
        'ru',
      ),
    ).toBe('tpa_mode / tpa_rate / tpa_breakpoint неполны в бэкапе; TPA нельзя проверить.');
  });

  it('falls back to the original message when the pattern does not match', () => {
    expect(localizePowerHint('SAG_WITH_COMPENSATION_OFF' as PowerHintCode, 'unexpected text', 'ru')).toBe('unexpected text');
    expect(localizePowerHint('COMPENSATION_ACTIVE', 'unexpected text', 'ru')).toBe('unexpected text');
    expect(localizePowerHint('TPA_HIGH_RATE_LOW_BREAKPOINT', 'unexpected text', 'ru')).toBe('unexpected text');
    expect(localizePowerHint('THRUST_LINEAR_HIGH', 'unexpected text', 'ru')).toBe('unexpected text');
  });

  it('maps preset notes and warnings', () => {
    expect(localizePowerPresetNote('Full-charge ceiling for this chemistry.', 'ru')).toBe(
      'Потолок полного заряда для этой химии.',
    );
    expect(localizePowerPresetNote('Custom note', 'ru')).toBe('Custom note');
    expect(localizePowerPresetWarning('motor_poles must match the motor datasheet; a wrong value breaks RPM-filter math.', 'ru')).toContain('даташитом');
    expect(localizePowerPresetWarning('Custom warning', 'ru')).toBe('Custom warning');
  });
});

describe('dynamic migration localization', () => {
  it('maps errors, warnings, headers and row messages', () => {
    expect(localizeMigrationMessage('Source and target firmware are the same; pick a different target.', 'ru')).toContain('совпадают');
    expect(localizeMigrationMessage('Source version 4.5.1 is 4.5, not the selected 2025.12. Rules for 2025.12 were not applied.', 'ru')).toBe(
      'Версия источника 4.5.1 — это 4.5, а не выбранная 2025.12. Правила для 2025.12 не применялись.',
    );
    expect(localizeMigrationMessage('profile 0: feedforward_jitter_factor = 7 and feedforward_transition = 20 are both active. Recommended: set feedforward_transition = 0.', 'ru')).toContain('profile 0');
    expect(localizeMigrationMessage('Dynamic D was off; naive swap would zero out active D!', 'ru')).toContain('обнулила');
    expect(localizeMigrationMessage('simplified_dmax_gain belongs to the other firmware family. Check this dump and the D pair manually.', 'ru')).toBe(
      'simplified_dmax_gain относится к другому семейству прошивок. Проверьте дамп и пару D вручную.',
    );
    expect(localizeMigrationMessage('sync_gain belongs to the other firmware family. Check whether this dump is mixed-version.', 'ru')).toBe(
      'sync_gain относится к другому семейству прошивок. Проверьте, не смешан ли дамп.',
    );
    expect(localizeMigrationMessage('Carried to 4.5. Default is now OFF, not 2_POINT.', 'ru')).toContain('OFF');
    expect(localizeMigrationMessage('Unknown migration note', 'ru')).toBe('Unknown migration note');
    expect(localizeMigrationSection('all profiles', 'ru')).toBe('все профили');
    expect(localizeMigrationSection('profile 0', 'ru')).toBe('profile 0');
  });
});

describe('dynamic demo, capture, fleet and conductor localization', () => {
  it('maps demo notices and errors with fallback', () => {
    expect(localizeDemoMessage('Demo backup was rejected by the firmware gate.', 'ru')).toContain('отклонён');
    expect(localizeDemoMessage('TinyWhoop demo loaded: BF 4.5 backup + 60 Hz stick capture; tremor is disabled and CMV is degraded by design.', 'ru')).toContain('TinyWhoop');
    expect(localizeDemoMessage('Raw demo error', 'ru')).toBe('Raw demo error');
  });

  it('maps capture warnings, webhid errors and conductor notice', () => {
    expect(localizeCaptureMessage('Capture file is not valid JSON.', 'ru')).toContain('JSON');
    expect(localizeCaptureMessage('Unique stick update rate is unknown (12 polls); tremor is disabled and CMV is marked degraded.', 'ru')).toContain('12');
    expect(localizeCaptureMessage('Unique stick update rate 60.0 Hz is below 100 Hz; tremor is disabled and CMV is marked degraded.', 'ru')).toContain('60.0');
    expect(localizeCaptureMessage('WebHID permission was denied; allow the device in the browser and retry.', 'ru')).toContain('WebHID');
    expect(localizeCaptureMessage('Voice is unavailable on this device (no TTS voices). Using beeps only.', 'ru')).toContain('бипы');
    expect(localizeCaptureMessage('Other capture error', 'ru')).toBe('Other capture error');
  });

  it('maps fleet band, profile and mode labels', () => {
    expect(localizeFleetBand('frame', 'Frame / propwash', 'ru')).toBe('Рама / пропвош');
    expect(localizeFleetBand('motor', 'Motor', 'ru')).toBe('Мотор');
    expect(localizeFleetBand('other', 'Other band', 'ru')).toBe('Other band');
    expect(localizeProfile('tinywhoop-1s', 'ru')).toBe('1S TinyWhoop');
    expect(localizeProfile('custom-class', 'ru')).toBe('custom-class');
    expect(localizeMode('full-loop', 'ru')).toBe('Полный цикл');
    expect(localizeMode('stick-first', 'ru')).toBe('Stick-First (Whoop)');
    expect(localizeMode('other', 'ru')).toBe('other');
  });

  it('builds a localized Field Conductor checklist and keeps CLI tokens', () => {
    const race = conductorPresetById('race5');
    const ruText = formatLocalizedChecklistText(race, undefined, 'ru');
    expect(ruText).toContain('Тест-пак PilotTune');
    expect(ruText).toContain('Всего:');
    expect(ruText).toContain('Ховер');
    expect(ruText).toContain('diff all');
    const enText = formatLocalizedChecklistText(race, undefined, 'en');
    expect(enText).toContain('PilotTune test pack');
    expect(enText).toContain('Hover');
    expect(enText).toContain('After landing:');
    const whoop = conductorPresetById('tinywhoop1s');
    expect(formatLocalizedChecklistText(whoop, undefined, 'ru')).toContain('Безопасность:');
  });
});
