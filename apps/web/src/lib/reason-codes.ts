/**
 * Risk level for every tuner reason code, plus a localized human card.
 *
 * Titles and explanations live in the i18n dictionaries
 * (`reason.<CODE>.title` / `reason.<CODE>.why`), so English and Russian stay
 * in one place. `satisfies Record<ReasonCode, RiskLevel>` makes a new code a
 * compile error until its risk is declared.
 */
import type { ReasonCode, RiskLevel } from '@pilottune/tuner-rules';
import { translate, type MessageKey } from './i18n';

export interface ReasonCard {
  readonly title: string;
  readonly why: string;
  readonly risk: RiskLevel;
}

export const REASON_RISK = {
  BACKUP_MISSING: 'medium',
  FF_TRANSITION_RESET_FOR_JITTER: 'low',
  D_BASE_PEAK_RENAME: 'low',
  MECHANICAL_HEALTH_BLOCK: 'high',
  SAME_SESSION_MISMATCH: 'high',
  SAME_SESSION_INSUFFICIENT_IDENTITY: 'high',
  MISSING_CLI_VALUE: 'medium',
  STEP_LIMIT_CLAMPED: 'low',
  D_GAIN_STEP_CLAMPED: 'low',
  FILTER_STEP_CLAMPED: 'low',
  FEEDFORWARD_STEP_CLAMPED: 'low',
  PI_STEP_CLAMPED: 'low',
  LOW_EFFECTIVE_RX_RATE: 'medium',
  MOTOR_POLES_REVIEW: 'medium',
  RPM_FILTER_MOTOR_POLES: 'medium',
  CONFLICT_NO_CHANGE: 'low',
  PROFILE_WEIGHT_DECISION: 'low',
  NO_CONFIRMED_SEGMENTS: 'medium',
} satisfies Record<ReasonCode, RiskLevel>;

export function reasonCard(code: ReasonCode): ReasonCard {
  return {
    title: translate(`reason.${code}.title` as MessageKey),
    why: translate(`reason.${code}.why` as MessageKey),
    risk: REASON_RISK[code],
  };
}
