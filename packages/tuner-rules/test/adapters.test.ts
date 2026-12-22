import { describe, expect, it } from 'vitest';
import {
  bf2025Adapter,
  bf2026Adapter,
  bf45Adapter,
} from '../src/index.js';
import { makeBackup } from './helpers.js';

/**
 * docs/03 section 2.1 D-term alias mapping: BF 4.5 baseD = d_min_*, peakD =
 * d_*; BF 2025.12+ / 2026.12+ baseD = d_*, peakD = d_max_*. Never swapped.
 * Partial D: one present side keeps its DTermSettings with the other null.
 */
describe('adapters: D-term alias matrix across families', () => {
  it('BF 4.5 maps d_min_roll to baseD and d_roll to peakD', () => {
    const backup = makeBackup(['set d_min_roll = 32', 'set d_roll = 40'], '4.5');
    const d = bf45Adapter.readD(backup, 'roll');
    expect(d).not.toBeNull();
    expect(d?.baseD?.key).toBe('d_min_roll');
    expect(d?.baseD?.value).toBe(32);
    expect(d?.peakD?.key).toBe('d_roll');
    expect(d?.peakD?.value).toBe(40);
  });

  it('BF 4.5 never swaps: d_roll is peak, not base', () => {
    const backup = makeBackup(['set d_roll = 40'], '4.5');
    const d = bf45Adapter.readD(backup, 'roll');
    expect(d?.baseD).toBeNull();
    expect(d?.peakD?.value).toBe(40);
  });

  it('BF 2025.12 maps d_roll to baseD and d_max_roll to peakD', () => {
    const backup = makeBackup(['set d_roll = 32', 'set d_max_roll = 40'], '2025.12');
    const d = bf2025Adapter.readD(backup, 'roll');
    expect(d?.baseD?.key).toBe('d_roll');
    expect(d?.baseD?.value).toBe(32);
    expect(d?.peakD?.key).toBe('d_max_roll');
    expect(d?.peakD?.value).toBe(40);
  });

  it('BF 2026.12+ shares the 2025.12 alias layout', () => {
    const backup = makeBackup(['set d_pitch = 30', 'set d_max_pitch = 38'], '2026.12+');
    const d = bf2026Adapter.readD(backup, 'pitch');
    expect(d?.baseD?.key).toBe('d_pitch');
    expect(d?.baseD?.value).toBe(30);
    expect(d?.peakD?.key).toBe('d_max_pitch');
    expect(d?.peakD?.value).toBe(38);
  });

  it('BF 2025.12 reads neither 4.5-style d_min keys nor uses d_roll as peak', () => {
    const backup = makeBackup(['set d_min_roll = 32', 'set d_roll = 40'], '2025.12');
    const d = bf2025Adapter.readD(backup, 'roll');
    // d_min_roll is not a 2025.12 semantic key; d_roll is the base D.
    expect(d?.baseD?.value).toBe(40);
    expect(d?.peakD).toBeNull();
  });

  it('partial D: one present side is kept with the other null, never dropped', () => {
    const onlyBase = makeBackup(['set d_min_yaw = 20'], '4.5');
    const dBase = bf45Adapter.readD(onlyBase, 'yaw');
    expect(dBase).not.toBeNull();
    expect(dBase?.baseD?.value).toBe(20);
    expect(dBase?.peakD).toBeNull();

    const onlyPeak = makeBackup(['set d_max_yaw = 25'], '2025.12');
    const dPeak = bf2025Adapter.readD(onlyPeak, 'yaw');
    expect(dPeak?.baseD).toBeNull();
    expect(dPeak?.peakD?.value).toBe(25);
  });

  it('both D keys missing returns null, not a zero-filled object', () => {
    const backup = makeBackup(['set p_roll = 55'], '4.5');
    expect(bf45Adapter.readD(backup, 'roll')).toBeNull();
  });

  it('zero D values survive as zero, not as missing', () => {
    const backup = makeBackup(['set d_roll = 0', 'set d_max_roll = 0'], '2025.12');
    const d = bf2025Adapter.readD(backup, 'roll');
    expect(d?.baseD?.value).toBe(0);
    expect(d?.peakD?.value).toBe(0);
  });
});

