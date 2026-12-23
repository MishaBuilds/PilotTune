import { describe, expect, it } from 'vitest';
import {
  clampStepDuration,
  Conductor,
  conductorPresetById,
  CONDUCTOR_PRESETS,
  formatChecklistText,
  formatConductorClock,
  type ConductorCue,
} from './conductor';

const RACE = conductorPresetById('race5');
const WHOOP = conductorPresetById('tinywhoop1s');

function runToFinish(conductor: Conductor, clock: { now: number }, jitter: readonly number[]): ConductorCue[] {
  const cues: ConductorCue[] = [];
  conductor.start();
  cues.push(...conductor.drainEvents());
  let i = 0;
  for (let guard = 0; guard < 10_000 && conductor.status === 'running'; guard += 1) {
    clock.now += (jitter[i % jitter.length] ?? 0.1) * 1000;
    i += 1;
    conductor.tick(clock.now);
    cues.push(...conductor.drainEvents());
  }
  return cues;
}

describe('Conductor presets', () => {
  it('keeps the documented 8 maneuvers in order between takeoff and disarm', () => {
    const ids = RACE.steps.map((step) => step.id);
    expect(ids).toEqual([
      'arm-takeoff',
      'hover',
      'slow-throttle-sweeps',
      'snap-rolls',
      'snap-flips',
      'yaw-spins',
      'punch-outs',
      'split-s',
      'land',
      'disarm-save',
    ]);
  });

  it('totals the advertised preset lengths', () => {
    const race = new Conductor(RACE);
    const whoop = new Conductor(WHOOP);
    expect(race.totalDurationSec).toBe(75);
    expect(whoop.totalDurationSec).toBe(55);
  });

  it('carries an explicit ceiling note for the indoor whoop preset', () => {
    expect(WHOOP.safetyNote).toContain('ceiling');
    expect(WHOOP.safetyNote).toContain('Punch-outs');
    expect(WHOOP.safetyNote).toContain('Split-S');
    expect(RACE.safetyNote).toBeNull();
    expect(CONDUCTOR_PRESETS).toHaveLength(2);
  });
});

describe('Conductor state machine', () => {
  it('runs from idle to finished with jittered ticks and one cue per event', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    const cues = runToFinish(conductor, clock, [0.137, 0.25, 0.08, 0.31, 0.19]);

    expect(conductor.status).toBe('finished');
    expect(conductor.progressPct).toBe(100);
    expect(conductor.totalElapsedSec).toBe(75);
    expect(cues.filter((cue) => cue.type === 'finished')).toHaveLength(1);

    const starts = cues.filter((cue) => cue.type === 'step_start');
    expect(starts.map((cue) => cue.stepId)).toEqual(RACE.steps.map((step) => step.id));

    for (const step of RACE.steps) {
      const ticks = cues
        .filter((cue) => cue.type === 'countdown_tick' && cue.stepId === step.id)
        .map((cue) => cue.countdownSec);
      expect(ticks).toEqual([3, 2, 1]);
    }
  });

  it('never repeats a countdown threshold on repeated or tiny ticks', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    conductor.start();
    conductor.drainEvents();

    clock.now = 2200;
    conductor.tick(clock.now);
    conductor.tick(clock.now);
    conductor.tick(clock.now + 1);
    clock.now += 1;
    conductor.tick(clock.now);

    const countdowns = conductor
      .drainEvents()
      .filter((cue) => cue.type === 'countdown_tick')
      .map((cue) => cue.countdownSec);
    expect(countdowns).toEqual([3]);
  });

  it('emits each crossed threshold once when one jittered tick skips ahead', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    conductor.start();
    conductor.drainEvents();

    clock.now = 2200;
    conductor.tick(clock.now);
    const first = conductor
      .drainEvents()
      .filter((cue) => cue.type === 'countdown_tick')
      .map((cue) => cue.countdownSec);
    expect(first).toEqual([3]);

    clock.now = 4200;
    conductor.tick(clock.now);
    const crossed = conductor
      .drainEvents()
      .filter((cue) => cue.type === 'countdown_tick')
      .map((cue) => cue.countdownSec);
    expect(crossed).toEqual([2, 1]);

    clock.now = 4500;
    conductor.tick(clock.now);
    expect(conductor.drainEvents().filter((cue) => cue.type === 'countdown_tick')).toEqual([]);
  });

  it('pauses and resumes without counting the paused wall time', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    conductor.start();
    clock.now = 2000;
    conductor.tick(clock.now);
    conductor.pause();
    expect(conductor.status).toBe('paused');

    clock.now = 12_000;
    conductor.tick(clock.now);
    expect(conductor.totalElapsedSec).toBe(2);

    conductor.resume();
    clock.now = 13_000;
    conductor.tick(clock.now);
    expect(conductor.totalElapsedSec).toBe(3);
  });

  it('supports skip, prev, restart, and stop', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    conductor.start();
    conductor.drainEvents();
    conductor.skip();
    expect(conductor.stepIndex).toBe(1);
    conductor.prev();
    expect(conductor.stepIndex).toBe(0);
    expect(conductor.totalElapsedSec).toBe(0);

    conductor.skip();
    conductor.restart();
    expect(conductor.stepIndex).toBe(0);
    expect(conductor.status).toBe('running');

    conductor.drainEvents();
    conductor.stop();
    expect(conductor.status).toBe('idle');
    expect(conductor.stepIndex).toBe(0);
    expect(conductor.drainEvents().map((cue) => cue.type)).toEqual(['stopped']);
  });

  it('skipping the last step finishes exactly once', () => {
    const clock = { now: 0 };
    const conductor = new Conductor(RACE, { now: () => clock.now });
    conductor.start();
    for (let i = 0; i < RACE.steps.length - 1; i += 1) conductor.skip();
    expect(conductor.stepIndex).toBe(RACE.steps.length - 1);
    conductor.drainEvents();
    conductor.skip();
    const events = conductor.drainEvents().map((cue) => cue.type);
    expect(events).toEqual(['finished']);
    expect(conductor.status).toBe('finished');
  });

  it('clamps non-finite durations to the safe minimum', () => {
    expect(clampStepDuration(Number.NaN, 4)).toBe(4);
    expect(clampStepDuration(Number.POSITIVE_INFINITY, 4)).toBe(4);
    expect(clampStepDuration(-5, 4)).toBe(4);
    expect(clampStepDuration(2.46, 1)).toBe(2.5);

    const conductor = new Conductor(RACE);
    conductor.setStepDuration(0, Number.NaN);
    expect(conductor.durationsSec[0]).toBe(RACE.steps[0]?.minSec);
    conductor.setStepDuration(0, 0);
    expect(conductor.durationsSec[0]).toBe(RACE.steps[0]?.minSec);
    conductor.setStepDuration(99, 10);
    expect(conductor.durationsSec).toHaveLength(RACE.steps.length);
  });

  it('formats the clock and the pocket checklist', () => {
    expect(formatConductorClock(0)).toBe('0:00');
    expect(formatConductorClock(75)).toBe('1:15');
    expect(formatConductorClock(Number.NaN)).toBe('0:00');

    const text = formatChecklistText(RACE);
    expect(text).toContain('5" Race (~75s)');
    expect(text).toContain('Total: 1:15');
    for (const step of RACE.steps) expect(text).toContain(step.label);
    expect(text).toContain('Full Loop');

    const whoopText = formatChecklistText(WHOOP);
    expect(whoopText).toContain('Safety:');
    expect(whoopText).toContain('ceiling');
  });
});
