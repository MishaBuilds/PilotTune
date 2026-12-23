<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FlightSegment, ManeuverKind } from '@pilottune/tuner-rules';
import { MANEUVER_KINDS, useSessionStore } from '../stores/session';
import { useI18n } from '../lib/i18n';

const store = useSessionStore();
const { t } = useI18n();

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
  const t = store.timeline;
  if (t === null) return [];
  const stickUnit = t.stickNormalized ? 'norm' : 'raw';
  return [
    { label: 'Stick roll', unit: stickUnit, series: t.stick.roll },
    { label: 'Stick pitch', unit: stickUnit, series: t.stick.pitch },
    { label: 'Stick yaw', unit: stickUnit, series: t.stick.yaw },
    { label: 'Throttle', unit: '0..1', series: t.stick.throttle },
    { label: 'Setpoint roll', unit: 'deg/s', series: t.setpoint.roll },
    { label: 'Setpoint pitch', unit: 'deg/s', series: t.setpoint.pitch },
    { label: 'Setpoint yaw', unit: 'deg/s', series: t.setpoint.yaw },
    { label: 'Gyro roll', unit: 'deg/s', series: t.gyro.roll },
    { label: 'Gyro pitch', unit: 'deg/s', series: t.gyro.pitch },
    { label: 'Gyro yaw', unit: 'deg/s', series: t.gyro.yaw },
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
        raw stick units (unverified scale)
      </span>
    </div>

    <div class="panel-body">
      <p v-if="store.timeline === null" class="empty">
        No log parsed yet. Label the eight maneuvers after the log loads; only confirmed labels
        feed analysis and tuning.
      </p>

      <template v-else>
        <svg
          :viewBox="`0 0 960 ${chartHeight}`"
          class="timeline-svg"
          role="img"
          aria-label="Downsampled stick, setpoint, and gyro overview with segment overlay; each lane is auto-scaled and labeled with its unit and value range"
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
          Time axis in seconds. Every lane is auto-scaled independently; the label shows the
          unit and the value range. Solid band = confirmed segment, dashed = heuristic suggestion.
        </p>

        <form class="row" @submit.prevent="onAdd">
          <label class="field field-narrow">
            <span>Maneuver</span>
            <select v-model="addKind">
              <option v-for="kind in MANEUVER_KINDS" :key="kind" :value="kind">{{ kind }}</option>
            </select>
          </label>
          <label class="field field-narrow">
            <span>Start (s)</span>
            <input v-model="addStart" type="number" min="0" :max="durationS" step="0.1" />
          </label>
          <label class="field field-narrow">
            <span>End (s)</span>
            <input v-model="addEnd" type="number" min="0" :max="durationS" step="0.1" />
          </label>
          <button type="submit" class="btn">Add confirmed segment</button>
        </form>

        <h3>Confirmed segments</h3>
        <p v-if="visibleSegments.length === 0" class="empty">
          No confirmed segments yet. Analysis groups stay disabled until at least one segment is
          confirmed.
        </p>
        <div class="table-scroll">
          <table v-if="visibleSegments.length > 0" class="table">
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">Start (s)</th>
              <th scope="col">End (s)</th>
              <th scope="col">Origin</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="segment in visibleSegments" :key="segment.id">
              <td>
                <select
                  aria-label="Segment kind"
                  :value="segment.kind"
                  @change="store.editSegment(segment.id, { kind: ($event.target as HTMLSelectElement).value as ManeuverKind })"
                >
                  <option v-for="kind in MANEUVER_KINDS" :key="kind" :value="kind">{{ kind }}</option>
                </select>
              </td>
              <td>
                <input
                  aria-label="Segment start (s)"
                  type="number"
                  step="0.1"
                  :value="segment.startS"
                  @change="store.editSegment(segment.id, { startS: Number(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <input
                  aria-label="Segment end (s)"
                  type="number"
                  step="0.1"
                  :value="segment.endS"
                  @change="store.editSegment(segment.id, { endS: Number(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <span v-if="segment.suggestedByHeuristic" class="chip chip-caution">heuristic</span>
                <span v-else class="chip chip-ok">manual</span>
              </td>
              <td>
                <button type="button" class="btn btn-quiet" @click="store.removeSegment(segment.id)">
                  Delete
                </button>
              </td>
            </tr>
          </tbody>
          </table>
        </div>

        <h3>Heuristic suggestions</h3>
        <p v-if="store.hints.length === 0" class="empty">
          No unconfirmed suggestions. Suggestions never feed analysis until you accept them.
        </p>
        <ul v-if="store.hints.length > 0" class="hint-list">
          <li v-for="hint in store.hints" :key="hint.id" class="hint-item">
            <span>
              <code>{{ hint.kind }}</code>
              {{ hint.startS.toFixed(2) }} s – {{ hint.endS.toFixed(2) }} s
              <span class="chip chip-caution">suggestedByHeuristic · {{ Math.round((hint.heuristicConfidence ?? 0) * 100) }}%</span>
            </span>
            <span class="row">
              <button type="button" class="btn" @click="store.acceptHint(hint.id)">Accept</button>
              <button
                type="button"
                class="btn btn-quiet"
                @click="store.editHintAsManual(hint.id)"
              >
                Edit as manual
              </button>
              <button type="button" class="btn btn-quiet" @click="store.rejectHint(hint.id)">
                Reject
              </button>
            </span>
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>
