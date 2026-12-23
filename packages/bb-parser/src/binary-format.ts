/**
 * Public Betaflight Blackbox binary format constants and low-level readers.
 *
 * Clean-room: implemented strictly from the public Blackbox format
 * documentation (https://betaflight.com/docs/development/Blackbox-Internals)
 * and its documented numeric interface facts. No code copied from GPL
 * Betaflight/blackbox-tools sources.
 *
 * Unsupported (documented but not needed by v0.1, rejected with a typed
 * diagnostic): Elias-delta encodings 4/5, encoding 10 (TAG2_3SVARIABLE has
 * no defined layout anywhere), predictor 6 skipped-iteration semantics
 * (decoded as previous + 1; see ADR-007 for the honest limitation).
 */

/** Frame marker bytes; one capital ASCII letter per frame, no length/checksum. */
export const FRAME_I = 0x49; // 'I' intraframe (resync point)
export const FRAME_P = 0x50; // 'P' interframe (predicted)
export const FRAME_S = 0x53; // 'S' slow frame
export const FRAME_G = 0x47; // 'G' GPS frame
export const FRAME_H = 0x48; // 'H' GPS home frame (NOT a header line)
export const FRAME_E = 0x45; // 'E' event frame

const FRAME_MARKERS: ReadonlySet<number> = new Set([
  FRAME_I,
  FRAME_P,
  FRAME_S,
  FRAME_G,
  FRAME_H,
  FRAME_E,
]);

/** Is `byte` a valid frame marker? Used by the spec's validation heuristic. */
export function isFrameMarker(byte: number): boolean {
  return FRAME_MARKERS.has(byte);
}

// ---------- encodings (documented numeric ids) ----------

export const ENC_SIGNED_VB = 0; // ZigZag + unsigned VB
export const ENC_UNSIGNED_VB = 1; // 7-bit varint, high bit = more
export const ENC_NEG_14BIT = 3; // value negated into low 14 bits, then uVB
export const ENC_TAG8_8SVB = 6; // 1 bitmap byte + SIGNED_VB per set bit
export const ENC_TAG2_3S32 = 7; // 3 signed 32-bit deltas behind a 2-bit tag
export const ENC_TAG8_4S16 = 8; // 4 signed deltas <= 16 bits behind a byte
export const ENC_NULL = 9; // nothing written; delta = 0

/** Encodings v0.1 can decode. 2, 4, 5 (Elias delta), 10 are rejected. */
export const SUPPORTED_ENCODINGS: ReadonlySet<number> = new Set([
  ENC_SIGNED_VB,
  ENC_UNSIGNED_VB,
  ENC_NEG_14BIT,
  ENC_TAG8_8SVB,
  ENC_TAG2_3S32,
  ENC_TAG8_4S16,
  ENC_NULL,
]);

// ---------- predictors (documented numeric ids, 0..11 only) ----------

export const PRED_ZERO = 0;
export const PRED_PREVIOUS = 1;
export const PRED_STRAIGHT_LINE = 2; // 2 * previous - previous2
export const PRED_AVERAGE_2 = 3; // trunc((previous + previous2) / 2)
export const PRED_MINTHROTTLE = 4;
export const PRED_MOTOR_0 = 5;
export const PRED_INC = 6; // previous + 1 (v0.1 simplification, ADR-007)
export const PRED_HOME_COORD = 7;
export const PRED_1500 = 8;
export const PRED_VBATREF = 9;
export const PRED_LAST_MAIN_FRAME_TIME = 10;
export const PRED_MINMOTOR = 11; // motorOutput low bound from the header

/** Predictors Betaflight defines; anything above 11 is not the format. */
export const SUPPORTED_PREDICTORS: ReadonlySet<number> = new Set([
  PRED_ZERO,
  PRED_PREVIOUS,
  PRED_STRAIGHT_LINE,
  PRED_AVERAGE_2,
  PRED_MINTHROTTLE,
  PRED_MOTOR_0,
  PRED_INC,
  PRED_HOME_COORD,
  PRED_1500,
  PRED_VBATREF,
  PRED_LAST_MAIN_FRAME_TIME,
  PRED_MINMOTOR,
]);

