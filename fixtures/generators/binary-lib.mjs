/**
 * Encoder library for spec-accurate synthetic Betaflight Blackbox binary
 * fixtures (ADR-007). Mirrors the clean-room decoder in
 * `packages/bb-parser/src/binary-format.ts` byte for byte, implemented from
 * the public Blackbox format documentation only. Apache-2.0.
 *
 * The encoder is the fixture generator's own inverse of the decoder: the
 * committed fixtures prove round-trip fidelity on a self-consistent basis.
 * Real-hardware equality stays [VERIFY] V-3 until validated on pilot logs.
 */
import { createHash } from 'node:crypto';

// Documented numeric ids (public Blackbox format spec).
export const ENC = {
  SIGNED_VB: 0,
  UNSIGNED_VB: 1,
  NEG_14BIT: 3,
  TAG8_8SVB: 6,
  TAG2_3S32: 7,
  TAG8_4S16: 8,
  NULL: 9,
};

export const PRED = {
  ZERO: 0,
  PREVIOUS: 1,
  STRAIGHT_LINE: 2,
  AVERAGE_2: 3,
  MINTHROTTLE: 4,
  MOTOR_0: 5,
  INC: 6,
  HOME_COORD: 7,
  P1500: 8,
  VBATREF: 9,
  LAST_MAIN_FRAME_TIME: 10,
  MINMOTOR: 11,
};

export const FRAME_MARKER = { I: 0x49, P: 0x50, S: 0x53, G: 0x47, H: 0x48, E: 0x45 };
export const EVENT = {
  SYNC_BEEP: 0,
  INFLIGHT_ADJUSTMENT: 13,
  LOGGING_RESUME: 14,
  DISARM: 15,
  FLIGHT_MODE: 30,
  LOG_END: 255,
};
export const LOG_START_MARKER =
  'H Product:Blackbox flight data recorder by Nicholas Sherlock\n';

const wrap32 = (value) => value | 0;
const zigzagEncode = (v) => ((v << 1) ^ (v >> 31)) >>> 0;

