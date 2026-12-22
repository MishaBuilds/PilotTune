/**
 * HardwareAudit builder (docs/03-DATA-CONTRACTS.md section 2.2).
 * `motor_poles` is read from the backup, never assumed. Profile expectations
 * are advisory context: typical 14 for 5-inch builds, 12 for 0702/0802
 * TinyWhoop motors. An unexpected value is a reviewable flag, not proof of a
 * fault.
 */
import { findCliSetting, parseCliSettings, toNumericSetting } from './cli-settings.js';
import type {
  CliIssue,
  CraftProfile,
  HardwareAudit,
  MotorPolesStatus,
  RawCliBackup,
} from './types.js';

export const MOTOR_POLES_KEY = 'motor_poles';

/** Advisory expected pole counts per profile; null when the profile gives no hint. */
export const EXPECTED_MOTOR_POLES: Readonly<Record<CraftProfile, number | null>> = {
  '5-inch-racing': 14,
  '5-inch-freestyle': 14,
  'tinywhoop-1s': 12,
  unknown: null,
};

export function buildHardwareAudit(backup: RawCliBackup, profile: CraftProfile): HardwareAudit {
  const settings = parseCliSettings(backup);
  const setting = findCliSetting(settings, MOTOR_POLES_KEY);
  const numeric = toNumericSetting(setting);
  const expected = EXPECTED_MOTOR_POLES[profile];
  const issues: CliIssue[] = [];
  let status: MotorPolesStatus;
  if (setting === null) {
    status = 'missing';
    issues.push({
      code: 'MISSING_CLI_KEY',
      key: MOTOR_POLES_KEY,
      rawValue: null,
      message: 'motor_poles is absent from the diff all backup',
    });
  } else if (numeric === null) {
    // Present but not a finite number: unusable for the typed view.
    status = 'missing';
    issues.push({
      code: 'NON_NUMERIC_CLI_VALUE',
      key: MOTOR_POLES_KEY,
      rawValue: setting.rawValue,
      message: `motor_poles token "${setting.rawValue}" is not a finite number`,
    });
  } else if (expected === null) {
    status = 'unknown-profile';
  } else if (numeric.value === expected) {
    status = 'ok';
  } else {
    status = 'unexpected-for-profile';
  }
  return {
    motorPoles: numeric,
    expectedMotorPoles: expected,
    motorPolesStatus: status,
    issues,
  };
}
