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
    { label: t('log.flight'), value: `#${session.index + 1}` },
    { label: t('log.frames'), value: session.frameCount.toLocaleString('en-US') },
    { label: t('log.duration'), value: dash(duration, (value) => t('common.seconds', { value: value.toFixed(2) })) },
    {
      label: t('log.sampleRate'),
      value: dash(session.sampleRateHz, (value) => t('common.hz', { value: value.toFixed(0) })),
    },
    { label: t('log.maxThrottle'), value: dash(session.maxThrottle, (value) => value.toFixed(0)) },
    { label: t('log.minVbat'), value: dash(session.minVbat, (value) => value.toFixed(2)) },
    { label: t('log.maxGyro'), value: dash(session.maxGyro, (value) => value.toFixed(0)) },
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
    t('log.optionFlight', { index: session.index + 1 }),
    t('log.optionFrames', { count: session.frameCount.toLocaleString('en-US') }),
    dash(duration, (value) => t('common.seconds', { value: value.toFixed(2) })),
    dash(session.sampleRateHz, (value) => t('common.hz', { value: value.toFixed(0) })),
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
      <span v-if="store.parseState === 'parsing'" class="chip chip-caution">{{ t('log.parsing') }}</span>
    </div>

    <div class="panel-body">
      <label class="btn">
        {{ t('log.chooseFile') }}
        <input type="file" accept=".bbl,.bfl" hidden :disabled="store.parseState === 'parsing'" @change="onFile" />
      </label>
      <button
        v-if="store.parseState === 'parsing'"
        type="button"
        class="btn btn-quiet"
        @click="store.abortParse()"
      >
        {{ t('log.abortParse') }}
      </button>

      <p v-if="store.parseState === 'idle'" class="empty">
        {{ t('log.empty') }}
      </p>
      <p v-if="store.parseState === 'aborted'" class="empty">{{ t('log.aborted') }}</p>

      <p v-if="store.logRetentionLimited" class="alert alert-caution" role="status">
        {{ t('log.retentionLimited') }}
      </p>

      <div v-if="store.parseError !== null" class="alert alert-error" role="alert">
        <strong>{{ t('log.rejected') }}</strong>
        <span>
          <code>{{ store.parseError.code }}</code>: {{ store.parseError.message }}
          <template v-if="store.parseError.rawVersion !== null">
            ({{ t('log.rawVersion') }}: <code>{{ store.parseError.rawVersion }}</code>)
          </template>
        </span>
      </div>

      <template v-if="store.parseState === 'parsing'">
        <div class="parse-progress" role="status" aria-live="polite">
          <progress class="progress" :aria-label="t('log.progressAria')"></progress>
          <span>
            {{ t('log.parsingProgress', { frames: store.parseFrames.toLocaleString('en-US') }) }}
          </span>
        </div>
      </template>

      <template v-if="store.parseState === 'done' && store.logHeader !== null">
        <dl class="kv">
          <div>
            <dt>{{ t('log.file') }}</dt>
            <dd>{{ store.logInfo?.fileName }} ({{ store.logInfo?.byteLength.toLocaleString('en-US') }} {{ t('log.bytes') }})</dd>
          </div>
          <div>
            <dt>{{ t('log.logFirmware') }}</dt>
            <dd><code>{{ store.logHeader.version.raw }}</code> {{ t('backup.family', { family: store.logHeader.version.family }) }}</dd>
          </div>
          <div>
            <dt>{{ t('log.frames') }}</dt>
            <dd>{{ store.logSummary?.totalFrames.toLocaleString('en-US') }}</dd>
          </div>
          <div>
            <dt>{{ t('log.duration') }}</dt>
            <dd>{{ durationS !== null ? t('common.seconds', { value: durationS.toFixed(2) }) : '—' }}</dd>
          </div>
          <div>
            <dt>{{ t('log.parseIssues') }}</dt>
            <dd>{{ store.logSummary?.issues.length ?? 0 }}</dd>
          </div>
        </dl>
        <details class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <dl class="kv">
              <div>
                <dt>{{ t('log.fileSha') }}</dt>
                <dd><code class="sha">{{ store.logInfo?.sha256 }}</code></dd>
              </div>
            </dl>
          </div>
        </details>

        <div v-if="store.logSessions.length > 0" class="session-picker">
          <label v-if="store.logSessions.length > 1" class="field">
            <span>{{ t('log.flightInside', { count: store.logSessions.length }) }}</span>
            <select
              :value="store.selectedSessionIndex"
              :aria-label="t('log.selectFlightAria')"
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
          {{ store.analysisDone ? t('log.recompute') : t('log.run') }}
        </button>
        <span v-if="store.analysisBusy" class="chip chip-caution">{{ t('log.computing') }}</span>
      </template>
    </div>
  </section>
</template>
