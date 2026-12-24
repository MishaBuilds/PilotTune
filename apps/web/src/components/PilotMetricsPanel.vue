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
    metricRow(t('metrics.metricCpr'), `${formatValue(m.cpr.valuePct, 1)} %`, m.cpr.quality),
    metricRow(
      t('metrics.metricCmv'),
      `${formatValue(m.cmv.valueStickPerS, 2)} ${t('metrics.unitStickPerS')}`,
      m.cmv.quality,
    ),
    metricRow(t('metrics.metricMdi'), `${formatValue(m.mdi.valuePct, 1)} %`, m.mdi.quality),
    metricRow(t('metrics.metricTremor'), `${formatValue(m.tremor.valuePct, 1)} %`, m.tremor.quality),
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
        {{
          t('metrics.inputChip', {
            source: metrics.inputSource,
            rate: formatHz(metrics.timebase.effectiveRxRateHz),
          })
        }}
      </span>
    </div>

    <div class="panel-body">
      <p v-if="metrics === null" class="empty">
        {{ t('metrics.empty') }}
        <template v-if="props.source === 'stick-first'">
          {{ t('metrics.emptyStickFirst') }}
        </template>
        <template v-else>{{ t('metrics.emptyFullLoop') }}</template>
      </p>

      <template v-else>
        <table class="table">
          <thead>
            <tr>
              <th scope="col">{{ t('metrics.metric') }}</th>
              <th scope="col">{{ t('metrics.value') }}</th>
              <th scope="col">{{ t('metrics.quality') }}</th>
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

        <h3>{{ t('metrics.throttleTitle', { phase: metrics.throttleCurve.phase }) }}</h3>
        <div
          v-if="metrics.throttleCurve.quality.status === 'disabled'"
          class="alert alert-caution"
          role="status"
        >
          {{ t('metrics.throttleDisabled', { quality: qualityText(metrics.throttleCurve.quality) }) }}
        </div>
        <template v-else>
          <figure class="chart-figure">
            <div class="histogram" role="img" :aria-label="t('metrics.histogramAria')">
              <span
                v-for="(height, index) in barHeights"
                :key="index"
                class="histogram-bar"
                :style="{ height }"
              ></span>
            </div>
            <div class="histogram-axis" aria-hidden="true">
              <span>0</span>
              <span>{{ t('metrics.throttleAxis') }}</span>
              <span>1</span>
            </div>
            <figcaption class="chart-caption">
              {{ t('metrics.histogramCaption') }}
            </figcaption>
          </figure>
          <p class="empty">
            p10 {{ formatValue(metrics.throttleCurve.p10, 2) }} ·
            p50 {{ formatValue(metrics.throttleCurve.p50, 2) }} ·
            p90 {{ formatValue(metrics.throttleCurve.p90, 2) }}
          </p>
        </template>

        <h3>{{ t('metrics.cameraTitle') }}</h3>
        <p v-if="metrics.cameraRollYaw === null" class="empty">
          {{ t('metrics.cameraNotApplicable') }}
        </p>
        <template v-else>
          <p class="empty">
            {{ t('metrics.cameraAngle') }}
            {{
              metrics.cameraRollYaw.cameraAngleDeg === null
                ? t('metrics.cameraMissing')
                : `${metrics.cameraRollYaw.cameraAngleDeg}° (${metrics.cameraRollYaw.angleSource ?? t('metrics.noSource')})`
            }}
          </p>
          <table class="table">
            <thead>
              <tr>
                <th scope="col">{{ t('metrics.metric') }}</th>
                <th scope="col">{{ t('metrics.value') }}</th>
                <th scope="col">{{ t('metrics.quality') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{{ t('metrics.rollCamP95') }}</th>
                <td>{{ formatValue(metrics.cameraRollYaw.rollCamAbsP95Dps, 1) }}</td>
                <td>
                  <span :class="statusChipClass(metrics.cameraRollYaw.quality.status)">
                    {{ qualityText(metrics.cameraRollYaw.quality) }}
                  </span>
                </td>
              </tr>
              <tr>
                <th scope="row">{{ t('metrics.yawCamP95') }}</th>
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
                {{ t('metrics.cameraDetails') }}
              </p>
            </div>
          </details>
        </template>
      </template>
    </div>
  </section>
</template>
