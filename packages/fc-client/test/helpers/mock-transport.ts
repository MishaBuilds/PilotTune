/** In-memory serial transport: scripted reads, recorded writes, no FC. */
import type { SerialTransport } from '../../src/transport.js';

type Scripted = Uint8Array | null | Error;

export class MockTransport implements SerialTransport {
  readonly writes: Uint8Array[] = [];
  opened = false;
  closed = false;
  private readonly queue: Scripted[] = [];
  private readonly waiters: Array<(value: Scripted) => void> = [];

  constructor(chunks: Scripted[] = []) {
    this.queue.push(...chunks);
  }

  push(chunk: Scripted): void {
    const waiter = this.waiters.shift();
    if (waiter !== undefined) waiter(chunk);
    else this.queue.push(chunk);
  }

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data);
  }

  async read(): Promise<Uint8Array | null> {
    if (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }
    return new Promise((resolve) => {
      this.waiters.push((value) => {
        if (value instanceof Error) throw value;
        resolve(value);
      });
    });
  }

  writtenText(): string {
    return this.writes.map((chunk) => new TextDecoder().decode(chunk)).join('');
  }
}

export function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/** Build one MSP v1 response frame from the FC. */
export function mspResponse(command: number, payload: number[] = []): Uint8Array {
  let checksum = payload.length ^ command;
  for (const byte of payload) checksum ^= byte;
  return Uint8Array.from([0x24, 0x4d, 0x3e, payload.length, command, ...payload, checksum]);
}
