import { describe, expect, it } from 'vitest';

import {
  buildStickFirstHealthReport,
  computeFullLoopHealth,
} from '../src/health.js';
import type { MechanicalHealthInput } from '../src/health.js';
import type {
  GyroStreamInput,
  HealthCheckCode,
  MechanicalCheck,
  MotorPolesAudit,
  MotorStreamInput,
  ThrottleColumn,
} from '../src/types.js';
import {
  buildGyro,
  buildMotors,
  buildThrottle,
  confirmedSegment,
  makeRng,
  uniformTimes,
} from './synth.js';

const FS = 1000;
const COUNT = 5 * FS; // 5 s

const OK_POLES: MotorPolesAudit = {
  motorPoles: 14,
  expectedMotorPoles: 14,
  motorPolesStatus: 'ok',
};

interface BaselineParts {
  gyro: GyroStreamInput;
  motors: MotorStreamInput;
  throttle: ThrottleColumn;
}

function baselineStreams(): BaselineParts {
  const timeS = uniformTimes(COUNT, FS);
  const zeros = new Float64Array(COUNT);
  const gyro = buildGyro(timeS, [zeros, zeros, zeros], { fullScaleDps: 2000 });
  const motors = buildMotors(timeS, [
    new Float64Array(COUNT).fill(0.5),
    new Float64Array(COUNT).fill(0.5),
    new Float64Array(COUNT).fill(0.5),
    new Float64Array(COUNT).fill(0.5),
  ]);
  const throttle = buildThrottle(timeS, new Float64Array(COUNT).fill(0.5));
  return { gyro, motors, throttle };
}

function baselineInput(
  overrides: Partial<MechanicalHealthInput> = {},
): MechanicalHealthInput {
  const parts = baselineStreams();
  return {
    gyro: parts.gyro,
    motors: parts.motors,
    throttle: parts.throttle,
    segments: [],
    parse: { totalFrames: COUNT, malformedFrames: 0, otherIssueCount: 0 },
    motorPoles: OK_POLES,
    ...overrides,
  };
}

function find(
  report: { checks: readonly MechanicalCheck[] },
  code: HealthCheckCode,
): MechanicalCheck {
  const check = report.checks.find((c) => c.code === code);
  expect(check).toBeDefined();
  return check!;
}

describe('Mechanical Health: SIGNAL_VALIDITY boundaries', () => {
  it('passes on monotonic streams and clean parse evidence', () => {
    const report = computeFullLoopHealth(baselineInput());
    expect(find(report, 'SIGNAL_VALIDITY').status).toBe('pass');
  });

  it('fails on non-monotonic stream timestamps', () => {
    const parts = baselineStreams();
    parts.gyro.timeS[2500] = parts.gyro.timeS[2499]!;
    const report = computeFullLoopHealth(
      baselineInput({ gyro: parts.gyro }),
    );
    expect(find(report, 'SIGNAL_VALIDITY').status).toBe('fail');
    expect(report.status).toBe('fail');
    expect(report.aggressiveTuningAllowed).toBe(false);
  });

  it('fails above 10% malformed frames and cautions on minor issues', () => {
    const fail = computeFullLoopHealth(
      baselineInput({
        parse: { totalFrames: 1000, malformedFrames: 101, otherIssueCount: 0 },
      }),
    );
    expect(find(fail, 'SIGNAL_VALIDITY').status).toBe('fail');

    const caution = computeFullLoopHealth(
      baselineInput({
        parse: { totalFrames: 1000, malformedFrames: 10, otherIssueCount: 3 },
      }),
    );
    expect(find(caution, 'SIGNAL_VALIDITY').status).toBe('caution');
  });

  it('is insufficient-data when parse evidence is missing', () => {
    const report = computeFullLoopHealth(baselineInput({ parse: null }));
    expect(find(report, 'SIGNAL_VALIDITY').status).toBe('insufficient-data');
  });
});

