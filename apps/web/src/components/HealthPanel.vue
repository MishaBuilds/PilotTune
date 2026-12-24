<script setup lang="ts">
import { computed } from 'vue';
import type { MechanicalHealthReport } from '@pilottune/dsp-engine';
import { stickFirstHealthReport } from '@pilottune/tuner-rules';
import { statusChipClass } from '../lib/format';
import { useI18n, type MessageKey } from '../lib/i18n';
import { localizeHealthMessage, localizeHealthThreshold } from '../lib/i18n/dynamic';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

function statusText(status: string): string {
  return t(`status.${status}` as MessageKey);
}

const props = defineProps<{ source: 'full-loop' | 'stick-first' }>();

const report = computed<MechanicalHealthReport | null>(() => {
  if (props.source === 'stick-first') {
    return store.hardwareAudit === null ? null : stickFirstHealthReport(store.hardwareAudit);
  }
  return store.health;
});
</script>

<template>
  <section class="panel" aria-labelledby="health-title">
    <div class="panel-head">
      <h2 id="health-title">{{ t('panel.health') }}</h2>
      <span v-if="report !== null" :class="statusChipClass(report.status)">{{ statusText(report.status) }}</span>
    </div>

    <div class="panel-body">
      <p v-if="report === null" class="empty">
        {{ t('health.empty') }}
        <template v-if="props.source === 'stick-first'">{{ t('health.emptyStickFirst') }}</template>
        <template v-else>{{ t('health.emptyFullLoop') }}</template>
      </p>

      <template v-else>
        <p class="empty">
          {{ t('health.scope') }} <code>{{ report.scope }}</code> ·
          {{ t('health.aggressiveTuning') }}
          <span :class="report.aggressiveTuningAllowed ? 'chip chip-ok' : 'chip chip-disabled'">
            {{ report.aggressiveTuningAllowed ? t('health.allowed') : t('health.blocked') }}
          </span>
        </p>
        <table class="table">
          <thead>
            <tr>
              <th scope="col">{{ t('health.colCheck') }}</th>
              <th scope="col">{{ t('health.colStatus') }}</th>
              <th scope="col">{{ t('health.colMeasured') }}</th>
              <th scope="col">{{ t('health.colThreshold') }}</th>
              <th scope="col">{{ t('health.colMessage') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="check in report.checks" :key="check.code">
              <th scope="row">{{ check.code }}</th>
              <td><span :class="statusChipClass(check.status)">{{ statusText(check.status) }}</span></td>
              <td>{{ check.measured ?? '-' }}</td>
              <td>{{ localizeHealthThreshold(check.threshold) }}</td>
              <td>{{ localizeHealthMessage(check.message) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="report.scope === 'stick-first'" class="empty">
          {{ t('health.stickFirstNote') }}
        </p>
      </template>
    </div>
  </section>
</template>
