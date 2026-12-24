<script setup lang="ts">
/**
 * PR-15 migration wizard. Reads a BF 4.5 `diff all`, moves D-term values
 * profile by profile, and prints a reviewable CLI script. It never saves and
 * never talks to the FC.
 */
import { computed, ref } from 'vue';
import { migrateDiffAll, type MigrationEntry } from '@pilottune/tuner-rules';
import { copyText } from '../lib/clipboard';
import { useI18n } from '../lib/i18n';
import { localizeMigrationMessage, localizeMigrationSection } from '../lib/i18n/dynamic';

type TargetFamily = '2025.12' | '2026.12+';

const { t } = useI18n();

interface MigrationTable {
  readonly id: string;
  readonly title: string;
  readonly chip: string;
  readonly rows: readonly MigrationEntry[];
}

const inputText = ref('');
const target = ref<TargetFamily>('2025.12');
const copyNote = ref<string | null>(null);
const fallbackVisible = ref(false);

const DEMO_BF45_DIFF = `# diff all

# version
# Betaflight / STM32F411 (SXR411) 4.5.0 Jan 01 2025 / 00:00:00 (abc123) MSP API: 1.46

# master
set dshot_idle_value = 550
set simplified_dmax_gain = 40
set debug_mode = GYRO_SCALED
set align_gyro = CW_90

profile 0
# profile 0
set d_min_roll = 32
set d_roll = 40
set d_min_pitch = 0
set d_pitch = 38
set d_min_yaw = 20
set feedforward_jitter_factor = 7
set feedforward_transition = 20

profile 1
# profile 1
set d_min_roll = 24
set d_roll = 34

rateprofile 0
# rateprofile 0
set rates_type = ACTUAL`;

const result = computed(() =>
  inputText.value.trim() === ''
    ? null
    : migrateDiffAll(inputText.value, { from: '4.5', to: target.value }),
);

const tables = computed<readonly MigrationTable[]>(() => {
  const migration = result.value;
  if (migration === null || !migration.ok) return [];
  const candidates: MigrationTable[] = [
    {
      id: 'renamed',
      title: t('migration.tableRenamed'),
      chip: 'chip-caution',
      rows: migration.renamed,
    },
    {
      id: 'removed',
      title: t('migration.tableRemoved'),
      chip: 'chip-fail',
      rows: migration.removed,
    },
    {
      id: 'manual',
      title: t('migration.tableManual'),
      chip: 'chip-caution',
      rows: migration.needsManualReview,
    },
    {
      id: 'defaults',
      title: t('migration.tableDefaults'),
      chip: 'chip',
      rows: migration.changedDefaultsInfo,
    },
  ];
  return candidates.filter((table) => table.rows.length > 0);
});

const canCopy = computed(() => result.value !== null && result.value.ok && result.value.cliScript !== '');

function loadDemo(): void {
  inputText.value = DEMO_BF45_DIFF;
  copyNote.value = null;
  fallbackVisible.value = false;
}

async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file !== undefined) {
    inputText.value = await file.text();
    copyNote.value = null;
    fallbackVisible.value = false;
  }
  input.value = '';
}

async function copyCli(): Promise<void> {
  const migration = result.value;
  if (migration === null || !migration.ok) return;
  const outcome = await copyText(migration.cliScript);
  if (outcome === 'copied') {
    copyNote.value = t('migration.copyNoteCopied');
    fallbackVisible.value = false;
  } else {
    copyNote.value = t('migration.copyNoteFallback');
    fallbackVisible.value = true;
  }
}
</script>

<template>
  <section class="panel" aria-labelledby="migration-title">
    <div class="panel-head">
      <h2 id="migration-title">{{ t('panel.migration') }}</h2>
      <span class="chip">{{ t('migration.chip') }}</span>
    </div>

    <div class="panel-body">
      <p class="empty">
        {{ t('migration.ledeBefore') }}<code>profile</code>{{ t('migration.ledeBetween') }}<code>rateprofile</code>{{ t('migration.ledeAfter') }}
      </p>

      <div class="row">
        <label class="field field-narrow">
          <span>{{ t('migration.targetFirmware') }}</span>
          <select v-model="target" :aria-label="t('migration.targetFirmwareAria')">
            <option value="2025.12">BF 2025.12</option>
            <option value="2026.12+">BF 2026.12</option>
          </select>
        </label>
        <button type="button" class="btn btn-quiet" @click="loadDemo">
          {{ t('migration.tryDemo') }}
        </button>
        <label class="btn btn-quiet">
          {{ t('migration.loadFile') }}
          <input type="file" accept=".txt,.diff,.log,text/plain" hidden @change="onFile" />
        </label>
      </div>

      <label class="field">
        <span>{{ t('migration.pasteLabel') }}</span>
        <textarea
          v-model="inputText"
          rows="8"
          spellcheck="false"
          placeholder="# diff all …"
          :aria-label="t('migration.pasteAria')"
        ></textarea>
      </label>

      <div v-if="result !== null && !result.ok" class="alert alert-error" role="alert">
        <strong>{{ t('migration.blocked') }}</strong> {{ localizeMigrationMessage(result.error ?? '') }}
      </div>

      <template v-if="result !== null && result.ok">
        <div
          v-for="warning in result.headerWarnings"
          :key="warning"
          class="alert alert-caution"
          role="status"
        >
          {{ localizeMigrationMessage(warning) }}
        </div>
        <div v-for="warning in result.warnings" :key="warning" class="alert alert-caution" role="status">
          {{ localizeMigrationMessage(warning) }}
        </div>

        <div class="row">
          <button type="button" class="btn" :disabled="!canCopy" @click="copyCli">
            {{ t('migration.copyCli') }}
          </button>
          <span class="chip chip-caution">{{ t('migration.saveManual') }}</span>
        </div>
        <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>

        <div v-for="table in tables" :key="table.id" class="table-scroll">
          <table class="table">
            <caption class="sr-only">{{ t('migration.caption', { title: table.title }) }}</caption>
            <thead>
              <tr>
                <th scope="col">
                  {{ table.title }}
                  <span :class="table.chip">{{ table.rows.length }}</span>
                </th>
                <th scope="col">{{ t('migration.colSection') }}</th>
                <th scope="col">{{ t('migration.colKey') }}</th>
                <th scope="col">{{ t('migration.colOld') }}</th>
                <th scope="col">{{ t('migration.colNew') }}</th>
                <th scope="col">{{ t('migration.colNote') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in table.rows" :key="`${table.id}-${index}-${row.key}`">
                <td></td>
                <td><code>{{ localizeMigrationSection(row.section) }}</code></td>
                <td><code>{{ row.key }}</code></td>
                <td>{{ row.oldValue ?? '-' }}</td>
                <td>{{ row.newValue ?? '-' }}</td>
                <td>{{ localizeMigrationMessage(row.message) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <details class="ui-disclosure" :open="fallbackVisible">
          <summary>{{ t('migration.scriptSummary') }}</summary>
          <pre
            class="cli-preview"
            :aria-label="t('migration.scriptAria')"
            tabindex="0"
          >{{ result.cliScript }}</pre>
        </details>
      </template>
    </div>
  </section>
</template>