describe('Mechanical Health: LOG_DROPOUTS boundaries', () => {
  it('fails on any gap > 1.0 s', () => {
    const parts = baselineStreams();
    // Rebuild the timeline with a 1.5 s hole in the middle.
    const timeS = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      timeS[i] = i / FS + (i >= COUNT / 2 ? 1.5 : 0);
    }
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(timeS, [zeros, zeros, zeros], { fullScaleDps: 2000 });
    const motors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
    ]);
    const throttle = buildThrottle(timeS, new Float64Array(COUNT).fill(0.5));
    const report = computeFullLoopHealth(
      baselineInput({ gyro, motors, throttle }),
    );
    expect(parts.gyro.timeS.length).toBe(COUNT);
    expect(find(report, 'LOG_DROPOUTS').status).toBe('fail');
  });

  it('cautions when lost-time share is between 0.5% and 5%', () => {
    const timeS = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      // Two 120 ms gaps (threshold is 100 ms) -> ~4.6% lost time, none > 1 s.
      timeS[i] = i / FS + (i > 2000 ? 0.12 : 0) + (i > 4000 ? 0.12 : 0);
    }
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(timeS, [zeros, zeros, zeros], { fullScaleDps: 2000 });
    const motors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
    ]);
    const throttle = buildThrottle(timeS, new Float64Array(COUNT).fill(0.5));
    const report = computeFullLoopHealth(
      baselineInput({ gyro, motors, throttle }),
    );
    const dropout = find(report, 'LOG_DROPOUTS');
    expect(dropout.status).toBe('caution');
    expect(dropout.measured!).toBeGreaterThan(0.005);
    expect(dropout.measured!).toBeLessThan(0.05);
  });

  it('passes on a gapless timeline', () => {
    const report = computeFullLoopHealth(baselineInput());
    expect(find(report, 'LOG_DROPOUTS').status).toBe('pass');
  });
});

describe('Mechanical Health: GYRO_CLIPPING boundaries', () => {
  it('is insufficient-data when the gyro scale is missing (never clean)', () => {
    const parts = baselineStreams();
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(parts.gyro.timeS, [zeros, zeros, zeros], {
      fullScaleDps: null,
    });
    const report = computeFullLoopHealth(baselineInput({ gyro }));
    expect(find(report, 'GYRO_CLIPPING').status).toBe('insufficient-data');
  });

  it('fails when > 0.1% of in-flight samples clip', () => {
    const timeS = uniformTimes(COUNT, FS);
    const roll = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i += 7) roll[i] = 1990; // ~1.4% of samples
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(timeS, [roll, zeros, zeros], { fullScaleDps: 2000 });
    const report = computeFullLoopHealth(baselineInput({ gyro }));
    expect(find(report, 'GYRO_CLIPPING').status).toBe('fail');
  });

  it('cautions when exactly a few in-flight samples clip', () => {
    const timeS = uniformTimes(COUNT, FS);
    const roll = new Float64Array(COUNT);
    roll[100] = 1990;
    roll[2000] = -1990;
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(timeS, [roll, zeros, zeros], { fullScaleDps: 2000 });
    const report = computeFullLoopHealth(baselineInput({ gyro }));
    expect(find(report, 'GYRO_CLIPPING').status).toBe('caution');
  });

  it('passes when no in-flight sample reaches 0.98 x full scale', () => {
    const report = computeFullLoopHealth(baselineInput());
    expect(find(report, 'GYRO_CLIPPING').status).toBe('pass');
  });
});

describe('Mechanical Health: MOTOR_SATURATION and MOTOR_IMBALANCE boundaries', () => {
  /** Motor 0 saturated on a deterministic stride; peers clean. */
  function saturatedMotors(fraction: number): MotorStreamInput {
    const timeS = uniformTimes(COUNT, FS);
    const stride = Math.max(1, Math.round(1 / fraction));
    const m0 = new Float64Array(COUNT).fill(0.5);
    for (let i = 0; i < COUNT; i += stride) m0[i] = 0.99;
    return buildMotors(timeS, [
      m0,
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
      new Float64Array(COUNT).fill(0.5),
    ]);
  }

  it('is insufficient-data without a MotorStream (V-8)', () => {
    const report = computeFullLoopHealth(baselineInput({ motors: null }));
    expect(find(report, 'MOTOR_SATURATION').status).toBe('insufficient-data');
  });

  it('fails above 2% saturated samples, cautions above 0.5%, passes below', () => {
    const fail = computeFullLoopHealth(
      baselineInput({ motors: saturatedMotors(0.03) }),
    );
    expect(find(fail, 'MOTOR_SATURATION').status).toBe('fail');

    const caution = computeFullLoopHealth(
      baselineInput({ motors: saturatedMotors(0.01) }),
    );
    expect(find(caution, 'MOTOR_SATURATION').status).toBe('caution');

    const pass = computeFullLoopHealth(
      baselineInput({ motors: saturatedMotors(0.003) }),
    );
    expect(find(pass, 'MOTOR_SATURATION').status).toBe('pass');
  });

  it('MOTOR_IMBALANCE is omitted when Hover is not labeled', () => {
    const report = computeFullLoopHealth(baselineInput());
    expect(report.checks.find((c) => c.code === 'MOTOR_IMBALANCE')).toBeUndefined();
  });

  it('fails on hover motor mean spread >= 0.15 and cautions >= 0.08', () => {
    const hover = [confirmedSegment('hover', 'hover', 0, 2)];
    const timeS = uniformTimes(COUNT, FS);
    const failMotors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.55),
    ]);
    const fail = computeFullLoopHealth(
      baselineInput({ motors: failMotors, segments: hover }),
    );
    expect(find(fail, 'MOTOR_IMBALANCE').status).toBe('fail');

    const cautionMotors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.49),
    ]);
    const caution = computeFullLoopHealth(
      baselineInput({ motors: cautionMotors, segments: hover }),
    );
    expect(find(caution, 'MOTOR_IMBALANCE').status).toBe('caution');

    const passMotors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.42),
      new Float64Array(COUNT).fill(0.45),
    ]);
    const pass = computeFullLoopHealth(
      baselineInput({ motors: passMotors, segments: hover }),
    );
    expect(find(pass, 'MOTOR_IMBALANCE').status).toBe('pass');
  });

  it('is insufficient-data when Hover is labeled but motors are absent', () => {
    const hover = [confirmedSegment('hover', 'hover', 0, 2)];
    const report = computeFullLoopHealth(
      baselineInput({ motors: null, segments: hover }),
    );
    expect(find(report, 'MOTOR_IMBALANCE').status).toBe('insufficient-data');
  });

  it('detects a broken single motor channel against its peers (one-motor noise)', () => {
    const hover = [confirmedSegment('hover', 'hover', 0, 2)];
    const timeS = uniformTimes(COUNT, FS);
    const rng = makeRng(33);
    const broken = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) broken[i] = 0.4 + rng() * 0.2;
    const motors = buildMotors(timeS, [
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      new Float64Array(COUNT).fill(0.4),
      broken,
    ]);
    const report = computeFullLoopHealth(
      baselineInput({ motors, segments: hover }),
    );
    const imbalance = find(report, 'MOTOR_IMBALANCE');
    // The noisy channel averages ~0.5 -> spread ~0.1: caution or fail.
    expect(['caution', 'fail']).toContain(imbalance.status);
  });
});

