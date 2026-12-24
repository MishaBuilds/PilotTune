<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FlightSegment, ManeuverKind } from '@pilottune/tuner-rules';
import { MANEUVER_KINDS, useSessionStore } from '../stores/session';
import { useI18n, type MessageKey } from '../lib/i18n';

const store = useSessionStore();
const { t } = useI18n();

function maneuverLabel(kind: string): string {
  return t(`maneuver.${kind}` as MessageKey);
}

const addKind = ref<ManeuverKind>('hover');
const addStart = ref('');
const addEnd = ref('');

const durationS = computed(() => store.timeline?.durationS ?? 0);

function polyline(series: { readonly t: readonly number[]; readonly v: readonly number[] }): string {
  const t = series.t;
  const v = series.v;
  if (t.length === 0) return '';
  const tMin = t[0] ?? 0;
  const span = Math.max(1e-9, (t[t.length - 1] ?? 0) - tMin);
  let vMin = Number.POSITIVE_INFINITY;
  let vMax = Number.NEGATIVE_INFINITY;
  for (const value of v) {
    if (value < vMin) vMin = value;
    if (value > vMax) vMax = value;
  }
  const vSpan = Math.max(1e-9, vMax - vMin);
  const points: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const x = 20 + (940 * ((t[i] ?? 0) - tMin)) / span;
    const y = 46 - (36 * ((v[i] ?? 0) - vMin)) / vSpan;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

function rangeLabel(series: { readonly v: readonly number[] }): string {
  if (series.v.length === 0) return '';
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of series.v) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return `${min.toFixed(2)}..${max.toFixed(2)}`;
}

function segX(segment: { startS: number; endS: number }): { x: number; w: number } {
  const span = Math.max(1e-9, durationS.value);
  const x = 20 + (940 * segment.startS) / span;
  const w = Math.max(2, (940 * (segment.endS - segment.startS)) / span);
  return { x, w };
}

function onAdd(): void {
  const start = Number(addStart.value);
  const end = Number(addEnd.value);
  store.addSegment(addKind.value, start, end);
}

const lanes = computed(() => {
  const timeline = store.timeline;
  if (timeline === null) return [];
  const stickUnit = timeline.stickNormalized ? t('timeline.unitNorm') : t('timeline.unitRaw');
  return [
    { label: t('timeline.stickRoll'), unit: stickUnit, series: timeline.stick.roll },
    { label: t('timeline.stickPitch'), unit: stickUnit, series: timeline.stick.pitch },
    { label: t('timeline.stickYaw'), unit: stickUnit, series: timeline.stick.yaw },
    { label: t('timeline.throttle'), unit: '0..1', series: timeline.stick.throttle },
    { label: t('timeline.setpointRoll'), unit: t('common.degPerSec'), series: timeline.setpoint.roll },
    { label: t('timeline.setpointPitch'), unit: t('common.degPerSec'), series: timeline.setpoint.pitch },
    { label: t('timeline.setpointYaw'), unit: t('common.degPerSec'), series: timeline.setpoint.yaw },
    { label: t('timeline.gyroRoll'), unit: t('common.degPerSec'), series: timeline.gyro.roll },
    { label: t('timeline.gyroPitch'), unit: t('common.degPerSec'), series: timeline.gyro.pitch },
    { label: t('timeline.gyroYaw'), unit: t('common.degPerSec'), series: timeline.gyro.yaw },
  ].filter((lane) => lane.series.t.length > 0);
});

const chartHeight = computed(() => lanes.value.length * 52 + 30);
const timeTicks = computed(() =>
  [0, 0.5, 1].map((fraction) => ({
    fraction,
    x: 20 + 940 * fraction,
    label: `${(durationS.value * fraction).toFixed(2)} s`,
  })),
);

const visibleSegments = computed<readonly FlightSegment[]>(() => store.segments);
</script>

