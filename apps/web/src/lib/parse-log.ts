/**
 * Main-thread parser Worker glue (docs/02 section 5.2).
 *
 * The real Worker is created from Vite's `new URL(..., import.meta.url)`
 * pattern; `ParserWorkerDriver` from `@pilottune/bb-parser` enforces the
 * <= 2 unacknowledged chunk limit. Chunks are 1 MiB `file.slice()` reads
 * posted with transfer lists. This module is browser-only; worker protocol
 * logic itself is tested in `@pilottune/bb-parser`.
 */
import {
  DEFAULT_MAX_RETAINED_BATCH_BYTES,
  ParserWorkerDriver,
  type BlackboxFrameBatch,
  type BlackboxLogHeader,
  type BlackboxParseDiagnostic,
  type ParseSummary,
  type ParserWorkerPort,
  type ParserWorkerResponse,
} from '@pilottune/bb-parser';

export const LOG_CHUNK_BYTES = 1024 * 1024;
/** Explicit safe retention cap: decoded data can be several times the raw log. */
export const MAX_RETAINED_LOG_BATCHES = 512;
export const MAX_RETAINED_LOG_BATCH_BYTES = DEFAULT_MAX_RETAINED_BATCH_BYTES;
export const LOG_RETENTION_LIMITS = {
  maxRetainedBatches: MAX_RETAINED_LOG_BATCHES,
  maxRetainedBatchBytes: MAX_RETAINED_LOG_BATCH_BYTES,
} as const;

export interface ParseLogCallbacks {
  /** Called with the count of frames received so far (bounded progress). */
  onFramesSeen?: (frames: number) => void;
}

export interface ParseLogResult {
  readonly header: BlackboxLogHeader | null;
  /** All session headers, keyed by `session.index`. */
  readonly headers: ReadonlyMap<number, BlackboxLogHeader>;
  readonly batches: readonly BlackboxFrameBatch[];
  /** True when the retention cap dropped batches; the UI must degrade explicitly. */
  readonly batchesTruncated: boolean;
  readonly droppedBatches: number;
  readonly summary: ParseSummary | null;
  readonly error: BlackboxParseDiagnostic | null;
  readonly cancelled: boolean;
  readonly maxUnackedChunks: number;
  readonly chunksSent: number;
}

async function* fileChunks(
  file: Blob,
  chunkBytes: number,
  isAborted: () => boolean,
): AsyncGenerator<Uint8Array> {
  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    if (isAborted()) return;
    const end = Math.min(offset + chunkBytes, file.size);
    const buffer = await file.slice(offset, end).arrayBuffer();
    yield new Uint8Array(buffer);
  }
}

/**
 * Stream `file` through the parser Worker and resolve with every decoded
 * batch (the app needs the full column data to build streams). The worker
 * is terminated after one run; `signal` aborts and terminates early.
 */
export async function parseLogFile(
  file: Blob,
  createWorker: () => Worker,
  options: { signal?: AbortSignal } & ParseLogCallbacks = {},
): Promise<ParseLogResult> {
  const worker: Worker = createWorker();
  const tee: ParserWorkerPort = {
    postMessage: (message, transfer) => {
      if (transfer === undefined) worker.postMessage(message);
      else worker.postMessage(message, transfer);
    },
    onmessage: null,
  };
  let framesSeen = 0;
  worker.onmessage = (event: MessageEvent): void => {
    const message = event.data as ParserWorkerResponse;
    if (message.type === 'event' && message.event.type === 'batch') {
      framesSeen += message.event.batch.frameCount;
      options.onFramesSeen?.(framesSeen);
    }
    tee.onmessage?.(message);
  };
  // Retain decoded batches only within explicit count and byte ceilings.
  // Past the limit analysis degrades with a visible notice instead of OOM.
  const driverOptions: {
    maxRetainedBatches: number;
    maxRetainedBatchBytes: number;
    signal?: AbortSignal;
  } = {
    maxRetainedBatches: LOG_RETENTION_LIMITS.maxRetainedBatches,
    maxRetainedBatchBytes: LOG_RETENTION_LIMITS.maxRetainedBatchBytes,
  };
  if (options.signal !== undefined) driverOptions.signal = options.signal;
  const driver = new ParserWorkerDriver(tee, driverOptions);
  try {
    const signal = options.signal ?? null;
    const result = await driver.run(
      fileChunks(file, LOG_CHUNK_BYTES, () => signal?.aborted === true),
    );
    return {
      header: result.header,
      headers: result.headers,
      batches: result.retainedBatches,
      batchesTruncated: result.retentionTruncated,
      droppedBatches: result.droppedBatches,
      summary: result.summary,
      error: result.error,
      cancelled: result.cancelled,
      maxUnackedChunks: result.maxUnackedChunks,
      chunksSent: result.chunksSent,
    };
  } finally {
    worker.terminate();
  }
}
