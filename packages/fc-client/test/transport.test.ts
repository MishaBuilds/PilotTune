import { describe, expect, it } from 'vitest';
import { FcClientError } from '../src/errors.js';
import {
  isWebSerialSupported,
  requestWebSerialTransport,
  WebSerialTransport,
  type SerialPortLike,
} from '../src/transport.js';

describe('WebSerial edge', () => {
  it('feature-detects structurally', () => {
    expect(isWebSerialSupported(undefined)).toBe(false);
    expect(isWebSerialSupported({})).toBe(false);
    expect(isWebSerialSupported({ serial: {} as never })).toBe(true);
  });

  it('reports UNSUPPORTED without a serial object', async () => {
    await expect(requestWebSerialTransport(undefined)).rejects.toMatchObject({
      code: 'UNSUPPORTED',
    });
  });

  it('maps a cancelled or denied picker to PERMISSION_DENIED', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'SecurityError' });
    await expect(
      requestWebSerialTransport({
        serial: { requestPort: () => Promise.reject(denied) },
      }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  it('reads, writes, and closes a structural port', async () => {
    const written: Uint8Array[] = [];
    let cancelled = false;
    let closedPort = false;
    const port: SerialPortLike = {
      open: () => Promise.resolve(),
      close: () => {
        closedPort = true;
        return Promise.resolve();
      },
      readable: {
        getReader: () => ({
          read: () => Promise.resolve({ value: Uint8Array.of(1, 2), done: false }),
          cancel: () => {
            cancelled = true;
            return Promise.resolve();
          },
          releaseLock: () => undefined,
        }),
      },
      writable: {
        getWriter: () => ({
          write: (data: Uint8Array) => {
            written.push(data);
            return Promise.resolve();
          },
          close: () => Promise.resolve(),
          releaseLock: () => undefined,
        }),
      },
    };
    const transport = new WebSerialTransport(port);
    await transport.open();
    expect(Array.from((await transport.read()) ?? [])).toEqual([1, 2]);
    await transport.write(Uint8Array.of(3));
    expect(Array.from(written[0] ?? [])).toEqual([3]);
    await transport.close();
    expect(cancelled).toBe(true);
    expect(closedPort).toBe(true);
  });

  it('reports DISCONNECTED when the port cannot open', async () => {
    const port: SerialPortLike = {
      open: () => Promise.reject(new Error('gone')),
      close: () => Promise.resolve(),
      readable: null,
      writable: null,
    };
    const transport = new WebSerialTransport(port);
    const error = await transport.open().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FcClientError);
    expect((error as FcClientError).code).toBe('DISCONNECTED');
  });
});
