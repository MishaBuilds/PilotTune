import { describe, expect, it } from 'vitest';
import { TextBlackboxParser } from '../src/index.js';
import type { ParseEvent } from '../src/index.js';
import {
  asChunks,
  batchesOf,
  batchesEqual,
  buildLog,
  collectEvents,
  FIELD_NAMES,
  headerLines,
  simpleFrameLine,
} from './helpers/log-text.js';

function parseText(text: string, chunkSize = 65536): Promise<ParseEvent[]> {
  return collectEvents(new TextBlackboxParser().parse(asChunks(text, chunkSize)));
}

describe('docs/03 §4 parser invariants: event order', () => {
  it('header is first and summary is last; batches sit in between', async () => {
    const events = await parseText(buildLog(50));
    expect(events[0]?.type).toBe('header');
    expect(events[events.length - 1]?.type).toBe('summary');
    expect(events.slice(1, -1).every((event) => event.type === 'batch')).toBe(true);
  });

  it('columns[name].length === frameCount and timeUs.length === frameCount', async () => {
    const events = await parseText(buildLog(50));
    for (const batch of batchesOf(events)) {
      expect(batch.timeUs.length).toBe(batch.frameCount);
      for (const name of Object.keys(batch.columns)) {
        expect(batch.columns[name]?.length).toBe(batch.frameCount);
      }
    }
  });

  it('a rejected version emits a single terminal error and nothing else', async () => {
    const events = await parseText(buildLog(10, { firmware: 'Betaflight 4.4.11' }));
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('error');
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('VERSION_UNSUPPORTED');
      expect(events[0].error.rawVersion).toBe('4.4.11');
    }
  });

  it('a missing firmware revision header emits VERSION_HEADER_MISSING', async () => {
    const text = `${['H Product:Betaflight', `H Field names:${FIELD_NAMES.join(',')}`, simpleFrameLine(0)].join('\n')}\n`;
    const events = await parseText(text);
    expect(events).toHaveLength(1);
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('VERSION_HEADER_MISSING');
      expect(events[0].error.rawVersion).toBeNull();
    }
  });

  it('an unparseable firmware revision emits VERSION_UNPARSEABLE with the raw text', async () => {
    const events = await parseText(buildLog(2, { firmware: 'garbage' }));
    expect(events).toHaveLength(1);
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('VERSION_UNPARSEABLE');
      expect(events[0].error.rawVersion).toBe('garbage');
    }
  });

  it('a header block without Field names is MALFORMED_HEADER', async () => {
    const lines = headerLines();
    lines.splice(lines.length - 1, 1); // drop the Field names line
    lines.push(simpleFrameLine(0));
    const events = await parseText(lines.join('\n'));
    expect(events).toHaveLength(1);
    if (events[0]?.type === 'error') expect(events[0].error.code).toBe('MALFORMED_HEADER');
  });

  it("a Field names list not starting with 'time' is MALFORMED_HEADER", async () => {
    const events = await parseText(
      buildLog(2, { fieldNames: ['t0', 'rcCommand[0]'] }),
    );
    expect(events).toHaveLength(1);
    if (events[0]?.type === 'error') expect(events[0].error.code).toBe('MALFORMED_HEADER');
  });
});

