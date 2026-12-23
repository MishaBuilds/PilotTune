import { describe, expect, it } from 'vitest';
import { buildFftMarkers } from './fft-markers.js';

describe('buildFftMarkers', () => {
  it('draws nothing when no filter key is present (no defaults)', () => {
    expect(buildFftMarkers({})).toEqual([]);
    expect(buildFftMarkers({ gyro_lpf1_static_hz: undefined })).toEqual([]);
  });

  it('keeps 0 as "filter off" instead of a fake marker', () => {
    expect(buildFftMarkers({ gyro_lpf1_static_hz: '0', rpm_filter_lpf_hz: '0' })).toEqual([]);
  });

  it('maps present LPF, notch and RPM values to lines and zones', () => {
    const markers = buildFftMarkers({
      gyro_lpf1_static_hz: '500',
      dyn_notch_min_hz: '120',
      dyn_notch_max_hz: '450',
      dyn_notch_count: '2',
      rpm_filter_min_hz: '100',
      rpm_filter_max_hz: '600',
      rpm_filter_harmonics: '3',
      rpm_filter_lpf_hz: '150',
      motor_poles: '14',
    });
    expect(markers.map((marker) => marker.id)).toEqual([
      'gyro-lpf1-static',
      'dyn-notch',
      'rpm-band',
      'rpm-lpf',
    ]);
    expect(markers[0]).toMatchObject({ kind: 'line', minHz: 500, maxHz: 500 });
    expect(markers[1]).toMatchObject({ kind: 'zone', minHz: 120, maxHz: 450 });
    expect(markers[2]?.label).toContain('14 poles');
    expect(markers[2]?.label).toContain('3 harmonics');
  });

  it('reports motor_poles alone as a note, never a frequency', () => {
    const markers = buildFftMarkers({ motor_poles: '14' });
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ id: 'motor-poles', kind: 'note', minHz: 0, maxHz: 0 });
  });

  it('ignores a non-finite or half-configured band', () => {
    expect(buildFftMarkers({ dyn_notch_min_hz: '120' })).toEqual([]);
    expect(buildFftMarkers({ rpm_filter_min_hz: '600', rpm_filter_max_hz: '100' })).toEqual([]);
  });
});
