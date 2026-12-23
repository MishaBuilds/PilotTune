<script setup lang="ts">
import { computed } from 'vue';
import type { PilotMetrics } from '@pilottune/stick-capture';
import { formatHz, formatValue, qualityText, statusChipClass } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const props = defineProps<{
  /** 'full-loop' reads the worker metrics; 'stick-first' reads capture metrics. */
  source: 'full-loop' | 'stick-first';
}>();

const metrics = computed<PilotMetrics | null>(() =>
  props.source === 'stick-first' ? store.stickMetrics : store.metrics,
);

function metricRow(
  label: string,
  value: string,
  quality: PilotMetrics['cpr']['quality'],
): { label: string; value: string; quality: PilotMetrics['cpr']['quality'] } {
  return { label, value, quality };
}

const rows = computed(() => {
  const m = metrics.value;
  if (m === null) return [];
  return [
    metricRow('CPR (center precision radius)', `${formatValue(m.cpr.valuePct, 1)} %`, m.cpr.quality),
    metricRow('CMV (comfortable max velocity)', `${formatValue(m.cmv.valueStickPerS, 2)} stick/s`, m.cmv.quality),
    metricRow('MDI (mid-range distribution index)', `${formatValue(m.mdi.valuePct, 1)} %`, m.mdi.quality),
    metricRow('Tremor', `${formatValue(m.tremor.valuePct, 1)} %`, m.tremor.quality),
  ];
});

const barHeights = computed(() => {
  const curve = metrics.value?.throttleCurve;
  if (curve === null || curve === undefined) return [];
  const max = Math.max(...curve.timeShare, 1e-9);
  return curve.timeShare.map((share) => `${Math.max(1, (100 * share) / max).toFixed(0)}%`);
});
</script>

<template>
  <section class="panel" aria-labelledby="metrics-title">
    <div class="panel-head">
      <h2 id="metrics-title">{{ t('panel.pilotMetrics') }}</h2>
      <span v-if="metrics !== null" class="chip">
        input: {{ metrics.inputSource }} · {{ formatHz(metrics.timebase.effectiveRxRateHz) }} RX
      </span>
    </div>

    <div class="panel-body">
      <p v-if="metrics === null" class="empty">
        No metrics yet.
        <template v-if="props.source === 'stick-first'">
          Record or import a stick capture, then compute metrics.
        </template>
        <template v-else>Run the analysis after the log parses and labels are confirmed.</template>
      </p>

      <template v-else>
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Value</th>
              <th scope="col">Quality</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.label">
              <th scope="row">{{ row.label }}</th>
              <td>{{ row.value }}</td>
              <td>
                <span :class="statusChipClass(row.quality.status)">{{ qualityText(row.quality) }}</span>
              </td>
            </tr>
          </tbody>
        </table>

        <h3>Throttle curve ({{ metrics.throttleCurve.phase }})</h3>
        <div
          v-if="metrics.throttleCurve.quality.status === 'disabled'"
          class="alert alert-caution"
          role="status"
        >
          Throttle curve disabled: {{ qualityText(metrics.throttleCurve.quality) }}
        </div>
        <template v-else>
          <figure class="chart-figure">
            <div class="histogram" role="img" aria-label="Throttle time-share histogram, 20 bins from 0 to 1">
              <span
                v-for="(height, index) in barHeights"
                :key="index"
                class="histogram-bar"
                :style="{ height }"
              ></span>
            </div>
            <div class="histogram-axis" aria-hidden="true">
              <span>0</span>
              <span>throttle →</span>
              <span>1</span>
            </div>
            <figcaption class="chart-caption">
              Bar height = time share per throttle bin; the vertical axis is relative time share
              (%), not a count.
            </figcaption>
          </figure>
          <p class="empty">
            p10 {{ formatValue(metrics.throttleCurve.p10, 2) }} ·
            p50 {{ formatValue(metrics.throttleCurve.p50, 2) }} ·
            p90 {{ formatValue(metrics.throttleCurve.p90, 2) }}
          </p>
        </template>

        <h3>Roll+Yaw camera view</h3>
        <p v-if="metrics.cameraRollYaw === null" class="empty">
          Not applicable without a setpoint stream (Stick-First has no camera view).
        </p>
        <template v-else>
          <p class="empty">
            Camera angle:
            {{
              metrics.cameraRollYaw.cameraAngleDeg === null
                ? 'missing or invalid'
                : `${metrics.cameraRollYaw.cameraAngleDeg}° (${metrics.cameraRollYaw.angleSource ?? 'no source'})`
            }}
          </p>
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Value</th>
                <th scope="col">Quality</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Roll cam |p95| (deg/s)</th>
                <td>{{ formatValue(metrics.cameraRollYaw.rollCamAbsP95Dps, 1) }}</td>
                <td>
                  <span :class="statusChipClass(metrics.cameraRollYaw.quality.status)">
                    {{ qualityText(metrics.cameraRollYaw.quality) }}
                  </span>
                </td>
              </tr>
              <tr>
                <th scope="row">Yaw cam |p95| (deg/s)</th>
                <td>{{ formatValue(metrics.cameraRollYaw.yawCamAbsP95Dps, 1) }}</td>
                <td>
                  <span :class="statusChipClass(metrics.cameraRollYaw.quality.status)">
                    {{ qualityText(metrics.cameraRollYaw.quality) }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
          <details class="ui-disclosure">
            <summary>{{ t('common.technicalDetails') }}</summary>
            <div class="ui-disclosure-body">
              <p>
                Camera transform is an unverified first-principles convention (Roll+Yaw body to
                camera view). Sign validation in simulation and signed real logs stays open.
              </p>
            </div>
          </details>
        </template>
      </template>
    </div>
  </section>
</template>