describe('docs/03 §4 header event: raw retention', () => {
  it('keeps rawHeaders, fieldNames, identity, and rawVersion', async () => {
    const events = await parseText(buildLog(2));
    const first = events[0];
    expect(first?.type).toBe('header');
    if (first?.type !== 'header') return;
    expect(first.header.rawHeaders['Product']).toBe('Betaflight');
    expect(first.header.rawHeaders['craft_name']).toBe('PT-SYN-A');
    expect(first.header.rawVersion).toBe('Betaflight 4.5.0');
    expect(first.header.version.family).toBe('4.5');
    expect(first.header.version.raw).toBe('4.5.0');
    expect(first.header.identity.craftName).toBe('PT-SYN-A');
    expect(first.header.identity.buildDate).toBe('2026-11-01T10:00:00Z');
    expect(first.header.identity.gitHash).toBe('pt4n5y0');
    expect(first.header.firmwareName).toBe('Betaflight');
    expect(first.header.fieldNames).toEqual(FIELD_NAMES);
    expect(first.header.fieldNames[0]).toBe('time');
  });

  it('an empty identity header value stays null', async () => {
    const lines = headerLines();
    lines[2] = 'H craft_name:';
    lines.push(simpleFrameLine(0));
    const events = await parseText(lines.join('\n'));
    const first = events[0];
    if (first?.type === 'header') expect(first.header.identity.craftName).toBeNull();
    else expect(first?.type).toBe('header');
  });
});

describe('docs/04 §10.2 chunk-boundary invariance (including 1-byte chunks)', () => {
  it('identical summary and batches for whole, 7-byte, and 1-byte chunking', async () => {
    const text = buildLog(1200); // > 1000 frames: at least two batches
    const whole = await parseText(text);
    const seven = await parseText(text, 7);
    const single = await collectEvents(
      new TextBlackboxParser().parse(asChunks(text, 1)),
    );
    const summaryOf = (events: readonly ParseEvent[]): Record<string, unknown> => {
      const last = events[events.length - 1];
      if (last?.type !== 'summary') return { missing: true };
      return {
        totalFrames: last.summary.totalFrames,
        firstTimeUs: last.summary.firstTimeUs,
        lastTimeUs: last.summary.lastTimeUs,
        issues: last.summary.issues,
      };
    };
    expect(summaryOf(seven)).toEqual(summaryOf(whole));
    expect(summaryOf(single)).toEqual(summaryOf(whole));
    expect(batchesEqual(batchesOf(seven), batchesOf(whole))).toBe(true);
    expect(batchesEqual(batchesOf(single), batchesOf(whole))).toBe(true);
  }, 30_000);
});

describe('docs/03 §4 batching', () => {
  it('emits ~1000-frame batches with global startIndex', async () => {
    const events = await parseText(buildLog(2100));
    const batches = batchesOf(events);
    expect(batches.map((batch) => batch.frameCount)).toEqual([1000, 1000, 100]);
    expect(batches.map((batch) => batch.startIndex)).toEqual([0, 1000, 2000]);
  });

  it("columns carry every declared field except 'time' (exposed as timeUs)", async () => {
    const events = await parseText(buildLog(3));
    const batch = batchesOf(events)[0];
    expect(batch).toBeDefined();
    if (batch !== undefined) {
      expect(Object.keys(batch.columns).sort()).toEqual(FIELD_NAMES.slice(1).sort());
      expect(batch.timeUs[0]).toBe(0);
      expect(batch.timeUs[2]).toBe(1000);
      expect(batch.columns['rcCommand[3]']?.[1]).toBe(1350 + (1 % 13));
    }
  });
});

describe('ADR-006 multi-session logs', () => {
  it('a second header block emits a second header event; batches keep global startIndex', async () => {
    const text = [
      ...buildLog(5).split('\n').filter((line) => line !== ''),
      ...headerLines({ firmware: 'Betaflight 4.5.2', craftName: 'PT-SYN-A2' }),
      simpleFrameLine(100),
      simpleFrameLine(101),
    ].join('\n') + '\n';
    const events = await parseText(text);
    const headers = events.filter((event) => event.type === 'header');
    expect(headers).toHaveLength(2);
    const batches = batchesOf(events);
    expect(batches.map((batch) => batch.frameCount)).toEqual([5, 2]);
    expect(batches[1]?.startIndex).toBe(5);
    const last = events[events.length - 1];
    if (last?.type === 'summary') {
      expect(last.summary.totalFrames).toBe(7);
      expect(last.summary.sessions.map((session) => session.frameCount)).toEqual([5, 2]);
      expect(last.summary.sessions.map((session) => session.startIndex)).toEqual([0, 5]);
    }
  });

  it('a second session with a different firmware family is a terminal VERSION_UNSUPPORTED error', async () => {
    const text = [
      ...buildLog(3).split('\n').filter((line) => line !== ''),
      ...headerLines({ firmware: 'Betaflight 2026.12.0' }),
      simpleFrameLine(100),
    ].join('\n') + '\n';
    const events = await parseText(text);
    // First session header is already emitted; the error is terminal.
    expect(events[0]?.type).toBe('header');
    expect(events[events.length - 1]?.type).toBe('error');
    const last = events[events.length - 1];
    if (last?.type === 'error') {
      expect(last.error.code).toBe('VERSION_UNSUPPORTED');
      expect(last.error.rawVersion).toBe('2026.12.0');
    }
  });
});

