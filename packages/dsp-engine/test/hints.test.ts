import { describe, expect, it } from 'vitest';

import {
  DEFAULT_HINT_THRESHOLDS,
  HINT_THRESHOLDS_VERSION,
  computeManeuverHints,
} from '../src/hints.js';
import type { FlightSegment, ManeuverKind } from '../src/types.js';
import { buildSetpoint, buildThrottle, confirmedSegment, uniformTimes } from './synth.js';

const FS = 500;
const DURATION = 10.5;
const COUNT = Math.round(DURATION * FS);

/**
 * Synthetic pack containing all 8 maneuvers (docs/04 section 7):
 * hover, slow sweep, snap roll, snap flip, yaw spin, punch-out, split-S, land.
 */
function buildPack(): {
  setpoint: ReturnType<typeof buildSetpoint>;
  throttle: ReturnType<typeof buildThrottle>;
} {
  const timeS = uniformTimes(COUNT, FS);
  const roll = new Float64Array(COUNT);
  const pitch = new Float64Array(COUNT);
  const yaw = new Float64Array(COUNT);
  const throttle = new Float64Array(COUNT).fill(0.5);

  const idx = (t: number): number => Math.round(t * FS);

  // Hover [0, 2): rates ~0, throttle 0.4.
  for (let i = idx(0); i < idx(2); i++) throttle[i] = 0.4;

  // Slow throttle sweeps [2, 4): monotonic 0.2 -> 0.7, low rates.
  for (let i = idx(2); i < idx(4); i++) {
    throttle[i] = 0.2 + (0.5 * (i - idx(2))) / (idx(4) - idx(2));
  }

  // Snap roll: |roll| >= 300 pulse of 0.2 s at 4.05..4.25, pitch low.
  for (let i = idx(4.05); i < idx(4.25); i++) roll[i] = 400;

  // Snap flip: |pitch| >= 300 pulse of 0.2 s at 4.65..4.85, roll low.
  for (let i = idx(4.65); i < idx(4.85); i++) pitch[i] = 400;

  // Yaw spin: |yaw| >= 200 sustained 0.6 s at 5.2..5.8.
  for (let i = idx(5.2); i < idx(5.8); i++) yaw[i] = 250;

  // Punch-out: throttle 0.2 -> 0.8 within 0.1 s, high >= 0.5 s, low rates.
  for (let i = idx(5.9); i < idx(6.0); i++) throttle[i] = 0.2;
  for (let i = idx(6.0); i < idx(6.1); i++) throttle[i] = 0.8;
  for (let i = idx(6.1); i < idx(6.8); i++) throttle[i] = 0.8;
  for (let i = idx(6.8); i < idx(7.0); i++) throttle[i] = 0.2;

  // Split-S: throttle cut to 0.1, pitch <= -150 and roll >= 150 within 1.2 s.
  for (let i = idx(7.5); i < idx(8.7); i++) throttle[i] = 0.1;
  for (let i = idx(7.5); i < idx(7.7); i++) roll[i] = 200;
  for (let i = idx(7.6); i < idx(7.8); i++) pitch[i] = -200;

  // Land [9.4, 10.4): throttle < 0.2, low rates; near the end.
  for (let i = idx(9.4); i < COUNT; i++) throttle[i] = 0.05;

  return {
    setpoint: buildSetpoint(timeS, roll, pitch, yaw),
    throttle: buildThrottle(timeS, throttle),
  };
}

function hintsOverlapping(
  hints: readonly FlightSegment[],
  kind: ManeuverKind,
  startS: number,
  endS: number,
): FlightSegment | undefined {
  return hints.find(
    (h) => h.kind === kind && h.startS < endS && h.endS > startS,
  );
}

