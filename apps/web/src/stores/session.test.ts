/**
 * Store state transitions for blocked states: no backup, rejected firmware
 * version, and every non-verified same-session status block the plan gate
 * with an explicit reason. No browser APIs and no network calls.
 */
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BlackboxLogHeader } from '@pilottune/bb-parser';
import { useSessionStore } from './session.js';

const SUPPORTED_DIFF = [
  '# diff all',
  '# version',
  '# Betaflight / PT-SIM (PT-SIM) 4.5.0 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
  '# board_name PT-SIM',
  '# build_date 2026-11-01T10:00:00Z',
  '# git_hash pt4n5y0',
  'set craft_name = PT-SYN-A',
  'set motor_poles = 14',
  '',
].join('\n');

const UNSUPPORTED_DIFF = SUPPORTED_DIFF.replace(/4\.5\.0/g, '4.4.0');

function fakeHeader(craftName: string, family: '4.5' | '2026.12+'): BlackboxLogHeader {
  return {
    version:
      family === '4.5'
        ? { family, raw: 'Betaflight 4.5.0', major: 4, minor: 5, patch: 0 }
        : { family, raw: 'Betaflight 2026.12.0', major: 2026, minor: 12, patch: 0 },
    rawVersion: family === '4.5' ? 'Betaflight 4.5.0' : 'Betaflight 2026.12.0',
    identity: { craftName, buildDate: '2026-11-01T10:00:00Z', gitHash: 'pt4n5y0' },
    firmwareName: 'Betaflight',
    boardInfo: 'PT-SIM',
    rawHeaders: {},
    fieldNames: ['time'],
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('blocked-state transitions', () => {
  it('starts with an explicit no-backup blocked reason', () => {
    const store = useSessionStore();
    expect(store.planGate.ok).toBe(false);
    expect(store.planGate.reason).toContain('No gated diff all backup');
    store.buildPlanNow();
    expect(store.plan).toBeNull();
    expect(store.planBlockers?.[0]?.code).toBe('BACKUP_MISSING');
  });

  it('rejects an unsupported firmware version and blocks everything after it', async () => {
    const store = useSessionStore();
    await store.loadBackupText(UNSUPPORTED_DIFF);
    expect(store.backup).toBeNull();
    expect(store.backupRejection?.gate.ok).toBe(false);
    expect(store.planGate.ok).toBe(false);
    expect(store.planGate.reason).toContain('rejected');
  });

  it('blocks full-loop recommendations without a verified log pair', async () => {
    const store = useSessionStore();
    await store.loadBackupText(SUPPORTED_DIFF);
    expect(store.backup?.version.family).toBe('4.5');
    // No log yet.
    expect(store.planGate.ok).toBe(false);

    // Wrong firmware family in the log: firmware-mismatch.
    store.logHeader = fakeHeader('PT-SYN-A', '2026.12+');
    expect(store.sameSession?.status).toBe('firmware-mismatch');
    expect(store.planGate.ok).toBe(false);
    expect(store.planGate.reason).toContain('firmware-mismatch');

    // Same family but contradicting identity: mismatch.
    store.logHeader = fakeHeader('PT-OTHER', '4.5');
    expect(store.sameSession?.status).toBe('mismatch');
    store.buildPlanNow();
    expect(store.plan?.writeRecommendationsAllowed).toBe(false);
    expect(store.plan?.blockers[0]?.code).toBe('SAME_SESSION_MISMATCH');
    expect(store.plan?.cliBlock).toBe('');
    expect(store.plan?.deltas).toHaveLength(0);

    // Matching identity verifies and unblocks.
    store.logHeader = fakeHeader('PT-SYN-A', '4.5');
    expect(store.sameSession?.status).toBe('verified');
    expect(store.planGate.ok).toBe(true);
  });

  it('stick-first requires audit, capture, duration, and questionnaire', async () => {
    const store = useSessionStore();
    store.setMode('stick-first');
    await store.loadBackupText(SUPPORTED_DIFF);
    expect(store.stickAudit?.items).toHaveLength(7);
    expect(store.planGate.ok).toBe(false);
    expect(store.planGate.reason).toContain('No stick capture');

    // A too-short capture keeps the explicit insufficient state.
    store.captureRecord = {
      id: 'cap',
      capturedAt: '2026-12-22T12:00:00.000Z',
      source: 'gamepad',
      deviceLabel: null,
      timebase: { sampleRateHz: 60, effectiveRxRateHz: 60 },
      sampleCount: 30,
      durationS: 0.5,
      columns: {
        timeS: [],
        roll: [],
        pitch: [],
        yaw: [],
        throttle: [],
      },
    };
    store.captureInsufficient = true;
    expect(store.planGate.ok).toBe(false);
    expect(store.planGate.reason).toContain('shorter than');

    store.captureInsufficient = false;
    store.setQuestionnaire({
      schemaVersion: 1,
      answers: [],
      goals: [],
      otherNotes: null,
    });
    expect(store.planGate.ok).toBe(true);
  });
});
