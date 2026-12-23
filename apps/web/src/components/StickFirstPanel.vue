<script setup lang="ts">
import { computed } from 'vue';
import { formatHz } from '../lib/format';
import QuestionnaireForm from './QuestionnaireForm.vue';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const pollRate = computed(
  () => store.captureRates?.pollRateHz ?? store.captureRecord?.timebase.sampleRateHz ?? null,
);
const updateRate = computed(
  () => store.captureRates?.axisUpdateRateHz ?? store.captureRecord?.timebase.effectiveRxRateHz ?? null,
);
const captureLowRate = computed(() => store.captureRates?.lowRate === true);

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
      <h2 id="sf-title">{{ t('panel.stickFirst') }}</h2>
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
        <template v-if="!store.capturing">
          <button type="button" class="btn" @click="store.startCapture('gamepad')">
            Start capture (Gamepad)
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="!store.webHidSupported"
            @click="store.startCapture('webhid')"
          >
            Start capture (WebHID)
          </button>
        </template>
        <button v-else type="button" class="btn btn-quiet" @click="store.stopCapture()">
          Stop capture
        </button>
        <label class="btn btn-quiet">
          Import capture JSON
          <input type="file" accept=".json,application/json" hidden @change="onCaptureFile" />
        </label>
      </div>
      <p v-if="!store.webHidSupported" class="empty">
        WebHID is not available in this browser (feature-detected as <code>'hid' in navigator</code>).
        Gamepad capture and capture JSON import still work.
      </p>
      <p v-if="store.captureStatus !== null" class="empty">
        WebHID status: <code>{{ store.captureStatus }}</code>
      </p>
      <p v-if="store.capturing" class="empty" aria-live="polite">
        Recording… {{ store.captureSamples }} samples over {{ store.captureElapsedS.toFixed(1) }} s.
        Browser poll: {{ formatHz(pollRate) }} · unique axis updates: {{ formatHz(updateRate) }}.
      </p>
      <p v-if="store.captureError !== null" class="alert alert-error" role="alert">
        {{ store.captureError }}
      </p>
      <p v-if="store.captureWarning !== null" class="alert alert-caution" role="status">
        {{ store.captureWarning }}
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
            <dt>Browser poll rate</dt>
            <dd>{{ formatHz(pollRate) }}</dd>
          </div>
          <div>
            <dt>Unique axis updates</dt>
            <dd>{{ formatHz(updateRate) }}</dd>
          </div>
        </dl>
        <span v-if="captureLowRate" class="chip chip-caution">
          &lt; 100 Hz unique updates: tremor disabled, CMV degraded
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
