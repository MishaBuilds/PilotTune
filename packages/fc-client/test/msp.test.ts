import { describe, expect, it } from 'vitest';
import { FcClientError } from '../src/errors.js';
import { encodeMspV1, MspV1Parser } from '../src/msp.js';
import { mspResponse } from './helpers/mock-transport.js';

describe('MSP v1 framing', () => {
  it('encodes a request with the XOR checksum', () => {
    expect(Array.from(encodeMspV1(1))).toEqual([0x24, 0x4d, 0x3c, 0, 1, 1]);
    expect(Array.from(encodeMspV1(0x12, Uint8Array.of(0x34, 0x56)))).toEqual([
      0x24, 0x4d, 0x3c, 2, 0x12, 0x34, 0x56, 0x12 ^ 2 ^ 0x34 ^ 0x56,
    ]);
  });

  it('parses a response split across partial chunks', () => {
    const frame = mspResponse(3, [4, 5, 2]);
    const parser = new MspV1Parser();
    expect(parser.push(frame.slice(0, 2))).toEqual([]);
    expect(parser.push(frame.slice(2, 5))).toEqual([]);
    const frames = parser.push(frame.slice(5));
    expect(frames).toHaveLength(1);
    expect(frames[0]?.command).toBe(3);
    expect(Array.from(frames[0]?.payload ?? [])).toEqual([4, 5, 2]);
  });

  it('ignores junk before the frame and returns multiple frames', () => {
    const parser = new MspV1Parser();
    const combined = Uint8Array.from([
      0x00, 0x99,
      ...mspResponse(1, [1, 2]),
      ...mspResponse(2, [0x42]),
    ]);
    const frames = parser.push(combined);
    expect(frames.map((frame) => frame.command)).toEqual([1, 2]);
  });

  it('rejects a checksum mismatch and recovers on the next valid frame', () => {
    const frame = mspResponse(3, [4, 5, 2]);
    frame[frame.length - 1] = (frame[frame.length - 1]! ^ 0xff) & 0xff;
    const parser = new MspV1Parser();
    let failure: unknown = null;
    try {
      parser.push(frame);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(FcClientError);
    expect((failure as FcClientError).code).toBe('PROTOCOL_ERROR');
    // The corrupted frame was dropped, so the parser recovers cleanly.
    const recovered = parser.push(mspResponse(3, [4, 5, 2]));
    expect(recovered).toHaveLength(1);
    expect(recovered[0]?.command).toBe(3);
    expect(Array.from(recovered[0]?.payload ?? [])).toEqual([4, 5, 2]);
  });
});
