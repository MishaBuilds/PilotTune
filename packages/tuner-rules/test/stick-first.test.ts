import { describe, expect, it } from 'vitest';
import {
  buildHardwareAudit,
  buildStickFirstAudit,
  buildChangePlan,
  motorIdleKeyName,
  STICK_FIRST_ITEM_ORDER,
} from '../src/index.js';
import type { ChangePlanInput, StickFirstAudit } from '../src/index.js';
import {
  LOG_IDENTITY,
  makeBackup,
  makeCapture,
  makeQuestionnaire,
  NO_IDENTITY,
} from './helpers.js';

const CREATED_AT = '2026-12-22T12:00:00.000Z';

const COMPLETE_45 = [
  'set craft_name = Mach1',
  'set motor_poles = 14',
  'set dshot_bidir = ON',
  'set rpm_filter_harmonics = 1',
  'set rpm_filter_q = 500',
  'set rpm_filter_lpf_hz = 150',
  'set rpm_filter_fade_range_hz = 50',
  'set dyn_idle_min_rpm = 35',
  'set dyn_idle_p_gain = 50',
  'set dyn_idle_i_gain = 7',
  'set dyn_idle_max_increase = 45',
  'set dshot_idle_value = 550',
  'set thrust_linear = 0',
  'set vbat_sag_compensation = 0',
  'set yaw_spin_recovery = ON',
  'set feedforward_jitter_factor = 0',
];

/** 2025.12+ adds these RPM-filter keys and renames motor idle. */
const COMPLETE_MODERN = [
  ...COMPLETE_45,
  'set rpm_filter_weights = 80,80,80',
  'set rpm_filter_min_hz = 80',
  'set motor_idle = 550',
];

