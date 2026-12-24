<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  type Component,
} from 'vue';
import type { CraftProfile, TuneMode } from '@pilottune/tuner-rules';
import AsyncPanelState from './components/AsyncPanelState.vue';
import BackupPanel from './components/BackupPanel.vue';
import FftPanel from './components/FftPanel.vue';
import HealthPanel from './components/HealthPanel.vue';
import LogPanel from './components/LogPanel.vue';
import PilotMetricsPanel from './components/PilotMetricsPanel.vue';
import PlanPanel from './components/PlanPanel.vue';
import SameSessionCard from './components/SameSessionCard.vue';
import StepResponsePanel from './components/StepResponsePanel.vue';
import StickFirstPanel from './components/StickFirstPanel.vue';
import TimelinePanel from './components/TimelinePanel.vue';
import { readShareHash, type ShareDecodeResult } from './lib/config-card';
import { downloadTextFile } from './lib/clipboard';
import { formatHz, formatValue } from './lib/format';
import { useI18n, type MessageKey } from './lib/i18n';
import { localizeDemoMessage, localizeProfile } from './lib/i18n/dynamic';
import { useAppStore } from './stores/app';
import { useSessionStore } from './stores/session';

const AsyncPanelLoading = defineComponent({
  name: 'AsyncPanelLoading',
  setup: () => () => h(AsyncPanelState, { kind: 'loading' }),
});
const AsyncPanelError = defineComponent({
  name: 'AsyncPanelError',
  setup: () => () => h(AsyncPanelState, { kind: 'error' }),
});

function lazyPanel(loader: () => Promise<{ default: Component }>): Component {
  return defineAsyncComponent({
    loader,
    loadingComponent: AsyncPanelLoading,
    errorComponent: AsyncPanelError,
    delay: 0,
    // A deploy can replace hashed chunks between page loads: retry once, then
    // show the reload state instead of failing silently forever.
    onError(_error, retry, fail, attempts) {
      if (attempts <= 1) retry();
      else fail();
    },
  });
}

// Secondary workspaces load on first use so Start stays small and instant.
const CurvesPanel = lazyPanel(() => import('./components/CurvesPanel.vue'));
const TrainerPanel = lazyPanel(() => import('./components/TrainerPanel.vue'));
const DnaTransferPanel = lazyPanel(() => import('./components/DnaTransferPanel.vue'));
const PowerPanel = lazyPanel(() => import('./components/PowerPanel.vue'));
const MigrationPanel = lazyPanel(() => import('./components/MigrationPanel.vue'));
const ConductorPanel = lazyPanel(() => import('./components/ConductorPanel.vue'));
const FleetPanel = lazyPanel(() => import('./components/FleetPanel.vue'));
const FcConnectPanel = lazyPanel(() => import('./components/FcConnectPanel.vue'));
const ShareCardPanel = lazyPanel(() => import('./components/ShareCardPanel.vue'));

type Section = 'start' | 'tune' | 'lab' | 'tools';
type TuneStep = 1 | 2 | 3;
type AnalysisTab = 'segments' | 'fft' | 'power' | 'pilot';
type LabTab = 'rates' | 'trainer' | 'dna' | 'power';
type ToolsTab = 'migration' | 'conductor' | 'fleet' | 'fc';

interface NavItem {
  readonly id: Section;
  readonly labelKey: MessageKey;
  readonly shortKey: MessageKey;
  readonly icon: string;
}

const NAV: readonly NavItem[] = [
  { id: 'start', labelKey: 'nav.start', shortKey: 'nav.startShort', icon: 'M5 4.5 19 12 5 19.5V4.5Z' },
  {
    id: 'tune',
    labelKey: 'nav.tune',
    shortKey: 'nav.tuneShort',
    icon: 'M4 7h16M4 17h16M9 4v6M15 14v6',
  },
  {
    id: 'lab',
    labelKey: 'nav.lab',
    shortKey: 'nav.labShort',
    icon: 'M9 3h6M10 3v6l-5 8a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-8V3',
  },
  {
    id: 'tools',
    labelKey: 'nav.tools',
    shortKey: 'nav.toolsShort',
    icon: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-2.4 2.6-2.6Z',
  },
];

