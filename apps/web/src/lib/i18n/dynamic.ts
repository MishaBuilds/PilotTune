/**
 * Localized display of dynamic messages that originate in the shared
 * packages. Packages keep their stable English strings and codes; this layer
 * maps known ones to typed EN/RU keys and falls back to the original English
 * text for anything unknown so the UI never crashes or drops a diagnostic.
 */
import type { PowerHintCode } from '@pilottune/dsp-engine';
import {
  clampStepDuration,
  formatConductorClock,
  type ConductorPreset,
} from '../conductor';
import { translate, type Locale, type MessageKey } from '../i18n';

const HEALTH_MESSAGES: Readonly<Record<string, MessageKey>> = {
  'No stream timestamps available to verify signal validity.':
    'health.msg.noTimestampsForValidity',
  'Stream timestamps are not strictly increasing.': 'health.msg.nonMonotonicTimestamps',
  'Parse evidence unavailable; frame validity cannot be verified.':
    'health.msg.parseEvidenceUnavailable',
  'More than 10% of frames are malformed.': 'health.msg.tooManyMalformed',
  'Minor parse issues present in the log.': 'health.msg.minorParseIssues',
  'Timestamps are monotonic and no parse issues were recorded.':
    'health.msg.timestampsClean',
  'No stream timeline available to measure log dropouts.':
    'health.msg.noTimelineForDropouts',
  'No valid frame intervals to measure dropouts.': 'health.msg.noValidIntervals',
  'A log gap longer than 1.0 s was found.': 'health.msg.gapOver1s',
  'Lost-time share exceeds 5%.': 'health.msg.lostTimeOver5',
  'Lost-time share exceeds 0.5%.': 'health.msg.lostTimeOver05',
  'No significant log dropouts detected.': 'health.msg.noDropouts',
  'No GyroStream available to evaluate clipping.': 'health.msg.noGyroForClipping',
  'Gyro full scale is missing or unverified (V-8); clipping cannot be evaluated.':
    'health.msg.gyroScaleUnverified',
  'No in-flight samples available to evaluate clipping.':
    'health.msg.noInFlightClippingSamples',
  'Gyro saturation in more than 0.1% of in-flight samples.':
    'health.msg.gyroSaturation',
  'At least one in-flight gyro sample reached the clipping threshold.':
    'health.msg.gyroSampleAtClip',
  'No in-flight gyro sample reached the clipping threshold.':
    'health.msg.noGyroSampleAtClip',
  'No MotorStream available (V-8 motor normalization unverified or absent).':
    'health.msg.noMotorStreamSat',
  'No in-flight motor samples available.': 'health.msg.noInFlightMotorSamples',
  'Motor outputs at or above 0.98 in more than 2% of in-flight samples.':
    'health.msg.motorSatOver2',
  'Motor outputs at or above 0.98 in more than 0.5% of in-flight samples.':
    'health.msg.motorSatOver05',
  'Motor outputs stay below the saturation threshold in flight.':
    'health.msg.motorBelowSat',
  'Hover is labeled but no MotorStream is available.': 'health.msg.hoverNoMotorStream',
  'Confirmed Hover time is below 1.0 s.': 'health.msg.hoverTooShort',
  'No motor samples inside the confirmed Hover segments.':
    'health.msg.hoverNoMotorSamples',
  'Per-motor mean spread in Hover reaches the failure threshold.':
    'health.msg.motorImbalanceFail',
  'Per-motor mean spread in Hover reaches the caution threshold.':
    'health.msg.motorImbalanceCaution',
  'Per-motor means in Hover are balanced.': 'health.msg.motorImbalanceOk',
  'No GyroStream available to evaluate vibration.': 'health.msg.noGyroForVibration',
  'Band RMS exceeds 500 deg/s on at least one axis.': 'health.msg.vibrationRmsFail',
  'Band RMS exceeds 200 deg/s on at least one axis.': 'health.msg.vibrationRmsCaution',
  'A narrowband peak with at least 12 dB prominence was found.':
    'health.msg.vibrationPeak',
  'Vibration band RMS and peak prominence stay within thresholds.':
    'health.msg.vibrationOk',
  'motor_poles matches the profile expectation.': 'health.msg.motorPolesMatches',
  'motor_poles differs from the profile expectation; review before RPM-filter advice.':
    'health.msg.motorPolesDiffers',
  'Profile unknown; no motor_poles expectation can be compared.':
    'health.msg.motorPolesUnknownProfile',
  'motor_poles is missing from the hardware audit.': 'health.msg.motorPolesMissing',
  'motor_poles matches the profile hint': 'health.msg.motorPolesMatchesHint',
};

