/**
 * ChangePlan builder (docs/04-ALGORITHMS-AND-TESTPACK.md section 9.1
 * pipeline, docs/03-DATA-CONTRACTS.md section 10 invariants, ADR-004).
 *
 * Gate precedence: a gated backup (version included) is structural — no
 * backup means no plan object at all, because a ChangePlan contractually
 * carries the firmware version and the backup SHA-256. Full Loop then
 * requires a verified same-session pair; Stick-First requires the
 * not-applicable status plus a complete StickFirstAudit, StickCaptureRecord,
 * and FlightSymptomQuestionnaire. Blockers empty deltas and CLI blocks;
 * diagnostics never block.
 */
import { adapterForFamily } from './adapters.js';
import {
  applyClamp,
  clampReasonCode,
  formatCliNumber,
  newTopologyBudget,
  tryReserveDiscrete,
} from './clamps.js';
import { buildHardwareAudit } from './hardware-audit.js';
import { normalizeMechanicalHealth } from './health.js';
import {
  PROFILE_WEIGHTS,
  evaluateAggressiveRules,
  ffConflictRule,
  motorPolesDiagnostics,
  questionnaireRules,
  resolveProposals,
  rpmFilterDiagnostics,
  thrustLinearRule,
} from './rules.js';
import {
  matchSameSession,
  stickFirstSameSession,
} from './same-session.js';
import type { LogIdentitySource } from './same-session.js';
import { isStickFirstAuditComplete } from './stick-first-audit.js';
import type {
  ChangePlan,
  CraftProfile,
  DspReport,
  FlightSegment,
  FlightSymptomQuestionnaire,
  IsoDateTime,
  MechanicalHealthReport,
  PilotMetrics,
  PlanBlocker,
  PlanDiagnostic,
  RawCliBackup,
  ReasonCode,
  SameSessionStatus,
  SettingDelta,
  StickCaptureRecord,
  StickFirstAudit,
  TuneMode,
} from './types.js';
import type { ClampCategory } from './clamps.js';
import type { RuleProposal } from './rules.js';

export interface ChangePlanInput {
  /** Gated diff all backup; null means no plan can exist. */
  readonly backup: RawCliBackup | null;
  readonly mode: TuneMode;
  readonly profile: CraftProfile;
  /** Caller-supplied timestamp so identical inputs yield identical plans. */
  readonly createdAt: IsoDateTime;
  /** Full Loop: gated log identity + family. Null for Stick-First. */
  readonly logIdentity: LogIdentitySource | null;
  readonly metrics: PilotMetrics | null;
  readonly dspReports: readonly DspReport[];
  readonly segments: readonly FlightSegment[];
  readonly mechanicalHealth: MechanicalHealthReport | null;
  readonly stickFirstAudit: StickFirstAudit | null;
  readonly stickCapture: StickCaptureRecord | null;
  readonly questionnaire: FlightSymptomQuestionnaire | null;
}

export type BuildChangePlanResult =
  | { readonly ok: true; readonly plan: ChangePlan }
  | { readonly ok: false; readonly blockers: readonly PlanBlocker[] };

function blocker(code: ReasonCode, message: string): PlanBlocker {
  return { code, message };
}

function sameSessionBlocker(status: SameSessionStatus): PlanBlocker | null {
  switch (status) {
    case 'verified':
      return null;
    case 'mismatch':
    case 'firmware-mismatch':
      return blocker(
        'SAME_SESSION_MISMATCH',
        `same-session status "${status}": backup and log contradict or come from different firmware; write recommendations blocked`,
      );
    case 'insufficient-identity':
      return blocker(
        'SAME_SESSION_INSUFFICIENT_IDENTITY',
        'no identity field is present on both backup and log; write recommendations blocked',
      );
    case 'missing-backup':
      return blocker('BACKUP_MISSING', 'no diff all backup; write recommendations blocked');
    case 'not-applicable-stick-first':
      return null;
  }
}

function stickFirstBlockers(input: ChangePlanInput): PlanBlocker[] {
  const blockers: PlanBlocker[] = [];
  if (input.stickFirstAudit === null) {
    blockers.push(
      blocker(
        'MISSING_CLI_VALUE',
        'Stick-First plan requires a StickFirstAudit covering all seven items',
      ),
    );
  } else if (!isStickFirstAuditComplete(input.stickFirstAudit)) {
    blockers.push(
      blocker('MISSING_CLI_VALUE', 'StickFirstAudit is incomplete: it must cover all seven items'),
    );
  }
  if (input.stickCapture === null) {
    blockers.push(
      blocker('MISSING_CLI_VALUE', 'Stick-First plan requires a StickCaptureRecord'),
    );
  }
  if (input.questionnaire === null) {
    blockers.push(
      blocker('MISSING_CLI_VALUE', 'Stick-First plan requires a FlightSymptomQuestionnaire'),
    );
  }
  return blockers;
}

