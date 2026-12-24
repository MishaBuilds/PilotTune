import { describe, expect, it } from 'vitest';
import {
  createParserWorkerHandler,
  ParserWorkerDriver,
  TextBlackboxParser,
} from '../src/index.js';
import type { ParserWorkerRequest, ParserWorkerResponse } from '../src/index.js';
import { createFakePortPair, toDriverPort, type FakePort } from './helpers/fake-port.js';
import { asChunks, batchesEqual, batchesOf, buildLog, collectEvents } from './helpers/log-text.js';

interface Wiring {
  readonly driver: ParserWorkerDriver;
  readonly mainPosts: Array<{ message: unknown; transfer: ArrayBuffer[] }>;
  readonly workerResponses: ParserWorkerResponse[];
}

/**
 * Wire a driver and a worker handler through a fake port pair. Records
 * main->worker posts (with transfer lists) and every worker response.
 */
function setup(
  maxRetainedBatches: number,
  signal?: AbortSignal,
  maxRetainedBatchBytes?: number,
): Wiring {
  const { main, worker } = createFakePortPair();
  const mainPosts: Array<{ message: unknown; transfer: ArrayBuffer[] }> = [];
  const workerResponses: ParserWorkerResponse[] = [];
  const driverPort = toDriverPort(main);
  const underlyingPost = driverPort.postMessage.bind(driverPort);
  driverPort.postMessage = (message, transfer): void => {
    mainPosts.push({ message, transfer: transfer ?? [] });
    underlyingPost(message, transfer);
  };
  const handler = createParserWorkerHandler((message, transfer) => {
    workerResponses.push(message);
    worker.postMessage(message, transfer);
  });
  const workerSide: FakePort = worker;
  workerSide.onmessage = (message: unknown): void => {
    handler.handleMessage(message as ParserWorkerRequest);
  };
  const driver = new ParserWorkerDriver(driverPort, {
    maxRetainedBatches,
    ...(signal === undefined ? {} : { signal }),
    ...(maxRetainedBatchBytes === undefined ? {} : { maxRetainedBatchBytes }),
  });
  return { driver, mainPosts, workerResponses };
}

describe('docs/03 §4.1 worker protocol: end-to-end through a fake port pair', () => {
  it('driver results match a direct parse; batches arrive as typed arrays', async () => {
    const text = buildLog(1500); // two batches
    const wiring = setup(100);
    const result = await wiring.driver.run(asChunks(text, 256));
    const direct = await collectEvents(new TextBlackboxParser().parse(asChunks(text, 65536)));
    expect(result.error).toBeNull();
    expect(result.cancelled).toBe(false);
    expect(result.header).not.toBeNull();
    expect(result.summary?.totalFrames).toBe(1500);
    expect(result.summary?.firstTimeUs).toBe(0);
    expect(result.summary?.lastTimeUs).toBe(1499 * 500);
    expect(batchesEqual([...result.retainedBatches], batchesOf(direct))).toBe(true);
    expect(result.retainedBatches[0]?.timeUs).toBeInstanceOf(Float64Array);
    expect(result.retainedBatches[0]?.columns['motor[3]']).toBeInstanceOf(Float64Array);
  }, 20_000);

  it('retained batches are bounded by the driver option; the rest are dropped', async () => {
    const wiring = setup(1);
    const result = await wiring.driver.run(asChunks(buildLog(1500), 512));
    expect(result.retainedBatches).toHaveLength(1);
    expect(result.retainedBatches[0]?.frameCount).toBe(1000);
    expect(result.droppedBatches).toBe(1);
    expect(result.retentionTruncated).toBe(true);
    // The full summary is still exact: nothing was lost, only not retained.
    expect(result.summary?.totalFrames).toBe(1500);
  });

  it('bounds retained decoded bytes independently of the batch count', async () => {
    const wiring = setup(100, undefined, 250_000);
    const result = await wiring.driver.run(asChunks(buildLog(2500), 512));
    expect(result.retainedBatches).toHaveLength(2);
    expect(result.retainedBytes).toBeLessThanOrEqual(250_000);
    expect(result.droppedBatches).toBe(1);
    expect(result.retentionTruncated).toBe(true);
    expect(result.summary?.totalFrames).toBe(2500);
  });

  it('collects multi-session headers keyed by session index', async () => {
    const first = buildLog(3, { craftName: 'PT-FIRST', buildDate: '2026-11-01T10:00:00Z' });
    const secondHeaders = [
      'H Product:Betaflight',
      'H Firmware revision:Betaflight 4.5.0',
      'H craft_name:PT-SECOND',
      'H build_date:2026-11-02T10:00:00Z',
      'H git_hash:pt4n5y0',
      'H Field names:time,rcCommand[0],rcCommand[1],rcCommand[2],rcCommand[3]',
    ];
    const second = [
      ...secondHeaders,
      'I 1000,0,0,0,1000',
      'I 1500,0,0,0,1000',
      '',
    ].join('\n');
    const text = `${first}\n${second}`;
    const wiring = setup(100);
    const result = await wiring.driver.run(asChunks(text, 32));
    expect(result.error).toBeNull();
    expect(result.headers.size).toBe(2);
    expect(result.headers.get(0)?.identity.craftName).toBe('PT-FIRST');
    expect(result.headers.get(1)?.identity.craftName).toBe('PT-SECOND');
    expect(result.headers.get(1)?.identity.buildDate).toBe('2026-11-02T10:00:00Z');
    expect(result.header?.identity.craftName).toBe('PT-FIRST');
    expect(result.summary?.sessions.map((session) => session.frameCount)).toEqual([3, 2]);
  });
});

