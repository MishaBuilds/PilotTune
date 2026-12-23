import { describe, expect, it } from 'vitest';
import type { DspReport, FftReport } from '@pilottune/dsp-engine';
import {
  compareFftSnapshots,
  compactFftSnapshot,
  newId,
  NOISE_GROWTH_WARN_DB,
  openFleetRepository,
  type FftSnapshot,
} from './fleet-db.js';

const FREQS = [10, 50, 100, 200, 400, 800];

function axis(psd: number): { frequenciesHz: number[]; psd: number[] } {
  return { frequenciesHz: FREQS, psd: FREQS.map(() => psd) };
}

function snapshot(psd: number): FftSnapshot {
  return {
    group: 'all',
    sampleRateHz: 1000,
    axes: { roll: axis(psd), pitch: axis(psd), yaw: axis(psd) },
  };
}

describe('compareFftSnapshots', () => {
  it('is insufficient without two snapshots', () => {
    expect(compareFftSnapshots(null, snapshot(1e-6)).status).toBe('insufficient');
  });

  it('reports ok when noise is unchanged', () => {
    const result = compareFftSnapshots(snapshot(1e-6), snapshot(1e-6));
    expect(result.status).toBe('ok');
    expect(result.deltas.every((delta) => delta.deltaDb === 0)).toBe(true);
  });

  it('warns when a band grows past the named threshold', () => {
    // +20 dB is well above NOISE_GROWTH_WARN_DB.
    const result = compareFftSnapshots(snapshot(1e-6), snapshot(1e-4));
    expect(result.thresholdDb).toBe(NOISE_GROWTH_WARN_DB);
    expect(result.status).toBe('warn');
    expect(result.deltas.some((delta) => delta.status === 'warn')).toBe(true);
  });

  it('stays ok for a small growth', () => {
    // +3 dB is below the 6 dB threshold.
    const result = compareFftSnapshots(snapshot(1e-6), snapshot(2e-6));
    expect(result.status).toBe('ok');
  });

  it('marks a missing axis insufficient, never zero', () => {
    const result = compareFftSnapshots(snapshot(1e-6), {
      ...snapshot(1e-6),
      axes: { roll: null, pitch: null, yaw: null },
    });
    expect(result.status).toBe('insufficient');
    expect(result.deltas.every((delta) => delta.deltaDb === null)).toBe(true);
  });
});

function fftReport(): FftReport {
  const spectrum = (axisName: 'roll' | 'pitch' | 'yaw') => ({
    axis: axisName,
    frequenciesHz: Float64Array.from(Array.from({ length: 512 }, (_, index) => index)),
    psd: Float64Array.from(Array.from({ length: 512 }, (_, index) => index + 1)),
    peaks: [],
    bandRmsDps: null,
  });
  return {
    source: 'filtered-gyro',
    sampleRateHz: 1000,
    segmentSamples: 256,
    resample: { sourceRateHz: null, targetRateHz: 1000, method: 'none' },
    axes: { roll: spectrum('roll'), pitch: spectrum('pitch'), yaw: spectrum('yaw') },
    quality: { status: 'ok', reasons: [] },
  };
}

function dspReport(): DspReport {
  return {
    group: 'all',
    quality: { status: 'ok', reasons: [] },
    fftFiltered: fftReport(),
    fftUnfiltered: null,
    stepResponse: null,
  };
}

describe('compactFftSnapshot', () => {
  it('returns null without FFT reports', () => {
    expect(compactFftSnapshot([])).toBeNull();
  });

  it('downsamples to a bounded snapshot and keeps the last frequency', () => {
    const snapshotValue = compactFftSnapshot([dspReport()]);
    expect(snapshotValue).not.toBeNull();
    expect(snapshotValue?.group).toBe('all');
    expect(snapshotValue?.axes.roll?.frequenciesHz.length).toBeLessThanOrEqual(129);
    expect(snapshotValue?.axes.roll?.frequenciesHz[0]).toBe(0);
    expect(snapshotValue?.axes.roll?.frequenciesHz.at(-1)).toBe(511);
  });
});

describe('repository fallback', () => {
  it('returns null when IndexedDB cannot open', async () => {
    const broken = {
      open: () => {
        throw new Error('blocked');
      },
    } as unknown as IDBFactory;
    await expect(openFleetRepository(broken)).resolves.toBeNull();
  });

  it('makes prefixed unique ids', () => {
    const first = newId('quad');
    const second = newId('quad');
    expect(first.startsWith('quad-')).toBe(true);
    expect(first).not.toBe(second);
  });
});
