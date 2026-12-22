/**
 * Hard change-step clamps (docs/04-ALGORITHMS-AND-TESTPACK.md section 9.2,
 * normative; ADR-004 section 5).
 *
 * The limits apply after conflict resolution and cannot be relaxed by a
 * rule, profile, or user preference in v0.1. Proposals over a limit are
 * clamped toward the old value; a clamped result equal to the old value
 * emits no delta. Discrete filter changes (boolean/enum/presence, or cutoff
 * enable from old = 0) are limited to one per axis per plan and cannot be
 * combined with a cutoff increase on the same axis.
 */
import type { Axis3, ReasonCode } from './types.js';

export type ClampCategory = 'd' | 'ff' | 'pi' | 'cutoff-hz' | 'multiplier' | 'range';

/** Numeric hard-cap formula per category (docs/04 section 9.2 table). */
export function capForCategory(category: ClampCategory, old: number): number {
  const absOld = Math.abs(old);
  switch (category) {
    case 'd':
      return Math.min(4.0, Math.max(1.0, 0.1 * absOld));
    case 'ff':
      return Math.min(3.0, Math.max(1.0, 0.1 * absOld));
    case 'pi':
      return Math.min(5.0, Math.max(1.0, 0.08 * absOld));
    case 'cutoff-hz':
      // old = 0 is handled as a discrete topology change, never here.
      return 0.15 * absOld;
    case 'multiplier':
    case 'range':
      return Math.max(0.05, 0.1 * absOld);
  }
}

/** Matching clamp reason code for a category (docs/03 ReasonCode union). */
export function clampReasonCode(category: ClampCategory): ReasonCode {
  switch (category) {
    case 'd':
      return 'D_GAIN_STEP_CLAMPED';
    case 'ff':
      return 'FEEDFORWARD_STEP_CLAMPED';
    case 'pi':
      return 'PI_STEP_CLAMPED';
    case 'cutoff-hz':
    case 'multiplier':
    case 'range':
      return 'FILTER_STEP_CLAMPED';
  }
}

/**
 * Shortest CLI number token: the smallest decimal precision (0..6) whose
 * parsed value equals the input. Zero is "0"; a finite value never formats
 * as "-0" or with trailing zeros.
 */
export function formatCliNumber(value: number): string {
  for (let precision = 0; precision <= 6; precision++) {
    const token = value.toFixed(precision);
    if (Number(token) === value) return trimTrailingZeros(token);
  }
  return trimTrailingZeros(value.toFixed(6));
}

