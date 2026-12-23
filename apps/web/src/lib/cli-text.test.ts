import type { ChangePlan } from '@pilottune/tuner-rules';
import { describe, expect, it } from 'vitest';
import { cliBlockText, rollbackBlockText } from './cli-text.js';

const firmware = { family: '4.5' as const, raw: 'Betaflight 4.5.0', major: 4, minor: 5, patch: 0 };
const sameSession = {
  status: 'verified' as const,
  backupSha256: 'a'.repeat(64),
  backupFirmware: '4.5' as const,
  logFirmware: '4.5' as const,
  fields: [],
  pairVerified: true,
};
const hardwareAudit = {
  motorPoles: null,
  expectedMotorPoles: null,
  motorPolesStatus: 'missing' as const,
  issues: [],
};
const health = {
  scope: 'full-loop' as const,
  status: 'pass' as const,
  checks: [],
  aggressiveTuningAllowed: true,
};

const allowedPlan: ChangePlan = {
  id: 'plan-x',
  createdAt: '2026-12-22T12:00:00.000Z',
  mode: 'full-loop',
  profile: 'unknown',
  firmware,
  backupSha256: 'a'.repeat(64),
  sameSession,
  hardwareAudit,
  stickFirstAudit: null,
  mechanicalHealth: health,
  deltas: [
    {
      key: 'feedforward_transition',
      oldValue: '25',
      newValue: '0',
      oldNumeric: 25,
      newNumeric: 0,
      reasonCode: 'FF_TRANSITION_RESET_FOR_JITTER',
      confidence: 0.9,
      riskLevel: 'low',
      clamped: false,
      requestedValue: null,
      evidence: [],
    },
    {
      key: 'd_roll',
      oldValue: '32',
      newValue: '42',
      oldNumeric: 32,
      newNumeric: 42,
      reasonCode: 'D_GAIN_STEP_CLAMPED',
      confidence: 0.7,
      riskLevel: 'medium',
      clamped: true,
      requestedValue: '52',
      evidence: [],
    },
  ],
  cliBlock: 'set feedforward_transition = 0\nset d_roll = 42',
  rollbackCliBlock: 'set feedforward_transition = 25\nset d_roll = 32',
  diagnostics: [],
  blockers: [],
  writeRecommendationsAllowed: true,
};

describe('CLI text building from a ChangePlan', () => {
  it('returns the exact delta lines and preserves zero tokens', () => {
    expect(cliBlockText(allowedPlan)).toBe('set feedforward_transition = 0\nset d_roll = 42');
    expect(rollbackBlockText(allowedPlan)).toBe(
      'set feedforward_transition = 25\nset d_roll = 32',
    );
  });

  it('keeps only selected lines, including a zero-valued token', () => {
    expect(cliBlockText(allowedPlan, new Set(['feedforward_transition']))).toBe(
      'set feedforward_transition = 0',
    );
    expect(rollbackBlockText(allowedPlan, new Set(['d_roll']))).toBe('set d_roll = 32');
    expect(cliBlockText(allowedPlan, new Set())).toBe('');
  });

  it('emits no CLI text when write recommendations are blocked', () => {
    const blocked: ChangePlan = {
      ...allowedPlan,
      deltas: [],
      cliBlock: '',
      rollbackCliBlock: '',
      blockers: [{ code: 'SAME_SESSION_MISMATCH', message: 'identity mismatch' }],
      writeRecommendationsAllowed: false,
    };
    expect(cliBlockText(blocked)).toBe('');
    expect(rollbackBlockText(blocked)).toBe('');
  });
});