describe('Mechanical Health: VIBRATION boundaries', () => {
  function noiseGyro(amplitude: number): GyroStreamInput {
    const timeS = uniformTimes(COUNT, FS);
    const rng = makeRng(77);
    const roll = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) roll[i] = (rng() * 2 - 1) * amplitude;
    const zeros = new Float64Array(COUNT);
    return buildGyro(timeS, [roll, zeros, zeros], { fullScaleDps: 2000 });
  }

  it('fails above 500 deg/s band RMS', () => {
    // Uniform +-1040 -> RMS ~600; band share ~ sqrt(410/500) -> ~543.
    const report = computeFullLoopHealth(baselineInput({ gyro: noiseGyro(1040) }));
    expect(find(report, 'VIBRATION').status).toBe('fail');
  });

  it('cautions above 200 deg/s band RMS', () => {
    const report = computeFullLoopHealth(baselineInput({ gyro: noiseGyro(520) }));
    expect(find(report, 'VIBRATION').status).toBe('caution');
  });

  it('passes on a quiet timeline and rejects flat windows (no false vibration)', () => {
    const report = computeFullLoopHealth(baselineInput());
    expect(find(report, 'VIBRATION').status).toBe('pass');
    expect(find(report, 'VIBRATION').measured).toBe(0);

    // A constant offset has near-zero band energy: flat windows contribute
    // nothing (only a harmless filter edge transient of ~3e-4 deg/s remains).
    const timeS = uniformTimes(COUNT, FS);
    const constant = new Float64Array(COUNT).fill(100);
    const zeros = new Float64Array(COUNT);
    const gyro = buildGyro(timeS, [constant, zeros, zeros], {
      fullScaleDps: 2000,
    });
    const flatReport = computeFullLoopHealth(baselineInput({ gyro }));
    expect(find(flatReport, 'VIBRATION').status).toBe('pass');
    expect(find(flatReport, 'VIBRATION').measured!).toBeLessThan(0.01);
  });

  it('is insufficient-data when the FFT cannot run (too little data)', () => {
    const timeS = uniformTimes(600, FS); // 0.6 s -> fewer than 4 windows of 512
    const zeros = new Float64Array(600);
    const gyro = buildGyro(timeS, [zeros, zeros, zeros], { fullScaleDps: 2000 });
    const report = computeFullLoopHealth(
      baselineInput({ gyro, parse: { totalFrames: 600, malformedFrames: 0, otherIssueCount: 0 } }),
    );
    expect(find(report, 'VIBRATION').status).toBe('insufficient-data');
  });

  it('is insufficient-data with unverified gyro scale (never compares raw as deg/s)', () => {
    for (const gyro of [
      noiseGyroWithScale({ fullScaleDps: null }),
      noiseGyroWithScale({ fullScaleDps: 2000, scaleSource: 'unavailable' }),
    ]) {
      const report = computeFullLoopHealth(baselineInput({ gyro }));
      const vibration = find(report, 'VIBRATION');
      expect(vibration.status).toBe('insufficient-data');
      expect(vibration.measured).toBeNull();
      expect(report.status).toBe('insufficient-data');
      expect(report.aggressiveTuningAllowed).toBe(false);
    }
  });
});