const VERIFY_KEYS: readonly MessageKey[] = [
  'technical.v1',
  'technical.v2',
  'technical.v3',
  'technical.v4',
  'technical.v5',
  'technical.v6',
  'technical.v7',
  'technical.v8',
  'technical.v9',
];

const PROFILES: readonly CraftProfile[] = [
  '5-inch-racing',
  '5-inch-freestyle',
  'tinywhoop-1s',
  'unknown',
];

const store = useSessionStore();
const appStore = useAppStore();
const { t, locale, toggleLocale } = useI18n();

const activeSection = ref<Section>('start');
const tuneStep = ref<TuneStep>(1);
const analysisTab = ref<AnalysisTab>('segments');
const labTab = ref<LabTab>('rates');
const toolsTab = ref<ToolsTab>('migration');
const shareOpen = ref(false);
const shareModal = ref<HTMLElement | null>(null);
const shareTrigger = ref<HTMLElement | null>(null);
const fleetDemoSignal = ref(0);
const privacyNotice = ref<string | null>(null);
const importMessage = computed(() => store.importError);

/** A #share= link found on load: shown as a banner, never applied silently. */
const shareLink = ref<ShareDecodeResult | null>(null);
const shareConfig = computed(() => (shareLink.value?.ok === true ? shareLink.value.config : null));

const hasSession = computed(() => store.backup !== null || store.logHeader !== null);

const activeMetrics = computed(() =>
  store.mode === 'stick-first' ? store.stickMetrics : store.metrics,
);

const statusDiff = computed(() => {
  if (store.mode === 'stick-first') return store.backup === null ? null : 'backup-gated';
  return store.sameSession?.status ?? null;
});

const statusHealth = computed(() => {
  if (store.mode === 'stick-first') return store.stickAudit === null ? null : 'insufficient-data';
  return store.health?.status ?? null;
});

const healthDisplay = computed(() => statusHealth.value ?? t('tune.statusMissing'));
const firmwareDisplay = computed(() => store.backup?.version.raw ?? t('tune.statusMissing'));
const diffDisplay = computed(() => statusDiff.value ?? t('tune.statusMissing'));

const kpiRate = computed(() => {
  const rate =
    store.mode === 'stick-first'
      ? (store.captureRates?.axisUpdateRateHz ?? store.captureRecord?.timebase.effectiveRxRateHz ?? null)
      : (store.metrics?.timebase.effectiveRxRateHz ?? null);
  return rate === null ? t('tune.noData') : formatHz(rate);
});

const kpiPower = computed(() => {
  const cell = store.powerReport?.cellMinV ?? null;
  return cell === null ? t('tune.noData') : `${formatValue(cell, 2)} V`;
});

const kpiPilot = computed(() => {
  const value = activeMetrics.value?.mdi.valuePct ?? null;
  return value === null ? t('tune.noData') : `${formatValue(value, 1)} %`;
});

const canContinueInput = computed(() => {
  if (store.backup === null) return false;
  if (store.mode === 'full-loop') return store.parseState === 'done' && store.logHeader !== null;
  return true;
});

onMounted(() => {
  shareLink.value = readShareHash(window.location.hash);
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});

function modalFocusables(): HTMLElement[] {
  const root = shareModal.value;
  if (root === null) return [];
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((element) => element.getClientRects().length > 0);
}

function onKeydown(event: KeyboardEvent): void {
  if (!shareOpen.value) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeShare();
    return;
  }
  if (event.key !== 'Tab') return;
  const root = shareModal.value;
  if (root === null) return;
  const items = modalFocusables();
  if (items.length === 0) {
    event.preventDefault();
    root.focus();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || active === root) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last) {
    event.preventDefault();
    first.focus();
  }
}

function go(section: Section): void {
  activeSection.value = section;
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
}

function openTune(mode: TuneMode): void {
  store.setMode(mode);
  tuneStep.value = 1;
  go('tune');
}

async function tryRaceDemo(): Promise<void> {
  store.setMode('full-loop');
  go('tune');
  await store.loadRaceDemo();
  analysisTab.value = 'segments';
  tuneStep.value = 2;
}

async function tryWhoopDemo(): Promise<void> {
  store.setMode('stick-first');
  go('tune');
  await store.loadWhoopDemo();
  analysisTab.value = 'segments';
  tuneStep.value = 2;
}

