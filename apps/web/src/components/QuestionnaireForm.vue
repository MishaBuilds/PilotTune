<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type {
  FlightGoal,
  FlightSymptomId,
  FlightSymptomQuestionnaire,
  SymptomSeverity,
} from '@pilottune/tuner-rules';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();

const SYMPTOMS: readonly { id: FlightSymptomId; label: string }[] = [
  { id: 'propwash', label: 'Propwash' },
  { id: 'high-frequency-oscillation', label: 'High-frequency oscillation' },
  { id: 'low-frequency-wobble', label: 'Low-frequency wobble' },
  { id: 'hot-motors', label: 'Hot motors' },
  { id: 'weak-punch', label: 'Weak punch' },
  { id: 'yaw-twitch', label: 'Yaw twitch' },
  { id: 'throttle-nonlinearity', label: 'Throttle nonlinearity' },
  { id: 'desync-or-dropout', label: 'Desync or dropout' },
  { id: 'other', label: 'Other' },
];

const GOALS: readonly { id: FlightGoal; label: string }[] = [
  { id: 'racing-precision', label: 'Racing precision' },
  { id: 'freestyle-flow', label: 'Freestyle flow' },
  { id: 'indoor-control', label: 'Indoor control' },
  { id: 'other', label: 'Other' },
];

// Checkbox-driven state: one severity per checked symptom, no duplicate ids
// by construction (each row toggles one entry).
const checked = reactive<Record<FlightSymptomId, boolean>>(
  Object.fromEntries(SYMPTOMS.map((s) => [s.id, false])) as Record<FlightSymptomId, boolean>,
);
const severity = reactive<Record<FlightSymptomId, SymptomSeverity>>(
  Object.fromEntries(SYMPTOMS.map((s) => [s.id, 'mild' as SymptomSeverity])) as Record<FlightSymptomId, SymptomSeverity>,
);
const notes = reactive<Record<FlightSymptomId, string>>(
  Object.fromEntries(SYMPTOMS.map((s) => [s.id, ''])) as Record<FlightSymptomId, string>,
);
const goalState = reactive<Record<FlightGoal, boolean>>(
  Object.fromEntries(GOALS.map((g) => [g.id, false])) as Record<FlightGoal, boolean>,
);
const otherNotes = ref('');

const saved = computed(() => store.questionnaire !== null);

function save(): void {
  const answers = SYMPTOMS.filter((s) => checked[s.id]).map((s) => ({
    id: s.id,
    severity: severity[s.id],
    notes: notes[s.id] === '' ? null : notes[s.id],
  }));
  const goals = GOALS.filter((g) => goalState[g.id]).map((g) => g.id);
  const questionnaire: FlightSymptomQuestionnaire = {
    schemaVersion: 1,
    answers,
    goals,
    otherNotes: otherNotes.value === '' ? null : otherNotes.value,
  };
  store.setQuestionnaire(questionnaire);
}
</script>

<template>
  <form class="panel-body" @submit.prevent="save">
    <h3>Flight symptoms</h3>
    <fieldset class="symptom-grid">
      <legend class="sr-only">Flight symptoms with severity</legend>
      <div v-for="symptom in SYMPTOMS" :key="symptom.id" class="symptom-row">
        <label class="check">
          <input v-model="checked[symptom.id]" type="checkbox" />
          <span>{{ symptom.label }}</span>
        </label>
        <template v-if="checked[symptom.id]">
          <label class="field field-narrow">
            <span>Severity</span>
            <select v-model="severity[symptom.id]">
              <option value="mild">mild</option>
              <option value="moderate">moderate</option>
              <option value="severe">severe</option>
            </select>
          </label>
          <label class="field">
            <span>Notes</span>
            <input v-model="notes[symptom.id]" type="text" />
          </label>
        </template>
      </div>
    </fieldset>

    <h3>Goals</h3>
    <fieldset class="row">
      <legend class="sr-only">Flight goals</legend>
      <label v-for="goal in GOALS" :key="goal.id" class="check">
        <input v-model="goalState[goal.id]" type="checkbox" />
        <span>{{ goal.label }}</span>
      </label>
    </fieldset>

    <label class="field">
      <span>Other notes</span>
      <textarea v-model="otherNotes" rows="2"></textarea>
    </label>

    <div class="row">
      <button type="submit" class="btn">Save questionnaire</button>
      <span v-if="saved" class="chip chip-ok">saved</span>
    </div>
  </form>
</template>
