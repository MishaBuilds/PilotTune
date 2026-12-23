/**
 * Multi-session selection: switching flights rebuilds streams from retained
 * batches and clears derived state from the previous flight.
 */
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BlackboxFrameBatch, BlackboxLogHeader } from '@pilottune/bb-parser';
import type { FlightSegment } from '@pilottune/tuner-rules';
import { useSessionStore } from './session.js';

function batch(startIndex: number, timeUs: readonly number[]): BlackboxFrameBatch {
  return {
    startIndex,
    frameCount: timeUs.length,
    timeUs: Float64Array.from(timeUs),
    columns: {
      'rcCommand[0]': Float64Array.from(timeUs.map(() => startIndex)),
      'rcCommand[1]': Float64Array.from(timeUs.map(() => 0)),
      'rcCommand[2]': Float64Array.from(timeUs.map(() => 0)),
      'rcCommand[3]': Float64Array.from(timeUs.map(() => 1500)),
    },
  };
}

const header: BlackboxLogHeader = {
  version: { family: '4.5', raw: 'Betaflight 4.5.0', major: 4, minor: 5, patch: 0 },
  rawVersion: 'Betaflight 4.5.0',
  identity: { craftName: 'PT-SEL', buildDate: null, gitHash: null },
  firmwareName: 'Betaflight',
  boardInfo: null,
  rawHeaders: {},
  fieldNames: ['time', 'rcCommand[0]', 'rcCommand[1]', 'rcCommand[2]', 'rcCommand[3]'],
};

const segment: FlightSegment = {
  id: 'manual-1',
  kind: 'hover',
  startS: 0,
  endS: 1,
  suggestedByHeuristic: false,
  confirmedByPilot: true,
  heuristicConfidence: null,
};

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('selectSession', () => {
  it('rebuilds the streams for the chosen flight and clears stale hints', () => {
    const store = useSessionStore();
    store.logHeader = header;
    store.logBatches = [batch(0, [0, 500]), batch(2, [2000, 2500])];
    store.logSessions = [
      {
        index: 0,
        startIndex: 0,
        frameCount: 2,
        firstTimeUs: 0,
        lastTimeUs: 500,
        sampleRateHz: 2000,
        maxThrottle: 1500,
        minVbat: null,
        maxGyro: null,
      },
      {
        index: 1,
        startIndex: 2,
        frameCount: 2,
        firstTimeUs: 2000,
        lastTimeUs: 2500,
        sampleRateHz: 2000,
        maxThrottle: 1600,
        minVbat: null,
        maxGyro: null,
      },
    ];
    store.selectedSessionIndex = 0;
    store.hints = [segment];
    store.analysisBusy = true;

    store.selectSession(1);

    expect(store.selectedSessionIndex).toBe(1);
    expect(store.selectedSession?.maxThrottle).toBe(1600);
    expect(store.hints).toEqual([]);
    expect(store.dspReports).toEqual([]);
    expect(store.analysisDone).toBe(false);
    // Terminating the worker during analysis must release the UI spinner.
    expect(store.analysisBusy).toBe(false);
    expect(store.plan).toBeNull();
    expect(store.timeline?.durationS).toBeCloseTo(0.0005, 9);
    expect(store.timeline?.stick.roll.v).toEqual([2, 2]);
  });
});