function planId(mode: TuneMode, backupSha256: string): string {
  return `plan-${mode}-${backupSha256.slice(0, 12)}`;
}

function info(code: ReasonCode, key: string | null, message: string): PlanDiagnostic {
  return { code, severity: 'info', key, message };
}

function warn(code: ReasonCode, key: string | null, message: string): PlanDiagnostic {
  return { code, severity: 'warning', key, message };
}

/**
 * Build a ChangePlan from gated inputs. Deterministic: the same inputs
 * (including `createdAt`) produce the same plan.
 */
export function buildChangePlan(input: ChangePlanInput): BuildChangePlanResult {
  if (input.backup === null) {
    return {
      ok: false,
      blockers: [blocker('BACKUP_MISSING', 'no gated diff all backup; no plan can be built')],
    };
  }
  const backup = input.backup;
  const adapter = adapterForFamily(backup.version.family);
  if (adapter === null) {
    // Unreachable for the three gated families; defensive: a ChangePlan
    // contractually needs a versioned adapter, so no plan is possible.
    return {
      ok: false,
      blockers: [blocker('BACKUP_MISSING', 'unsupported firmware family; no plan can be built')],
    };
  }
  const sameSession =
    input.mode === 'stick-first'
      ? stickFirstSameSession(backup)
      : matchSameSession(backup, input.logIdentity);
  const hardwareAudit = buildHardwareAudit(backup, input.profile);
  const mechanicalHealth = normalizeMechanicalHealth(
    input.mechanicalHealth,
    input.mode,
    hardwareAudit,
  );

  const diagnostics: PlanDiagnostic[] = [];
  const confirmedSegments = input.segments.filter((segment) => segment.confirmedByPilot);
  const aggressiveAllowed =
    input.mode === 'full-loop' &&
    mechanicalHealth.scope === 'full-loop' &&
    mechanicalHealth.status === 'pass';

  if (input.mode === 'stick-first') {
    diagnostics.push(
      info(
        'MECHANICAL_HEALTH_BLOCK',
        null,
        'Stick-First health is always insufficient-data; aggressive rules never run',
      ),
    );
  } else if (!aggressiveAllowed) {
    diagnostics.push(
      warn(
        'MECHANICAL_HEALTH_BLOCK',
        null,
        `mechanical health status "${mechanicalHealth.status}" blocks all aggressive rules`,
      ),
    );
  }
  if (input.mode === 'full-loop' && confirmedSegments.length === 0) {
    diagnostics.push(
      info(
        'NO_CONFIRMED_SEGMENTS',
        null,
        'no confirmed maneuver segments; label-dependent aggressive rules have no evidence',
      ),
    );
  }
  diagnostics.push(...motorPolesDiagnostics(hardwareAudit));
  diagnostics.push(...rpmFilterDiagnostics(backup));

  const blockers =
    input.mode === 'full-loop'
      ? pickSameSessionBlocker(sameSession.status)
      : stickFirstBlockers(input);

  if (blockers.length > 0) {
    return {
      ok: true,
      plan: {
        id: planId(input.mode, backup.sha256),
        createdAt: input.createdAt,
        mode: input.mode,
        profile: input.profile,
        firmware: backup.version,
        backupSha256: backup.sha256,
        sameSession,
        hardwareAudit,
        stickFirstAudit: input.mode === 'stick-first' ? input.stickFirstAudit : null,
        mechanicalHealth,
        deltas: [],
        cliBlock: '',
        rollbackCliBlock: '',
        diagnostics,
        blockers,
        writeRecommendationsAllowed: false,
      },
    };
  }

  // Safe rules run in both modes.
  const safeDiagnostics: PlanDiagnostic[] = [];
  const ffConflict = ffConflictRule(backup, adapter);
  safeDiagnostics.push(...ffConflict.diagnostics);
  let proposals: RuleProposal[] = [...ffConflict.proposals];
  if (input.mode === 'stick-first' && input.questionnaire !== null) {
    const questionnaire = questionnaireRules(backup, input.questionnaire);
    const thrustLinear = thrustLinearRule(backup, input.questionnaire);
    safeDiagnostics.push(...questionnaire.diagnostics, ...thrustLinear.diagnostics);
    proposals = [...proposals, ...thrustLinear.proposals];
  }

  // Aggressive rules: Full Loop, health pass, known profile only.
  if (input.mode === 'full-loop' && aggressiveAllowed && input.profile !== 'unknown') {
    const aggressive = evaluateAggressiveRules({
      backup,
      adapter,
      profile: input.profile,
      weights: PROFILE_WEIGHTS[input.profile],
      metrics: input.metrics,
      dspReports: input.dspReports,
      confirmedSegments,
      hardwareAudit,
    });
    safeDiagnostics.push(...aggressive.diagnostics);
    proposals = [...proposals, ...aggressive.proposals];
  } else if (input.mode === 'full-loop' && input.profile === 'unknown') {
    safeDiagnostics.push(
      info(
        'PROFILE_WEIGHT_DECISION',
        null,
        'unknown profile: no aggressive rules in v0.1',
      ),
    );
  }
  diagnostics.push(...safeDiagnostics);

  const { resolved, diagnostics: conflictDiagnostics } = resolveProposals(proposals);
  diagnostics.push(...conflictDiagnostics);

  // Hard clamps after conflict resolution (docs/04 section 9.2).
  const budget = newTopologyBudget();
  const deltas: SettingDelta[] = [];
  for (const proposal of resolved) {
    if (proposal.kind === 'discrete') {
      if (!tryReserveDiscrete(proposal.axis, budget)) {
        diagnostics.push(
          warn(
            'FILTER_STEP_CLAMPED',
            proposal.key,
            `a second discrete change for ${proposal.key} exceeds the one-discrete-change-per-axis plan limit; no delta`,
          ),
        );
        continue;
      }
      deltas.push({
        key: proposal.key,
        oldValue: proposal.oldToken,
        newValue: proposal.requestedToken,
        oldNumeric: proposal.oldNumeric,
        newNumeric: proposal.requestedNumeric,
        reasonCode: proposal.reasonCode,
        confidence: proposal.confidence,
        riskLevel: proposal.riskLevel,
        clamped: false,
        requestedValue: null,
        evidence: proposal.evidence,
      });
      continue;
    }
    if (
      proposal.category === null ||
      proposal.oldNumeric === null ||
      proposal.requestedNumeric === null
    ) {
      // A numeric proposal without a clamp category is unevaluable by
      // design; rules must never produce one.
      diagnostics.push(
        warn(
          'STEP_LIMIT_CLAMPED',
          proposal.key,
          `proposal for ${proposal.key} has no hard-clamp category; no delta`,
        ),
      );
      continue;
    }
    const outcome = applyClamp(
      {
        key: proposal.key,
        oldNumeric: proposal.oldNumeric,
        requestedNumeric: proposal.requestedNumeric,
        category: proposal.category,
        axis: proposal.axis,
        exemptFromCap: proposal.exemptFromCap,
        otherBoundOld: proposal.otherBoundOld,
      },
      budget,
    );
    if (outcome.outcome === 'no-delta') {
      diagnostics.push(
        noDeltaDiagnostic({ key: proposal.key, category: proposal.category }, outcome.reason),
      );
      continue;
    }    const clampCode = clampReasonCode(proposal.category);
    const reasonCode = outcome.clamped ? clampCode : proposal.reasonCode;
    const requestedValue = outcome.clamped ? formatCliNumber(proposal.requestedNumeric) : null;
    deltas.push({
      key: proposal.key,
      oldValue: proposal.oldToken,
      newValue: outcome.newToken,
      oldNumeric: proposal.oldNumeric,
      newNumeric: outcome.newNumeric,
      reasonCode,
      confidence: proposal.confidence,
      riskLevel: proposal.riskLevel,
      clamped: outcome.clamped,
      requestedValue,
      evidence: proposal.evidence,
    });
    if (outcome.clamped) {
      diagnostics.push(
        info(
          clampCode,
          proposal.key,
          `${proposal.ruleId} requested ${requestedValue ?? ''} for ${proposal.key}; clamped to ${outcome.newToken}`,
        ),
      );
    }
  }

  const cliBlock = deltas.map((delta) => `set ${delta.key} = ${delta.newValue}`).join('\n');
  const rollbackCliBlock = deltas
    .map((delta) => `set ${delta.key} = ${delta.oldValue}`)
    .join('\n');

  return {
    ok: true,
    plan: {
      id: planId(input.mode, backup.sha256),
      createdAt: input.createdAt,
      mode: input.mode,
      profile: input.profile,
      firmware: backup.version,
      backupSha256: backup.sha256,
      sameSession,
      hardwareAudit,
      stickFirstAudit: input.mode === 'stick-first' ? input.stickFirstAudit : null,
      mechanicalHealth,
      deltas,
      cliBlock,
      rollbackCliBlock,
      diagnostics,
      blockers: [],
      writeRecommendationsAllowed: true,
    },
  };
}

