<script setup lang="ts">
/**
 * PR-17 Pilot DNA transfer.
 *
 * Pure SVG, zero dependencies. Carries Actual Rates between quad classes and
 * camera angles with an explicit, editable blend and scale, never hidden
 * class magic. The camera-angle geometry is [VERIFY] V-7.
 */
import { computed, ref, watch } from 'vue';
import {
  actualRateDps,
  createPilotDna,
  DNA_AXES,
  encodePilotDnaJson,
  parsePilotDnaJson,
  transferPilotDna,
  type DnaAxisRates,
  type DnaRates,
  type DroneClass,
} from '@pilottune/stick-capture';
import { copyText, downloadTextFile } from '../lib/clipboard';
import { useI18n, type MessageKey } from '../lib/i18n';
import { RATE_AXES, ratePreviewCliLines, readRatesCli } from '../lib/rates';
import { useAppStore } from '../stores/app';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const appStore = useAppStore();
const { t } = useI18n();

interface Preset {
  readonly id: string;
  readonly labelKey: MessageKey;
  readonly droneClass: DroneClass | null;
  readonly angle: number | null;
}

const PRESETS: readonly Preset[] = [
  { id: 'race', labelKey: 'dna.presetRace', droneClass: '5-inch-racing', angle: 55 },
  { id: 'freestyle', labelKey: 'dna.presetFreestyle', droneClass: '5-inch-freestyle', angle: 30 },
  { id: 'whoop', labelKey: 'dna.presetWhoop', droneClass: 'tinywhoop-1s', angle: 25 },
  { id: 'custom', labelKey: 'dna.presetCustom', droneClass: null, angle: null },
];

const EXAMPLE_RATES: DnaRates = {
  roll: { rcRate: 50, srate: 80, expo: 20 },
  pitch: { rcRate: 50, srate: 80, expo: 20 },
  yaw: { rcRate: 50, srate: 80, expo: 10 },
};

const sourceRates = ref<DnaRates>(EXAMPLE_RATES);
const sourceClass = ref<DroneClass>('5-inch-racing');
const targetClass = ref<DroneClass>('tinywhoop-1s');
const sourceAngle = ref(55);
const targetAngle = ref(25);
const sourcePreset = ref('race');
const targetPreset = ref('whoop');
const blendPct = ref(50);
const centerScale = ref(1);
const maxScale = ref(1);
const ratesOrigin = ref<'example' | 'session' | 'imported'>('example');
const notice = ref<string | null>(null);
const dnaError = ref<string | null>(null);
const copyNote = ref<string | null>(null);

const transferResult = computed(() =>
  transferPilotDna({
    source: sourceRates.value,
    sourceClass: sourceClass.value,
    sourceCameraAngleDeg: sourceAngle.value,
    targetClass: targetClass.value,
    targetCameraAngleDeg: targetAngle.value,
    tiltCompensationBlend: blendPct.value / 100,
    centerScale: centerScale.value,
    maxScale: maxScale.value,
  }),
);

function asDroneClass(value: string): DroneClass | null {
  return value === '5-inch-racing' || value === '5-inch-freestyle' || value === 'tinywhoop-1s'
    ? value
    : null;
}

// A #share= card handed over from the share banner. It only fills the source
// fields; the backup, plan and target stay untouched until the pilot acts.
watch(
  () => appStore.pendingDnaConfig,
  () => {
    const config = appStore.consumeDnaConfig();
    if (config === null) return;
    const droneClass = asDroneClass(config.craftClass);
    if (droneClass !== null) sourceClass.value = droneClass;
    if (config.cameraAngleDeg !== null) sourceAngle.value = config.cameraAngleDeg;
    sourcePreset.value = 'custom';
    if (config.rates === null) {
      notice.value = t('share.dnaNoRates');
      return;
    }
    const axis = (values: { center: number; max: number; expo: number }): DnaAxisRates => ({
      rcRate: values.center / 10,
      srate: values.max / 10,
      expo: values.expo,
    });
    sourceRates.value = {
      roll: axis(config.rates.roll),
      pitch: axis(config.rates.pitch),
      yaw: axis(config.rates.yaw),
    };
    ratesOrigin.value = 'imported';
    notice.value = t('share.dnaLoaded');
  },
  { immediate: true },
);

function presetById(id: string): Preset | undefined {
  return PRESETS.find((preset) => preset.id === id);
}

function onPreset(kind: 'source' | 'target', event: Event): void {
  const id = (event.target as HTMLSelectElement).value;
  if (kind === 'source') sourcePreset.value = id;
  else targetPreset.value = id;
  const preset = presetById(id);
  if (preset === undefined || preset.droneClass === null || preset.angle === null) return;
  if (kind === 'source') {
    sourceClass.value = preset.droneClass;
    sourceAngle.value = preset.angle;
  } else {
    targetClass.value = preset.droneClass;
    targetAngle.value = preset.angle;
  }
}

