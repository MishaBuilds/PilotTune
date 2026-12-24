/**
 * Worker protocol (docs/03-DATA-CONTRACTS.md section 4.1).
 *
 * Two pure pieces live here; neither creates a real `Worker` (that is
 * apps/web, PR-5):
 * - `createParserWorkerHandler`: worker-side handler consuming request
 *   messages through an async chunk queue (AsyncIterable<Uint8Array>) with an
 *   ack after each consumed chunk.
 * - `ParserWorkerDriver`: main-thread driver over a minimal PostMessage-like
 *   port, enforcing at most two unacknowledged chunks, transferring chunk
 *   buffers (detaching them on this side), retaining only a bounded number of
 *   batches, and supporting AbortSignal cancellation (mapped to a `cancel`
 *   message; AbortSignal itself cannot cross a real worker boundary).
 */
import type {
  BlackboxFrameBatch,
  BlackboxLogHeader,
  BlackboxParseDiagnostic,
  IBlackboxParser,
  ParseOptions,
  ParseSummary,
  ParserWorkerRequest,
  ParserWorkerResponse,
} from './types.js';
import { AutoDetectBlackboxParser } from './auto-parser.js';

export const MAX_UNACKED_CHUNKS = 2;
/** Safe decoded-batch memory ceiling when a caller opts into retention. */
export const DEFAULT_MAX_RETAINED_BATCH_BYTES = 64 * 1024 * 1024;

export type PostResponseFn = (message: ParserWorkerResponse, transfer?: ArrayBuffer[]) => void;

export interface ParserWorkerHandler {
  handleMessage(message: ParserWorkerRequest): void;
}

interface QueueItem {
  readonly sequence: number;
  readonly bytes: Uint8Array;
}

const DONE: IteratorResult<Uint8Array> = { value: undefined, done: true };

/** Async chunk queue: pushes resolve waiting consumers; end resolves them done. */
class AsyncChunkQueue implements AsyncIterable<Uint8Array> {
  private readonly items: QueueItem[] = [];
  private readonly waiters: Array<(result: IteratorResult<Uint8Array>) => void> = [];
  private ended = false;
  onConsume: ((sequence: number) => void) | null = null;

  push(sequence: number, bytes: Uint8Array): void {
    if (this.ended) return;
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      this.onConsume?.(sequence);
      waiter({ value: bytes, done: false });
    } else {
      this.items.push({ sequence, bytes });
    }
  }

  end(): void {
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) waiter(DONE);
  }

  /** Cancel: drop queued chunks and resolve any pending consumer as done. */
  cancel(): void {
    this.items.splice(0);
    this.end();
  }

  /** Sequences of chunks never consumed by the parser (used to ack leftovers). */
  drainUnconsumedSequences(): number[] {
    return this.items.splice(0).map((item) => item.sequence);
  }

  async next(): Promise<IteratorResult<Uint8Array>> {
    const item = this.items.shift();
    if (item !== undefined) {
      this.onConsume?.(item.sequence);
      return { value: item.bytes, done: false };
    }
    if (this.ended) return DONE;
    return new Promise<IteratorResult<Uint8Array>>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  [Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
    return { next: (): Promise<IteratorResult<Uint8Array>> => this.next() };
  }
}

function batchTransferList(batch: BlackboxFrameBatch): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = [batch.timeUs.buffer as ArrayBuffer];
  for (const column of Object.values(batch.columns)) {
    buffers.push(column.buffer as ArrayBuffer);
  }
  return buffers;
}

/**
 * Worker-side handler. `postResponse` is the worker's postMessage channel;
 * batch column buffers are moved with transfer lists, never copied. The
 * default parser auto-detects the real binary and SYNTH-1 text layouts.
 */
