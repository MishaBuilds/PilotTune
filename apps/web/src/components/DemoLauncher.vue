<script setup lang="ts">
import { useI18n } from '../lib/i18n';
import { localizeDemoMessage } from '../lib/i18n/dynamic';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();
</script>

<template>
  <section class="panel demo-panel" aria-labelledby="demo-title">
    <div class="panel-head">
      <h2 id="demo-title">{{ t('demo.title') }}</h2>
      <span v-if="store.demoBusy !== null" class="chip chip-caution" role="status">
        {{ t('demo.loading') }}
      </span>
    </div>

    <div class="panel-body">
      <p class="empty demo-lede">{{ t('demo.lede') }}</p>
      <div class="row">
        <button
          type="button"
          class="btn"
          :disabled="store.demoBusy !== null"
          @click="store.loadRaceDemo()"
        >
          {{ t('demo.race') }}
        </button>
        <button
          type="button"
          class="btn btn-quiet"
          :disabled="store.demoBusy !== null"
          @click="store.loadWhoopDemo()"
        >
          {{ t('demo.whoop') }}
        </button>
      </div>

      <p v-if="store.demoError !== null" class="alert alert-error" role="alert">
        {{ localizeDemoMessage(store.demoError) }}
      </p>
      <p v-else-if="store.demoNotice !== null" class="alert alert-caution" role="status">
        {{ localizeDemoMessage(store.demoNotice) }}
      </p>
    </div>
  </section>
</template>
