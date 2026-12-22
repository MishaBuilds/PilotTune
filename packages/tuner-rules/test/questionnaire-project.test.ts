import { describe, expect, it } from 'vitest';
import { buildChangePlan, buildStickFirstAudit, validateProjectJson } from '../src/index.js';
import type { PilotTuneProjectV1, SessionRecordV1 } from '../src/index.js';
import {
  LOG_IDENTITY,
  healthPass,
  makeBackup,
  makeCapture,
  makeMetrics,
  makeQuestionnaire,
  makeSegment,
} from './helpers.js';

const CREATED_AT = '2026-12-22T12:00:00.000Z';

const STICK_FIRST_LINES = [
  'set craft_name = Mach1',
  'set motor_poles = 12',
  'set rpm_filter_harmonics = 1',
  'set rpm_filter_q = 500',
  'set rpm_filter_lpf_hz = 150',
  'set rpm_filter_fade_range_hz = 50',
  'set dyn_idle_min_rpm = 35',
  'set dyn_idle_p_gain = 50',
  'set dyn_idle_i_gain = 7',
  'set dyn_idle_max_increase = 45',
  'set thrust_linear = OFF',
  'set vbat_sag_compensation = 0',
  'set yaw_spin_recovery = ON',
  'set feedforward_jitter_factor = 7',
  'set feedforward_transition = 40',
];

function stickFirstSession(overrides: Partial<SessionRecordV1> = {}): SessionRecordV1 {
  const backup = makeBackup(STICK_FIRST_LINES, '2025.12', LOG_IDENTITY.identity);
  const planResult = buildChangePlan({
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
      { id: 'throttle-nonlinearity', severity: 'moderate', notes: null },
    ]),
  });
  if (!planResult.ok) throw new Error('stick-first plan unexpectedly blocked');
  return {
    id: 'session-1',
    createdAt: CREATED_AT,
    profile: 'tinywhoop-1s',
    mode: 'stick-first',
    logReference: null,
    rawCliBackup: backup,
    sameSession: planResult.plan.sameSession,
    hardwareAudit: planResult.plan.hardwareAudit,
    stickFirstAudit: planResult.plan.stickFirstAudit,
    stickCapture: makeCapture(),
    questionnaire: makeQuestionnaire([
      { id: 'throttle-nonlinearity', severity: 'moderate', notes: null },
    ]),
    segments: [],
    metrics: null,
    dspReports: [],
    mechanicalHealth: planResult.plan.mechanicalHealth,
    plan: planResult.plan,
    ...overrides,
  };
}

function fullLoopSession(): SessionRecordV1 {
  const lines = [
    'set craft_name = Mach1',
    'set motor_poles = 14',
    'set d_roll = 40',
    'set feedforward_jitter_factor = 20',
    'set feedforward_transition = 100',
  ];
  const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
  const planResult = buildChangePlan({
    backup,
    mode: 'full-loop',
    profile: '5-inch-racing',
    createdAt: CREATED_AT,
    logIdentity: { identity: LOG_IDENTITY.identity, family: '4.5' },
    metrics: makeMetrics(0),
    dspReports: [],
    segments: [makeSegment('seg1', 'hover', true)],
    mechanicalHealth: healthPass(),
    stickFirstAudit: null,
    stickCapture: null,
    questionnaire: null,
  });
  if (!planResult.ok) throw new Error('full-loop plan unexpectedly blocked');
  return {
    id: 'session-2',
    createdAt: CREATED_AT,
    profile: '5-inch-racing',
    mode: 'full-loop',
    logReference: { fileName: 'log.bbl', byteLength: 1024, sha256: makeBackup(lines, '4.5').sha256 },
    rawCliBackup: backup,
    sameSession: planResult.plan.sameSession,
    hardwareAudit: planResult.plan.hardwareAudit,
    stickFirstAudit: null,
    stickCapture: null,
    questionnaire: null,
    segments: [makeSegment('seg1', 'hover', true)],
    metrics: makeMetrics(0),
    dspReports: [],
    mechanicalHealth: planResult.plan.mechanicalHealth,
    plan: planResult.plan,
  };
}

function projectOf(sessions: readonly SessionRecordV1[]): PilotTuneProjectV1 {
  return {
    schemaVersion: 1,
    appVersion: '0.1.0',
    exportedAt: CREATED_AT,
    sessions,
  };
}

