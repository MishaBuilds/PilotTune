/**
 * docs/04 §4.7 Roll+Yaw under camera_angle — [VERIFY] V-7 (derived from
 * first principles, not validated against simulation or signed real logs).
 * Covers basis orthonormality, norm preservation, the pure-camera-roll
 * inverse, provenance, and every missing/invalid angle state.
 */
import { describe, expect, it } from 'vitest';
import {
  applyCameraTransform,
  computePilotMetrics,
  type BlackboxRcCommandStream,
} from '../src/index.js';
import {
  VERIFIED_SCALE,
  makeBlackboxStream,
  makeSetpointStream,
  segment,
  uniformTimes,
} from './helpers/streams.js';

function fullLoopBase(): BlackboxRcCommandStream {
  const times = uniformTimes(200, 2);
  const data = {
    timeS: times,
    rcRoll: times.map(() => 150),
    rcPitch: times.map(() => 0),
    rcYaw: times.map(() => 0),
    rcThrottle: times.map(() => 1500),
  };
  return makeBlackboxStream(data, VERIFIED_SCALE);
}

function constantSetpoint(rollDps: number, yawDps: number) {
  const times = uniformTimes(200, 2);
  return makeSetpointStream(times, times.map(() => rollDps), times.map(() => 0), times.map(() => yawDps));
}

describe('camera transform math ([VERIFY] V-7 convention)', () => {
  it('alpha = 0 is the identity', () => {
    const cam = applyCameraTransform(100, 50, 0);
    expect(cam.pCam).toBeCloseTo(100, 10);
    expect(cam.rCam).toBeCloseTo(50, 10);
  });

  it('alpha = 45: p_cam = (p - r)/sqrt(2), r_cam = (p + r)/sqrt(2)', () => {
    const cam = applyCameraTransform(100, 50, 45);
    expect(cam.pCam).toBeCloseTo(50 / Math.sqrt(2), 8);
    expect(cam.rCam).toBeCloseTo(150 / Math.sqrt(2), 8);
  });

  it('alpha = 90: p_cam = -r, r_cam = p', () => {
    const cam = applyCameraTransform(100, 50, 90);
    expect(cam.pCam).toBeCloseTo(-50, 8);
    expect(cam.rCam).toBeCloseTo(100, 8);
  });

  it('basis is orthonormal: norms are preserved for arbitrary body rates', () => {
    const cases: Array<[number, number, number]> = [
      [1, 2, 3],
      [-5, 0.5, 2.2],
      [100, -300, 45],
    ];
    for (const [p, q, r] of cases) {
      for (const alpha of [0, 45, 60, 90]) {
        const cam = applyCameraTransform(p, r, alpha);
        const normCam = cam.pCam * cam.pCam + q * q + cam.rCam * cam.rCam;
        const normBody = p * p + q * q + r * r;
        expect(normCam).toBeCloseTo(normBody, 8);
      }
    }
  });

  it('pure camera roll inverts: body (p, r) = (c*K, -s*K) gives (p_cam, r_cam) = (K, 0)', () => {
    const K = 200;
    const alpha = 30;
    const rad = (alpha * Math.PI) / 180;
    const body = applyCameraTransform(Math.cos(rad) * K, -Math.sin(rad) * K, alpha);
    expect(body.pCam).toBeCloseTo(K, 8);
    expect(body.rCam).toBeCloseTo(0, 8);
  });
});

