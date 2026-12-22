/**
 * Builders for inline synthetic logs in the ADR-006 text format, plus stream
 * helpers shared by parser and worker tests.
 */
import type { BlackboxFrameBatch, ParseEvent } from '../../src/index.js';

export const FIELD_NAMES = [
  'time',
  'rcCommand[0]',
  'rcCommand[1]',
  'rcCommand[2]',
  'rcCommand[3]',
  'setpoint[0]',
  'setpoint[1]',
  'setpoint[2]',
  'gyroADC[0]',
  'gyroADC[1]',
  'gyroADC[2]',
  'motor[0]',
  'motor[1]',
  'motor[2]',
  'motor[3]',
];

export interface LogHeaderOpts {
  readonly firmware?: string;
  readonly craftName?: string | null;
  readonly buildDate?: string;
  readonly gitHash?: string;
  readonly fieldNames?: readonly string[];
}

export function headerLines(opts: LogHeaderOpts = {}): string[] {
  const firmware = opts.firmware ?? 'Betaflight 4.5.0';
  const fieldNames = (opts.fieldNames ?? FIELD_NAMES).join(',');
  const lines = [
    'H Product:Betaflight',
    `H Firmware revision:${firmware}`,
  ];
  if (opts.craftName !== null) {
    lines.push(`H craft_name:${opts.craftName ?? 'PT-SYN-A'}`);
  }
  lines.push(`H build_date:${opts.buildDate ?? '2026-11-01T10:00:00Z'}`);
  lines.push(`H git_hash:${opts.gitHash ?? 'pt4n5y0'}`);
  lines.push(`H Field names:${fieldNames}`);
  return lines;
}

/** Deterministic intra frame: 15 values (time first) in Field names order. */
export function simpleFrameLine(index: number): string {
  const t = index * 500;
  return `I ${t},${index % 7},${(index * 3) % 11},${index % 5},${1350 + (index % 13)},${index % 9},${index % 4},${index % 6},${index % 17},${index % 19},${index % 23},${1000 + (index % 40)},${1100 + (index % 30)},${1200 + (index % 20)},${1300 + (index % 10)}`;
}

export function buildLog(frameCount: number, opts: LogHeaderOpts = {}): string {
  const lines = headerLines(opts);
  for (let i = 0; i < frameCount; i++) lines.push(simpleFrameLine(i));
  return `${lines.join('\n')}\n`;
}

/** Split a text into fixed-size byte chunks (chunk-boundary invariance tests). */
export async function* asChunks(
  text: string,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    yield bytes.slice(i, end);
  }
}

export async function collectEvents(
  events: AsyncIterable<ParseEvent>,
): Promise<ParseEvent[]> {
  const out: ParseEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

export function batchesOf(events: readonly ParseEvent[]): BlackboxFrameBatch[] {
  return events
    .filter((event) => event.type === 'batch')
    .map((event) => (event.type === 'batch' ? event.batch : null))
    .filter((batch): batch is BlackboxFrameBatch => batch !== null);
}

function columnsEqual(
  a: Readonly<Record<string, Float64Array>>,
  b: Readonly<Record<string, Float64Array>>,
): boolean {
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!bKeys.includes(key)) return false;
    const ca = a[key];
    const cb = b[key];
    if (ca === undefined || cb === undefined || ca.length !== cb.length) return false;
    for (let i = 0; i < ca.length; i++) {
      if (ca[i] !== cb[i]) return false;
    }
  }
  return true;
}

/** Deep equality of the columnar batch content (start, count, time, columns). */
export function batchesEqual(
  a: readonly BlackboxFrameBatch[],
  b: readonly BlackboxFrameBatch[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i];
    const bb = b[i];
    if (ba === undefined || bb === undefined) return false;
    if (ba.startIndex !== bb.startIndex || ba.frameCount !== bb.frameCount) return false;
    if (ba.timeUs.length !== bb.timeUs.length) return false;
    for (let t = 0; t < ba.timeUs.length; t++) {
      if (ba.timeUs[t] !== bb.timeUs[t]) return false;
    }
    if (!columnsEqual(ba.columns, bb.columns)) return false;
  }
  return true;
}