/** docs/03 section 11: questionnaire + capture + plan round-trip. */
describe('stick-first project JSON round-trip', () => {
  it('a complete stick-first session with a plan round-trips through JSON', () => {
    const project = projectOf([stickFirstSession()]);
    const parsed: unknown = JSON.parse(JSON.stringify(project));
    const result = validateProjectJson(parsed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.sessions).toHaveLength(1);
    const session = result.project.sessions[0];
    if (session === undefined) return;
    expect(session.plan).not.toBeNull();
    expect(session.stickFirstAudit?.items).toHaveLength(7);
    expect(session.stickCapture?.columns.timeS[0]).toBe(0);
    expect(session.questionnaire?.answers[0]?.id).toBe('throttle-nonlinearity');
  });

  it('zero survives the round trip: timeS starts at 0 and old value "0" stays "0"', () => {
    // jitter 0 -> the tremor rule proposes 1; rollback keeps the exact "0".
    const lines = [
      'set craft_name = Mach1',
      'set motor_poles = 14',
      'set d_roll = 40',
      'set feedforward_jitter_factor = 0',
      'set feedforward_transition = 0',
    ];
    const backup = makeBackup(lines, '4.5', LOG_IDENTITY.identity);
    const planResult = buildChangePlan({
      backup,
      mode: 'full-loop',
      profile: '5-inch-freestyle',
      createdAt: CREATED_AT,
      logIdentity: { identity: LOG_IDENTITY.identity, family: '4.5' },
      metrics: makeMetrics(25),
      dspReports: [],
      segments: [makeSegment('seg1', 'hover', true)],
      mechanicalHealth: healthPass(),
      stickFirstAudit: null,
      stickCapture: null,
      questionnaire: null,
    });
    if (!planResult.ok) throw new Error('plan blocked');
    const jitterDelta = planResult.plan.deltas.find(
      (delta) => delta.key === 'feedforward_jitter_factor',
    );
    expect(jitterDelta?.oldValue).toBe('0');
    const parsed: unknown = JSON.parse(JSON.stringify(projectOf([fullLoopSession()])));
    const result = validateProjectJson(parsed);
    expect(result.ok).toBe(true);
  });

  it('a full-loop session with an allowed plan round-trips', () => {
    const parsed: unknown = JSON.parse(JSON.stringify(projectOf([fullLoopSession()])));
    const result = validateProjectJson(parsed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.sessions[0]?.plan?.cliBlock).toContain('set feedforward_transition = 0');
  });

  it('an incomplete stick-first session with a plan is rejected (no partial import)', () => {
    const project = projectOf([stickFirstSession({ questionnaire: null })]);
    const parsed: unknown = JSON.parse(JSON.stringify(project));
    const result = validateProjectJson(parsed);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('INVALID_PROJECT');
    expect(result.message).toContain('stick-first session with a plan');
  });

  it('stickCapture missing while a plan exists is rejected', () => {
    const project = projectOf([stickFirstSession({ stickCapture: null })]);
    const result = validateProjectJson(JSON.parse(JSON.stringify(project)));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('INVALID_PROJECT');
  });
});

