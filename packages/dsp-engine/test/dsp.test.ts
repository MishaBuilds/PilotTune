import { describe, expect, it } from 'vitest';

import { computeDspReport } from '../src/dsp.js';
import {
  buildGyro,
  buildSetpoint,
  buildThrottle,
  confirmedSegment,
  rbs,
  simulateFirstOrder,
  uniformTimes,
} from './synth.js';

const FS = 1000;

function threeGroupFixture(): {
  gyro: ReturnType<typeof buildGyro>;
  setpoint: ReturnType<typeof buildSetpoint>;
  throttle: ReturnType<typeof buildThrottle>;
  segments: readonly ReturnType<typeof confirmedSegment>[];
} {
  const count = Math.round(7.68 * FS);
  const timeS = uniformTimes(count, FS);
  const roll = new Float64Array(count);
  const x = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const t = timeS[i]!;
    // A 250 Hz tone exists only inside the Punch-outs segment.
    if (t >= 2.56 && t < 5.12) {
      roll[i] = 200 * Math.sin(2 * Math.PI * 250 * t);
    }
    // Setpoint square excitation across the whole timeline.
    x[i] = Math.floor(i / 100) % 2 === 0 ? 400 : -400;
  }
  const flat = new Float64Array(count);
  return {
    gyro: buildGyro(timeS, [roll, flat, flat], { fullScaleDps: 2000 }),
    setpoint: buildSetpoint(timeS, x, flat, flat),
    throttle: buildThrottle(timeS, new Float64Array(count).fill(0.5)),
    segments: [
      confirmedSegment('hover-seg', 'hover', 0, 2.56),
      confirmedSegment('punch-seg', 'punch-outs', 2.56, 5.12),
      confirmedSegment('splits-seg', 'split-s', 5.12, 7.68),
    ],
  };
}

describe('DspReport: grouping invariants (docs/03 section 8)', () => {
  it('returns disabled NO_CONFIRMED_SEGMENTS when the group has no confirmed segments', () => {
    const report = computeDspReport({
      group: 'hover',
      gyro: null,
      setpoint: null,
      throttle: null,
      confirmedSegments: [],
    });
    expect(report.group).toBe('hover');
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toEqual(['NO_CONFIRMED_SEGMENTS']);
    expect(report.fftFiltered).toBeNull();
    expect(report.stepResponse).toBeNull();
  });

  it('never computes a maneuver group from unconfirmed heuristic segments', () => {
    const parts = threeGroupFixture();
    const unconfirmedOnly = [
      {
        ...confirmedSegment('hint', 'hover', 0, 2.56),
        confirmedByPilot: false,
        suggestedByHeuristic: true,
        heuristicConfidence: 0.9,
      },
    ];
    const report = computeDspReport({
      group: 'hover',
      gyro: parts.gyro,
      setpoint: parts.setpoint,
      throttle: parts.throttle,
      confirmedSegments: unconfirmedOnly,
    });
    expect(report.quality.status).toBe('disabled');
    expect(report.quality.reasons).toContain('NO_CONFIRMED_SEGMENTS');
  });

  it('never pools Hover, Punch-outs, and Split-S windows', () => {
    const parts = threeGroupFixture();
    const hover = computeDspReport({
      group: 'hover',
      gyro: parts.gyro,
      setpoint: parts.setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    const punch = computeDspReport({
      group: 'punch-outs',
      gyro: parts.gyro,
      setpoint: parts.setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    const splits = computeDspReport({
      group: 'split-s',
      gyro: parts.gyro,
      setpoint: parts.setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    const hoverRms = hover.fftFiltered!.axes.roll!.bandRmsDps!;
    const punchRms = punch.fftFiltered!.axes.roll!.bandRmsDps!;
    const splitsRms = splits.fftFiltered!.axes.roll!.bandRmsDps!;
    expect(punchRms).toBeGreaterThan(100);
    expect(hoverRms).toBeLessThan(1e-6);
    expect(splitsRms).toBeLessThan(1e-6);
    // Exact window counts per group: 5 windows of 512 samples each.
    expect(hover.fftFiltered!.segmentSamples).toBe(5 * 512);
    expect(punch.fftFiltered!.segmentSamples).toBe(5 * 512);
    expect(splits.fftFiltered!.segmentSamples).toBe(5 * 512);
  });

  it('scopes step-response windows to the selected group', () => {
    const parts = threeGroupFixture();
    // A plant-consistent gyro: the tone fixture cannot drive deconvolution.
    const count = parts.gyro.timeS.length;
    const x = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      x[i] = Math.floor(i / 100) % 2 === 0 ? 400 : -400;
    }
    const y = simulateFirstOrder(x, FS, 0.02, 30);
    const flat = new Float64Array(count);
    const gyro = buildGyro(parts.gyro.timeS, [y, flat, flat], {
      fullScaleDps: 2000,
    });
    const setpoint = buildSetpoint(parts.gyro.timeS, x, flat, flat);
    const hover = computeDspReport({
      group: 'hover',
      gyro,
      setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    const splits = computeDspReport({
      group: 'split-s',
      gyro,
      setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    // Each group computes its own windows inside its confirmed segment.
    expect(hover.stepResponse!.axes.roll!.delayMs!).toBeGreaterThan(15);
    expect(hover.stepResponse!.axes.roll!.delayMs!).toBeLessThan(60);
    expect(splits.stepResponse!.axes.roll!.delayMs!).toBeGreaterThan(15);
    expect(splits.stepResponse!.axes.roll!.delayMs!).toBeLessThan(60);
  });

  it('the all group spans every confirmed segment and stays separate', () => {
    const parts = threeGroupFixture();
    const all = computeDspReport({
      group: 'all',
      gyro: parts.gyro,
      setpoint: parts.setpoint,
      throttle: parts.throttle,
      confirmedSegments: parts.segments,
    });
    expect(all.fftFiltered!.segmentSamples).toBe(15 * 512);
    const allRms = all.fftFiltered!.axes.roll!.bandRmsDps!;
    // The pooled all-group carries 1/3 of the windows with the punch tone.
    expect(allRms).toBeGreaterThan(15);
  });

  it('aggregates quality across sub-reports without inventing results', () => {
    const timeS = uniformTimes(Math.round(5 * FS), FS);
    // Excite all three axes so every axis has accepted windows.
    const xRoll = rbs(timeS.length, 11, 400);
    const xPitch = rbs(timeS.length, 12, 400);
    const xYaw = rbs(timeS.length, 13, 400);
    const gyroAxes = [
      simulateFirstOrder(xRoll, FS, 0.02, 30),
      simulateFirstOrder(xPitch, FS, 0.02, 30),
      simulateFirstOrder(xYaw, FS, 0.02, 30),
    ];
    const gyro = buildGyro(timeS, gyroAxes, { fullScaleDps: 2000 });
    const setpoint = buildSetpoint(timeS, xRoll, xPitch, xYaw);
    const throttle = buildThrottle(timeS, new Float64Array(timeS.length).fill(0.5));
    const segments = [confirmedSegment('seg', 'punch-outs', 0, 5)];
    const report = computeDspReport({
      group: 'punch-outs',
      gyro,
      setpoint,
      throttle,
      confirmedSegments: segments,
    });
    expect(report.quality.status).toBe('ok');
    expect(report.quality.reasons).toHaveLength(0);
    expect(report.fftFiltered).not.toBeNull();
    expect(report.stepResponse).not.toBeNull();
  });
});
