<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { CraftProfile, RiskLevel, SettingDelta } from '@pilottune/tuner-rules';
import { cliBlockText, rollbackBlockText } from '../lib/cli-text';
import { copyText, isClipboardAvailable } from '../lib/clipboard';
import { dependentWarnings } from '../lib/plan-selection';
import { reasonCard } from '../lib/reason-codes';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const PROFILES: readonly CraftProfile[] = [
  '5-inch-racing',
  '5-inch-freestyle',
  'tinywhoop-1s',
  'unknown',
];

const copyState = ref<'idle' | 'copied' | 'fallback'>('idle');
const clipboardReady = isClipboardAvailable();
const selectedKeys = ref<ReadonlySet<string>>(new Set());

// A new plan starts with every allowed recommendation selected. Watch the
// object, not the id: the id is deterministic per mode + backup, so a rebuild
// with the same backup can change delta values under the same id.
watch(
  () => store.plan,
  () => {
    selectedKeys.value = new Set(store.plan?.deltas.map((delta) => delta.key) ?? []);
  },
  { immediate: true },
);

const deltas = computed<readonly SettingDelta[]>(() => store.plan?.deltas ?? []);
const selectedCount = computed(
  () => deltas.value.filter((delta) => selectedKeys.value.has(delta.key)).length,
);
const allSelected = computed(
  () => deltas.value.length > 0 && selectedCount.value === deltas.value.length,
);

const cliText = computed(() =>
  store.plan !== null ? cliBlockText(store.plan, selectedKeys.value) : '',
);
const rollbackText = computed(() =>
  store.plan !== null ? rollbackBlockText(store.plan, selectedKeys.value) : '',
);
const conflictWarnings = computed(() =>
  store.plan !== null ? dependentWarnings(store.plan.deltas, selectedKeys.value) : [],
);
// Never copy a CLI block that would drop a paired safety reset.
const canCopyCli = computed(() => cliText.value !== '' && conflictWarnings.value.length === 0);

function isSelected(key: string): boolean {
  return selectedKeys.value.has(key);
}

