/**
 * Firmware adapters (docs/01-PRD.md section 8, docs/03 section 2.1).
 *
 * D-term alias mapping is normative:
 * - BF 4.5:          baseD = d_min_<axis>, peakD = d_<axis>
 * - BF 2025.12+ / 2026.12+: baseD = d_<axis>, peakD = d_max_<axis>
 *
 * Feedforward keys are Betaflight CLI interface facts. Yaw-hold keys are read
 * only when present; they are never assumed. Missing keys stay null; `0` is
 * valid.
 */
import {
  findCliSetting,
  parseCliSettings,
  toAveragingSetting,
  toNumericSetting,
} from './cli-settings.js';
import type {
  Axis3,
  BetaflightFamily,
  DTermSettings,
  FeedforwardSettings,
  FirmwareAdapter,
  ParsedCliSetting,
  RawCliBackup,
  RawCliSnapshot,
  StickFirstAuditItemId,
} from './types.js';

export const AXES: readonly Axis3[] = ['roll', 'pitch', 'yaw'];

/** Canonical D-term key pair for one axis under a firmware family. */
export interface DTermKeys {
  readonly base: string;
  readonly peak: string;
}

function bf45DKeys(axis: Axis3): DTermKeys {
  return { base: `d_min_${axis}`, peak: `d_${axis}` };
}

function bfModernDKeys(axis: Axis3): DTermKeys {
  return { base: `d_${axis}`, peak: `d_max_${axis}` };
}

/** Exact feedforward CLI keys shared by every supported family. */
export const FF_KEYS = {
  jitterFactor: 'feedforward_jitter_factor',
  smoothFactor: 'feedforward_smooth_factor',
  transition: 'feedforward_transition',
  averaging: 'feedforward_averaging',
  boost: 'feedforward_boost',
  maxRateLimit: 'feedforward_max_rate_limit',
  yawHoldGain: 'feedforward_yaw_hold_gain',
  yawHoldTime: 'feedforward_yaw_hold_time',
} as const;

// RPM-filter CLI keys confirmed for BF 4.5 (public Betaflight CLI facts)
// and re-confirmed against the 2025.12 CLI documentation for
// 2025.12 / 2026.12+ (`dshot_bidir`, `motor_poles`, `rpm_filter_harmonics`
// 0-3, `rpm_filter_weights`, `rpm_filter_q`, `rpm_filter_min_hz`,
// `rpm_filter_fade_range_hz`, `rpm_filter_lpf_hz`). An absent key still
// degrades to a MISSING_CLI_KEY diagnostic in the StickFirstAudit, which
// is the safe path; nothing is invented.
const RPM_FILTER_KEYS_45: readonly string[] = [
  'dshot_bidir',
  'rpm_filter_harmonics',
  'rpm_filter_q',
  'rpm_filter_lpf_hz',
  'rpm_filter_fade_range_hz',
];

// 2025.12+ adds `rpm_filter_weights` and `rpm_filter_min_hz`.
const RPM_FILTER_KEYS_MODERN: readonly string[] = [
  ...RPM_FILTER_KEYS_45,
  'rpm_filter_weights',
  'rpm_filter_min_hz',
];

/**
 * Motor idle output key. Renamed between families (public Betaflight CLI
 * fact): BF 4.5 `dshot_idle_value` (default 550, 700 brushed), BF 2025.12+
 * `motor_idle`. Defaults are documentation facts only; a missing key is
 * never filled with a default.
 */
export const MOTOR_IDLE_KEYS: Readonly<Record<BetaflightFamily, string>> = {
  '4.5': 'dshot_idle_value',
  '2025.12': 'motor_idle',
  '2026.12+': 'motor_idle',
};

/** Resolve the family's motor idle CLI key; never guess a value. */
export function motorIdleKeyName(family: BetaflightFamily): string {
  return MOTOR_IDLE_KEYS[family];
}

/** Known-safe dyn-idle CLI keys (docs/01-PRD.md section 7, FR-7). */
const DYN_IDLE_KEYS: readonly string[] = [
  'dyn_idle_min_rpm',
  'dyn_idle_p_gain',
  'dyn_idle_i_gain',
  'dyn_idle_max_increase',
];

/**
 * Per-family StickFirstAudit CLI key table. `firmware-version` carries no CLI
 * key; it uses the gated raw version text. Generic code never guesses key
 * names; it always resolves through this table. The `dyn-idle` item also
 * carries the family's motor idle key (`dshot_idle_value` on 4.5,
 * `motor_idle` on 2025.12+) because static and dynamic idle are reviewed
 * together before idle-adjacent advice.
 */
