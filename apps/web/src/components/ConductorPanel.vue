<script setup lang="ts">
/**
 * PR-18 Field Conductor: an offline voice/beep coach for the 8-maneuver
 * test pack. Pure scheduling lives in `lib/conductor.ts`; audio and Wake Lock
 * live behind injectable, feature-detected interfaces in `lib/conductor-audio.ts`.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  CONDUCTOR_PRESETS,
  Conductor,
  conductorPresetById,
  formatConductorClock,
  type ConductorPresetId,
  type ConductorStatus,
} from '../lib/conductor';
import { ConductorSound, type SoundMode } from '../lib/conductor-audio';
import { copyText } from '../lib/clipboard';
import { useI18n, type MessageKey } from '../lib/i18n';
import {
  formatLocalizedChecklistText,
  localizeCaptureMessage,
} from '../lib/i18n/dynamic';

const { t, locale } = useI18n();
const emit = defineEmits<{ goTune: [] }>();

const presets = CONDUCTOR_PRESETS;
const presetId = ref<ConductorPresetId>('race5');
const preset = computed(() => conductorPresetById(presetId.value));
let conductor = new Conductor(preset.value);

const state = reactive({
  status: 'idle' as ConductorStatus,
  stepIndex: 0,
  remainingSec: conductor.remainingStepSec,
  elapsedSec: 0,
  totalSec: conductor.totalDurationSec,
  progressPct: 0,
  durations: conductor.durationsSec,
});

const soundMode = ref<SoundMode>('voice-beeps');
const volumePct = ref(60);
const soundNotice = ref<string | null>(null);
const wakeNotice = ref<string | null>(null);
const keepScreenOn = ref(false);
const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
const copyNote = ref<string | null>(null);
const checklistText = ref<string | null>(null);
let sound: ConductorSound | null = null;

const currentStep = computed(() => preset.value.steps[state.stepIndex] ?? null);
const nextStep = computed(() => preset.value.steps[state.stepIndex + 1] ?? null);
const stepCounter = computed(
  () => `${Math.min(state.stepIndex + 1, preset.value.steps.length)} / ${preset.value.steps.length}`,
);
const timerText = computed(() => formatConductorClock(state.remainingSec));
const progressRounded = computed(() => Math.round(state.progressPct));

function stepLabel(step: { id: string } | null): string {
  if (step === null) return '';
  return t(`conductor.step.${step.id}.label` as MessageKey);
}

function stepHint(step: { id: string } | null): string {
  if (step === null) return '';
  return t(`conductor.step.${step.id}.hint` as MessageKey);
}

function presetLabel(id: ConductorPresetId): string {
  return id === 'tinywhoop1s' ? t('conductor.presetTinywhoop1s') : t('conductor.presetRace5');
}

function presetSafetyNote(id: ConductorPresetId): string | null {
  return id === 'tinywhoop1s' ? t('conductor.safetyTinywhoop') : null;
}

const nextStepLabel = computed(() =>
  nextStep.value === null ? t('conductor.disarmSave') : stepLabel(nextStep.value),
);
const primaryLabel = computed(() => {
  switch (state.status) {
    case 'running':
      return t('conductor.pause');
    case 'paused':
      return t('conductor.resume');
    case 'finished':
      return t('conductor.restart');
    default:
      return t('conductor.start');
  }
});
const statusLabel = computed(() => {
  switch (state.status) {
    case 'running':
      return t('conductor.statusFlying');
    case 'paused':
      return t('conductor.statusPaused');
    case 'finished':
      return t('conductor.statusComplete');
    default:
      return t('conductor.statusReady');
  }
});
const statusChipClass = computed(() => {
  switch (state.status) {
    case 'running':
      return 'chip-ok';
    case 'paused':
      return 'chip-caution';
    case 'finished':
      return 'chip-ok';
    default:
      return 'chip-disabled';
  }
});

function ensureSound(): ConductorSound {
  if (sound === null) {
    sound = new ConductorSound({
      mode: soundMode.value,
      volume: volumePct.value / 100,
      locale: locale.value,
    });
  } else {
    sound.setMode(soundMode.value);
    sound.setVolume(volumePct.value / 100);
    sound.setLocale(locale.value);
  }
  soundNotice.value = sound.fallbackNotice;
  return sound;
}

function syncState(): void {
  state.status = conductor.status;
  state.stepIndex = conductor.stepIndex;
  state.remainingSec = conductor.remainingStepSec;
  state.elapsedSec = conductor.totalElapsedSec;
  state.totalSec = conductor.totalDurationSec;
  state.progressPct = conductor.progressPct;
  state.durations = conductor.durationsSec;
}

function drainEvents(): void {
  const cues = conductor.drainEvents();
  for (const cue of cues) {
    if (sound === null) break;
    const spoken =
      cue.type === 'step_start' && cue.stepId !== null
        ? { ...cue, stepLabel: t(`conductor.step.${cue.stepId}.label` as MessageKey) }
        : cue;
    sound.playCue(spoken);
  }
  if (cues.some((cue) => cue.type === 'finished' || cue.type === 'stopped')) {
    void sound?.releaseWakeLock();
    keepScreenOn.value = false;
  }
}

function run(action: () => void): void {
  action();
  drainEvents();
  syncState();
}

async function enableSoundForGesture(engine: ConductorSound): Promise<void> {
  // A headless or output-less browser may never resolve resume(); never block Start.
  await Promise.race([
    engine.enable(),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 250);
    }),
  ]);
}

async function beginRestart(): Promise<void> {
  if (conductor.status === 'idle') return;
  const engine = ensureSound();
  await enableSoundForGesture(engine);
  if (keepScreenOn.value) {
    const held = await engine.requestWakeLock();
    if (!held) {
      keepScreenOn.value = false;
      wakeNotice.value = t('conductor.wakeRefused');
    }
  }
  sound?.cancelSpeech();
  run(() => conductor.restart());
}

async function onPrimary(): Promise<void> {
  if (conductor.status === 'running') {
    onPause();
    return;
  }
  if (conductor.status === 'paused') {
    run(() => conductor.resume());
    return;
  }
  if (conductor.status === 'finished') {
    await beginRestart();
    return;
  }
  const engine = ensureSound();
  await enableSoundForGesture(engine);
  if (keepScreenOn.value) {
    const held = await engine.requestWakeLock();
    if (!held) {
      keepScreenOn.value = false;
      wakeNotice.value = t('conductor.wakeRefused');
    }
  }
  run(() => conductor.start());
}

function onPause(): void {
  sound?.cancelSpeech();
  run(() => conductor.pause());
}

function onSkip(): void {
  sound?.cancelSpeech();
  run(() => conductor.skip());
}

function onPrev(): void {
  sound?.cancelSpeech();
  run(() => conductor.prev());
}

function onStop(): void {
  sound?.cancelSpeech();
  run(() => conductor.stop());
}

function onRestart(): void {
  void beginRestart();
}

function onPresetChange(event: Event): void {
  const id = (event.target as HTMLSelectElement).value as ConductorPresetId;
  if (id === presetId.value) return;
  sound?.cancelSpeech();
  void sound?.releaseWakeLock();
  keepScreenOn.value = false;
  wakeNotice.value = null;
  conductor.stop();
  conductor.drainEvents();
  presetId.value = id;
  conductor = new Conductor(conductorPresetById(id));
  syncState();
}

function onSoundModeChange(event: Event): void {
  soundMode.value = (event.target as HTMLSelectElement).value as SoundMode;
  const engine = ensureSound();
  if (soundMode.value === 'silent') engine.cancelSpeech();
  soundNotice.value = engine.fallbackNotice;
}

function onVolume(event: Event): void {
  volumePct.value = Number((event.target as HTMLInputElement).value);
  sound?.setVolume(volumePct.value / 100);
}

async function onWakeLockToggle(event: Event): Promise<void> {
  const checked = (event.target as HTMLInputElement).checked;
  if (!checked) {
    keepScreenOn.value = false;
    wakeNotice.value = null;
    await sound?.releaseWakeLock();
    return;
  }
  const held = await ensureSound().requestWakeLock();
  keepScreenOn.value = held;
  wakeNotice.value = held ? null : t('conductor.wakeRefused');
}

function onDuration(index: number, event: Event): void {
  const input = event.target as HTMLInputElement;
  conductor.setStepDuration(index, Number(input.value));
  syncState();
  input.value = String(state.durations[index] ?? '');
}

async function copyChecklist(): Promise<void> {
  const text = formatLocalizedChecklistText(preset.value, state.durations, locale.value);
  const outcome = await copyText(text);
  if (outcome === 'copied') {
    copyNote.value = t('conductor.copied');
    checklistText.value = null;
  } else {
    copyNote.value = t('conductor.clipboardUnavailable');
    checklistText.value = text;
  }
}

let timerId: number | null = null;
function onTick(): void {
  conductor.tick();
  drainEvents();
  syncState();
}

onMounted(() => {
  timerId = window.setInterval(onTick, 100);
  syncState();
});

watch(locale, () => {
  sound?.setLocale(locale.value);
});

onBeforeUnmount(() => {
  if (timerId !== null) window.clearInterval(timerId);
  void sound?.dispose();
});
</script>

<template>
  <section class="panel conductor-panel" aria-labelledby="conductor-title">
    <div class="panel-head">
      <h2 id="conductor-title">{{ t('panel.conductor') }}</h2>
      <span class="chip" :class="statusChipClass">{{ statusLabel }}</span>
    </div>
    <p class="empty">{{ t('conductor.offline') }}</p>

    <div class="conductor-controls">
      <label class="field field-narrow">
        <span>{{ t('conductor.preset') }}</span>
        <select :value="presetId" :aria-label="t('conductor.presetAria')" @change="onPresetChange">
          <option v-for="item in presets" :key="item.id" :value="item.id">
            {{ presetLabel(item.id) }}
          </option>
        </select>
      </label>
      <label class="field field-narrow">
        <span>{{ t('conductor.sound') }}</span>
        <select :value="soundMode" :aria-label="t('conductor.soundAria')" @change="onSoundModeChange">
          <option value="voice-beeps">{{ t('conductor.soundVoiceBeeps') }}</option>
          <option value="beeps">{{ t('conductor.soundBeeps') }}</option>
          <option value="silent">{{ t('conductor.soundSilent') }}</option>
        </select>
      </label>
      <label class="field field-narrow">
        <span>{{ t('conductor.volume', { pct: volumePct }) }}</span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          :value="volumePct"
          :aria-label="t('conductor.volumeAria')"
          @input="onVolume"
        />
      </label>
      <label class="conductor-wake">
        <input
          type="checkbox"
          :checked="keepScreenOn"
          :disabled="!wakeLockSupported"
          @change="onWakeLockToggle"
        />
        <span>{{ t('conductor.keepScreenOn') }}</span>
      </label>
    </div>
    <p v-if="!wakeLockSupported" class="empty">{{ t('conductor.wakeUnavailable') }}</p>
    <p v-if="soundNotice !== null" class="alert alert-caution" role="status">{{ localizeCaptureMessage(soundNotice) }}</p>
    <p v-if="wakeNotice !== null" class="alert alert-caution" role="status">{{ wakeNotice }}</p>

    <div class="conductor-card">
      <div class="conductor-step">
        <h3>{{ currentStep === null ? t('conductor.statusReady') : stepLabel(currentStep) }}</h3>
        <span class="chip">{{ t('conductor.step', { counter: stepCounter }) }}</span>
      </div>
      <p class="conductor-hint" aria-live="polite">
        {{ currentStep === null ? t('conductor.pressStart') : stepHint(currentStep) }}
      </p>
      <p
        class="conductor-timer"
        role="timer"
        :aria-label="t('conductor.secondsLeft', { seconds: Math.ceil(state.remainingSec) })"
      >
        {{ timerText }}
      </p>
      <div
        class="conductor-progress"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="progressRounded"
        :aria-label="t('conductor.progressAria', { percent: progressRounded })"
      >
        <span :style="{ width: `${state.progressPct}%` }"></span>
      </div>
      <p class="conductor-next">
        {{
          t('conductor.total', {
            elapsed: formatConductorClock(state.elapsedSec),
            total: formatConductorClock(state.totalSec),
          })
        }}
        · {{ t('conductor.next', { label: nextStepLabel }) }}
      </p>
      <p v-if="presetSafetyNote(presetId) !== null" class="alert alert-caution">
        {{ presetSafetyNote(presetId) }}
      </p>
    </div>

    <div class="conductor-actions">
      <button type="button" class="btn" :aria-label="primaryLabel" @click="onPrimary">
        {{ primaryLabel }}
      </button>
      <button type="button" class="btn btn-quiet" :aria-label="t('conductor.prevAria')" @click="onPrev">
        {{ t('conductor.prev') }}
      </button>
      <button type="button" class="btn btn-quiet" :aria-label="t('conductor.skipAria')" @click="onSkip">
        {{ t('conductor.skip') }}
      </button>
      <button type="button" class="btn btn-quiet" :aria-label="t('conductor.stopAria')" @click="onStop">
        {{ t('conductor.stop') }}
      </button>
      <button
        type="button"
        class="btn btn-quiet"
        :aria-label="t('conductor.restartAria')"
        :disabled="state.status === 'idle'"
        @click="onRestart"
      >
        {{ t('conductor.restart') }}
      </button>
    </div>

    <div class="row">
      <button type="button" class="btn btn-quiet" @click="copyChecklist">
        {{ t('conductor.copyChecklist') }}
      </button>
      <span class="chip">{{ presetLabel(presetId) }}</span>
    </div>
    <p v-if="copyNote !== null" class="empty" role="status">{{ copyNote }}</p>
    <pre v-if="checklistText !== null" class="conductor-checklist">{{ checklistText }}</pre>

    <details class="conductor-details ui-disclosure">
      <summary>{{ t('conductor.editDurations') }}</summary>
      <div class="conductor-duration-grid">
        <label v-for="(step, index) in preset.steps" :key="step.id">
          <span>{{ stepLabel(step) }}</span>
          <input
            type="number"
            :min="step.minSec"
            step="0.5"
            :value="state.durations[index] ?? step.minSec"
            :aria-label="t('conductor.durationAria', { label: stepLabel(step) })"
            @change="onDuration(index, $event)"
          />
        </label>
      </div>
      <p class="empty">{{ t('conductor.durationNote') }}</p>
    </details>

    <p class="empty">
      {{ t('conductor.afterLandingBefore')
      }}<button type="button" class="link-btn" @click="emit('goTune')">{{
        t('conductor.fullLoopLink')
      }}</button
      >{{ t('conductor.afterLandingAfter') }}
    </p>
  </section>
</template>
