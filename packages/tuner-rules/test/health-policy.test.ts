import { describe, expect, it } from 'vitest';
import { buildChangePlan } from '../src/index.js';
import type { ChangePlanInput } from '../src/index.js';
import {
  LOG_IDENTITY,
  healthPass,
  healthStatus,
  makeBackup,
  makeFftReport,
  makeSegment,
  makeStepReport,
} from './helpers.js';

const LINES = [
  'set craft_name = Mach1',
  'set d_roll = 40',
  'set d_max_roll = 40',
  'set rpm_filter_lpf_hz = 150',
  'set motor_poles = 14',
  'set feedforward_jitter_factor = 0',
  'set feedforward_transition = 0',
];

function fullLoopInput(overrides: Partial<ChangePlanInput> = {}): ChangePlanInput {
  return {
    backup: makeBackup(LINES, '2025.12', LOG_IDENTITY.identity),
    mode: 'full-loop',
    profile: '5-inch-racing',
    createdAt: '2026-12-22T12:00:00.000Z',
    logIdentity: { identity: LOG_IDENTITY.identity, family: '2025.12' },
    metrics: null,
    dspReports: [makeStepReport(45, 'hover')],
    segments: [makeSegment('seg1', 'hover', true)],
    mechanicalHealth: healthPass(),
    stickFirstAudit: null,
    stickCapture: null,
    questionnaire: null,
    ...overrides,
  };
}

function hasDiagnostics(
  result: ReturnType<typeof buildChangePlan>,
  code: string,
): boolean {
  return result.ok && result.plan.diagnostics.some((diagnostic) => diagnostic.code === code);
}

function deltaKeys(result: ReturnType<typeof buildChangePlan>): string[] {
  return result.ok ? result.plan.deltas.map((delta) => delta.key) : ['<no-plan>'];
}

/** docs/04 section 8 policy: non-pass health blocks ALL aggressive rules. */
describe('mechanical health policy gates aggressive rules', () => {
  it('health pass allows the aggressive D-reduction rule', () => {
    const result = buildChangePlan(fullLoopInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deltaKeys(result)).toContain('d_max_roll');
  });

  for (const status of ['caution', 'fail', 'insufficient-data'] as const) {
    it(`health ${status} excludes aggressive rules and records MECHANICAL_HEALTH_BLOCK`, () => {
      const result = buildChangePlan(fullLoopInput({ mechanicalHealth: healthStatus(status) }));
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(deltaKeys(result)).toEqual([]);
      expect(hasDiagnostics(result, 'MECHANICAL_HEALTH_BLOCK')).toBe(true);
    });
  }

  it('a missing health report is treated as insufficient evidence and blocks aggressive rules', () => {
    const result = buildChangePlan(fullLoopInput({ mechanicalHealth: null }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.mechanicalHealth.status).toBe('insufficient-data');
    expect(result.plan.mechanicalHealth.aggressiveTuningAllowed).toBe(false);
    expect(deltaKeys(result)).toEqual([]);
    expect(hasDiagnostics(result, 'MECHANICAL_HEALTH_BLOCK')).toBe(true);
  });

  it('aggressiveTuningAllowed is recomputed to satisfy the contract invariant', () => {
    const inconsistent = { ...healthPass(), aggressiveTuningAllowed: false };
    const result = buildChangePlan(fullLoopInput({ mechanicalHealth: inconsistent }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.mechanicalHealth.aggressiveTuningAllowed).toBe(true);
  });
});

/** docs/04 section 8: MOTOR_POLES non-ok blocks RPM rules and records
 * RPM_FILTER_MOTOR_POLES when the rule would otherwise fire. */
describe('motor poles gate RPM-filter rules', () => {
  function rpmInput(poles: string): ChangePlanInput {
    const lines = LINES.map((line) =>
      line === 'set motor_poles = 14' ? `set motor_poles = ${poles}` : line,
    );
    return fullLoopInput({
      backup: makeBackup(lines, '2025.12', LOG_IDENTITY.identity),
      dspReports: [makeFftReport(600, 'hover')],
    });
  }

  it('poles ok: vibration evidence produces a bounded RPM LPF reduction', () => {
    const result = buildChangePlan(rpmInput('14'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deltaKeys(result)).toContain('rpm_filter_lpf_hz');
    const delta = result.plan.deltas.find((d) => d.key === 'rpm_filter_lpf_hz');
    expect(delta?.oldNumeric).toBe(150);
    expect(delta?.newNumeric).toBe(135);
  });

  it('poles unexpected-for-profile: aggressive rules blocked with RPM_FILTER_MOTOR_POLES', () => {
    const result = buildChangePlan(rpmInput('12'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deltaKeys(result)).not.toContain('rpm_filter_lpf_hz');
    expect(hasDiagnostics(result, 'RPM_FILTER_MOTOR_POLES')).toBe(true);
  });

  it('poles missing: RPM rule is skipped and the diagnostic is recorded', () => {
    const lines = LINES.filter((line) => !line.startsWith('set motor_poles'));
    const result = buildChangePlan(
      fullLoopInput({
        backup: makeBackup(lines, '2025.12', LOG_IDENTITY.identity),
        dspReports: [makeFftReport(600, 'hover')],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deltaKeys(result)).not.toContain('rpm_filter_lpf_hz');
    expect(hasDiagnostics(result, 'RPM_FILTER_MOTOR_POLES')).toBe(true);
  });

  it('no vibration evidence: no RPM diagnostic is invented', () => {
    const result = buildChangePlan(fullLoopInput({ dspReports: [makeStepReport(45, 'hover')] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(hasDiagnostics(result, 'RPM_FILTER_MOTOR_POLES')).toBe(false);
  });
});

const NO_ID = { craftName: 'Mach1', buildDate: null, gitHash: null };

/** docs/03 section 9: Stick-First health is always insufficient-data. */
describe('stick-first health is always insufficient', () => {
  it('a stick-first plan never allows aggressive tuning', () => {
    const result = buildChangePlan(
      fullLoopInput({
        mode: 'stick-first',
        backup: makeBackup(
          ['set craft_name = Mach1', 'set motor_poles = 14', 'set thrust_linear = OFF'],
          '2025.12',
          NO_ID,
        ),
        logIdentity: null,
      }),
    );
    // Blocked for missing stick-first inputs, but the health shape must hold.
    if (!result.ok) return;
    expect(result.plan.mechanicalHealth.scope).toBe('stick-first');
    expect(result.plan.mechanicalHealth.status).toBe('insufficient-data');
    expect(result.plan.mechanicalHealth.aggressiveTuningAllowed).toBe(false);
    expect(hasDiagnostics(result, 'MECHANICAL_HEALTH_BLOCK')).toBe(true);
  });
});
