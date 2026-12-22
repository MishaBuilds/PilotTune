/**
 * createGamepadCapture: injected poll/clock edges, measured (never nominal)
 * capture rates, clamping, invalid-value skip counting, and source labels.
 */
import { describe, expect, it } from 'vitest';
import {
  createGamepadCapture,
  LOW_STICK_RATE_HZ,
  stickRateWarning,
  type QuadStickFrame,
} from '../src/index.js';

function frame(roll: number, pitch: number, yaw: number, throttle: number): QuadStickFrame {
  return { roll, pitch, yaw, throttle };
}

describe('createGamepadCapture (docs/03 §5 RawStickStream production)', () => {
  it('measures the capture rate from actual timestamps, not a nominal spec', () => {
    let tick = 0;
    const session = createGamepadCapture({
      // Every poll carries a new axis value, so update rate equals poll rate.
      poll: () => frame(tick * 0.001, 0, 0, 0.5),
      clock: () => tick++ * 0.012, // 83.333 Hz, not any nominal rate
    });
    for (let i = 0; i < 100; i++) session.tick();
    const stream = session.finish();
    expect(stream.timebase.sampleRateHz).toBeCloseTo(1 / 0.012, 4);
    expect(stream.timebase.effectiveRxRateHz).toBeCloseTo(1 / 0.012, 4);
    expect(stream.timeS.length).toBe(100);
  });

  it('keeps the poll rate separate from the unique axis-update rate', () => {
    let tick = 0;
    const session = createGamepadCapture({
      // 1000 Hz poll, but the axes only change every 20 polls (50 Hz).
      poll: () => frame(Math.floor(tick / 20) * 0.01, 0, 0, 0.5),
      clock: () => tick++ * 0.001,
    });
    for (let i = 0; i < 200; i++) session.tick();
    const rates = session.rates;
    expect(rates.pollRateHz).toBeCloseTo(1000, 0);
    expect(rates.axisUpdateRateHz).toBeCloseTo(50, 0);
    expect(rates.lowRate).toBe(true);
    expect(stickRateWarning(rates)).toMatch(/50\.\d Hz/);
    expect(stickRateWarning(rates)).toContain(`${LOW_STICK_RATE_HZ} Hz`);
    const stream = session.finish();
    expect(stream.timebase.sampleRateHz).toBeCloseTo(1000, 0);
    expect(stream.timebase.effectiveRxRateHz).toBeCloseTo(50, 0);
  });

  it('constant axes never claim the poll rate as an update rate', () => {
    let tick = 0;
    const session = createGamepadCapture({
      poll: () => frame(0.2, 0.1, 0.05, 0.4),
      clock: () => tick++ * 0.001,
    });
    for (let i = 0; i < 50; i++) session.tick();
    const stream = session.finish();
    expect(stream.timebase.sampleRateHz).toBeCloseTo(1000, 0);
    expect(stream.timebase.effectiveRxRateHz).toBeNull();
    expect(session.rates.lowRate).toBe(true);
    expect(stickRateWarning(session.rates)).toContain('unknown');
  });

  it('a 60 Hz device report rate is not inflated by a fast poll loop', () => {
    let tick = 0;
    const session = createGamepadCapture({
      // rAF-like 120 Hz polling; device axes update at 60 Hz (every other poll).
      poll: () => frame(Math.floor(tick / 2) * 0.01, 0, 0, 0.5),
      clock: () => tick++ * (1 / 120),
    });
    for (let i = 0; i < 240; i++) session.tick();
    expect(session.rates.pollRateHz).toBeCloseTo(120, 0);
    expect(session.rates.axisUpdateRateHz).toBeCloseTo(60, 0);
  });

  it('clamps finite out-of-range values instead of skipping them', () => {
    const script = [frame(1.7, 0, 0, 1.3), frame(-1.9, 0, 0, -0.2)];
    let i = 0;
    let t = 0;
    const session = createGamepadCapture({
      poll: () => script[i++] ?? null,
      clock: () => (t += 0.01),
    });
    const first = session.tick();
    const second = session.tick();
    expect(first).toEqual(frame(1, 0, 0, 1));
    expect(second).toEqual(frame(-1, 0, 0, 0));
    const stream = session.finish();
    expect(Array.from(stream.roll)).toEqual([1, -1]);
    expect(Array.from(stream.throttle)).toEqual([1, 0]);
    expect(session.skippedInvalidCount).toBe(0);
  });

  it('skips and counts frames with non-finite values; nothing is stored', () => {
    const script: Array<QuadStickFrame | null> = [
      frame(0.1, 0, 0, 0.5),
      frame(Number.NaN, 0, 0, 0.5),
      frame(0.2, 0, 0, 0.5),
    ];
    let i = 0;
    let t = 0;
    const session = createGamepadCapture({
      poll: () => script[i++] ?? null,
      clock: () => (t += 0.01),
    });
    expect(session.tick()).not.toBeNull();
    expect(session.tick()).toBeNull(); // NaN frame skipped
    expect(session.tick()).not.toBeNull();
    expect(session.recordedCount).toBe(2);
    expect(session.skippedInvalidCount).toBe(1);
    const stream = session.finish();
    expect(stream.roll.length).toBe(2);
    expect(stream.roll[0]).toBeCloseTo(0.1, 7);
    expect(stream.roll[1]).toBeCloseTo(0.2, 7);
  });

  it('poll returning null records nothing', () => {
    let t = 0;
    const session = createGamepadCapture({
      poll: () => null,
      clock: () => (t += 0.01),
    });
    expect(session.tick()).toBeNull();
    expect(session.recordedCount).toBe(0);
  });

  it('skips samples whose clock does not advance (strictly increasing timeS)', () => {
    const times = [0, 0.01, 0.01, 0.02];
    let i = 0;
    const session = createGamepadCapture({
      poll: () => frame(0.1, 0, 0, 0.5),
      clock: () => times[Math.min(i++, times.length - 1)] ?? 0,
    });
    session.tick();
    session.tick();
    session.tick(); // duplicate timestamp: skipped
    session.tick();
    expect(session.recordedCount).toBe(3);
    expect(session.skippedInvalidCount).toBe(1);
    expect(Array.from(session.finish().timeS)).toEqual([0, 0.01, 0.02]);
  });

  it('produces the RawStickStream contract shape, including the webhid source', () => {
    let t = 0;
    const session = createGamepadCapture({
      poll: () => frame(0, 0, 0, 0),
      clock: () => (t += 0.01),
      source: 'webhid',
    });
    session.tick();
    const stream = session.finish();
    expect(stream.kind).toBe('raw-stick');
    expect(stream.source).toBe('webhid');
    expect(stream.stage).toBe('pre-rates-pre-throttle-curve');
    // Zeros are stored as zeros.
    expect(stream.roll[0]).toBe(0);
    expect(stream.throttle[0]).toBe(0);
  });

  it('an empty capture yields sampleRateHz 0 and a null effective rate', () => {
    let t = 0;
    const session = createGamepadCapture({
      poll: () => null,
      clock: () => (t += 0.01),
    });
    const stream = session.finish();
    expect(stream.timeS.length).toBe(0);
    expect(stream.timebase.sampleRateHz).toBe(0);
    expect(stream.timebase.effectiveRxRateHz).toBeNull();
  });
});
