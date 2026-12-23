/**
 * Human cards for every tuner reason code: a short title, why the change is
 * proposed, and how risky it is. The raw code stays visible as a small tag
 * for advanced pilots. `satisfies Record<ReasonCode, ...>` makes a new code a
 * compile error until its card exists.
 */
import type { ReasonCode, RiskLevel } from '@pilottune/tuner-rules';

export interface ReasonCard {
  readonly title: string;
  readonly why: string;
  readonly risk: RiskLevel;
}

export const REASON_CARDS = {
  BACKUP_MISSING: {
    title: 'No backup loaded',
    why: 'A plan needs a firmware-gated diff all backup. Load one before building changes.',
    risk: 'medium',
  },
  FF_TRANSITION_RESET_FOR_JITTER: {
    title: 'Feedforward transition reset',
    why: 'Jitter compensation is active while transition is non-zero. Setting transition to 0 stops feedforward from spiking on stick reversals.',
    risk: 'low',
  },
  D_BASE_PEAK_RENAME: {
    title: 'D-term key renamed',
    why: 'This firmware family names the base and peak D-term differently. The value is the same; only the CLI key changes.',
    risk: 'low',
  },
  MECHANICAL_HEALTH_BLOCK: {
    title: 'Mechanical health block',
    why: 'A vibration, clipping, dropout or motor check did not pass. Aggressive tuning would amplify a hardware problem.',
    risk: 'high',
  },
  SAME_SESSION_MISMATCH: {
    title: 'Backup and log differ',
    why: 'The backup and log disagree on craft identity. Changes could land on the wrong configuration.',
    risk: 'high',
  },
  SAME_SESSION_INSUFFICIENT_IDENTITY: {
    title: 'Not enough identity',
    why: 'Craft name, build date or git hash is missing, so the backup and log cannot be proven to belong together.',
    risk: 'high',
  },
  MISSING_CLI_VALUE: {
    title: 'Setting missing in backup',
    why: 'The key is absent from the backup. PilotTune never assumes a default, so the related rule is skipped.',
    risk: 'medium',
  },
  STEP_LIMIT_CLAMPED: {
    title: 'Step limit applied',
    why: 'The rule asked for a larger change than the hard per-axis step cap allows. The safe capped value is proposed.',
    risk: 'low',
  },
  D_GAIN_STEP_CLAMPED: {
    title: 'D gain step limit applied',
    why: 'The requested D-term change was reduced to the hard step cap to avoid a sudden jump in D gain.',
    risk: 'low',
  },
  FILTER_STEP_CLAMPED: {
    title: 'Filter step limit applied',
    why: 'The requested filter change was reduced to the hard cap so one plan cannot move a filter too far.',
    risk: 'low',
  },
  FEEDFORWARD_STEP_CLAMPED: {
    title: 'Feedforward step limit applied',
    why: 'The requested feedforward change was reduced to the hard cap to keep stick response predictable.',
    risk: 'low',
  },
  PI_STEP_CLAMPED: {
    title: 'PI step limit applied',
    why: 'The requested P or I change was reduced to the hard cap so the plan stays inside the safe step budget.',
    risk: 'low',
  },
  LOW_EFFECTIVE_RX_RATE: {
    title: 'Low RC update rate',
    why: 'Stick updates arrive slowly. Tremor analysis is disabled and camera-movement metrics are marked degraded.',
    risk: 'medium',
  },
  MOTOR_POLES_REVIEW: {
    title: 'Motor poles look off',
    why: 'motor_poles does not match the craft profile hint. RPM-filter advice needs the real pole count.',
    risk: 'medium',
  },
  RPM_FILTER_MOTOR_POLES: {
    title: 'RPM filter needs motor poles',
    why: 'Motor poles are not confirmed, so RPM-filter changes are suppressed until the hardware audit is clean.',
    risk: 'medium',
  },
  CONFLICT_NO_CHANGE: {
    title: 'Rules conflict',
    why: 'Two rules proposed different changes for the same key and no safe winner exists. Nothing is changed.',
    risk: 'low',
  },
  PROFILE_WEIGHT_DECISION: {
    title: 'Profile weighting',
    why: 'This proposal comes from the selected craft profile weights, not from a safety guardrail. Review it with that in mind.',
    risk: 'low',
  },
  NO_CONFIRMED_SEGMENTS: {
    title: 'No confirmed flight segments',
    why: 'No maneuver labels are confirmed, so the analysis has less targeted evidence. Confirm segments for sharper advice.',
    risk: 'medium',
  },
} satisfies Record<ReasonCode, ReasonCard>;

export function reasonCard(code: ReasonCode): ReasonCard {
  return REASON_CARDS[code];
}
