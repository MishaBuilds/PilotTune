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
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();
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
    errorText.value = 'IndexedDB is unavailable, so the wear demo cannot be saved.';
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
    notice.value =
      'Fleet wear demo loaded: fresh vs worn bearing (+12–18 dB around 350 Hz).';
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
    notice.value = `Quad "${quad.name}" added.`;
  });
}

async function saveCurrentSession(): Promise<void> {
  const repo = repository.value;
  if (repo === null) return;
  const record = store.snapshotSessionRecord();
  if (record === null) {
    errorText.value = 'Nothing to save yet: load a backup or a log first.';
    return;
  }
  if (selectedQuadId.value === '') {
    errorText.value = 'Add or select a quad first.';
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
    notice.value = fft === null
      ? 'Session saved (no FFT snapshot in this session).'
      : 'Session saved with a compact FFT snapshot.';
  });
}

async function deleteSession(session: StoredSession): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm('Delete this saved session?')) return;
  await guarded(async () => {
    await repo.deleteSession(session.id);
    if (selectedSession.value?.id === session.id) selectedSession.value = null;
    await refresh();
    notice.value = 'Session deleted.';
  });
}

async function deleteQuad(quad: QuadRecord): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm(`Delete "${quad.name}" and all its saved sessions?`)) {
    return;
  }
  await guarded(async () => {
    await repo.deleteQuad(quad.id);
    if (selectedQuadId.value === quad.id) selectedQuadId.value = '';
    if (compareQuadId.value === quad.id) compareQuadId.value = '';
    if (selectedSession.value?.quadId === quad.id) selectedSession.value = null;
    await refresh();
    notice.value = 'Quad and its sessions deleted.';
  });
}

async function clearAll(): Promise<void> {
  const repo = repository.value;
  if (repo === null || !window.confirm('Delete every quad and saved session on this device?')) {
    return;
  }
  await guarded(async () => {
    await repo.clearAll();
    selectedSession.value = null;
    selectedQuadId.value = '';
    compareQuadId.value = '';
    await refresh();
    notice.value = 'All local fleet data cleared.';
  });
}

function downloadRecord(record: StoredSession['record']): void {
  const exportBundle = buildProjectExport([record], '0.2.0-alpha', new Date().toISOString());
  downloadTextFile(exportBundle.fileName, exportBundle.jsonText);
}

function exportGarage(): void {
  if (sessions.value.length === 0) return;
  const exportBundle = buildProjectExport(
    sessions.value.map((session) => session.record),
    '0.2.0-alpha',
    new Date().toISOString(),
  );
  downloadTextFile(exportBundle.fileName, exportBundle.jsonText);
}

