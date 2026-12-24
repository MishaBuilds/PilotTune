<script setup lang="ts">
import { computed } from 'vue';
import type { IdentityFieldCheck } from '@pilottune/tuner-rules';
import { useI18n, type MessageKey } from '../lib/i18n';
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
  if (match === null) return t('sameSession.missingOneSide');
  return match ? t('sameSession.match') : t('sameSession.mismatch');
}

function statusText(status: string): string {
  return t(`status.${status}` as MessageKey);
}
</script>

<template>
  <section class="panel" aria-labelledby="same-session-title">
    <div class="panel-head">
      <h2 id="same-session-title">{{ t('panel.sameSession') }}</h2>
      <span v-if="store.sameSession !== null" :class="statusClass">{{ statusText(store.sameSession.status) }}</span>
    </div>

    <div class="panel-body">
      <p v-if="store.sameSession === null" class="empty">
        {{ t('sameSession.empty') }}
      </p>

      <template v-else>
        <p v-if="store.sameSession.status === 'verified'" class="empty">
          {{ t('sameSession.verified') }}
        </p>
        <div
          v-else-if="store.sameSession.status !== 'not-applicable-stick-first'"
          class="alert alert-error"
          role="alert"
        >
          {{ t('sameSession.blockedBefore') }}
          <code>{{ statusText(store.sameSession.status) }}</code>{{ t('sameSession.blockedAfter') }}
        </div>

        <details v-if="store.sameSession.fields.length > 0" class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <div class="table-scroll">
              <table class="table">
                <caption class="sr-only">
                  {{ t('sameSession.caption') }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{{ t('sameSession.field') }}</th>
                    <th scope="col">{{ t('sameSession.backup') }}</th>
                    <th scope="col">{{ t('sameSession.log') }}</th>
                    <th scope="col">{{ t('sameSession.result') }}</th>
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
              {{ t('sameSession.backupSha') }}: <code class="sha">{{ store.sameSession.backupSha256 ?? '—' }}</code>
            </p>
          </div>
        </details>
      </template>
    </div>
  </section>
</template>
