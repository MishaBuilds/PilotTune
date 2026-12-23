/**
 * Demo payload sanity: the embedded binary starts as a Blackbox header, the
 * paired diff all carries the exact same identity, and the Stick-First demo
 * backup includes the motor-idle and RPM keys the audit needs.
 */
import { describe, expect, it } from 'vitest';
import { AutoDetectBlackboxParser, type ParseEvent } from '@pilottune/bb-parser';
import { computeDspReport } from '@pilottune/dsp-engine';
import { DEMO_RACE_BACKUP, DEMO_WHOOP_BACKUP, DEMO_WHOOP_STICK_JSON } from './demo-assets.js';
import { DEMO_RACE_SEGMENTS, DEMO_WHOOP_QUESTIONNAIRE, decodeBase64, demoRaceLogBytes } from './demo.js';
import { buildLogStreams } from '../lib/streams.js';

async function* chunksOf(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  for (let offset = 0; offset < bytes.length; offset += 4096) {
    yield bytes.slice(offset, offset + 4096);
  }
}

async function collectDemoEvents(): Promise<ParseEvent[]> {
  const events: ParseEvent[] = [];
  for await (const event of new AutoDetectBlackboxParser().parse(chunksOf(demoRaceLogBytes()))) {
    events.push(event);
  }
  return events;
}

describe('one-click demo assets', () => {
  it('decodes the embedded binary log and keeps a Blackbox header', () => {
    const bytes = demoRaceLogBytes();
    expect(bytes.length).toBeGreaterThan(1000);
    const head = new TextDecoder().decode(bytes.slice(0, 4096));
    expect(head).toContain('H Product:Blackbox flight data recorder');
    expect(head).toContain('H Field I name:');
    // Base64 decoder is byte-exact.
    expect(Array.from(decodeBase64('AAEC/w=='))).toEqual([0, 1, 2, 255]);
  });

  it('pairs the log identity with the diff all identity', () => {
    const head = new TextDecoder().decode(demoRaceLogBytes().slice(0, 4096));
    expect(head).toContain('H Craft name:PT-DEMO-RACE');
    expect(head).toContain('H build_date:2026-12-21T12:00:00Z');
    expect(head).toContain('H git_hash:a1b2c3d');
    expect(DEMO_RACE_BACKUP).toContain('set craft_name = PT-DEMO-RACE');
    expect(DEMO_RACE_BACKUP).toContain('# build_date 2026-12-21T12:00:00Z');
    expect(DEMO_RACE_BACKUP).toContain('# git_hash a1b2c3d');
  });

  it('labels the race demo as scripted confirmed data', () => {
    expect(DEMO_RACE_SEGMENTS.length).toBeGreaterThan(0);
    for (const segment of DEMO_RACE_SEGMENTS) {
      expect(segment.confirmedByPilot).toBe(true);
      expect(segment.suggestedByHeuristic).toBe(false);
      expect(segment.endS).toBeGreaterThan(segment.startS);
    }
  });

  it('builds a real 2 kHz FFT with the motor and frame peaks', async () => {
    const events = await collectDemoEvents();
    const headerEvent = events.find(
      (event): event is Extract<ParseEvent, { type: 'header' }> => event.type === 'header',
    );
    if (headerEvent === undefined) throw new Error('demo log has no header');
    const batches = events
      .filter((event): event is Extract<ParseEvent, { type: 'batch' }> => event.type === 'batch')
      .map((event) => event.batch);
    expect(batches.length).toBeGreaterThan(0);
    const streams = buildLogStreams(batches, headerEvent.header);
    expect(streams.gyro).not.toBeNull();
    const report = computeDspReport({
      group: 'all',
      gyro: streams.gyro,
      setpoint: streams.setpoint,
      throttle: streams.throttle,
      confirmedSegments: DEMO_RACE_SEGMENTS,
    });
    expect(report.fftFiltered).not.toBeNull();
    expect(report.fftFiltered?.quality.status).not.toBe('disabled');
    expect(report.fftFiltered?.sampleRateHz).toBe(2000);
    const rollPeaks = report.fftFiltered?.axes.roll?.peaks ?? [];
    expect(rollPeaks.length).toBeGreaterThan(0);
    expect(rollPeaks.some((peak) => Math.abs(peak.frequencyHz - 240) <= 10)).toBe(true);
    expect(rollPeaks.some((peak) => Math.abs(peak.frequencyHz - 350) <= 10)).toBe(true);
    expect(report.stepResponse?.quality.status).toBe('ok');
  });

  it('Stick-First demo carries dshot_idle_value, RPM keys, and a 60 Hz capture', () => {
    for (const key of [
      'dshot_idle_value',
      'rpm_filter_harmonics',
      'rpm_filter_q',
      'rpm_filter_lpf_hz',
      'rpm_filter_fade_range_hz',
      'dyn_idle_min_rpm',
      'thrust_linear',
      'vbat_sag_compensation',
      'yaw_spin_recovery',
    ]) {
      expect(DEMO_WHOOP_BACKUP).toContain(`set ${key} =`);
    }
    const record = JSON.parse(DEMO_WHOOP_STICK_JSON) as {
      timebase: { sampleRateHz: number; effectiveRxRateHz: number | null };
    };
    expect(record.timebase.sampleRateHz).toBe(60);
    expect(record.timebase.effectiveRxRateHz).toBe(60);
    expect(DEMO_WHOOP_QUESTIONNAIRE.answers[0]?.id).toBe('throttle-nonlinearity');
  });
});
