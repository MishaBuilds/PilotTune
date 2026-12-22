<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FlightSegment, ManeuverKind } from '@pilottune/tuner-rules';
import { MANEUVER_KINDS, useSessionStore } from '../stores/session';

const store = useSessionStore();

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
  return [
    { label: 'Stick roll', series: t.stick.roll },
    { label: 'Stick pitch', series: t.stick.pitch },
    { label: 'Stick yaw', series: t.stick.yaw },
    { label: 'Throttle', series: t.stick.throttle },
    { label: 'Setpoint roll', series: t.setpoint.roll },
    { label: 'Setpoint pitch', series: t.setpoint.pitch },
    { label: 'Setpoint yaw', series: t.setpoint.yaw },
    { label: 'Gyro roll', series: t.gyro.roll },
    { label: 'Gyro pitch', series: t.gyro.pitch },
    { label: 'Gyro yaw', series: t.gyro.yaw },
  ].filter((lane) => lane.series.t.length > 0);
});

const visibleSegments = computed<readonly FlightSegment[]>(() => store.segments);
</script>

<template>
  <section class="panel" aria-labelledby="timeline-title">
    <div class="panel-head">
      <h2 id="timeline-title">3. Maneuver timeline</h2>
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
          viewBox="0 0 960 520"
          class="timeline-svg"
          role="img"
          aria-label="Downsampled stick, setpoint, and gyro overview with segment overlay"
        >
          <g v-for="(lane, index) in lanes" :key="lane.label">
            <text :x="8" :y="13 + index * 52" class="lane-label">{{ lane.label }}</text>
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
        </svg>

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
                  :value="segment.kind"
                  @change="store.editSegment(segment.id, { kind: ($event.target as HTMLSelectElement).value as ManeuverKind })"
                >
                  <option v-for="kind in MANEUVER_KINDS" :key="kind" :value="kind">{{ kind }}</option>
                </select>
              </td>
              <td>
                <input
                  type="number"
                  step="0.1"
                  :value="segment.startS"
                  @change="store.editSegment(segment.id, { startS: Number(($event.target as HTMLInputElement).value) })"
                />
              </td>
              <td>
                <input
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