export function createParserWorkerHandler(
  postResponse: PostResponseFn,
  parser: IBlackboxParser = new AutoDetectBlackboxParser(),
): ParserWorkerHandler {
  let queue: AsyncChunkQueue | null = null;
  let active = false;
  let cancelled = false;
  let controller: AbortController | null = null;

  const finish = (): void => {
    active = false;
    const current = queue;
    if (current !== null) {
      // Ack chunks the parser never consumed so the driver never hangs.
      for (const sequence of current.drainUnconsumedSequences()) {
        postResponse({ type: 'ack', sequence });
      }
    }
  };

  const runParse = async (signal: AbortSignal): Promise<void> => {
    const current = queue;
    if (current === null) return;
    try {
      for await (const event of parser.parse(current, { signal })) {
        if (cancelled) return;
        if (event.type === 'batch') {
          postResponse({ type: 'event', event }, batchTransferList(event.batch));
          continue;
        }
        postResponse({ type: 'event', event });
        if (event.type === 'summary' || event.type === 'error') {
          finish();
          return;
        }
      }
      // The parser iterable ended (abort path); ack leftovers, no summary.
      finish();
    } catch (error) {
      finish();
      if (!cancelled) {
        postResponse({
          type: 'error',
          error: {
            code: 'TRUNCATED_STREAM',
            message: `internal parser failure: ${String(error)}`,
            rawVersion: null,
          },
        });
      }
    }
  };

  return {
    handleMessage(message: ParserWorkerRequest): void {
      switch (message.type) {
        case 'start': {
          if (active) return; // ignore duplicate start
          active = true;
          cancelled = false;
          controller = new AbortController();
          queue = new AsyncChunkQueue();
          queue.onConsume = (sequence) => {
            postResponse({ type: 'ack', sequence });
          };
          const signal = message.options.signal !== undefined ? message.options.signal : controller.signal;
          void runParse(signal);
          break;
        }
        case 'chunk': {
          const current = queue;
          if (current === null || !active || cancelled) {
            // Not consuming (not started, finished, or cancelled): ack to
            // keep driver accounting consistent and release the buffer.
            postResponse({ type: 'ack', sequence: message.sequence });
            return;
          }
          current.push(message.sequence, new Uint8Array(message.buffer));
          break;
        }
        case 'end': {
          queue?.end();
          break;
        }
        case 'cancel': {
          cancelled = true;
          controller?.abort();
          queue?.cancel();
          break;
        }
      }
    },
  };
}

// ---------- main-thread driver ----------

export interface ParserWorkerPort {
  postMessage(message: ParserWorkerRequest, transfer?: ArrayBuffer[]): void;
  onmessage: ((message: ParserWorkerResponse) => void) | null;
}

export interface ParserWorkerDriverOptions {
  /** Bounded number of leading batches kept on the main thread; default 0. */
  readonly maxRetainedBatches?: number;
  /** Bounded decoded bytes kept on the main thread; default 64 MiB. */
  readonly maxRetainedBatchBytes?: number;
  /** Aborting posts `cancel` to the worker and ends the run. */
  readonly signal?: AbortSignal;
}

export interface ParserWorkerRunResult {
  readonly header: BlackboxLogHeader | null;
  /** All session headers, keyed by `session.index` (multi-session safe). */
  readonly headers: ReadonlyMap<number, BlackboxLogHeader>;
  readonly retainedBatches: readonly BlackboxFrameBatch[];
  readonly retainedBytes: number;
  readonly droppedBatches: number;
  readonly retentionTruncated: boolean;
  readonly summary: ParseSummary | null;
  readonly error: BlackboxParseDiagnostic | null;
  readonly cancelled: boolean;
  readonly maxUnackedChunks: number;
  readonly chunksSent: number;
}

function batchByteLength(batch: BlackboxFrameBatch): number {
  let bytes = batch.timeUs.byteLength;
  for (const column of Object.values(batch.columns)) bytes += column.byteLength;
  return bytes;
}

/** A chunk that owns its whole ArrayBuffer can be transferred; otherwise copy. */
function ownedBuffer(chunk: Uint8Array): ArrayBuffer {
  if (chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength) {
    // v0.1 forbids SharedArrayBuffer, so a full view owns a plain ArrayBuffer.
    return chunk.buffer as ArrayBuffer;
  }
  return chunk.slice().buffer;
}

export class ParserWorkerDriver {
  private readonly port: ParserWorkerPort;
  private readonly maxRetainedBatches: number;
  private readonly maxRetainedBatchBytes: number;
  private readonly signal: AbortSignal | null;

  constructor(port: ParserWorkerPort, options: ParserWorkerDriverOptions = {}) {
    this.port = port;
    this.maxRetainedBatches = options.maxRetainedBatches ?? 0;
    this.maxRetainedBatchBytes = options.maxRetainedBatchBytes ?? DEFAULT_MAX_RETAINED_BATCH_BYTES;
    this.signal = options.signal ?? null;
  }