const HEALTH_THRESHOLDS: Readonly<Record<string, MessageKey>> = {
  'non-monotonic time or >10% malformed frames fails': 'health.threshold.signalValidity',
  '> 10% malformed frames fails': 'health.threshold.signalValidityMalformed',
  'any parse issue is a caution': 'health.threshold.signalValidityIssue',
  'gap > max(100 ms, 10x median interval); >5% lost time or any gap >1.0 s fails':
    'health.threshold.logDropouts',
  '>= 0.98 x full scale in >0.1% of in-flight samples fails; any sample cautions':
    'health.threshold.gyroClipping',
  '>= 0.98 in >2% of in-flight samples fails; >0.5% cautions':
    'health.threshold.motorSaturation',
  'per-motor mean spread over confirmed Hover (>=1 s total): >=0.15 fails, >=0.08 cautions':
    'health.threshold.motorImbalance',
  '40 Hz-0.45 fs RMS >500 deg/s fails; >200 deg/s or peak prominence >=12 dB cautions':
    'health.threshold.vibration',
  'missing = insufficient-data; mismatch vs profile expectation = caution':
    'health.threshold.motorPoles',
};

/** Health check diagnostic text, mapped by stable English source message. */
export function localizeHealthMessage(message: string, locale?: Locale): string {
  const direct = HEALTH_MESSAGES[message];
  if (direct !== undefined) return translate(direct, undefined, locale);
  const vibration = /^Vibration spectrum unavailable: (.+)\.$/.exec(message);
  if (vibration !== null) {
    return translate('health.msg.vibrationUnavailable', { reasons: vibration[1] ?? '' }, locale);
  }
  const poles = /^motor_poles status: (.+)$/.exec(message);
  if (poles !== null) {
    return translate('health.msg.motorPolesStatus', { status: poles[1] ?? '' }, locale);
  }
  return message;
}

/** Health check threshold text, mapped by stable English source threshold. */
export function localizeHealthThreshold(threshold: string | null, locale?: Locale): string {
  if (threshold === null) return '-';
  const key = HEALTH_THRESHOLDS[threshold];
  return key === undefined ? threshold : translate(key, undefined, locale);
}

const POWER_HINTS: Readonly<Partial<Record<PowerHintCode, MessageKey>>> = {
  MISSING_CLI_VALUE: 'power.hint.missingSagComp',
  SAG_WITH_COMPENSATION_OFF: 'power.hint.sagWithCompOff',
  COMPENSATION_ACTIVE: 'power.hint.compActive',
  TPA_DISABLED: 'power.hint.tpaDisabled',
  TPA_HIGH_RATE_LOW_BREAKPOINT: 'power.hint.tpaHighRate',
  THRUST_LINEAR_HIGH: 'power.hint.thrustLinearHigh',
};

/** Power / battery-sag hint text, choosing the template by stable code. */
export function localizePowerHint(
  code: PowerHintCode,
  message: string,
  locale?: Locale,
): string {
  if (code === 'MISSING_CLI_VALUE') {
    if (message.includes('tpa_')) {
      return translate('power.hint.tpaIncomplete', undefined, locale);
    }
    const key: MessageKey = message.includes('cannot be audited')
      ? 'power.hint.missingSagComp'
      : 'power.hint.missingSagCompShort';
    return translate(key, undefined, locale);
  }
  const key = POWER_HINTS[code];
  if (key === undefined) return message;
  if (code === 'SAG_WITH_COMPENSATION_OFF') {
    const match = /Per-cell sag is ([0-9.]+) V/.exec(message);
    return match === null
      ? message
      : translate(key, { sag: match[1] ?? '' }, locale);
  }
  if (code === 'COMPENSATION_ACTIVE') {
    const match = /vbat_sag_compensation = (-?[0-9.]+) is active/.exec(message);
    return match === null ? message : translate(key, { value: match[1] ?? '' }, locale);
  }
  if (code === 'TPA_HIGH_RATE_LOW_BREAKPOINT') {
    const match = /tpa_rate = (-?[0-9.]+) with tpa_breakpoint = (-?[0-9.]+)/.exec(message);
    return match === null
      ? message
      : translate(key, { rate: match[1] ?? '', breakpoint: match[2] ?? '' }, locale);
  }
  if (code === 'THRUST_LINEAR_HIGH') {
    const match = /thrust_linear = (-?[0-9.]+) is high/.exec(message);
    return match === null ? message : translate(key, { value: match[1] ?? '' }, locale);
  }
  return translate(key, undefined, locale);
}