describe('docs/03 §4.1 backpressure: at most two unacknowledged chunks', () => {
  it('never exceeds two unacked chunks across many small chunks', async () => {
    const wiring = setup(0);
    const result = await wiring.driver.run(asChunks(buildLog(50), 32));
    expect(result.maxUnackedChunks).toBeLessThanOrEqual(2);
    expect(result.chunksSent).toBeGreaterThan(2);
    const acks = wiring.workerResponses.filter(
      (response) => response.type === 'ack',
    );
    expect(acks.length).toBe(result.chunksSent);
    const sequences = acks.map((response) => (response.type === 'ack' ? response.sequence : -1));
    expect(new Set(sequences).size).toBe(result.chunksSent);
  });

  it('every chunk buffer is detached after transfer', async () => {
    const wiring = setup(0);
    await wiring.driver.run(asChunks(buildLog(50), 64));
    const chunkPosts = mainChunkPosts(wiring.mainPosts);
    expect(chunkPosts.length).toBeGreaterThan(0);
    for (const post of chunkPosts) {
      expect(post.transfer.length).toBe(1);
      expect(post.transfer[0]?.byteLength).toBe(0); // detached on the main side
    }
  });
});

describe('docs/04 §10.2 version-gate failure through the worker', () => {
  it('returns an error response and no header or batches', async () => {
    const wiring = setup(100);
    const result = await wiring.driver.run(asChunks(buildLog(20, { firmware: 'Betaflight 4.6.0' }), 128));
    expect(result.error).not.toBeNull();
    expect(result.error?.code).toBe('VERSION_UNSUPPORTED');
    expect(result.error?.rawVersion).toBe('4.6.0');
    expect(result.header).toBeNull();
    expect(result.retainedBatches).toEqual([]);
    expect(result.summary).toBeNull();
    const eventResponses = wiring.workerResponses.filter(
      (response) => response.type === 'event' && response.event.type === 'batch',
    );
    expect(eventResponses).toHaveLength(0);
  });
});

describe('docs/03 §4.1 cancel: abort releases work', () => {
  it('an aborted signal cancels the run without a summary', async () => {
    const controller = new AbortController();
    const wiring = setup(100, controller.signal);
    let chunksYielded = 0;
    async function* input(): AsyncIterable<Uint8Array> {
      for await (const chunk of asChunks(buildLog(200), 64)) {
        chunksYielded++;
        if (chunksYielded === 3) controller.abort();
        yield chunk;
      }
    }
    const result = await wiring.driver.run(input());
    expect(result.cancelled).toBe(true);
    expect(result.summary).toBeNull();
    expect(result.error).toBeNull();
  });

  it('the handler acks chunks that arrive after a cancel and posts no events', async () => {
    const responses: ParserWorkerResponse[] = [];
    const handler = createParserWorkerHandler((message) => {
      responses.push(message);
    });
    handler.handleMessage({ type: 'start', options: {} });
    handler.handleMessage({ type: 'chunk', sequence: 0, buffer: new ArrayBuffer(8) });
    handler.handleMessage({ type: 'cancel' });
    handler.handleMessage({ type: 'chunk', sequence: 1, buffer: new ArrayBuffer(8) });
    const events = responses.filter((response) => response.type === 'event');
    expect(events).toHaveLength(0);
    const ackFor1 = responses.find(
      (response) => response.type === 'ack' && response.sequence === 1,
    );
    expect(ackFor1).toBeDefined();
  });
});

function mainChunkPosts(posts: ReadonlyArray<{ message: unknown; transfer: ArrayBuffer[] }>) {
  return posts.filter(
    (post) =>
      typeof post.message === 'object' &&
      post.message !== null &&
      (post.message as { type?: string }).type === 'chunk',
  );
}
