<script setup lang="ts">
/**
 * PR-20 Shareable Team Config Card.
 *
 * The card is a pure 1200x630 2D canvas (config-card.ts). The link carries only
 * the compact SharedConfigV1 wire format: no raw `.bbl`, no raw `diff all`.
 */
import { computed, onMounted, ref, watch } from 'vue';
import {
  buildShareUrl,
  renderConfigCard,
  type SharedConfigV1,
  type SharedHealth,
  type SharedRates,
} from '../lib/config-card';
import { copyText } from '../lib/clipboard';
import { useI18n } from '../lib/i18n';
import { readRatesCli } from '../lib/rates';
import { useAppStore } from '../stores/app';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const appStore = useAppStore();
const { t } = useI18n();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const copyNote = ref<string | null>(null);
const shareLink = ref<string | null>(null);

function axisOf(axis: { rcRate: number; srate: number; expo: number }): {
  center: number;
  max: number;
  expo: number;
} {
  // CLI units are tenths: center = rc_rate * 10, max = srate * 10. Expo stays percent.
  return { center: axis.rcRate * 10, max: axis.srate * 10, expo: axis.expo };
}

const rates = computed<SharedRates | null>(() => {
  const readout = readRatesCli(store.backup, store.logHeader?.rawHeaders ?? null);
  if (readout.ratesType !== 'ACTUAL') return null;
  const { roll, pitch, yaw } = readout.axes;
  if (roll === null || pitch === null || yaw === null) return null;
  return { roll: axisOf(roll), pitch: axisOf(pitch), yaw: axisOf(yaw) };
});

const health = computed<SharedHealth>(() => store.health?.status ?? 'none');

const activePlan = computed(() => {
  const plan = store.plan;
  if (plan === null) return null;
  if (plan.mode !== store.mode || plan.profile !== store.profile) return null;
  if (!store.planGate.ok) return null;
  return plan;
});

const config = computed<SharedConfigV1>(() => {
  if (appStore.shareConfig !== null) return appStore.shareConfig;
  const craftName = store.backup?.identity.craftName ?? store.profile;
  return {
    version: 1,
    craftName: craftName.slice(0, 48) || 'PilotTune craft',
    craftClass: String(store.profile).slice(0, 32),
    bfVersion: (store.backup?.version.raw ?? 'unknown').slice(0, 24),
    cameraAngleDeg: store.resolvedCameraAngle?.deg ?? null,
    rates: rates.value,
    health: health.value,
    deltas: (activePlan.value?.deltas ?? []).slice(0, 8).map((delta) => ({
      key: delta.key,
      oldValue: String(delta.oldValue),
      newValue: String(delta.newValue),
    })),
  };
});

function redraw(): void {
  const canvas = canvasRef.value;
  if (canvas === null) return;
  renderConfigCard(canvas, config.value);
}

watch(
  config,
  () => {
    copyNote.value = null;
    shareLink.value = null;
    redraw();
  },
  { deep: true },
);
onMounted(redraw);

async function copyShareLink(): Promise<void> {
  let link: string;
  try {
    link = buildShareUrl(config.value, window.location.href);
  } catch (error) {
    copyNote.value = t('share.invalid', {
      message: error instanceof Error ? error.message : String(error),
    });
    shareLink.value = null;
    return;
  }
  const outcome = await copyText(link);
  if (outcome === 'copied') {
    copyNote.value = t('share.copied');
    shareLink.value = null;
  } else {
    copyNote.value = t('share.fallback');
    shareLink.value = link;
  }
}

function selectInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) target.select();
}

function downloadPng(): void {
  const canvas = canvasRef.value;
  if (canvas === null) return;
  canvas.toBlob((blob) => {
    if (blob === null) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'pilottune-team-config.png';
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}
</script>

<template>
  <section id="share-card" class="panel share-panel" aria-labelledby="share-title">
    <div class="panel-head">
      <h2 id="share-title">{{ t('panel.share') }}</h2>
      <span class="chip">{{ config.craftClass }}</span>
    </div>

    <div class="panel-body">
      <p class="empty">{{ t('share.lede') }}</p>

      <div class="share-canvas-wrap">
        <canvas
          ref="canvasRef"
          class="share-canvas"
          width="1200"
          height="630"
          role="img"
          :aria-label="t('share.canvasAria')"
        ></canvas>
      </div>

      <div class="row">
        <button type="button" class="btn" @click="downloadPng">{{ t('share.download') }}</button>
        <button type="button" class="btn btn-quiet" @click="copyShareLink">
          {{ t('share.copyLink') }}
        </button>
      </div>
      <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>
      <label v-if="shareLink !== null" class="field">
        <span>{{ t('share.linkAria') }}</span>
        <input :value="shareLink" readonly @focus="selectInput" />
      </label>
      <p class="chart-caption">{{ t('share.noRaw') }}</p>
    </div>
  </section>
</template>
