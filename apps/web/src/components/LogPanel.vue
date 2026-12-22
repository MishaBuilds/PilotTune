<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

const durationS = computed(() => {
  const summary = store.logSummary;
  if (summary === null || summary.firstTimeUs === null || summary.lastTimeUs === null) return null;
  return (summary.lastTimeUs - summary.firstTimeUs) / 1e6;
});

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
      <h2 id="log-title">2. Blackbox log (.bbl / .bfl)</h2>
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
            <dt>File SHA-256</dt>
            <dd><code class="sha">{{ store.logInfo?.sha256 }}</code></dd>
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