function useCurrentSessionRates(): void {
  copyNote.value = null;
  if (store.backup === null) {
    notice.value = t('dna.needBackup');
    return;
  }
  const rates = readRatesCli(store.backup, store.logHeader?.rawHeaders ?? null);
  if (rates.ratesType !== 'ACTUAL') {
    notice.value = t('dna.onlyActual', { type: rates.ratesType ?? t('common.missing') });
    return;
  }
  const { roll, pitch, yaw } = rates.axes;
  if (roll === null || pitch === null || yaw === null) {
    notice.value = t('dna.incomplete');
    return;
  }
  sourceRates.value = { roll, pitch, yaw };
  ratesOrigin.value = 'session';
  const camera = store.resolvedCameraAngle;
  if (camera !== null) {
    sourceAngle.value = camera.deg;
    sourcePreset.value = 'custom';
    notice.value = t('dna.loadedWithAngle', { deg: camera.deg, source: camera.source });
  } else {
    sourcePreset.value = 'custom';
    notice.value = t('dna.loadedNoAngle');
  }
}

// ---------- chart geometry ----------
const CHART = { w: 320, h: 172, left: 38, right: 308, top: 16, bottom: 140 } as const;
const RATE_SAMPLES = 80;

function maxAbsOf(config: DnaAxisRates): number {
  let max = 0;
  for (let i = 0; i <= RATE_SAMPLES; i++) {
    const x = -1 + (2 * i) / RATE_SAMPLES;
    max = Math.max(max, Math.abs(actualRateDps(x, config)));
  }
  return max;
}

function chartMax(configs: readonly DnaAxisRates[]): number {
  const max = Math.max(0, ...configs.map(maxAbsOf));
  return Math.max(100, Math.ceil(max / 100) * 100);
}

function chartX(x: number): number {
  return CHART.left + ((x + 1) / 2) * (CHART.right - CHART.left);
}

function chartY(dps: number, max: number): number {
  const middle = (CHART.top + CHART.bottom) / 2;
  const half = (CHART.bottom - CHART.top) / 2;
  return middle - (dps / max) * half;
}

function chartPath(config: DnaAxisRates, max: number): string {
  const points: string[] = [];
  for (let i = 0; i <= RATE_SAMPLES; i++) {
    const x = -1 + (2 * i) / RATE_SAMPLES;
    points.push(`${chartX(x).toFixed(1)},${chartY(actualRateDps(x, config), max).toFixed(1)}`);
  }
  return points.join(' ');
}

const charts = computed(() =>
  DNA_AXES.map((axis) => {
    const source = sourceRates.value[axis];
    const target = transferResult.value.target[axis];
    const max = chartMax([source, target]);
    return {
      axis,
      max,
      sourcePath: chartPath(source, max),
      targetPath: chartPath(target, max),
    };
  }),
);

// ---------- comparison table ----------
function axisMaxDps(config: DnaAxisRates): number {
  return Math.abs(actualRateDps(1, config));
}

function yawRollRatio(rates: DnaRates): number | null {
  const roll = axisMaxDps(rates.roll);
  if (!(roll > 0)) return null;
  return axisMaxDps(rates.yaw) / roll;
}

function ratioText(rates: DnaRates): string {
  const ratio = yawRollRatio(rates);
  return ratio === null ? t('dna.notApplicable') : ratio.toFixed(2);
}

const tableRows = computed(() =>
  DNA_AXES.map((axis) => {
    const source = sourceRates.value[axis];
    const target = transferResult.value.target[axis];
    return {
      axis,
      source,
      target,
      sourceCenter: source.rcRate * 10,
      targetCenter: target.rcRate * 10,
      sourceMax: source.srate * 10,
      targetMax: target.srate * 10,
      ratioBefore: axis === 'yaw' ? ratioText(sourceRates.value) : '—',
      ratioAfter: axis === 'yaw' ? ratioText(transferResult.value.target) : '—',
    };
  }),
);

// ---------- CLI / JSON ----------
const targetCli = computed(() => {
  const lines = [
    t('dna.cliSourceComment', { source: sourceAngle.value, target: targetAngle.value }),
    t('dna.cliBlendComment', { pct: blendPct.value }),
    t('dna.cliReviewComment'),
  ];
  for (const axis of RATE_AXES) {
    lines.push(...ratePreviewCliLines(axis, transferResult.value.target[axis]));
  }
  return lines.join('\n');
});

async function copyTargetCli(): Promise<void> {
  const outcome = await copyText(targetCli.value);
  copyNote.value =
    outcome === 'copied' ? t('dna.copyNoteCopied') : t('dna.copyNoteFallback');
}

