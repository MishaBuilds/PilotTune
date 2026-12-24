/**
 * Minimal MSP v1 framing, written from the public protocol description.
 *
 * Request frame to the FC: `$M<` size command payload checksum
 * Response frame from the FC: `$M>` size command payload checksum
 * `size` is one byte, `checksum` is XOR of size, command, and every payload
 * byte. MSP v2 / jumbo frames are intentionally not implemented.
 *
 * [VERIFY] The command IDs below are the public Betaflight MSP v1 IDs.
 * Confirm them on a real FC before trusting the metadata display; the
 * transport and framing stay valid even if one ID differs.
 */
import { FcClientError } from './errors.js';

export const MSP_V1_REQUEST_PREFIX: readonly number[] = [0x24, 0x4d, 0x3c]; // "$M<"
export const MSP_V1_RESPONSE_PREFIX: readonly number[] = [0x24, 0x4d, 0x3e]; // "$M>"

export const MSP_COMMANDS = {
  API_VERSION: 1,
  FC_VARIANT: 2,
  FC_VERSION: 3,
  BOARD_INFO: 4,
  BUILD_INFO: 5,
} as const;

export interface MspFrame {
  readonly command: number;
  readonly payload: Uint8Array;
}

const EMPTY = new Uint8Array(0);

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function indexOfPrefix(bytes: Uint8Array, prefix: readonly number[]): number {
  outer: for (let i = 0; i <= bytes.length - prefix.length; i++) {
    for (let j = 0; j < prefix.length; j++) {
      if (bytes[i + j] !== prefix[j]) continue outer;
    }
    return i;
  }
  return -1;
}

export function encodeMspV1(command: number, payload: Uint8Array = EMPTY): Uint8Array {
  if (!Number.isInteger(command) || command < 0 || command > 255) {
    throw new FcClientError('PROTOCOL_ERROR', `MSP command out of range: ${command}`);
  }
  if (payload.length > 255) {
    throw new FcClientError('PROTOCOL_ERROR', 'MSP v1 payload exceeds 255 bytes');
  }
  const frame = new Uint8Array(6 + payload.length);
  frame[0] = MSP_V1_REQUEST_PREFIX[0]!;
  frame[1] = MSP_V1_REQUEST_PREFIX[1]!;
  frame[2] = MSP_V1_REQUEST_PREFIX[2]!;
  frame[3] = payload.length;
  frame[4] = command;
  frame.set(payload, 5);
  let checksum = payload.length ^ command;
  for (const byte of payload) checksum ^= byte;
  frame[5 + payload.length] = checksum;
  return frame;
}

/** Incremental response parser: partial chunks and junk before `$M>` are safe. */
export class MspV1Parser {
  private buffer: Uint8Array = new Uint8Array(0);

  push(chunk: Uint8Array): MspFrame[] {
    this.buffer = concat(this.buffer, chunk);
    const frames: MspFrame[] = [];
    for (;;) {
      const start = indexOfPrefix(this.buffer, MSP_V1_RESPONSE_PREFIX);
      if (start === -1) {
        // Keep a possible partial prefix.
        this.buffer = this.buffer.slice(Math.max(0, this.buffer.length - 2));
        return frames;
      }
      if (start > 0) this.buffer = this.buffer.slice(start);
      if (this.buffer.length < 5) return frames;
      const size = this.buffer[3]!;
      const command = this.buffer[4]!;
      const total = 3 + 1 + 1 + size + 1;
      if (this.buffer.length < total) return frames;
      const payload = this.buffer.slice(5, 5 + size);
      let checksum = size ^ command;
      for (const byte of payload) checksum ^= byte;
      const received = this.buffer[total - 1]!;
      if (received !== checksum) {
        // Drop the corrupted frame so the next chunk can resynchronize.
        this.buffer = this.buffer.slice(total);
        throw new FcClientError(
          'PROTOCOL_ERROR',
          `MSP checksum mismatch for command ${command}`,
          `expected ${checksum}, received ${received}`,
        );
      }
      frames.push({ command, payload });
      this.buffer = this.buffer.slice(total);
    }
  }
}
