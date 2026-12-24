/**
 * Generate the committed spec-accurate synthetic binary `.bbl` fixtures:
 *
 * - blackbox/bf-4.5-binary-basic.bbl    (BF 4.5-style headers, d_min)
 * - blackbox/bf-2026.12-binary-basic.bbl (2026.12-style headers, d_max,
 *   feedforward_*, blackbox_high_resolution)
 * - blackbox/bf-2026.12-binary-multi.bbl (two sessions in one `.bbl`,
 *   End of log + ignored inter-session bytes + second log start marker)
 *
 * Clean-room (ADR-007): encoded from the public Blackbox format
 * documentation by fixtures/generators/binary-lib.mjs. Apache-2.0.
 * Deterministic: fixed seeds reproduce byte-for-byte.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BinaryLogSession,
  endOfLogFrame,
  headerLines,
  modernFieldLayout,
  mulberry32,
  sha256Hex,
  syncBeepFrame,
  synthFrameValues,
  writeUnsignedVB,
} from './binary-lib.mjs';

const FRAME_COUNT = 3000;
const DT_US = 500;
const RX_EVERY = 8;
const I_INTERVAL = 32;

const HERE = dirname(fileURLToPath(import.meta.url));

function writeBinaryFixture(relativePath, bytes, meta) {
  const target = resolve(HERE, '..', relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  writeFileSync(
    `${target}.meta.json`,
    `${JSON.stringify(
      { ...meta, byteLength: bytes.length, sha256: sha256Hex(bytes) },
      null,
      2,
    )}\n`,
  );
  if (bytes.length > 250 * 1024) {
    throw new Error(`fixture ${relativePath} is ${bytes.length} bytes, over the 250 KB limit`);
  }
}

/** Encode one full session (headers + frames + End of log). */
function encodeSession({ extraHeaders, layout, seed, frameCount, frameOffset }) {
  const rnd = mulberry32(seed);
  const session = new BinaryLogSession({
    fields: layout.fields,
    iPredictors: layout.iPredictors,
    iEncodings: layout.iEncodings,
    pPredictors: layout.pPredictors,
    pEncodings: layout.pEncodings,
    constants: { minthrottle: 1000, vbatref: 1680, motorOutputLow: 1000, motorOutputHigh: 2000 },
  });
  const state = { rcRoll: 0, rcPitch: 0, rcYaw: 0, rcThrottle: 1350, spRoll: 0, spPitch: 0, spYaw: 0 };
  const bytes = [];
  for (const line of headerLines({
    extraHeaders,
    fields: layout.fields,
    iSigned: layout.iSigned,
    iPredictors: layout.iPredictors,
    iEncodings: layout.iEncodings,
    pPredictors: layout.pPredictors,
    pEncodings: layout.pEncodings,
  })) {
    bytes.push(...Buffer.from(`${line}\n`, 'utf8'));
  }
  const order = layout.fields.map((f) => f.name);
  for (let iteration = 0; iteration < frameCount; iteration++) {
    const type = (iteration + frameOffset) % I_INTERVAL === 0 ? 'I' : 'P';
    const values = synthFrameValues(state, iteration, DT_US, RX_EVERY, rnd);
    const row = order.map((name) => values[name]);
    const marker = type === 'I' ? 0x49 : 0x50;
    bytes.push(marker, ...session.encodeMainFrame(type, row));
    // One documented slow frame and one documented event mid-log.
    if (iteration === Math.floor(frameCount / 3)) bytes.push(0x53, ...writeUnsignedVB(1));
    if (iteration === Math.floor(frameCount / 2)) {
      bytes.push(...syncBeepFrame(iteration * DT_US));
    }
  }
  bytes.push(...endOfLogFrame());
  return { bytes, session };
}

const scaleHeaders = [
  'H Log format:PilotTune-SYNTH-1',
  'H rc_full_scale:500',
  'H throttle_min:1000',
  'H throttle_max:2000',
  'H gyro_full_scale_dps:2000',
  'H motor_min:1000',
  'H motor_max:2000',
];