async function addImportedProject(): Promise<void> {
  const repo = repository.value;
  const project = store.importedProject;
  if (repo === null || project === null) return;
  if (selectedQuadId.value === '') {
    errorText.value = 'Select a quad for the imported sessions.';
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
    notice.value = `${project.sessions.length} imported session(s) added to the garage.`;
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
      <span class="chip chip-caution">IndexedDB · stays on this device</span>
    </div>

    <div class="panel-body">
      <p v-if="dbState === 'loading'" class="empty">Opening local storage…</p>
      <p v-else-if="dbState === 'unavailable'" class="alert alert-caution" role="status">
        IndexedDB is unavailable or blocked (private window?). Fleet history is disabled; JSON
        export/import above still works.
      </p>

      <template v-else>
        <div class="row">
          <label class="field">
            <span>Quad name</span>
            <input v-model="newQuadName" type="text" placeholder="e.g. Race quad #1" />
          </label>
          <label class="field field-narrow">
            <span>Class</span>
            <select v-model="newQuadClass">
              <option v-for="id in QUAD_CLASSES" :key="id" :value="id">{{ id }}</option>
            </select>
          </label>
          <label class="field">
            <span>Notes</span>
            <input v-model="newQuadNotes" type="text" placeholder="motors, props, frame…" />
          </label>
          <button type="button" class="btn" :disabled="newQuadName.trim() === ''" @click="addQuad">
            Add quad
          </button>
        </div>

        <div class="row">
          <label class="field field-narrow">
            <span>Active quad</span>
            <select v-model="selectedQuadId">
              <option value="" disabled>select…</option>
              <option v-for="quad in quads" :key="quad.id" :value="quad.id">{{ quad.name }}</option>
            </select>
          </label>
          <button
            type="button"
            class="btn"
            :disabled="selectedQuadId === '' || (store.backup === null && store.logInfo === null)"
            @click="saveCurrentSession"
          >
            Save current session to garage
          </button>
          <button type="button" class="btn btn-quiet" :disabled="sessions.length === 0" @click="exportGarage">
            Export garage JSON
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="store.importedProject === null || selectedQuadId === ''"
            @click="addImportedProject"
          >
            Add imported project to garage
          </button>
        </div>

        <p v-if="notice !== null" class="alert alert-caution" role="status">{{ notice }}</p>
        <p v-if="errorText !== null" class="alert alert-error" role="alert">{{ errorText }}</p>

        <h3>Quads</h3>
        <p v-if="quads.length === 0" class="empty">No quads yet. Add one above.</p>
        <table v-else class="table">
          <caption class="sr-only">Saved quads and their sessions</caption>
          <thead>
            <tr>
              <th scope="col">Quad</th>
              <th scope="col">Class</th>
              <th scope="col">Sessions</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="quad in quads" :key="quad.id">
              <th scope="row">
                {{ quad.name }}
                <span v-if="quad.notes !== ''" class="empty">· {{ quad.notes }}</span>
              </th>
              <td>{{ quad.craftClass }}</td>
              <td>{{ quadSessions(quad.id).length }}</td>
              <td>
                <button type="button" class="btn btn-quiet" @click="deleteQuad(quad)">
                  Delete quad
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <h3>Saved sessions</h3>
        <p v-if="sessions.length === 0" class="empty">No saved sessions yet.</p>
        <table v-else class="table">
          <caption class="sr-only">Saved sessions</caption>
          <thead>
            <tr>
              <th scope="col">Saved</th>
              <th scope="col">Quad</th>
              <th scope="col">Mode</th>
              <th scope="col">FFT</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="session in sessions" :key="session.id">
              <th scope="row">{{ session.savedAt }}</th>
              <td>{{ quads.find((quad) => quad.id === session.quadId)?.name ?? session.quadId }}</td>
              <td>{{ session.record.mode }} / {{ session.record.profile }}</td>
              <td>{{ session.fft === null ? 'none' : 'snapshot' }}</td>
              <td>
                <button type="button" class="btn btn-quiet" @click="selectedSession = session">
                  Open
                </button>
                <button type="button" class="btn btn-quiet" @click="deleteSession(session)">
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <template v-if="selectedSession !== null">
          <h3>Opened session</h3>
          <dl class="kv">
            <div><dt>Saved</dt><dd>{{ selectedSession.savedAt }}</dd></div>
            <div><dt>Mode / profile</dt><dd>{{ selectedSession.record.mode }} / {{ selectedSession.record.profile }}</dd></div>
            <div><dt>Plan deltas</dt><dd>{{ selectedSession.record.plan?.deltas.length ?? 0 }}</dd></div>
          </dl>
          <details class="ui-disclosure">
            <summary>{{ t('common.technicalDetails') }}</summary>
            <div class="ui-disclosure-body">
              <dl class="kv">
                <div><dt>Record id</dt><dd><code>{{ selectedSession.record.id }}</code></dd></div>
                <div><dt>Backup SHA-256</dt><dd><code class="sha">{{ selectedSession.record.rawCliBackup?.sha256 ?? '—' }}</code></dd></div>
              </dl>
            </div>
          </details>
          <button type="button" class="btn btn-quiet" @click="downloadRecord(selectedSession.record)">
            Export this session JSON
          </button>
        </template>

        <h3>Wear / noise comparison</h3>
        <div class="row">
          <button type="button" class="btn" @click="loadWearDemo">
            Try Demo: Fleet Wear Compare
          </button>
          <span class="empty">Seeds one demo quad with a fresh and a worn-bearing session.</span>
        </div>
        <label class="field field-narrow">
          <span>Compare latest two sessions of</span>
          <select v-model="compareQuadId">
            <option value="" disabled>select…</option>
            <option v-for="quad in quads" :key="quad.id" :value="quad.id">{{ quad.name }}</option>
          </select>
        </label>
        <p v-if="fftSessions(compareQuadId).length < 2" class="empty">
          Save at least two sessions with FFT data for this quad to compare noise.
        </p>
        <template v-else-if="compareResult !== null">
          <p>
            Status:
            <span
              class="chip"
              :class="compareResult.status === 'warn' ? 'chip-fail' : compareResult.status === 'ok' ? 'chip-ok' : 'chip-disabled'"
            >
              {{ compareResult.status }}
            </span>
            · warn threshold {{ compareResult.thresholdDb }} dB
          </p>
          <p v-if="compareResult.deltas.length === 0" class="empty">
            Insufficient FFT data in one of the sessions.
          </p>
          <div
            v-else
            class="wear-chart"
            role="img"
            aria-label="Noise change by band and axis in dB, worn session minus fresh session"
          >
            <div v-for="(delta, index) in compareResult.deltas" :key="index" class="wear-row">
              <span class="wear-label">{{ delta.label }} · {{ delta.axis }}</span>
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
            <caption class="sr-only">Noise delta by band and axis</caption>
            <thead>
              <tr>
                <th scope="col">Band</th>
                <th scope="col">Axis</th>
                <th scope="col">Previous dB</th>
                <th scope="col">Current dB</th>
                <th scope="col">Delta</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(delta, index) in compareResult.deltas" :key="index">
                <th scope="row">{{ delta.label }}</th>
                <td>{{ delta.axis }}</td>
                <td>{{ delta.previousDb === null ? '—' : delta.previousDb.toFixed(1) }}</td>
                <td>{{ delta.currentDb === null ? '—' : delta.currentDb.toFixed(1) }}</td>
                <td>{{ delta.deltaDb === null ? '—' : delta.deltaDb.toFixed(1) }}</td>
                <td>
                  <span
                    class="chip"
                    :class="delta.status === 'warn' ? 'chip-fail' : delta.status === 'ok' ? 'chip-ok' : 'chip-disabled'"
                  >
                    {{ delta.status }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </template>

        <div class="row">
          <button type="button" class="btn btn-quiet" @click="clearAll">
            Clear all local data
          </button>
        </div>
      </template>
    </div>
  </section>
</template>