describe('Maneuver hints: all 8 maneuvers on the synthetic pack (docs/04 section 7)', () => {
  const { setpoint, throttle } = buildPack();

  it('produces a suggestion for every maneuver kind', () => {
    const result = computeManeuverHints({
      setpoint,
      throttle,
      existingSegments: [],
    });
    expect(result.quality.status).toBe('ok');
    expect(hintsOverlapping(result.hints, 'hover', 0.1, 1.5)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'slow-throttle-sweeps', 2.1, 3.9)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'snap-rolls', 4.0, 4.4)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'snap-flips', 4.6, 5.0)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'yaw-spins', 5.2, 5.8)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'punch-outs', 5.9, 7.0)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'split-s', 7.5, 8.7)).toBeDefined();
    expect(hintsOverlapping(result.hints, 'land', 9.4, 10.4)).toBeDefined();
  });

  it('flags every suggestion as heuristic and unconfirmed with confidence in [0, 1]', () => {
    const result = computeManeuverHints({
      setpoint,
      throttle,
      existingSegments: [],
    });
    expect(result.hints.length).toBeGreaterThan(0);
    for (const hint of result.hints) {
      expect(hint.suggestedByHeuristic).toBe(true);
      expect(hint.confirmedByPilot).toBe(false);
      expect(hint.heuristicConfidence).not.toBeNull();
      expect(hint.heuristicConfidence!).toBeGreaterThanOrEqual(0);
      expect(hint.heuristicConfidence!).toBeLessThanOrEqual(1);
      expect(hint.startS).toBeLessThan(hint.endS);
    }
  });

  it('never overwrites confirmed segments', () => {
    const confirmed = [
      confirmedSegment('confirmed-roll', 'snap-rolls', 3.9, 4.5),
    ];
    const result = computeManeuverHints({
      setpoint,
      throttle,
      existingSegments: confirmed,
    });
    for (const hint of result.hints) {
      const overlaps = confirmed.some(
        (c) => hint.startS < c.endS && c.startS < hint.endS,
      );
      expect(overlaps).toBe(false);
    }
    expect(hintsOverlapping(result.hints, 'snap-rolls', 3.9, 4.5)).toBeUndefined();
  });

  it('produces no hints without a SetpointStream', () => {
    const result = computeManeuverHints({
      setpoint: null,
      throttle,
      existingSegments: [],
    });
    expect(result.hints).toHaveLength(0);
    expect(result.quality.status).toBe('disabled');
    expect(result.quality.reasons).toContain('INPUT_STREAM_UNAVAILABLE');
  });

  it('skips throttle-based hints with THROTTLE_UNAVAILABLE but keeps setpoint-only hints', () => {
    const result = computeManeuverHints({
      setpoint,
      throttle: null,
      existingSegments: [],
    });
    expect(result.quality.status).toBe('degraded');
    expect(result.quality.reasons).toEqual(['THROTTLE_UNAVAILABLE']);
    const kinds = new Set(result.hints.map((h) => h.kind));
    // Throttle-based kinds are skipped.
    expect(kinds.has('hover')).toBe(false);
    expect(kinds.has('slow-throttle-sweeps')).toBe(false);
    expect(kinds.has('punch-outs')).toBe(false);
    expect(kinds.has('split-s')).toBe(false);
    expect(kinds.has('land')).toBe(false);
    // Setpoint-only kinds may still be emitted.
    expect(kinds.has('snap-rolls')).toBe(true);
    expect(kinds.has('snap-flips')).toBe(true);
    expect(kinds.has('yaw-spins')).toBe(true);
  });

  it('produces no hints when the setpoint rate is too low', () => {
    const slow = buildSetpoint(
      uniformTimes(Math.round(2 * 50), 50),
      new Float64Array(100).fill(0),
      new Float64Array(100).fill(0),
      new Float64Array(100).fill(0),
    );
    const result = computeManeuverHints({
      setpoint: slow,
      throttle: null,
      existingSegments: [],
    });
    expect(result.hints).toHaveLength(0);
    expect(result.quality.reasons).toEqual(['SAMPLE_RATE_TOO_LOW']);
  });

  it('exports versioned default thresholds', () => {
    expect(HINT_THRESHOLDS_VERSION).toBe(1);
    expect(DEFAULT_HINT_THRESHOLDS.snap.minDps).toBe(300);
    expect(DEFAULT_HINT_THRESHOLDS.yawSpin.minDps).toBe(200);
    expect(DEFAULT_HINT_THRESHOLDS.punch.riseAmount).toBe(0.35);
    expect(DEFAULT_HINT_THRESHOLDS.splitS.pitchMinDps).toBe(-150);
    expect(DEFAULT_HINT_THRESHOLDS.splitS.rollMinDps).toBe(150);
    expect(DEFAULT_HINT_THRESHOLDS.land.throttleMax).toBe(0.2);
  });
});
