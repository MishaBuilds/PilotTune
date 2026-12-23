<script setup lang="ts">
/**
 * PR-14 Rates and throttle-curve visualizer.
 *
 * Pure SVG, zero dependencies. The solid "current" curve comes from the gated
 * `diff all`; the dashed "preview" curve appears only after the pilot moves a
 * what-if slider. Copying preview CLI never touches the safety plan.
 */
import { computed, ref, watch } from 'vue';
import {
  actualRateDps,
  DEFAULT_THROTTLE_LIMIT,
  MDI_ZONE_HIGH,
  MDI_ZONE_LOW,
  throttleCurveOut,
  throttleHoverMarker,
  type RateAxisSettings,
  type ThrottleCurveSettings,
  type ThrottleLimitSettings,
} from '@pilottune/stick-capture';
import { copyText } from '../lib/clipboard';
import {
  RATE_AXES,
  ratePreviewCliLines,
  readRatesCli,
  throttlePreviewCliLines,
  type RateAxis,
} from '../lib/rates';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const axis = ref<RateAxis>('roll');
const ratesPreview = ref<RateAxisSettings | null>(null);
const throttlePreview = ref<ThrottleCurveSettings | null>(null);
const copyNote = ref<string | null>(null);

const rates = computed(() => readRatesCli(store.backup, store.logHeader?.rawHeaders ?? null));
const currentAxis = computed<RateAxisSettings | null>(() => rates.value.axes[axis.value]);
const effectiveAxis = computed<RateAxisSettings | null>(
  () => ratesPreview.value ?? currentAxis.value,
);
const currentThrottle = computed<ThrottleCurveSettings | null>(() => rates.value.throttle);
const effectiveThrottle = computed<ThrottleCurveSettings | null>(
  () => throttlePreview.value ?? currentThrottle.value,
);
const hoverMarker = computed(() =>
  rates.value.thrHover === null ? null : throttleHoverMarker(rates.value.thrHover),
);

const limitForPreview = computed<ThrottleLimitSettings>(() => {
  const limit = rates.value.throttleLimit;
  if (limit.type === 'OFF' || limit.percent === null) return DEFAULT_THROTTLE_LIMIT;
  return { type: limit.type, percent: limit.percent };
});
const limitWarning = computed(
  () => rates.value.throttleLimit.type !== 'OFF' && rates.value.throttleLimit.percent === null,
);

/** No graph for a non-ACTUAL or unknown rates_type: a wrong curve is worse than none. */
const ratesWarning = computed<string | null>(() => {
  const type = rates.value.ratesType;
  if (type === 'ACTUAL') return null;
  if (type === null) {
    return 'rates_type is not in the backup or log header, so ACTUAL rates cannot be confirmed.';
  }
  return `rates_type = ${type}. This backup does not use ACTUAL rates, so no Actual Rates curve is drawn.`;
});

watch(axis, () => {
  ratesPreview.value = null;
  copyNote.value = null;
});
watch(
  () => store.backup,
  () => {
    ratesPreview.value = null;
    throttlePreview.value = null;
    copyNote.value = null;
  },
);

// ---------- rates geometry ----------
const RATES = { w: 640, h: 340, left: 58, right: 624, top: 20, bottom: 218 } as const;
const HEATMAP_TOP = 256;
const HEATMAP_HEIGHT = 22;
const RATE_SAMPLES = 96;

function maxAbsOf(config: RateAxisSettings | null): number {
  if (config === null) return 0;
  let max = 0;
  for (let i = 0; i <= RATE_SAMPLES; i++) {
    const x = -1 + (2 * i) / RATE_SAMPLES;
    max = Math.max(max, Math.abs(actualRateDps(x, config)));
  }
  return max;
}

const rateMaxAbs = computed(() =>
  Math.max(100, Math.ceil(Math.max(maxAbsOf(currentAxis.value), maxAbsOf(ratesPreview.value)) / 100) * 100),
);

function rateX(x: number): number {
  return RATES.left + ((x + 1) / 2) * (RATES.right - RATES.left);
}

function rateY(dps: number): number {
  const middle = (RATES.top + RATES.bottom) / 2;
  const half = (RATES.bottom - RATES.top) / 2;
  return middle - (dps / rateMaxAbs.value) * half;
}

