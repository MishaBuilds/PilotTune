/**
 * Generate the in-app one-click demo assets:
 *
 * - `apps/web/src/demo/demo-assets.ts`
 *
 * Contents (all synthetic, seeded, Apache-2.0, no real pilot data):
 * - a compact binary `.bbl` (BF 2026.12-style headers, 2.3 s at 2 kHz,
 *   encoded by the PR-6 clean-room encoder in `binary-lib.mjs`);
 * - the paired `diff all` whose craft/build/git identity matches the binary
 *   header exactly (the same-session gate must verify);
 * - a BF 4.5 Stick-First `diff all` carrying `dshot_idle_value`, RPM-filter
 *   keys, dyn idle, thrust linear, vbat sag, and yaw spin recovery;
 * - the committed 60 Hz synthetic stick capture fixture JSON.
 *
 * Regenerate: node fixtures/generators/gen-demo-assets.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BinaryLogSession,
  endOfLogFrame,
  headerLines,
  modernFieldLayout,
  mulberry32,
  syncBeepFrame,
  synthFrameValues,
  writeUnsignedVB,
} from './binary-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const TARGET = resolve(ROOT, 'apps', 'web', 'src', 'demo', 'demo-assets.ts');

const IDENTITY = {
  craftName: 'PT-DEMO-RACE',
  buildDate: '2026-12-21T12:00:00Z',
  gitHash: 'a1b2c3d',
};

const FRAME_COUNT = 4600;
const DT_US = 500; // 2 kHz -> 2.3 s
const RX_EVERY = 16; // 125 Hz RX plateaus
const I_INTERVAL = 64;
const MOTOR_HZ = 240;
const FRAME_RESONANCE_HZ = 350;

/**
 * Demo flight synthesis on top of the shared frame plan: a lagging gyro that
 * follows the setpoint plus a motor harmonic and a weak frame resonance, so
 * the Welch FFT and the step response show real, visible structure.
 */
