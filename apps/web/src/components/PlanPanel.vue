<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CraftProfile } from '@pilottune/tuner-rules';
import { cliBlockText, rollbackBlockText } from '../lib/cli-text';
import { copyText, isClipboardAvailable } from '../lib/clipboard';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

const PROFILES: readonly CraftProfile[] = [
  '5-inch-racing',
  '5-inch-freestyle',
  'tinywhoop-1s',
  'unknown',
];

const copyState = ref<'idle' | 'copied' | 'fallback'>('idle');
const clipboardReady = isClipboardAvailable();
const cliText = computed(() => (store.plan !== null ? cliBlockText(store.plan) : ''));
const rollbackText = computed(() => (store.plan !== null ? rollbackBlockText(store.plan) : ''));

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
      <h2 id="plan-title">Recommendations</h2>
      <label class="field field-narrow">
        <span>Craft profile</span>
        <select :value="store.profile" @change="store.setProfile(($event.target as HTMLSelectElement).value as CraftProfile)">
          <option v-for="id in PROFILES" :key="id" :value="id">{{ id }}</option>
        </select>
      </label>
    </div>

    <div class="panel-body">
      <p v-if="store.planGate.ok === false" class="alert alert-error" role="alert">
        <strong>Blocked.</strong> {{ store.planGate.reason }}
      </p>

      <button type="button" class="btn" @click="store.buildPlanNow()">Build change plan</button>

      <div v-if="store.planBlockers !== null" class="alert alert-error" role="alert">
        <p v-for="blocker in store.planBlockers" :key="blocker.code">
          <code>{{ blocker.code }}</code>: {{ blocker.message }}
        </p>
      </div>

      <template v-if="store.plan !== null">
        <p>
          Plan <code>{{ store.plan.id }}</code> · firmware
          <code>{{ store.plan.firmware.raw }}</code> ·
          <span
            :class="store.plan.writeRecommendationsAllowed ? 'chip chip-ok' : 'chip chip-fail'"
          >
            write recommendations {{ store.plan.writeRecommendationsAllowed ? 'allowed' : 'blocked' }}
          </span>
        </p>

        <table v-if="store.plan.deltas.length > 0" class="table">
          <caption class="sr-only">Proposed setting changes</caption>
          <thead>
            <tr>
              <th scope="col">Key</th>
              <th scope="col">Old</th>
              <th scope="col">New</th>
              <th scope="col">Reason</th>
              <th scope="col">Confidence</th>
              <th scope="col">Risk</th>
              <th scope="col">Clamp</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="delta in store.plan.deltas" :key="delta.key">
              <th scope="row"><code>{{ delta.key }}</code></th>
              <td><code>{{ delta.oldValue }}</code></td>
              <td><code>{{ delta.newValue }}</code></td>
              <td><code>{{ delta.reasonCode }}</code></td>
              <td>{{ delta.confidence.toFixed(2) }}</td>
              <td>{{ delta.riskLevel }}</td>
              <td>
                <span v-if="delta.clamped" class="chip chip-caution">
                  clamped (requested {{ delta.requestedValue }})
                </span>
                <span v-else class="chip chip-ok">no</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="empty">
          No deltas. The plan ran its rules; every proposal was skipped, tied, or unevaluable — see
          diagnostics.
        </p>

        <h3>Diagnostics (non-blocking)</h3>
        <ul v-if="store.plan.diagnostics.length > 0" class="hint-list">
          <li v-for="(entry, index) in store.plan.diagnostics" :key="index" class="hint-item">
            <span :class="entry.severity === 'warning' ? 'chip chip-caution' : 'chip chip-ok'">
              {{ entry.severity }}
            </span>
            <code>{{ entry.code }}</code> {{ entry.message }}
          </li>
        </ul>
        <p v-else class="empty">No diagnostics.</p>

        <template v-if="store.plan.writeRecommendationsAllowed">
          <div class="row">
            <button type="button" class="btn" :disabled="cliText === ''" @click="copyCli">
              Copy CLI
            </button>
            <button type="button" class="btn btn-quiet" :disabled="rollbackText === ''" @click="copyRollback">
              Copy Rollback
            </button>
          </div>
          <p v-if="!clipboardReady" class="empty">
            Clipboard API is unavailable in this browser context. Copy buttons will show
            selectable text instead.
          </p>
          <p v-if="copyState === 'copied'" class="empty">Copied to clipboard.</p>
          <template v-if="copyState === 'fallback'">
            <p class="empty">
              Clipboard permission denied — select the text below and copy manually.
            </p>
            <label class="field">
              <span>CLI block</span>
              <textarea readonly rows="5" spellcheck="false" :value="cliText" @focus="selectFallback"></textarea>
            </label>
            <label class="field">
              <span>Rollback block</span>
              <textarea readonly rows="5" spellcheck="false" :value="rollbackText" @focus="selectFallback"></textarea>
            </label>
          </template>
          <p class="empty">
            Paste into the Betaflight CLI yourself. PilotTune never writes to a flight
            controller. Apply → test → re-log.
          </p>
        </template>
      </template>

      <p v-else-if="store.planGate.ok" class="empty">
        Gates passed. Build the plan to see deltas with reasons, confidence, and risk.
      </p>
    </div>
  </section>
</template>
