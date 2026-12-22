import type { MetricQuality, MetricReason, MetricStatus } from './types.js';

/**
 * Canonical reason order for deterministic quality output. Unknown reasons
 * (none today) would be appended alphabetically after these.
 */
const REASON_ORDER: readonly MetricReason[] = [
  'INVALID_TIMEBASE',
  'INPUT_STREAM_UNAVAILABLE',
  'NO_CONFIRMED_SEGMENTS',
  'SAMPLE_RATE_TOO_LOW',
  'INSUFFICIENT_ACTIVE_SAMPLES',
  'GYRO_CLIPPING',
  'COHERENCE_BELOW_THRESHOLD',
  'THROTTLE_UNAVAILABLE',
  'INPUT_SCALE_UNAVAILABLE',
];

const STATUS_RANK: Readonly<Record<MetricStatus, number>> = {
  ok: 0,
  degraded: 1,
  disabled: 2,
};

export function makeQuality(
  status: MetricStatus,
  reasons: readonly MetricReason[],
): MetricQuality {
  const unique = new Set(reasons);
  const sorted = REASON_ORDER.filter((reason) => unique.has(reason));
  const extra = [...unique]
    .filter((reason) => !REASON_ORDER.includes(reason))
    .sort();
  return { status, reasons: [...sorted, ...extra] };
}

export function worstStatus(statuses: readonly MetricStatus[]): MetricStatus {
  let worst: MetricStatus = 'ok';
  for (const status of statuses) {
    if (STATUS_RANK[status] > STATUS_RANK[worst]) worst = status;
  }
  return worst;
}

export function uniqueReasons(reasons: readonly MetricReason[]): MetricReason[] {
  return [...new Set(reasons)];
}
