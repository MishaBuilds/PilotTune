import { describe, expect, it } from 'vitest';
import {
  createSessionStats,
  finalizeSessionSummaries,
  observeSessionTime,
  observeSessionValues,
} from '../src/session-stats.js';

describe('per-session metadata', () => {
  it('keeps zero as data and prefers the explicit throttle column', () => {
    const stats = createSessionStats();
    observeSessionTime(stats, 100);
    observeSessionValues(
      stats,
      ['time', 'throttle', 'rcCommand[3]', 'vbatLatest', 'gyroADC[0]'],
      [100, 0, 1500, 0, -300],
    );
    observeSessionTime(stats, 200);
    observeSessionValues(stats, ['time'], [200]);

    const [summary] = finalizeSessionSummaries([stats]);
    expect(summary?.frameCount).toBe(2);
    expect(summary?.maxThrottle).toBe(0);
    expect(summary?.minVbat).toBe(0);
    expect(summary?.maxGyro).toBe(300);
    expect(summary?.sampleRateHz).toBeCloseTo(10000, 6);
  });

  it('falls back to rcCommand[3] only when throttle is absent', () => {
    const stats = createSessionStats();
    observeSessionTime(stats, 0);
    observeSessionValues(stats, ['rcCommand[3]'], [1450]);
    expect(finalizeSessionSummaries([stats])[0]?.maxThrottle).toBe(1450);
  });

  it('drops empty sessions and keeps global start indexes contiguous', () => {
    const first = createSessionStats();
    observeSessionTime(first, 0);
    const empty = createSessionStats();
    const third = createSessionStats();
    observeSessionTime(third, 1000);

    const summaries = finalizeSessionSummaries([first, empty, third]);
    expect(summaries.map((summary) => summary.frameCount)).toEqual([1, 1]);
    expect(summaries.map((summary) => summary.startIndex)).toEqual([0, 1]);
    expect(summaries.map((summary) => summary.index)).toEqual([0, 2]);
  });
});