  /**
   * Feed `input` through the port and resolve with header, bounded batches,
   * summary/error. Never retains all decoded samples: batches beyond
   * `maxRetainedBatches` are dropped (their transferred buffers are GC-able).
   */
  async run(input: AsyncIterable<Uint8Array>): Promise<ParserWorkerRunResult> {
    let header: BlackboxLogHeader | null = null;
    const headers = new Map<number, BlackboxLogHeader>();
    const retained: BlackboxFrameBatch[] = [];
    let retainedBytes = 0;
    let droppedBatches = 0;
    let summary: ParseSummary | null = null;
    let error: BlackboxParseDiagnostic | null = null;
    let cancelled = false;
    let finished = false;
    let aborted = false;
    let cancelSent = false;
    let maxUnacked = 0;
    let chunksSent = 0;
    const unacked = new Set<number>();
    const ackWaiters: Array<() => void> = [];
    let ackGate: Promise<void> | null = null;
    let completionResolve: () => void = () => {};
    const completion = new Promise<void>((resolve) => {
      completionResolve = resolve;
    });

    const resolveAckWaiters = (): void => {
      if (ackWaiters.length > 0) {
        const waiters = ackWaiters.splice(0);
        ackGate = null;
        for (const waiter of waiters) waiter();
      }
    };

    const finish = (): void => {
      if (finished) return;
      finished = true;
      completionResolve();
      resolveAckWaiters();
    };

    const waitForAckSlot = async (): Promise<void> => {
      if (ackGate === null) {
        ackGate = new Promise<void>((resolve) => {
          ackWaiters.push(resolve);
        });
      }
      await ackGate;
    };

    const handleMessage = (message: ParserWorkerResponse): void => {
      switch (message.type) {
        case 'ack': {
          unacked.delete(message.sequence);
          resolveAckWaiters();
          break;
        }
        case 'error': {
          error = message.error;
          finish();
          break;
        }
        case 'event': {
          const event = message.event;
          switch (event.type) {
            case 'header': {
              if (header === null) header = event.header;
              const index = event.header.sessionIndex ?? headers.size;
              headers.set(index, event.header);
              break;
            }
            case 'batch': {
              const bytes = batchByteLength(event.batch);
              if (
                retained.length < this.maxRetainedBatches &&
                retainedBytes + bytes <= this.maxRetainedBatchBytes
              ) {
                retained.push(event.batch);
                retainedBytes += bytes;
              } else {
                droppedBatches++;
              }
              break;
            }
            case 'summary':
              summary = event.summary;
              finish();
              break;
            case 'error':
              // Defensive: the handler maps parser errors to top-level
              // `error` responses; accept both shapes.
              error = event.error;
              finish();
              break;
          }
          break;
        }
      }
    };

    this.port.onmessage = handleMessage;

    const onAbort = (): void => {
      if (aborted || finished) return;
      aborted = true;
      cancelled = true;
      if (!cancelSent) {
        this.port.postMessage({ type: 'cancel' });
        cancelSent = true;
      }
      finish();
    };
    this.signal?.addEventListener('abort', onAbort);

    // AbortSignal cannot be structured-cloned across a real worker boundary;
    // the driver wires its signal to `cancel` messages instead.
    const startOptions: ParseOptions = {};
    this.port.postMessage({ type: 'start', options: startOptions });

    let sequence = 0;
    for await (const chunk of input) {
      if (aborted || finished) break;
      while (unacked.size >= MAX_UNACKED_CHUNKS && !aborted && !finished) {
        await waitForAckSlot();
      }
      if (aborted || finished) break;
      const buffer = ownedBuffer(chunk);
      this.port.postMessage({ type: 'chunk', sequence, buffer }, [buffer]);
      unacked.add(sequence);
      if (unacked.size > maxUnacked) maxUnacked = unacked.size;
      sequence++;
      chunksSent++;
    }
    if (aborted) {
      if (!cancelSent) {
        this.port.postMessage({ type: 'cancel' });
        cancelSent = true;
      }
    } else if (!finished) {
      this.port.postMessage({ type: 'end' });
    }

    await completion;
    this.signal?.removeEventListener('abort', onAbort);
    this.port.onmessage = null;
    return {
      header,
      headers,
      retainedBatches: retained,
      retainedBytes,
      droppedBatches,
      retentionTruncated: droppedBatches > 0,
      summary,
      error,
      cancelled,
      maxUnackedChunks: maxUnacked,
      chunksSent,
    };
  }
}
