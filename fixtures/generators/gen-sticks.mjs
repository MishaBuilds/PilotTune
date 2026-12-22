/**
 * Deterministic generator for PR-3 stick-capture fixtures
 * (fixtures/sticks/*.json + .meta.json sidecars).
 *
 * All data is synthetic, seeded, and Apache-2.0; no real pilot data.
 * Hover fixture: 60 Hz low-activity capture (Stick-First degradation case).
 * Mixed fixture: 250 Hz hover + active mid-range motion + edge hold + an 8 Hz
 * tremor component during the active phase.
 *
 * Regenerate:  node fixtures/generators/gen-sticks.mjs
 * Verify:      node fixtures/generators/gen-sticks.mjs --check
 *
 * shortcut: nominal rate labels (60/250) are metadata only; measured in-app
 * rates are authoritative, upgrade note tracked as [VERIFY] V-5.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, sha256Hex, writeFixture } from './synthetic-lib.mjs';

function r5(x) {
  return Math.round(x * 1e5) / 1e5;
}

function record(id, source, nominalRateHz, timeS, roll, pitch, yaw, throttle) {
  const sampleCount = timeS.length;
  const first = timeS[0];
  const last = timeS[sampleCount - 1];
  return {
    id,
    capturedAt: '2026-12-22T00:00:00.000Z',
    source,
    deviceLabel: null,
    timebase: { sampleRateHz: nominalRateHz, effectiveRxRateHz: nominalRateHz },
    sampleCount,
    durationS: r5(last - first),
    columns: { timeS, roll, pitch, yaw, throttle },
  };
}

function hover60() {
  const fs = 60;
  const n = 600;
  const rnd = mulberry32(20261201);
  const timeS = [];
  const roll = [];
  const pitch = [];
  const yaw = [];
  const throttle = [];
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    timeS.push(r5(t));
    roll.push(
      r5(
        0.05 * Math.sin(2 * Math.PI * 0.2 * t + 0.7) +
          0.02 * Math.sin(2 * Math.PI * 0.13 * t) +
          (rnd() - 0.5) * 0.001,
      ),
    );
    pitch.push(
      r5(
        0.05 * Math.sin(2 * Math.PI * 0.17 * t + 2.1) +
          0.02 * Math.cos(2 * Math.PI * 0.11 * t) +
          (rnd() - 0.5) * 0.001,
      ),
    );
    yaw.push(r5(0.03 * Math.sin(2 * Math.PI * 0.09 * t) + (rnd() - 0.5) * 0.001));
    throttle.push(r5(0.42 + 0.01 * Math.sin(2 * Math.PI * 0.05 * t)));
  }
  return {
    relativePath: 'sticks/stick-gamepad-60hz-hover.json',
    text: `${JSON.stringify(record('stick-gamepad-60hz-hover', 'gamepad', fs, timeS, roll, pitch, yaw, throttle))}\n`,
    meta: {
      file: 'stick-gamepad-60hz-hover.json',
      provenance: 'synthetic',
      generator: 'fixtures/generators/gen-sticks.mjs',
      seed: 20261201,
      license: 'Apache-2.0',
      source: 'gamepad',
      nominalSampleRateHz: fs,
      sampleCount: n,
      purpose:
        'Hover-like low-activity Stick-First capture: CPR center band, CMV below the active threshold, 60 Hz low-rate degradation (tremor disabled, CMV disabled).',
      limitations: [
        'Analytic sines plus tiny seeded noise; not a real capture.',
        'No real device jitter or dropout structure.',
      ],
      verify: [
        'V-5: the 60 Hz rate is a label only; measured in-app capture rates are authoritative.',
      ],
    },
  };
}

function mixed250() {
  const fs = 250;
  const n = 3000;
  const rnd = mulberry32(20261202);
  const timeS = [];
  const roll = [];
  const pitch = [];
  const yaw = [];
  const throttle = [];
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    timeS.push(r5(t));
    let r;
    let p;
    let y;
    let th;
    if (t < 4) {
      r = 0.08 * Math.sin(2 * Math.PI * 0.3 * t) + 0.02 * Math.sin(2 * Math.PI * 0.23 * t);
      p = 0.07 * Math.sin(2 * Math.PI * 0.27 * t + 1.0);
      y = 0.02 * Math.sin(2 * Math.PI * 0.15 * t);
      th = 0.45 + 0.02 * Math.sin(2 * Math.PI * 0.1 * t);
    } else if (t < 8) {
      const u = t - 4;
      r = 0.6 * Math.sin(2 * Math.PI * 0.5 * u) + 0.03 * Math.sin(2 * Math.PI * 8 * u);
      p = 0.5 * Math.cos(2 * Math.PI * 0.4 * u) + 0.03 * Math.sin(2 * Math.PI * 8 * u + 1.2);
      y = 0.1 * Math.sin(2 * Math.PI * 0.3 * u);
      th = 0.55 + 0.1 * Math.sin(2 * Math.PI * 0.2 * u);
    } else {
      r = 0.9;
      p = -0.05;
      y = 0;
      th = 0.3;
    }
    roll.push(r5(r + (rnd() - 0.5) * 0.001));
    pitch.push(r5(p + (rnd() - 0.5) * 0.001));
    yaw.push(r5(y + (rnd() - 0.5) * 0.001));
    throttle.push(r5(th));
  }
  return {
    relativePath: 'sticks/stick-synthetic-250hz-mixed.json',
    text: `${JSON.stringify(record('stick-synthetic-250hz-mixed', 'gamepad', fs, timeS, roll, pitch, yaw, throttle))}\n`,
    meta: {
      file: 'stick-synthetic-250hz-mixed.json',
      provenance: 'synthetic',
      generator: 'fixtures/generators/gen-sticks.mjs',
      seed: 20261202,
      license: 'Apache-2.0',
      source: 'gamepad',
      nominalSampleRateHz: fs,
      sampleCount: n,
      purpose:
        'Mixed capture: hover-like phase (0-4 s), active mid-range motion with an 8 Hz tremor component (4-8 s), edge hold (8-12 s). Exercises CPR/CMV/MDI/tremor/throttle-curve at 250 Hz.',
      limitations: [
        'Analytic sines plus tiny seeded noise; not a real capture.',
        'No real device jitter, dropout, or RX plateau structure.',
      ],
      verify: [
        'V-5: the 250 Hz rate is a label only; measured in-app capture rates are authoritative.',
      ],
    },
  };
}

function assertInvariants(text, relativePath) {
  const parsed = JSON.parse(text);
  const columns = parsed.columns;
  const names = ['timeS', 'roll', 'pitch', 'yaw', 'throttle'];
  for (const name of names) {
    if (!Array.isArray(columns[name])) throw new Error(`${relativePath}: missing column ${name}`);
    if (columns[name].length !== parsed.sampleCount) {
      throw new Error(`${relativePath}: column ${name} length mismatch`);
    }
    for (const v of columns[name]) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new Error(`${relativePath}: non-finite value in column ${name}`);
      }
    }
  }
  for (let i = 1; i < columns.timeS.length; i++) {
    if (!(columns.timeS[i] > columns.timeS[i - 1])) {
      throw new Error(`${relativePath}: timeS not strictly increasing at ${i}`);
    }
  }
}

const outputs = [hover60(), mixed250()];
const fixturesRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (process.argv.includes('--check')) {
  let failures = 0;
  for (const output of outputs) {
    const target = resolve(fixturesRoot, output.relativePath);
    const actual = readFileSync(target, 'utf8');
    if (actual !== output.text) {
      console.error(`MISMATCH: ${output.relativePath} differs from regenerated output`);
      failures++;
    }
    assertInvariants(actual, output.relativePath);
    const meta = JSON.parse(readFileSync(`${target}.meta.json`, 'utf8'));
    if (meta.sha256 !== sha256Hex(actual)) {
      console.error(`MISMATCH: ${output.relativePath}.meta.json sha256 stale`);
      failures++;
    }
  }
  if (failures > 0) process.exit(1);
  console.log(`gen-sticks --check: ${outputs.length} fixtures reproduce byte-for-byte with valid invariants.`);
} else {
  for (const output of outputs) {
    assertInvariants(output.text, output.relativePath);
    const { byteLength } = writeFixture(output.relativePath, output.text, output.meta);
    console.log(`${output.relativePath}: ${byteLength} bytes`);
  }
}