/** Declared slow-frame spec so the mid-log S frame decodes (not resyncs). */
const slowFrameHeaders = [
  'H Field S name:flightModeFlags',
  'H Field S signed:0',
  'H Field S predictor:0',
  'H Field S encoding:1',
];

const commonMeta = {
  provenance: 'synthetic',
  generator: 'fixtures/generators/gen-binary-basic.mjs',
  license: 'Apache-2.0',
  frameCount: FRAME_COUNT,
  sampleRateHz: 2000,
  limitations: [
    'Spec-accurate synthetic binary log encoded from the public Blackbox format documentation (ADR-007); not captured from real hardware.',
    'Synthetic values; do not use as DSP metric goldens.',
    'Field layout mirrors documented modern Betaflight main frames; real-log equality stays [VERIFY] V-3.',
  ],
  verify: [
    'V-3: binary layout fidelity awaits validation on real .bbl/.bfl logs (pnpm test:real).',
    'V-8: the PilotTune-SYNTH-1 scale headers are verified by construction for this synthetic family only; real Betaflight logs remain unverified.',
  ],
};

// ---------- BF 4.5-style ----------
{
  const layout = modernFieldLayout();
  const extraHeaders = [
    'H Data version:2',
    'H Firmware type:Betaflight',
    'H Firmware revision:Betaflight 4.5.0 (5f3a91c) PILOTTUNE5',
    'H Firmware date:Dec 20 2026 10:00:00',
    'H craft_name:PT-BIN-45',
    'H build_date:2026-12-20T10:00:00Z',
    'H git_hash:5f3a91c',
    'H I interval:32',
    'H P interval:1/1',
    'H looptime:500',
    'H pid_process_denom:1',
    'H gyro_scale:0x3f800000',
    'H motorOutput:1000,2000',
    'H vbatref:1680',
    'H minthrottle:1000',
    'H maxthrottle:2000',
    'H rates:67,67,67',
    'H rc_rates:1,1,1',
    'H rc_expo:0,0,0',
    'H rollPID:42,60,30',
    'H pitchPID:45,65,32',
    'H yawPID:45,60,0',
    'H d_min:20,22,18',
    'H d_min_gain:75',
    'H d_min_advance:0',
    'H ff_weight:100,100,100',
    'H feedforward_transition:0',
    'H feedforward_averaging:4_POINT',
    'H debug_mode:0',
    ...slowFrameHeaders,
    ...scaleHeaders,
  ];
  const { bytes } = encodeSession({ extraHeaders, layout, seed: 45261201, frameCount: FRAME_COUNT, frameOffset: 0 });
  writeBinaryFixture('blackbox/bf-4.5-binary-basic.bbl', Buffer.from(bytes), {
    file: 'bf-4.5-binary-basic.bbl',
    ...commonMeta,
    seed: 45261201,
    family: '4.5',
    identity: { craft_name: 'PT-BIN-45', build_date: '2026-12-20T10:00:00Z', git_hash: '5f3a91c' },
  });
}

