/**
 * docs/04 §11 / docs/06 §8 large-log performance test: a deterministic
 * ~100 MB text stream is generated into the OS temp directory (never
 * committed), fed in 1 MiB slices through the Worker protocol over a fake
 * port pair, and checked for backpressure, detached transfers, exact frame
 * count, bounded retention, and a generous completion budget.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createParserWorkerHandler,
  ParserWorkerDriver,
  TextBlackboxParser,
} from '../src/index.js';
import type { ParserWorkerRequest } from '../src/index.js';
import { createFakePortPair, toDriverPort, type FakePort } from './helpers/fake-port.js';
import { readFixture } from './helpers/fixtures.js';
import { collectEvents, headerLines } from './helpers/log-text.js';

const TARGET_BYTES = 100 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;
const TIME_BUDGET_MS = 60_000;

function largeFrameLine(index: number): string {
  const t = index * 500;
  const a = index % 1000;
  return `I ${t},${a},${(a * 7) % 997},${(a * 11) % 991},${1350 + (a % 50)},${(a * 3) % 887},${(a * 5) % 883},${(a * 13) % 877},${(a * 17) % 859},${(a * 19) % 853},${(a * 23) % 839},${1000 + (a % 37)},${1050 + (a % 31)},${1100 + (a % 29)},${1150 + (a % 23)}`;
}

interface GeneratedLog {
  readonly path: string;
  readonly frameCount: number;
  readonly dir: string;
}

async function generateLargeLog(): Promise<GeneratedLog> {
  const dir = mkdtempSync(join(tmpdir(), 'pilottune-bb-parser-perf-'));
  const path = join(dir, 'large-2026.12.bbl');
  const stream = createWriteStream(path);
  const header = `${headerLines({ firmware: 'Betaflight 2026.12.0' }).join('\n')}\n`;
  stream.write(header);
  let bytes = Buffer.byteLength(header, 'utf8');
  let frameCount = 0;
  while (bytes < TARGET_BYTES) {
    const block: string[] = [];
    for (let i = 0; i < 2000; i++) {
      block.push(largeFrameLine(frameCount));
      frameCount++;
    }
    const text = `${block.join('\n')}\n`;
    bytes += Buffer.byteLength(text, 'utf8');
    if (!stream.write(text)) {
      await new Promise<void>((resolve) => {
        stream.once('drain', resolve);
      });
    }
  }
  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.on('error', reject);
  });
  return { path, frameCount, dir };
}

describe('docs/04 §11 100 MB streaming performance method', () => {
  it(
    'streams 100 MB through the worker protocol with backpressure and bounded retention',
    async () => {
      const generated = await generateLargeLog();
      try {
        expect(statSync(generated.path).size).toBeGreaterThanOrEqual(TARGET_BYTES);

        const { main, worker } = createFakePortPair();
        const chunkTransfers: ArrayBuffer[] = [];
        const driverPort = toDriverPort(main);
        const underlyingPost = driverPort.postMessage.bind(driverPort);
        driverPort.postMessage = (message: ParserWorkerRequest, transfer?: ArrayBuffer[]): void => {
          if (message.type === 'chunk' && transfer !== undefined) {
            chunkTransfers.push(...transfer);
          }
          underlyingPost(message, transfer);
        };
        const handler = createParserWorkerHandler((message, transfer) => {
          worker.postMessage(message, transfer);
        });
        const workerSide: FakePort = worker;
        workerSide.onmessage = (message: unknown): void => {
          handler.handleMessage(message as ParserWorkerRequest);
        };

        const driver = new ParserWorkerDriver(driverPort, {
          maxRetainedBatches: 2,
          maxRetainedBatchBytes: 1024 * 1024,
        });
        const startedAt = Date.now();
        const result = await driver.run(readOneMibChunks(generated.path));
        const elapsedMs = Date.now() - startedAt;

        // Parsed frame count matches the synthetic source exactly.
        expect(result.error).toBeNull();
        expect(result.summary?.totalFrames).toBe(generated.frameCount);
        expect(result.summary?.firstTimeUs).toBe(0);
        expect(result.summary?.lastTimeUs).toBe((generated.frameCount - 1) * 500);
        // Backpressure held.
        expect(result.maxUnackedChunks).toBeLessThanOrEqual(2);
        expect(result.chunksSent).toBeGreaterThanOrEqual(Math.floor(TARGET_BYTES / CHUNK_BYTES));
        // Main-thread buffers were detached by the transfers.
        expect(chunkTransfers.length).toBeGreaterThan(0);
        for (const buffer of chunkTransfers) {
          expect(buffer.byteLength).toBe(0);
        }
        // Retained batches stay bounded; no array proportional to all samples.
        expect(result.retainedBatches.length).toBeLessThanOrEqual(2);
        expect(result.retainedBytes).toBeLessThanOrEqual(1024 * 1024);
        expect(result.retentionTruncated).toBe(true);
        expect(result.droppedBatches).toBeGreaterThan(0);
        // Generous budget, no micro-benchmark.
        expect(elapsedMs).toBeLessThan(TIME_BUDGET_MS);
      } finally {
        rmSync(generated.dir, { recursive: true, force: true });
      }
    },
    180_000,
  );

  it('a small fixture parses identically through 1-byte and odd chunk boundaries', async () => {
    const text = await readFixture('blackbox/bf-4.5-synthetic-basic.bbl');
    const encoder = new TextEncoder();
    const bytes = encoder.encode(text);
    for (const size of [1, 3, 517]) {
      const events = await collectEvents(
        new TextBlackboxParser().parse(sliceChunks(bytes, size)),
      );
      const summary = events[events.length - 1];
      if (summary?.type !== 'summary') throw new Error('expected summary');
      expect(summary.summary.totalFrames).toBe(3000);
      expect(summary.summary.issues).toHaveLength(1); // the embedded G frame
    }
  }, 60_000);
});

async function* readOneMibChunks(path: string): AsyncIterable<Uint8Array> {
  for await (const buffer of createReadStream(path, { highWaterMark: CHUNK_BYTES })) {
    yield buffer;
  }
}

async function* sliceChunks(bytes: Uint8Array, size: number): AsyncIterable<Uint8Array> {
  for (let i = 0; i < bytes.length; i += size) {
    yield bytes.slice(i, Math.min(i + size, bytes.length));
  }
}
