<script setup lang="ts">
import { useI18n } from '../lib/i18n';

const props = defineProps<{ kind: 'loading' | 'error' }>();
const { t } = useI18n();

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <div
    class="ui-empty panel-state"
    :class="props.kind === 'error' ? 'panel-state-error' : 'panel-state-loading'"
    :role="props.kind === 'error' ? 'alert' : 'status'"
    :aria-live="props.kind === 'error' ? 'assertive' : 'polite'"
  >
    <span class="ui-empty-icon" aria-hidden="true">{{ props.kind === 'error' ? '!' : '…' }}</span>
    <p>
      {{
        props.kind === 'error'
          ? t('common.panelLoadFailed')
          : t('common.panelLoading')
      }}
    </p>
    <button
      v-if="props.kind === 'error'"
      type="button"
      class="ui-btn secondary"
      @click="reload"
    >
      {{ t('common.reload') }}
    </button>
  </div>
</template>
