/**
 * Frequency overlays for the FFT panel, derived only from filter settings
 * that are actually present in the loaded `diff all` or log headers.
 *
 * Absence stays absence: a key that is missing draws nothing, and a key set
 * to 0 (filter off) draws no geometry. No documented default is ever filled
 * in. `motor_poles` has no frequency of its own, so it is a note unless an
 * RPM filter band is configured, where it labels that band.
 */
import { translate, type Locale } from './i18n';

export type FftMarkerKind = 'line' | 'zone' | 'note';

export interface FftMarker {
  readonly id: string;
  readonly label: string;
  readonly kind: FftMarkerKind;
  /** Band start in Hz; 0 for a note. */
  readonly minHz: number;
  /** Band end in Hz (equal to minHz for a line); 0 for a note. */
  readonly maxHz: number;
}

function numeric(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function positive(raw: string | undefined): number | null {
  const value = numeric(raw);
  return value !== null && value > 0 ? value : null;
}

/** Build the overlays in a stable order: gyro LPF, dynamic notch, RPM. */
export function buildFftMarkers(
  raw: Readonly<Record<string, string | undefined>>,
  locale: Locale = 'en',
): FftMarker[] {
  const markers: FftMarker[] = [];

  const gyroStatic = positive(raw['gyro_lpf1_static_hz']);
  if (gyroStatic !== null) {
    markers.push({
      id: 'gyro-lpf1-static',
      label: translate('fft.marker.gyroLpfStatic', { hz: gyroStatic }, locale),
      kind: 'line',
      minHz: gyroStatic,
      maxHz: gyroStatic,
    });
  }
  const gyroDynMin = positive(raw['gyro_lpf1_dyn_min_hz']);
  const gyroDynMax = positive(raw['gyro_lpf1_dyn_max_hz']);
  if (gyroDynMin !== null && gyroDynMax !== null && gyroDynMax > gyroDynMin) {
    markers.push({
      id: 'gyro-lpf1-dynamic',
      label: translate(
        'fft.marker.gyroLpfDynamic',
        { min: gyroDynMin, max: gyroDynMax },
        locale,
      ),
      kind: 'zone',
      minHz: gyroDynMin,
      maxHz: gyroDynMax,
    });
  }

  const notchMin = positive(raw['dyn_notch_min_hz']);
  const notchMax = positive(raw['dyn_notch_max_hz']);
  const notchCount = positive(raw['dyn_notch_count']);
  if (notchMin !== null && notchMax !== null && notchMax > notchMin) {
    markers.push({
      id: 'dyn-notch',
      label: translate(
        'fft.marker.dynNotch',
        {
          count: notchCount === null ? '' : ` ×${notchCount}`,
          min: notchMin,
          max: notchMax,
        },
        locale,
      ),
      kind: 'zone',
      minHz: notchMin,
      maxHz: notchMax,
    });
  }

  const poles = positive(raw['motor_poles']);
  const harmonics = positive(raw['rpm_filter_harmonics']);
  const rpmMin = positive(raw['rpm_filter_min_hz']);
  const rpmMax = positive(raw['rpm_filter_max_hz']);
  if (rpmMin !== null && rpmMax !== null && rpmMax > rpmMin) {
    const details = [
      poles === null ? null : translate('fft.marker.poles', { value: poles }, locale),
      harmonics === null
        ? null
        : translate('fft.marker.harmonics', { value: harmonics }, locale),
    ].filter((detail): detail is string => detail !== null);
    markers.push({
      id: 'rpm-band',
      label: translate(
        'fft.marker.rpmBand',
        {
          details: details.length === 0 ? '' : ` (${details.join(', ')})`,
          min: rpmMin,
          max: rpmMax,
        },
        locale,
      ),
      kind: 'zone',
      minHz: rpmMin,
      maxHz: rpmMax,
    });
  } else if (poles !== null) {
    markers.push({
      id: 'motor-poles',
      label: translate('fft.marker.motorPolesNote', { value: poles }, locale),
      kind: 'note',
      minHz: 0,
      maxHz: 0,
    });
  }
  const rpmLpf = positive(raw['rpm_filter_lpf_hz']);
  if (rpmLpf !== null) {
    markers.push({
      id: 'rpm-lpf',
      label: translate('fft.marker.rpmLpf', { hz: rpmLpf }, locale),
      kind: 'line',
      minHz: rpmLpf,
      maxHz: rpmLpf,
    });
  }

  return markers;
}
