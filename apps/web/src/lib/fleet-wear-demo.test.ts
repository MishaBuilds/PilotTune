import { describe, expect, it } from 'vitest';
import { compareFftSnapshots, NOISE_GROWTH_WARN_DB } from './fleet-db.js';
import { buildWearDemoSessions, wearDemoSnapshots } from './fleet-wear-demo.js';

describe('fleet wear demo', () => {
  it('warns with a real motor-band delta around 350 Hz', () => {
    const { fresh, worn } = wearDemoSnapshots();
    const comparison = compareFftSnapshots(fresh, worn);
    expect(comparison.status).toBe('warn');
    expect(comparison.thresholdDb).toBe(NOISE_GROWTH_WARN_DB);
    const motorRoll = comparison.deltas.find(
      (delta) => delta.bandId === 'motor' && delta.axis === 'roll',
    );
    expect(motorRoll?.deltaDb ?? 0).toBeGreaterThanOrEqual(NOISE_GROWTH_WARN_DB);
    expect(motorRoll?.status).toBe('warn');
    const frameRoll = comparison.deltas.find(
      (delta) => delta.bandId === 'frame' && delta.axis === 'roll',
    );
    expect(frameRoll?.deltaDb ?? 0).toBeLessThan(1);
  });

  it('is idempotent: fixed ids and one quad with two sessions', () => {
    const first = buildWearDemoSessions('2026-12-23T12:00:00.000Z');
    const second = buildWearDemoSessions('2026-12-23T13:00:00.000Z');
    expect(first.quad.id).toBe(second.quad.id);
    expect(first.sessions.map((s) => s.id)).toEqual(second.sessions.map((s) => s.id));
    expect(first.sessions).toHaveLength(2);
    expect(first.sessions[0]?.fft).not.toBeNull();
    expect(first.sessions[1]?.fft).not.toBeNull();
    expect(first.sessions[0]?.record.mode).toBe('full-loop');
  });
});
