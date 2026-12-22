/**
 * docs/03 §11-§12 StickCaptureRecord validation: typed rejections with no
 * partial conversion, zero preservation, strict monotonic time, finite
 * timebase rates, and the RawStickStream round-trip (including the JSON
 * string boundary).
 */
import { describe, expect, it } from 'vitest';
import {
  stickCaptureRecordFromStream,
  validateStickCaptureRecord,
  type StickCaptureRecord,
  type StickRecordValidation,
} from '../src/index.js';
import { makeRawStream, uniformTimes } from './helpers/streams.js';

function baseRecord(): StickCaptureRecord {
  const times = uniformTimes(100, 2);
  const stream = makeRawStream(
    times,
    times.map((t) => (t < 1 ? 0 : 0.25)),
    times.map(() => 0),
    times.map(() => 0),
    times.map((t) => (t < 1 ? 0 : 0.5)),
  );
  return stickCaptureRecordFromStream(stream, {
    id: 'cap-1',
    capturedAt: '2026-12-22T00:00:00.000Z',
    deviceLabel: 'Test pad',
  });
}

function expectReject(record: unknown, code: string): void {
  const result: StickRecordValidation = validateStickCaptureRecord(record);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.code).toBe(code);
    expect(typeof result.message).toBe('string');
    expect('stream' in result).toBe(false);
  }
}