const PRESET_NOTES: Readonly<Record<string, MessageKey>> = {
  'Full-charge ceiling for this chemistry.': 'power.note.maxCell',
  'Conservative 1S warning under sag; review before enabling.': 'power.note.warningCell',
  'Conservative 1S floor; review before enabling.': 'power.note.minCell',
};

const PRESET_WARNINGS: Readonly<Record<string, MessageKey>> = {
  '1S voltage sags hard under load: 3.5 V/cell can appear at hover. Treat the warning/min values as starting points.':
    'power.warn.voltageSag1s',
  'motor_poles must match the motor datasheet; a wrong value breaks RPM-filter math.':
    'power.warn.motorPoles',
};

export function localizePowerPresetNote(note: string, locale?: Locale): string {
  const key = PRESET_NOTES[note];
  return key === undefined ? note : translate(key, undefined, locale);
}

export function localizePowerPresetWarning(warning: string, locale?: Locale): string {
  const key = PRESET_WARNINGS[warning];
  return key === undefined ? warning : translate(key, undefined, locale);
}

const MIGRATION_MESSAGES: Readonly<Record<string, MessageKey>> = {
  'Source and target firmware are the same; pick a different target.':
    'migration.error.sameTarget',
  'Only BF 4.5 <-> 2025.12/2026.12+ migration is supported.':
    'migration.error.unsupportedPair',
  'No `# version` header found. Paste the full `diff all` output so the source firmware can be checked.':
    'migration.error.noVersionHeader',
  'The source contained `save`; it was removed. Paste, review, then save yourself.':
    'migration.warn.saveRemoved',
  'Upgrading to 2026.12 resets settings to defaults. Re-apply this script after the upgrade.':
    'migration.header.upgrade2026',
  'The 2026.12 PID tab shows physical units, not raw CLI values. Do not confuse the two ([VERIFY] raw CLI mapping).':
    'migration.header.pidUnits',
  'D-term values were moved (not just renamed). Review every d_* / d_max_* line.':
    'migration.header.dMovedForward',
  'D-term values were moved back to the 4.5 d_min_* / d_* layout. Review every line.':
    'migration.header.dMovedBack',
  'Dynamic D was off; naive swap would zero out active D!': 'migration.msg.dynamicDOff',
  'Base D (floor) moves to d_*; peak D moves to d_max_*.': 'migration.msg.baseFloorToD',
  'D Max was off; the active D stays in d_* and is not zeroed.': 'migration.msg.dMaxOff',
  'Base D (floor) moves to d_min_*; D Max moves to d_*.': 'migration.msg.baseFloorToDMin',
  'debug_mode = GYRO_SCALED was removed in 2025.12+.': 'migration.msg.debugRemoved',
  'GYRO_SCALED no longer exists. In 2025.12+ MULTI_GYRO_SCALED is the replacement; it is not substituted automatically, so review it manually.':
    'migration.msg.gyroScaledReplacement',
  'Gyro/board alignment and runtime alignment are [VERIFY] across families. Confirm the physical orientation after the upgrade.':
    'migration.msg.alignmentVerify',
  'Key renamed between families.': 'migration.msg.renamedFamilies',
  'Renamed. Default 550 (700 on brushed) applies only when the key is absent; the pasted value is kept.':
    'migration.msg.renamedIdle',
  'Unexpected D key for this firmware family; not migrated.': 'migration.msg.unexpectedDKey',
  'Only one key of the D pair is in the diff. The other may equal its default and be omitted. Run `dump all` or check the D pair by hand.':
    'migration.msg.incompleteDPair',
  'Incomplete D pair; run `dump all` or verify both D values manually.':
    'migration.msg.incompleteDPairReview',
  'The D pair is not a finite non-negative number. Nothing was migrated.':
    'migration.msg.invalidDPair',
  'Non-numeric or negative D value; not migrated.': 'migration.msg.nonNumericD',
  'Unexpected key for this firmware family; not renamed.': 'migration.msg.unexpectedKey',
  'Default changed from 25 (4.5) to 65 (2025.12+).':
    'migration.msg.defaultSmooth45ToModern',
  'Default changed from OFF (4.5) to 2_POINT (2025.12+).':
    'migration.msg.defaultAveraging45ToModern',
  'Default changed from 65 (2025.12+) to 25 (4.5).':
    'migration.msg.defaultSmoothModernTo45',
  'Default changed from 2_POINT (2025.12+) to OFF (4.5).':
    'migration.msg.defaultAveragingModernTo45',
  'Carried from 4.5. Default is now 65, not 25.': 'migration.msg.carriedFrom45Smooth',
  'Carried from 4.5. Default is now 2_POINT, not OFF.':
    'migration.msg.carriedFrom45Averaging',
  'Carried to 4.5. Default is now 25, not 65.': 'migration.msg.carriedTo45Smooth',
  'Carried to 4.5. Default is now OFF, not 2_POINT.':
    'migration.msg.carriedTo45Averaging',
};

