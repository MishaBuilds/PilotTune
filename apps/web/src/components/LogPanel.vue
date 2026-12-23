<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const durationS = computed(() => {
  const summary = store.logSummary;
  if (summary === null || summary.firstTimeUs === null || summary.lastTimeUs === null) return null;
  return (summary.lastTimeUs - summary.firstTimeUs) / 1e6;
});

function dash(value: number | null, format: (value: number) => string): string {
  return value === null ? '—' : format(value);
}

const selectedFacts = computed(() => {
  const session = store.selectedSession;
  if (session === null) return [];
  const duration =
    session.firstTimeUs !== null && session.lastTimeUs !== null
      ? (session.lastTimeUs - session.firstTimeUs) / 1e6
      : null;
  return [
    { label: 'Flight', value: `#${session.index + 1}` },
    { label: 'Frames', value: session.frameCount.toLocaleString('en-US') },
    { label: 'Duration', value: dash(duration, (value) => `${value.toFixed(2)} s`) },
    { label: 'Sample rate', value: dash(session.sampleRateHz, (value) => `${value.toFixed(0)} Hz`) },
    { label: 'Max throttle', value: dash(session.maxThrottle, (value) => value.toFixed(0)) },
    { label: 'Min vbat', value: dash(session.minVbat, (value) => value.toFixed(2)) },
    { label: 'Max gyro', value: dash(session.maxGyro, (value) => value.toFixed(0)) },
  ];
});

function optionLabel(session: {
  index: number;
  frameCount: number;
  firstTimeUs: number | null;
  lastTimeUs: number | null;
  sampleRateHz: number | null;
}): string {
  const duration =
    session.firstTimeUs !== null && session.lastTimeUs !== null
      ? (session.lastTimeUs - session.firstTimeUs) / 1e6
      : null;
  return [
    `Flight ${session.index + 1}`,
    `${session.frameCount.toLocaleString('en-US')} frames`,
    dash(duration, (value) => `${value.toFixed(2)} s`),
    dash(session.sampleRateHz, (value) => `${value.toFixed(0)} Hz`),
  ].join(' · ');
}

function onSession(event: Event): void {
  store.selectSession(Number((event.target as HTMLSelectElement).value));
}

function onFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file !== undefined) void store.loadLogFile(file);
  input.value = '';
}
</script>

<template>
  <section class="panel" aria-labelledby="log-title">
    <div class="panel-head">
      <h2 id="log-title">{{ t('panel.log') }}</h2>
      <span v-if="store.parseState === 'parsing'" class="chip chip-caution">parsing…</span>
    </div>

    <div class="panel-body">
      <label class="btn">
        Choose log file
        <input type="file" accept=".bbl,.bfl" hidden :disabled="store.parseState === 'parsing'" @change="onFile" />
      </label>
      <button
        v-if="store.parseState === 'parsing'"
        type="button"
        class="btn btn-quiet"
        @click="store.abortParse()"
      >
        Abort parse
      </button>

      <p v-if="store.parseState === 'idle'" class="empty">
        No log loaded. The log streams in 1 MiB chunks through a Web Worker; the main thread
        stays responsive.
      </p>
      <p v-if="store.parseState === 'aborted'" class="empty">Parse aborted by the user.</p>

      <div v-if="store.parseError !== null" class="alert alert-error" role="alert">
        <strong>Log rejected.</strong>
        <span>
          <code>{{ store.parseError.code }}</code>: {{ store.parseError.message }}
          <template v-if="store.parseError.rawVersion !== null">
            (raw version: <code>{{ store.parseError.rawVersion }}</code>)
          </template>
        </span>
      </div>

      <template v-if="store.parseState === 'parsing'">
        <div class="parse-progress" role="status" aria-live="polite">
          <progress class="progress" aria-label="Parsing log in worker"></progress>
          <span>
            Parsing in Worker · frames received so far:
            {{ store.parseFrames.toLocaleString('en-US') }} · 1 MiB chunks, main thread free
          </span>
        </div>
      </template>

      <template v-if="store.parseState === 'done' && store.logHeader !== null">
        <dl class="kv">
          <div>
            <dt>File</dt>
            <dd>{{ store.logInfo?.fileName }} ({{ store.logInfo?.byteLength.toLocaleString('en-US') }} bytes)</dd>
          </div>
          <div>
            <dt>Log firmware</dt>
            <dd><code>{{ store.logHeader.version.raw }}</code> (family {{ store.logHeader.version.family }})</dd>
          </div>
          <div>
            <dt>Frames</dt>
            <dd>{{ store.logSummary?.totalFrames.toLocaleString('en-US') }}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{{ durationS !== null ? `${durationS.toFixed(2)} s` : '—' }}</dd>
          </div>
          <div>
            <dt>Parse issues</dt>
            <dd>{{ store.logSummary?.issues.length ?? 0 }}</dd>
          </div>
        </dl>
        <details class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <dl class="kv">
              <div>
                <dt>File SHA-256</dt>
                <dd><code class="sha">{{ store.logInfo?.sha256 }}</code></dd>
              </div>
            </dl>
          </div>
        </details>

        <div v-if="store.logSessions.length > 0" class="session-picker">
          <label v-if="store.logSessions.length > 1" class="field">
            <span>Flight inside this file ({{ store.logSessions.length }} sessions)</span>
            <select
              :value="store.selectedSessionIndex"
              aria-label="Select flight inside this log"
              @change="onSession"
            >
              <option v-for="session in store.logSessions" :key="session.index" :value="session.index">
                {{ optionLabel(session) }}
              </option>
            </select>
          </label>
          <p v-else class="session-compact">
            <span v-for="(fact, index) in selectedFacts" :key="fact.label">
              {{ index > 0 ? ' · ' : '' }}{{ fact.label }} {{ fact.value }}
            </span>
          </p>
          <dl v-if="store.logSessions.length > 1" class="kv">
            <div v-for="fact in selectedFacts" :key="fact.label">
              <dt>{{ fact.label }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
          </dl>
        </div>

        <button
          type="button"
          class="btn"
          :disabled="store.analysisBusy"
          @click="store.runAnalysis()"
        >
          {{ store.analysisDone ? 'Recompute analysis' : 'Run analysis' }}
        </button>
        <span v-if="store.analysisBusy" class="chip chip-caution">computing in worker…</span>
      </template>
    </div>
  </section>
</template>