describe('ADR-006 truncation and tolerated lines', () => {
  it('a truncated tail keeps prior frames and warns with DROPPED_FRAME', async () => {
    const full = buildLog(10);
    const cut = full.slice(0, full.length - 6); // cut mid last frame line
    const events = await parseText(cut);
    const last = events[events.length - 1];
    expect(last?.type).toBe('summary');
    if (last?.type === 'summary') {
      expect(last.summary.totalFrames).toBe(9);
      expect(last.summary.lastTimeUs).toBe(8 * 500);
      expect(last.summary.issues.some((issue) => issue.code === 'DROPPED_FRAME')).toBe(true);
    }
  });

  it('a cut inside the first header block before any version is MALFORMED_HEADER', async () => {
    const cut = 'H Product:Betaflight\nH craft_name:PT-SYN-A';
    const events = await parseText(cut);
    expect(events).toHaveLength(1);
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('MALFORMED_HEADER');
    } else {
      expect(events[0]?.type).toBe('error');
    }
  });

  it("G frames are skipped with a warning; P/E/S lines are tolerated without one", async () => {
    const lines = headerLines();
    lines.push(simpleFrameLine(0));
    lines.push('G 512,40.7128,-74.0060,3500');
    lines.push('P 1200');
    lines.push('E 32');
    lines.push('S 1500');
    lines.push(simpleFrameLine(1));
    const events = await parseText(`${lines.join('\n')}\n`);
    const last = events[events.length - 1];
    if (last?.type !== 'summary') throw new Error('expected summary');
    expect(last.summary.totalFrames).toBe(2);
    expect(last.summary.issues).toHaveLength(1);
    expect(last.summary.issues[0]?.code).toBe('MALFORMED_FRAME');
    expect(last.summary.issues[0]?.message).toContain("'G'");
  });

  it('unknown line types are skipped with a warning', async () => {
    const lines = headerLines();
    lines.push(simpleFrameLine(0));
    lines.push('X weird line');
    lines.push(simpleFrameLine(1));
    const events = await parseText(`${lines.join('\n')}\n`);
    const last = events[events.length - 1];
    if (last?.type !== 'summary') throw new Error('expected summary');
    expect(last.summary.totalFrames).toBe(2);
    expect(last.summary.issues.some((issue) => issue.code === 'MALFORMED_FRAME')).toBe(true);
  });
});