/**
 * docs/03 section 2.1 feedforward keys: exact CLI names, zero is valid,
 * yaw-hold keys read only when present, missing values are null (never a
 * documented default).
 */
describe('adapters: feedforward key names and zero safety', () => {
  it('reads every documented feedforward key under its exact CLI name', () => {
    const backup = makeBackup(
      [
        'set feedforward_jitter_factor = 7',
        'set feedforward_smooth_factor = 25',
        'set feedforward_transition = 0',
        'set feedforward_averaging = 2_POINT',
        'set feedforward_boost = 15',
        'set feedforward_max_rate_limit = 90',
      ],
      '4.5',
    );
    const ff = bf45Adapter.readFeedforward(backup);
    expect(ff.jitterFactor?.value).toBe(7);
    expect(ff.smoothFactor?.value).toBe(25);
    // Zero is data: transition 0 stays 0, not null.
    expect(ff.transition?.value).toBe(0);
    expect(ff.averaging?.value).toBe('2_POINT');
    expect(ff.boost?.value).toBe(15);
    expect(ff.maxRateLimit?.value).toBe(90);
  });

  it('missing feedforward keys are null, never documented defaults', () => {
    const backup = makeBackup(['set p_roll = 55'], '4.5');
    const ff = bf45Adapter.readFeedforward(backup);
    expect(ff.jitterFactor).toBeNull();
    expect(ff.transition).toBeNull();
    expect(ff.averaging).toBeNull();
  });

  it('yaw-hold keys are read only when present and never assumed', () => {
    const present = makeBackup(
      [
        'set feedforward_yaw_hold_gain = 10',
        'set feedforward_yaw_hold_time = 20',
        'set feedforward_jitter_factor = 0',
      ],
      '2025.12',
    );
    const ffPresent = bf2025Adapter.readFeedforward(present);
    expect(ffPresent.yawHoldGain?.value).toBe(10);
    expect(ffPresent.yawHoldTime?.value).toBe(20);

    const absent = makeBackup(['set feedforward_jitter_factor = 0'], '2025.12');
    const ffAbsent = bf2025Adapter.readFeedforward(absent);
    expect(ffAbsent.yawHoldGain).toBeNull();
    expect(ffAbsent.yawHoldTime).toBeNull();
  });

  it('a jitter factor of 0 is inactive but still data', () => {
    const backup = makeBackup(['set feedforward_jitter_factor = 0'], '2025.12');
    const ff = bf2025Adapter.readFeedforward(backup);
    expect(ff.jitterFactor?.value).toBe(0);
    expect(ff.jitterFactor?.rawValue).toBe('0');
  });

  it('non-numeric feedforward tokens stay null in the typed view', () => {
    const backup = makeBackup(['set feedforward_boost = banana'], '4.5');
    const ff = bf45Adapter.readFeedforward(backup);
    expect(ff.boost).toBeNull();
  });

  it('an unknown averaging option is not a FeedforwardAveraging value', () => {
    const backup = makeBackup(['set feedforward_averaging = 5_POINT'], '4.5');
    const ff = bf45Adapter.readFeedforward(backup);
    expect(ff.averaging).toBeNull();
  });
});

describe('adapters: structural contract surface', () => {
  it('adapters carry their family identity and read a backup without mutating it', () => {
    expect(bf45Adapter.family).toBe('4.5');
    const backup = makeBackup(['set d_roll = 40'], '4.5');
    expect(bf45Adapter.readFeedforward(backup).jitterFactor).toBeNull();
    expect(backup.rawText).toContain('set d_roll = 40');
  });
});