/** Migration error, warning, header or row message by stable source text. */
export function localizeMigrationMessage(message: string, locale?: Locale): string {
  const direct = MIGRATION_MESSAGES[message];
  if (direct !== undefined) return translate(direct, undefined, locale);
  const family = /^Source version (.+) is (.+), not the selected (.+)\. Rules for .+ were not applied\.$/.exec(
    message,
  );
  if (family !== null) {
    return translate(
      'migration.error.sourceFamily',
      { version: family[1] ?? '', family: family[2] ?? '', from: family[3] ?? '' },
      locale,
    );
  }
  const conflict = /^(.+): feedforward_jitter_factor = (.+) and feedforward_transition = (.+) are both active\. Recommended: set feedforward_transition = 0\.$/.exec(
    message,
  );
  if (conflict !== null) {
    return translate(
      'migration.warn.feedforwardConflict',
      { section: conflict[1] ?? '', jitter: conflict[2] ?? '', transition: conflict[3] ?? '' },
      locale,
    );
  }
  const wrongDPair = /^(\S+) belongs to the other firmware family\. Check this dump and the D pair manually\.$/.exec(
    message,
  );
  if (wrongDPair !== null) {
    return translate('migration.msg.wrongFamilyDPair', { key: wrongDPair[1] ?? '' }, locale);
  }
  const wrongKey = /^(\S+) belongs to the other firmware family\. Check whether this dump is mixed-version\.$/.exec(
    message,
  );
  if (wrongKey !== null) {
    return translate('migration.msg.wrongFamilyKey', { key: wrongKey[1] ?? '' }, locale);
  }
  return message;
}

export function localizeMigrationSection(section: string, locale?: Locale): string {
  return section === 'all profiles' ? translate('migration.allProfiles', undefined, locale) : section;
}

const DEMO_MESSAGES: Readonly<Record<string, MessageKey>> = {
  'Demo backup was rejected by the firmware gate.': 'demo.error.backupRejected',
  'Demo log did not parse; see the log panel for the diagnostic.': 'demo.error.logNotParsed',
  '5-inch race demo loaded: paired backup + binary log, scripted demo labels, worker analysis running.':
    'demo.notice.raceLoaded',
  'Demo stick capture is not valid JSON.': 'demo.error.stickNotJson',
  'TinyWhoop demo loaded: BF 4.5 backup + 60 Hz stick capture; tremor is disabled and CMV is degraded by design.':
    'demo.notice.whoopLoaded',
};

