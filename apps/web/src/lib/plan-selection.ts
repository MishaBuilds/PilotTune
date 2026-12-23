/**
 * Dependency hints for selective CLI export. The plan still contains every
 * delta; the UI only warns when the pilot unchecks a companion change that
 * another selected change relies on.
 */
import type { SettingDelta } from '@pilottune/tuner-rules';

export interface DependentPair {
  /** Selected change that relies on the companion. */
  readonly keeper: string;
  /** Companion change that must stay selected. */
  readonly companion: string;
  readonly reason: string;
}

export const DEPENDENT_PAIRS: readonly DependentPair[] = [
  {
    keeper: 'feedforward_jitter_factor',
    companion: 'feedforward_transition',
    reason:
      'feedforward_transition = 0 is the safety reset that keeps feedforward from spiking on stick reversals while jitter factor is active.',
  },
];

/** Human warnings for selected deltas that lost a required companion. */
export function dependentWarnings(
  deltas: readonly SettingDelta[],
  selectedKeys: ReadonlySet<string>,
): string[] {
  const byKey = new Map(deltas.map((delta) => [delta.key, delta]));
  const warnings: string[] = [];
  for (const pair of DEPENDENT_PAIRS) {
    const keeper = byKey.get(pair.keeper);
    const companion = byKey.get(pair.companion);
    if (keeper === undefined || companion === undefined) continue;
    if (companion.newValue !== '0') continue;
    if (selectedKeys.has(pair.keeper) && !selectedKeys.has(pair.companion)) {
      warnings.push(`${pair.keeper} is selected without ${pair.companion} = 0. ${pair.reason}`);
    }
  }
  return warnings;
}
