<script setup lang="ts">
import { computed } from 'vue';
import type { StepResponseAxis } from '@pilottune/dsp-engine';
import { formatValue, qualityText, statusChipClass } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const step = computed(() => {
  const found = store.dspReports.find((report) => report.group === 'all');
  return found?.stepResponse ?? null;
});

type AxisId = 'roll' | 'pitch' | 'yaw';
const axisOrder: readonly AxisId[] = ['roll', 'pitch', 'yaw'];

function axisOf(axis: AxisId): StepResponseAxis | null {
  return step.value?.axes[axis] ?? null;
}
</script>

<template>
  <section class="panel" aria-labelledby="step-title">
    <div class="panel-head">
      <h2 id="step-title">{{ t('panel.stepResponse') }}</h2>
    </div>

    <div class="panel-body">
      <p v-if="!store.analysisDone" class="empty">
        No analysis yet. Step response uses SetpointStream → GyroStream only.
      </p>

      <template v-else-if="step !== null">
        <p>
          Quality: <span :class="statusChipClass(step.quality.status)">{{ qualityText(step.quality) }}</span>
          · {{ step.activeWindows }} active windows of {{ step.windowS.toFixed(2) }} s
          (stride {{ step.strideS.toFixed(2) }} s).
        </p>

        <table class="table">
          <thead>
            <tr>
              <th scope="col">Axis</th>
              <th scope="col">Delay (ms)</th>
              <th scope="col">Rise (ms)</th>
              <th scope="col">Overshoot (%)</th>
              <th scope="col">Bandwidth (Hz)</th>
              <th scope="col">Tracking RMS (deg/s)</th>
              <th scope="col">Coherence</th>
              <th scope="col">Quality</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="axis in axisOrder" :key="axis">
              <th scope="row">{{ axis }}</th>
              <td>{{ formatValue(axisOf(axis)?.delayMs ?? null, 1) }}</td>
              <td>{{ formatValue(axisOf(axis)?.riseTimeMs ?? null, 1) }}</td>
              <td>{{ formatValue(axisOf(axis)?.overshootPct ?? null, 1) }}</td>
              <td>{{ formatValue(axisOf(axis)?.bandwidthHz ?? null, 1) }}</td>
              <td>{{ formatValue(axisOf(axis)?.trackingErrorRmsDps ?? null, 1) }}</td>
              <td>{{ formatValue(axisOf(axis)?.coherence ?? null, 2) }}</td>
              <td>
                <span
                  v-if="axisOf(axis) !== null"
                  :class="statusChipClass(axisOf(axis)!.quality.status)"
                >
                  {{ qualityText(axisOf(axis)!.quality) }}
                </span>
                <span v-else class="chip chip-disabled">unavailable</span>
              </td>
            </tr>
          </tbody>
        </table>
      </template>

      <div v-else class="alert alert-caution" role="status">
        Step response unavailable: it requires both setpoint and gyro streams and at least one
        confirmed segment.
      </div>
    </div>
  </section>
</template>
