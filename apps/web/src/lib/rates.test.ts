/**
 * PR-14 CLI reading: zero-safety for expo/mid, missing keys stay null, and the
 * rates_type gate is verbatim.
 */
import { describe, expect, it } from 'vitest';
import { ratePreviewCliLines, readRatesCli, throttlePreviewCliLines } from './rates.js';

function backupOf(lines: string[]): { lines: { lineNumber: number; raw: string }[] } {
  return { lines: lines.map((raw, i) => ({ lineNumber: i + 1, raw })) };
}

describe('readRatesCli', () => {
  it('reads ACTUAL rates with expo = 0 kept as a valid zero', () => {
    const rates = readRatesCli(
      backupOf([
        'set rates_type = ACTUAL',
        'set roll_rc_rate = 80',
        'set roll_srate = 70',
        'set roll_expo = 0',
        'set pitch_rc_rate = 81',
        'set pitch_srate = 71',
        'set pitch_expo = 20',
      ]),
    );
    expect(rates.ratesType).toBe('ACTUAL');
    expect(rates.axes.roll).toEqual({ rcRate: 80, srate: 70, expo: 0 });
    expect(rates.axes.pitch).toEqual({ rcRate: 81, srate: 71, expo: 20 });
    expect(rates.axes.yaw).toBeNull();
  });

  it('never fills a missing axis key with a default', () => {
    const rates = readRatesCli(backupOf(['set rates_type = ACTUAL', 'set roll_rc_rate = 10']));
    expect(rates.axes.roll).toBeNull();
    expect(rates.throttle).toBeNull();
    expect(rates.thrHover).toBeNull();
  });

  it('keeps a non-ACTUAL rates_type so the UI can warn instead of drawing', () => {
    expect(readRatesCli(backupOf(['set rates_type = BETAFLIGHT'])).ratesType).toBe('BETAFLIGHT');
    expect(readRatesCli(backupOf([])).ratesType).toBeNull();
  });

  it('reads thr_mid / thr_expo / thr_hover and the throttle limit', () => {
    const rates = readRatesCli(
      backupOf([
        'set thr_mid = 55',
        'set thr_expo = 0',
        'set thr_hover = 35',
        'set throttle_limit_type = CLIP',
        'set throttle_limit_percent = 80',
      ]),
    );
    expect(rates.throttle).toEqual({ thrMid: 55, thrExpo: 0 });
    expect(rates.thrHover).toBe(35);
    expect(rates.throttleLimit).toEqual({ type: 'CLIP', percent: 80 });
  });

  it('does not invent a limit percent when the type is SCALE but the value is absent', () => {
    const rates = readRatesCli(backupOf(['set throttle_limit_type = SCALE']));
    expect(rates.throttleLimit).toEqual({ type: 'SCALE', percent: null });
  });

  it('reads a rates_type header only when the backup has none', () => {
    expect(readRatesCli(null, { rates_type: 'ACTUAL' }).ratesType).toBe('ACTUAL');
    expect(readRatesCli(backupOf(['set rates_type = BETAFLIGHT']), { rates_type: 'ACTUAL' }).ratesType).toBe(
      'BETAFLIGHT',
    );
  });
});

describe('preview CLI lines', () => {
  it('formats whole numbers for one axis and the throttle curve', () => {
    expect(ratePreviewCliLines('pitch', { rcRate: 80.4, srate: 70, expo: 0 })).toEqual([
      'set pitch_rc_rate = 80',
      'set pitch_srate = 70',
      'set pitch_expo = 0',
    ]);
    expect(throttlePreviewCliLines({ thrMid: 50, thrExpo: 25 })).toEqual([
      'set thr_mid = 50',
      'set thr_expo = 25',
    ]);
  });
});
