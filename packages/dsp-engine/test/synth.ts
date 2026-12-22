/**
 * Deterministic synthetic stream builders for dsp-engine tests.
 * All inputs are seeded and reproducible; no real pilot data.
 */

import type {
  FlightSegment,
  GyroStreamInput,
  ManeuverKind,
  MotorStreamInput,
  ScaleSource,
  SetpointStreamInput,
  ThrottleColumn,
} from '../src/types.js';

/**
 * Deterministic mulberry32-style PRNG (own implementation of the public
 * domain algorithm family); well-scrambled bits so noise spectra stay flat.
 */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pseudo-random binary sequence: dense broadband excitation for deconvolution
 * tests. Holds +/-amplitude for random runs of 10..100 samples.
 */
export function rbs(
  count: number,
  seed: number,
  amplitude: number,
): Float64Array {
  const rng = makeRng(seed);
  const out = new Float64Array(count);
  let sign = 1;
  let hold = 0;
  for (let i = 0; i < count; i++) {
    if (hold === 0) {
      sign = rng() < 0.5 ? -1 : 1;
      hold = 10 + Math.floor(rng() * 90);
    }
    out[i] = sign * amplitude;
    hold--;
  }
  return out;
}

export function uniformTimes(count: number, fs: number, t0 = 0): Float64Array {
  const times = new Float64Array(count);
  for (let i = 0; i < count; i++) times[i] = t0 + i / fs;
  return times;
}

/**
 * Jittered timestamps with an exactly preserved total span, so the measured
 * rate equals fs while spacing is non-uniform.
 */
export function jitteredTimes(
  count: number,
  fs: number,
  jitterS: number,
  rng: () => number,
): Float64Array {
  const times = new Float64Array(count);
  times[0] = 0;
  for (let i = 1; i < count - 1; i++) {
    times[i] = i / fs + (rng() * 2 - 1) * jitterS;
  }
  times[count - 1] = (count - 1) / fs;
  // Keep strict monotonicity.
  for (let i = 1; i < count; i++) {
    if (times[i]! <= times[i - 1]!) times[i] = times[i - 1]! + 1e-6;
  }
  return times;
}

export interface GyroBuildOptions {
  readonly fullScaleDps: number | null;
  readonly scaleSource?: ScaleSource;
  readonly unfilteredAxes?: readonly Float64Array[] | null;
}

/** Interleave three per-axis arrays into the GyroStream column layout. */
export function buildGyro(
  timeS: Float64Array,
  axes: readonly (readonly number[] | Float64Array)[],
  opts: GyroBuildOptions,
): GyroStreamInput {
  const n = timeS.length;
  const gyroDps = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      gyroDps[3 * i + a] = axes[a]![i]!;
    }
  }
  let unfiltered: Float32Array | null = null;
  if (opts.unfilteredAxes) {
    unfiltered = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) {
        unfiltered[3 * i + a] = opts.unfilteredAxes[a]![i]!;
      }
    }
  }
  return {
    kind: 'gyro',
    timeS,
    gyroDps,
    unfilteredGyroDps: unfiltered,
    fullScaleDps: opts.fullScaleDps,
    scaleSource: opts.scaleSource ?? 'verified-adapter',
  };
}

export function buildSetpoint(
  timeS: Float64Array,
  roll: ArrayLike<number>,
  pitch: ArrayLike<number>,
  yaw: ArrayLike<number>,
): SetpointStreamInput {
  const toF32 = (src: ArrayLike<number>): Float32Array => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = src[i]!;
    return out;
  };
  return {
    kind: 'setpoint',
    timeS,
    rollDps: toF32(roll),
    pitchDps: toF32(pitch),
    yawDps: toF32(yaw),
  };
}

export function buildThrottle(
  timeS: Float64Array,
  values: ArrayLike<number>,
): ThrottleColumn {
  const throttle = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) throttle[i] = values[i]!;
  return { timeS, throttle };
}

export function buildMotors(
  timeS: Float64Array,
  motors: readonly (readonly number[] | Float64Array)[],
): MotorStreamInput {
  return {
    kind: 'motor',
    timeS,
    motors: motors.map((m) => {
      const out = new Float32Array(m.length);
      for (let i = 0; i < m.length; i++) out[i] = m[i]!;
      return out;
    }),
  };
}

export function confirmedSegment(
  id: string,
  kind: ManeuverKind,
  startS: number,
  endS: number,
): FlightSegment {
  return {
    id,
    kind,
    startS,
    endS,
    suggestedByHeuristic: false,
    confirmedByPilot: true,
    heuristicConfidence: null,
  };
}

/** Exact ZOH first-order plant response with a pure sample delay. */
export function simulateFirstOrder(
  x: Float64Array,
  fs: number,
  tauS: number,
  delaySamples: number,
): Float64Array {
  const out = new Float64Array(x.length);
  const a = Math.exp(-1 / (fs * tauS));
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i >= delaySamples ? x[i - delaySamples]! : 0;
    y = a * y + (1 - a) * u;
    out[i] = y;
  }
  return out;
}

/** RK4-simulated second-order plant with a pure sample delay. */
export function simulateSecondOrder(
  x: Float64Array,
  fs: number,
  zeta: number,
  wnRadS: number,
  delaySamples: number,
): Float64Array {
  const out = new Float64Array(x.length);
  const substeps = 8;
  const h = 1 / (fs * substeps);
  let y = 0;
  let v = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i >= delaySamples ? x[i - delaySamples]! : 0;
    for (let s = 0; s < substeps; s++) {
      const k1y = v;
      const k1v = wnRadS * wnRadS * (u - y) - 2 * zeta * wnRadS * v;
      const k2y = v + (h / 2) * k1v;
      const k2v =
        wnRadS * wnRadS * (u - (y + (h / 2) * k1y)) -
        2 * zeta * wnRadS * (v + (h / 2) * k1v);
      const k3y = v + (h / 2) * k2v;
      const k3v =
        wnRadS * wnRadS * (u - (y + (h / 2) * k2y)) -
        2 * zeta * wnRadS * (v + (h / 2) * k2v);
      const k4y = v + h * k3v;
      const k4v =
        wnRadS * wnRadS * (u - (y + h * k3y)) - 2 * zeta * wnRadS * (v + h * k3v);
      y = y + (h / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
      v = v + (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
    }
    out[i] = y;
  }
  return out;
}
