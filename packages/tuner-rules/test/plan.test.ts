import { describe, expect, it } from 'vitest';
import {
  buildChangePlan,
  buildStickFirstAudit,
  checkChangePlanInvariants,
} from '../src/index.js';
import type { ChangePlanInput } from '../src/index.js';
import {
  LOG_IDENTITY,
  healthPass,
  makeBackup,
  makeCapture,
  makeMetrics,
  makeQuestionnaire,
  makeSegment,
  makeStepReport,
} from './helpers.js';

const CREATED_AT = '2026-12-22T12:00:00.000Z';

function fullLoopInput(lines: readonly string[], overrides: Partial<ChangePlanInput> = {}): ChangePlanInput {
  return {
    backup: makeBackup(lines, '4.5', LOG_IDENTITY.identity),
    mode: 'full-loop',
    profile: '5-inch-racing',
    createdAt: CREATED_AT,
    logIdentity: { identity: LOG_IDENTITY.identity, family: '4.5' },
    metrics: null,
    dspReports: [],
    segments: [makeSegment('seg1', 'hover', true)],
    mechanicalHealth: healthPass(),
    stickFirstAudit: null,
    stickCapture: null,
    questionnaire: null,
    ...overrides,
  };
}

/** docs/04 section 9.3: feedforward conflict rule. */
describe('feedforward conflict rule', () => {
  it('active jitter + non-zero transition forces the "0" delta, exempt from the cap', () => {
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set feedforward_jitter_factor = 20',
      'set feedforward_transition = 100',
    ];
    const result = buildChangePlan(fullLoopInput(lines));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const delta = result.plan.deltas.find((d) => d.key === 'feedforward_transition');
    expect(delta).toBeDefined();
    expect(delta?.oldValue).toBe('100');
    expect(delta?.newValue).toBe('0');
    expect(delta?.oldNumeric).toBe(100);
    expect(delta?.newNumeric).toBe(0);
    expect(delta?.reasonCode).toBe('FF_TRANSITION_RESET_FOR_JITTER');
    expect(delta?.clamped).toBe(false);
    expect(delta?.requestedValue).toBeNull();
    expect(delta?.confidence).toBe(1);
    // LF-only CLI block; rollback restores the exact old token.
    expect(result.plan.cliBlock).toBe('set feedforward_transition = 0');
    expect(result.plan.cliBlock.includes('\r')).toBe(false);
    expect(result.plan.rollbackCliBlock).toBe('set feedforward_transition = 100');
  });

  it('jitter 0 means inactive: no forced reset', () => {
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set feedforward_jitter_factor = 0',
      'set feedforward_transition = 40',
    ];
    const result = buildChangePlan(fullLoopInput(lines));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key === 'feedforward_transition')).toBeUndefined();
  });

  it('transition already 0: no delta (zero is data, nothing to reset)', () => {
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set feedforward_jitter_factor = 7',
      'set feedforward_transition = 0',
    ];
    const result = buildChangePlan(fullLoopInput(lines));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas).toEqual([]);
  });

  it('missing jitter key: MISSING_CLI_VALUE diagnostic, no reset, no default fill', () => {
    const lines = ['set craft_name = Mach1', 'set feedforward_transition = 40'];
    const result = buildChangePlan(fullLoopInput(lines));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas).toEqual([]);
    const diagnostic = result.plan.diagnostics.find(
      (d) => d.code === 'MISSING_CLI_VALUE' && d.key === 'feedforward_jitter_factor',
    );
    expect(diagnostic).toBeDefined();
  });

  it('missing transition key: MISSING_CLI_VALUE diagnostic, no reset', () => {
    const lines = ['set craft_name = Mach1', 'set feedforward_jitter_factor = 7'];
    const result = buildChangePlan(fullLoopInput(lines));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas).toEqual([]);
    const diagnostic = result.plan.diagnostics.find(
      (d) => d.code === 'MISSING_CLI_VALUE' && d.key === 'feedforward_transition',
    );
    expect(diagnostic).toBeDefined();
  });

  it('the rule also runs in Stick-First mode (safety rules are mode-independent)', () => {
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set feedforward_jitter_factor = 7',
      'set feedforward_transition = 40',
    ];
    const result = buildChangePlan({
      backup: makeBackup(lines, '2025.12', LOG_IDENTITY.identity),
      mode: 'stick-first',
      profile: 'tinywhoop-1s',
      createdAt: CREATED_AT,
      logIdentity: null,
      metrics: null,
      dspReports: [],
      segments: [],
      mechanicalHealth: null,
      stickFirstAudit: buildStickFirstAudit(makeBackup(lines, '2025.12', LOG_IDENTITY.identity)),
      stickCapture: makeCapture(),
      questionnaire: makeQuestionnaire([]),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const delta = result.plan.deltas.find((d) => d.key === 'feedforward_transition');
    expect(delta?.reasonCode).toBe('FF_TRANSITION_RESET_FOR_JITTER');
  });
});