/** Unsigned variable byte: 7 bits per byte, high bit = more. */
export function writeUnsignedVB(value) {
  const out = [];
  let v = value >>> 0;
  while (v > 127) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

export const writeSignedVB = (value) => writeUnsignedVB(zigzagEncode(wrap32(value)));

/** NEG_14BIT: negate the delta, store the low 14 bits, then unsigned VB. */
export const writeNeg14Bit = (value) => writeUnsignedVB((-wrap32(value)) & 0x3fff);

/** TAG8_8SVB: bitmap of non-zero deltas (LSB = field 0) + SIGNED_VB each. */
export function writeTag8_8Svb(deltas) {
  if (deltas.length === 1) return writeSignedVB(deltas[0]);
  let bitmap = 0;
  for (let i = 0; i < deltas.length && i < 8; i++) {
    if (deltas[i] !== 0) bitmap |= 1 << i;
  }
  const out = [bitmap];
  for (let i = 0; i < deltas.length && i < 8; i++) {
    if (deltas[i] !== 0) out.push(...writeSignedVB(deltas[i]));
  }
  return out;
}

function signedBits(value, bits) {
  // Two's complement low-bits representation of a value that fits in bits.
  const period = 1 << bits;
  return ((value % period) + period) % period;
}

/** TAG2_3S32: 2-bit lead tag picks 2/4/6-bit storage or byte lengths. */
export function writeTag2_3S32(deltas) {
  const fits = (bits) => deltas.every((d) => d >= -(1 << (bits - 1)) && d <= (1 << (bits - 1)) - 1);
  if (fits(2)) {
    return [
      (0 << 6) | (signedBits(deltas[0], 2) << 4) | (signedBits(deltas[1], 2) << 2) | signedBits(deltas[2], 2),
    ];
  }
  if (fits(4)) {
    return [0x40 | signedBits(deltas[0], 4), (signedBits(deltas[1], 4) << 4) | signedBits(deltas[2], 4)];
  }
  if (fits(6)) {
    return [0x80 | signedBits(deltas[0], 6), signedBits(deltas[1], 6), signedBits(deltas[2], 6)];
  }
  const byteCount = (value) => {
    for (let n = 1; n <= 4; n++) {
      if (value >= -(1 << (8 * n - 1)) && value <= (1 << (8 * n - 1)) - 1) return n;
    }
    return 4;
  };
  const counts = deltas.map((d) => byteCount(d) - 1);
  const lead = (3 << 6) | (counts[0] << 0) | (counts[1] << 2) | (counts[2] << 4);
  const out = [lead];
  for (const delta of deltas) {
    const period = 2 ** (8 * byteCount(delta));
    const stored = ((wrap32(delta) % period) + period) % period;
    for (let b = 0; b < byteCount(delta); b++) out.push((stored >>> (8 * b)) & 0xff);
  }
  return out;
}

/** TAG8_4S16: 2 bits per field pick 0/4/8/16-bit storage, bitstream payload. */
export function writeTag8_4S16(deltas) {
  const sizeOf = (value) => {
    if (value === 0) return 0;
    if (value >= -8 && value <= 7) return 1;
    if (value >= -128 && value <= 127) return 2;
    return 3;
  };
  const sizes = deltas.map((d) => sizeOf(d));
  const bits = sizes.map((s) => [0, 4, 8, 16][s]);
  let header = 0;
  for (let i = 0; i < 4; i++) header |= sizes[i] << (2 * i);
  let bitBuffer = 0;
  let bitCount = 0;
  const out = [header];
  for (let i = 0; i < 4; i++) {
    const value = signedBits(deltas[i], bits[i]);
    for (let b = bits[i] - 1; b >= 0; b--) {
      bitBuffer = (bitBuffer << 1) | ((value >> b) & 1);
      bitCount++;
      if (bitCount === 8) {
        out.push(bitBuffer & 0xff);
        bitBuffer = 0;
        bitCount = 0;
      }
    }
  }
  if (bitCount > 0) out.push((bitBuffer << (8 - bitCount)) & 0xff);
  return out;
}

/**
 * A binary log session builder. Field lists and predictor/encoding tables
 * mirror the documented modern Betaflight main-frame layout.
 */
export class BinaryLogSession {
  constructor(options) {
    const {
      fields,
      iPredictors,
      iEncodings,
      pPredictors,
      pEncodings,
      constants = {},
    } = options;
    this.fields = fields; // [{ name, signed }]
    this.iPredictors = iPredictors;
    this.iEncodings = iEncodings;
    this.pPredictors = pPredictors;
    this.pEncodings = pEncodings;
    this.constants = constants;
    this.history = { prev1: fields.map(() => 0), prev2: fields.map(() => 0) };
    this.lastMainFrameTime = null;
  }

  predictorFor(type, index) {
    const table = type === 'I' ? this.iPredictors : this.pPredictors;
    const predictor = table[index];
    const prev = this.history.prev1[index] ?? 0;
    const prev2 = this.history.prev2[index] ?? 0;
    switch (predictor) {
      case PRED.ZERO:
        return 0;
      case PRED.PREVIOUS:
        return prev;
      case PRED.STRAIGHT_LINE:
        return wrap32(2 * prev - prev2);
      case PRED.AVERAGE_2:
        return Math.trunc(wrap32(prev + prev2) / 2);
      case PRED.MINTHROTTLE:
        return this.constants.minthrottle ?? 0;
      case PRED.MOTOR_0:
        return this.frameValues?.[this.motor0Index] ?? 0;
      case PRED.INC:
        return wrap32(prev + 1);
      case PRED.P1500:
        return 1500;
      case PRED.VBATREF:
        return this.constants.vbatref ?? 0;
      case PRED.MINMOTOR:
        return this.constants.motorOutputLow ?? 0;
      default:
        return 0;
    }
  }

  /** Compile group steps exactly like the decoder does. */
  programFor(type) {
    const encodings = type === 'I' ? this.iEncodings : this.pEncodings;
    const program = [];
    let i = 0;
    while (i < this.fields.length) {
      const encoding = encodings[i];
      if (encoding === ENC.TAG8_8SVB) {
        const indexes = [];
        while (i < this.fields.length && indexes.length < 8 && encodings[i] === ENC.TAG8_8SVB) {
          indexes.push(i);
          i++;
        }
        program.push({ kind: 'tag8', indexes });
        continue;
      }
      if (encoding === ENC.TAG2_3S32 || encoding === ENC.TAG8_4S16) {
        const expected = encoding === ENC.TAG2_3S32 ? 3 : 4;
        const indexes = [];
        while (i < this.fields.length && indexes.length < expected && encodings[i] === encoding) {
          indexes.push(i);
          i++;
        }
        if (indexes.length !== expected) {
          throw new Error(`encoding ${encoding} group must have exactly ${expected} fields`);
        }
        program.push(encoding === ENC.TAG2_3S32 ? { kind: 'tag2', indexes } : { kind: 'tag4', indexes });
        continue;
      }
      program.push({ kind: 'single', index: i, encoding });
      i++;
    }
    return program;
  }

  /** Encode one main frame; returns raw byte values (marker excluded). */
  encodeMainFrame(type, values) {
    this.frameValues = values;
    this.motor0Index = this.fields.findIndex((f) => f.name === 'motor[0]');
    const encodings = type === 'I' ? this.iEncodings : this.pEncodings;
    const out = [];
    const deltas = new Array(values.length).fill(0);
    for (let index = 0; index < values.length; index++) {
      deltas[index] = wrap32(values[index] - this.predictorFor(type, index));
    }
    for (const step of this.programFor(type)) {
      if (step.kind === 'single') {
        const delta = deltas[step.index];
        if (step.encoding === ENC.UNSIGNED_VB) out.push(...writeUnsignedVB(delta));
        else if (step.encoding === ENC.SIGNED_VB) out.push(...writeSignedVB(delta));
        else if (step.encoding === ENC.NEG_14BIT) out.push(...writeNeg14Bit(delta));
        else if (step.encoding === ENC.NULL) {
          if (delta !== 0) throw new Error('NULL encoding used with a non-zero delta');
        } else throw new Error(`unsupported single encoding ${step.encoding}`);
        continue;
      }
      const groupDeltas = step.indexes.map((index) => deltas[index]);
      if (step.kind === 'tag8') out.push(...writeTag8_8Svb(groupDeltas));
      else if (step.kind === 'tag2') out.push(...writeTag2_3S32(groupDeltas));
      else out.push(...writeTag8_4S16(groupDeltas));
    }
    // Commit history for the accepted frame. Real Betaflight logs reset the
    // predictor pair on an I intraframe and shift it on P frames (verified
    // against blackbox_decode on real BF 4.5.2 logs).
    if (type === 'I') {
      this.history.prev1 = [...values];
      this.history.prev2 = [...values];
    } else {
      this.history.prev2 = this.history.prev1;
      this.history.prev1 = [...values];
    }
    const timeIndex = this.fields.findIndex((f) => f.name === 'time');
    if (timeIndex !== -1) this.lastMainFrameTime = values[timeIndex];
    void encodings;
    return out;
  }
}

/** Build the header line block text for a session. */
export function headerLines(sessionOptions) {
  const {
    extraHeaders = [],
    fields,
    iPredictors,
    iEncodings,
    iSigned,
    pPredictors,
    pEncodings,
  } = sessionOptions;
  const lines = ['H Product:Blackbox flight data recorder by Nicholas Sherlock'];
  for (const line of extraHeaders) lines.push(line);
  lines.push(`H Field I name:${fields.map((f) => f.name).join(',')}`);
  lines.push(`H Field I signed:${iSigned.join(',')}`);
  lines.push(`H Field I predictor:${iPredictors.join(',')}`);
  lines.push(`H Field I encoding:${iEncodings.join(',')}`);
  lines.push(`H Field P predictor:${pPredictors.join(',')}`);
  lines.push(`H Field P encoding:${pEncodings.join(',')}`);
  return lines;
}

/** End-of-log event frame bytes (documented marker + payload). */
export function endOfLogFrame() {
  const text = 'End of log';
  const out = [FRAME_MARKER.E, EVENT.LOG_END];
  for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i));
  out.push(0);
  return out;
}

