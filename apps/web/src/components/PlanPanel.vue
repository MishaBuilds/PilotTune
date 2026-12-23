<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { RiskLevel, SettingDelta } from '@pilottune/tuner-rules';
import { cliBlockText, rollbackBlockText } from '../lib/cli-text';
import { copyText, isClipboardAvailable } from '../lib/clipboard';
import { dependentWarnings } from '../lib/plan-selection';
import { reasonCard } from '../lib/reason-codes';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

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

function riskBadge(risk: RiskLevel): string {
  return risk === 'high' ? 'danger' : risk === 'medium' ? 'warn' : 'ok';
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
      <span
        v-if="store.plan !== null"
        class="ui-badge"
        :class="store.plan.writeRecommendationsAllowed ? 'ok' : 'danger'"
      >
        {{ t('plan.writeRecommendations') }}
        {{
          store.plan.writeRecommendationsAllowed
            ? t('plan.writeAllowed')
            : t('plan.writeBlocked')
        }}
      </span>
    </div>

    <div class="panel-body">
      <p v-if="store.planGate.ok === false" class="alert alert-error" role="alert">
        <strong>{{ t('plan.blocked') }}</strong> {{ store.planGate.reason }}
      </p>

      <div class="ui-row-center">
        <button type="button" class="ui-btn primary" @click="store.buildPlanNow()">
          {{ t('plan.build') }}
        </button>
        <span v-if="store.plan !== null" class="ui-badge">
          {{ t('plan.firmware') }} {{ store.plan.firmware.raw }}
        </span>
      </div>

      <div v-if="store.planBlockers !== null" class="alert alert-error" role="alert">
        <p v-for="blocker in store.planBlockers" :key="blocker.code">
          <code>{{ blocker.code }}</code>: {{ blocker.message }}
        </p>
      </div>

      <template v-if="store.plan !== null">
        <div v-if="store.plan.deltas.length === 0" class="ui-empty">
          <span class="ui-empty-icon" aria-hidden="true">◎</span>
          <p>{{ t('plan.noDeltas') }}</p>
          <button type="button" class="ui-btn secondary" @click="store.buildPlanNow()">
            {{ t('plan.build') }}
          </button>
        </div>

        <div
          v-else
          class="rec-list"
          role="group"
          :aria-label="t('plan.cardListAria')"
        >
          <article
            v-for="(delta, index) in store.plan.deltas"
            :key="delta.key"
            class="rec-card"
            :class="{ selected: isSelected(delta.key) }"
          >
            <input
              :id="`rec-${index}`"
              type="checkbox"
              :checked="isSelected(delta.key)"
              :aria-label="t('plan.includeAria', { key: delta.key })"
              @change="toggle(delta.key)"
            />
            <div class="rec-body">
              <label :for="`rec-${index}`" class="rec-head">
                <code class="rec-key">{{ delta.key }}</code>
                <span class="rec-change">
                  <code>{{ delta.oldValue }}</code>
                  <span aria-hidden="true">→</span>
                  <code>{{ delta.newValue }}</code>
                </span>
                <span class="ui-badge" :class="riskBadge(card(delta).risk)">
                  {{ t('plan.risk', { risk: card(delta).risk }) }}
                </span>
              </label>
              <p class="rec-title">{{ card(delta).title }}</p>
              <p class="rec-why">{{ card(delta).why }}</p>
              <details class="ui-disclosure ui-disclosure-inline">
                <summary>{{ t('plan.technicalDetails') }}</summary>
                <div class="ui-disclosure-body">
                  <dl class="plan-detail-grid">
                    <div>
                      <dt>{{ t('plan.reasonCode') }}</dt>
                      <dd><code>{{ delta.reasonCode }}</code></dd>
                    </div>
                    <div>
                      <dt>{{ t('plan.colConfidence') }}</dt>
                      <dd>{{ delta.confidence.toFixed(2) }}</dd>
                    </div>
                    <div>
                      <dt>{{ t('plan.colClamp') }}</dt>
                      <dd>
                        <template v-if="delta.clamped">
                          {{ t('plan.clamped', { value: delta.requestedValue ?? '—' }) }}
                        </template>
                        <template v-else>{{ t('plan.no') }}</template>
                      </dd>
                    </div>
                  </dl>
                </div>
              </details>
            </div>
          </article>
        </div>

        <div v-if="store.plan.deltas.length > 0" class="ui-card plan-summary">
          <div class="plan-summary-count">
            <strong>{{ t('plan.selected', { selected: selectedCount, total: deltas.length }) }}</strong>
            <span>{{ t('plan.summaryHint') }}</span>
          </div>
          <div class="plan-summary-actions">
            <button
              type="button"
              class="ui-btn ghost compact"
              :disabled="allSelected"
              @click="selectAll"
            >
              {{ t('plan.selectAll') }}
            </button>
            <button
              type="button"
              class="ui-btn ghost compact"
              :disabled="selectedCount === 0"
              @click="selectNone"
            >
              {{ t('plan.none') }}
            </button>
            <button
              type="button"
              class="ui-btn primary cta"
              :disabled="!canCopyCli"
              @click="copyCli"
            >
              {{ t('plan.copyCli') }}
            </button>
            <button
              type="button"
              class="ui-btn secondary cta"
              :disabled="rollbackText === ''"
              @click="copyRollback"
            >
              {{ t('plan.copyRollback') }}
            </button>
          </div>
        </div>

        <template v-if="store.plan.writeRecommendationsAllowed">
          <div v-if="conflictWarnings.length > 0" class="alert alert-caution" role="alert">
            <p v-for="warning in conflictWarnings" :key="warning">
              <strong>{{ t('plan.pairedUnchecked') }}</strong> {{ warning }}
            </p>
          </div>

          <div class="cli-grid">
            <div class="cli-block">
              <div class="cli-block-head">
                <h3>{{ t('plan.cliHeading', { count: selectedCount }) }}</h3>
                <button
                  type="button"
                  class="ui-btn secondary compact"
                  :disabled="!canCopyCli"
                  @click="copyCli"
                >
                  {{ t('plan.copyCli') }}
                </button>
              </div>
              <pre class="cli-preview" :aria-label="t('plan.cliPreviewAria')">{{
                cliText === '' ? t('plan.noSelection') : cliText
              }}</pre>
            </div>
            <div class="cli-block">
              <div class="cli-block-head">
                <h3>{{ t('plan.rollbackHeading') }}</h3>
                <button
                  type="button"
                  class="ui-btn secondary compact"
                  :disabled="rollbackText === ''"
                  @click="copyRollback"
                >
                  {{ t('plan.copyRollback') }}
                </button>
              </div>
              <pre class="cli-preview" :aria-label="t('plan.rollbackPreviewAria')">{{
                rollbackText === '' ? t('plan.noSelection') : rollbackText
              }}</pre>
            </div>
          </div>

          <p v-if="!clipboardReady" class="empty">{{ t('plan.clipboardUnavailable') }}</p>
          <p v-if="copyState === 'copied'" class="empty" role="status">{{ t('plan.copied') }}</p>
          <template v-if="copyState === 'fallback'">
            <div class="plan-fallback">
              <p class="empty">{{ t('plan.fallback') }}</p>
              <label class="field">
                <span>{{ t('plan.cliBlock') }}</span>
                <textarea
                  readonly
                  rows="5"
                  spellcheck="false"
                  :value="cliText"
                  @focus="selectFallback"
                ></textarea>
              </label>
              <label class="field">
                <span>{{ t('plan.rollbackBlock') }}</span>
                <textarea
                  readonly
                  rows="5"
                  spellcheck="false"
                  :value="rollbackText"
                  @focus="selectFallback"
                ></textarea>
              </label>
            </div>
          </template>
          <p class="empty">{{ t('plan.pasteNote') }}</p>
        </template>

        <details class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <p>
              Plan <code>{{ store.plan.id }}</code> · {{ t('plan.firmware') }}
              <code>{{ store.plan.firmware.raw }}</code>
            </p>
            <h3>{{ t('plan.diagnostics') }}</h3>
            <ul v-if="store.plan.diagnostics.length > 0" class="hint-list">
              <li
                v-for="(entry, index) in store.plan.diagnostics"
                :key="index"
                class="hint-item"
              >
                <span :class="entry.severity === 'warning' ? 'ui-badge warn' : 'ui-badge ok'">
                  {{ entry.severity }}
                </span>
                <code>{{ entry.code }}</code> {{ entry.message }}
              </li>
            </ul>
            <p v-else class="empty">{{ t('plan.noDiagnostics') }}</p>
          </div>
        </details>
      </template>

      <p v-else-if="store.planGate.ok" class="empty">{{ t('plan.gatesPassed') }}</p>
    </div>
  </section>
</template>