function toggle(key: string): void {
  const next = new Set(selectedKeys.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  selectedKeys.value = next;
}

function selectAll(): void {
  selectedKeys.value = new Set(deltas.value.map((delta) => delta.key));
}

function selectNone(): void {
  selectedKeys.value = new Set();
}

function card(delta: SettingDelta): ReturnType<typeof reasonCard> {
  return reasonCard(delta.reasonCode);
}

function riskChip(risk: RiskLevel): string {
  return risk === 'high' ? 'chip-fail' : risk === 'medium' ? 'chip-caution' : 'chip-ok';
}

async function copyCli(): Promise<void> {
  if (cliText.value === '') return;
  copyState.value = await copyText(cliText.value);
}

async function copyRollback(): Promise<void> {
  if (rollbackText.value === '') return;
  copyState.value = await copyText(rollbackText.value);
}

function selectFallback(event: Event): void {
  (event.target as HTMLTextAreaElement).select();
}
</script>

<template>
  <section class="panel" aria-labelledby="plan-title">
    <div class="panel-head">
      <h2 id="plan-title">{{ t('panel.plan') }}</h2>
      <label class="field field-narrow">
        <span>{{ t('plan.craftProfile') }}</span>
        <select :value="store.profile" @change="store.setProfile(($event.target as HTMLSelectElement).value as CraftProfile)">
          <option v-for="id in PROFILES" :key="id" :value="id">{{ id }}</option>
        </select>
      </label>
    </div>

    <div class="panel-body">
      <p v-if="store.planGate.ok === false" class="alert alert-error" role="alert">
        <strong>{{ t('plan.blocked') }}</strong> {{ store.planGate.reason }}
      </p>

      <button type="button" class="btn" @click="store.buildPlanNow()">{{ t('plan.build') }}</button>

      <div v-if="store.planBlockers !== null" class="alert alert-error" role="alert">
        <p v-for="blocker in store.planBlockers" :key="blocker.code">
          <code>{{ blocker.code }}</code>: {{ blocker.message }}
        </p>
      </div>

      <template v-if="store.plan !== null">
        <p>
          Plan <code>{{ store.plan.id }}</code> · {{ t('plan.firmware') }}
          <code>{{ store.plan.firmware.raw }}</code> ·
          <span
            :class="store.plan.writeRecommendationsAllowed ? 'chip chip-ok' : 'chip chip-fail'"
          >
            {{ t('plan.writeRecommendations') }}
            {{ store.plan.writeRecommendationsAllowed ? t('plan.writeAllowed') : t('plan.writeBlocked') }}
          </span>
        </p>

        <table v-if="store.plan.deltas.length > 0" class="table">
          <caption class="sr-only">{{ t('plan.tableCaption') }}</caption>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">{{ t('plan.colInclude') }}</span></th>
              <th scope="col">{{ t('plan.colKey') }}</th>
              <th scope="col">{{ t('plan.colOld') }}</th>
              <th scope="col">{{ t('plan.colNew') }}</th>
              <th scope="col">{{ t('plan.colWhy') }}</th>
              <th scope="col">{{ t('plan.colConfidence') }}</th>
              <th scope="col">{{ t('plan.colClamp') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="delta in store.plan.deltas" :key="delta.key">
              <td>
                <input
                  type="checkbox"
                  :checked="isSelected(delta.key)"
                  :aria-label="t('plan.includeAria', { key: delta.key })"
                  @change="toggle(delta.key)"
                />
              </td>
              <th scope="row"><code>{{ delta.key }}</code></th>
              <td><code>{{ delta.oldValue }}</code></td>
              <td><code>{{ delta.newValue }}</code></td>
              <td>
                <div class="reason-card">
                  <strong>{{ card(delta).title }}</strong>
                  <p>{{ card(delta).why }}</p>
                  <span :class="['chip', riskChip(card(delta).risk)]">
                    {{ t('plan.risk', { risk: card(delta).risk }) }}
                  </span>
                  <code class="reason-code">{{ delta.reasonCode }}</code>
                </div>
              </td>
              <td>{{ delta.confidence.toFixed(2) }}</td>
              <td>
                <span v-if="delta.clamped" class="chip chip-caution">
                  {{ t('plan.clamped', { value: delta.requestedValue ?? '—' }) }}
                </span>
                <span v-else class="chip chip-ok">{{ t('plan.no') }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="empty">{{ t('plan.noDeltas') }}</p>

        <div v-if="store.plan.deltas.length > 0" class="row selection-row">
          <span>{{ t('plan.selected', { selected: selectedCount, total: deltas.length }) }}</span>
          <button type="button" class="btn btn-quiet" :disabled="allSelected" @click="selectAll">
            {{ t('plan.selectAll') }}
          </button>
          <button type="button" class="btn btn-quiet" :disabled="selectedCount === 0" @click="selectNone">
            {{ t('plan.none') }}
          </button>
        </div>

        <h3>{{ t('plan.diagnostics') }}</h3>
        <ul v-if="store.plan.diagnostics.length > 0" class="hint-list">
          <li v-for="(entry, index) in store.plan.diagnostics" :key="index" class="hint-item">
            <span :class="entry.severity === 'warning' ? 'chip chip-caution' : 'chip chip-ok'">
              {{ entry.severity }}
            </span>
            <code>{{ entry.code }}</code> {{ entry.message }}
          </li>
        </ul>
        <p v-else class="empty">{{ t('plan.noDiagnostics') }}</p>

        <template v-if="store.plan.writeRecommendationsAllowed">
          <div v-if="conflictWarnings.length > 0" class="alert alert-caution" role="alert">
            <p v-for="warning in conflictWarnings" :key="warning">
              <strong>{{ t('plan.pairedUnchecked') }}</strong> {{ warning }}
            </p>
          </div>

          <h3>{{ t('plan.cliHeading', { count: selectedCount }) }}</h3>
          <pre class="cli-preview" :aria-label="t('plan.cliPreviewAria')">{{
            cliText === '' ? t('plan.noSelection') : cliText
          }}</pre>
          <h3>{{ t('plan.rollbackHeading') }}</h3>
          <pre class="cli-preview" :aria-label="t('plan.rollbackPreviewAria')">{{
            rollbackText === '' ? t('plan.noSelection') : rollbackText
          }}</pre>

          <div class="row">
            <button type="button" class="btn" :disabled="!canCopyCli" @click="copyCli">
              {{ t('plan.copyCli') }}
            </button>
            <button type="button" class="btn btn-quiet" :disabled="rollbackText === ''" @click="copyRollback">
              {{ t('plan.copyRollback') }}
            </button>
          </div>
          <p v-if="!clipboardReady" class="empty">{{ t('plan.clipboardUnavailable') }}</p>
          <p v-if="copyState === 'copied'" class="empty">{{ t('plan.copied') }}</p>
          <template v-if="copyState === 'fallback'">
            <p class="empty">{{ t('plan.fallback') }}</p>
            <label class="field">
              <span>{{ t('plan.cliBlock') }}</span>
              <textarea readonly rows="5" spellcheck="false" :value="cliText" @focus="selectFallback"></textarea>
            </label>
            <label class="field">
              <span>{{ t('plan.rollbackBlock') }}</span>
              <textarea readonly rows="5" spellcheck="false" :value="rollbackText" @focus="selectFallback"></textarea>
            </label>
          </template>
          <p class="empty">{{ t('plan.pasteNote') }}</p>
        </template>
      </template>

      <p v-else-if="store.planGate.ok" class="empty">{{ t('plan.gatesPassed') }}</p>
    </div>
  </section>
</template>
