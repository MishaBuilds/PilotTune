/**
 * Stream-building glue tests: interleaved gyro layout, rcCommand order,
 * timeS conversion, the PilotTune-SYNTH-1 scale policy (verified by
 * construction for the synthetic family only), and transfer-buffer dedup.
 */
import type { BlackboxFrameBatch, BlackboxLogHeader } from '@pilottune/bb-parser';
import { describe, expect, it } from 'vitest';
import {
  buildLogStreams,
  buildSessionStreams,
  buildStickDeflection,
  collectStreamBuffers,
  resolveGyroFullScaleDps,
  resolveMotorScale,
  resolveRcCommandScale,
} from './streams.js';

function makeBatch(
  startIndex: number,
  timeUs: readonly number[],
  columns: Readonly<Record<string, readonly number[]>>,
): BlackboxFrameBatch {
  return {
    startIndex,
    frameCount: timeUs.length,
    timeUs: Float64Array.from(timeUs),
    columns: Object.fromEntries(
      Object.entries(columns).map(([name, values]) => [name, Float64Array.from(values)]),
    ),
  };
}

const SYNTH_HEADERS: Readonly<Record<string, string>> = {
  Product: 'Betaflight',
  'Firmware revision': 'Betaflight 2026.12.0',
  'Log format': 'PilotTune-SYNTH-1',
  rc_full_scale: '500',
  throttle_min: '1000',
  throttle_max: '2000',
  gyro_full_scale_dps: '2000',
  motor_min: '1000',
  motor_max: '2000',
};

const FOREIGN_HEADERS: Readonly<Record<string, string>> = {
  Product: 'Betaflight',
  'Firmware revision': 'Betaflight 4.5.0',
};

function makeHeader(rawHeaders: Readonly<Record<string, string>>): BlackboxLogHeader {
  return {
    version: { family: '2026.12+', raw: 'Betaflight 2026.12.0', major: 2026, minor: 12, patch: 0 },
    rawVersion: 'Betaflight 2026.12.0',
    identity: { craftName: 'PT-SYN', buildDate: '2026-12-01T09:00:00Z', gitHash: 'abc1234' },
    firmwareName: 'Betaflight',
    boardInfo: 'PT-SIM',
    rawHeaders,
    fieldNames: ['time'],
  };
}

function synthBatches(): BlackboxFrameBatch[] {
  return [
    makeBatch(
      0,
      [0, 500, 1000],
      {
        'rcCommand[0]': [10, 10, 20],
        'rcCommand[1]': [-10, -10, -20],
        'rcCommand[2]': [5, 5, 6],
        'rcCommand[3]': [1500, 1500, 1400],
        'setpoint[0]': [50, 55, 60],
        'setpoint[1]': [-50, -55, -60],
        'setpoint[2]': [25, 27, 30],
        'gyroADC[0]': [45, 46, 54],
        'gyroADC[1]': [-45, -46, -54],
        'gyroADC[2]': [22, 23, 27],
        'motor[0]': [1500, 1500, 1400],
        'motor[1]': [1512, 1508, 1392],
        'motor[2]': [1505, 1505, 1405],
        'motor[3]': [1491, 1495, 1395],
      },
    ),
    makeBatch(
      3,
      [1500, 2000],
      {
        'rcCommand[0]': [20, 0],
        'rcCommand[1]': [-20, 0],
        'rcCommand[2]': [6, 0],
        'rcCommand[3]': [1400, 1300],
        'setpoint[0]': [65, 0],
        'setpoint[1]': [-65, 0],
        'setpoint[2]': [33, 0],
        'gyroADC[0]': [58, 0],
        'gyroADC[1]': [-58, 0],
        'gyroADC[2]': [29, 0],
        'motor[0]': [1400, 1300],
        'motor[1]': [1392, 1292],
        'motor[2]': [1405, 1305],
        'motor[3]': [1395, 1295],
      },
    ),
  ];
}

describe('scale policy ([VERIFY] V-8)', () => {
  it('builds a verified scale only for the PilotTune-SYNTH-1 family', () => {
    const scale = resolveRcCommandScale(SYNTH_HEADERS);
    expect(scale).not.toBeNull();
    expect(scale?.verified).toBe(true);
    expect(scale?.source).toBe('verified-adapter');
    expect(scale?.rollFullScale).toBe(500);
    expect(scale?.throttleMin).toBe(1000);
    expect(scale?.throttleMax).toBe(2000);
  });

  it('foreign or absent Log format yields null scales, never guesses', () => {
    expect(resolveRcCommandScale(FOREIGN_HEADERS)).toBeNull();
    expect(resolveRcCommandScale({})).toBeNull();
    expect(resolveGyroFullScaleDps(FOREIGN_HEADERS)).toBeNull();
    expect(resolveMotorScale(FOREIGN_HEADERS)).toBeNull();
  });

  it('rejects non-finite or inverted scale headers', () => {
    expect(
      resolveRcCommandScale({
        'Log format': 'PilotTune-SYNTH-1',
        rc_full_scale: '0',
        throttle_min: '2000',
        throttle_max: '1000',
      }),
    ).toBeNull();
  });
});

