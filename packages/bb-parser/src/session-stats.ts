/**
 * Compact per-session metadata accumulated while frames stream through the
 * parsers. O(1) state per session, so a multi-session `.bbl` exposes every
 * flight's summary without keeping or re-parsing the file.
 */
import type { BlackboxSessionSummary } from './types.js';

export interface MutableSessionStats {
  frameCount: number;
  firstTimeUs: number | null;
  lastTimeUs: number | null;
  maxThrottle: number | null;
  minVbat: number | null;
  maxGyro: number | null;
  sawThrottle: boolean;
  sawVbat: boolean;
  sawGyro: boolean;
}

export function createSessionStats(): MutableSessionStats {
  return {
    frameCount: 0,
    firstTimeUs: null,
    lastTimeUs: null,
    maxThrottle: null,
    minVbat: null,
    maxGyro: null,
    sawThrottle: false,
    sawVbat: false,
    sawGyro: false,
  };
}

export function statsAt(
  stats: Array<MutableSessionStats | undefined>,
  index: number,
): MutableSessionStats {
  const existing = stats[index];
  if (existing !== undefined) return existing;
  const created = createSessionStats();
  stats[index] = created;
  return created;
}

/** Record one main-frame timestamp (microseconds, already unwrapped). */
export function observeSessionTime(
  stats: MutableSessionStats,
  absoluteTimeUs: number,
): void {
  stats.frameCount++;
  if (stats.firstTimeUs === null) stats.firstTimeUs = absoluteTimeUs;
  stats.lastTimeUs = absoluteTimeUs;
}

/**
 * Record the columns of one decoded frame. Only known physical columns are
 * read; absent columns stay null instead of a guessed default.
 */
export function observeSessionValues(
  stats: MutableSessionStats,
  names: readonly string[],
  values: readonly number[],
): void {
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    const value = values[index];
    if (name === undefined || value === undefined || !Number.isFinite(value)) continue;
    if (name === 'throttle' || name === 'rcCommand[3]') {
      stats.sawThrottle = true;
      stats.maxThrottle = stats.maxThrottle === null ? value : Math.max(stats.maxThrottle, value);
      continue;
    }
    if (name.toLowerCase().includes('vbat')) {
      stats.sawVbat = true;
      stats.minVbat = stats.minVbat === null ? value : Math.min(stats.minVbat, value);
      continue;
    }
    if (/^gyroADC\[[0-9]+\]$/.test(name)) {
      stats.sawGyro = true;
      const magnitude = Math.abs(value);
      stats.maxGyro = stats.maxGyro === null ? magnitude : Math.max(stats.maxGyro, magnitude);
    }
  }
}

/**
 * Freeze accumulated stats into public summaries. `startIndex` is the global
 * frame offset, reconstructed from the contiguous per-session frame counts.
 */
export function finalizeSessionSummaries(
  stats: ReadonlyArray<MutableSessionStats | undefined>,
): BlackboxSessionSummary[] {
  const summaries: BlackboxSessionSummary[] = [];
  let startIndex = 0;
  for (let index = 0; index < stats.length; index++) {
    const entry = stats[index];
    if (entry === undefined) continue;
    const durationUs =
      entry.firstTimeUs !== null && entry.lastTimeUs !== null
        ? entry.lastTimeUs - entry.firstTimeUs
        : null;
    const sampleRateHz =
      durationUs !== null && durationUs > 0 && entry.frameCount > 1
        ? ((entry.frameCount - 1) * 1e6) / durationUs
        : null;
    summaries.push({
      index,
      startIndex,
      frameCount: entry.frameCount,
      firstTimeUs: entry.firstTimeUs,
      lastTimeUs: entry.lastTimeUs,
      sampleRateHz,
      maxThrottle: entry.sawThrottle ? entry.maxThrottle : null,
      minVbat: entry.sawVbat ? entry.minVbat : null,
      maxGyro: entry.sawGyro ? entry.maxGyro : null,
    });
    startIndex += entry.frameCount;
  }
  return summaries;
}