function ratePath(config: RateAxisSettings | null): string {
  if (config === null) return '';
  const points: string[] = [];
  for (let i = 0; i <= RATE_SAMPLES; i++) {
    const x = -1 + (2 * i) / RATE_SAMPLES;
    points.push(`${rateX(x).toFixed(1)},${rateY(actualRateDps(x, config)).toFixed(1)}`);
  }
  return points.join(' ');
}

const currentRatePath = computed(() => ratePath(currentAxis.value));
const previewRatePath = computed(() =>
  ratesPreview.value === null ? '' : ratePath(ratesPreview.value),
);
const rateXTicks = [-1, -0.5, 0, 0.5, 1] as const;
const rateYTicks = computed(() => {
  const max = rateMaxAbs.value;
  return [-max, -max / 2, 0, max / 2, max];
});

// ---------- MDI heatmap ----------
const deflection = computed(() => store.stickDeflection);
const axisBins = computed<readonly number[]>(
  () => deflection.value?.perAxis[axis.value] ?? [],
);
const axisZones = computed(
  () => deflection.value?.zonesByAxis[axis.value] ?? { centerPct: 0, midPct: 0, edgePct: 0 },
);
const heatMax = computed(() => Math.max(...axisBins.value, 1e-9));

function heatX(index: number): number {
  return RATES.left + ((RATES.right - RATES.left) * index) / 20;
}

function heatWidth(): number {
  return (RATES.right - RATES.left) / 20;
}

function heatOpacity(share: number): number {
  if (!(share > 0)) return 0;
  return 0.12 + 0.88 * (share / heatMax.value);
}

const mdiLowX = computed(() => rateX(2 * MDI_ZONE_LOW - 1));
const mdiHighX = computed(() => rateX(2 * MDI_ZONE_HIGH - 1));

// ---------- throttle geometry ----------
const THROTTLE = { w: 640, h: 260, left: 58, right: 624, top: 20, bottom: 208 } as const;
const THROTTLE_SAMPLES = 100;

function throttleX(t: number): number {
  return THROTTLE.left + t * (THROTTLE.right - THROTTLE.left);
}

function throttleY(out: number): number {
  return THROTTLE.bottom - out * (THROTTLE.bottom - THROTTLE.top);
}

function throttlePath(config: ThrottleCurveSettings | null): string {
  if (config === null) return '';
  const points: string[] = [];
  for (let i = 0; i <= THROTTLE_SAMPLES; i++) {
    const t = i / THROTTLE_SAMPLES;
    points.push(
      `${throttleX(t).toFixed(1)},${throttleY(throttleCurveOut(t, config, limitForPreview.value)).toFixed(1)}`,
    );
  }
  return points.join(' ');
}

const currentThrottlePath = computed(() => throttlePath(currentThrottle.value));
const previewThrottlePath = computed(() =>
  throttlePreview.value === null ? '' : throttlePath(throttlePreview.value),
);
const hoverX = computed(() =>
  hoverMarker.value === null ? null : throttleX(hoverMarker.value.stickPct / 100),
);
const throttleTicks = [0, 0.25, 0.5, 0.75, 1] as const;

// ---------- what-if controls ----------
function onRateInput(field: keyof RateAxisSettings, event: Event): void {
  const base = ratesPreview.value ?? currentAxis.value;
  if (base === null) return;
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(value)) return;
  ratesPreview.value = { ...base, [field]: value };
  copyNote.value = null;
}

function onThrottleInput(field: keyof ThrottleCurveSettings, event: Event): void {
  const base = throttlePreview.value ?? currentThrottle.value;
  if (base === null) return;
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(value)) return;
  throttlePreview.value = { ...base, [field]: value };
  copyNote.value = null;
}

function resetRates(): void {
  ratesPreview.value = null;
  copyNote.value = null;
}

function resetThrottle(): void {
  throttlePreview.value = null;
  copyNote.value = null;
}

const ratesPreviewText = computed(() => {
  const config = effectiveAxis.value;
  if (ratesPreview.value === null || config === null) return '';
  return ratePreviewCliLines(axis.value, config).join('\n');
});

const throttlePreviewText = computed(() => {
  const config = effectiveThrottle.value;
  if (throttlePreview.value === null || config === null) return '';
  return throttlePreviewCliLines(config).join('\n');
});

async function copyPreview(text: string): Promise<void> {
  if (text === '') return;
  const outcome = await copyText(text);
  copyNote.value =
    outcome === 'copied'
      ? 'Preview CLI copied. Preview only: save your diff all first.'
      : 'Clipboard unavailable; select the preview text below.';
}
</script>

