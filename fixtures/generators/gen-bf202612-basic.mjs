/**
 * Generator for the BF 2026.12 synthetic basic fixture pair (docs/06 section 3.3):
 * - fixtures/blackbox/bf-2026.12-synthetic-basic.bbl
 * - fixtures/cli/bf-2026.12/bf-2026.12-synthetic-basic.diff-all.txt
 * Identity anchors match across the pair. The diff uses the 2025.12+ D-term
 * naming (d_* base / d_max_* peak), `set feedforward = 0` (the
 * feedforward-zero case), motor_poles = 12 (whoop-style), and yaw-hold FF
 * keys. Deterministic: seed 20261201. Run: node fixtures/generators/gen-bf202612-basic.mjs
 */
import { synthesizeLogText, writeFixture } from './synthetic-lib.mjs';

const SEED = 20261201;

const logText = synthesizeLogText({
  firmwareRevision: 'Betaflight 2026.12.0',
  craftName: 'PT-SYN-W',
  buildDate: '2026-12-01T09:00:00Z',
  gitHash: 'ptw00p7',
  boardInfo: 'PT-SIM-WHOOP',
  seed: SEED,
});

const diffText = [
  '# diff all',
  '# version',
  '# Betaflight / PT-SIM-WHOOP (PT-WHO) 2026.12.0 Dec  1 2026 / 09:00:00 (ptw00p7) API 14.10',
  '# board_name PT-SIM-WHOOP',
  '# build',
  '# build_date 2026-12-01T09:00:00Z',
  '# git_hash ptw00p7',
  'set craft_name = PT-SYN-W',
  'set motor_poles = 12',
  'set d_roll = 20',
  'set d_pitch = 20',
  'set d_yaw = 18',
  'set d_max_roll = 32',
  'set d_max_pitch = 32',
  'set d_max_yaw = 28',
  'set feedforward = 0',
  'set feedforward_jitter_factor = 8',
  'set feedforward_transition = 0',
  'set feedforward_smooth_factor = 35',
  'set feedforward_boost = 10',
  'set feedforward_averaging = 3_POINT',
  'set feedforward_max_rate_limit = 120',
  'set feedforward_yaw_hold_gain = 15',
  'set feedforward_yaw_hold_time = 20',
  'set dyn_idle_min_rpm = 45',
  'set rates_type = ACTUAL',
  '',
].join('\n');

const limitations = [
  'Text-based Blackbox-like synthetic format (ADR-006); not a real Betaflight binary or text log.',
  'Synthetic values; do not use as DSP metric goldens.',
  'The 2026.12 header and CLI layout is provisional (V-3/V-1): modeled on public interface facts, not verified against a real 2026.12 build.',
];

const verifyNotes = [
  'V-3: the field layout is provisional until real 4.5 vs 2026.x header delta fixtures are collected.',
  'V-8: the scale headers declare the PilotTune-SYNTH-1 family raw-to-normalized scales; verified by construction for this synthetic family only. Real Betaflight logs remain unverified.',
];

writeFixture(
  'blackbox/bf-2026.12-synthetic-basic.bbl',
  logText,
  {
    file: 'bf-2026.12-synthetic-basic.bbl',
    provenance: 'synthetic',
    generator: 'fixtures/generators/gen-bf202612-basic.mjs',
    seed: SEED,
    license: 'Apache-2.0',
    family: '2026.12+',
    frameCount: 3000,
    sampleRateHz: 2000,
    identity: { craft_name: 'PT-SYN-W', build_date: '2026-12-01T09:00:00Z', git_hash: 'ptw00p7' },
    limitations,
    verify: verifyNotes,
  },
);

writeFixture(
  'cli/bf-2026.12/bf-2026.12-synthetic-basic.diff-all.txt',
  diffText,
  {
    file: 'bf-2026.12-synthetic-basic.diff-all.txt',
    provenance: 'synthetic',
    generator: 'fixtures/generators/gen-bf202612-basic.mjs',
    seed: SEED,
    license: 'Apache-2.0',
    identity: { craft_name: 'PT-SYN-W', build_date: '2026-12-01T09:00:00Z', git_hash: 'ptw00p7' },
    family: '2026.12+',
    zeroValueKeys: ['feedforward', 'feedforward_transition'],
    limitations,
    verify: verifyNotes,
  },
);
