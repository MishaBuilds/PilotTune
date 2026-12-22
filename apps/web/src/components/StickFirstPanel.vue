<script setup lang="ts">
import { computed } from 'vue';
import { formatHz } from '../lib/format';
import QuestionnaireForm from './QuestionnaireForm.vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

const captureRate = computed(() => {
  if (store.capturing && store.captureElapsedS > 0.05) {
    return store.captureSamples / store.captureElapsedS;
  }
  return store.captureRecord?.timebase.effectiveRxRateHz ?? store.captureRecord?.timebase.sampleRateHz ?? null;
});

const captureLowRate = computed(() => {
  const rate = captureRate.value;
  return rate !== null && rate < 100;
});

function onCaptureFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file !== undefined) void store.importCaptureFile(file);
  input.value = '';
}
</script>

<template>
  <section class="panel" aria-labelledby="sf-title">
    <div class="panel-head">
      <h2 id="sf-title">Stick-First / Whoop Mode</h2>
    </div>

    <div class="panel-body">
      <h3>Backup audit</h3>
      <p v-if="store.stickAudit === null" class="empty">
        Load a `diff all` backup above. The audit checks seven required items and never fills
        missing values with defaults.
      </p>
      <table v-if="store.stickAudit !== null" class="table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Presence</th>
            <th scope="col">Raw summary</th>
            <th scope="col">CLI keys</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in store.stickAudit.items" :key="item.id">
            <th scope="row">{{ item.id }}</th>
            <td>
              <span :class="item.presence === 'present' ? 'chip chip-ok' : 'chip chip-fail'">
                {{ item.presence }}
              </span>
            </td>
            <td>{{ item.rawSummary ?? '—' }}</td>
            <td>{{ item.cliKeys.join(', ') || '—' }}</td>
          </tr>
        </tbody>
      </table>

      <h3>Stick capture</h3>
      <div class="row">
        <button v-if="!store.capturing" type="button" class="btn" @click="store.startCapture()">
          Start capture
        </button>
        <button v-else type="button" class="btn btn-quiet" @click="store.stopCapture()">
          Stop capture
        </button>
        <label class="btn btn-quiet">
          Import capture JSON
          <input type="file" accept=".json,application/json" hidden @change="onCaptureFile" />
        </label>
      </div>
      <p v-if="store.capturing" class="empty" aria-live="polite">
        Recording… {{ store.captureSamples }} samples over {{ store.captureElapsedS.toFixed(1) }} s
        ({{ (store.captureSamples / Math.max(0.05, store.captureElapsedS)).toFixed(0) }} Hz measured).
      </p>
      <p v-if="store.captureError !== null" class="alert alert-error" role="alert">
        {{ store.captureError }}
      </p>
      <p v-if="store.captureInsufficient" class="alert alert-caution" role="status">
        Capture is shorter than 1.0 s — the session is insufficient; metrics stay disabled and no
        plan can be built.
      </p>
      <template v-if="store.captureRecord !== null">
        <dl class="kv">
          <div>
            <dt>Samples</dt>
            <dd>{{ store.captureRecord.sampleCount }}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{{ store.captureRecord.durationS.toFixed(2) }} s</dd>
          </div>
          <div>
            <dt>Measured rate</dt>
            <dd>{{ formatHz(captureRate) }}</dd>
          </div>
        </dl>
        <span v-if="captureLowRate" class="chip chip-caution">
          &lt; 100 Hz: tremor disabled, CMV degraded
        </span>
        <span v-else class="chip chip-ok">rate ok</span>
        <button type="button" class="btn" @click="store.computeStickFirstMetrics()">
          Compute stick metrics
        </button>
      </template>

      <QuestionnaireForm />
    </div>
  </section>
</template>
