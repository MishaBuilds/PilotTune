/**
 * PR-19 trainer engine tests: deterministic runs, honest rates, zero-safety.
 */
import { describe, expect, it } from 'vitest';
import type { QuadStickFrame } from '@pilottune/stick-capture';
import {
  createTrainer,
  exerciseTarget,
  findExercise,
  TRAINER_EXERCISES,
  type TrainerExerciseId,
  type TrainerSnapshot,
} from './trainer';

const DT = 0.01;

function frameAt(id: TrainerExerciseId, t: number): QuadStickFrame {
  const target = exerciseTarget(id, t);
  return { roll: target.roll, pitch: target.pitch, yaw: target.yaw, throttle: target.throttle };
}

function runUntilDone(id: TrainerExerciseId, input: (t: number) => QuadStickFrame): TrainerSnapshot {
  const trainer = createTrainer();
  trainer.start(id);
  const duration = findExercise(id).durationS;
  let elapsed = 0;
  let snapshot = trainer.step(0, input(0));
  while (snapshot.state === 'running' && elapsed < duration + 1) {
    elapsed = Math.min(duration, elapsed + DT);
    snapshot = trainer.step(DT, input(elapsed));
  }
  return snapshot;
}

describe('trainer exercises', () => {
  it('has six short exercises with positive durations', () => {
    expect(TRAINER_EXERCISES).toHaveLength(6);
    for (const exercise of TRAINER_EXERCISES) {
      expect(exercise.durationS).toBeGreaterThan(0);
      expect(exercise.zone).toBeGreaterThan(0);
    }
  });

  for (const exercise of TRAINER_EXERCISES) {
    it(`${exercise.id}: perfect tracking gives high in-zone share and low RMS`, () => {
      const final = runUntilDone(exercise.id, (t) => frameAt(exercise.id, t));
      expect(final.state).toBe('finished');
      expect(final.inZonePct).toBeGreaterThan(99);
      expect(final.rms).toBeLessThan(1e-9);
    });
  }

  it('constant miss gives a low in-zone share', () => {
    const miss: QuadStickFrame = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 };
    const snap = runUntilDone('snap-stops', () => miss);
    expect(snap.inZonePct).toBeLessThan(10);
    expect(snap.rms).toBeGreaterThan(0.3);
    const center = runUntilDone('center-hold', () => ({ ...miss, roll: 1 }));
    expect(center.inZonePct).toBe(0);
  });

  it('snap-stops target really jumps between sides', () => {
    const t0 = exerciseTarget('snap-stops', 0.5);
    const t1 = exerciseTarget('snap-stops', 2.5);
    expect(Math.hypot(t0.roll - t1.roll, t0.pitch - t1.pitch)).toBeGreaterThan(0.5);
  });
});

describe('trainer timebase', () => {
  it('dt = 0 changes nothing and records no sample', () => {
    const trainer = createTrainer();
    trainer.start('center-hold');
    const before = trainer.step(DT, frameAt('center-hold', DT));
    const after = trainer.step(0, frameAt('center-hold', DT));
    expect(after.exerciseElapsedS).toBe(before.exerciseElapsedS);
    expect(after.rms).toBe(before.rms);
    expect(trainer.captureStream().timeS).toHaveLength(1);
  });

  it('non-finite dt is ignored', () => {
    const trainer = createTrainer();
    trainer.start('center-hold');
    trainer.step(DT, frameAt('center-hold', DT));
    const after = trainer.step(Number.NaN, frameAt('center-hold', DT));
    expect(after.exerciseElapsedS).toBeCloseTo(DT, 12);
  });

  it('jittered dt keeps metrics finite and high for perfect input', () => {
    const dts = [0.016, 0.001, 0.033, 0.007, 0.021, 0.004];
    const trainer = createTrainer();
    trainer.start('center-hold');
    let elapsed = 0;
    let snapshot = trainer.step(0, frameAt('center-hold', 0));
    for (let i = 0; i < 600 && snapshot.state === 'running'; i++) {
      const dt = dts[i % dts.length] as number;
      elapsed += dt;
      snapshot = trainer.step(dt, frameAt('center-hold', elapsed));
    }
    expect(Number.isFinite(snapshot.rms)).toBe(true);
    expect(snapshot.inZonePct).toBeGreaterThan(99);
  });
});

describe('trainer capture', () => {
  it('records a RawStickStream with honest poll vs unique-update rates', () => {
    const trainer = createTrainer();
    trainer.start('center-hold');
    // 1000 polls per second, one axis change every 10 polls (100 Hz device).
    for (let i = 1; i <= 2000; i++) {
      const value = Math.floor(i / 10) / 100;
      trainer.step(0.001, { roll: value, pitch: 0, yaw: 0, throttle: 0.5 });
    }
    const stream = trainer.captureStream();
    expect(stream.kind).toBe('raw-stick');
    expect(stream.timebase.sampleRateHz).toBeGreaterThan(900);
    const updateRate = stream.timebase.effectiveRxRateHz;
    expect(updateRate).not.toBeNull();
    expect(updateRate ?? 0).toBeLessThan(150);
    expect(updateRate ?? 0).toBeGreaterThan(80);
  });

  it('keeps zero as zero for every axis and throttle', () => {
    const trainer = createTrainer();
    trainer.start('center-hold');
    for (let i = 0; i < 100; i++) {
      trainer.step(DT, { roll: 0, pitch: 0, yaw: 0, throttle: 0 });
    }
    const stream = trainer.captureStream();
    expect(stream.roll.every((value) => value === 0)).toBe(true);
    expect(stream.pitch.every((value) => value === 0)).toBe(true);
    expect(stream.yaw.every((value) => value === 0)).toBe(true);
    expect(stream.throttle.every((value) => value === 0)).toBe(true);
  });

  it('is deterministic for the same input sequence', () => {
    const run = (): number[] => {
      const trainer = createTrainer();
      trainer.start('throttle-sweep');
      for (let i = 0; i < 200; i++) trainer.step(DT, frameAt('throttle-sweep', i * DT));
      const stream = trainer.captureStream();
      return Array.from(stream.throttle);
    };
    expect(run()).toEqual(run());
  });

  it('pauses and resumes without scoring paused time', () => {
    const trainer = createTrainer();
    trainer.start('center-hold');
    trainer.step(DT, frameAt('center-hold', DT));
    trainer.pause();
    const paused = trainer.step(DT, { roll: 1, pitch: 1, yaw: 1, throttle: 1 });
    expect(paused.exerciseElapsedS).toBeCloseTo(DT, 12);
    trainer.resume();
    const resumed = trainer.step(DT, frameAt('center-hold', 2 * DT));
    expect(resumed.exerciseElapsedS).toBeCloseTo(2 * DT, 12);
  });
});
