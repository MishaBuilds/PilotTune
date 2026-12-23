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
import { useI18n } from '../lib/i18n';
import { RATE_AXES, ratePreviewCliLines, readRatesCli } from '../lib/rates';
import { useAppStore } from '../stores/app';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const appStore = useAppStore();
const { t } = useI18n();

interface Preset {
  readonly id: string;
  readonly label: string;
  readonly droneClass: DroneClass | null;
  readonly angle: number | null;
}

const PRESETS: readonly Preset[] = [
  { id: 'race', label: '5" Race 55°', droneClass: '5-inch-racing', angle: 55 },
  { id: 'freestyle', label: '5" Freestyle 30°', droneClass: '5-inch-freestyle', angle: 30 },
  { id: 'whoop', label: 'TinyWhoop 25°', droneClass: 'tinywhoop-1s', angle: 25 },
  { id: 'custom', label: 'Custom', droneClass: null, angle: null },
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
    notice.value = 'Load a gated `diff all` backup first.';
    return;
  }
  const rates = readRatesCli(store.backup, store.logHeader?.rawHeaders ?? null);
  if (rates.ratesType !== 'ACTUAL') {
    notice.value = `rates_type is ${rates.ratesType ?? 'missing'}. Only ACTUAL rates can be transferred.`;
    return;
  }
  const { roll, pitch, yaw } = rates.axes;
  if (roll === null || pitch === null || yaw === null) {
    notice.value = 'roll/pitch/yaw Actual Rates are incomplete in this backup.';
    return;
  }
  sourceRates.value = { roll, pitch, yaw };
  ratesOrigin.value = 'session';
  const camera = store.resolvedCameraAngle;
  if (camera !== null) {
    sourceAngle.value = camera.deg;
    sourcePreset.value = 'custom';
    notice.value = `Loaded session rates and camera angle ${camera.deg}° (${camera.source}).`;
  } else {
    sourcePreset.value = 'custom';
    notice.value = 'Loaded session rates. Camera angle is absent: set the source angle manually.';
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
  return ratio === null ? 'n/a' : ratio.toFixed(2);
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
    `# Pilot DNA transfer: source ${sourceAngle.value} deg -> target ${targetAngle.value} deg`,
    `# tilt compensation blend ${blendPct.value}% (unverified camera geometry)`,
    '# Review before pasting. Save `diff all` first.',
  ];
  for (const axis of RATE_AXES) {
    lines.push(...ratePreviewCliLines(axis, transferResult.value.target[axis]));
  }
  return lines.join('\n');
});

async function copyTargetCli(): Promise<void> {
  const outcome = await copyText(targetCli.value);
  copyNote.value =
    outcome === 'copied'
      ? 'Target CLI copied. Review before pasting: save `diff all` first.'
      : 'Clipboard unavailable; select the target CLI text below.';
}

