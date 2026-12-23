<script setup lang="ts">
/**
 * PR-16: battery-sag diagnostics (Full Loop) and 1S TinyWhoop preset
 * references (Stick-First). Pure SVG, zero dependencies. The presets are
 * preview text only: they never touch the backup or the change plan.
 */
import { computed, ref, watch } from 'vue';
import {
  buildWhoopPresetReference,
  WHOOP_CHEMISTRY_PRESETS,
  WHOOP_FRAME_PRESETS,
  type WhoopBatteryChemistry,
  type WhoopFrameClass,
} from '@pilottune/tuner-rules';
import { copyText } from '../lib/clipboard';
import { useI18n } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const report = computed(() => store.powerReport);
const voltageView = ref<'pack' | 'cell'>('cell');
const copyNote = ref<string | null>(null);

// ---------- 1S TinyWhoop presets (Stick-First) ----------
const chemistry = ref<WhoopBatteryChemistry>('1s-lihv-4.35');
const frame = ref<WhoopFrameClass>('65mm-0702');
const chemistryOptions = Object.values(WHOOP_CHEMISTRY_PRESETS);
const frameOptions = Object.values(WHOOP_FRAME_PRESETS);
const family = computed(() => store.backup?.version.family ?? '4.5');
const preset = computed(() =>
  buildWhoopPresetReference({ chemistry: chemistry.value, frame: frame.value, family: family.value }),
);
const presetText = computed(() => preset.value.cliLines.join('\n'));

watch([chemistry, frame], () => {
  copyNote.value = null;
});

async function copyPreset(): Promise<void> {
  const outcome = await copyText(presetText.value);
  copyNote.value =
    outcome === 'copied'
      ? 'Preset reference copied. Review every line; save your diff all first.'
      : 'Clipboard unavailable; select the reference text below.';
}

// ---------- SVG geometry ----------
const PLOT = { w: 640, h: 300, left: 58, right: 624, top: 20, bottom: 232 } as const;
const binsWithData = computed(
  () => report.value?.bins.filter((bin) => bin.packV !== null) ?? [],
);

function binValue(bin: { packV: number | null; cellV: number | null }): number | null {
  return voltageView.value === 'cell' ? bin.cellV : bin.packV;
}

