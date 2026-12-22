/**
 * In-memory fake PostMessage port pair for worker-protocol tests in Node,
 * mirroring the bb-parser fake-port pattern: async microtask delivery and
 * `structuredClone` with transfer lists so transferred ArrayBuffers are
 * really detached on the sending side.
 */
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