describe('docs/04 §4.7 CameraRollYawMetric states', () => {
  it('constant setpoint: P95 outputs equal the constant camera rates', () => {
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream: fullLoopBase(),
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: constantSetpoint(100, 50),
      cameraAngle: { deg: 45, source: 'cli-backup' },
    });
    const cam = metrics.cameraRollYaw;
    expect(cam).not.toBeNull();
    expect(cam?.cameraAngleDeg).toBe(45);
    expect(cam?.angleSource).toBe('cli-backup');
    expect(cam?.rollCamAbsP95Dps).toBeCloseTo(50 / Math.sqrt(2), 2);
    expect(cam?.yawCamAbsP95Dps).toBeCloseTo(150 / Math.sqrt(2), 2);
    expect(cam?.quality.status).toBe('ok');
  });

  it('camera_angle = 0 is valid with provenance kept (never null, never replaced)', () => {
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream: fullLoopBase(),
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: constantSetpoint(100, 50),
      cameraAngle: { deg: 0, source: 'user' },
    });
    const cam = metrics.cameraRollYaw;
    expect(cam?.cameraAngleDeg).toBe(0);
    expect(cam?.angleSource).toBe('user');
    expect(cam?.rollCamAbsP95Dps).toBeCloseTo(100, 2);
    expect(cam?.yawCamAbsP95Dps).toBeCloseTo(50, 2);
  });

  it('missing angle -> disabled metric object with nulls and MISSING_CAMERA_ANGLE', () => {
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream: fullLoopBase(),
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: constantSetpoint(100, 50),
      cameraAngle: null,
    });
    expect(metrics.cameraRollYaw).toEqual({
      cameraAngleDeg: null,
      angleSource: null,
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: { status: 'disabled', reasons: ['MISSING_CAMERA_ANGLE'] },
    });
  });

  it('out-of-range or non-finite angle -> INVALID_CAMERA_ANGLE with nulls', () => {
    for (const deg of [91, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const metrics = computePilotMetrics({
        mode: 'full-loop',
        stream: fullLoopBase(),
        segments: [segment('s1', 'hover', 0, 2, true)],
        setpoint: constantSetpoint(100, 50),
        cameraAngle: { deg, source: 'user' },
      });
      expect(metrics.cameraRollYaw).toEqual({
        cameraAngleDeg: null,
        angleSource: null,
        rollCamAbsP95Dps: null,
        yawCamAbsP95Dps: null,
        quality: { status: 'disabled', reasons: ['INVALID_CAMERA_ANGLE'] },
      });
    }
  });

  it('no SetpointStream -> cameraRollYaw is null (Stick-First and Full Loop)', () => {
    const fullLoop = computePilotMetrics({
      mode: 'full-loop',
      stream: fullLoopBase(),
      segments: [segment('s1', 'hover', 0, 2, true)],
      setpoint: null,
      cameraAngle: { deg: 30, source: 'cli-backup' },
    });
    expect(fullLoop.cameraRollYaw).toBeNull();
  });

  it('no confirmed segments -> disabled NO_CONFIRMED_SEGMENTS, angle kept', () => {
    const metrics = computePilotMetrics({
      mode: 'full-loop',
      stream: fullLoopBase(),
      segments: [segment('s1', 'hover', 0, 2, false)],
      setpoint: constantSetpoint(100, 50),
      cameraAngle: { deg: 45, source: 'cli-backup' },
    });
    expect(metrics.cameraRollYaw).toEqual({
      cameraAngleDeg: 45,
      angleSource: 'cli-backup',
      rollCamAbsP95Dps: null,
      yawCamAbsP95Dps: null,
      quality: { status: 'disabled', reasons: ['NO_CONFIRMED_SEGMENTS'] },
    });
  });

  it('alpha = 60 and 90 metric outputs follow the transform exactly', () => {
    const cases: Array<[number, number, number]> = [
      [60, Math.abs((Math.cos((60 * Math.PI) / 180) * 100 - Math.sin((60 * Math.PI) / 180) * 50)), Math.abs((Math.sin((60 * Math.PI) / 180) * 100 + Math.cos((60 * Math.PI) / 180) * 50))],
      [90, 50, 100],
    ];
    for (const [alpha, expectedRoll, expectedYaw] of cases) {
      const metrics = computePilotMetrics({
        mode: 'full-loop',
        stream: fullLoopBase(),
        segments: [segment('s1', 'hover', 0, 2, true)],
        setpoint: constantSetpoint(100, 50),
        cameraAngle: { deg: alpha, source: 'cli-backup' },
      });
      expect(metrics.cameraRollYaw?.rollCamAbsP95Dps).toBeCloseTo(expectedRoll, 2);
      expect(metrics.cameraRollYaw?.yawCamAbsP95Dps).toBeCloseTo(expectedYaw, 2);
    }
  });
});