function exportDna(): void {
  const dna = createPilotDna(sourceClass.value, sourceAngle.value, sourceRates.value);
  downloadTextFile('pilot-dna-v1.json', encodePilotDnaJson(dna));
  notice.value = 'Pilot DNA exported. It contains rates, class and camera angle only: no log or backup text.';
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
    dnaError.value = 'The file could not be read.';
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
  notice.value = 'Pilot DNA imported. The backup and plan are unchanged.';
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
      <span class="chip">{{ ratesOrigin === 'session' ? 'session rates' : ratesOrigin === 'imported' ? 'imported DNA' : 'example rates' }}</span>
    </div>

    <div class="panel-body">
      <p class="empty">
        Carry Actual Rates between quad classes and camera angles. The tilt geometry is a
        first-principles convention, not a substitute for flight feel — see Technical details.
      </p>

      <div class="row">
        <button type="button" class="btn btn-quiet" @click="useCurrentSessionRates">
          Use current session rates
        </button>
        <button type="button" class="btn btn-quiet" @click="exportDna">Export DNA JSON</button>
        <label class="btn btn-quiet">
          Import DNA JSON
          <input
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Import Pilot DNA JSON"
            @change="onImportDna"
          />
        </label>
      </div>

      <p v-if="notice !== null" class="empty" role="status">{{ notice }}</p>
      <p v-if="dnaError !== null" class="alert alert-error" role="alert">
        DNA import rejected: {{ dnaError }} Current rates are unchanged.
      </p>

      <div class="curve-controls">
        <label class="field">
          <span>Source preset</span>
          <select
            :value="sourcePreset"
            aria-label="Source class and camera-angle preset"
            @change="onPreset('source', $event)"
          >
            <option v-for="preset in PRESETS" :key="`s-${preset.id}`" :value="preset.id">
              {{ preset.label }}
            </option>
          </select>
        </label>
        <label class="field">
          <span>Target preset</span>
          <select
            :value="targetPreset"
            aria-label="Target class and camera-angle preset"
            @change="onPreset('target', $event)"
          >
            <option v-for="preset in PRESETS" :key="`t-${preset.id}`" :value="preset.id">
              {{ preset.label }}
            </option>
          </select>
        </label>
        <label class="field">
          <span>Source angle · {{ sourceAngle }}°</span>
          <input
            v-model.number="sourceAngle"
            type="range"
            min="0"
            max="90"
            step="1"
            aria-label="Source camera angle in degrees"
          />
        </label>
        <label class="field">
          <span>Target angle · {{ targetAngle }}°</span>
          <input
            v-model.number="targetAngle"
            type="range"
            min="0"
            max="90"
            step="1"
            aria-label="Target camera angle in degrees"
          />
        </label>
        <label class="field">
          <span>Tilt compensation blend · {{ blendPct }}%</span>
          <input
            :value="blendPct"
            type="range"
            min="0"
            max="100"
            step="5"
            aria-label="Tilt compensation blend percent"
            @input="onRange('blend', $event)"
          />
        </label>
        <label class="field">
          <span>Center scale · {{ centerScale.toFixed(2) }}×</span>
          <input
            :value="centerScale"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            aria-label="Center sensitivity multiplier"
            @input="onRange('center', $event)"
          />
        </label>
        <label class="field">
          <span>Max scale · {{ maxScale.toFixed(2) }}×</span>
          <input
            :value="maxScale"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            aria-label="Maximum rate multiplier"
            @input="onRange('max', $event)"
          />
        </label>
      </div>

      <h3>Source (solid) vs target (dashed)</h3>
      <div class="dna-charts">
        <figure v-for="chart in charts" :key="chart.axis" class="dna-chart">
          <svg
            :viewBox="`0 0 ${CHART.w} ${CHART.h}`"
            class="curve-svg"
            role="img"
            :aria-label="`${chart.axis} Actual Rates, stick percent horizontal, degrees per second vertical. Solid line is the source, dashed is the transferred target. Vertical range plus or minus ${chart.max} degrees per second.`"
          >
            <text x="6" y="12" class="axis-label">{{ chart.axis }} · deg/s</text>
            <text :x="CHART.right" y="12" text-anchor="end" class="axis-label">Stick % →</text>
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
            {{ chart.axis }} · ±{{ chart.max }} deg/s ·
            {{ transferResult.target[chart.axis].rcRate * 10 }} center,
            {{ transferResult.target[chart.axis].srate * 10 }} max
          </figcaption>
        </figure>
      </div>

      <p class="curve-legend" aria-hidden="true">
        <span class="legend-swatch legend-current"></span> Source
        <span class="legend-swatch legend-preview"></span> Target
      </p>

      <h3>Before → after</h3>
      <p class="empty">
        yaw scale {{ transferResult.yawScale.toFixed(3) }}
        (physical {{ transferResult.yawScaleRaw.toFixed(3) }}, blend
        {{ Math.round(transferResult.tiltBlend * 100) }}%)
        <span v-if="transferResult.clamped" class="chip chip-caution">clamped</span>
        <span v-else class="chip chip-ok">within corridor</span>
      </p>
      <div class="table-scroll">
        <table class="table" aria-label="Pilot DNA rate comparison, before and after">
          <thead>
            <tr>
              <th scope="col">Axis</th>
              <th scope="col">Center deg/s</th>
              <th scope="col">Max deg/s</th>
              <th scope="col">Expo %</th>
              <th scope="col">yaw/roll</th>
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

      <ul v-if="transferResult.warnings.length > 0" class="dna-warnings" aria-label="Transfer warnings">
        <li v-for="(warning, index) in transferResult.warnings" :key="index" class="alert alert-caution">
          {{ warning }}
        </li>
      </ul>
      <p class="chart-caption">
        Yaw projection from a flat coordinated turn. Camera angles are clamped to 5–75° for the
        formula and the yaw scale to 0.6–1.8. Class labels are metadata; only the visible scale
        sliders change the rates. See Technical details for open verification items.
      </p>
      <details class="ui-disclosure">
        <summary>{{ t('common.technicalDetails') }}</summary>
        <div class="ui-disclosure-body">
          <p>{{ t('technical.v7') }}</p>
        </div>
      </details>

      <div class="row">
        <button type="button" class="btn" @click="copyTargetCli">Copy Target CLI</button>
        <span class="chip chip-caution">review before pasting · save diff all first</span>
      </div>
      <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>
      <pre class="cli-preview" aria-label="Target rates CLI">{{ targetCli }}</pre>
    </div>
  </section>
</template>
