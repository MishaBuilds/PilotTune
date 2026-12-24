<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { downloadTextFile } from '../lib/clipboard';
import {
  compareFftSnapshots,
  compactFftSnapshot,
  newId,
  openFleetRepository,
  QUAD_CLASSES,
  type FleetRepository,
  type QuadClass,
  type QuadRecord,
  type StoredSession,
} from '../lib/fleet-db';
import { buildProjectExport } from '../lib/session-record';
import { buildWearDemoSessions } from '../lib/fleet-wear-demo';
import { useI18n, type MessageKey } from '../lib/i18n';
import {
  localizeFleetBand,
  localizeMode,
  localizeProfile,
} from '../lib/i18n/dynamic';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

function statusText(status: string): string {
  return t(`status.${status}` as MessageKey);
}
const props = defineProps<{ demoSignal?: number }>();

const repository = ref<FleetRepository | null>(null);
const dbState = ref<'loading' | 'ready' | 'unavailable'>('loading');
const quads = ref<QuadRecord[]>([]);
const sessions = ref<StoredSession[]>([]);
const selectedQuadId = ref('');
const compareQuadId = ref('');
const selectedSession = ref<StoredSession | null>(null);
const newQuadName = ref('');
const newQuadClass = ref<QuadClass>('5-inch-racing');
const newQuadNotes = ref('');
const notice = ref<string | null>(null);
const errorText = ref<string | null>(null);
const privacyNotice = ref<string | null>(null);

function quadSessions(quadId: string): StoredSession[] {
  return sessions.value
    .filter((session) => session.quadId === quadId)
    .slice()
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Latest two sessions of a quad that actually carry an FFT snapshot. */
function fftSessions(quadId: string): StoredSession[] {
  return quadSessions(quadId).filter((session) => session.fft !== null);
}

const compareResult = computed(() => {
  if (compareQuadId.value === '') return null;
  const list = fftSessions(compareQuadId.value);
  if (list.length < 2) return null;
  return compareFftSnapshots(list[1]?.fft ?? null, list[0]?.fft ?? null);
});

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Relative bar width for the wear chart; zero-delta bars stay visible. */
function deltaBarWidth(deltaDb: number | null): string {
  const deltas = compareResult.value?.deltas ?? [];
  let max = 0;
  for (const delta of deltas) {
    const value = Math.abs(delta.deltaDb ?? 0);
    if (value > max) max = value;
  }
  if (deltaDb === null || max === 0) return '2%';
  return `${Math.max(2, (100 * Math.abs(deltaDb)) / max).toFixed(1)}%`;
}

/** Seed IndexedDB with a fresh vs worn-bearing pair and open the comparison. */
async function loadWearDemo(): Promise<void> {
  let repo = repository.value;
  if (repo === null) {
    repo = await openFleetRepository();
    repository.value = repo;
  }
  if (repo === null) {
    dbState.value = 'unavailable';
    errorText.value = t('fleet.noticeDemoUnavailable');
    return;
  }
  dbState.value = 'ready';
  await guarded(async () => {
    const { quad, sessions } = buildWearDemoSessions(new Date().toISOString());
    await repo.putQuad(quad);
    for (const session of sessions) await repo.putSession(session);
    await refresh();
    selectedQuadId.value = quad.id;
    compareQuadId.value = quad.id;
    notice.value = t('fleet.noticeDemoLoaded');
  });
}

async function refresh(): Promise<void> {
  const repo = repository.value;
  if (repo === null) return;
  quads.value = (await repo.listQuads()).sort((a, b) => a.name.localeCompare(b.name));
  sessions.value = await repo.listSessions();
  if (selectedQuadId.value === '' && quads.value.length > 0) {
    selectedQuadId.value = quads.value[0]!.id;
  }
  if (compareQuadId.value === '' && quads.value.length > 0) {
    compareQuadId.value = quads.value[0]!.id;
  }
}

async function guarded(action: () => Promise<void>): Promise<void> {
  errorText.value = null;
  notice.value = null;
  try {
    await action();
  } catch (error) {
    errorText.value = describeError(error);
  }
}

async function addQuad(): Promise<void> {
  const repo = repository.value;
  const name = newQuadName.value.trim();
  if (repo === null || name === '') return;
  const quad: QuadRecord = {
    id: newId('quad'),
    name,
    craftClass: newQuadClass.value,
    notes: newQuadNotes.value.trim(),
    createdAt: new Date().toISOString(),
  };
  await guarded(async () => {
    await repo.putQuad(quad);
    selectedQuadId.value = quad.id;
    compareQuadId.value = quad.id;
    newQuadName.value = '';
    newQuadNotes.value = '';
    await refresh();
    notice.value = t('fleet.noticeQuadAdded', { name: quad.name });
  });
}

async function saveCurrentSession(): Promise<void> {
  const repo = repository.value;
  if (repo === null) return;
  const record = store.snapshotSessionRecord();
  if (record === null) {
    errorText.value = t('fleet.noticeNothingToSave');
    return;
  }
  if (selectedQuadId.value === '') {
    errorText.value = t('fleet.noticeAddQuadFirst');
    return;
  }
  // Stick-First has no FFT by design; never attach a stale Full Loop report.
  const fft = store.mode === 'full-loop' ? compactFftSnapshot(store.dspReports) : null;
  await guarded(async () => {
    await repo.putSession({
      id: newId('session'),
      quadId: selectedQuadId.value,
      savedAt: new Date().toISOString(),
      record,
      fft,
    });
    await refresh();
    notice.value =
      fft === null ? t('fleet.noticeSavedNoFft') : t('fleet.noticeSavedWithFft');
  });
}

async function deleteSession(session: StoredSession): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm(t('fleet.confirmDeleteSession'))) return;
  await guarded(async () => {
    await repo.deleteSession(session.id);
    if (selectedSession.value?.id === session.id) selectedSession.value = null;
    await refresh();
    notice.value = t('fleet.noticeSessionDeleted');
  });
}