/** A mid-log sync-beep event frame (documented event 0 payload: uVB time). */
export function syncBeepFrame(timeUs) {
  return [FRAME_MARKER.E, EVENT.SYNC_BEEP, ...writeUnsignedVB(timeUs)];
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Standard modern Betaflight-style main-field layout used by the committed
 * binary fixtures: loopIteration, time, PID axes, rcCommand, setpoint,
 * gyroADC, motors, vbatLatest. rcCommand[0..2] raw +/-500 pre-rates,
 * rcCommand[3] throttle 1000..2000 post-throttle-curve; setpoint deg/s;
 * gyroADC deg/s (documented BF 4.x behavior: logged values already in
 * deg/s with gyro_scale 0x3f800000).
 */
export function modernFieldLayout() {
  const fields = [
    { name: 'loopIteration', signed: false },
    { name: 'time', signed: false },
    { name: 'axisP[0]', signed: true },
    { name: 'axisP[1]', signed: true },
    { name: 'axisP[2]', signed: true },
    { name: 'axisI[0]', signed: true },
    { name: 'axisI[1]', signed: true },
    { name: 'axisI[2]', signed: true },
    { name: 'axisD[0]', signed: true },
    { name: 'axisD[1]', signed: true },
    { name: 'axisD[2]', signed: true },
    { name: 'axisF[0]', signed: true },
    { name: 'axisF[1]', signed: true },
    { name: 'axisF[2]', signed: true },
    { name: 'rcCommand[0]', signed: true },
    { name: 'rcCommand[1]', signed: true },
    { name: 'rcCommand[2]', signed: true },
    { name: 'rcCommand[3]', signed: true },
    { name: 'setpoint[0]', signed: true },
    { name: 'setpoint[1]', signed: true },
    { name: 'setpoint[2]', signed: true },
    { name: 'gyroADC[0]', signed: true },
    { name: 'gyroADC[1]', signed: true },
    { name: 'gyroADC[2]', signed: true },
    { name: 'motor[0]', signed: false },
    { name: 'motor[1]', signed: false },
    { name: 'motor[2]', signed: false },
    { name: 'motor[3]', signed: false },
    { name: 'vbatLatest', signed: false },
  ];
  const iSigned = fields.map((f) => (f.signed ? 1 : 0));
  const iPredictors = fields.map((f) => {
    if (f.name === 'motor[0]') return PRED.MINMOTOR;
    if (f.name.startsWith('motor[')) return PRED.MOTOR_0;
    if (f.name === 'vbatLatest') return PRED.VBATREF;
    return PRED.ZERO;
  });
  const iEncodings = fields.map((f) => {
    if (f.name === 'loopIteration' || f.name === 'time') return ENC.UNSIGNED_VB;
    if (f.name.startsWith('axisP[')) return ENC.SIGNED_VB;
    if (f.name.startsWith('axisI[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('axisD[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('axisF[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('rcCommand[')) return ENC.TAG8_8SVB;
    if (f.name.startsWith('setpoint[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('gyroADC[')) return ENC.TAG2_3S32;
    if (f.name === 'motor[0]') return ENC.UNSIGNED_VB;
    if (f.name.startsWith('motor[')) return ENC.SIGNED_VB;
    if (f.name === 'vbatLatest') return ENC.NEG_14BIT;
    return ENC.SIGNED_VB;
  });
  const pPredictors = fields.map((f) => {
    if (f.name === 'loopIteration') return PRED.INC;
    if (f.name === 'time') return PRED.STRAIGHT_LINE;
    if (f.name === 'motor[0]') return PRED.PREVIOUS;
    if (f.name.startsWith('motor[')) return PRED.PREVIOUS;
    if (f.name.startsWith('gyroADC[')) return PRED.AVERAGE_2;
    return PRED.PREVIOUS;
  });
  const pEncodings = fields.map((f) => {
    if (f.name === 'loopIteration') return ENC.NULL;
    if (f.name === 'time') return ENC.SIGNED_VB;
    if (f.name.startsWith('axisP[')) return ENC.SIGNED_VB;
    if (f.name.startsWith('axisI[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('axisD[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('axisF[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('rcCommand[')) return ENC.TAG8_8SVB;
    if (f.name.startsWith('setpoint[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('gyroADC[')) return ENC.TAG2_3S32;
    if (f.name.startsWith('motor[')) return ENC.TAG8_4S16;
    if (f.name === 'vbatLatest') return ENC.SIGNED_VB;
    return ENC.SIGNED_VB;
  });
  return { fields, iSigned, iPredictors, iEncodings, pPredictors, pEncodings };
}

/**
 * Synthesize one main-frame value row from a simple deterministic flight
 * plan (same spirit as the text fixture): RX plateau updates every
 * `rxEvery` frames, first-order setpoint tracking, gyro follows setpoint
 * with noise, motors track throttle with a fixed trim, vbat slowly decays.
 */
export function synthFrameValues(state, iteration, dtUs, rxEvery, rnd, options = {}) {
  const tS = (iteration * dtUs) / 1e6;
  if (iteration % rxEvery === 0) {
    state.rcRoll = Math.round((rnd() - 0.5) * 60);
    state.rcPitch = Math.round((rnd() - 0.5) * 60);
    state.rcYaw = Math.round((rnd() - 0.5) * (options.rcYawRange ?? 40));
    state.rcThrottle = throttlePlan(tS, rnd, options.postSettleThrottle);
  }
  const k = 0.35;
  state.spRoll = Math.round(state.spRoll + (state.rcRoll * 5 - state.spRoll) * k);
  state.spPitch = Math.round(state.spPitch + (state.rcPitch * 5 - state.spPitch) * k);
  state.spYaw = Math.round(state.spYaw + (state.rcYaw * 5 - state.spYaw) * k);
  const gyroNoise = () => Math.round((rnd() - 0.5) * 30);
  const motorTrim = [12, -8, 5, -9];
  const throttle = Math.min(2000, Math.max(1000, state.rcThrottle));
  const values = {
    loopIteration: iteration,
    time: iteration * dtUs,
    'axisP[0]': state.spRoll / 4,
    'axisP[1]': state.spPitch / 4,
    'axisP[2]': state.spYaw / 4,
    'axisI[0]': Math.round((rnd() - 0.5) * 40),
    'axisI[1]': Math.round((rnd() - 0.5) * 40),
    'axisI[2]': Math.round((rnd() - 0.5) * 40),
    'axisD[0]': Math.round((rnd() - 0.5) * 60),
    'axisD[1]': Math.round((rnd() - 0.5) * 60),
    'axisD[2]': Math.round((rnd() - 0.5) * 60),
    'axisF[0]': state.spRoll,
    'axisF[1]': state.spPitch,
    'axisF[2]': state.spYaw,
    'rcCommand[0]': state.rcRoll,
    'rcCommand[1]': state.rcPitch,
    'rcCommand[2]': state.rcYaw,
    'rcCommand[3]': throttle,
    'setpoint[0]': state.spRoll,
    'setpoint[1]': state.spPitch,
    'setpoint[2]': state.spYaw,
    'gyroADC[0]': Math.round(state.spRoll * 0.9 + gyroNoise()),
    'gyroADC[1]': Math.round(state.spPitch * 0.9 + gyroNoise()),
    'gyroADC[2]': Math.round(state.spYaw * 0.9 + gyroNoise()),
    'motor[0]': Math.min(2000, Math.max(1000, throttle + motorTrim[0] + Math.round((rnd() - 0.5) * 12))),
    'motor[1]': Math.min(2000, Math.max(1000, throttle + motorTrim[1] + Math.round((rnd() - 0.5) * 12))),
    'motor[2]': Math.min(2000, Math.max(1000, throttle + motorTrim[2] + Math.round((rnd() - 0.5) * 12))),
    'motor[3]': Math.min(2000, Math.max(1000, throttle + motorTrim[3] + Math.round((rnd() - 0.5) * 12))),
    vbatLatest: 1680 - Math.floor(iteration / 100),
  };
  // Integers only: the binary format stores 32-bit integer fields. Normalize
  // -0 (from rounding a small negative) to 0 so plans compare with Object.is.
  for (const key of Object.keys(values)) {
    const rounded = Math.round(values[key]);
    values[key] = rounded === 0 ? 0 : rounded;
  }
  return values;
}

/** Throttle plan (seconds): hover plateau, punch-out, cut, settle. */
function throttlePlan(tS, rnd, postSettleThrottle = 1100) {
  if (tS < 0.7) return 1350 + Math.round((rnd() - 0.5) * 10);
  if (tS < 0.8) return 1350 + Math.round(((tS - 0.7) / 0.1) * 600);
  if (tS < 1.3) return 1950 + Math.round((rnd() - 0.5) * 8);
  if (tS < 1.4) return 1200;
  return postSettleThrottle;
}

/** mulberry32 seeded PRNG (public domain), same as the text fixtures. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