/** docs/03 section 2.2: StickFirstAudit item coverage and key resolution. */
describe('stick-first audit', () => {
  it('contains exactly one item per StickFirstAuditItemId in canonical order', () => {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const audit = buildStickFirstAudit(backup);
    expect(audit.mode).toBe('stick-first');
    expect(audit.items.map((item) => item.id)).toEqual(STICK_FIRST_ITEM_ORDER);
    expect(audit.items).toHaveLength(7);
  });

  it('resolves the BF 4.5 RPM-filter CLI keys exactly', () => {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const audit = buildStickFirstAudit(backup);
    const rpmItem = audit.items.find((item) => item.id === 'rpm-filters');
    expect(rpmItem?.cliKeys).toEqual([
      'dshot_bidir',
      'rpm_filter_harmonics',
      'rpm_filter_q',
      'rpm_filter_lpf_hz',
      'rpm_filter_fade_range_hz',
    ]);
    expect(rpmItem?.presence).toBe('present');
    expect(rpmItem?.rawSummary).toContain('rpm_filter_lpf_hz=150');
  });

  it('resolves the family-specific motor idle key: dshot_idle_value vs motor_idle', () => {
    const idle45 = buildStickFirstAudit(makeBackup(COMPLETE_45, '4.5', NO_IDENTITY));
    expect(motorIdleKeyName('4.5')).toBe('dshot_idle_value');
    expect(idle45.items.find((item) => item.id === 'dyn-idle')?.cliKeys).toContain('dshot_idle_value');

    const modern = buildStickFirstAudit(makeBackup(COMPLETE_45, '2025.12', NO_IDENTITY));
    expect(motorIdleKeyName('2025.12')).toBe('motor_idle');
    expect(motorIdleKeyName('2026.12+')).toBe('motor_idle');
    const modernIdle = modern.items.find((item) => item.id === 'dyn-idle');
    expect(modernIdle?.cliKeys).toContain('motor_idle');
    expect(modernIdle?.cliKeys).not.toContain('dshot_idle_value');
    // The 4.5 backup has no motor_idle: missing stays missing, no default.
    expect(modernIdle?.issues.map((issue) => issue.key)).toContain('motor_idle');
    expect(modernIdle?.values.find((value) => value.key === 'motor_idle')).toBeUndefined();
  });

  it('firmware-version uses the gated raw version and no CLI keys', () => {
    const backup = makeBackup(COMPLETE_45, '2025.12', LOG_IDENTITY.identity);
    const audit = buildStickFirstAudit(backup);
    const versionItem = audit.items.find((item) => item.id === 'firmware-version');
    expect(versionItem?.cliKeys).toEqual([]);
    expect(versionItem?.presence).toBe('present');
    expect(versionItem?.rawSummary).toBe('2025.12.0');
  });

  it('missing keys keep presence missing, rawSummary null, and MISSING_CLI_KEY issues', () => {
    const backup = makeBackup(['set motor_poles = 14'], '4.5', NO_IDENTITY);
    const audit = buildStickFirstAudit(backup);
    const rpmItem = audit.items.find((item) => item.id === 'rpm-filters');
    expect(rpmItem?.presence).toBe('missing');
    expect(rpmItem?.rawSummary).toBeNull();
    expect(rpmItem?.issues.every((issue) => issue.code === 'MISSING_CLI_KEY')).toBe(true);
    expect(rpmItem?.issues).toHaveLength(5);
    const dynIdle = audit.items.find((item) => item.id === 'dyn-idle');
    expect(dynIdle?.issues).toHaveLength(5);
  });

  it('a partially present item keeps found values and flags only the absent keys', () => {
    const lines = [
      'set motor_poles = 14',
      'set dyn_idle_min_rpm = 35',
      'set dyn_idle_p_gain = 50',
    ];
    const audit = buildStickFirstAudit(makeBackup(lines, '4.5', NO_IDENTITY));
    const dynIdle = audit.items.find((item) => item.id === 'dyn-idle');
    expect(dynIdle?.values).toHaveLength(2);
    expect(dynIdle?.issues.map((issue) => issue.key)).toEqual([
      'dyn_idle_i_gain',
      'dyn_idle_max_increase',
      'dshot_idle_value',
    ]);
    expect(dynIdle?.presence).toBe('missing');
  });

  it('the 2025.12 family resolves the modern RPM-filter key table', () => {
    const audit = buildStickFirstAudit(makeBackup(COMPLETE_MODERN, '2025.12', NO_IDENTITY));
    const rpmItem = audit.items.find((item) => item.id === 'rpm-filters');
    expect(rpmItem?.cliKeys).toEqual([
      'dshot_bidir',
      'rpm_filter_harmonics',
      'rpm_filter_q',
      'rpm_filter_lpf_hz',
      'rpm_filter_fade_range_hz',
      'rpm_filter_weights',
      'rpm_filter_min_hz',
    ]);
    expect(rpmItem?.presence).toBe('present');
  });

  it('zero values are data: vbat_sag_compensation = 0 is present, not missing', () => {
    const audit = buildStickFirstAudit(makeBackup(COMPLETE_45, '4.5', NO_IDENTITY));
    const vbat = audit.items.find((item) => item.id === 'vbat-sag-compensation');
    expect(vbat?.presence).toBe('present');
    expect(vbat?.rawSummary).toBe('vbat_sag_compensation=0');
  });
});