async function deleteQuad(quad: QuadRecord): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm(t('fleet.confirmDeleteQuad', { name: quad.name }))) {
    return;
  }
  await guarded(async () => {
    await repo.deleteQuad(quad.id);
    if (selectedQuadId.value === quad.id) selectedQuadId.value = '';
    if (compareQuadId.value === quad.id) compareQuadId.value = '';
    if (selectedSession.value?.quadId === quad.id) selectedSession.value = null;
    await refresh();
    notice.value = t('fleet.noticeQuadDeleted');
  });
}

async function clearAll(): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm(t('fleet.confirmClearAll'))) {
    return;
  }
  await guarded(async () => {
    await repo.clearAll();
    selectedSession.value = null;
    selectedQuadId.value = '';
    compareQuadId.value = '';
    await refresh();
    notice.value = t('fleet.noticeAllCleared');
  });
}

function downloadRecord(record: StoredSession['record']): void {
  const exportBundle = buildProjectExport([record], '0.2.1-alpha', new Date().toISOString());
  downloadTextFile(exportBundle.fileName, exportBundle.jsonText);
  privacyNotice.value = exportBundle.privacyWarning;
}

function exportGarage(): void {
  if (sessions.value.length === 0) return;
  const exportBundle = buildProjectExport(
    sessions.value.map((session) => session.record),
    '0.2.1-alpha',
    new Date().toISOString(),
  );
  downloadTextFile(exportBundle.fileName, exportBundle.jsonText);
  privacyNotice.value = exportBundle.privacyWarning;
}

async function addImportedProject(): Promise<void> {
  const repo = repository.value;
  const project = store.importedProject;
  if (repo === null || project === null) return;
  if (selectedQuadId.value === '') {
    errorText.value = t('fleet.noticeSelectQuad');
    return;
  }
  await guarded(async () => {
    for (const record of project.sessions) {
      await repo.putSession({
        id: newId('session'),
        quadId: selectedQuadId.value,
        savedAt: new Date().toISOString(),
        record,
        fft: null,
      });
    }
    await refresh();
    notice.value = t('fleet.noticeImported', { count: project.sessions.length });
  });
}

watch(
  () => props.demoSignal ?? 0,
  (next, previous) => {
    if (next > previous && repository.value !== null) void loadWearDemo();
  },
);

onMounted(() => {
  void (async () => {
    repository.value = await openFleetRepository();
    dbState.value = repository.value === null ? 'unavailable' : 'ready';
    if (repository.value !== null) {
      await guarded(refresh);
      if ((props.demoSignal ?? 0) > 0) await loadWearDemo();
    }
  })();
});
</script>