function continueFromInput(): void {
  if (!canContinueInput.value) return;
  if (store.mode === 'full-loop') {
    if (!store.analysisDone && !store.analysisBusy) store.runAnalysis();
  } else if (store.stickMetrics === null && store.captureRecord !== null) {
    store.computeStickFirstMetrics();
  }
  tuneStep.value = 2;
}

function setTuneStep(step: TuneStep): void {
  tuneStep.value = step;
  if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
}

function openLab(tab: LabTab): void {
  labTab.value = tab;
  go('lab');
}

function openTool(tab: ToolsTab): void {
  toolsTab.value = tab;
  go('tools');
}

function openFleetDemo(): void {
  toolsTab.value = 'fleet';
  fleetDemoSignal.value++;
  go('tools');
}

async function showShareModal(): Promise<void> {
  shareTrigger.value =
    document.activeElement instanceof HTMLElement ? document.activeElement : shareTrigger.value;
  shareOpen.value = true;
  document.body.style.overflow = 'hidden';
  await nextTick();
  shareModal.value?.focus();
}

async function openShare(): Promise<void> {
  appStore.setShareConfig(null);
  await showShareModal();
}

function closeShare(): void {
  shareOpen.value = false;
  appStore.setShareConfig(null);
  document.body.style.overflow = '';
  void nextTick(() => {
    shareTrigger.value?.focus();
  });
}

function setProfile(event: Event): void {
  store.setProfile((event.target as HTMLSelectElement).value as CraftProfile);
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
  appStore.setShareConfig(null);
  shareLink.value = null;
  try {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  } catch {
    // A sandboxed document may forbid history writes; hiding is enough.
  }
}

async function loadShareIntoPreview(): Promise<void> {
  if (shareConfig.value === null) return;
  appStore.setShareConfig(shareConfig.value);
  await showShareModal();
}

function sendShareToDna(): void {
  if (shareConfig.value === null) return;
  appStore.sendToDna(shareConfig.value);
  appStore.setShareConfig(null);
  dismissShare();
  openLab('dna');
}
</script>

