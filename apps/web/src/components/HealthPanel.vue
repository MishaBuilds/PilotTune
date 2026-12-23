<script setup lang="ts">
import { computed } from 'vue';
import type { MechanicalHealthReport } from '@pilottune/dsp-engine';
import { stickFirstHealthReport } from '@pilottune/tuner-rules';
import { statusChipClass } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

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
      <span v-if="report !== null" :class="statusChipClass(report.status)">{{ report.status }}</span>
    </div>

    <div class="panel-body">
      <p v-if="report === null" class="empty">
        No health evidence yet.
        <template v-if="props.source === 'stick-first'">Load a diff all backup first.</template>
        <template v-else>Run the analysis after the log parses.</template>
      </p>

      <template v-else>
        <p class="empty">
          Scope <code>{{ report.scope }}</code> ·
          aggressive tuning
          <span :class="report.aggressiveTuningAllowed ? 'chip chip-ok' : 'chip chip-disabled'">
            {{ report.aggressiveTuningAllowed ? 'allowed' : 'blocked' }}
          </span>
        </p>
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Status</th>
              <th scope="col">Measured</th>
              <th scope="col">Threshold</th>
              <th scope="col">Message</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="check in report.checks" :key="check.code">
              <th scope="row">{{ check.code }}</th>
              <td><span :class="statusChipClass(check.status)">{{ check.status }}</span></td>
              <td>{{ check.measured ?? '—' }}</td>
              <td>{{ check.threshold ?? '—' }}</td>
              <td>{{ check.message }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="report.scope === 'stick-first'" class="empty">
          Stick-First health is always insufficient-data: no flight-dynamics evidence exists, so
          aggressive rules never run in this mode.
        </p>
      </template>
    </div>
  </section>
</template>