<template>
  <section class="panel" aria-labelledby="timeline-title">
    <div class="panel-head">
      <h2 id="timeline-title">{{ t('panel.timeline') }}</h2>
      <span v-if="store.timeline !== null && !store.timeline.stickNormalized" class="chip chip-caution">
        {{ t('timeline.rawChip') }}
      </span>
    </div>

    <div class="panel-body">
      <p v-if="store.timeline === null" class="empty">
        {{ t('timeline.empty') }}
      </p>

      <template v-else>
        <svg
          :viewBox="`0 0 960 ${chartHeight}`"
          class="timeline-svg"
          role="img"
          :aria-label="t('timeline.chartAria')"
        >
          <g v-for="(lane, index) in lanes" :key="lane.label">
            <text :x="8" :y="13 + index * 52" class="lane-label">
              {{ lane.label }} ({{ lane.unit }}) {{ rangeLabel(lane.series) }}
            </text>
            <polyline :points="polyline(lane.series)" class="lane-line" />
            <rect
              v-for="segment in visibleSegments"
              :key="segment.id"
              :x="segX(segment).x"
              :y="index * 52"
              :width="segX(segment).w"
              :height="50"
              :class="segment.confirmedByPilot ? 'seg-rect seg-confirmed' : 'seg-rect seg-hint'"
            />
          </g>
          <line
            :x1="20"
            :y1="lanes.length * 52"
            x2="960"
            :y2="lanes.length * 52"
            class="axis-line"
          />
          <text
            v-for="tick in timeTicks"
            :key="tick.fraction"
            :x="tick.x"
            :y="lanes.length * 52 + 16"
            :text-anchor="tick.fraction === 0 ? 'start' : tick.fraction === 1 ? 'end' : 'middle'"
            class="axis-label"
          >
            {{ tick.label }}
          </text>
        </svg>
        <p class="chart-caption">
          {{ t('timeline.caption') }}
        </p>

        <form class="row" @submit.prevent="onAdd">
          <label class="field field-narrow">
            <span>{{ t('timeline.maneuver') }}</span>
            <select v-model="addKind">
              <option v-for="kind in MANEUVER_KINDS" :key="kind" :value="kind">{{ maneuverLabel(kind) }}</option>
            </select>
          </label>
          <label class="field field-narrow">
            <span>{{ t('timeline.startS') }}</span>
            <input v-model="addStart" type="number" min="0" :max="durationS" step="0.1" />
          </label>
          <label class="field field-narrow">
            <span>{{ t('timeline.endS') }}</span>
            <input v-model="addEnd" type="number" min="0" :max="durationS" step="0.1" />
          </label>
          <button type="submit" class="btn">{{ t('timeline.addSegment') }}</button>
        </form>

        <h3>{{ t('timeline.confirmedTitle') }}</h3>
        <p v-if="visibleSegments.length === 0" class="empty">
          {{ t('timeline.confirmedEmpty') }}
        </p>
        <div class="table-scroll">
          <table v-if="visibleSegments.length > 0" class="table">
          <thead>
            <tr>
              <th scope="col">{{ t('timeline.colKind') }}</th>
              <th scope="col">{{ t('timeline.colStart') }}</th>
              <th scope="col">{{ t('timeline.colEnd') }}</th>
              <th scope="col">{{ t('timeline.colOrigin') }}</th>
              <th scope="col">{{ t('timeline.colActions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="segment in visibleSegments" :key="segment.id">
              <td>
                <select
                  :aria-label="t('timeline.kindAria')"
                  :value="segment.kind"
                  @change="store.editSegment(segment.id, { kind: ($event.target as HTMLSelectElement).value as ManeuverKind })"
                >
                  <option v-for="kind in MANEUVER_KINDS" :key="kind" :value="kind">{{ maneuverLabel(kind) }}</option>
                </select>
              </td>
              <td>
                <input
                  :aria-label="t('timeline.startAria')"
                  type="number"
                  step="0.1"
                  :value="segment.startS"
                  @change="store.editSegment(segment.id, { startS: Number(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <input
                  :aria-label="t('timeline.endAria')"
                  type="number"
                  step="0.1"
                  :value="segment.endS"
                  @change="store.editSegment(segment.id, { endS: Number(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <span v-if="segment.suggestedByHeuristic" class="chip chip-caution">{{ t('timeline.heuristic') }}</span>
                <span v-else class="chip chip-ok">{{ t('timeline.manual') }}</span>
              </td>
              <td>
                <button type="button" class="btn btn-quiet" @click="store.removeSegment(segment.id)">
                  {{ t('timeline.delete') }}
                </button>
              </td>
            </tr>
          </tbody>
          </table>
        </div>

        <h3>{{ t('timeline.hintsTitle') }}</h3>
        <p v-if="store.hints.length === 0" class="empty">
          {{ t('timeline.hintsEmpty') }}
        </p>
        <ul v-if="store.hints.length > 0" class="hint-list">
          <li v-for="hint in store.hints" :key="hint.id" class="hint-item">
            <span>
              <code>{{ hint.kind }}</code>
              {{ t('common.seconds', { value: hint.startS.toFixed(2) }) }} – {{ t('common.seconds', { value: hint.endS.toFixed(2) }) }}
              <span class="chip chip-caution">suggestedByHeuristic · {{ Math.round((hint.heuristicConfidence ?? 0) * 100) }}%</span>
            </span>
            <span class="row">
              <button type="button" class="btn" @click="store.acceptHint(hint.id)">{{ t('timeline.accept') }}</button>
              <button
                type="button"
                class="btn btn-quiet"
                @click="store.editHintAsManual(hint.id)"
              >
                {{ t('timeline.editManual') }}
              </button>
              <button type="button" class="btn btn-quiet" @click="store.rejectHint(hint.id)">
                {{ t('timeline.reject') }}
              </button>
            </span>
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>
