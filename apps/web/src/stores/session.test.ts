/**
 * Store state transitions for blocked states: no backup, rejected firmware
 * version, and every non-verified same-session status block the plan gate
 * with an explicit reason. No browser APIs and no network calls.
 */
import { readFile } from 'node:fs/promises';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import {
  AutoDetectBlackboxParser,
  type BlackboxLogHeader,
  type BlackboxFrameBatch,
  type BlackboxSessionSummary,
  type ParseEvent,
} from '@pilottune/bb-parser';
import type { MechanicalHealthReport } from '@pilottune/dsp-engine';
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

function health(status: MechanicalHealthReport['status']): MechanicalHealthReport {
  return {
    scope: 'full-loop',
    status,
    checks: [],
    aggressiveTuningAllowed: status === 'pass',
  };
}

async function readyFullLoopStore() {
  const store = useSessionStore();
  store.setMode('full-loop');
  store.setProfile('5-inch-racing');
  await store.loadBackupText(SUPPORTED_DIFF);
  store.logHeader = fakeHeader('PT-SYN-A', '4.5');
  store.health = health('pass');
  return store;
}

describe('PR-24a evidence revision and stale plan guard', () => {
  it('pass health -> new Hover segment -> fail health blocks the old plan as stale', async () => {
    const store = await readyFullLoopStore();
    store.buildPlanNow();
    expect(store.activePlan).not.toBeNull();
    expect(store.stalePlanBlocked).toBe(false);

    // New maneuver evidence (a Hover label) changes the fingerprint.
    store.addSegment('hover', 1, 2);
    expect(store.plan).not.toBeNull();
    expect(store.activePlan).toBeNull();
    expect(store.stalePlanBlocked).toBe(true);

    // Rebuild against the new evidence, then a health fail change stales it too.
    store.buildPlanNow();
    expect(store.activePlan).not.toBeNull();
    store.health = health('fail');
    expect(store.activePlan).toBeNull();
    expect(store.stalePlanBlocked).toBe(true);
  });

  it('profile change during analysis is not rebuilt and stales the old plan', async () => {
    const store = await readyFullLoopStore();
    store.buildPlanNow();
    expect(store.activePlan?.profile).toBe('5-inch-racing');

    store.analysisBusy = true;
    store.setProfile('5-inch-freestyle');
    // Build is blocked while the analysis is running.
    store.buildPlanNow();
    expect(store.plan?.profile).toBe('5-inch-racing');
    expect(store.activePlan).toBeNull();
    expect(store.stalePlanBlocked).toBe(true);

    store.analysisBusy = false;
    store.buildPlanNow();
    expect(store.activePlan?.profile).toBe('5-inch-freestyle');
    expect(store.stalePlanBlocked).toBe(false);

    store.setMode('stick-first');
    expect(store.activePlan).toBeNull();
    expect(store.stalePlanBlocked).toBe(true);
  });
});

describe('PR-24a multi-session headers stay per session.index', () => {
  it('switching sessions uses the selected header for display and same-session gate', async () => {
    const bytes = await readFile(
      new URL('../../../../fixtures/blackbox/bf-2026.12-binary-multi.bbl', import.meta.url),
    );
    const events: ParseEvent[] = [];
    for await (const event of new AutoDetectBlackboxParser().parse(
      (async function* () {
        yield new Uint8Array(bytes);
      })(),
    )) {
      events.push(event);
    }
    const batches = events
      .filter((event) => event.type === 'batch')
      .map((event) => (event.type === 'batch' ? (event.batch as BlackboxFrameBatch) : null))
      .filter((batch): batch is BlackboxFrameBatch => batch !== null);
    const summaryEvent = events.find((event) => event.type === 'summary');
    if (summaryEvent?.type !== 'summary') throw new Error('expected summary');
    const headerMap = new Map<number, BlackboxLogHeader>();
    for (const event of events) {
      if (event.type === 'header') {
        headerMap.set(event.header.sessionIndex ?? headerMap.size, event.header);
      }
    }
    expect(headerMap.get(0)?.identity.craftName).toBe('PT-BIN-26');
    expect(headerMap.get(1)?.identity.craftName).toBe('PT-BIN-27');
    expect(headerMap.get(1)?.identity.buildDate).toBe('2026-12-22T12:00:00Z');

    const store = useSessionStore();
    const multiDiff = [
      '# diff all',
      '# version',
      '# Betaflight / PT-SIM (PT-SIM) 2026.12.0 Dec 21 2026 / 12:00:00 (a1b2c3d) API 14.10',
      '# Craft name:PT-BIN-26',
      '# build_date:2026-12-21T12:00:00Z',
      '# git_hash:a1b2c3d',
      'set craft_name = PT-BIN-26',
      'set motor_poles = 14',
      '',
    ].join('\n');
    store.setMode('full-loop');
    store.setProfile('5-inch-racing');
    await store.loadBackupText(multiDiff);
    store.logHeaders = headerMap;
    store.logBatches = batches;
    store.logSessions = summaryEvent.summary.sessions as readonly BlackboxSessionSummary[];
    store.logSummary = summaryEvent.summary;
    store.selectedSessionIndex = 0;
    store.parseState = 'done';
    store.health = health('pass');
    expect(store.logHeader?.identity.craftName).toBe('PT-BIN-26');
    expect(store.sameSession?.status).toBe('verified');

    store.selectSession(1);
    expect(store.logHeader?.identity.craftName).toBe('PT-BIN-27');
    expect(store.logHeader?.identity.buildDate).toBe('2026-12-22T12:00:00Z');
    expect(store.sameSession?.status).toBe('mismatch');
    expect(store.timeline).not.toBeNull();

    store.selectSession(0);
    expect(store.logHeader?.identity.craftName).toBe('PT-BIN-26');
    expect(store.sameSession?.status).toBe('verified');
  });
});

describe('PR-24b capture cleanup on stop, mode change, and unmount', () => {
  it('stopCapture cancels the rAF loop and mode change stops an active capture', async () => {
    const raf: { callback: FrameRequestCallback | null } = { callback: null };
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      raf.callback = callback;
      return 7;
    });
    vi.stubGlobal('cancelAnimationFrame', cancel);
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ axes: [0, 0, 0, -1] }],
    });
    const store = useSessionStore();
    await store.startCapture('gamepad');
    expect(store.capturing).toBe(true);
    raf.callback?.(0);
    store.stopCapture();
    expect(cancel).toHaveBeenCalledWith(7);
    expect(store.capturing).toBe(false);
    expect(store.captureRecord?.sampleCount).toBeGreaterThanOrEqual(1);

    await store.startCapture('gamepad');
    expect(store.capturing).toBe(true);
    store.setMode('stick-first');
    await nextTick();
    expect(store.capturing).toBe(false);
    vi.unstubAllGlobals();
  });
});