function noiseGyroWithScale(opts: { fullScaleDps: number | null; scaleSource?: 'unavailable' }): GyroStreamInput {
  const timeS = uniformTimes(COUNT, FS);
  const rng = makeRng(77);
  const roll = new Float64Array(COUNT);
  for (let i = 0; i < COUNT; i++) roll[i] = (rng() * 2 - 1) * 1040;
  const zeros = new Float64Array(COUNT);
  return buildGyro(timeS, [roll, zeros, zeros], {
    fullScaleDps: opts.fullScaleDps,
    ...(opts.scaleSource === undefined ? {} : { scaleSource: opts.scaleSource }),
  });
}

describe('Mechanical Health: MOTOR_POLES and aggregation', () => {
  it('maps audit statuses to pass / caution / insufficient-data', () => {
    const ok = computeFullLoopHealth(
      baselineInput({ motorPoles: OK_POLES }),
    );
    expect(find(ok, 'MOTOR_POLES').status).toBe('pass');

    const unexpected = computeFullLoopHealth(
      baselineInput({
        motorPoles: {
          motorPoles: 12,
          expectedMotorPoles: 14,
          motorPolesStatus: 'unexpected-for-profile',
        },
      }),
    );
    expect(find(unexpected, 'MOTOR_POLES').status).toBe('caution');

    const unknown = computeFullLoopHealth(
      baselineInput({
        motorPoles: {
          motorPoles: 12,
          expectedMotorPoles: null,
          motorPolesStatus: 'unknown-profile',
        },
      }),
    );
    expect(find(unknown, 'MOTOR_POLES').status).toBe('insufficient-data');

    const missing = computeFullLoopHealth(
      baselineInput({
        motorPoles: {
          motorPoles: null,
          expectedMotorPoles: 14,
          motorPolesStatus: 'missing',
        },
      }),
    );
    expect(find(missing, 'MOTOR_POLES').status).toBe('insufficient-data');
  });

  it('aggregates: any fail fails; else insufficient-data dominates caution; else caution; else pass', () => {
    const allPass = computeFullLoopHealth(baselineInput());
    expect(allPass.status).toBe('pass');
    expect(allPass.aggressiveTuningAllowed).toBe(true);
    expect(allPass.scope).toBe('full-loop');

    const withCaution = computeFullLoopHealth(
      baselineInput({
        parse: { totalFrames: COUNT, malformedFrames: 10, otherIssueCount: 0 },
      }),
    );
    expect(withCaution.status).toBe('caution');
    expect(withCaution.aggressiveTuningAllowed).toBe(false);

    const withInsufficient = computeFullLoopHealth(baselineInput({ parse: null }));
    expect(withInsufficient.status).toBe('insufficient-data');
    expect(withInsufficient.aggressiveTuningAllowed).toBe(false);

    const withFail = computeFullLoopHealth(
      baselineInput({ motors: null }),
    );
    expect(withFail.status).toBe('insufficient-data');
  });

  it('is insufficient-data overall when the gyro stream is entirely missing', () => {
    const report = computeFullLoopHealth(
      baselineInput({ gyro: null, motors: null, throttle: null, parse: null }),
    );
    expect(report.status).toBe('insufficient-data');
    expect(find(report, 'GYRO_CLIPPING').status).toBe('insufficient-data');
    expect(find(report, 'VIBRATION').status).toBe('insufficient-data');
    expect(report.aggressiveTuningAllowed).toBe(false);
  });
});

describe('Mechanical Health: Stick-First scope is always insufficient-data', () => {
  it('contains only backup-derived checks and never allows aggressive tuning', () => {
    const report = buildStickFirstHealthReport(OK_POLES);
    expect(report.scope).toBe('stick-first');
    expect(report.status).toBe('insufficient-data');
    expect(report.aggressiveTuningAllowed).toBe(false);
    expect(report.checks).toHaveLength(1);
    expect(report.checks[0]!.code).toBe('MOTOR_POLES');
  });

  it('stays insufficient-data even when the MOTOR_POLES audit passes', () => {
    const report = buildStickFirstHealthReport(OK_POLES);
    expect(report.checks[0]!.status).toBe('pass');
    expect(report.status).toBe('insufficient-data');
  });
});
