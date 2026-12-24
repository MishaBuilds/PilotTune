/** Small presentation helpers shared by the panels. */
import type { MetricQuality, MetricStatus } from '@pilottune/dsp-engine';
import { translate, type MessageKey } from './i18n';

export function statusChipClass(status: MetricStatus | 'pass' | 'caution' | 'fail' | 'insufficient-data' | 'present' | 'missing'): string {
  switch (status) {
    case 'ok':
    case 'pass':
    case 'present':
      return 'chip chip-ok';
    case 'degraded':
    case 'caution':
      return 'chip chip-caution';
    case 'disabled':
    case 'insufficient-data':
    case 'missing':
      return 'chip chip-disabled';
    case 'fail':
      return 'chip chip-fail';
  }
}

export function qualityText(quality: MetricQuality): string {
  const status = translate(`status.${quality.status}` as MessageKey);
  if (quality.status === 'ok' && quality.reasons.length === 0) return status;
  return `${status} (${quality.reasons.join(', ')})`;
}

export function formatValue(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function formatHz(hz: number | null): string {
  if (hz === null || !Number.isFinite(hz)) return translate('common.unknown');
  return `${hz.toFixed(1)} ${translate('common.hzUnit')}`;
}