function trimTrailingZeros(token: string): string {
  if (!token.includes('.')) return token;
  const trimmed = token.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

/**
 * Format a candidate new value so the parsed CLI token never exceeds the cap
 * when measured from the old value. Rounding only ever moves toward the old
 * value (docs/04 section 9.2 clamping procedure).
 */
export function formatClampedToken(candidate: number, old: number, cap: number): string {
  const tolerance = 1e-9 * Math.max(1, Math.abs(old), Math.abs(candidate), Math.abs(cap));
  const direct = formatCliNumber(candidate);
  if (Math.abs(Number(direct) - old) <= cap + tolerance) return direct;
  // Shortest representation overshot the cap (floating-point dust); round
  // strictly toward the old value until the parsed token is within the cap.
  for (let precision = 6; precision >= 0; precision--) {
    const scale = 10 ** precision;
    const toward =
      candidate >= old
        ? Math.floor(candidate * scale) / scale
        : Math.ceil(candidate * scale) / scale;
    const token = formatCliNumber(toward);
    if (Math.abs(Number(token) - old) <= cap + tolerance) return token;
  }
  return formatCliNumber(old);
}

/** Per-plan topology budget keyed by axis bucket ('global' when axis-less). */
export interface TopologyBudget {
  readonly discrete: Set<string>;
  readonly cutoffIncrease: Set<string>;
}

export function newTopologyBudget(): TopologyBudget {
  return { discrete: new Set<string>(), cutoffIncrease: new Set<string>() };
}

export interface ClampProposal {
  readonly key: string;
  readonly oldNumeric: number; // finite
  readonly requestedNumeric: number; // finite
  readonly category: ClampCategory;
  readonly axis: Axis3 | null; // topology bucket; null = plan-global
  /** Only the feedforward transition safety reset is exempt from its cap. */
  readonly exemptFromCap: boolean;
  /** Current value of the paired range bound, when the key is a range bound. */
  readonly otherBoundOld: number | null;
}

export type ClampNoDeltaReason =
  | 'equals-old'
  | 'crosses-bound'
  | 'invalid-value'
  | 'discrete-budget';

export type ClampOutcome =
  | { readonly outcome: 'delta'; readonly newNumeric: number; readonly newToken: string; readonly clamped: boolean }
  | { readonly outcome: 'no-delta'; readonly reason: ClampNoDeltaReason };

function numericDelta(old: number, requested: number, cap: number, exempt: boolean): { candidate: number; clamped: boolean } {
  if (exempt) return { candidate: requested, clamped: false };
  const delta = requested - old;
  if (Math.abs(delta) > cap) {
    return { candidate: old + Math.sign(delta) * cap, clamped: true };
  }
  return { candidate: requested, clamped: false };
}

/**
 * Apply the hard clamp to one numeric proposal. Pure except for the shared
 * per-plan topology budget, which records discrete changes and cutoff
 * increases so later proposals on the same axis are rejected.
 */
export function applyClamp(proposal: ClampProposal, budget: TopologyBudget): ClampOutcome {
  const bucket = proposal.axis ?? 'global';
  if (!Number.isFinite(proposal.oldNumeric) || !Number.isFinite(proposal.requestedNumeric)) {
    return { outcome: 'no-delta', reason: 'invalid-value' };
  }
  if (proposal.category === 'cutoff-hz' && proposal.oldNumeric === 0) {
    // Discrete topology change: re-enable a filter from zero. No numeric cap,
    // but the cutoff must be a valid (finite, positive) value, only one
    // discrete change is allowed per axis per plan, and it cannot combine
    // with a cutoff increase on the same axis.
    if (proposal.requestedNumeric <= 0) return { outcome: 'no-delta', reason: 'invalid-value' };
    if (budget.discrete.has(bucket) || budget.cutoffIncrease.has(bucket)) {
      return { outcome: 'no-delta', reason: 'discrete-budget' };
    }
    budget.discrete.add(bucket);
    const newToken = formatCliNumber(proposal.requestedNumeric);
    return { outcome: 'delta', newNumeric: Number(newToken), newToken, clamped: false };
  }
  if (proposal.category === 'range' && proposal.otherBoundOld !== null) {
    // Range bounds cannot cross the paired bound in either direction.
    const other = proposal.otherBoundOld;
    const crosses =
      (proposal.oldNumeric <= other && proposal.requestedNumeric > other) ||
      (proposal.oldNumeric >= other && proposal.requestedNumeric < other);
    if (crosses) return { outcome: 'no-delta', reason: 'crosses-bound' };
  }
  const cap = capForCategory(proposal.category, proposal.oldNumeric);
  const { candidate, clamped } = numericDelta(
    proposal.oldNumeric,
    proposal.requestedNumeric,
    cap,
    proposal.exemptFromCap,
  );
  // The transition safety reset is exempt from its cap, so cap-aware token
  // formatting must not pull it back toward the old value.
  const newToken = proposal.exemptFromCap
    ? formatCliNumber(candidate)
    : formatClampedToken(candidate, proposal.oldNumeric, cap);
  const newNumeric = Number(newToken);
  if (!Number.isFinite(newNumeric)) return { outcome: 'no-delta', reason: 'invalid-value' };
  if (newNumeric === proposal.oldNumeric) return { outcome: 'no-delta', reason: 'equals-old' };
  if (proposal.category === 'cutoff-hz' && newNumeric > proposal.oldNumeric) {
    // A cutoff increase may not combine with a discrete change on the axis.
    if (budget.discrete.has(bucket)) return { outcome: 'no-delta', reason: 'discrete-budget' };
    budget.cutoffIncrease.add(bucket);
  }
  return { outcome: 'delta', newNumeric, newToken, clamped };
}

/**
 * Reserve one discrete (boolean/enum/presence) change for an axis bucket.
 * False when this axis already used its single discrete change or already
 * carries a cutoff increase in this plan.
 */
export function tryReserveDiscrete(bucketAxis: Axis3 | null, budget: TopologyBudget): boolean {
  const bucket = bucketAxis ?? 'global';
  if (budget.discrete.has(bucket) || budget.cutoffIncrease.has(bucket)) return false;
  budget.discrete.add(bucket);
  return true;
}
