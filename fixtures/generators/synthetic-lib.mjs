/**
 * Shared deterministic helpers for PilotTune synthetic fixtures.
 *
 * All fixtures are generated from a fixed seed (mulberry32, public-domain
 * algorithm) so every committed file reproduces byte-for-byte. License:
 * Apache-2.0. No real pilot data, no copied Betaflight material.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Field names of the PilotTune synthetic text log layout (ADR-006). */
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

export const MAX_FIXTURE_BYTES = 250 * 1024;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Synthetic throttle plan (seconds): hover plateau, a punch-out style rise
 * (>= 0.35 normalized within <= 0.25 s, held >= 0.5 s), a cut, then settle.
 * 1000..2000 raw motor-style units; normalization is out of scope here.
 */
function throttlePlan(tS, rnd) {
  if (tS < 0.7) return 1350 + Math.round((rnd() - 0.5) * 10);
  if (tS < 0.8) return 1350 + Math.round(((tS - 0.7) / 0.1) * 600);
  if (tS < 1.3) return 1950 + Math.round((rnd() - 0.5) * 8);
  if (tS < 1.4) return 1200;
  return 1100;
}

/**
 * Synthesize a complete text log (ADR-006 layout). RX packets arrive every
 * `rxEvery` frames, so rcCommand values repeat between updates (plateau
 * structure for RX detection tests). One G line, one P line, and one S line
 * are embedded to exercise skipping/loose acceptance.
 */
export function synthesizeLogText({
  firmwareRevision,
  craftName,
  buildDate,
  gitHash,
  boardInfo,
  seed,
  frameCount = 3000,
  dtUs = 500,
  rxEvery = 8,
}) {
  const rnd = mulberry32(seed);
  const lines = [];
  lines.push('H Product:Betaflight');
  lines.push(`H Firmware revision:${firmwareRevision}`);
  if (craftName !== null) lines.push(`H craft_name:${craftName}`);
  lines.push(`H build_date:${buildDate}`);
  lines.push(`H git_hash:${gitHash}`);
  if (boardInfo !== null) lines.push(`H board_info:${boardInfo}`);
  lines.push(`H Field names:${FIELD_NAMES.join(',')}`);
  // PilotTune-SYNTH-1 family scale headers (ADR-006 amendment). Values match
  // the raw ranges produced below: rcCommand axes stay within +/-500, throttle
  // within [1000, 2000] (throttlePlan spans 1100..1954), gyro within +/-2000,
  // motors clamped to [1000, 2000].
  lines.push('H Log format:PilotTune-SYNTH-1');
  lines.push('H rc_full_scale:500');
  lines.push('H throttle_min:1000');
  lines.push('H throttle_max:2000');
  lines.push('H gyro_full_scale_dps:2000');
  lines.push('H motor_min:1000');
  lines.push('H motor_max:2000');

  let rcRoll = 0;
  let rcPitch = 0;
  let rcYaw = 0;
  let rcThrottle = 1350;
  let spRoll = 0;
  let spPitch = 0;
  let spYaw = 0;
  const motorTrim = [12, -8, 5, -9];
  const gFrameAt = Math.floor(frameCount / 3);
  const pFrameAt = Math.floor(frameCount / 2);
  const sFrameAt = frameCount - 5;

  for (let i = 0; i < frameCount; i++) {
    const tUs = i * dtUs;
    const tS = tUs / 1e6;
    if (i % rxEvery === 0) {
      rcRoll = Math.round((rnd() - 0.5) * 60);
      rcPitch = Math.round((rnd() - 0.5) * 60);
      rcYaw = Math.round((rnd() - 0.5) * 40);
      rcThrottle = throttlePlan(tS, rnd);
    }
    // Synthetic first-order setpoint tracking of the held rcCommand values.
    const k = 0.35;
    spRoll = Math.round(spRoll + (rcRoll * 5 - spRoll) * k);
    spPitch = Math.round(spPitch + (rcPitch * 5 - spPitch) * k);
    spYaw = Math.round(spYaw + (rcYaw * 5 - spYaw) * k);
    const gRoll = Math.round(spRoll * 0.9 + (rnd() - 0.5) * 30);
    const gPitch = Math.round(spPitch * 0.9 + (rnd() - 0.5) * 30);
    const gYaw = Math.round(spYaw * 0.9 + (rnd() - 0.5) * 30);
    const motors = motorTrim.map(
      (trim) => Math.min(2000, Math.max(1000, rcThrottle + trim + Math.round((rnd() - 0.5) * 12))),
    );
    lines.push(
      `I ${tUs},${rcRoll},${rcPitch},${rcYaw},${rcThrottle},${spRoll},${spPitch},${spYaw},${gRoll},${gPitch},${gYaw},${motors[0]},${motors[1]},${motors[2]},${motors[3]}`,
    );
    if (i === gFrameAt) lines.push('G 512,40.7128,-74.0060,3500');
    if (i === pFrameAt) lines.push('P 1200');
    if (i === sFrameAt) lines.push('S 1500');
  }
  return `${lines.join('\n')}\n`;
}

/** Write a fixture and its .meta.json sidecar; enforces the 250 KB limit. */
export function writeFixture(relativePath, text, meta) {
  const target = resolve(dirname(fileURLToPath(import.meta.url)), '..', relativePath);
  const byteLength = Buffer.byteLength(text, 'utf8');
  if (byteLength > MAX_FIXTURE_BYTES) {
    throw new Error(`fixture ${relativePath} is ${byteLength} bytes, over the ${MAX_FIXTURE_BYTES} limit`);
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text, 'utf8');
  writeFileSync(
    `${target}.meta.json`,
    `${JSON.stringify({ ...meta, byteLength, sha256: sha256Hex(text) }, null, 2)}\n`,
    'utf8',
  );
  return { target, byteLength };
}