/** docs/03 section 12: runtime validation checklist. */
describe('project import validation', () => {
  it('rejects a non-object', () => {
    const result = validateProjectJson('nope');
    expect(result).toEqual({
      ok: false,
      code: 'INVALID_PROJECT',
      message: 'project must be a JSON object',
    });
  });

  it('rejects an unsupported schemaVersion without partial import', () => {
    const result = validateProjectJson({ schemaVersion: 2 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION');
  });

  it('rejects a missing schemaVersion as MISSING_FIELD', () => {
    const result = validateProjectJson({ appVersion: '0.1.0', exportedAt: CREATED_AT, sessions: [] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('MISSING_FIELD');
    expect(result.message).toContain('schemaVersion');
  });

  it('rejects missing top-level required fields', () => {
    for (const field of ['appVersion', 'exportedAt', 'sessions'] as const) {
      const project = projectOf([]);
      const stripped: Record<string, unknown> = { ...project };
      delete stripped[field];
      const result = validateProjectJson(stripped);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toBe('MISSING_FIELD');
      expect(result.message).toContain(field);
    }
  });

  it('duplicate symptom ids are rejected; an empty questionnaire is valid', () => {
    const duplicate = stickFirstSession({
      questionnaire: {
        schemaVersion: 1,
        answers: [
          { id: 'propwash', severity: 'mild', notes: null },
          { id: 'propwash', severity: 'severe', notes: null },
        ],
        goals: [],
        otherNotes: null,
      },
    });
    const duplicateResult = validateProjectJson(JSON.parse(JSON.stringify(projectOf([duplicate]))));
    expect(duplicateResult.ok).toBe(false);
    if (duplicateResult.ok) return;
    expect(duplicateResult.code).toBe('INVALID_PROJECT');
    expect(duplicateResult.message).toContain('duplicate symptom id');

    const empty = stickFirstSession({
      questionnaire: { schemaVersion: 1, answers: [], goals: [], otherNotes: null },
    });
    const emptyResult = validateProjectJson(JSON.parse(JSON.stringify(projectOf([empty]))));
    expect(emptyResult.ok).toBe(true);
  });

  it('duplicate goals are rejected', () => {
    const duplicate = stickFirstSession({
      questionnaire: {
        schemaVersion: 1,
        answers: [],
        goals: ['racing-precision', 'racing-precision'],
        otherNotes: null,
      },
    });
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([duplicate]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('duplicate goal');
  });

  it('capture column length mismatch is rejected', () => {
    const capture = makeCapture(4);
    const broken = {
      ...capture,
      columns: { ...capture.columns, roll: [0, 0, 0] },
    };
    const session = stickFirstSession({ stickCapture: broken });
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([session]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('must equal sampleCount');
  });

  it('non-monotonic capture timeS is rejected', () => {
    const capture = makeCapture(3);
    const broken = {
      ...capture,
      columns: { ...capture.columns, timeS: [0, 0.02, 0.01] },
    };
    const session = stickFirstSession({ stickCapture: broken });
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([session]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('strictly increasing');
  });

  it('plan backupSha256 must match the embedded rawCliBackup', () => {
    const session = stickFirstSession();
    const tampered = {
      ...session,
      plan:
        session.plan === null
          ? null
          : { ...session.plan, backupSha256: 'f'.repeat(64) },
    };
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([tampered]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('backupSha256');
  });

  it('a tampered blocked-shape plan (allowed with non-empty blockers) is rejected', () => {
    const session = stickFirstSession();
    if (session.plan === null) throw new Error('plan missing');
    const tampered = {
      ...session,
      plan: { ...session.plan, blockers: [{ code: 'BACKUP_MISSING' as const, message: 'x' }] },
    };
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([tampered]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('invariants');
  });

  it('mechanicalHealth must satisfy the aggressiveTuningAllowed invariant', () => {
    const session = fullLoopSession();
    if (session.mechanicalHealth === null) throw new Error('health missing');
    const tampered = {
      ...session,
      mechanicalHealth: { ...session.mechanicalHealth, aggressiveTuningAllowed: false },
    };
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([tampered]))));
    expect(result.ok).toBe(false);
  });

  it('an unconfirmed non-heuristic segment is rejected', () => {
    const session = fullLoopSession();
    const broken = {
      ...session,
      segments: [
        {
          id: 'seg-x',
          kind: 'hover' as const,
          startS: 0,
          endS: 5,
          suggestedByHeuristic: false,
          confirmedByPilot: false,
          heuristicConfidence: null,
        },
      ],
    };
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([broken]))));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('heuristic suggestions');
  });

  it('a dsp report with valid structure survives JSON round-trip', () => {
    const session = stickFirstSession();
    // JSON representation of a spectrum: plain arrays (Float64Array does
    // not survive JSON.stringify; the validator accepts both forms).
    const report = {
      group: 'hover' as const,
      quality: { status: 'ok' as const, reasons: [] },
      fftFiltered: {
        source: 'filtered-gyro' as const,
        sampleRateHz: 2000,
        segmentSamples: 1024,
        resample: { sourceRateHz: 2000, targetRateHz: 2000, method: 'none' as const },
        axes: {
          roll: {
            axis: 'roll' as const,
            frequenciesHz: [100, 150, 200],
            psd: [1, 4, 2],
            peaks: [{ frequencyHz: 150, psd: 4, prominenceDb: 14 }],
            bandRmsDps: 250,
          },
          pitch: null,
          yaw: null,
        },
        quality: { status: 'ok' as const, reasons: [] },
      },
      fftUnfiltered: null,
      stepResponse: null,
    } as unknown as import('../src/index.js').DspReport;
    const withReport = { ...session, dspReports: [report] };
    const result = validateProjectJson(JSON.parse(JSON.stringify(projectOf([withReport]))));
    expect(result.ok).toBe(true);
  });
});
