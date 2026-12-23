<script setup lang="ts">
import { computed, ref } from 'vue';
import type { TuneMode } from '@pilottune/tuner-rules';
import BackupPanel from './components/BackupPanel.vue';
import ConductorPanel from './components/ConductorPanel.vue';
import CurvesPanel from './components/CurvesPanel.vue';
import DemoLauncher from './components/DemoLauncher.vue';
import DnaTransferPanel from './components/DnaTransferPanel.vue';
import FcConnectPanel from './components/FcConnectPanel.vue';
import FftPanel from './components/FftPanel.vue';
import FleetPanel from './components/FleetPanel.vue';
import HealthPanel from './components/HealthPanel.vue';
import LogPanel from './components/LogPanel.vue';
import MigrationPanel from './components/MigrationPanel.vue';
import PilotMetricsPanel from './components/PilotMetricsPanel.vue';
import PlanPanel from './components/PlanPanel.vue';
import PowerPanel from './components/PowerPanel.vue';
import SameSessionCard from './components/SameSessionCard.vue';
import StepResponsePanel from './components/StepResponsePanel.vue';
import StickFirstPanel from './components/StickFirstPanel.vue';
import TimelinePanel from './components/TimelinePanel.vue';
import TrainerPanel from './components/TrainerPanel.vue';
import { downloadTextFile } from './lib/clipboard';
import { useSessionStore } from './stores/session';

const store = useSessionStore();

const cameraOpen = ref(false);
const privacyNotice = ref<string | null>(null);
const importMessage = computed(() => store.importError);

function setMode(event: Event): void {
  store.setMode((event.target as HTMLSelectElement).value as TuneMode);
}

function onExport(): void {
  const bundle = store.exportSession();
  if (bundle === null) return;
  downloadTextFile(bundle.fileName, bundle.jsonText);
  privacyNotice.value = bundle.privacyWarning;
}

function onImportFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file !== undefined) void store.importProjectFile(file);
  input.value = '';
}
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <a class="wordmark" href="#top" aria-label="PilotTune home">PilotTune</a>
      <nav class="topbar-controls" aria-label="Mode and session">
        <label class="field field-narrow">
          <span class="sr-only">Mode</span>
          <select :value="store.mode" @change="setMode">
            <option value="full-loop">Full Loop</option>
            <option value="stick-first">Stick-First / Whoop</option>
          </select>
        </label>
        <button type="button" class="btn btn-quiet" @click="onExport">Export session</button>
        <label class="btn btn-quiet">
          Import project
          <input type="file" accept=".json,application/json" hidden @change="onImportFile" />
        </label>
      </nav>
    </header>

    <main id="top">
      <section class="hero hero-compact" aria-labelledby="hero-title">
        <p class="eyebrow">Local-first FPV tuning workbench</p>
        <h1 id="hero-title" class="hero-compact-title">Tune what you actually fly.</h1>
        <p class="lede">
          Files stay on this device. No account, no upload, no server. Every proposed change
          carries its evidence, and a rollback block restores the exact old values.
        </p>
      </section>

      <DemoLauncher />

      <ConductorPanel />

      <TrainerPanel />

      <p v-if="privacyNotice !== null" class="alert alert-caution" role="status">
        {{ privacyNotice }}
      </p>
      <p v-if="importMessage !== null" class="alert alert-error" role="alert">
        Import rejected: {{ importMessage }} Current state is unchanged.
      </p>
      <p v-else-if="store.importedProject !== null" class="alert alert-caution" role="status">
        Imported project with {{ store.importedProject.sessions.length }} session(s)
        (schemaVersion {{ store.importedProject.schemaVersion }}). The working state above is
        unchanged; the imported file is validated read-only evidence.
      </p>

      <BackupPanel />
      <FcConnectPanel />

      <template v-if="store.mode === 'full-loop'">
        <LogPanel />
        <SameSessionCard />
        <TimelinePanel />

        <template v-if="store.parseState === 'done'">
          <FftPanel />
          <StepResponsePanel />
          <CurvesPanel />
          <PowerPanel />
          <PilotMetricsPanel source="full-loop" />
          <HealthPanel source="full-loop" />
          <label v-if="!cameraOpen" class="row">
            <button type="button" class="btn btn-quiet" @click="cameraOpen = true">
              Camera angle override
            </button>
          </label>
          <label v-else class="field field-narrow">
            <span>
              Camera angle (deg, 0 valid; backup value:
              {{ store.cameraAngleFromBackup ?? 'absent' }})
            </span>
            <input
              v-model="store.cameraAngleInput"
              type="number"
              min="0"
              max="90"
              step="1"
              placeholder="use backup value"
            />
          </label>
        </template>
      </template>

      <template v-else>
        <StickFirstPanel />
        <PowerPanel />
        <CurvesPanel />
        <PilotMetricsPanel source="stick-first" />
        <HealthPanel source="stick-first" />
      </template>

      <DnaTransferPanel />
      <MigrationPanel />
      <PlanPanel />
      <FleetPanel />
    </main>

    <footer class="footer">
      <span>Apache-2.0</span>
      <span>Runs in your browser</span>
      <span>Clean-room implementation</span>
    </footer>
  </div>
</template>