/** Event frame payload kinds with a documented byte length. */
export const EVENT_SYNC_BEEP = 0; // uVB time
export const EVENT_INFLIGHT_ADJUSTMENT = 13; // func byte; float flag bit 7
export const EVENT_LOGGING_RESUME = 14; // uVB logIteration, uVB currentTime
export const EVENT_DISARM = 15; // uVB reason
export const EVENT_FLIGHT_MODE = 30; // uVB flags, uVB lastFlags
export const EVENT_LOG_END = 255; // "End of log" string + NUL

/** Literal end-of-log payload; verified so stray E 0xFF cannot end a log. */
export const END_OF_LOG_TEXT = 'End of log';

/** Session start marker line (documented log start marker). */
export const LOG_START_MARKER = 'H Product:Blackbox flight data recorder by Nicholas Sherlock\n';

/** 32-bit wrapping addition used by all predictor arithmetic. */
export function wrap32(value: number): number {
  return value | 0;
}

/** Reinterpret an int32 as unsigned 32-bit (column storage for unsigned fields). */
export function toUnsigned32(value: number): number {
  return value >>> 0;
}

/** ZigZag decode: unsigned -> signed ((u >> 1) ^ -(u & 1)). */
export function zigzagDecode(u: number): number {
  return (u >>> 1) ^ -(u & 1);
}

// ---------- byte stream ----------

/** Varint read result: a value, or why the read failed. */
export type VarIntResult = { readonly value: number } | 'truncated' | 'invalid';

/**
 * Chunk-backed byte stream with mark/restore and contiguous reads. Bytes
 * arrive via `push`; readers either succeed or report `truncated`, so a
 * frame decode can be rewound to its start until enough bytes exist.
 * Results are invariant to chunk boundaries.
 */
export class ByteStream {
  private data: Uint8Array = new Uint8Array(0);
  private length = 0;
  private head = 0;
  private ended = false;

  push(chunk: Uint8Array): void {
    if (chunk.length === 0 || this.ended) return;
    // Drop the consumed prefix when it dominates; keeps memory bounded for
    // multi-megabyte streams pumped frame by frame.
    if (this.head > 0 && (this.head >= 1 << 20 || this.head * 2 >= this.length)) {
      this.data.copyWithin(0, this.head, this.length);
      this.length -= this.head;
      this.head = 0;
    }
    if (this.length + chunk.length > this.data.length) {
      const grown = new Uint8Array(Math.max(1024, (this.length + chunk.length) * 2));
      grown.set(this.data.subarray(0, this.length), 0);
      this.data = grown;
    }
    this.data.set(chunk, this.length);
    this.length += chunk.length;
  }

  end(): void {
    this.ended = true;
  }

  get isEnded(): boolean {
    return this.ended;
  }

  /** Bytes readable right now (may grow until `end`). */
  get available(): number {
    return this.length - this.head;
  }

  /** Read position for `restore`; only valid until the next `push` compaction. */
  mark(): number {
    return this.head;
  }

  restore(mark: number): void {
    if (mark <= this.head) this.head = mark;
  }

  /** Byte at `offset` relative to the read position, or null when absent. */
  byteAt(offset: number): number | null {
    if (offset < 0) return null;
    const index = this.head + offset;
    if (index >= this.length) return null;
    return this.data[index] ?? null;
  }

  /** Does the stream start (from the read position) with these bytes? */
  startsWith(bytes: Uint8Array): boolean {
    if (this.available < bytes.length) return false;
    for (let i = 0; i < bytes.length; i++) {
      if (this.data[this.head + i] !== (bytes[i] ?? -1)) return false;
    }
    return true;
  }