/** docs/03 section 2.2: HardwareAudit motor_poles advisory statuses. */
describe('hardware audit motor_poles statuses', () => {
  it('14 on a 5-inch profile is ok', () => {
    const audit = buildHardwareAudit(makeBackup(['set motor_poles = 14'], '4.5', NO_IDENTITY), '5-inch-racing');
    expect(audit.motorPolesStatus).toBe('ok');
    expect(audit.expectedMotorPoles).toBe(14);
    expect(audit.issues).toEqual([]);
  });

  it('12 on a 5-inch profile is unexpected-for-profile (advisory, not a fault)', () => {
    const audit = buildHardwareAudit(makeBackup(['set motor_poles = 12'], '4.5', NO_IDENTITY), '5-inch-freestyle');
    expect(audit.motorPolesStatus).toBe('unexpected-for-profile');
  });

  it('12 on a tinywhoop profile is ok', () => {
    const audit = buildHardwareAudit(makeBackup(['set motor_poles = 12'], '2025.12', NO_IDENTITY), 'tinywhoop-1s');
    expect(audit.motorPolesStatus).toBe('ok');
    expect(audit.expectedMotorPoles).toBe(12);
  });

  it('unknown profile yields unknown-profile with no expected hint', () => {
    const audit = buildHardwareAudit(makeBackup(['set motor_poles = 14'], '4.5', NO_IDENTITY), 'unknown');
    expect(audit.motorPolesStatus).toBe('unknown-profile');
    expect(audit.expectedMotorPoles).toBeNull();
  });

  it('missing motor_poles yields missing plus a MISSING_CLI_KEY issue', () => {
    const audit = buildHardwareAudit(makeBackup(['set p_roll = 55'], '4.5', NO_IDENTITY), '5-inch-racing');
    expect(audit.motorPolesStatus).toBe('missing');
    expect(audit.motorPoles).toBeNull();
    expect(audit.issues[0]?.code).toBe('MISSING_CLI_KEY');
  });
});

