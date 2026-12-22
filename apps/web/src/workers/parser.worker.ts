/**
 * Parser Worker entry (docs/03 section 4.1). Thin browser edge: the whole
 * protocol lives in `@pilottune/bb-parser`'s `createParserWorkerHandler`.
 */
import { createParserWorkerHandler } from '@pilottune/bb-parser';
import type { ParserWorkerRequest } from '@pilottune/bb-parser';

/** Minimal worker-global surface without pulling in the WebWorker lib. */
interface WorkerGlobalSurface {
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

const ctx = self as unknown as WorkerGlobalSurface;

const handler = createParserWorkerHandler((message, transfer) => {
  ctx.postMessage(message, transfer ?? []);
});

ctx.onmessage = (event: MessageEvent) => {
  handler.handleMessage(event.data as ParserWorkerRequest);
};