describe('docs/03 §4 frame validation', () => {
  it('a wrong-arity I frame is skipped with MALFORMED_FRAME', async () => {
    const lines = headerLines();
    lines.push(simpleFrameLine(0));
    lines.push('I 500,1,2'); // 3 of 15 values
    lines.push(simpleFrameLine(1));
    const events = await parseText(`${lines.join('\n')}\n`);
    const last = events[events.length - 1];
    if (last?.type !== 'summary') throw new Error('expected summary');
    expect(last.summary.totalFrames).toBe(2);
    const issue = last.summary.issues[0];
    expect(issue?.code).toBe('MALFORMED_FRAME');
    expect(issue?.frameIndex).toBe(1);
  });

  it('a non-numeric I frame value is skipped with MALFORMED_FRAME', async () => {
    const lines = headerLines();
    lines.push(simpleFrameLine(0));
    lines.push(`I 500,${Array.from({ length: 14 }, (_, i) => (i === 3 ? 'abc' : String(i))).join(',')}`);
    lines.push(simpleFrameLine(1));
    const events = await parseText(`${lines.join('\n')}\n`);
    const last = events[events.length - 1];
    if (last?.type !== 'summary') throw new Error('expected summary');
    expect(last.summary.totalFrames).toBe(2);
    expect(last.summary.issues[0]?.code).toBe('MALFORMED_FRAME');
  });
});

describe('PR-24b text parser resource limits', () => {
  it('rejects a header line larger than MAX_HEADER_LINE_BYTES', async () => {
    const lines = headerLines();
    lines.push(`H huge:${'x'.repeat(5000)}`);
    const events = await parseText(`${lines.join('\n')}\nI 0,0,0,0,1350,0,0,0,0,0,0,1000,1100,1200,1300\n`);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('error');
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('MALFORMED_HEADER');
      expect(events[0].error.message).toContain('exceeds 4096 bytes');
    }
  });

  it('rejects a header block with more than MAX_HEADER_LINES lines', async () => {
    const lines = headerLines();
    for (let i = 0; i < 520; i++) lines.push(`H extra_${i}:value`);
    const events = await parseText(`${lines.join('\n')}\nI 0,0,0,0,1350,0,0,0,0,0,0,1000,1100,1200,1300\n`);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('error');
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('MALFORMED_HEADER');
      expect(events[0].error.message).toContain('exceeds 512 lines');
    }
  });

  it('bounds pending line memory and rejects a file without newlines', async () => {
    const chunks: Uint8Array[] = [];
    const piece = new TextEncoder().encode('A'.repeat(16 * 1024));
    for (let i = 0; i < 8; i++) chunks.push(piece);
    const events: ParseEvent[] = [];
    for await (const event of new TextBlackboxParser().parse(
      (async function* () {
        for (const chunk of chunks) yield chunk;
      })(),
    )) {
      events.push(event);
    }
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('error');
    if (events[0]?.type === 'error') {
      expect(events[0].error.code).toBe('MALFORMED_HEADER');
      expect(events[0].error.message).toContain('without a newline');
    }
  });
});

describe('docs/03 §4 ParseOptions.signal: abort stops the parse', () => {
  it('an aborted signal ends the parse with a summary of frames so far', async () => {
    const controller = new AbortController();
    const full = buildLog(4);
    const lines = full.split('\n');
    const splitAt = lines.findIndex((line) => line.startsWith('I 1000'));
    const firstHalf = `${lines.slice(0, splitAt).join('\n')}\n`;
    const secondHalf = `${[...headerLines(), ...lines.slice(splitAt)].join('\n')}\n`;
    const events: ParseEvent[] = [];
    const parser = new TextBlackboxParser();
    for await (const event of parser.parse(abortAfterChunk(asChunks(firstHalf, 64), asChunks(secondHalf, 64), () => controller.abort()), { signal: controller.signal })) {
      events.push(event);
    }
    expect(events[0]?.type).toBe('header');
    const last = events[events.length - 1];
    expect(last?.type).toBe('summary');
    if (last?.type === 'summary') expect(last.summary.totalFrames).toBe(2);
  });
});

/** Yield chunks from `first`, call `onDone`, then yield chunks from `second`. */
async function* abortAfterChunk(
  first: AsyncIterable<Uint8Array>,
  second: AsyncIterable<Uint8Array>,
  onDone: () => void,
): AsyncIterable<Uint8Array> {
  for await (const chunk of first) yield chunk;
  onDone();
  for await (const chunk of second) yield chunk;
}