/** docs/03 section 10 invariant 4 + docs/04 section 10.5 stick-first flow. */
describe('stick-first plan flow', () => {
  function stickFirstInput(overrides: Partial<ChangePlanInput> = {}): ChangePlanInput {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    return {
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
      questionnaire: makeQuestionnaire([]),
      ...overrides,
    };
  }

  it('a complete stick-first plan is allowed, backup-only, with no aggressive deltas', () => {
    const result = buildChangePlan(stickFirstInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const plan = result.plan;
    expect(plan.writeRecommendationsAllowed).toBe(true);
    expect(plan.sameSession.status).toBe('not-applicable-stick-first');
    expect(plan.sameSession.logFirmware).toBeNull();
    expect(plan.stickFirstAudit).not.toBeNull();
    // No D/filter aggressive keys ever appear.
    for (const delta of plan.deltas) {
      expect(delta.key.startsWith('d_')).toBe(false);
      expect(delta.key.startsWith('rpm_filter')).toBe(false);
    }
    expect(plan.mechanicalHealth.scope).toBe('stick-first');
    expect(plan.mechanicalHealth.status).toBe('insufficient-data');
  });

  it('null audit/capture/questionnaire each block the plan', () => {
    for (const field of ['stickFirstAudit', 'stickCapture', 'questionnaire'] as const) {
      const result = buildChangePlan(stickFirstInput({ [field]: null }));
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.plan.writeRecommendationsAllowed).toBe(false);
      expect(result.plan.blockers[0]?.code).toBe('MISSING_CLI_VALUE');
      expect(result.plan.deltas).toEqual([]);
    }
  });

  it('an audit that does not cover all seven items blocks the plan', () => {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const partialAudit: StickFirstAudit = {
      mode: 'stick-first',
      version: backup.version,
      items: buildStickFirstAudit(backup).items.slice(0, 5),
    };
    const result = buildChangePlan(stickFirstInput({ stickFirstAudit: partialAudit }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.blockers[0]?.message).toContain('seven items');
  });

  it('throttle-nonlinearity + numeric thrust_linear = 0 is diagnostic-only, never ON/OFF', () => {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({
        backup,
        stickFirstAudit: buildStickFirstAudit(backup),
        questionnaire: makeQuestionnaire([
          { id: 'throttle-nonlinearity', severity: 'moderate', notes: null },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key === 'thrust_linear')).toBeUndefined();
    expect(result.plan.cliBlock).not.toContain('set thrust_linear');
    expect(result.plan.cliBlock).not.toContain('thrust_linear = ON');
    const diagnostic = result.plan.diagnostics.find((d) => d.key === 'thrust_linear');
    expect(diagnostic?.code).toBe('PROFILE_WEIGHT_DECISION');
    expect(diagnostic?.message).toContain('numeric');
    expect(diagnostic?.message).toContain('0');
  });

  it('legacy ON/OFF thrust_linear tokens are rejected as non-numeric with no delta', () => {
    const lines = COMPLETE_45.map((line) =>
      line === 'set thrust_linear = 0' ? 'set thrust_linear = OFF' : line,
    );
    const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({
        backup,
        stickFirstAudit: buildStickFirstAudit(backup),
        questionnaire: makeQuestionnaire([
          { id: 'throttle-nonlinearity', severity: 'moderate', notes: null },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key === 'thrust_linear')).toBeUndefined();
    expect(result.plan.cliBlock).not.toContain('set thrust_linear');
    expect(
      result.plan.diagnostics.some(
        (d) => d.key === 'thrust_linear' && d.message.includes('not numeric'),
      ),
    ).toBe(true);
  });

  it('mild throttle nonlinearity stays review-only (weak evidence, no delta)', () => {
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({
        backup,
        stickFirstAudit: buildStickFirstAudit(backup),
        questionnaire: makeQuestionnaire([
          { id: 'throttle-nonlinearity', severity: 'mild', notes: null },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key === 'thrust_linear')).toBeUndefined();
    expect(
      result.plan.diagnostics.some((d) => d.key === 'thrust_linear' && d.code === 'PROFILE_WEIGHT_DECISION'),
    ).toBe(true);
  });

  it('propwash with dyn_idle present emits a review diagnostic, not a guessed delta', () => {
    const result = buildChangePlan(
      stickFirstInput({
        questionnaire: makeQuestionnaire([{ id: 'propwash', severity: 'severe', notes: null }]),
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.deltas.find((d) => d.key.startsWith('dyn_idle'))).toBeUndefined();
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === 'PROFILE_WEIGHT_DECISION' && d.key === 'dyn_idle_min_rpm',
      ),
    ).toBe(true);
  });

  it('propwash with dyn_idle missing emits MISSING_CLI_VALUE, never a default', () => {
    const lines = COMPLETE_45.filter((line) => !line.startsWith('set dyn_idle_min_rpm'));
    const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({
        backup,
        stickFirstAudit: buildStickFirstAudit(backup),
        questionnaire: makeQuestionnaire([{ id: 'propwash', severity: 'severe', notes: null }]),
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === 'MISSING_CLI_VALUE' && d.key === 'dyn_idle_min_rpm',
      ),
    ).toBe(true);
  });

  it('a mismatched motor_poles on the profile records MOTOR_POLES_REVIEW', () => {
    // Profile is tinywhoop-1s (expected 12); the backup carries 14 poles.
    const backup = makeBackup(COMPLETE_45, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({ backup, stickFirstAudit: buildStickFirstAudit(backup) }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.diagnostics.some((d) => d.code === 'MOTOR_POLES_REVIEW'),
    ).toBe(true);
  });

  it('warns when dshot_bidir is ON but rpm_filter_harmonics is 0', () => {
    const lines = COMPLETE_45.map((line) =>
      line.startsWith('set rpm_filter_harmonics') ? 'set rpm_filter_harmonics = 0' : line,
    );
    const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({ backup, stickFirstAudit: buildStickFirstAudit(backup) }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === 'PROFILE_WEIGHT_DECISION' && d.key === 'rpm_filter_harmonics',
      ),
    ).toBe(true);
    expect(result.plan.deltas.find((d) => d.key.startsWith('rpm_filter'))).toBeUndefined();
  });

  it('warns when rpm_filter_harmonics > 0 but dshot_bidir is OFF', () => {
    const lines = COMPLETE_45.map((line) =>
      line.startsWith('set dshot_bidir') ? 'set dshot_bidir = OFF' : line,
    );
    const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
    const result = buildChangePlan(
      stickFirstInput({ backup, stickFirstAudit: buildStickFirstAudit(backup) }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === 'PROFILE_WEIGHT_DECISION' && d.key === 'dshot_bidir',
      ),
    ).toBe(true);
  });
});