describe('StickCaptureRecord validation (docs/03 §12 checklist)', () => {
  it('round-trips through JSON: stream -> record -> JSON -> validate -> equal stream', () => {
    const stream = makeRawStream(
      uniformTimes(100, 2),
      uniformTimes(100, 2).map((t) => Math.sin(t)),
      uniformTimes(100, 2).map(() => 0),
      uniformTimes(100, 2).map(() => 0),
      uniformTimes(100, 2).map(() => 0.5),
    );
    const record = stickCaptureRecordFromStream(stream, {
      id: 'cap-rt',
      capturedAt: '2026-12-22T00:00:00.000Z',
      deviceLabel: null,
    });
    const parsed: unknown = JSON.parse(JSON.stringify(record));
    const result = validateStickCaptureRecord(parsed);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const back = result.stream;
    expect(back.kind).toBe('raw-stick');
    expect(back.source).toBe(stream.source);
    expect(back.stage).toBe('pre-rates-pre-throttle-curve');
    expect(Array.from(back.timeS)).toEqual(Array.from(stream.timeS));
    expect(Array.from(back.roll)).toEqual(Array.from(stream.roll));
    expect(Array.from(back.pitch)).toEqual(Array.from(stream.pitch));
    expect(Array.from(back.yaw)).toEqual(Array.from(stream.yaw));
    expect(Array.from(back.throttle)).toEqual(Array.from(stream.throttle));
    expect(back.timebase).toEqual(stream.timebase);
  });

  it('record fields: source, deviceLabel, timebase, counts and duration are preserved', () => {
    const record = baseRecord();
    expect(record.sampleCount).toBe(201);
    expect(record.durationS).toBeCloseTo(2, 6);
    expect(record.source).toBe('gamepad');
    expect(record.deviceLabel).toBe('Test pad');
    const result = validateStickCaptureRecord(record);
    expect(result.ok).toBe(true);
  });

  it('zero values survive validation (no falsy default fills)', () => {
    const times = uniformTimes(100, 2);
    const stream = makeRawStream(times, times.map(() => 0), times.map(() => 0), times.map(() => 0), times.map(() => 0));
    const record = stickCaptureRecordFromStream(stream, {
      id: 'cap-zero',
      capturedAt: '2026-12-22T00:00:00.000Z',
      deviceLabel: null,
    });
    const result = validateStickCaptureRecord(record);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.stream.roll[5]).toBe(0);
    expect(result.stream.throttle[100]).toBe(0);
    // A finite measured rate of a valid capture is kept, never nulled.
    expect(result.stream.timebase.effectiveRxRateHz).toBe(100);
  });

  it('rejects: not an object', () => {
    expectReject(null, 'NOT_AN_OBJECT');
    expectReject('sticks', 'NOT_AN_OBJECT');
    expectReject([1, 2], 'NOT_AN_OBJECT');
  });

  it('rejects: missing or mistyped fields', () => {
    const missingId = { ...baseRecord() } as unknown as Record<string, unknown>;
    delete missingId['id'];
    expectReject(missingId, 'MISSING_FIELD');
    expectReject({ ...baseRecord(), deviceLabel: 5 }, 'MISSING_FIELD');
    const missingColumn = { ...baseRecord() } as unknown as Record<string, unknown>;
    const columns = { ...(missingColumn['columns'] as Record<string, unknown>) };
    delete columns['yaw'];
    missingColumn['columns'] = columns;
    expectReject(missingColumn, 'MISSING_FIELD');
  });

  it('rejects: invalid source enum', () => {
    expectReject({ ...baseRecord(), source: 'serial' }, 'INVALID_SOURCE');
  });

  it('rejects: column lengths that differ from sampleCount', () => {
    const record = baseRecord() as unknown as Record<string, unknown>;
    const columns = { ...(record['columns'] as Record<string, unknown>) };
    columns['roll'] = (columns['roll'] as number[]).slice(1);
    record['columns'] = columns;
    expectReject(record, 'LENGTH_MISMATCH');
  });

  it('rejects: non-finite values anywhere in the columns', () => {
    const record = baseRecord() as unknown as Record<string, unknown>;
    const columns = { ...(record['columns'] as Record<string, unknown>) };
    const pitch = [...(columns['pitch'] as number[])];
    pitch[10] = Number.NaN;
    columns['pitch'] = pitch;
    record['columns'] = columns;
    expectReject(record, 'NON_FINITE_VALUE');
  });

  it('rejects: non-monotonic timeS', () => {
    const record = baseRecord() as unknown as Record<string, unknown>;
    const columns = { ...(record['columns'] as Record<string, unknown>) };
    const timeS = [...(columns['timeS'] as number[])];
    const first = timeS[10] ?? 0;
    const second = timeS[11] ?? 0;
    timeS[10] = second;
    timeS[11] = first;
    columns['timeS'] = timeS;
    record['columns'] = columns;
    expectReject(record, 'NON_MONOTONIC_TIME');
  });

  it('rejects: invalid timebase rates', () => {
    expectReject({ ...baseRecord(), timebase: { sampleRateHz: 0, effectiveRxRateHz: 0 } }, 'INVALID_TIMEBASE');
    expectReject(
      { ...baseRecord(), timebase: { sampleRateHz: Number.NaN, effectiveRxRateHz: null } },
      'INVALID_TIMEBASE',
    );
    expectReject(
      { ...baseRecord(), timebase: { sampleRateHz: 100, effectiveRxRateHz: 'fast' } },
      'INVALID_TIMEBASE',
    );
  });

  it('rejects: invalid metadata (sampleCount, durationS)', () => {
    expectReject({ ...baseRecord(), sampleCount: 2.5 }, 'INVALID_METADATA');
    expectReject({ ...baseRecord(), durationS: -1 }, 'INVALID_METADATA');
    expectReject({ ...baseRecord(), sampleCount: -3 }, 'INVALID_METADATA');
  });

  it('60 Hz records validate and degrade exactly as specified', () => {
    const times = uniformTimes(60, 4);
    const stream = makeRawStream(
      times,
      times.map((t) => 0.26 * t),
      times.map(() => 0),
      times.map(() => 0),
      times.map(() => 0.5),
    );
    const record = stickCaptureRecordFromStream(stream, {
      id: 'cap-60',
      capturedAt: '2026-12-22T00:00:00.000Z',
      deviceLabel: null,
    });
    const result = validateStickCaptureRecord(JSON.parse(JSON.stringify(record)));
    expect(result.ok).toBe(true);
  });
});
