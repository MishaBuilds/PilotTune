/**
 * docs/04 §3 RX update detection: plateau/update events, gap exclusion,
 * TOO_FEW_UPDATES, RX_RATE_AT_OR_ABOVE_LOG_RATE, and the rcCommand[3] tuple
 * member. Includes the required 4 kHz log-rate case.
 */
import { describe, expect, it } from 'vitest';
import { detectRxUpdates } from '../src/index.js';
import { makeRcCommandData } from './helpers/streams.js';

describe('docs/04 §3 RX update detection', () => {
  it('500 Hz log with 250 Hz updates -> effectiveRxRateHz ≈ 250, reliable OK', () => {
    const data = makeRcCommandData(500, 2, 2);
    const rx = detectRxUpdates(data);
    expect(rx.reason).toBe('OK');
    expect(rx.reliable).toBe(true);
    expect(rx.effectiveRxRateHz).toBeCloseTo(250, 1);
    expect(rx.updateCount).toBe(501);
    expect(rx.plateauFraction).toBeCloseTo(0.5, 5);
  });

  it('500 Hz log with 500 Hz updates -> RX_RATE_AT_OR_ABOVE_LOG_RATE (lower bound)', () => {
    const data = makeRcCommandData(500, 2, 1);
    const rx = detectRxUpdates(data);
    expect(rx.reason).toBe('RX_RATE_AT_OR_ABOVE_LOG_RATE');
    expect(rx.reliable).toBe(false);
    expect(rx.plateauFraction).toBe(0);
    // The observed value stays available as a lower bound.
    expect(rx.effectiveRxRateHz).toBeCloseTo(500, 1);
  });

  it('sparse updates -> TOO_FEW_UPDATES with null rate when all intervals are gaps', () => {
    // Updates every 0.5 s over 2 s: 4 updates, every interval > 250 ms.
    const data = makeRcCommandData(500, 2, 250);
    const rx = detectRxUpdates(data);
    expect(rx.reason).toBe('TOO_FEW_UPDATES');
    expect(rx.reliable).toBe(false);
    expect(rx.updateCount).toBeLessThan(8);
    expect(rx.effectiveRxRateHz).toBeNull();
  });

  it('fewer than 0.5 s of used update duration -> TOO_FEW_UPDATES', () => {
    // 8 updates at 250 Hz over only 0.024 s of used duration.
    const data = makeRcCommandData(500, 0.03, 2);
    const rx = detectRxUpdates(data);
    expect(rx.updateCount).toBeGreaterThanOrEqual(8);
    expect(rx.reason).toBe('TOO_FEW_UPDATES');
    expect(rx.reliable).toBe(false);
  });

  it('update intervals crossing a capture gap (> 250 ms) are excluded from the rate', () => {
    const base = makeRcCommandData(500, 2, 2);
    // Remove 0.5 s from the middle of the timeline; tuples keep updating.
    const times = [...base.timeS.slice(0, 500), ...base.timeS.slice(500).map((t) => t + 0.5)];
    const rx = detectRxUpdates({ ...base, timeS: times });
    expect(rx.reason).toBe('OK');
    expect(rx.effectiveRxRateHz).toBeCloseTo(250, 1);
  });

  it('the raw tuple includes rcCommand[3]: throttle-only changes count as updates', () => {
    // Constant roll/pitch/yaw; throttle changes every 2nd frame.
    const times = Array.from({ length: 1001 }, (_, i) => i / 500);
    const zeros = new Array<number>(1001).fill(0);
    const throttle = times.map((_, i) => (i % 2 === 0 ? i : i - 1));
    const rx = detectRxUpdates({ timeS: times, rcRoll: zeros, rcPitch: zeros, rcYaw: zeros, rcThrottle: throttle });
    expect(rx.reason).toBe('OK');
    expect(rx.effectiveRxRateHz).toBeCloseTo(250, 1);
    // Contrast: a fully constant tuple has only the origin update.
    const flat = detectRxUpdates({ timeS: times, rcRoll: zeros, rcPitch: zeros, rcYaw: zeros, rcThrottle: new Array<number>(1001).fill(1500) });
    expect(flat.updateCount).toBe(1);
    expect(flat.reason).toBe('TOO_FEW_UPDATES');
  });

  it('4 kHz log rate with 250 Hz updates -> ≈250 Hz reliable, plateau fraction ≈ 0.9375', () => {
    const data = makeRcCommandData(4000, 1, 16);
    const rx = detectRxUpdates(data);
    expect(rx.reason).toBe('OK');
    expect(rx.reliable).toBe(true);
    expect(rx.effectiveRxRateHz).toBeCloseTo(250, 1);
    expect(rx.plateauFraction).toBeCloseTo((4001 - 251) / 4000, 6);
    // 15 held frames per plateau: 15 * 0.25 ms.
    expect(rx.medianPlateauMs).toBeCloseTo(3.75, 4);
  });

  it('degenerate inputs: single frame and empty stream stay typed and safe', () => {
    const single = detectRxUpdates({ timeS: [0], rcRoll: [1], rcPitch: [0], rcYaw: [0], rcThrottle: [1500] });
    expect(single.reason).toBe('TOO_FEW_UPDATES');
    expect(single.updateCount).toBe(1);
    expect(single.plateauFraction).toBe(0);
    expect(single.medianPlateauMs).toBeNull();
    const empty = detectRxUpdates({ timeS: [], rcRoll: [], rcPitch: [], rcYaw: [], rcThrottle: [] });
    expect(empty.reason).toBe('TOO_FEW_UPDATES');
    expect(empty.updateCount).toBe(0);
    expect(empty.effectiveRxRateHz).toBeNull();
  });
});
