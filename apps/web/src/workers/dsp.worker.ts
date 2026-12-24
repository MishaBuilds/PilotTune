/**
 * DSP Worker entry: browser edge over the pure `createDspWorkerHandler`.
 * Stream arrays arrive as transferables and stay owned by this thread.
 */
import { createDspWorkerHandler } from '../lib/dsp-handler.js';
import type { DspWorkerRequest } from '../lib/dsp-protocol.js';

/** Minimal worker-global surface without pulling in the WebWorker lib. */
interface WorkerGlobalSurface {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

const ctx = self as unknown as WorkerGlobalSurface;

const handler = createDspWorkerHandler((message) => {
  ctx.postMessage(message);
});

ctx.onmessage = (event: MessageEvent) => {
  try {
    handler.handleMessage(event.data as DspWorkerRequest);
  } catch (error) {
    ctx.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
