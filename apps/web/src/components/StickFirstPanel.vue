<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { formatHz } from '../lib/format';
import QuestionnaireForm from './QuestionnaireForm.vue';
import { useI18n, type MessageKey } from '../lib/i18n';
import { localizeCaptureMessage } from '../lib/i18n/dynamic';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

function statusText(status: string): string {
  return t(`status.${status}` as MessageKey);
}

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

// Unmount (section switch) or workflow switch must stop rAF + WebHID.
watch(
  () => store.mode,
  () => store.stopCapture(),
);
onBeforeUnmount(() => store.stopCapture());
</script>

<template>
  <section class="panel" aria-labelledby="sf-title">
    <div class="panel-head">
      <h2 id="sf-title">{{ t('panel.stickFirst') }}</h2>
    </div>

    <div class="panel-body">
      <h3>{{ t('stickFirst.auditTitle') }}</h3>
      <p v-if="store.stickAudit === null" class="empty">
        {{ t('stickFirst.auditEmpty') }}
      </p>
      <table v-if="store.stickAudit !== null" class="table">
        <thead>
          <tr>
            <th scope="col">{{ t('stickFirst.colItem') }}</th>
            <th scope="col">{{ t('stickFirst.colPresence') }}</th>
            <th scope="col">{{ t('stickFirst.colRawSummary') }}</th>
            <th scope="col">{{ t('stickFirst.colCliKeys') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in store.stickAudit.items" :key="item.id">
            <th scope="row">{{ item.id }}</th>
            <td>
              <span :class="item.presence === 'present' ? 'chip chip-ok' : 'chip chip-fail'">
                {{ statusText(item.presence) }}
              </span>
            </td>
            <td>{{ item.rawSummary ?? '—' }}</td>
            <td>{{ item.cliKeys.join(', ') || '—' }}</td>
          </tr>
        </tbody>
      </table>

      <h3>{{ t('stickFirst.captureTitle') }}</h3>
      <div class="row">
        <template v-if="!store.capturing">
          <button type="button" class="btn" @click="store.startCapture('gamepad')">
            {{ t('stickFirst.startGamepad') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="!store.webHidSupported"
            @click="store.startCapture('webhid')"
          >
            {{ t('stickFirst.startWebhid') }}
          </button>
        </template>
        <button v-else type="button" class="btn btn-quiet" @click="store.stopCapture()">
          {{ t('stickFirst.stop') }}
        </button>
        <label class="btn btn-quiet">
          {{ t('stickFirst.importJson') }}
          <input type="file" accept=".json,application/json" hidden @change="onCaptureFile" />
        </label>
      </div>
      <p v-if="!store.webHidSupported" class="empty">
        {{ t('stickFirst.webhidUnavailableBefore') }}<code>'hid' in navigator</code>{{ t('stickFirst.webhidUnavailableAfter') }}
      </p>
      <p v-if="store.captureStatus !== null" class="empty">
        {{ t('stickFirst.webhidStatus') }} <code>{{ store.captureStatus }}</code>
      </p>
      <p v-if="store.capturing" class="empty" aria-live="polite">
        {{
          t('stickFirst.recording', {
            samples: store.captureSamples,
            elapsed: store.captureElapsedS.toFixed(1),
            poll: formatHz(pollRate),
            update: formatHz(updateRate),
          })
        }}
      </p>
      <p v-if="store.captureError !== null" class="alert alert-error" role="alert">
        {{ localizeCaptureMessage(store.captureError) }}
      </p>
      <p v-if="store.captureWarning !== null" class="alert alert-caution" role="status">
        {{ localizeCaptureMessage(store.captureWarning) }}
      </p>
      <p v-if="store.captureInsufficient" class="alert alert-caution" role="status">
        {{ t('stickFirst.insufficient') }}
      </p>
      <template v-if="store.captureRecord !== null">
        <dl class="kv">
          <div>
            <dt>{{ t('stickFirst.samples') }}</dt>
            <dd>{{ store.captureRecord.sampleCount }}</dd>
          </div>
          <div>
            <dt>{{ t('stickFirst.duration') }}</dt>
            <dd>{{ t('common.seconds', { value: store.captureRecord.durationS.toFixed(2) }) }}</dd>
          </div>
          <div>
            <dt>{{ t('stickFirst.pollRate') }}</dt>
            <dd>{{ formatHz(pollRate) }}</dd>
          </div>
          <div>
            <dt>{{ t('stickFirst.uniqueUpdates') }}</dt>
            <dd>{{ formatHz(updateRate) }}</dd>
          </div>
        </dl>
        <span v-if="captureLowRate" class="chip chip-caution">
          {{ t('stickFirst.lowRateChip') }}
        </span>
        <span v-else class="chip chip-ok">{{ t('stickFirst.rateOk') }}</span>
        <button type="button" class="btn" @click="store.computeStickFirstMetrics()">
          {{ t('stickFirst.computeMetrics') }}
        </button>
      </template>

      <QuestionnaireForm />
    </div>
  </section>
</template>