<template>
  <section class="panel" aria-labelledby="curves-title">
    <div class="panel-head">
      <h2 id="curves-title">{{ t('panel.curves') }}</h2>
      <span class="chip" v-if="rates.ratesType !== null">rates_type: {{ rates.ratesType }}</span>
    </div>

    <div class="panel-body">
      <p v-if="store.backup === null" class="empty">
        Load a gated `diff all` backup to read rates and throttle-curve settings.
      </p>

      <template v-else>
        <!-- ---------- Actual Rates ---------- -->
        <div class="row curve-row">
          <label class="field field-narrow">
            <span>Axis</span>
            <select v-model="axis" aria-label="Rates axis">
              <option v-for="name in RATE_AXES" :key="name" :value="name">{{ name }}</option>
            </select>
          </label>
        </div>

        <div v-if="ratesWarning !== null" class="alert alert-caution" role="status">
          {{ ratesWarning }}
        </div>

        <template v-else>
          <svg
            :viewBox="`0 0 ${RATES.w} ${RATES.h}`"
            class="curve-svg"
            role="img"
            :aria-label="`Actual Rates curve for ${axis}: stick percent on the horizontal axis, degrees per second on the vertical axis. Solid line is current, dashed is preview. A heatmap strip under the plot shows time spent at each stick deflection, with the 30 to 70 percent MDI band outlined.`"
          >
            <text x="8" y="14" class="axis-label">deg/s</text>
            <text :x="RATES.right" y="14" text-anchor="end" class="axis-label">Stick % →</text>

            <g aria-hidden="true">
              <line
                v-for="tick in rateXTicks"
                :key="`gx-${tick}`"
                :x1="rateX(tick)"
                :y1="RATES.top"
                :x2="rateX(tick)"
                :y2="RATES.bottom"
                class="curve-grid"
              />
              <text
                v-for="tick in rateXTicks"
                :key="`tx-${tick}`"
                :x="rateX(tick)"
                :y="RATES.bottom + 16"
                text-anchor="middle"
                class="axis-label"
              >
                {{ Math.round(tick * 100) }}
              </text>

              <line
                v-for="tick in rateYTicks"
                :key="`gy-${tick}`"
                :x1="RATES.left"
                :y1="rateY(tick)"
                :x2="RATES.right"
                :y2="rateY(tick)"
                class="curve-grid"
              />
              <text
                v-for="tick in rateYTicks"
                :key="`ty-${tick}`"
                :x="RATES.left - 8"
                :y="rateY(tick) + 3"
                text-anchor="end"
                class="axis-label"
              >
                {{ tick.toFixed(0) }}
              </text>
              <line :x1="RATES.left" :y1="RATES.bottom" :x2="RATES.right" :y2="RATES.bottom" class="axis-line" />
              <line :x1="RATES.left" :y1="RATES.top" :x2="RATES.left" :y2="RATES.bottom" class="axis-line" />
            </g>

            <polyline :points="currentRatePath" class="curve-line curve-current" />
            <polyline v-if="previewRatePath !== ''" :points="previewRatePath" class="curve-line curve-preview" />

            <text :x="RATES.left" :y="HEATMAP_TOP - 8" class="axis-label">
              Stick deflection time-share · {{ axis }} · MDI band outlined
            </text>
            <g
              role="img"
              :aria-label="`Deflection heatmap for ${axis}: ${axisZones.centerPct.toFixed(1)} percent below 30, ${axisZones.midPct.toFixed(1)} percent in the 30 to 70 MDI band, ${axisZones.edgePct.toFixed(1)} percent above 70.`"
            >
              <rect
                v-for="(share, index) in axisBins"
                :key="index"
                :x="heatX(index)"
                :y="HEATMAP_TOP"
                :width="heatWidth()"
                :height="HEATMAP_HEIGHT"
                class="heat-cell"
                :opacity="heatOpacity(share)"
              />
              <rect
                :x="mdiLowX"
                :y="HEATMAP_TOP - 2"
                :width="mdiHighX - mdiLowX"
                :height="HEATMAP_HEIGHT + 4"
                class="heat-mdi-band"
              />
              <text :x="RATES.left" :y="HEATMAP_TOP + HEATMAP_HEIGHT + 16" class="axis-label">0%</text>
              <text :x="mdiLowX" :y="HEATMAP_TOP + HEATMAP_HEIGHT + 16" text-anchor="middle" class="axis-label">30%</text>
              <text :x="mdiHighX" :y="HEATMAP_TOP + HEATMAP_HEIGHT + 16" text-anchor="middle" class="axis-label">70%</text>
              <text :x="RATES.right" :y="HEATMAP_TOP + HEATMAP_HEIGHT + 16" text-anchor="end" class="axis-label">100%</text>
            </g>
          </svg>

          <p class="curve-legend" aria-hidden="true">
            <span class="legend-swatch legend-current"></span> Current
            <span class="legend-swatch legend-preview"></span> Preview (dashed)
          </p>

          <p v-if="deflection === null" class="empty">
            Stick heatmap unavailable: the rcCommand scale is unverified. See Technical details.
          </p>
          <p v-else class="empty">
            MDI band 30–70%: {{ axisZones.midPct.toFixed(1) }}% of {{ axis }} active time ·
            0–30% {{ axisZones.centerPct.toFixed(1) }}% · 70–100%
            {{ axisZones.edgePct.toFixed(1) }}%.
          </p>
          <p class="chart-caption">
            Roll/Pitch/Yaw only. Throttle (rcCommand[3]) is recorded <strong>after</strong> the
            throttle curve, so it is not part of this stick-deflection heatmap.
          </p>

          <div class="curve-controls">
            <label class="field">
              <span>Center · rc_rate {{ effectiveAxis?.rcRate ?? '—' }}</span>
              <input
                type="range"
                min="0"
                max="255"
                step="1"
                :value="effectiveAxis?.rcRate ?? 0"
                :disabled="currentAxis === null"
                aria-label="Preview center sensitivity, rc_rate"
                @input="onRateInput('rcRate', $event)"
              />
            </label>
            <label class="field">
              <span>Max · srate {{ effectiveAxis?.srate ?? '—' }}</span>
              <input
                type="range"
                min="0"
                max="255"
                step="1"
                :value="effectiveAxis?.srate ?? 0"
                :disabled="currentAxis === null"
                aria-label="Preview maximum rate, srate"
                @input="onRateInput('srate', $event)"
              />
            </label>
            <label class="field">
              <span>Expo · {{ effectiveAxis?.expo ?? '—' }}%</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                :value="effectiveAxis?.expo ?? 0"
                :disabled="currentAxis === null"
                aria-label="Preview rate expo percent"
                @input="onRateInput('expo', $event)"
              />
            </label>
          </div>

          <div class="row">
            <button type="button" class="btn btn-quiet" :disabled="ratesPreview === null" @click="resetRates">
              Reset to current
            </button>
            <button
              type="button"
              class="btn"
              :disabled="ratesPreviewText === ''"
              @click="copyPreview(ratesPreviewText)"
            >
              Copy preview CLI
            </button>
            <span class="chip chip-caution">preview only · save diff all first</span>
          </div>
          <pre v-if="ratesPreviewText !== ''" class="cli-preview" aria-label="Rates preview CLI">{{ ratesPreviewText }}</pre>
        </template>

        <!-- ---------- Throttle curve ---------- -->
        <h3>Throttle curve</h3>
        <p v-if="currentThrottle === null" class="empty">
          thr_mid or thr_expo is missing from the backup; no throttle curve is guessed.
        </p>
        <template v-else>
          <svg
            :viewBox="`0 0 ${THROTTLE.w} ${THROTTLE.h}`"
            class="curve-svg"
            role="img"
            aria-label="Throttle curve: stick position on the horizontal axis, throttle output percent on the vertical axis. Solid line is current, dashed is preview."
          >
            <text x="8" y="14" class="axis-label">Throttle out %</text>
            <text :x="THROTTLE.right" y="14" text-anchor="end" class="axis-label">Stick % →</text>
            <g aria-hidden="true">
              <line
                v-for="tick in throttleTicks"
                :key="`tgx-${tick}`"
                :x1="throttleX(tick)"
                :y1="THROTTLE.top"
                :x2="throttleX(tick)"
                :y2="THROTTLE.bottom"
                class="curve-grid"
              />
              <text
                v-for="tick in throttleTicks"
                :key="`ttx-${tick}`"
                :x="throttleX(tick)"
                :y="THROTTLE.bottom + 16"
                text-anchor="middle"
                class="axis-label"
              >
                {{ Math.round(tick * 100) }}
              </text>
              <line
                v-for="tick in throttleTicks"
                :key="`tgy-${tick}`"
                :x1="THROTTLE.left"
                :y1="throttleY(tick)"
                :x2="THROTTLE.right"
                :y2="throttleY(tick)"
                class="curve-grid"
              />
              <text
                v-for="tick in throttleTicks"
                :key="`tty-${tick}`"
                :x="THROTTLE.left - 8"
                :y="throttleY(tick) + 3"
                text-anchor="end"
                class="axis-label"
              >
                {{ Math.round(tick * 100) }}
              </text>
              <line :x1="THROTTLE.left" :y1="THROTTLE.bottom" :x2="THROTTLE.right" :y2="THROTTLE.bottom" class="axis-line" />
              <line :x1="THROTTLE.left" :y1="THROTTLE.top" :x2="THROTTLE.left" :y2="THROTTLE.bottom" class="axis-line" />
            </g>

            <polyline :points="currentThrottlePath" class="curve-line curve-current" />
            <polyline
              v-if="previewThrottlePath !== ''"
              :points="previewThrottlePath"
              class="curve-line curve-preview"
            />

            <g v-if="hoverX !== null" role="img" :aria-label="hoverMarker?.note ?? 'thr_hover marker'">
              <title>{{ hoverMarker?.note }}</title>
              <line :x1="hoverX" :y1="THROTTLE.top" :x2="hoverX" :y2="THROTTLE.bottom" class="curve-hover" />
              <text :x="hoverX + 5" :y="THROTTLE.top + 12" class="axis-label">
                thr_hover {{ rates.thrHover }} (unverified)
              </text>
            </g>
          </svg>

          <p class="curve-legend" aria-hidden="true">
            <span class="legend-swatch legend-current"></span> Current
            <span class="legend-swatch legend-preview"></span> Preview (dashed)
          </p>
          <p class="empty">
            thr_mid {{ currentThrottle.thrMid }} · thr_expo {{ currentThrottle.thrExpo }} ·
            limit {{ rates.throttleLimit.type
            }}{{ rates.throttleLimit.percent === null ? '' : ` ${rates.throttleLimit.percent}%` }}
            <span v-if="hoverMarker !== null" class="chip chip-caution">
              thr_hover {{ rates.thrHover }}
            </span>
          </p>
          <p v-if="limitWarning" class="alert alert-caution" role="status">
            throttle_limit_type needs a throttle_limit_percent that the backup does not carry; the
            preview shows no limit rather than assuming one.
          </p>
          <p class="chart-caption">
            PilotTune preview from thr_mid / thr_expo; exact Betaflight throttle-curve parity and
            thr_hover semantics are unverified — see Technical details.
          </p>

          <div class="curve-controls">
            <label class="field">
              <span>Mid · thr_mid {{ effectiveThrottle?.thrMid ?? '—' }}</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                :value="effectiveThrottle?.thrMid ?? 0"
                aria-label="Preview throttle midpoint, thr_mid"
                @input="onThrottleInput('thrMid', $event)"
              />
            </label>
            <label class="field">
              <span>Expo · thr_expo {{ effectiveThrottle?.thrExpo ?? '—' }}</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                :value="effectiveThrottle?.thrExpo ?? 0"
                aria-label="Preview throttle expo percent"
                @input="onThrottleInput('thrExpo', $event)"
              />
            </label>
          </div>

          <div class="row">
            <button
              type="button"
              class="btn btn-quiet"
              :disabled="throttlePreview === null"
              @click="resetThrottle"
            >
              Reset to current
            </button>
            <button
              type="button"
              class="btn"
              :disabled="throttlePreviewText === ''"
              @click="copyPreview(throttlePreviewText)"
            >
              Copy preview CLI
            </button>
            <span class="chip chip-caution">preview only · save diff all first</span>
          </div>
          <pre
            v-if="throttlePreviewText !== ''"
            class="cli-preview"
            aria-label="Throttle preview CLI"
          >{{ throttlePreviewText }}</pre>
        </template>

        <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>

        <details class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <p>{{ t('technical.v8') }}</p>
            <p>{{ t('technical.v9') }}</p>
          </div>
        </details>
      </template>
    </div>
  </section>
</template>
