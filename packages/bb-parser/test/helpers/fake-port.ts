/**
 * In-memory fake PostMessage port pair for testing the parser Worker
 * protocol in Node. Delivery is asynchronous (queueMicrotask), like a real
 * MessagePort. `structuredClone` with the transfer list is used so
 * transferred ArrayBuffers are really detached on the sending side, exactly
 * like a real worker boundary.
 */
import type { ParserWorkerPort, ParserWorkerResponse } from '../../src/index.js';

export interface FakePort {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  onmessage: ((message: unknown) => void) | null;
}

export function createFakePortPair(): { main: FakePort; worker: FakePort } {
  const main: FakePort = { postMessage: () => {}, onmessage: null };
  const worker: FakePort = { postMessage: () => {}, onmessage: null };
  main.postMessage = (message: unknown, transfer?: ArrayBuffer[]): void => {
    const cloned = structuredClone(message, transfer !== undefined ? { transfer } : undefined);
    queueMicrotask(() => {
      worker.onmessage?.(cloned);
    });
  };
  worker.postMessage = (message: unknown, transfer?: ArrayBuffer[]): void => {
    const cloned = structuredClone(message, transfer !== undefined ? { transfer } : undefined);
    queueMicrotask(() => {
      main.onmessage?.(cloned);
    });
  };
  return { main, worker };
}

/** Adapt a FakePort to the driver-side port interface (typed forwarding). */
export function toDriverPort(fake: FakePort): ParserWorkerPort {
  let handler: ((message: ParserWorkerResponse) => void) | null = null;
  fake.onmessage = (message: unknown): void => {
    if (handler !== null) handler(message as ParserWorkerResponse);
  };
  return {
    postMessage: (message, transfer) => fake.postMessage(message, transfer),
    get onmessage() {
      return handler;
    },
    set onmessage(next: ((message: ParserWorkerResponse) => void) | null) {
      handler = next;
    },
  };
}