  /** Literal byte search from the read position; -1 when not present. */
  indexOf(bytes: Uint8Array): number {
    const limit = this.length - bytes.length;
    if (bytes.length === 0) return 0;
    outer: for (let i = this.head; i <= limit; i++) {
      for (let j = 0; j < bytes.length; j++) {
        if (this.data[i + j] !== (bytes[j] ?? -1)) continue outer;
      }
      return i - this.head;
    }
    return -1;
  }

  /** Read one byte and advance; null when no byte is available. */
  readByte(): number | null {
    if (this.head >= this.length) return null;
    const value = this.data[this.head];
    this.head++;
    return value ?? null;
  }

  /** Read exactly `count` bytes and advance; null when truncated. */
  readBytes(count: number): Uint8Array | null {
    if (this.head + count > this.length) return null;
    const value = this.data.subarray(this.head, this.head + count);
    this.head += count;
    return value;
  }

  /**
   * Read one unsigned variable-byte value (7 bits per byte, high bit =
   * more) and advance. `truncated` when the stream ends mid-value;
   * `invalid` when the value would exceed 32 bits.
   */
  readUnsignedVB(): VarIntResult {
    let result = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.readByte();
      if (byte === null) return 'truncated';
      result |= (byte & 0x7f) << (7 * i);
      if ((byte & 0x80) === 0) return { value: result >>> 0 };
    }
    return 'invalid';
  }

  /** Signed variable byte: ZigZag then unsigned VB. */
  readSignedVB(): VarIntResult {
    const u = this.readUnsignedVB();
    if (typeof u === 'string') return u;
    return { value: zigzagDecode(u.value) };
  }

  /**
   * NEG_14BIT: the delta was negated, reduced modulo 2^14, and stored as an
   * unsigned 14-bit value (then unsigned VB). Undo the modulo and interpret
   * the result as a signed 14-bit delta: stored 9 -> -9, stored 0x3FFF -> +1.
   */
  readNeg14Bit(): VarIntResult {
    const u = this.readUnsignedVB();
    if (typeof u === 'string') return u;
    const stored = u.value & 0x3fff;
    return { value: signExtend((0x4000 - stored) & 0x3fff, 14) };
  }

  /**
   * TAG8_8SVB for a group of up to 8 fields: one bitmap byte (LSB = first
   * field), then one SIGNED_VB per set bit. A group of exactly one field
   * skips the bitmap byte (documented Betaflight behavior).
   */
  readTag8_8Svb(count: number): number[] | 'truncated' | 'invalid' {
    const hasBitmap = count > 1;
    let bitmap = 0xff;
    if (hasBitmap) {
      const byte = this.readByte();
      if (byte === null) return 'truncated';
      bitmap = byte;
    }
    const deltas: number[] = new Array<number>(count).fill(0);
    for (let i = 0; i < count; i++) {
      if ((bitmap & (1 << i)) === 0) continue;
      const value = this.readSignedVB();
      if (typeof value === 'string') return value;
      deltas[i] = value.value;
    }
    return deltas;
  }

  /**
   * TAG2_3S32 for a group of exactly 3 signed deltas (public spec bit
   * patterns):
   * - mode 0: one byte `00AA BBCC` (2 bits each);
   * - mode 1: two bytes `0100 AAAA` `BBBB CCCC` (4 bits each);
   * - mode 2: three bytes `10AA AAAA` `00BB BBBB` `00CC CCCC` (6 bits each);
   * - mode 3: a secondary 6-bit header in the lead byte (2 bits per field:
   *   1..4 bytes, LSBs = first field), then little-endian values.
   */
  readTag2_3S32(): number[] | 'truncated' | 'invalid' {
    const lead = this.readByte();
    if (lead === null) return 'truncated';
    const mode = (lead >> 6) & 0x03;
    const deltas: number[] = new Array<number>(3);
    if (mode === 0) {
      deltas[0] = signExtend((lead >> 4) & 0x03, 2);
      deltas[1] = signExtend((lead >> 2) & 0x03, 2);
      deltas[2] = signExtend(lead & 0x03, 2);
      return deltas;
    }
    if (mode === 1) {
      const second = this.readByte();
      if (second === null) return 'truncated';
      deltas[0] = signExtend(lead & 0x0f, 4);
      deltas[1] = signExtend((second >> 4) & 0x0f, 4);
      deltas[2] = signExtend(second & 0x0f, 4);
      return deltas;
    }
    if (mode === 2) {
      const second = this.readByte();
      const third = this.readByte();
      if (second === null || third === null) return 'truncated';
      deltas[0] = signExtend(lead & 0x3f, 6);
      deltas[1] = signExtend(second & 0x3f, 6);
      deltas[2] = signExtend(third & 0x3f, 6);
      return deltas;
    }
    // mode 3: secondary header in the lower 6 bits of the lead byte.
    const byteCounts = [(lead >> 0) & 0x03, (lead >> 2) & 0x03, (lead >> 4) & 0x03];
    for (let i = 0; i < 3; i++) {
      const count = (byteCounts[i] ?? 0) + 1;
      const bytes = this.readBytes(count);
      if (bytes === null) return 'truncated';
      let value = 0;
      for (let b = 0; b < count; b++) value |= (bytes[b] ?? 0) << (8 * b);
      deltas[i] = signExtend(value, count * 8);
    }
    return deltas;
  }

  /**
   * TAG8_4S16 for a group of exactly 4 signed deltas: one header byte with
   * 2 bits per field (LSBs = first field; 0/4/8/16 bits), then the values
   * as a bitstream, most-significant nibble of the first value in the most
   * significant bits of the first payload byte. An odd nibble count leaves
   * the final byte's low nibble zero.
   */
  readTag8_4S16(): number[] | 'truncated' | 'invalid' {
    const header = this.readByte();
    if (header === null) return 'truncated';
    const sizes = [
      (header >> 0) & 0x03,
      (header >> 2) & 0x03,
      (header >> 4) & 0x03,
      (header >> 6) & 0x03,
    ];
    const bitCounts = sizes.map((size) => [0, 4, 8, 16][size] ?? 0);
    const totalBits = bitCounts.reduce((sum, bits) => sum + bits, 0);
    const payload = this.readBytes(Math.ceil(totalBits / 8));
    if (payload === null) return 'truncated';
    const deltas: number[] = new Array<number>(4).fill(0);
    let bitOffset = 0;
    for (let i = 0; i < 4; i++) {
      const bits = bitCounts[i] ?? 0;
      if (bits === 0) continue;
      const value = readBits(payload, bitOffset, bits);
      if (value === null) return 'invalid';
      deltas[i] = signExtend(value, bits);
      bitOffset += bits;
    }
    return deltas;
  }

  /** Discard `count` bytes from the read position. */
  skip(count: number): void {
    const skipCount = Math.min(count, this.available);
    this.head += skipCount;
  }
}

/** Sign-extend the low `bits` of `value` (two's complement). */
export function signExtend(value: number, bits: number): number {
  if (bits === 0 || bits >= 32) return value | 0;
  const signBit = 1 << (bits - 1);
  return ((value & ((signBit << 1) - 1)) ^ signBit) - signBit;
}

/** Read `bits` bits starting at absolute bit `offset` (MSB-first in byte 0). */
function readBits(bytes: Uint8Array, offset: number, bits: number): number | null {
  let value = 0;
  for (let i = 0; i < bits; i++) {
    const bitIndex = offset + i;
    const byte = bytes[Math.floor(bitIndex / 8)];
    if (byte === undefined) return null;
    const bit = (byte >> (7 - (bitIndex % 8))) & 1;
    value = (value << 1) | bit;
  }
  return value >>> 0;
}
