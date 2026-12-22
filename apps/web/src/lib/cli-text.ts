/**
 * Clipboard-ready text for a ChangePlan. The plan already carries the exact
 * `set key = value` lines; these helpers only enforce the blocked-state
 * contract (no CLI text when write recommendations are not allowed) and
 * keep raw tokens (including "0") verbatim.
 */
import type { ChangePlan } from '@pilottune/tuner-rules';

export function cliBlockText(plan: ChangePlan): string {
  return plan.writeRecommendationsAllowed ? plan.cliBlock : '';
}

export function rollbackBlockText(plan: ChangePlan): string {
  return plan.writeRecommendationsAllowed ? plan.rollbackCliBlock : '';
}