function demoSynthFrameValues(state, iteration, dtUs, rxEvery, rnd) {
  const values = synthFrameValues(state, iteration, dtUs, rxEvery, rnd, {
    postSettleThrottle: 1250,
    rcYawRange: 80,
  });
  const tS = (iteration * dtUs) / 1e6;
  const throttle = values['rcCommand[3]'];
  // Plausible pack sag for the power panel: 2.2 V across the throttle span
  // plus a slow discharge, on a 4S-scale 16.80 V reference.
  const sagRaw = Math.max(0, throttle - 1000) * 0.22;
  const dischargeRaw = iteration * 0.0015;
  values['vbatLatest'] = Math.round(1680 - sagRaw - dischargeRaw);
  const motorHz = MOTOR_HZ + (throttle - 1350) * 0.01;
  const motorAmp = 34 + Math.max(0, throttle - 1000) * 0.04;
  const frameAmp = 14;
  const lag = 0.12;
  state.gyroRoll = (state.gyroRoll ?? 0) + (state.spRoll - (state.gyroRoll ?? 0)) * lag;
  state.gyroPitch = (state.gyroPitch ?? 0) + (state.spPitch - (state.gyroPitch ?? 0)) * lag;
  state.gyroYaw = (state.gyroYaw ?? 0) + (state.spYaw - (state.gyroYaw ?? 0)) * lag;
  const tone = (hz, phase) => Math.sin(2 * Math.PI * hz * tS + phase);
  const noise = () => (rnd() - 0.5) * 6;
  values['gyroADC[0]'] = Math.round(
    state.gyroRoll + motorAmp * tone(motorHz, 0) + frameAmp * tone(FRAME_RESONANCE_HZ, 0.4) + noise(),
  );
  values['gyroADC[1]'] = Math.round(
    state.gyroPitch + motorAmp * tone(motorHz, 1.1) + frameAmp * tone(FRAME_RESONANCE_HZ, 1.7) + noise(),
  );
  values['gyroADC[2]'] = Math.round(
    state.gyroYaw + motorAmp * 0.6 * tone(motorHz, 2.3) + frameAmp * 0.5 * tone(FRAME_RESONANCE_HZ, 2.9) + noise(),
  );
  return values;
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

const slowFrameHeaders = [
  'H Field S name:flightModeFlags',
  'H Field S signed:0',
  'H Field S predictor:0',
  'H Field S encoding:1',
];

const KEPT_FIELDS = new Set([
  'loopIteration',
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
  'vbatLatest',
]);

/**
 * The demo log keeps only the fields the analysis pipeline reads (rc, setpoint,
 * gyro, motors, vbat). Dropping the unused PID columns keeps the embedded
 * bundle small without changing any FFT, step-response or health input.
 */
function compactFieldLayout() {
  const full = modernFieldLayout();
  const indexes = full.fields
    .map((field, index) => (KEPT_FIELDS.has(field.name) ? index : -1))
    .filter((index) => index >= 0);
  const pick = (values) => indexes.map((index) => values[index]);
  return {
    fields: pick(full.fields),
    iSigned: pick(full.iSigned),
    iPredictors: pick(full.iPredictors),
    iEncodings: pick(full.iEncodings),
    pPredictors: pick(full.pPredictors),
    pEncodings: pick(full.pEncodings),
  };
}

function encodeRaceLog() {
  const layout = compactFieldLayout();
  const session = new BinaryLogSession({
    fields: layout.fields,
    iPredictors: layout.iPredictors,
    iEncodings: layout.iEncodings,
    pPredictors: layout.pPredictors,
    pEncodings: layout.pEncodings,
    constants: { minthrottle: 1000, vbatref: 1680, motorOutputLow: 1000, motorOutputHigh: 2000 },
  });
  const extraHeaders = [
    'H Data version:2',
    'H Firmware type:Betaflight',
    `H Firmware revision:BF 2026.12.0 (${IDENTITY.gitHash}) PILOTDEMO`,
    'H Firmware date:Dec 21 2026 12:00:00',
    `H Craft name:${IDENTITY.craftName}`,
    `H build_date:${IDENTITY.buildDate}`,
    `H git_hash:${IDENTITY.gitHash}`,
    'H I interval:32',
    'H P interval:1/1',
    'H looptime:1000',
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
  const rnd = mulberry32(7312026);
  const state = {
    rcRoll: 0,
    rcPitch: 0,
    rcYaw: 0,
    rcThrottle: 1350,
    spRoll: 0,
    spPitch: 0,
    spYaw: 0,
    gyroRoll: 0,
    gyroPitch: 0,
    gyroYaw: 0,
  };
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
  for (let iteration = 0; iteration < FRAME_COUNT; iteration++) {
    const type = iteration % I_INTERVAL === 0 ? 'I' : 'P';
    const values = demoSynthFrameValues(state, iteration, DT_US, RX_EVERY, rnd);
    const row = order.map((name) => values[name]);
    bytes.push(type === 'I' ? 0x49 : 0x50, ...session.encodeMainFrame(type, row));
    if (iteration === Math.floor(FRAME_COUNT / 3)) bytes.push(0x53, ...writeUnsignedVB(1));
    if (iteration === Math.floor(FRAME_COUNT / 2)) bytes.push(...syncBeepFrame(iteration * DT_US));
  }
  bytes.push(...endOfLogFrame());
  return Buffer.from(bytes);
}

const RACE_BACKUP = `# diff all
# version
# Betaflight / PT-DEMO-RACE (PT-RACE) 2026.12.0 Dec 21 2026 / 12:00:00 (${IDENTITY.gitHash}) API 14.10
# board_name PT-DEMO-RACE
# build
# build_date ${IDENTITY.buildDate}
# git_hash ${IDENTITY.gitHash}
set craft_name = ${IDENTITY.craftName}
set motor_poles = 14
set d_roll = 20
set d_pitch = 20
set d_yaw = 18
set d_max_roll = 32
set d_max_pitch = 32
set d_max_yaw = 28
set rpm_filter_lpf_hz = 150
set rpm_filter_harmonics = 3
set rpm_filter_min_hz = 100
set rpm_filter_max_hz = 600
set dyn_notch_count = 2
set dyn_notch_min_hz = 120
set dyn_notch_max_hz = 450
set gyro_lpf1_static_hz = 500
set dshot_bidir = ON
set feedforward = 0
set feedforward_jitter_factor = 8
set feedforward_transition = 25
set feedforward_smooth_factor = 35
set feedforward_boost = 10
set feedforward_averaging = 3_POINT
set feedforward_max_rate_limit = 120
set dyn_idle_min_rpm = 45
set rates_type = ACTUAL
set roll_rc_rate = 80
set pitch_rc_rate = 80
set yaw_rc_rate = 85
set roll_srate = 70
set pitch_srate = 70
set yaw_srate = 55
set roll_expo = 20
set pitch_expo = 20
set yaw_expo = 15
set thr_mid = 50
set thr_expo = 25
set thr_hover = 35
set throttle_limit_type = OFF
set throttle_limit_percent = 100
set vbat_sag_compensation = 0
set tpa_mode = D
set tpa_rate = 65
set tpa_breakpoint = 1350
set thrust_linear = 0
`;

const WHOOP_BACKUP = `# diff all
# version
# Betaflight / PT-DEMO-WHOOP (PT-WHO) 4.5.0 Nov  1 2026 / 10:00:00 (who0p45) API 12.22
# board_name PT-DEMO-WHOOP
# build
# build_date 2026-11-01T10:00:00Z
# git_hash who0p45
set craft_name = PT-DEMO-WHOOP
set motor_poles = 12
set dshot_idle_value = 550
set dyn_idle_min_rpm = 40
set dyn_idle_p_gain = 50
set dyn_idle_i_gain = 50
set dyn_idle_max_increase = 150
set d_min_roll = 20
set d_min_pitch = 20
set d_min_yaw = 18
set d_roll = 32
set d_pitch = 32
set d_yaw = 28
set thrust_linear = 0
set vbat_sag_compensation = 0
set yaw_spin_recovery = ON
set dshot_bidir = ON
set rpm_filter_harmonics = 3
set rpm_filter_q = 600
set rpm_filter_lpf_hz = 150
set rpm_filter_fade_range_hz = 50
set feedforward_jitter_factor = 8
set feedforward_transition = 25
set feedforward_boost = 0
set feedforward_smooth_factor = 40
set feedforward_averaging = 2_POINT
set feedforward_max_rate_limit = 120
set rates_type = ACTUAL
set roll_rc_rate = 110
set pitch_rc_rate = 110
set yaw_rc_rate = 100
set roll_srate = 60
set pitch_srate = 60
set yaw_srate = 50
set roll_expo = 25
set pitch_expo = 25
set yaw_expo = 15
set thr_mid = 55
set thr_expo = 30
`;

const stickText = readFileSync(resolve(ROOT, 'fixtures', 'sticks', 'stick-gamepad-60hz-hover.json'), 'utf8');
const log = encodeRaceLog();

const output = `/**
 * Generated by fixtures/generators/gen-demo-assets.mjs. Do not edit by hand.
 *
 * Synthetic one-click demo data (Apache-2.0, seeded, no real pilot data):
 * compact BF 2026.12 binary Blackbox log with a matching diff all, a BF 4.5
 * Stick-First backup, and the committed 60 Hz stick capture fixture.
 * Regenerate with: node fixtures/generators/gen-demo-assets.mjs
 */
export const DEMO_RACE_LOG_FILENAME = 'demo-5inch-race.bbl';
export const DEMO_RACE_LOG_BASE64 =
  ${JSON.stringify(log.toString('base64'))};
export const DEMO_RACE_FRAME_COUNT = ${FRAME_COUNT};
export const DEMO_RACE_DURATION_S = ${(FRAME_COUNT * DT_US) / 1e6};
export const DEMO_RACE_BACKUP = ${JSON.stringify(RACE_BACKUP)};
export const DEMO_WHOOP_BACKUP = ${JSON.stringify(WHOOP_BACKUP)};
export const DEMO_WHOOP_STICK_JSON = ${JSON.stringify(stickText)};
`;

mkdirSync(dirname(TARGET), { recursive: true });
writeFileSync(TARGET, output);
console.log(`wrote ${TARGET} (${output.length} chars, log ${log.length} bytes)`);