const STICK_FIRST_KEYS: Readonly<Record<BetaflightFamily, Readonly<Record<StickFirstAuditItemId, readonly string[]>>>> = {
  '4.5': {
    'firmware-version': [],
    'rpm-filters': RPM_FILTER_KEYS_45,
    'motor-poles': ['motor_poles'],
    'dyn-idle': [...DYN_IDLE_KEYS, MOTOR_IDLE_KEYS['4.5']],
    'thrust-linear': ['thrust_linear'],
    'vbat-sag-compensation': ['vbat_sag_compensation'],
    'yaw-spin-recovery': ['yaw_spin_recovery'],
  },
  '2025.12': {
    'firmware-version': [],
    'rpm-filters': RPM_FILTER_KEYS_MODERN,
    'motor-poles': ['motor_poles'],
    'dyn-idle': [...DYN_IDLE_KEYS, MOTOR_IDLE_KEYS['2025.12']],
    'thrust-linear': ['thrust_linear'],
    'vbat-sag-compensation': ['vbat_sag_compensation'],
    'yaw-spin-recovery': ['yaw_spin_recovery'],
  },
  '2026.12+': {
    'firmware-version': [],
    'rpm-filters': RPM_FILTER_KEYS_MODERN,
    'motor-poles': ['motor_poles'],
    'dyn-idle': [...DYN_IDLE_KEYS, MOTOR_IDLE_KEYS['2026.12+']],
    'thrust-linear': ['thrust_linear'],
    'vbat-sag-compensation': ['vbat_sag_compensation'],
    'yaw-spin-recovery': ['yaw_spin_recovery'],
  },
};

/** Resolve the StickFirstAudit CLI keys of one item for one family. */
export function stickFirstCliKeys(family: BetaflightFamily, item: StickFirstAuditItemId): readonly string[] {
  return STICK_FIRST_KEYS[family][item];
}

/** Canonical D-term key names for one axis under one family. */
export function dTermKeyNames(family: BetaflightFamily, axis: Axis3): DTermKeys {
  return family === '4.5' ? bf45DKeys(axis) : bfModernDKeys(axis);
}

function readNumericByKey(source: RawCliSnapshot, key: string): ParsedCliSetting | null {
  return findCliSetting(parseCliSettings(source), key);
}

function makeAdapter(family: BetaflightFamily): FirmwareAdapter {
  return {
    family,
    readD(backup: RawCliBackup, axis: Axis3): DTermSettings | null {
      const keys = dTermKeyNames(family, axis);
      const baseD = toNumericSetting(readNumericByKey(backup, keys.base));
      const peakD = toNumericSetting(readNumericByKey(backup, keys.peak));
      // Partial-D rule: return null only when neither side is present; one
      // present side keeps its DTermSettings with the other side null.
      if (baseD === null && peakD === null) return null;
      return { baseD, peakD };
    },
    readFeedforward(backup: RawCliBackup): FeedforwardSettings {
      return {
        jitterFactor: toNumericSetting(readNumericByKey(backup, FF_KEYS.jitterFactor)),
        smoothFactor: toNumericSetting(readNumericByKey(backup, FF_KEYS.smoothFactor)),
        transition: toNumericSetting(readNumericByKey(backup, FF_KEYS.transition)),
        averaging: toAveragingSetting(readNumericByKey(backup, FF_KEYS.averaging)),
        boost: toNumericSetting(readNumericByKey(backup, FF_KEYS.boost)),
        maxRateLimit: toNumericSetting(readNumericByKey(backup, FF_KEYS.maxRateLimit)),
        // BF 2025.12+ keys; read only when present, never assumed.
        yawHoldGain: toNumericSetting(readNumericByKey(backup, FF_KEYS.yawHoldGain)),
        yawHoldTime: toNumericSetting(readNumericByKey(backup, FF_KEYS.yawHoldTime)),
      };
    },
  };
}

/** BF 4.5.x: `d_min_*` is Base D (floor), `d_*` is peak D. */
export const bf45Adapter: FirmwareAdapter = makeAdapter('4.5');

/** BF 2025.12.x: `d_*` is Base D (floor), `d_max_*` is peak D (D Max). */
export const bf2025Adapter: FirmwareAdapter = makeAdapter('2025.12');

/** BF 2026.12.x+: same D-term alias layout as 2025.12, separate identity. */
export const bf2026Adapter: FirmwareAdapter = makeAdapter('2026.12+');

/** Select the adapter for a gated family; null for an unknown family. */
export function adapterForFamily(family: BetaflightFamily): FirmwareAdapter | null {
  switch (family) {
    case '4.5':
      return bf45Adapter;
    case '2025.12':
      return bf2025Adapter;
    case '2026.12+':
      return bf2026Adapter;
  }
}
