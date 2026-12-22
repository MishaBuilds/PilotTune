/**
 * Committed PR-3 stick fixtures (fixtures/README.md policy): under 250 KB,
 * synthetic with seeded generators and matching sidecars, byte-reproducible,
 * and valid StickCaptureRecords whose metrics show the documented 60 Hz
 * degradation and 250 Hz mixed-capture behavior.
 */
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computePilotMetrics, validateStickCaptureRecord } from '../src/index.js';
import { readFixture, readFixtureMeta, fixturePath } from './helpers/fixtures.js';

const MAX_FIXTURE_BYTES = 250 * 1024;

const FIXTURES = [
  {
    relative: 'sticks/stick-gamepad-60hz-hover.json',
    nominalRateHz: 60,
  },
  {
    relative: 'sticks/stick-synthetic-250hz-mixed.json',
    nominalRateHz: 250,
  },
] as const;

describe('committed stick fixtures: policy and metadata', () => {
  it('each fixture stays under 250 KB with a synthetic Apache-2.0 sidecar', async () => {
    for (const { relative } of FIXTURES) {
      expect(statSync(fixturePath(relative)).size).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
      const meta = await readFixtureMeta(relative);
      expect(meta['provenance']).toBe('synthetic');
      expect(meta['license']).toBe('Apache-2.0');
      expect(meta['generator']).toBe('fixtures/generators/gen-sticks.mjs');
      expect(typeof meta['seed']).toBe('number');
      expect(meta['verify']).toBeDefined();
    }
  });

  it('each sidecar sha256 matches the actual fixture bytes', async () => {
    for (const { relative } of FIXTURES) {
      const text = await readFixture(relative);
      const meta = await readFixtureMeta(relative);
      expect(meta['sha256']).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    }
  });
});

describe('committed stick fixtures: validation and metrics', () => {
  it('the 60 Hz hover capture validates and shows the specified degradation', async () => {
    const record: unknown = JSON.parse(await readFixture('sticks/stick-gamepad-60hz-hover.json'));
    const result = validateStickCaptureRecord(record);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const metrics = computePilotMetrics({ mode: 'stick-first', stream: result.stream });
    // Low-rate Stick-First capture: tremor disabled, never claimed.
    expect(metrics.tremor.quality.status).toBe('disabled');
    expect(metrics.tremor.quality.reasons).toContain('LOW_EFFECTIVE_RX_RATE');
    // Hover-like low activity: the center band dominates CPR.
    expect(metrics.cpr.quality.status).toBe('ok');
    expect(metrics.cpr.valuePct).toBeGreaterThanOrEqual(0);
    expect(metrics.cpr.valuePct).toBeLessThan(35);
    // Throttle curve is pre-throttle-curve with a full histogram.
    expect(metrics.throttleCurve.phase).toBe('pre-throttle-curve');
    expect(metrics.throttleCurve.timeShare.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it('the 250 Hz mixed capture validates and yields ok active-phase metrics', async () => {
    const record: unknown = JSON.parse(await readFixture('sticks/stick-synthetic-250hz-mixed.json'));
    const result = validateStickCaptureRecord(record);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const metrics = computePilotMetrics({ mode: 'stick-first', stream: result.stream });
    expect(metrics.cpr.quality.status).toBe('ok');
    expect(metrics.cmv.quality.status).toBe('ok');
    expect(metrics.cmv.valueStickPerS).toBeGreaterThan(0.25);
    expect(metrics.mdi.quality.status).toBe('ok');
    expect(metrics.mdi.valuePct).toBeGreaterThan(0);
    expect(metrics.mdi.valuePct).toBeLessThan(100);
    // 250 Hz with 12 s of data: tremor is computable.
    expect(metrics.tremor.quality.status).toBe('ok');
    expect(metrics.tremor.valuePct).toBeGreaterThanOrEqual(0);
    expect(metrics.tremor.valuePct).toBeLessThan(50);
  });
});
