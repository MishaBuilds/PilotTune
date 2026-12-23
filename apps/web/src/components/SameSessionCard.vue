<script setup lang="ts">
import { computed } from 'vue';
import type { IdentityFieldCheck } from '@pilottune/tuner-rules';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const statusClass = computed(() => {
  const status = store.sameSession?.status ?? null;
  switch (status) {
    case 'verified':
      return 'chip chip-ok';
    case 'mismatch':
    case 'firmware-mismatch':
      return 'chip chip-fail';
    case 'insufficient-identity':
    case 'missing-backup':
    case 'not-applicable-stick-first':
      return 'chip chip-disabled';
    default:
      return 'chip chip-caution';
  }
});

function fieldLabel(field: IdentityFieldCheck['field']): string {
  switch (field) {
    case 'craftName':
      return 'craft_name';
    case 'buildDate':
      return 'build_date';
    case 'gitHash':
      return 'git_hash';
  }
}

function matchText(match: boolean | null): string {
  if (match === null) return 'missing on one side';
  return match ? '✓ match' : '✗ mismatch';
}
</script>

<template>
  <section class="panel" aria-labelledby="same-session-title">
    <div class="panel-head">
      <h2 id="same-session-title">{{ t('panel.sameSession') }}</h2>
      <span v-if="store.sameSession !== null" :class="statusClass">{{ store.sameSession.status }}</span>
    </div>

    <div class="panel-body">
      <p v-if="store.sameSession === null" class="empty">
        Load a diff all backup and a log to compare their identity.
      </p>

      <template v-else>
        <p v-if="store.sameSession.status === 'verified'" class="empty">
          Backup and log identity agree on at least one field with no contradictions. Write
          recommendations are allowed once the other gates pass.
        </p>
        <div
          v-else-if="store.sameSession.status !== 'not-applicable-stick-first'"
          class="alert alert-error"
          role="alert"
        >
          Write recommendations are blocked: status
          <code>{{ store.sameSession.status }}</code>. No CLI block will be generated.
        </div>

        <details v-if="store.sameSession.fields.length > 0" class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <div class="table-scroll">
              <table class="table">
                <caption class="sr-only">
                  Identity fields of the backup and the log
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Backup</th>
                    <th scope="col">Log</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="field in store.sameSession.fields" :key="field.field">
                    <th scope="row">{{ fieldLabel(field.field) }}</th>
                    <td>{{ field.backupValue ?? '—' }}</td>
                    <td>{{ field.logValue ?? '—' }}</td>
                    <td>{{ matchText(field.match) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="empty">
              Backup SHA-256: <code class="sha">{{ store.sameSession.backupSha256 ?? '—' }}</code>
            </p>
          </div>
        </details>
      </template>
    </div>
  </section>
</template>
