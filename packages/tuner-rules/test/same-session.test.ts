import { describe, expect, it } from 'vitest';
import { buildChangePlan, matchSameSession, stickFirstSameSession } from '../src/index.js';
import type { ChangePlanInput } from '../src/index.js';
import {
  LOG_IDENTITY,
  healthPass,
  makeBackup,
  makeSegment,
  NO_IDENTITY,
} from './helpers.js';

const BASE_LINES = [
  'set craft_name = Mach1',
  'set feedforward_jitter_factor = 0',
  'set motor_poles = 14',
];

function fullLoopInput(overrides: Partial<ChangePlanInput> = {}): ChangePlanInput {
  return {
    backup: makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity),
    mode: 'full-loop',
    profile: '5-inch-racing',
    createdAt: '2026-12-22T12:00:00.000Z',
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

/** docs/03 section 3 rules 1-9: same-session gate matrix. */
describe('same-session gate matrix', () => {
  it('verified: matching craft name, build date, and git hash', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const check = matchSameSession(backup, LOG_IDENTITY);
    expect(check.status).toBe('verified');
    expect(check.pairVerified).toBe(true);
    expect(check.backupSha256).toBe(backup.sha256);
  });

  it('craftName mismatch produces status mismatch and a blocked plan', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const check = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, craftName: 'Mach2' },
      family: '4.5',
    });
    expect(check.status).toBe('mismatch');
    const result = buildChangePlan(
      fullLoopInput({
        logIdentity: { identity: { ...LOG_IDENTITY.identity, craftName: 'Mach2' }, family: '4.5' },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.writeRecommendationsAllowed).toBe(false);
    expect(result.plan.blockers[0]?.code).toBe('SAME_SESSION_MISMATCH');
    expect(result.plan.deltas).toEqual([]);
    expect(result.plan.cliBlock).toBe('');
    expect(result.plan.rollbackCliBlock).toBe('');
  });

  it('buildDate mismatch produces mismatch', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const check = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, buildDate: '2025-12-31' },
      family: '4.5',
    });
    expect(check.status).toBe('mismatch');
  });

  it('gitHash mismatch produces mismatch; gitHash comparison is case-insensitive', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const upper = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, gitHash: 'ABC123' },
      family: '4.5',
    });
    expect(upper.status).toBe('verified');
    const different = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, gitHash: 'def456' },
      family: '4.5',
    });
    expect(different.status).toBe('mismatch');
  });

  it('firmware family mismatch produces firmware-mismatch and blocks the plan', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const check = matchSameSession(backup, { identity: LOG_IDENTITY.identity, family: '2025.12' });
    expect(check.status).toBe('firmware-mismatch');
    const result = buildChangePlan(
      fullLoopInput({ logIdentity: { identity: LOG_IDENTITY.identity, family: '2025.12' } }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.blockers[0]?.code).toBe('SAME_SESSION_MISMATCH');
  });

  it('missing identity on both sides produces insufficient-identity and blocks the plan', () => {
    const backup = makeBackup(BASE_LINES, '4.5', NO_IDENTITY);
    const check = matchSameSession(backup, { identity: NO_IDENTITY, family: '4.5' });
    expect(check.status).toBe('insufficient-identity');
    expect(check.pairVerified).toBe(false);
    const result = buildChangePlan(
      fullLoopInput({ backup, logIdentity: { identity: NO_IDENTITY, family: '4.5' } }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.blockers[0]?.code).toBe('SAME_SESSION_INSUFFICIENT_IDENTITY');
  });

  it('one-sided identity (backup only) is insufficient-identity, never verified', () => {
    const backup = makeBackup(BASE_LINES, '4.5', LOG_IDENTITY.identity);
    const check = matchSameSession(backup, { identity: NO_IDENTITY, family: '4.5' });
    expect(check.status).toBe('insufficient-identity');
    expect(check.fields[0]?.match).toBeNull();
  });

  it('outer whitespace is trimmed; internal whitespace is preserved', () => {
    const backup = makeBackup(BASE_LINES, '4.5', { ...LOG_IDENTITY.identity, craftName: ' Mach 1 ' });
    const trimmed = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, craftName: 'Mach 1' },
      family: '4.5',
    });
    expect(trimmed.status).toBe('verified');
    const internal = matchSameSession(backup, {
      identity: { ...LOG_IDENTITY.identity, craftName: 'Mach  1' },
      family: '4.5',
    });
    expect(internal.status).toBe('mismatch');
  });

  it('missing backup produces status missing-backup and no plan object', () => {
    const check = matchSameSession(null, LOG_IDENTITY);
    expect(check.status).toBe('missing-backup');
    expect(check.backupSha256).toBeNull();
    const result = buildChangePlan(fullLoopInput({ backup: null }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.blockers[0]?.code).toBe('BACKUP_MISSING');
  });

  it('a missing log header (null logIdentity) is insufficient-identity, not verified', () => {
    const result = buildChangePlan(fullLoopInput({ logIdentity: null }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.sameSession.status).toBe('insufficient-identity');
    expect(result.plan.writeRecommendationsAllowed).toBe(false);
  });

  it('Stick-First same-session is not-applicable and never claims verification', () => {
    const backup = makeBackup(BASE_LINES, '4.5', NO_IDENTITY);
    const check = stickFirstSameSession(backup);
    expect(check.status).toBe('not-applicable-stick-first');
    expect(check.fields).toEqual([]);
    expect(check.logFirmware).toBeNull();
    expect(check.pairVerified).toBe(false);
    expect(check.backupSha256).toBe(backup.sha256);
  });
});

/** docs/03 section 10 invariant 4: Full Loop writes require verified. */
describe('full loop blocked unless verified', () => {
  it('verified session produces an allowed plan', () => {
    const result = buildChangePlan(fullLoopInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.writeRecommendationsAllowed).toBe(true);
    expect(result.plan.blockers).toEqual([]);
    expect(result.plan.stickFirstAudit).toBeNull();
  });

  it('blocked plans still carry the backup hash, health, and hardware audit', () => {
    const result = buildChangePlan(
      fullLoopInput({ logIdentity: { identity: NO_IDENTITY, family: '4.5' } }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const plan = result.plan;
    expect(plan.backupSha256).toBe(plan.sameSession.backupSha256);
    expect(plan.hardwareAudit.motorPolesStatus).toBe('ok');
    expect(plan.mechanicalHealth.scope).toBe('full-loop');
  });
});