// ---------- BF 2026.12-style ----------
const layout2026 = modernFieldLayout();
const extraHeaders2026 = [
  'H Data version:2',
  'H Firmware type:Betaflight',
  'H Firmware revision:BF 2026.12.0 (a1b2c3d) PILOTTUNE5',
  'H Firmware date:Dec 21 2026 12:00:00',
  'H Craft name:PT-BIN-26',
  'H build_date:2026-12-21T12:00:00Z',
  'H git_hash:a1b2c3d',
  'H I interval:32',
  'H P interval:1/1',
  'H looptime:500',
  'H pid_process_denom:1',
  'H gyro_scale:0x3f800000',
  'H motorOutput:1000,2000',
  'H vbatref:1680',
  'H minthrottle:1000',
  'H maxthrottle:2000',
  'H rates:67,67,67',
  'H rc_rates:1,1,1',
  'H rc_expo:0,0,0',
  'H rollPID:42,60,20',
  'H pitchPID:45,65,22',
  'H yawPID:45,60,18',
  'H d_max:30,32,28',
  'H d_max_gain:75',
  'H d_max_advance:0',
  'H ff_weight:100,100,100',
  'H feedforward_transition:0',
  'H feedforward_averaging:4_POINT',
  'H feedforward_jitter_factor:0',
  'H feedforward_boost:0',
  'H feedforward_max_rate_limit:0',
  'H blackbox_high_resolution:0',
  'H debug_mode:0',
  ...slowFrameHeaders,
  ...scaleHeaders,
];
{
  const { bytes } = encodeSession({
    extraHeaders: extraHeaders2026,
    layout: layout2026,
    seed: 20261202,
    frameCount: FRAME_COUNT,
    frameOffset: 0,
  });
  writeBinaryFixture('blackbox/bf-2026.12-binary-basic.bbl', Buffer.from(bytes), {
    file: 'bf-2026.12-binary-basic.bbl',
    ...commonMeta,
    seed: 20261202,
    family: '2026.12+',
    identity: { craft_name: 'PT-BIN-26', build_date: '2026-12-21T12:00:00Z', git_hash: 'a1b2c3d' },
  });
}

// ---------- Multi-session `.bbl` (two logs in one file) ----------
{
  const session1 = encodeSession({
    extraHeaders: extraHeaders2026,
    layout: layout2026,
    seed: 20261203,
    frameCount: 1200,
    frameOffset: 0,
  });
  // Session 2's header block already begins with the documented log start
  // marker line, so concatenating it after the junk gap is exactly the
  // documented multi-log .bbl structure.
  // Session 2 has a different identity header: switching sessions must use
  // the selected session's header, not the first/last overwritten one.
  const extraHeaders2026Session2 = extraHeaders2026.map((line) => {
    if (line.startsWith('H Craft name:')) return 'H Craft name:PT-BIN-27';
    if (line.startsWith('H build_date:')) return 'H build_date:2026-12-22T12:00:00Z';
    if (line.startsWith('H git_hash:')) return 'H git_hash:b2c3d4e';
    return line;
  });
  const session2 = encodeSession({
    extraHeaders: extraHeaders2026Session2,
    layout: layout2026,
    seed: 20261204,
    frameCount: 900,
    frameOffset: 0,
  });
  const junk = Buffer.concat([
    Buffer.from([0xff, 0xff, 0xff, 0xff, 0x24, 0x4d, 0x3c, 0x58, 0xff, 0xff]),
    Buffer.from('// MSP noise between sessions\n', 'utf8'),
  ]);
  const finalBytes = Buffer.concat([
    Buffer.from(session1.bytes),
    junk,
    Buffer.from(session2.bytes),
  ]);
  writeBinaryFixture('blackbox/bf-2026.12-binary-multi.bbl', finalBytes, {
    file: 'bf-2026.12-binary-multi.bbl',
    ...commonMeta,
    seed: '20261203 + 20261204',
    family: '2026.12+',
    multiSession: true,
    identity: { craft_name: 'PT-BIN-26', build_date: '2026-12-21T12:00:00Z', git_hash: 'a1b2c3d' },
    sessionIdentities: [
      { craft_name: 'PT-BIN-26', build_date: '2026-12-21T12:00:00Z', git_hash: 'a1b2c3d' },
      { craft_name: 'PT-BIN-27', build_date: '2026-12-22T12:00:00Z', git_hash: 'b2c3d4e' },
    ],
    limitations: [
      ...commonMeta.limitations,
      'Two sessions (1200 + 900 frames) with different craft_name/build_date/git_hash headers and ignored non-Blackbox bytes between them; exercises the documented multi-log .bbl structure.',
    ],
  });
}

console.log('binary fixtures regenerated (bf-4.5-binary-basic, bf-2026.12-binary-basic, bf-2026.12-binary-multi)');