function pickSameSessionBlocker(status: SameSessionStatus): PlanBlocker[] {
  const mapped = sameSessionBlocker(status);
  return mapped === null ? [] : [mapped];
}

function noDeltaDiagnostic(
  proposal: { readonly key: string; readonly category: ClampCategory },
  reason: 'equals-old' | 'crosses-bound' | 'invalid-value' | 'discrete-budget',
): PlanDiagnostic {
  const code = clampReasonCode(proposal.category);
  switch (reason) {
    case 'equals-old':
      return info(code, proposal.key, `clamped result equals the old value for ${proposal.key}; no delta`);
    case 'crosses-bound':
      return warn(code, proposal.key, `range bound change for ${proposal.key} would cross its paired bound; no delta`);
    case 'invalid-value':
      return warn(code, proposal.key, `requested value for ${proposal.key} is not usable; no delta`);
    case 'discrete-budget':
      return warn(
        code,
        proposal.key,
        `discrete change budget for ${proposal.key} already used this plan; no delta`,
      );
  }
}


const SHA256_RE = /^[0-9a-f]{64}$/;

/**
 * Validate every ChangePlan invariant from docs/03 section 10. Returns a
 * list of violation messages; empty means the plan satisfies the contract.
 */
export function checkChangePlanInvariants(plan: ChangePlan): string[] {
  const violations: string[] = [];
  const keys = new Set<string>();
  for (const delta of plan.deltas) {
    if (keys.has(delta.key)) violations.push(`duplicate delta key ${delta.key}`);
    keys.add(delta.key);
    if (!Number.isFinite(delta.confidence) || delta.confidence < 0 || delta.confidence > 1) {
      violations.push(`delta ${delta.key} confidence must be finite in [0, 1]`);
    }
    if (delta.clamped && (delta.requestedValue === null || delta.requestedValue === delta.newValue)) {
      violations.push(`clamped delta ${delta.key} requires requestedValue non-null and different from newValue`);
    }
    if (!delta.clamped && delta.requestedValue !== null) {
      violations.push(`unclamped delta ${delta.key} must carry requestedValue null`);
    }
  }
  const expectedCli = plan.deltas.map((delta) => `set ${delta.key} = ${delta.newValue}`).join('\n');
  const expectedRollback = plan.deltas
    .map((delta) => `set ${delta.key} = ${delta.oldValue}`)
    .join('\n');
  if (plan.cliBlock !== expectedCli) violations.push('cliBlock does not match deltas');
  if (plan.rollbackCliBlock !== expectedRollback) {
    violations.push('rollbackCliBlock does not restore exact old tokens');
  }
  if (plan.writeRecommendationsAllowed) {
    if (plan.blockers.length > 0) violations.push('allowed plan must have empty blockers');
    if (!SHA256_RE.test(plan.backupSha256)) violations.push('backupSha256 must be 64 lowercase hex');
    if (plan.mode === 'full-loop') {
      if (plan.sameSession.status !== 'verified') {
        violations.push('allowed full-loop plan requires a verified same-session pair');
      }
      if (plan.stickFirstAudit !== null) {
        violations.push('allowed full-loop plan must carry no StickFirstAudit');
      }
    } else {
      if (plan.sameSession.status !== 'not-applicable-stick-first') {
        violations.push('allowed stick-first plan requires the not-applicable status');
      }
      if (plan.stickFirstAudit === null || !isStickFirstAuditComplete(plan.stickFirstAudit)) {
        violations.push('allowed stick-first plan requires a complete StickFirstAudit');
      }
    }
  } else {
    if (plan.deltas.length > 0 || plan.cliBlock !== '' || plan.rollbackCliBlock !== '') {
      violations.push('blocked plan must have empty deltas and CLI blocks');
    }
    if (plan.blockers.length === 0) violations.push('blocked plan must have non-empty blockers');
  }
  const health = plan.mechanicalHealth;
  const aggressiveInvariant = health.scope === 'full-loop' && health.status === 'pass';
  if (health.aggressiveTuningAllowed !== aggressiveInvariant) {
    violations.push('mechanicalHealth.aggressiveTuningAllowed violates the contract invariant');
  }
  return violations;
}
