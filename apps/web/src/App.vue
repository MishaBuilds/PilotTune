<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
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
import ShareCardPanel from './components/ShareCardPanel.vue';
import StepResponsePanel from './components/StepResponsePanel.vue';
import StickFirstPanel from './components/StickFirstPanel.vue';
import TimelinePanel from './components/TimelinePanel.vue';
import TrainerPanel from './components/TrainerPanel.vue';
import { readShareHash, type ShareDecodeResult } from './lib/config-card';
import { downloadTextFile } from './lib/clipboard';
import { useI18n } from './lib/i18n';
import { useAppStore } from './stores/app';
import { useSessionStore } from './stores/session';

const store = useSessionStore();
const appStore = useAppStore();
const { t, locale, toggleLocale } = useI18n();

const cameraOpen = ref(false);
const privacyNotice = ref<string | null>(null);
const importMessage = computed(() => store.importError);

/** A #share= link found on load: shown as a banner, never applied silently. */
const shareLink = ref<ShareDecodeResult | null>(null);
const shareConfig = computed(() => (shareLink.value?.ok === true ? shareLink.value.config : null));

onMounted(() => {
  shareLink.value = readShareHash(window.location.hash);
});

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

function dismissShare(): void {
  shareLink.value = null;
  try {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  } catch {
    // A sandboxed document may forbid history writes; hiding is enough.
  }
}

function loadShareIntoPreview(): void {
  if (shareConfig.value === null) return;
  appStore.setShareConfig(shareConfig.value);
  document.getElementById('share-card')?.scrollIntoView({ block: 'start' });
}

function sendShareToDna(): void {
  if (shareConfig.value === null) return;
  appStore.sendToDna(shareConfig.value);
  dismissShare();
}
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <a class="wordmark" href="#top" :aria-label="t('app.home')">PilotTune</a>
      <nav class="topbar-controls" :aria-label="t('app.mode')">
        <label class="field field-narrow">
          <span class="sr-only">{{ t('app.mode') }}</span>
          <select :value="store.mode" @change="setMode">
            <option value="full-loop">{{ t('app.modeFullLoop') }}</option>
            <option value="stick-first">{{ t('app.modeStickFirst') }}</option>
          </select>
        </label>
        <button
          type="button"
          class="btn btn-quiet locale-toggle"
          :aria-label="locale === 'en' ? t('app.languageToRu') : t('app.languageToEn')"
          @click="toggleLocale()"
        >
          <span :class="{ 'locale-active': locale === 'en' }">EN</span>
          <span aria-hidden="true">/</span>
          <span :class="{ 'locale-active': locale === 'ru' }">RU</span>
        </button>
        <button type="button" class="btn btn-quiet" @click="onExport">
          {{ t('app.exportSession') }}
        </button>
        <label class="btn btn-quiet">
          {{ t('app.importProject') }}
          <input type="file" accept=".json,application/json" hidden @change="onImportFile" />
        </label>
      </nav>
    </header>

    <main id="top">
      <section class="hero hero-compact" aria-labelledby="hero-title">
        <p class="eyebrow">{{ t('app.eyebrow') }}</p>
        <h1 id="hero-title" class="hero-compact-title">{{ t('app.title') }}</h1>
        <p class="lede">{{ t('app.lede') }}</p>
      </section>

      <section
        v-if="shareLink !== null"
        class="share-banner"
        :class="shareLink.ok ? 'alert alert-caution' : 'alert alert-error'"
        role="status"
        aria-live="polite"
      >
        <template v-if="shareLink.ok">
          <strong>{{ t('share.bannerTitle') }}</strong>
          <p class="share-banner-summary">
            {{
              t('share.bannerSummary', {
                craftClass: shareLink.config.craftClass,
                version: shareLink.config.bfVersion,
                angle:
                  shareLink.config.cameraAngleDeg === null
                    ? t('share.unknown')
                    : t('share.degrees', { deg: shareLink.config.cameraAngleDeg }),
                rates:
                  shareLink.config.rates === null
                    ? t('share.bannerNoRates')
                    : t('share.bannerRates'),
                deltas: shareLink.config.deltas.length,
              })
            }}
          </p>
          <div class="row">
            <button type="button" class="btn" @click="loadShareIntoPreview">
              {{ t('share.bannerLoad') }}
            </button>
            <button type="button" class="btn btn-quiet" @click="sendShareToDna">
              {{ t('share.bannerToDna') }}
            </button>
            <button type="button" class="btn btn-quiet" @click="dismissShare">
              {{ t('share.bannerDismiss') }}
            </button>
          </div>
        </template>
        <template v-else>
          <p>{{ t('share.bannerInvalid', { message: shareLink.message }) }}</p>
          <button type="button" class="btn btn-quiet" @click="dismissShare">
            {{ t('share.bannerDismiss') }}
          </button>
        </template>
      </section>

      <DemoLauncher />

      <ConductorPanel />

      <TrainerPanel />

      <p v-if="privacyNotice !== null" class="alert alert-caution" role="status">
        {{ privacyNotice }}
      </p>
      <p v-if="importMessage !== null" class="alert alert-error" role="alert">
        {{ t('app.importRejected', { message: importMessage }) }}
      </p>
      <p v-else-if="store.importedProject !== null" class="alert alert-caution" role="status">
        {{
          t('app.importedProject', {
            count: store.importedProject.sessions.length,
            schema: store.importedProject.schemaVersion,
          })
        }}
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
              {{ t('app.cameraOverride') }}
            </button>
          </label>
          <label v-else class="field field-narrow">
            <span>
              {{
                t('app.cameraAngle', {
                  value: store.cameraAngleFromBackup ?? t('app.cameraAbsent'),
                })
              }}
            </span>
            <input
              v-model="store.cameraAngleInput"
              type="number"
              min="0"
              max="90"
              step="1"
              :placeholder="t('app.cameraPlaceholder')"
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
      <ShareCardPanel />
      <FleetPanel />
    </main>

    <footer class="footer">
      <span>{{ t('app.footerLicense') }}</span>
      <span>{{ t('app.footerBrowser') }}</span>
      <span>{{ t('app.footerCleanRoom') }}</span>
    </footer>
  </div>
</template>
