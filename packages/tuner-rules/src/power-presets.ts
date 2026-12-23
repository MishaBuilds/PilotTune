/**
 * 1S TinyWhoop preset references (PR-16): battery chemistry plus frame class.
 *
 * These are advisory reference values for review, not a tune and not a write.
 * Nothing here touches a `diff All` backup or the change plan; the UI only
 * copies text from a user gesture. `motor_poles` is a typical value and is
 * always flagged for the motor datasheet, never asserted.
 */
import { motorIdleKeyName } from './adapters.js';
import type { BetaflightFamily } from './types.js';

export type WhoopBatteryChemistry = '1s-lihv-4.35' | '1s-lipo-4.20';
export type WhoopFrameClass = '65mm-0702' | '75mm-0802' | '75-85mm-1002';

export interface WhoopChemistryPreset {
  readonly id: WhoopBatteryChemistry;
  readonly label: string;
  /** vbat_max_cell_voltage in 0.01 V */
  readonly maxCellVoltage: number;
  /** Conservative guidance under 1S sag, not a universal rule. */
  readonly warningCellVoltage: number;
  readonly minCellVoltage: number;
}

export interface WhoopFramePreset {
  readonly id: WhoopFrameClass;
  readonly label: string;
  /** Typical pole count; always verify on the motor datasheet. */
  readonly typicalMotorPoles: number;
  /** Mild starting reference, not a validated tune. */
  readonly thrustLinearStart: number;
  readonly vbatSagCompensationStart: number;
}

export const WHOOP_CHEMISTRY_PRESETS: Readonly<Record<WhoopBatteryChemistry, WhoopChemistryPreset>> = {
  '1s-lihv-4.35': {
    id: '1s-lihv-4.35',
    label: '1S LiHV 4.35V',
    maxCellVoltage: 440,
    warningCellVoltage: 350,
    minCellVoltage: 330,
  },
  '1s-lipo-4.20': {
    id: '1s-lipo-4.20',
    label: '1S LiPo 4.20V',
    maxCellVoltage: 430,
    warningCellVoltage: 340,
    minCellVoltage: 320,
  },
};

export const WHOOP_FRAME_PRESETS: Readonly<Record<WhoopFrameClass, WhoopFramePreset>> = {
  '65mm-0702': {
    id: '65mm-0702',
    label: '65mm (0702)',
    typicalMotorPoles: 12,
    thrustLinearStart: 0,
    vbatSagCompensationStart: 30,
  },
  '75mm-0802': {
    id: '75mm-0802',
    label: '75mm (0802)',
    typicalMotorPoles: 12,
    thrustLinearStart: 0,
    vbatSagCompensationStart: 40,
  },
  '75-85mm-1002': {
    id: '75-85mm-1002',
    label: '75–85mm (1002)',
    typicalMotorPoles: 12,
    thrustLinearStart: 0,
    vbatSagCompensationStart: 50,
  },
};

export interface WhoopPresetInput {
  readonly chemistry: WhoopBatteryChemistry;
  readonly frame: WhoopFrameClass;
  readonly family: BetaflightFamily;
}

export interface WhoopPresetChecklistItem {
  readonly key: string;
  readonly value: number;
  /** True when the line is active CLI; false when it is commented guidance. */
  readonly active: boolean;
  readonly note: string;
}

export interface WhoopPresetReference {
  readonly title: string;
  readonly chemistry: WhoopChemistryPreset;
  readonly frame: WhoopFramePreset;
  readonly idleKey: string;
  readonly cliLines: readonly string[];
  readonly checklist: readonly WhoopPresetChecklistItem[];
  readonly notes: readonly string[];
  readonly warnings: readonly string[];
}

/** Build the reviewable CLI reference for one chemistry + frame class. */
export function buildWhoopPresetReference(input: WhoopPresetInput): WhoopPresetReference {
  const chemistry = WHOOP_CHEMISTRY_PRESETS[input.chemistry];
  const frame = WHOOP_FRAME_PRESETS[input.frame];
  const idleKey = motorIdleKeyName(input.family);
  const otherIdleKey = input.family === '4.5' ? 'motor_idle' : 'dshot_idle_value';

  const cliLines: readonly string[] = [
    `# 1S TinyWhoop preset reference: ${chemistry.label} + ${frame.label}`,
    '# Review every line before pasting. Save `diff all` first; this never edits the plan.',
    `set vbat_max_cell_voltage = ${chemistry.maxCellVoltage}`,
    '# Conservative 1S guidance under sag, not universal:',
    `# set vbat_warning_cell_voltage = ${chemistry.warningCellVoltage}`,
    `# set vbat_min_cell_voltage = ${chemistry.minCellVoltage}`,
    `# Motor poles: typical ${frame.typicalMotorPoles} for 0702/0802/1002. VERIFY ON MOTOR DATASHEET!`,
    `# set motor_poles = ${frame.typicalMotorPoles}`,
    `# thrust_linear: start at ${frame.thrustLinearStart}; raise in small steps only if throttle feels nonlinear.`,
    `set thrust_linear = ${frame.thrustLinearStart}`,
    `# vbat_sag_compensation: 0 = off; ${frame.vbatSagCompensationStart} is a mild 1S starting point.`,
    `set vbat_sag_compensation = ${frame.vbatSagCompensationStart}`,
    `# Idle key for BF ${input.family}: ${idleKey} (the other family used ${otherIdleKey}).`,
    `set ${idleKey} = 550`,
  ];

  const checklist: readonly WhoopPresetChecklistItem[] = [
    {
      key: 'vbat_max_cell_voltage',
      value: chemistry.maxCellVoltage,
      active: true,
      note: 'Full-charge ceiling for this chemistry.',
    },
    {
      key: 'vbat_warning_cell_voltage',
      value: chemistry.warningCellVoltage,
      active: false,
      note: 'Conservative 1S warning under sag; review before enabling.',
    },
    {
      key: 'vbat_min_cell_voltage',
      value: chemistry.minCellVoltage,
      active: false,
      note: 'Conservative 1S floor; review before enabling.',
    },
  ];

  return {
    title: `${chemistry.label} · ${frame.label}`,
    chemistry,
    frame,
    idleKey,
    cliLines,
    checklist,
    notes: [
      'Reference only: the selectors never overwrite your diff all or the change plan.',
      'TPA and vbat_sag_compensation interact; raise compensation only after reading the sag curve.',
      `BF ${input.family} uses ${idleKey} for idle; the key was renamed between families.`,
    ],
    warnings: [
      '1S voltage sags hard under load: 3.5 V/cell can appear at hover. Treat the warning/min values as starting points.',
      'motor_poles must match the motor datasheet; a wrong value breaks RPM-filter math.',
    ],
  };
}
