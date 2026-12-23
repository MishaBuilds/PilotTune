/**
 * Clipboard-ready text for a ChangePlan. The plan already carries the exact
 * `set key = value` lines; these helpers only enforce the blocked-state
 * contract (no CLI text when write recommendations are not allowed), keep
 * raw tokens (including "0") verbatim, and optionally keep only the lines of
 * selected recommendations.
 */
import type { ChangePlan } from '@pilottune/tuner-rules';

const SET_LINE = /^set (\S+) = /;

function filterBlock(block: string, selectedKeys: ReadonlySet<string> | undefined): string {
  if (selectedKeys === undefined) return block;
  // The plan contract emits only `set key = value` lines. Dropping anything
  // else is deliberate: a future non-set line must not slip through a filter
  // that cannot attribute it to a selected recommendation.
  return block
    .split('\n')
    .filter((line) => {
      const match = SET_LINE.exec(line);
      return match !== null && selectedKeys.has(match[1] ?? '');
    })
    .join('\n');
}

export function cliBlockText(
  plan: ChangePlan,
  selectedKeys?: ReadonlySet<string>,
): string {
  return plan.writeRecommendationsAllowed ? filterBlock(plan.cliBlock, selectedKeys) : '';
}

export function rollbackBlockText(
  plan: ChangePlan,
  selectedKeys?: ReadonlySet<string>,
): string {
  return plan.writeRecommendationsAllowed
    ? filterBlock(plan.rollbackCliBlock, selectedKeys)
    : '';
}