function exportDna(): void {
  const dna = createPilotDna(sourceClass.value, sourceAngle.value, sourceRates.value);
  downloadTextFile('pilot-dna-v1.json', encodePilotDnaJson(dna));
  notice.value = t('dna.exported');
}

async function onImportDna(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file === undefined) return;
  let text: string;
  try {
    text = await file.text();
  } catch {
    dnaError.value = t('dna.importReadError');
    return;
  }
  const result = parsePilotDnaJson(text);
  if (!result.ok) {
    dnaError.value = `${result.code}: ${result.message}`;
    return;
  }
  dnaError.value = null;
  sourceRates.value = result.dna.rates;
  sourceClass.value = result.dna.sourceClass;
  sourceAngle.value = result.dna.cameraAngleDeg;
  sourcePreset.value = 'custom';
  ratesOrigin.value = 'imported';
  notice.value = t('dna.imported');
}

function onRange(field: 'blend' | 'center' | 'max', event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(value)) return;
  if (field === 'blend') blendPct.value = value;
  else if (field === 'center') centerScale.value = value;
  else maxScale.value = value;
  copyNote.value = null;
}
</script>

<template>
  <section class="panel" aria-labelledby="dna-title">
    <div class="panel-head">
      <h2 id="dna-title">{{ t('panel.dna') }}</h2>
      <span class="chip">{{ ratesOrigin === 'session' ? t('dna.originSession') : ratesOrigin === 'imported' ? t('dna.originImported') : t('dna.originExample') }}</span>
    </div>

    <div class="panel-body">
      <p class="empty">
        {{ t('dna.lede') }}
      </p>

      <div class="row">
        <button type="button" class="btn btn-quiet" @click="useCurrentSessionRates">
          {{ t('dna.useSession') }}
        </button>
        <button type="button" class="btn btn-quiet" @click="exportDna">{{ t('dna.exportJson') }}</button>
        <label class="btn btn-quiet">
          {{ t('dna.importJson') }}
          <input
            type="file"
            accept=".json,application/json"
            hidden
            :aria-label="t('dna.importAria')"
            @change="onImportDna"
          />
        </label>
      </div>

      <p v-if="notice !== null" class="empty" role="status">{{ notice }}</p>
      <p v-if="dnaError !== null" class="alert alert-error" role="alert">
        {{ t('dna.dnaErrorBefore') }} {{ dnaError }} {{ t('dna.dnaErrorAfter') }}
      </p>

      <div class="curve-controls">
        <label class="field">
          <span>{{ t('dna.sourcePreset') }}</span>
          <select
            :value="sourcePreset"
            :aria-label="t('dna.sourcePresetAria')"
            @change="onPreset('source', $event)"
          >
            <option v-for="preset in PRESETS" :key="`s-${preset.id}`" :value="preset.id">
              {{ t(preset.labelKey) }}
            </option>
          </select>
        </label>
        <label class="field">
          <span>{{ t('dna.targetPreset') }}</span>
          <select
            :value="targetPreset"
            :aria-label="t('dna.targetPresetAria')"
            @change="onPreset('target', $event)"
          >
            <option v-for="preset in PRESETS" :key="`t-${preset.id}`" :value="preset.id">
              {{ t(preset.labelKey) }}
            </option>
          </select>
        </label>
        <label class="field">
          <span>{{ t('dna.sourceAngle', { deg: sourceAngle }) }}</span>
          <input
            v-model.number="sourceAngle"
            type="range"
            min="0"
            max="90"
            step="1"
            :aria-label="t('dna.sourceAngleAria')"
          />
        </label>
        <label class="field">
          <span>{{ t('dna.targetAngle', { deg: targetAngle }) }}</span>
          <input
            v-model.number="targetAngle"
            type="range"
            min="0"
            max="90"
            step="1"
            :aria-label="t('dna.targetAngleAria')"
          />
        </label>
        <label class="field">
          <span>{{ t('dna.blend', { pct: blendPct }) }}</span>
          <input
            :value="blendPct"
            type="range"
            min="0"
            max="100"
            step="5"
            :aria-label="t('dna.blendAria')"
            @input="onRange('blend', $event)"
          />
        </label>
        <label class="field">
          <span>{{ t('dna.centerScale', { value: centerScale.toFixed(2) }) }}</span>
          <input
            :value="centerScale"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            :aria-label="t('dna.centerScaleAria')"
            @input="onRange('center', $event)"
          />
        </label>
        <label class="field">
          <span>{{ t('dna.maxScale', { value: maxScale.toFixed(2) }) }}</span>
          <input
            :value="maxScale"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            :aria-label="t('dna.maxScaleAria')"
            @input="onRange('max', $event)"
          />
        </label>
      </div>

      <h3>{{ t('dna.chartTitle') }}</h3>
      <div class="dna-charts">
        <figure v-for="chart in charts" :key="chart.axis" class="dna-chart">
          <svg
            :viewBox="`0 0 ${CHART.w} ${CHART.h}`"
            class="curve-svg"
            role="img"
            :aria-label="t('dna.chartAria', { axis: chart.axis, max: chart.max })"
          >
            <text x="6" y="12" class="axis-label">{{ chart.axis }} · {{ t('common.degPerSec') }}</text>
            <text :x="CHART.right" y="12" text-anchor="end" class="axis-label">{{ t('common.stickPct') }}</text>
            <g aria-hidden="true">
              <line
                :x1="CHART.left"
                :y1="chartY(0, chart.max)"
                :x2="CHART.right"
                :y2="chartY(0, chart.max)"
                class="curve-grid"
              />
              <line :x1="chartX(0)" :y1="CHART.top" :x2="chartX(0)" :y2="CHART.bottom" class="curve-grid" />
              <line
                :x1="CHART.left"
                :y1="CHART.bottom"
                :x2="CHART.right"
                :y2="CHART.bottom"
                class="axis-line"
              />
              <line :x1="CHART.left" :y1="CHART.top" :x2="CHART.left" :y2="CHART.bottom" class="axis-line" />
              <text :x="CHART.left - 6" :y="chartY(chart.max, chart.max) + 12" text-anchor="end" class="axis-label">
                {{ chart.max }}
              </text>
              <text :x="CHART.left - 6" :y="chartY(-chart.max, chart.max) + 3" text-anchor="end" class="axis-label">
                -{{ chart.max }}
              </text>
              <text :x="chartX(0)" :y="CHART.bottom + 14" text-anchor="middle" class="axis-label">0</text>
              <text :x="CHART.right" :y="CHART.bottom + 14" text-anchor="end" class="axis-label">100%</text>
            </g>
            <polyline :points="chart.sourcePath" class="curve-line curve-current" />
            <polyline :points="chart.targetPath" class="curve-line curve-preview" />
          </svg>
          <figcaption class="chart-caption">
            {{
              t('dna.chartCaption', {
                axis: chart.axis,
                max: chart.max,
                center: transferResult.target[chart.axis].rcRate * 10,
                maxRate: transferResult.target[chart.axis].srate * 10,
              })
            }}
          </figcaption>
        </figure>
      </div>

      <p class="curve-legend" aria-hidden="true">
        <span class="legend-swatch legend-current"></span> {{ t('dna.legendSource') }}
        <span class="legend-swatch legend-preview"></span> {{ t('dna.legendTarget') }}
      </p>

      <h3>{{ t('dna.beforeAfter') }}</h3>
      <p class="empty">
        {{
          t('dna.yawScale', {
            scale: transferResult.yawScale.toFixed(3),
            physical: transferResult.yawScaleRaw.toFixed(3),
            blend: Math.round(transferResult.tiltBlend * 100),
          })
        }}
        <span v-if="transferResult.clamped" class="chip chip-caution">{{ t('dna.clamped') }}</span>
        <span v-else class="chip chip-ok">{{ t('dna.withinCorridor') }}</span>
      </p>
      <div class="table-scroll">
        <table class="table" :aria-label="t('dna.tableAria')">
          <thead>
            <tr>
              <th scope="col">{{ t('dna.colAxis') }}</th>
              <th scope="col">{{ t('dna.colCenter') }}</th>
              <th scope="col">{{ t('dna.colMax') }}</th>
              <th scope="col">{{ t('dna.colExpo') }}</th>
              <th scope="col">{{ t('dna.colYawRoll') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in tableRows" :key="row.axis">
              <th scope="row">{{ row.axis }}</th>
              <td>{{ row.sourceCenter }} → {{ row.targetCenter }}</td>
              <td>{{ row.sourceMax }} → {{ row.targetMax }}</td>
              <td>{{ row.source.expo }} → {{ row.target.expo }}</td>
              <td>{{ row.ratioBefore }} → {{ row.ratioAfter }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <ul v-if="transferResult.warnings.length > 0" class="dna-warnings" :aria-label="t('dna.warningsAria')">
        <li v-for="(warning, index) in transferResult.warnings" :key="index" class="alert alert-caution">
          {{ warning }}
        </li>
      </ul>
      <p class="chart-caption">
        {{ t('dna.caption') }}
      </p>
      <details class="ui-disclosure">
        <summary>{{ t('common.technicalDetails') }}</summary>
        <div class="ui-disclosure-body">
          <p>{{ t('technical.v7') }}</p>
        </div>
      </details>

      <div class="row">
        <button type="button" class="btn" @click="copyTargetCli">{{ t('dna.copyCli') }}</button>
        <span class="chip chip-caution">{{ t('common.reviewBeforePaste') }}</span>
      </div>
      <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>
      <pre class="cli-preview" :aria-label="t('dna.targetCliAria')">{{ targetCli }}</pre>
    </div>
  </section>
</template>
