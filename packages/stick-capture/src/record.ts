/**
 * StickCaptureRecord validation and conversion (docs/03-DATA-CONTRACTS.md
 * §11 and §12 checklist). The record is a trust boundary: it is `unknown`
 * until every invariant holds, rejection is typed with no partial
 * conversion, and zero values survive validation (no falsy default fills).
 *
 * The record's declared timebase is authoritative metadata: validation checks
 * its finiteness (sampleRateHz finite > 0, effectiveRxRateHz finite or null)
 * but does not re-derive it; a mismatch between columns and declared rates is
 * the producer's bug, not silently repaired here.
 */
import type { IsoDateTime, RawStickStream, StickCaptureRecord, StreamTimebase } from './types.js';
import { assembleRawStickStream } from './capture.js';
import { pick } from './timebase.js';

export type StickRecordErrorCode =
  | 'NOT_AN_OBJECT'
  | 'MISSING_FIELD'
  | 'INVALID_SOURCE'
  | 'INVALID_METADATA'
  | 'INVALID_TIMEBASE'
  | 'LENGTH_MISMATCH'
  | 'NON_FINITE_VALUE'
  | 'NON_MONOTONIC_TIME';

export type StickRecordValidation =
  | { readonly ok: true; readonly stream: RawStickStream }
  | { readonly ok: false; readonly code: StickRecordErrorCode; readonly message: string };

function fail(code: StickRecordErrorCode, message: string): StickRecordValidation {
  return { ok: false, code, message };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const COLUMN_NAMES = ['timeS', 'roll', 'pitch', 'yaw', 'throttle'] as const;

/**
 * Validate a JSON-safe StickCaptureRecord and convert it to a RawStickStream:
 * all column lengths equal sampleCount, all values finite, timeS strictly
 * increasing, finite timebase rates. On any violation returns a typed error
 * and performs no partial conversion.
 */
export function validateStickCaptureRecord(record: unknown): StickRecordValidation {
  if (!isObject(record) || Array.isArray(record)) {
    return fail('NOT_AN_OBJECT', 'record must be a JSON object');
  }
  if (typeof record['id'] !== 'string') return fail('MISSING_FIELD', 'id must be a string');
  if (typeof record['capturedAt'] !== 'string') return fail('MISSING_FIELD', 'capturedAt must be a string');
  const source = record['source'];
  if (source !== 'gamepad' && source !== 'webhid') {
    return fail('INVALID_SOURCE', `source must be 'gamepad' or 'webhid', got ${String(source)}`);
  }
  const deviceLabel = record['deviceLabel'];
  if (!(deviceLabel === null || typeof deviceLabel === 'string')) {
    return fail('MISSING_FIELD', 'deviceLabel must be a string or null');
  }
  const timebaseValue = record['timebase'];
  if (!isObject(timebaseValue)) return fail('MISSING_FIELD', 'timebase must be an object');
  const sampleRateHz = timebaseValue['sampleRateHz'];
  if (typeof sampleRateHz !== 'number' || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    return fail('INVALID_TIMEBASE', 'timebase.sampleRateHz must be a finite number > 0');
  }
  const effectiveRxRateHz = timebaseValue['effectiveRxRateHz'];
  if (!(effectiveRxRateHz === null || (typeof effectiveRxRateHz === 'number' && Number.isFinite(effectiveRxRateHz)))) {
    return fail('INVALID_TIMEBASE', 'timebase.effectiveRxRateHz must be a finite number or null');
  }
  const timebase: StreamTimebase = { sampleRateHz, effectiveRxRateHz };
  const sampleCount = record['sampleCount'];
  if (typeof sampleCount !== 'number' || !Number.isInteger(sampleCount) || sampleCount < 0) {
    return fail('INVALID_METADATA', 'sampleCount must be a non-negative integer');
  }
  const durationS = record['durationS'];
  if (typeof durationS !== 'number' || !Number.isFinite(durationS) || durationS < 0) {
    return fail('INVALID_METADATA', 'durationS must be a finite number >= 0');
  }
  const columnsValue = record['columns'];
  if (!isObject(columnsValue)) return fail('MISSING_FIELD', 'columns must be an object');

  const columns: Record<string, number[]> = {};
  for (const name of COLUMN_NAMES) {
    const column = columnsValue[name];
    if (!Array.isArray(column)) return fail('MISSING_FIELD', `columns.${name} must be an array`);
    if (column.length !== sampleCount) {
      return fail('LENGTH_MISMATCH', `columns.${name} length ${column.length} !== sampleCount ${sampleCount}`);
    }
    for (let i = 0; i < column.length; i++) {
      const v = column[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        return fail('NON_FINITE_VALUE', `columns.${name}[${i}] must be a finite number`);
      }
    }
    columns[name] = column as number[];
  }

  const timeColumn = columns['timeS'] as number[];
  for (let i = 1; i < timeColumn.length; i++) {
    if (!(pick(timeColumn, i) > pick(timeColumn, i - 1))) {
      return fail('NON_MONOTONIC_TIME', `timeS must be strictly increasing; violated at index ${i}`);
    }
  }

  const stream = assembleRawStickStream(
    source,
    columns['timeS'] as number[],
    columns['roll'] as number[],
    columns['pitch'] as number[],
    columns['yaw'] as number[],
    columns['throttle'] as number[],
    timebase,
  );
  return { ok: true, stream };
}

export interface StickRecordMeta {
  readonly id: string;
  readonly capturedAt: IsoDateTime;
  readonly deviceLabel: string | null;
}

/**
 * Convert a RawStickStream back to a JSON-safe StickCaptureRecord so
 * Stick-First captures round-trip through PilotTuneProjectV1. Values are
 * copied verbatim; zeros stay zeros, and typed arrays never enter project
 * JSON. `durationS` is the timeline span (last - first timestamp).
 */
export function stickCaptureRecordFromStream(
  stream: RawStickStream,
  meta: StickRecordMeta,
): StickCaptureRecord {
  const timeS = Array.from(stream.timeS);
  const first = timeS.length > 0 ? pick(timeS, 0) : 0;
  const last = timeS.length > 0 ? pick(timeS, timeS.length - 1) : 0;
  return {
    id: meta.id,
    capturedAt: meta.capturedAt,
    source: stream.source,
    deviceLabel: meta.deviceLabel,
    timebase: stream.timebase,
    sampleCount: timeS.length,
    durationS: last - first,
    columns: {
      timeS,
      roll: Array.from(stream.roll),
      pitch: Array.from(stream.pitch),
      yaw: Array.from(stream.yaw),
      throttle: Array.from(stream.throttle),
    },
  };
}