describe('buildLogStreams', () => {
  const streams = buildLogStreams(synthBatches(), makeHeader(SYNTH_HEADERS));

  it('converts timeUs to seconds across batch boundaries', () => {
    expect(Array.from(streams.timeS)).toEqual([0, 0.0005, 0.001, 0.0015, 0.002]);
  });

  it('keeps rcCommand order and applies the verified scale', () => {
    expect(Array.from(streams.rc.rcRoll)).toEqual([10, 10, 20, 20, 0]);
    expect(Array.from(streams.rc.rcPitch)).toEqual([-10, -10, -20, -20, 0]);
    expect(Array.from(streams.rc.rcYaw)).toEqual([5, 5, 6, 6, 0]);
    expect(Array.from(streams.rc.rcThrottle)).toEqual([1500, 1500, 1400, 1400, 1300]);
    expect(streams.rcScale?.verified).toBe(true);
  });

  it('interleaves gyro axes at 3i, 3i+1, 3i+2 with length 3N', () => {
    const gyro = streams.gyro;
    expect(gyro).not.toBeNull();
    expect(gyro?.gyroDps.length).toBe(15);
    expect(gyro?.gyroDps[3 * 2]).toBe(54); // roll of sample 2
    expect(gyro?.gyroDps[3 * 2 + 1]).toBe(-54); // pitch of sample 2
    expect(gyro?.gyroDps[3 * 4 + 2]).toBe(0); // yaw of sample 4
    expect(gyro?.unfilteredGyroDps).toBeNull();
    expect(gyro?.fullScaleDps).toBe(2000);
    expect(gyro?.scaleSource).toBe('verified-adapter');
  });

  it('normalizes motors only with the verified synthetic scale', () => {
    const motors = streams.motors;
    expect(motors).not.toBeNull();
    expect(motors?.motors).toHaveLength(4);
    expect(motors?.motors[0]?.[0]).toBeCloseTo(0.5, 5);
    const foreign = buildLogStreams(synthBatches(), makeHeader(FOREIGN_HEADERS));
    expect(foreign.motors).toBeNull();
    expect(foreign.throttle).toBeNull();
    expect(foreign.rcScale).toBeNull();
  });

  it('carries setpoint columns in deg/s body frame', () => {
    expect(Array.from(streams.setpoint?.rollDps ?? [])).toEqual([50, 55, 60, 65, 0]);
  });

  it('exposes raw vbat and current columns, null when absent', () => {
    expect(streams.vbat).toBeNull();
    expect(streams.current).toBeNull();
    const withPower = buildLogStreams(
      [
        makeBatch(0, [0, 500], {
          'rcCommand[0]': [0, 0],
          'rcCommand[1]': [0, 0],
          'rcCommand[2]': [0, 0],
          'rcCommand[3]': [1000, 2000],
          vbatLatest: [1680, 1500],
          amperageLatest: [120, 500],
        }),
      ],
      makeHeader(SYNTH_HEADERS),
    );
    expect(withPower.vbat?.source).toBe('vbatLatest');
    expect(Array.from(withPower.vbat?.raw ?? [])).toEqual([1680, 1500]);
    expect(withPower.current?.source).toBe('amperageLatest');
    expect(Array.from(withPower.current?.raw ?? [])).toEqual([120, 500]);
  });

  it('builds a session view by packing its slice from offset zero', () => {
    const second = buildSessionStreams(synthBatches(), makeHeader(SYNTH_HEADERS), {
      index: 1,
      startIndex: 3,
      frameCount: 2,
      firstTimeUs: 1500,
      lastTimeUs: 2000,
      sampleRateHz: 2000,
      maxThrottle: 1400,
      minVbat: null,
      maxGyro: 58,
    });
    expect(Array.from(second.timeS)).toEqual([0.0015, 0.002]);
    expect(Array.from(second.rc.rcRoll)).toEqual([20, 0]);
    expect(second.gyro?.gyroDps.length).toBe(6);
  });

  it('collectStreamBuffers deduplicates the shared timeS buffer', () => {
    const buffers = collectStreamBuffers(streams);
    const unique = new Set(buffers);
    expect(unique.size).toBe(buffers.length);
    // shared timeS + rc copy timeS + 4 rc + 3 setpoint + 1 gyro +
    // 1 throttle + 4 motors = 15.
    expect(buffers.length).toBe(15);
  });
});

describe('buildStickDeflection', () => {
  const timeUs = [0, 1000, 2000, 3000];
  const rc = (throttle: number): Record<string, readonly number[]> => ({
    'rcCommand[0]': [250, 250, 250, 250],
    'rcCommand[1]': [250, 250, 250, 250],
    'rcCommand[2]': [250, 250, 250, 250],
    'rcCommand[3]': [throttle, throttle, throttle, throttle],
  });

  it('needs a verified rc scale; unverified rcCommand yields null', () => {
    const verified = buildLogStreams([makeBatch(0, timeUs, rc(1500))], makeHeader(SYNTH_HEADERS));
    const histogram = buildStickDeflection(verified);
    expect(histogram).not.toBeNull();
    expect(histogram?.zones.midPct).toBeCloseTo(100, 9);
    const unverified = buildLogStreams([makeBatch(0, timeUs, rc(1500))], makeHeader(FOREIGN_HEADERS));
    expect(buildStickDeflection(unverified)).toBeNull();
  });

  it('ignores rcCommand[3]: throttle is post-curve, not a stick deflection', () => {
    const low = buildLogStreams([makeBatch(0, timeUs, rc(1000))], makeHeader(SYNTH_HEADERS));
    const high = buildLogStreams([makeBatch(0, timeUs, rc(2000))], makeHeader(SYNTH_HEADERS));
    expect(buildStickDeflection(low)).toEqual(buildStickDeflection(high));
  });
});
