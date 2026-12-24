<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type {
  FlightGoal,
  FlightSymptomId,
  FlightSymptomQuestionnaire,
  SymptomSeverity,
} from '@pilottune/tuner-rules';
import { useI18n, type MessageKey } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t } = useI18n();

const SYMPTOMS: readonly { id: FlightSymptomId; labelKey: MessageKey }[] = [
  { id: 'propwash', labelKey: 'questionnaire.symptom.propwash' },
  {
    id: 'high-frequency-oscillation',
    labelKey: 'questionnaire.symptom.high-frequency-oscillation',
  },
  { id: 'low-frequency-wobble', labelKey: 'questionnaire.symptom.low-frequency-wobble' },
  { id: 'hot-motors', labelKey: 'questionnaire.symptom.hot-motors' },
  { id: 'weak-punch', labelKey: 'questionnaire.symptom.weak-punch' },
  { id: 'yaw-twitch', labelKey: 'questionnaire.symptom.yaw-twitch' },
  {
    id: 'throttle-nonlinearity',
    labelKey: 'questionnaire.symptom.throttle-nonlinearity',
  },
  { id: 'desync-or-dropout', labelKey: 'questionnaire.symptom.desync-or-dropout' },
  { id: 'other', labelKey: 'questionnaire.symptom.other' },
];

const GOALS: readonly { id: FlightGoal; labelKey: MessageKey }[] = [
  { id: 'racing-precision', labelKey: 'questionnaire.goal.racing-precision' },
  { id: 'freestyle-flow', labelKey: 'questionnaire.goal.freestyle-flow' },
  { id: 'indoor-control', labelKey: 'questionnaire.goal.indoor-control' },
  { id: 'other', labelKey: 'questionnaire.goal.other' },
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
    <h3>{{ t('questionnaire.symptomsTitle') }}</h3>
    <fieldset class="symptom-grid">
      <legend class="sr-only">{{ t('questionnaire.symptomsLegend') }}</legend>
      <div v-for="symptom in SYMPTOMS" :key="symptom.id" class="symptom-row">
        <label class="check">
          <input v-model="checked[symptom.id]" type="checkbox" />
          <span>{{ t(symptom.labelKey) }}</span>
        </label>
        <template v-if="checked[symptom.id]">
          <label class="field field-narrow">
            <span>{{ t('questionnaire.severity') }}</span>
            <select v-model="severity[symptom.id]">
              <option value="mild">{{ t('questionnaire.severity.mild') }}</option>
              <option value="moderate">{{ t('questionnaire.severity.moderate') }}</option>
              <option value="severe">{{ t('questionnaire.severity.severe') }}</option>
            </select>
          </label>
          <label class="field">
            <span>{{ t('questionnaire.notes') }}</span>
            <input v-model="notes[symptom.id]" type="text" />
          </label>
        </template>
      </div>
    </fieldset>

    <h3>{{ t('questionnaire.goalsTitle') }}</h3>
    <fieldset class="row">
      <legend class="sr-only">{{ t('questionnaire.goalsLegend') }}</legend>
      <label v-for="goal in GOALS" :key="goal.id" class="check">
        <input v-model="goalState[goal.id]" type="checkbox" />
        <span>{{ t(goal.labelKey) }}</span>
      </label>
    </fieldset>

    <label class="field">
      <span>{{ t('questionnaire.otherNotes') }}</span>
      <textarea v-model="otherNotes" rows="2"></textarea>
    </label>

    <div class="row">
      <button type="submit" class="btn">{{ t('questionnaire.save') }}</button>
      <span v-if="saved" class="chip chip-ok">{{ t('questionnaire.saved') }}</span>
    </div>
  </form>
</template>