const valueRange = computed<{ min: number; max: number } | null>(() => {
  let min = Infinity;
  let max = -Infinity;
  for (const bin of binsWithData.value) {
    const value = binValue(bin);
    if (value === null || !Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  const pad = Math.max(0.05, (max - min) * 0.1);
  return { min: min - pad, max: max + pad };
});

function xOf(throttlePct: number): number {
  return PLOT.left + (throttlePct / 100) * (PLOT.right - PLOT.left);
}

function yOf(value: number): number {
  const range = valueRange.value;
  if (range === null || range.max <= range.min) return (PLOT.top + PLOT.bottom) / 2;
  const fraction = (value - range.min) / (range.max - range.min);
  return PLOT.bottom - fraction * (PLOT.bottom - PLOT.top);
}

const linePoints = computed(() =>
  binsWithData.value
    .filter((bin) => binValue(bin) !== null)
    .map((bin) => `${xOf(bin.throttlePct).toFixed(1)},${yOf(binValue(bin) ?? 0).toFixed(1)}`)
    .join(' '),
);

const xTicks = [0, 25, 50, 75, 100] as const;
const yTicks = computed<number[]>(() => {
  const range = valueRange.value;
  if (range === null) return [];
  const count = 4;
  return Array.from({ length: count + 1 }, (_, i) => range.min + ((range.max - range.min) * i) / count);
});

const unitLabel = computed(() => (voltageView.value === 'cell' ? 'V / cell' : 'V pack'));

const graphAria = computed(() => {
  const current = report.value;
  if (current === null) return 'Battery voltage versus throttle chart: no analysis yet.';
  return `Battery voltage versus throttle percent. ${unitLabel.value}. Source ${current.vbatSource}. Minimum cell ${current.cellMinV === null ? 'unavailable' : `${current.cellMinV.toFixed(2)} volts`}. Sag ${current.sagDeltaV === null ? 'unavailable' : `${current.sagDeltaV.toFixed(2)} volts`}.`;
});

function formatV(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(2)} V`;
}

function formatCli(value: number | string | null): string {
  return value === null ? 'missing' : String(value);
}
</script>

<template>
  <section class="panel" aria-labelledby="power-title">
    <div class="panel-head">
      <h2 id="power-title">{{ t('panel.power') }}</h2>
      <span v-if="report !== null" class="chip" :class="report.status === 'ok' ? 'chip-ok' : 'chip-caution'">
        {{ report.status }}
      </span>
    </div>

    <div class="panel-body">
      <!-- ---------- Stick-First: 1S TinyWhoop presets ---------- -->
      <template v-if="store.mode === 'stick-first'">
        <h3>1S TinyWhoop presets</h3>
        <p class="empty">
          Preset references only. They never overwrite your <code>diff all</code> or the change
          plan, and the copied text is not applied automatically.
        </p>

        <div class="row">
          <label class="field">
            <span>Battery chemistry</span>
            <select v-model="chemistry" aria-label="Battery chemistry preset">
              <option v-for="option in chemistryOptions" :key="option.id" :value="option.id">
                {{ option.label }}
              </option>
            </select>
          </label>
          <label class="field">
            <span>Frame / motors / props</span>
            <select v-model="frame" aria-label="Frame and motor preset">
              <option v-for="option in frameOptions" :key="option.id" :value="option.id">
                {{ option.label }}
              </option>
            </select>
          </label>
        </div>

        <ul class="fft-legend" aria-label="Chemistry checklist">
          <li v-for="item in preset.checklist" :key="item.key">
            <span :class="item.active ? 'chip chip-caution' : 'chip chip-disabled'">
              {{ item.active ? 'active' : 'guidance' }}
            </span>
            <code>{{ item.key }} = {{ item.value }}</code>
            <span>{{ item.note }}</span>
          </li>
        </ul>

        <div v-for="warning in preset.warnings" :key="warning" class="alert alert-caution" role="status">
          {{ warning }}
        </div>

        <div class="row">
          <button type="button" class="btn" @click="copyPreset">Copy preset reference CLI</button>
          <span class="chip chip-caution">review before pasting · save diff all first</span>
        </div>
        <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>
        <pre class="cli-preview" aria-label="1S TinyWhoop preset reference CLI">{{ presetText }}</pre>

        <p class="empty">
          No Blackbox vbat curve in Stick-First mode: there is no flight log, so sag cannot be
          measured. The presets above are guidance, not evidence.
        </p>
      </template>

      <!-- ---------- Full Loop: vbat vs throttle ---------- -->
      <template v-else>
        <p v-if="store.parseState !== 'done'" class="empty">
          Parse a Blackbox log to read its vbat and throttle columns.
        </p>
        <p v-else-if="report === null" class="empty">
          Run the analysis to build the power report, or this log had no DSP run yet.
        </p>

        <template v-else>
          <div v-if="report.status === 'insufficient-data'" class="alert alert-caution" role="status">
            Insufficient data: {{ report.reasons.join(', ') }}. No voltage values are invented.
          </div>

          <template v-else>
            <div class="row">
              <div class="power-toggle" role="group" aria-label="Voltage view">
                <button
                  type="button"
                  class="btn btn-quiet"
                  :aria-pressed="voltageView === 'cell'"
                  @click="voltageView = 'cell'"
                >
                  Per cell
                </button>
                <button
                  type="button"
                  class="btn btn-quiet"
                  :aria-pressed="voltageView === 'pack'"
                  @click="voltageView = 'pack'"
                >
                  Pack
                </button>
              </div>
              <span class="chip">
                {{ report.cellCount ?? '?' }}S ·
                {{ report.cellCountSource === 'estimated' ? 'estimated' : report.cellCountSource }}
              </span>
              <span class="chip chip-disabled">{{ report.sampleCount }} samples</span>
            </div>

            <svg
              :viewBox="`0 0 ${PLOT.w} ${PLOT.h}`"
              class="curve-svg"
              role="img"
              :aria-label="graphAria"
            >
              <text x="8" y="14" class="axis-label">{{ unitLabel }}</text>
              <text :x="PLOT.right" y="14" text-anchor="end" class="axis-label">Throttle % →</text>

              <g aria-hidden="true">
                <line
                  v-for="tick in xTicks"
                  :key="`px-${tick}`"
                  :x1="xOf(tick)"
                  :y1="PLOT.top"
                  :x2="xOf(tick)"
                  :y2="PLOT.bottom"
                  class="curve-grid"
                />
                <text
                  v-for="tick in xTicks"
                  :key="`ptx-${tick}`"
                  :x="xOf(tick)"
                  :y="PLOT.bottom + 16"
                  text-anchor="middle"
                  class="axis-label"
                >
                  {{ tick }}
                </text>
                <line
                  v-for="(tick, index) in yTicks"
                  :key="`py-${index}`"
                  :x1="PLOT.left"
                  :y1="yOf(tick)"
                  :x2="PLOT.right"
                  :y2="yOf(tick)"
                  class="curve-grid"
                />
                <text
                  v-for="(tick, index) in yTicks"
                  :key="`pty-${index}`"
                  :x="PLOT.left - 8"
                  :y="yOf(tick) + 3"
                  text-anchor="end"
                  class="axis-label"
                >
                  {{ tick.toFixed(2) }}
                </text>
                <line :x1="PLOT.left" :y1="PLOT.bottom" :x2="PLOT.right" :y2="PLOT.bottom" class="axis-line" />
                <line :x1="PLOT.left" :y1="PLOT.top" :x2="PLOT.left" :y2="PLOT.bottom" class="axis-line" />
              </g>

              <polyline :points="linePoints" class="curve-line curve-current" />
              <circle
                v-for="bin in binsWithData"
                :key="bin.throttlePct"
                :cx="xOf(bin.throttlePct)"
                :cy="yOf(binValue(bin) ?? 0)"
                r="3"
                class="power-dot"
              />
            </svg>

            <p class="curve-legend" aria-hidden="true">
              <span class="legend-swatch legend-current"></span>
              vbat ({{ unitLabel }}) · source {{ report.vbatSource }} · 10 throttle bins
            </p>

            <dl class="power-cards">
              <div class="power-card">
                <dt>Min cell</dt>
                <dd>{{ formatV(report.cellMinV) }}</dd>
                <small>{{ formatV(report.packMinV) }} pack</small>
              </div>
              <div class="power-card">
                <dt>Sag ΔV</dt>
                <dd>{{ formatV(report.sagDeltaV) }}</dd>
                <small>{{ formatV(report.cellSagV) }} per cell</small>
              </div>
              <div class="power-card">
                <dt>TPA</dt>
                <dd>{{ formatCli(report.cli.tpaMode) }} · {{ formatCli(report.cli.tpaRate) }}%</dd>
                <small>breakpoint {{ formatCli(report.cli.tpaBreakpoint) }}</small>
              </div>
              <div class="power-card">
                <dt>vbat_sag_compensation</dt>
                <dd>{{ formatCli(report.cli.vbatSagCompensation) }}</dd>
                <small>0 is a real value (off)</small>
              </div>
            </dl>

            <p class="chart-caption">
              Throttle is post-throttle-curve. Cell count is
              {{ report.cellCountSource === 'estimated' ? 'estimated from vbatStart (force_battery_cell_count absent)' : report.cellCountSource === 'cli' ? 'read from force_battery_cell_count' : 'unavailable' }}.
              Raw vbat uses Betaflight centivolts (raw / 100 V).
            </p>

            <p v-if="!report.currentAvailable" class="empty">
              Current channel unavailable: internal resistance (mΩ) is not computed and never
              guessed.
            </p>
            <p v-else class="empty">
              Current column present, but its amp scale is unverified: mΩ stays unavailable.
            </p>

            <ul v-if="report.hints.length > 0" class="hint-list" aria-label="Power hints">
              <li v-for="hint in report.hints" :key="hint.code + hint.message" class="hint-item">
                <span :class="hint.severity === 'caution' ? 'chip chip-caution' : 'chip'">
                  {{ hint.code }}
                </span>
                <span>{{ hint.message }}</span>
              </li>
            </ul>
          </template>
        </template>
      </template>
    </div>
  </section>
</template>