export function localizeDemoMessage(message: string, locale?: Locale): string {
  const key = DEMO_MESSAGES[message];
  return key === undefined ? message : translate(key, undefined, locale);
}

const CAPTURE_MESSAGES: Readonly<Record<string, MessageKey>> = {
  'Capture file is not valid JSON.': 'capture.errorInvalidJson',
  'WebHID is not available in this browser; use the Gamepad adapter or import a capture JSON.':
    'capture.webhidUnsupported',
  'WebHID permission was denied; allow the device in the browser and retry.':
    'capture.webhidDenied',
  'No HID device was selected.': 'capture.webhidNoDevice',
  'Voice is unavailable on this device (no TTS voices). Using beeps only.':
    'conductor.soundFallback',
};

export function localizeCaptureMessage(message: string, locale?: Locale): string {
  const key = CAPTURE_MESSAGES[message];
  if (key !== undefined) return translate(key, undefined, locale);
  const unknownRate = /^Unique stick update rate is unknown \((\d+) polls\); tremor is disabled and CMV is marked degraded\.$/.exec(
    message,
  );
  if (unknownRate !== null) {
    return translate('capture.warningUnknown', { polls: unknownRate[1] ?? '' }, locale);
  }
  const lowRate = /^Unique stick update rate ([0-9.]+) Hz is below (\d+) Hz; tremor is disabled and CMV is marked degraded\.$/.exec(
    message,
  );
  if (lowRate !== null) {
    return translate(
      'capture.warningLowRate',
      { rate: lowRate[1] ?? '', low: lowRate[2] ?? '' },
      locale,
    );
  }
  return message;
}

export const PROFILE_KEYS: Readonly<Record<string, MessageKey>> = {
  '5-inch-racing': 'profile.5-inch-racing',
  '5-inch-freestyle': 'profile.5-inch-freestyle',
  'tinywhoop-1s': 'profile.tinywhoop-1s',
  unknown: 'profile.unknown',
};

export function localizeProfile(profile: string, locale?: Locale): string {
  const key = PROFILE_KEYS[profile];
  return key === undefined ? profile : translate(key, undefined, locale);
}

export function localizeMode(mode: string, locale?: Locale): string {
  if (mode === 'full-loop') return translate('app.modeFullLoop', undefined, locale);
  if (mode === 'stick-first') return translate('app.modeStickFirst', undefined, locale);
  return mode;
}

export function localizeFleetBand(bandId: string, label: string, locale?: Locale): string {
  if (bandId === 'frame') return translate('fleet.bandFrame', undefined, locale);
  if (bandId === 'motor') return translate('fleet.bandMotor', undefined, locale);
  return label;
}

/** Localized pocket checklist for the Field Conductor (CLI names stay Latin). */
export function formatLocalizedChecklistText(
  preset: ConductorPreset,
  durationsSec?: readonly number[],
  locale?: Locale,
): string {
  const durations = preset.steps.map((step, index) =>
    clampStepDuration(
      durationsSec?.[index] ?? preset.defaultSec[step.id] ?? step.minSec,
      step.minSec,
    ),
  );
  const total = durations.reduce((sum, value) => sum + value, 0);
  const presetName =
    preset.id === 'tinywhoop1s'
      ? translate('conductor.presetTinywhoop1s', undefined, locale)
      : translate('conductor.presetRace5', undefined, locale);
  const lines = [
    translate('conductor.checklistTitle', { preset: presetName }, locale),
    translate('conductor.totalLine', { total: formatConductorClock(total) }, locale),
    '',
  ];
  preset.steps.forEach((step, index) => {
    lines.push(
      `${index + 1}. ${translate(`conductor.step.${step.id}.label` as MessageKey, undefined, locale)} - ${formatConductorClock(durations[index] ?? step.minSec)}`,
    );
    lines.push(`   ${translate(`conductor.step.${step.id}.hint` as MessageKey, undefined, locale)}`);
  });
  if (preset.id === 'tinywhoop1s') {
    lines.push('', translate('conductor.safetyLine', {
      note: translate('conductor.safetyTinywhoop', undefined, locale),
    }, locale));
  }
  lines.push('', translate('conductor.afterLandingLine', undefined, locale));
  return lines.join('\n');
}