/** docs/04 section 9.1 step 6: conflict resolution. */
describe('conflict resolver', () => {
  const D_LINES = [
    'set craft_name = Mach1',
    'set motor_poles = 14',
    'set d_roll = 40',
    'set feedforward_jitter_factor = 0',
  ];

  it('an exact tie keeps the old value and records CONFLICT_NO_CHANGE', () => {
    const reports = [makeStepReport(45, 'hover'), makeStepReport(45, 'punch-outs')];
    const result = buildChangePlan(fullLoopInput(D_LINES, { dspReports: reports }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key === 'd_roll')).toBeUndefined();
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === 'CONFLICT_NO_CHANGE' && d.key === 'd_roll',
      ),
    ).toBe(true);
    // The plan is still allowed with zero deltas.
    expect(result.plan.writeRecommendationsAllowed).toBe(true);
    expect(result.plan.cliBlock).toBe('');
  });

  it('different confidence: the higher-confidence proposal wins', () => {
    const reports = [makeStepReport(45, 'hover'), makeStepReport(70, 'punch-outs')];
    const result = buildChangePlan(fullLoopInput(D_LINES, { dspReports: reports }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const delta = result.plan.deltas.find((d) => d.key === 'd_roll');
    expect(delta).toBeDefined();
    // Losing hover is weight 0.10 of 40 = 36; punch-outs won with its own
    // proposal (same key, same fraction): the winner is deterministic.
    expect(delta?.newNumeric).toBe(36);
    expect(
      delta?.evidence.some((ref) => ref.kind === 'step-response' && ref.ref.startsWith('punch-outs')),
    ).toBe(true);
  });

  it('the safety rule dominates competing proposals for the same key', () => {
    // jitter active + transition present: the safety reset must win and be
    // exactly "0", regardless of any other transition proposal.
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set d_roll = 40',
      'set feedforward_jitter_factor = 7',
      'set feedforward_transition = 40',
    ];
    const reports = [makeStepReport(45, 'hover'), makeStepReport(70, 'punch-outs')];
    const result = buildChangePlan(fullLoopInput(lines, { dspReports: reports }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const transition = result.plan.deltas.find((d) => d.key === 'feedforward_transition');
    expect(transition?.newValue).toBe('0');
    expect(transition?.reasonCode).toBe('FF_TRANSITION_RESET_FOR_JITTER');
    // Only the safety delta survives for that key: one delta per key.
    expect(result.plan.deltas.filter((d) => d.key === 'feedforward_transition')).toHaveLength(1);
  });

  it('one delta per CLI key across all rules', () => {
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set d_roll = 40',
      'set d_pitch = 38',
      'set feedforward_jitter_factor = 7',
      'set feedforward_transition = 40',
    ];
    const hover = makeStepReport(45, 'hover');
    const result = buildChangePlan(fullLoopInput(lines, { dspReports: [hover] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const keys = result.plan.deltas.map((delta) => delta.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

/** docs/03 section 10: plan invariants. */
describe('plan invariants', () => {
  const LINES = [
    'set craft_name = Mach1',
    'set motor_poles = 14',
    'set d_roll = 40',
    'set feedforward_jitter_factor = 20',
    'set feedforward_transition = 100',
  ];

  it('an allowed plan satisfies every invariant', () => {
    const result = buildChangePlan(fullLoopInput(LINES));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(checkChangePlanInvariants(result.plan)).toEqual([]);
  });

  it('a blocked plan has empty deltas/blocks and non-empty blockers', () => {
    const result = buildChangePlan(
      fullLoopInput(LINES, {
        logIdentity: { identity: { craftName: 'Mach2', buildDate: null, gitHash: null }, family: '4.5' },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const plan = result.plan;
    expect(plan.writeRecommendationsAllowed).toBe(false);
    expect(plan.deltas).toEqual([]);
    expect(plan.cliBlock).toBe('');
    expect(plan.rollbackCliBlock).toBe('');
    expect(plan.blockers.length).toBeGreaterThan(0);
    // Diagnostics never block and may coexist with blockers.
    expect(checkChangePlanInvariants(plan)).toEqual([]);
  });

  it('diagnostics never empty an otherwise allowed plan', () => {
    // Missing dyn_idle etc. produce diagnostics in stick-first; the plan
    // stays allowed with its safety delta.
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 12',
      'set feedforward_jitter_factor = 7',
      'set feedforward_transition = 40',
    ];
    const backup = makeBackup(lines, '2025.12', LOG_IDENTITY.identity);
    const result = buildChangePlan({
      backup,
      mode: 'stick-first',
      profile: 'tinywhoop-1s',
      createdAt: CREATED_AT,
      logIdentity: null,
      metrics: null,
      dspReports: [],
      segments: [],
      mechanicalHealth: null,
      stickFirstAudit: buildStickFirstAudit(backup),
      stickCapture: makeCapture(),
      questionnaire: makeQuestionnaire([
        { id: 'propwash', severity: 'moderate', notes: null },
      ]),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.writeRecommendationsAllowed).toBe(true);
    expect(result.plan.diagnostics.length).toBeGreaterThan(0);
    expect(result.plan.deltas.length).toBeGreaterThan(0);
    expect(checkChangePlanInvariants(result.plan)).toEqual([]);
  });

  it('rollback restores exact "0" tokens', () => {
    // jitter 0 with tremor evidence: the jitter rule proposes 0 -> 1, so the
    // rollback line must restore the exact old token "0".
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set feedforward_jitter_factor = 0',
      'set feedforward_transition = 0',
    ];
    const metrics = makeMetrics(25);
    const result = buildChangePlan(fullLoopInput(lines, { metrics }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const delta = result.plan.deltas.find((d) => d.key === 'feedforward_jitter_factor');
    expect(delta?.oldValue).toBe('0');
    expect(delta?.newValue).toBe('1');
    expect(result.plan.rollbackCliBlock).toContain('set feedforward_jitter_factor = 0');
  });

  it('the same inputs produce byte-identical plans (determinism)', () => {
    const first = buildChangePlan(fullLoopInput(LINES));
    const second = buildChangePlan(fullLoopInput(LINES));
    expect(first).toEqual(second);
  });

  it('a tampered duplicate-key plan fails the invariant checker', () => {
    const result = buildChangePlan(fullLoopInput(LINES));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const tampered = {
      ...result.plan,
      deltas: [...result.plan.deltas, { ...result.plan.deltas[0]! }],
    };
    expect(checkChangePlanInvariants(tampered).length).toBeGreaterThan(0);
  });
});
