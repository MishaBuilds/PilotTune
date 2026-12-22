<script setup lang="ts">
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
</script>

<template>
  <section class="panel demo-panel" aria-labelledby="demo-title">
    <div class="panel-head">
      <h2 id="demo-title">Try it now</h2>
      <span v-if="store.demoBusy !== null" class="chip chip-caution" role="status">
        loading demo…
      </span>
    </div>

    <div class="panel-body">
      <p class="empty demo-lede">
        No files needed. Both demos use synthetic, seeded data generated in the repository.
      </p>
      <div class="row">
        <button
          type="button"
          class="btn"
          :disabled="store.demoBusy !== null"
          @click="store.loadRaceDemo()"
        >
          Try Demo: 5" Race (BF 2026.12 binary .bbl)
        </button>
        <button
          type="button"
          class="btn btn-quiet"
          :disabled="store.demoBusy !== null"
          @click="store.loadWhoopDemo()"
        >
          Try Demo: 1S TinyWhoop (Stick-First BF 4.5)
        </button>
      </div>

      <p v-if="store.demoError !== null" class="alert alert-error" role="alert">
        {{ store.demoError }}
      </p>
      <p v-else-if="store.demoNotice !== null" class="alert alert-caution" role="status">
        {{ store.demoNotice }}
      </p>
    </div>
  </section>
</template>
