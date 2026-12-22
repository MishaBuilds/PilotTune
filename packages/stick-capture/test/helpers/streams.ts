/** Deterministic stream builders for tests; no real device or timer access. */
import {
  buildBlackboxRcCommandStream,
  buildRawStickStream,
  type BlackboxRcCommandStream,
  type FlightSegment,
  type RawStickStream,
  type RcCommandScale,
  type SetpointStream,
  type StreamTimebase,
} from '../../src/index.js';

export function uniformTimes(rateHz: number, durationS: number): number[] {
  const n = Math.floor(durationS * rateHz) + 1;
  return Array.from({ length: n }, (_, i) => i / rateHz);
}

/** Deterministic ±25%-of-dt timestamp jitter; strictly increasing. */
export function jitteredTimes(rateHz: number, durationS: number, seed = 20261203): number[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const dt = 1 / rateHz;
  return uniformTimes(rateHz, durationS).map((t, i) => (i === 0 ? t : t + (rnd() - 0.5) * 0.5 * dt));
}

export function makeRawStream(
  times: readonly number[],
  roll: readonly number[],
  pitch: readonly number[],
  yaw: readonly number[],
  throttle: readonly number[],
  source: 'gamepad' | 'webhid' = 'gamepad',
): RawStickStream {
  return buildRawStickStream(source, times, roll, pitch, yaw, throttle);
}

/** Same stream with an overridden timebase (e.g. unknown effective RX rate). */
export function withTimebase(stream: RawStickStream, timebase: StreamTimebase): RawStickStream {
  return { ...stream, timebase };
}

export const VERIFIED_SCALE: RcCommandScale = {
  rollFullScale: 500,
  pitchFullScale: 500,
  yawFullScale: 500,
  throttleMin: 1000,
  throttleMax: 2000,
  source: 'verified-adapter',
  verified: true,
};

export const UNVERIFIED_SCALE: RcCommandScale = {
  ...VERIFIED_SCALE,
  verified: false,
};

/**
 * Blackbox-like rcCommand data: a raw tuple changes every `rxEvery` frames
 * (plateau structure for RX detection), values scale linearly with the index.
 */
export function makeRcCommandData(
  rateHz: number,
  durationS: number,
  rxEvery: number,
): { timeS: number[]; rcRoll: number[]; rcPitch: number[]; rcYaw: number[]; rcThrottle: number[] } {
  const times = uniformTimes(rateHz, durationS);
  const rcRoll: number[] = [];
  const rcPitch: number[] = [];
  const rcYaw: number[] = [];
  const rcThrottle: number[] = [];
  let value = 0;
  for (let i = 0; i < times.length; i++) {
    if (i % rxEvery === 0) value = i;
    rcRoll.push(value);
    rcPitch.push(0);
    rcYaw.push(0);
    rcThrottle.push(1500);
  }
  return { timeS: times, rcRoll, rcPitch, rcYaw, rcThrottle };
}

export function makeBlackboxStream(
  data: {
    timeS: readonly number[];
    rcRoll: readonly number[];
    rcPitch: readonly number[];
    rcYaw: readonly number[];
    rcThrottle: readonly number[];
  },
  scale: RcCommandScale | null,
): BlackboxRcCommandStream {
  return buildBlackboxRcCommandStream({ ...data, scale });
}

export function makeSetpointStream(
  times: readonly number[],
  rollDps: readonly number[],
  pitchDps: readonly number[],
  yawDps: readonly number[],
): SetpointStream {
  return {
    kind: 'setpoint',
    timeS: Float64Array.from(times),
    rollDps: Float32Array.from(rollDps),
    pitchDps: Float32Array.from(pitchDps),
    yawDps: Float32Array.from(yawDps),
    frame: 'body',
    stage: 'post-rates-post-rc-smoothing',
    timebase: { sampleRateHz: 200, effectiveRxRateHz: null },
  };
}

export function segment(
  id: string,
  kind: FlightSegment['kind'],
  startS: number,
  endS: number,
  confirmedByPilot: boolean,
): FlightSegment {
  return {
    id,
    kind,
    startS,
    endS,
    suggestedByHeuristic: !confirmedByPilot,
    confirmedByPilot,
    heuristicConfidence: confirmedByPilot ? null : 0.8,
  };
}

/**
 * Analytic stick motion for continuous-time invariance tests:
 * roll = 0.5*sin(2pi*0.4*t + 0.3), pitch = 0.45*cos(2pi*0.3*t),
 * yaw = 0.2*sin(2pi*0.25*t + 1), throttle = 0.5 + 0.2*sin(2pi*0.1*t).
 */
export function analyticMotion(times: readonly number[]): {
  roll: number[];
  pitch: number[];
  yaw: number[];
  throttle: number[];
} {
  const roll: number[] = [];
  const pitch: number[] = [];
  const yaw: number[] = [];
  const throttle: number[] = [];
  for (const t of times) {
    roll.push(0.5 * Math.sin(2 * Math.PI * 0.4 * t + 0.3));
    pitch.push(0.45 * Math.cos(2 * Math.PI * 0.3 * t));
    yaw.push(0.2 * Math.sin(2 * Math.PI * 0.25 * t + 1));
    throttle.push(0.5 + 0.2 * Math.sin(2 * Math.PI * 0.1 * t));
  }
  return { roll, pitch, yaw, throttle };
}