<template>
  <div class="app-shell">
    <a class="skip-link" href="#top">{{ t('app.skipToContent') }}</a>

    <header class="topbar" :inert="shareOpen">
      <div class="topbar-inner">
        <a
          class="brand"
          href="#top"
          :aria-label="t('app.home')"
          @click.prevent="go('start')"
        >
          <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path
              d="M16 2.5 28 9.5v13L16 29.5 4 22.5v-13L16 2.5Z"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linejoin="round"
            />
            <path
              d="M11 22V10h5.2c3.4 0 5.4 1.8 5.4 4.6 0 2.9-2 4.7-5.4 4.7H14V22h-3Zm3-7.2h2c1.7 0 2.6-.8 2.6-2.1 0-1.3-.9-2.1-2.6-2.1h-2v4.2Z"
              fill="currentColor"
            />
          </svg>
          <span>PilotTune</span>
        </a>

        <nav class="top-nav" :aria-label="t('nav.aria')">
          <button
            v-for="item in NAV"
            :key="item.id"
            type="button"
            class="nav-tab"
            :class="{ active: activeSection === item.id }"
            :aria-current="activeSection === item.id ? 'page' : undefined"
            @click="go(item.id)"
          >
            {{ t(item.labelKey) }}
          </button>
        </nav>

        <div class="topbar-actions">
          <button
            type="button"
            class="ui-btn secondary locale-toggle"
            :aria-label="locale === 'en' ? t('app.languageToRu') : t('app.languageToEn')"
            @click="toggleLocale()"
          >
            <span :class="locale === 'en' ? 'locale-active' : 'locale-idle'">EN</span>
            <span aria-hidden="true">/</span>
            <span :class="locale === 'ru' ? 'locale-active' : 'locale-idle'">RU</span>
          </button>
          <button
            v-if="hasSession"
            ref="shareTrigger"
            type="button"
            class="ui-btn secondary"
            @click="openShare"
          >
            {{ t('app.share') }}
          </button>
        </div>
      </div>
    </header>

    <main id="top" class="app-main" :inert="shareOpen">
      <!-- 1. Start -->
      <section
        v-if="activeSection === 'start'"
        class="section-stack start-section"
        aria-labelledby="hero-title"
      >
        <div
          v-if="shareLink !== null"
          class="ui-card share-banner"
          role="status"
          aria-live="polite"
        >
          <template v-if="shareLink.ok">
            <span class="ui-badge accent">{{ t('share.bannerTitle') }}</span>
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
            <div class="ui-row">
              <button type="button" class="ui-btn primary" @click="loadShareIntoPreview">
                {{ t('share.bannerLoad') }}
              </button>
              <button type="button" class="ui-btn secondary" @click="sendShareToDna">
                {{ t('share.bannerToDna') }}
              </button>
              <button type="button" class="ui-btn ghost" @click="dismissShare">
                {{ t('share.bannerDismiss') }}
              </button>
            </div>
          </template>
          <template v-else>
            <p class="alert alert-error" role="alert">
              {{ t('share.bannerInvalid', { message: shareLink.message }) }}
            </p>
            <button type="button" class="ui-btn secondary" @click="dismissShare">
              {{ t('share.bannerDismiss') }}
            </button>
          </template>
        </div>

        <div class="hero">
          <div class="hero-grid">
            <div class="hero-copy">
              <p class="eyebrow">{{ t('app.eyebrow') }}</p>
              <h1 id="hero-title">{{ t('app.title') }}</h1>
              <p class="lede">{{ t('app.lede') }}</p>
              <div class="hero-meta">
                <span class="ui-badge accent">{{ t('start.badge') }}</span>
              </div>
            </div>

            <aside class="gate-board" :aria-label="t('start.gateTitle')">
              <p class="gate-board-head">{{ t('start.gateTitle') }}</p>
              <p class="gate-board-lede">{{ t('start.gateLede') }}</p>
              <ol class="gate-list">
                <li class="gate-item">
                  <span class="gate-index" aria-hidden="true">01</span>
                  <span>
                    <span class="gate-title">{{ t('start.gateBackup') }}</span>
                    <span class="gate-note">{{ t('start.gateBackupNote') }}</span>
                  </span>
                </li>
                <li class="gate-item">
                  <span class="gate-index" aria-hidden="true">02</span>
                  <span>
                    <span class="gate-title">{{ t('start.gateSession') }}</span>
                    <span class="gate-note">{{ t('start.gateSessionNote') }}</span>
                  </span>
                </li>
                <li class="gate-item">
                  <span class="gate-index" aria-hidden="true">03</span>
                  <span>
                    <span class="gate-title">{{ t('start.gateHealth') }}</span>
                    <span class="gate-note">{{ t('start.gateHealthNote') }}</span>
                  </span>
                </li>
                <li class="gate-item">
                  <span class="gate-index" aria-hidden="true">04</span>
                  <span>
                    <span class="gate-title">{{ t('start.gateCli') }}</span>
                    <span class="gate-note">{{ t('start.gateCliNote') }}</span>
                  </span>
                </li>
              </ol>
            </aside>
          </div>
        </div>

        <div class="path-grid">
          <article class="ui-card path-card primary-path">
            <span class="ui-badge accent">{{ t('start.fullLoopTag') }}</span>
            <h2>{{ t('start.fullLoopTitle') }}</h2>
            <p>{{ t('start.fullLoopBody') }}</p>
            <ul class="path-points">
              <li>{{ t('start.fullLoopPoint1') }}</li>
              <li>{{ t('start.fullLoopPoint2') }}</li>
              <li>{{ t('start.fullLoopPoint3') }}</li>
            </ul>
            <div class="path-actions">
              <button type="button" class="ui-btn primary cta" @click="openTune('full-loop')">
                {{ t('start.openFullLoop') }}
              </button>
              <button
                type="button"
                class="demo-link"
                :disabled="store.demoBusy !== null"
                @click="tryRaceDemo"
              >
                {{ t('start.tryRaceDemo') }} →
              </button>
            </div>
          </article>

          <article class="ui-card path-card secondary-path">
            <span class="ui-badge">{{ t('start.stickTag') }}</span>
            <h2>{{ t('start.stickTitle') }}</h2>
            <p>{{ t('start.stickBody') }}</p>
            <ul class="path-points">
              <li>{{ t('start.stickPoint1') }}</li>
              <li>{{ t('start.stickPoint2') }}</li>
              <li>{{ t('start.stickPoint3') }}</li>
            </ul>
            <div class="path-actions">
              <button type="button" class="ui-btn secondary cta" @click="openTune('stick-first')">
                {{ t('start.openStickFirst') }}
              </button>
              <button
                type="button"
                class="demo-link"
                :disabled="store.demoBusy !== null"
                @click="tryWhoopDemo"
              >
                {{ t('start.tryWhoopDemo') }} →
              </button>
            </div>
          </article>
        </div>

        <div class="quick-grid">
          <button type="button" class="quick-card" @click="openTool('migration')">
            <span class="quick-index" aria-hidden="true">01</span>
            <span>
              <strong>{{ t('start.quickMigrationTitle') }}</strong>
              <span>{{ t('start.quickMigrationBody') }}</span>
            </span>
          </button>
          <button type="button" class="quick-card" @click="openLab('trainer')">
            <span class="quick-index" aria-hidden="true">02</span>
            <span>
              <strong>{{ t('start.quickTrainerTitle') }}</strong>
              <span>{{ t('start.quickTrainerBody') }}</span>
            </span>
          </button>
          <button type="button" class="quick-card" @click="openTool('conductor')">
            <span class="quick-index" aria-hidden="true">03</span>
            <span>
              <strong>{{ t('start.quickConductorTitle') }}</strong>
              <span>{{ t('start.quickConductorBody') }}</span>
            </span>
          </button>
        </div>

        <div class="start-foot">
          <button type="button" class="ui-btn ghost" @click="openFleetDemo">
            {{ t('start.fleetWearDemo') }} →
          </button>
        </div>
      </section>

      <!-- 2. Tune -->
      <section
        v-else-if="activeSection === 'tune'"
        class="section-stack"
        aria-labelledby="tune-title"
      >
        <div class="section-heading tune-heading">
          <div>
            <p class="eyebrow">{{ t('tune.eyebrow') }}</p>
            <h1 id="tune-title">{{ t('tune.title') }}</h1>
            <p>{{ t('tune.lede') }}</p>
          </div>
          <div class="ui-tabs" role="group" :aria-label="t('tune.modeAria')">
            <button
              type="button"
              class="ui-tab"
              :class="{ active: store.mode === 'full-loop' }"
              :aria-pressed="store.mode === 'full-loop'"
              @click="store.setMode('full-loop')"
            >
              {{ t('app.modeFullLoop') }}
            </button>
            <button
              type="button"
              class="ui-tab"
              :class="{ active: store.mode === 'stick-first' }"
              :aria-pressed="store.mode === 'stick-first'"
              @click="store.setMode('stick-first')"
            >
              {{ t('app.modeStickFirst') }}
            </button>
          </div>
        </div>

        <div class="tune-toolbar">
          <nav class="stepper" :aria-label="t('tune.title')">
            <button
              type="button"
              class="step-btn"
              :class="{ active: tuneStep === 1, done: tuneStep > 1 }"
              :aria-current="tuneStep === 1 ? 'step' : undefined"
              @click="setTuneStep(1)"
            >
              {{ t('tune.step1') }}
            </button>
            <button
              type="button"
              class="step-btn"
              :class="{ active: tuneStep === 2, done: tuneStep > 2 }"
              :aria-current="tuneStep === 2 ? 'step' : undefined"
              @click="setTuneStep(2)"
            >
              {{ t('tune.step2') }}
            </button>
            <button
              type="button"
              class="step-btn"
              :class="{ active: tuneStep === 3 }"
              :aria-current="tuneStep === 3 ? 'step' : undefined"
              @click="setTuneStep(3)"
            >
              {{ t('tune.step3') }}
            </button>
          </nav>

          <div class="status-strip">
            <span class="status-item">
              <span class="status-label">{{ t('tune.statusClass') }}</span>
              <strong>{{ localizeProfile(store.profile) }}</strong>
            </span>
            <span class="status-item">
              <span class="status-label">{{ t('tune.statusFirmware') }}</span>
              <strong>{{ firmwareDisplay }}</strong>
            </span>
            <span class="status-item">
              <span class="status-label">{{ t('tune.statusDiff') }}</span>
              <strong>{{ diffDisplay }}</strong>
            </span>
            <span class="status-item">
              <span class="status-label">{{ t('tune.statusHealth') }}</span>
              <strong>{{ healthDisplay }}</strong>
            </span>
          </div>
        </div>

        <!-- Step 1: Input -->
        <div v-if="tuneStep === 1" class="stage">
          <div class="stage-head">
            <h2>{{ t('tune.step1Title') }}</h2>
            <p>{{ t('tune.step1Lede') }}</p>
          </div>

          <p v-if="store.demoError !== null" class="alert alert-error" role="alert">
            {{ localizeDemoMessage(store.demoError) }}
          </p>
          <p v-else-if="store.demoNotice !== null" class="alert alert-caution" role="status">
            {{ localizeDemoMessage(store.demoNotice) }}
          </p>

          <template v-if="store.mode === 'full-loop'">
            <div class="grid-panels">
              <BackupPanel />
              <LogPanel />
            </div>
            <SameSessionCard />
            <div class="step-actions step-actions-end">
              <button
                type="button"
                class="ui-btn primary cta"
                :disabled="!canContinueInput"
                @click="continueFromInput"
              >
                {{ t('tune.continue') }} →
              </button>
            </div>
          </template>

          <template v-else>
            <StickFirstPanel />
            <div class="step-actions step-actions-end">
              <button
                type="button"
                class="ui-btn primary cta"
                :disabled="!canContinueInput"
                @click="continueFromInput"
              >
                {{ t('tune.continue') }} →
              </button>
            </div>
          </template>
        </div>

        <!-- Step 2: Analysis -->
        <div v-else-if="tuneStep === 2" class="stage">
          <div class="stage-head">
            <h2>{{ t('tune.step2Title') }}</h2>
            <p>{{ t('tune.step2Lede') }}</p>
          </div>

          <p v-if="store.analysisBusy" class="alert alert-caution" role="status">
            {{ t('tune.analysisRunning') }}
          </p>
          <p v-if="store.analysisError !== null" class="alert alert-error" role="alert">
            {{ t('tune.analysisFailed', { message: store.analysisError }) }}
          </p>

          <div class="stat-grid">
            <article class="ui-stat">
              <span class="ui-stat-label">{{ t('tune.kpiHealth') }}</span>
              <span class="ui-stat-value">{{ healthDisplay }}</span>
              <span class="ui-stat-sub">{{ t('tune.kpiHealthSub') }}</span>
            </article>
            <article class="ui-stat">
              <span class="ui-stat-label">{{ t('tune.kpiRate') }}</span>
              <span class="ui-stat-value">{{ kpiRate }}</span>
              <span class="ui-stat-sub">{{ t('tune.kpiRateSub') }}</span>
            </article>
            <article class="ui-stat">
              <span class="ui-stat-label">{{ t('tune.kpiPower') }}</span>
              <span class="ui-stat-value">{{ kpiPower }}</span>
              <span class="ui-stat-sub">{{ t('tune.kpiPowerSub') }}</span>
            </article>
            <article class="ui-stat">
              <span class="ui-stat-label">{{ t('tune.kpiPilot') }}</span>
              <span class="ui-stat-value">{{ kpiPilot }}</span>
              <span class="ui-stat-sub">{{ t('tune.kpiPilotSub') }}</span>
            </article>
          </div>

          <div class="ui-tabs" role="group" :aria-label="t('tune.tabsAria')">
            <button
              type="button"
              class="ui-tab"
              :class="{ active: analysisTab === 'segments' }"
              :aria-pressed="analysisTab === 'segments'"
              @click="analysisTab = 'segments'"
            >
              {{ t('tune.tabSegments') }}
            </button>
            <button
              type="button"
              class="ui-tab"
              :class="{ active: analysisTab === 'fft' }"
              :aria-pressed="analysisTab === 'fft'"
              @click="analysisTab = 'fft'"
            >
              {{ t('tune.tabFft') }}
            </button>
            <button
              type="button"
              class="ui-tab"
              :class="{ active: analysisTab === 'power' }"
              :aria-pressed="analysisTab === 'power'"
              @click="analysisTab = 'power'"
            >
              {{ t('tune.tabPower') }}
            </button>
            <button
              type="button"
              class="ui-tab"
              :class="{ active: analysisTab === 'pilot' }"
              :aria-pressed="analysisTab === 'pilot'"
              @click="analysisTab = 'pilot'"
            >
              {{ t('tune.tabPilot') }}
            </button>
          </div>

          <div class="tab-pane">
            <template v-if="analysisTab === 'segments'">
              <div v-if="store.mode === 'stick-first'" class="ui-empty">
                <span class="ui-empty-icon" aria-hidden="true">≈</span>
                <p>{{ t('tune.stickOnlySegments') }}</p>
                <button type="button" class="ui-btn secondary" @click="analysisTab = 'pilot'">
                  {{ t('tune.openPilot') }}
                </button>
              </div>
              <TimelinePanel v-else />
            </template>

            <template v-else-if="analysisTab === 'fft'">
              <template v-if="store.mode === 'full-loop'">
                <FftPanel />
                <StepResponsePanel />
              </template>
              <div v-else class="ui-empty">
                <span class="ui-empty-icon" aria-hidden="true">∿</span>
                <p>{{ t('tune.fftUnavailable') }}</p>
                <button type="button" class="ui-btn secondary" @click="analysisTab = 'pilot'">
                  {{ t('tune.openPilot') }}
                </button>
              </div>
            </template>

            <template v-else-if="analysisTab === 'power'">
              <PowerPanel />
            </template>

            <template v-else>
              <PilotMetricsPanel :source="store.mode === 'stick-first' ? 'stick-first' : 'full-loop'" />
              <CurvesPanel />
              <HealthPanel :source="store.mode === 'stick-first' ? 'stick-first' : 'full-loop'" />
              <section
                v-if="store.mode === 'full-loop' && store.parseState === 'done'"
                class="panel"
              >
                <div class="panel-head">
                  <h2>{{ t('app.cameraOverride') }}</h2>
                </div>
                <label class="field field-narrow">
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
              </section>
            </template>
          </div>

          <details class="ui-disclosure">
            <summary>{{ t('common.technicalDetails') }}</summary>
            <div class="ui-disclosure-body">
              <p>{{ t('technical.intro') }}</p>
              <ul class="hint-list">
                <li v-for="key in VERIFY_KEYS" :key="key">{{ t(key) }}</li>
              </ul>
            </div>
          </details>

          <div class="step-actions">
            <button type="button" class="ui-btn secondary" @click="setTuneStep(1)">
              ← {{ t('tune.back') }}
            </button>
            <button type="button" class="ui-btn primary cta" @click="setTuneStep(3)">
              {{ t('tune.next') }} →
            </button>
          </div>
        </div>

        <!-- Step 3: Plan & CLI -->
        <div v-else class="stage">
          <div class="stage-head">
            <h2>{{ t('tune.step3Title') }}</h2>
            <p>{{ t('tune.step3Lede') }}</p>
          </div>

          <div class="plan-toolbar">
            <label class="field field-narrow">
              <span>{{ t('plan.craftProfile') }}</span>
              <select :value="store.profile" @change="setProfile">
                <option v-for="id in PROFILES" :key="id" :value="id">{{ localizeProfile(id) }}</option>
              </select>
            </label>
          </div>

          <PlanPanel />

          <div class="step-actions">
            <button type="button" class="ui-btn secondary" @click="setTuneStep(2)">
              ← {{ t('tune.back') }}
            </button>
          </div>
        </div>
      </section>

      <!-- 3. Lab -->
      <section
        v-else-if="activeSection === 'lab'"
        class="section-stack"
        aria-labelledby="lab-title"
      >
        <div class="section-heading">
          <div>
            <p class="eyebrow">{{ t('lab.eyebrow') }}</p>
            <h1 id="lab-title">{{ t('lab.title') }}</h1>
            <p>{{ t('lab.lede') }}</p>
          </div>
        </div>

        <div class="ui-tabs" role="group" :aria-label="t('lab.tabsAria')">
          <button
            type="button"
            class="ui-tab"
            :class="{ active: labTab === 'rates' }"
            :aria-pressed="labTab === 'rates'"
            @click="labTab = 'rates'"
          >
            {{ t('lab.tabRates') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: labTab === 'trainer' }"
            :aria-pressed="labTab === 'trainer'"
            @click="labTab = 'trainer'"
          >
            {{ t('lab.tabTrainer') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: labTab === 'dna' }"
            :aria-pressed="labTab === 'dna'"
            @click="labTab = 'dna'"
          >
            {{ t('lab.tabDna') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: labTab === 'power' }"
            :aria-pressed="labTab === 'power'"
            @click="labTab = 'power'"
          >
            {{ t('lab.tabPower') }}
          </button>
        </div>

        <div class="tab-pane">
          <CurvesPanel v-if="labTab === 'rates'" />
          <TrainerPanel v-else-if="labTab === 'trainer'" />
          <DnaTransferPanel v-else-if="labTab === 'dna'" />
          <PowerPanel v-else />
        </div>
      </section>

      <!-- 4. Tools -->
      <section v-else class="section-stack" aria-labelledby="tools-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">{{ t('tools.eyebrow') }}</p>
            <h1 id="tools-title">{{ t('tools.title') }}</h1>
            <p>{{ t('tools.lede') }}</p>
          </div>
        </div>

        <div class="ui-tabs" role="group" :aria-label="t('tools.tabsAria')">
          <button
            type="button"
            class="ui-tab"
            :class="{ active: toolsTab === 'migration' }"
            :aria-pressed="toolsTab === 'migration'"
            @click="toolsTab = 'migration'"
          >
            {{ t('tools.tabMigration') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: toolsTab === 'conductor' }"
            :aria-pressed="toolsTab === 'conductor'"
            @click="toolsTab = 'conductor'"
          >
            {{ t('tools.tabConductor') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: toolsTab === 'fleet' }"
            :aria-pressed="toolsTab === 'fleet'"
            @click="toolsTab = 'fleet'"
          >
            {{ t('tools.tabFleet') }}
          </button>
          <button
            type="button"
            class="ui-tab"
            :class="{ active: toolsTab === 'fc' }"
            :aria-pressed="toolsTab === 'fc'"
            @click="toolsTab = 'fc'"
          >
            {{ t('tools.tabFc') }}
          </button>
        </div>

        <div class="tab-pane">
          <MigrationPanel v-if="toolsTab === 'migration'" />
          <ConductorPanel
            v-else-if="toolsTab === 'conductor'"
            @go-tune="openTune('full-loop')"
          />
          <FleetPanel v-else-if="toolsTab === 'fleet'" :demo-signal="fleetDemoSignal" />
          <FcConnectPanel v-else />
        </div>

        <div class="tools-transfer">
          <h2>{{ t('tools.sessionTitle') }}</h2>
          <button type="button" class="ui-btn secondary" @click="onExport">
            {{ t('app.exportSession') }}
          </button>
          <label class="ui-btn secondary">
            {{ t('app.importProject') }}
            <input type="file" accept=".json,application/json" hidden @change="onImportFile" />
          </label>
        </div>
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
      </section>
    </main>

    <nav class="bottom-nav" :aria-label="t('nav.aria')" :inert="shareOpen">
      <button
        v-for="item in NAV"
        :key="item.id"
        type="button"
        class="bottom-nav-item"
        :class="{ active: activeSection === item.id }"
        :aria-current="activeSection === item.id ? 'page' : undefined"
        @click="go(item.id)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path :d="item.icon" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>{{ t(item.shortKey) }}</span>
      </button>
    </nav>

    <footer class="footer" :inert="shareOpen">
      <span>{{ t('app.footerLicense') }}</span>
      <span>{{ t('app.footerBrowser') }}</span>
      <span>{{ t('app.footerCleanRoom') }}</span>
    </footer>

    <div v-if="shareOpen" class="modal-backdrop" @click.self="closeShare">
      <div
        ref="shareModal"
        class="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        tabindex="-1"
      >
        <div class="ui-modal-head">
          <h2 id="share-modal-title">{{ t('panel.share') }}</h2>
          <button
            type="button"
            class="ui-btn ghost compact"
            :aria-label="t('share.closeAria')"
            @click="closeShare"
          >
            {{ t('common.close') }}
          </button>
        </div>
        <ShareCardPanel />
      </div>
    </div>
  </div>
</template>
