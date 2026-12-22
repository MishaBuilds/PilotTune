/**
 * Generator for the BF 4.5 synthetic basic fixture pair (docs/06 section 3.3):
 * - fixtures/blackbox/bf-4.5-synthetic-basic.bbl
 * - fixtures/cli/bf-4.5/bf-4.5-synthetic-basic.diff-all.txt
 * Identity anchors (craft_name, build_date, git_hash) match across the pair.
 * Deterministic: seed 20261101. Run: node fixtures/generators/gen-bf45-basic.mjs
 */
import { synthesizeLogText, writeFixture } from './synthetic-lib.mjs';

const SEED = 20261101;

const logText = synthesizeLogText({
  firmwareRevision: 'Betaflight 4.5.0',
  craftName: 'PT-SYN-A',
  buildDate: '2026-11-01T10:00:00Z',
  gitHash: 'pt4n5y0',
  boardInfo: 'PT-SIM-F405',
  seed: SEED,
});

const diffText = [
  '# diff all',
  '# version',
  '# Betaflight / PT-SIM-F405 (PT-SIM) 4.5.0 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
  '# board_name PT-SIM-F405',
  '# build',
  '# build_date 2026-11-01T10:00:00Z',
  '# git_hash pt4n5y0',
  'set craft_name = PT-SYN-A',
  'set motor_poles = 14',
  'set d_min_roll = 20',
  'set d_min_pitch = 20',
  'set d_min_yaw = 18',
  'set d_roll = 32',
  'set d_pitch = 32',
  'set d_yaw = 28',
  'set feedforward_jitter_factor = 8',
  'set feedforward_transition = 25',
  'set feedforward_boost = 0',
  'set feedforward_smooth_factor = 40',
  'set feedforward_averaging = 2_POINT',
  'set feedforward_max_rate_limit = 120',
  'set dyn_idle_min_rpm = 0',
  'set rates_type = ACTUAL',
  '',
].join('\n');

const limitations = [
  'Text-based Blackbox-like synthetic format (ADR-006); not a real Betaflight binary or text log.',
  'Synthetic values; do not use as DSP metric goldens.',
];

const verifyNotes = [
  'V-3: the field layout is provisional until real 4.5 vs 2026.x header delta fixtures are collected.',
  'V-8: the scale headers declare the PilotTune-SYNTH-1 family raw-to-normalized scales; verified by construction for this synthetic family only. Real Betaflight logs remain unverified.',
];

writeFixture(
  'blackbox/bf-4.5-synthetic-basic.bbl',
  logText,
  {
    file: 'bf-4.5-synthetic-basic.bbl',
    provenance: 'synthetic',
    generator: 'fixtures/generators/gen-bf45-basic.mjs',
    seed: SEED,
    license: 'Apache-2.0',
    family: '4.5',
    frameCount: 3000,
    sampleRateHz: 2000,
    identity: { craft_name: 'PT-SYN-A', build_date: '2026-11-01T10:00:00Z', git_hash: 'pt4n5y0' },
    limitations,
    verify: verifyNotes,
  },
);

writeFixture(
  'cli/bf-4.5/bf-4.5-synthetic-basic.diff-all.txt',
  diffText,
  {
    file: 'bf-4.5-synthetic-basic.diff-all.txt',
    provenance: 'synthetic',
    generator: 'fixtures/generators/gen-bf45-basic.mjs',
    seed: SEED,
    license: 'Apache-2.0',
    identity: { craft_name: 'PT-SYN-A', build_date: '2026-11-01T10:00:00Z', git_hash: 'pt4n5y0' },
    family: '4.5',
    zeroValueKeys: ['feedforward_boost', 'dyn_idle_min_rpm'],
    limitations,
    verify: verifyNotes,
  },
);