<template>
  <section class="panel" aria-labelledby="fleet-title">
    <div class="panel-head">
      <h2 id="fleet-title">{{ t('panel.fleet') }}</h2>
      <span class="chip chip-caution">{{ t('fleet.chip') }}</span>
    </div>

    <div class="panel-body">
      <p v-if="dbState === 'loading'" class="empty">{{ t('fleet.loading') }}</p>
      <p v-else-if="dbState === 'unavailable'" class="alert alert-caution" role="status">
        {{ t('fleet.unavailable') }}
      </p>

      <template v-else>
        <div class="row">
          <label class="field">
            <span>{{ t('fleet.quadName') }}</span>
            <input v-model="newQuadName" type="text" :placeholder="t('fleet.quadNamePlaceholder')" />
          </label>
          <label class="field field-narrow">
            <span>{{ t('fleet.class') }}</span>
            <select v-model="newQuadClass">
              <option v-for="id in QUAD_CLASSES" :key="id" :value="id">{{ localizeProfile(id) }}</option>
            </select>
          </label>
          <label class="field">
            <span>{{ t('fleet.notes') }}</span>
            <input v-model="newQuadNotes" type="text" :placeholder="t('fleet.notesPlaceholder')" />
          </label>
          <button type="button" class="btn" :disabled="newQuadName.trim() === ''" @click="addQuad">
            {{ t('fleet.addQuad') }}
          </button>
        </div>

        <div class="row">
          <label class="field field-narrow">
            <span>{{ t('fleet.activeQuad') }}</span>
            <select v-model="selectedQuadId">
              <option value="" disabled>{{ t('fleet.selectPlaceholder') }}</option>
              <option v-for="quad in quads" :key="quad.id" :value="quad.id">{{ quad.name }}</option>
            </select>
          </label>
          <button
            type="button"
            class="btn"
            :disabled="selectedQuadId === '' || (store.backup === null && store.logInfo === null)"
            @click="saveCurrentSession"
          >
            {{ t('fleet.saveCurrent') }}
          </button>
          <button type="button" class="btn btn-quiet" :disabled="sessions.length === 0" @click="exportGarage">
            {{ t('fleet.exportGarage') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="store.importedProject === null || selectedQuadId === ''"
            @click="addImportedProject"
          >
            {{ t('fleet.addImported') }}
          </button>
        </div>

        <p v-if="notice !== null" class="alert alert-caution" role="status">{{ notice }}</p>
        <p v-if="privacyNotice !== null" class="alert alert-caution" role="status">{{ privacyNotice }}</p>
        <p v-if="errorText !== null" class="alert alert-error" role="alert">{{ errorText }}</p>

        <h3>{{ t('fleet.quadsTitle') }}</h3>
        <p v-if="quads.length === 0" class="empty">{{ t('fleet.quadsEmpty') }}</p>
        <table v-else class="table">
          <caption class="sr-only">{{ t('fleet.quadsCaption') }}</caption>
          <thead>
            <tr>
              <th scope="col">{{ t('fleet.colQuad') }}</th>
              <th scope="col">{{ t('fleet.colClass') }}</th>
              <th scope="col">{{ t('fleet.colSessions') }}</th>
              <th scope="col">{{ t('fleet.colActions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="quad in quads" :key="quad.id">
              <th scope="row">
                {{ quad.name }}
                <span v-if="quad.notes !== ''" class="empty">· {{ quad.notes }}</span>
              </th>
              <td>{{ localizeProfile(quad.craftClass) }}</td>
              <td>{{ quadSessions(quad.id).length }}</td>
              <td>
                <button type="button" class="btn btn-quiet" @click="deleteQuad(quad)">
                  {{ t('fleet.deleteQuad') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <h3>{{ t('fleet.sessionsTitle') }}</h3>
        <p v-if="sessions.length === 0" class="empty">{{ t('fleet.sessionsEmpty') }}</p>
        <table v-else class="table">
          <caption class="sr-only">{{ t('fleet.sessionsCaption') }}</caption>
          <thead>
            <tr>
              <th scope="col">{{ t('fleet.colSaved') }}</th>
              <th scope="col">{{ t('fleet.colQuad') }}</th>
              <th scope="col">{{ t('fleet.colMode') }}</th>
              <th scope="col">{{ t('fleet.colFft') }}</th>
              <th scope="col">{{ t('fleet.colActions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="session in sessions" :key="session.id">
              <th scope="row">{{ session.savedAt }}</th>
              <td>{{ quads.find((quad) => quad.id === session.quadId)?.name ?? session.quadId }}</td>
              <td>{{ localizeMode(session.record.mode) }} / {{ localizeProfile(session.record.profile) }}</td>
              <td>{{ session.fft === null ? t('fleet.fftNone') : t('fleet.fftSnapshot') }}</td>
              <td>
                <button type="button" class="btn btn-quiet" @click="selectedSession = session">
                  {{ t('fleet.open') }}
                </button>
                <button type="button" class="btn btn-quiet" @click="deleteSession(session)">
                  {{ t('fleet.delete') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <template v-if="selectedSession !== null">
          <h3>{{ t('fleet.openedTitle') }}</h3>
          <dl class="kv">
            <div><dt>{{ t('fleet.colSaved') }}</dt><dd>{{ selectedSession.savedAt }}</dd></div>
            <div><dt>{{ t('fleet.modeProfile') }}</dt><dd>{{ localizeMode(selectedSession.record.mode) }} / {{ localizeProfile(selectedSession.record.profile) }}</dd></div>
            <div><dt>{{ t('fleet.planDeltas') }}</dt><dd>{{ selectedSession.record.plan?.deltas.length ?? 0 }}</dd></div>
          </dl>
          <details class="ui-disclosure">
            <summary>{{ t('common.technicalDetails') }}</summary>
            <div class="ui-disclosure-body">
              <dl class="kv">
                <div><dt>{{ t('fleet.recordId') }}</dt><dd><code>{{ selectedSession.record.id }}</code></dd></div>
                <div><dt>{{ t('fleet.backupSha') }}</dt><dd><code class="sha">{{ selectedSession.record.rawCliBackup?.sha256 ?? '—' }}</code></dd></div>
              </dl>
            </div>
          </details>
          <button type="button" class="btn btn-quiet" @click="downloadRecord(selectedSession.record)">
            {{ t('fleet.exportThis') }}
          </button>
        </template>

        <h3>{{ t('fleet.compareTitle') }}</h3>
        <div class="row">
          <button type="button" class="btn" @click="loadWearDemo">
            {{ t('fleet.tryDemo') }}
          </button>
          <span class="empty">{{ t('fleet.demoHint') }}</span>
        </div>
        <label class="field field-narrow">
          <span>{{ t('fleet.compareLabel') }}</span>
          <select v-model="compareQuadId">
            <option value="" disabled>{{ t('fleet.selectPlaceholder') }}</option>
            <option v-for="quad in quads" :key="quad.id" :value="quad.id">{{ quad.name }}</option>
          </select>
        </label>
        <p v-if="fftSessions(compareQuadId).length < 2" class="empty">
          {{ t('fleet.compareEmpty') }}
        </p>
        <template v-else-if="compareResult !== null">
          <p>
            {{ t('fleet.statusLabel') }}
            <span
              class="chip"
              :class="compareResult.status === 'warn' ? 'chip-fail' : compareResult.status === 'ok' ? 'chip-ok' : 'chip-disabled'"
            >
              {{ statusText(compareResult.status) }}
            </span>
            {{ t('fleet.warnThreshold', { db: compareResult.thresholdDb }) }}
          </p>
          <p v-if="compareResult.deltas.length === 0" class="empty">
            {{ t('fleet.insufficientFft') }}
          </p>
          <div
            v-else
            class="wear-chart"
            role="img"
            :aria-label="t('fleet.chartAria')"
          >
            <div v-for="(delta, index) in compareResult.deltas" :key="index" class="wear-row">
              <span class="wear-label">{{ localizeFleetBand(delta.bandId, delta.label) }} · {{ delta.axis }}</span>
              <span class="wear-track">
                <span
                  class="wear-fill"
                  :class="delta.status === 'warn' ? 'wear-warn' : delta.status === 'ok' ? 'wear-ok' : 'wear-none'"
                  :style="{ width: deltaBarWidth(delta.deltaDb) }"
                ></span>
              </span>
              <span class="wear-value">
                {{ delta.deltaDb === null ? '—' : `${delta.deltaDb.toFixed(1)} dB` }}
              </span>
            </div>
          </div>
          <table v-if="compareResult.deltas.length > 0" class="table">
            <caption class="sr-only">{{ t('fleet.tableCaption') }}</caption>
            <thead>
              <tr>
                <th scope="col">{{ t('fleet.colBand') }}</th>
                <th scope="col">{{ t('fleet.colAxis') }}</th>
                <th scope="col">{{ t('fleet.colPreviousDb') }}</th>
                <th scope="col">{{ t('fleet.colCurrentDb') }}</th>
                <th scope="col">{{ t('fleet.colDelta') }}</th>
                <th scope="col">{{ t('fleet.colStatus') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(delta, index) in compareResult.deltas" :key="index">
                <th scope="row">{{ localizeFleetBand(delta.bandId, delta.label) }}</th>
                <td>{{ delta.axis }}</td>
                <td>{{ delta.previousDb === null ? '—' : delta.previousDb.toFixed(1) }}</td>
                <td>{{ delta.currentDb === null ? '—' : delta.currentDb.toFixed(1) }}</td>
                <td>{{ delta.deltaDb === null ? '—' : delta.deltaDb.toFixed(1) }}</td>
                <td>
                  <span
                    class="chip"
                    :class="delta.status === 'warn' ? 'chip-fail' : delta.status === 'ok' ? 'chip-ok' : 'chip-disabled'"
                  >
                    {{ statusText(delta.status) }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </template>

        <div class="row">
          <button type="button" class="btn btn-quiet" @click="clearAll">
            {{ t('fleet.clearAll') }}
          </button>
        </div>
      </template>
    </div>
  </section>
</template>
