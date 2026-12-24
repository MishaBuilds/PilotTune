<script setup lang="ts">
/**
 * PR-19 Stick Trainer: a pure 2D canvas mini-trainer with a Mode 2 HUD.
 *
 * The engine lives in ../lib/trainer.ts; this component only owns input,
 * animation, drawing and the hand-off of the recorded RawStickStream into the
 * session store. No 3D, no new dependencies.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  createWebHidStickCapture,
  isWebHidSupported,
  stickRateWarning,
  WebHidError,
  type HidLike,
  type QuadStickFrame,
  type StickCaptureRates,
  type WebHidStickCapture,
} from '@pilottune/stick-capture';
import {
  createTrainer,
  exerciseTarget,
  TRAINER_EXERCISES,
  type Trainer,
  type TrainerExercise,
  type TrainerSelection,
  type TrainerSnapshot,
  type TrainerState,
  type TrainerTarget,
} from '../lib/trainer';
import { formatHz } from '../lib/format';
import { useI18n, type MessageKey } from '../lib/i18n';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const { t, locale } = useI18n();

type InputSource = 'demo' | 'gamepad' | 'webhid';

const canvasRef = ref<HTMLCanvasElement | null>(null);
const wrapRef = ref<HTMLDivElement | null>(null);
const selection = ref<TrainerSelection>('center-hold');
const inputSource = ref<InputSource>('demo');
const status = ref<TrainerState>('idle');
const snap = ref<TrainerSnapshot | null>(null);
const appliedNote = ref<string | null>(null);
const hidStatus = ref<string | null>(null);
const hidError = ref<string | null>(null);
const hidConnected = ref(false);
const reducedMotion = ref(false);

const webHidSupported = computed(
  () =>
    typeof navigator !== 'undefined' &&
    isWebHidSupported(navigator as Navigator & { hid?: unknown }),
);

const zeroFrame = (): QuadStickFrame => ({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });

const runButtonsDisabled = computed(() => inputSource.value === 'webhid' && !hidConnected.value);
const canApply = computed(() => (snap.value?.rates.pollCount ?? 0) > 0);
const rates = computed<StickCaptureRates | null>(() => snap.value?.rates ?? null);
const rateWarning = computed(() => (rates.value === null ? null : stickRateWarning(rates.value)));
const pollRate = computed(() => rates.value?.pollRateHz ?? null);
const updateRate = computed(() => rates.value?.axisUpdateRateHz ?? null);

const readout = computed(() => {
  const s = snap.value;
  if (s === null || s.exercise === null) return t('trainer.readoutNoExercise');
  return t('trainer.readout', {
    title: exerciseTitle(s.exercise),
    elapsed: s.exerciseElapsedS.toFixed(1),
    duration: s.exerciseDurationS.toFixed(0),
    rms: s.rms.toFixed(3),
    inZone: s.inZonePct.toFixed(0),
    overall: s.overallInZonePct.toFixed(0),
  });
});

function exerciseTitle(exercise: { id: string }): string {
  return t(`trainer.ex.${exercise.id}.title` as MessageKey);
}

const canvasLabel = computed(() =>
  t('trainer.canvasAria', {
    exercise:
      snap.value?.exercise === null || snap.value?.exercise === undefined
        ? t('trainer.none')
        : exerciseTitle(snap.value.exercise),
  }),
);

// ---------- input state ----------
const demoFrame = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 };
let lastFrame: QuadStickFrame = zeroFrame();
let hidCapture: WebHidStickCapture | null = null;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function readGamepadFrame(): QuadStickFrame | null {
  if (typeof navigator === 'undefined' || navigator.getGamepads === undefined) return null;
  for (const pad of navigator.getGamepads()) {
    if (pad === null) continue;
    const axes = pad.axes;
    if (axes.length < 4) continue;
    return {
      roll: axes[0] ?? 0,
      pitch: -(axes[1] ?? 0),
      yaw: axes[2] ?? 0,
      throttle: ((axes[3] ?? -1) + 1) / 2,
    };
  }
  return null;
}

function readInput(): QuadStickFrame | null {
  if (inputSource.value === 'demo') return { ...demoFrame };
  if (inputSource.value === 'gamepad') return readGamepadFrame();
  return hidCapture?.poll() ?? null;
}

async function connectHid(): Promise<void> {
  hidError.value = null;
  const hid =
    typeof navigator === 'undefined'
      ? null
      : ((navigator as Navigator & { hid?: HidLike }).hid ?? null);
  const adapter = createWebHidStickCapture({
    hid,
    onStatus: (next) => {
      hidStatus.value = next;
      if (next === 'disconnected' || next === 'closed' || next === 'denied' || next === 'unsupported') {
        hidConnected.value = false;
      }
    },
  });
  try {
    await adapter.open();
    hidCapture = adapter;
    hidConnected.value = true;
  } catch (error) {
    hidError.value =
      error instanceof WebHidError ? `${error.code}: ${error.message}` : String(error);
    await adapter.close();
  }
}

// ---------- trainer + animation ----------
let trainer: Trainer = createTrainer();
let raf = 0;
let resizeRaf = 0;
let lastTs = 0;
const trail: Array<{ roll: number; pitch: number }> = [];
let lastExercise: TrainerExercise | null = null;
let lastTarget: TrainerTarget | null = null;

function pushTrail(frame: QuadStickFrame): void {
  if (reducedMotion.value) return;
  trail.push({ roll: frame.roll, pitch: frame.pitch });
  if (trail.length > 180) trail.shift();
}

function ensureLoop(): void {
  if (raf !== 0) return;
  lastTs = 0;
  raf = requestAnimationFrame(loop);
}

function stopLoop(): void {
  if (raf !== 0) cancelAnimationFrame(raf);
  raf = 0;
}

function loop(timestamp: number): void {
  raf = 0;
  const dt = lastTs === 0 ? 0 : (timestamp - lastTs) / 1000;
  lastTs = timestamp;
  const frame = readInput();
  if (frame !== null) {
    lastFrame = frame;
    const next = trainer.step(dt, frame);
    snap.value = next;
    status.value = next.state;
    if (next.exercise !== null && next.target !== null) {
      lastExercise = next.exercise;
      lastTarget = next.target;
    }
    pushTrail(frame);
  }
  draw();
  if (trainer.state === 'running') raf = requestAnimationFrame(loop);
}

function refreshSnapshot(): void {
  const next = trainer.step(0, readInput() ?? zeroFrame());
  snap.value = next;
  status.value = next.state;
  if (next.exercise !== null && next.target !== null) {
    lastExercise = next.exercise;
    lastTarget = next.target;
  }
  draw();
}

function start(sel: TrainerSelection): void {
  selection.value = sel;
  appliedNote.value = null;
  trail.length = 0;
  lastFrame = zeroFrame();
  trainer = createTrainer({ source: inputSource.value === 'webhid' ? 'webhid' : 'gamepad' });
  trainer.start(sel);
  lastExercise = TRAINER_EXERCISES.find((exercise) => exercise.id === sel) ?? null;
  lastTarget = lastExercise === null ? null : exerciseTarget(lastExercise.id, 0);
  refreshSnapshot();
  ensureLoop();
}

function pause(): void {
  trainer.pause();
  status.value = trainer.state;
  stopLoop();
  draw();
}

function resume(): void {
  trainer.resume();
  status.value = trainer.state;
  ensureLoop();
}

function skip(): void {
  trainer.skip();
  refreshSnapshot();
  if (trainer.state === 'running') ensureLoop();
  else stopLoop();
}

function stop(): void {
  trainer.stop();
  refreshSnapshot();
  stopLoop();
  if (hidCapture !== null) {
    void hidCapture.close();
    hidCapture = null;
    hidConnected.value = false;
  }
}

function reset(): void {
  trainer.reset();
  snap.value = null;
  status.value = 'idle';
  lastExercise = null;
  lastTarget = null;
  lastFrame = zeroFrame();
  trail.length = 0;
  appliedNote.value = null;
  stopLoop();
  draw();
}

function applyCapture(): void {
  const stream = trainer.captureStream();
  if (stream.timeS.length === 0) {
    appliedNote.value = t('trainer.nothingRecorded');
    return;
  }
  const demo = inputSource.value === 'demo';
  store.applyTrainerCapture(stream, { demo, rates: trainer.rates });
  appliedNote.value = demo ? t('trainer.appliedDemo') : t('trainer.applied');
}

// ---------- demo input ----------
function onPointer(event: PointerEvent): void {
  if (inputSource.value !== 'demo') return;
  const canvas = canvasRef.value;
  if (canvas === null || plot.radius <= 0) return;
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  demoFrame.roll = clamp((x - plot.cx) / plot.radius, -1, 1);
  demoFrame.pitch = clamp(-(y - plot.cy) / plot.radius, -1, 1);
}

function onKeyDown(event: KeyboardEvent): void {
  if (inputSource.value !== 'demo') return;
  const key = event.key.toLowerCase();
  const handled = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  if (!handled.includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (key === 'w') demoFrame.throttle = clamp(demoFrame.throttle + 0.05, 0, 1);
  else if (key === 's') demoFrame.throttle = clamp(demoFrame.throttle - 0.05, 0, 1);
  else if (key === 'a') demoFrame.yaw = clamp(demoFrame.yaw - 0.05, -1, 1);
  else if (key === 'd') demoFrame.yaw = clamp(demoFrame.yaw + 0.05, -1, 1);
  else if (key === 'arrowup') demoFrame.pitch = clamp(demoFrame.pitch + 0.05, -1, 1);
  else if (key === 'arrowdown') demoFrame.pitch = clamp(demoFrame.pitch - 0.05, -1, 1);
  else if (key === 'arrowleft') demoFrame.roll = clamp(demoFrame.roll - 0.05, -1, 1);
  else if (key === 'arrowright') demoFrame.roll = clamp(demoFrame.roll + 0.05, -1, 1);
}

// ---------- canvas drawing ----------
interface PlotRect {
  cx: number;
  cy: number;
  radius: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const plot: PlotRect = { cx: 0, cy: 0, radius: 0, left: 0, top: 0, right: 0, bottom: 0 };
let cssSize = { width: 0, height: 0 };

const COLORS = {
  bg: '#181612',
  grid: 'rgba(242, 237, 226, 0.1)',
  text: '#b7ae9e',
  target: '#ff8a1f',
  zoneFill: 'rgba(255, 138, 31, 0.14)',
  player: '#9ed65c',
  trail: 'rgba(158, 214, 92, 0.42)',
  gate: '#f4c95d',
  zoneLow: '#4a4338',
  zoneMid: 'rgba(244, 201, 93, 0.55)',
  zoneHigh: 'rgba(255, 107, 107, 0.6)',
};

function stickBoxSize(width: number): number {
  return Math.min(104, Math.max(64, Math.round(width * 0.22)));
}

function resizeCanvas(): void {
  const canvas = canvasRef.value;
  const wrap = wrapRef.value;
  if (canvas === null || wrap === null) return;
  const width = Math.max(280, wrap.clientWidth);
  const height = Math.min(470, Math.max(330, Math.round(width * 0.78)));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.height = `${height}px`;
  cssSize = { width, height };
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function draw(): void {
  const canvas = canvasRef.value;
  const ctx = canvas?.getContext('2d');
  if (ctx === null || ctx === undefined || cssSize.width === 0) return;
  const w = cssSize.width;
  const h = cssSize.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, w, h);

  const sticksHeight = stickBoxSize(w) + 58;
  const left = 14;
  const right = w - 14;
  const top = 16;
  const bottom = h - sticksHeight;
  plot.left = left;
  plot.right = right;
  plot.top = top;
  plot.bottom = bottom;
  plot.cx = (left + right) / 2;
  plot.cy = (top + bottom) / 2;
  plot.radius = Math.max(10, Math.min((right - left) / 2, (bottom - top) / 2) - 12);

  drawPlot(ctx);
  drawHud(ctx, w);
  drawSticks(ctx, w, h, sticksHeight);
}

function drawHud(ctx: CanvasRenderingContext2D, w: number): void {
  const exercise = lastExercise;
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.target;
  ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
  ctx.fillText('MODE 2', 16, 22);
  ctx.fillStyle = COLORS.text;
  ctx.font = '600 13px "Bahnschrift", "Segoe UI", sans-serif';
  ctx.fillText(exercise === null ? t('trainer.readoutNoExercise') : exerciseTitle(exercise), 82, 22);

  const current = snap.value;
  if (current !== null && current.exercise !== null) {
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
    const time = `${current.exerciseElapsedS.toFixed(1)} / ${current.exerciseDurationS.toFixed(0)} s`;
    const zone = `${Math.round(current.inZonePct)}%`;
    ctx.fillText(`${time} · ${zone}`, w - 16, 22);
  }
  ctx.textAlign = 'left';
}

function drawPlot(ctx: CanvasRenderingContext2D): void {
  const { cx, cy, radius, left, right, bottom } = plot;
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.grid;
  for (const ring of [0.3, 0.7, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * ring, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  const exercise = lastExercise;
  const target = lastTarget;

  if (exercise !== null && target !== null) {
    if (exercise.id === 'throttle-sweep') {
      const gaugeX = right - 16;
      const gaugeTop = cy - radius;
      const gaugeBottom = cy + radius;
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(gaugeX, gaugeTop);
      ctx.lineTo(gaugeX, gaugeBottom);
      ctx.stroke();
      const ty = gaugeBottom - target.throttle * (gaugeBottom - gaugeTop);
      const py = gaugeBottom - lastFrame.throttle * (gaugeBottom - gaugeTop);
      ctx.strokeStyle = COLORS.target;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(gaugeX - 8, ty);
      ctx.lineTo(gaugeX + 8, ty);
      ctx.stroke();
      ctx.fillStyle = COLORS.player;
      ctx.beginPath();
      ctx.arc(gaugeX, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(t('trainer.canvas.thr'), gaugeX - 14, gaugeTop - 6);
    } else if (exercise.id === 'yaw-turns') {
      const barY = bottom - 10;
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(left, barY);
      ctx.lineTo(right, barY);
      ctx.stroke();
      const tx = cx + target.yaw * radius;
      const px = cx + lastFrame.yaw * radius;
      ctx.strokeStyle = COLORS.target;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tx, barY - 7);
      ctx.lineTo(tx, barY + 7);
      ctx.stroke();
      ctx.fillStyle = COLORS.player;
      ctx.beginPath();
      ctx.arc(px, barY, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(t('trainer.canvas.yaw'), left, barY - 12);
    } else {
      if (exercise.id !== 'free-warmup') {
        const zoneR = Math.min(radius, exercise.zone * radius);
        ctx.fillStyle = COLORS.zoneFill;
        ctx.beginPath();
        ctx.arc(cx + target.roll * radius, cy - target.pitch * radius, Math.max(5, zoneR), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = exercise.id === 'gate-slalom' ? COLORS.gate : COLORS.target;
      ctx.beginPath();
      ctx.arc(cx + target.roll * radius, cy - target.pitch * radius, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Trail and live dot (always in the roll/pitch plane).
  if (trail.length > 1) {
    ctx.strokeStyle = COLORS.trail;
    ctx.lineWidth = 2;
    ctx.beginPath();
    trail.forEach((point, index) => {
      const x = cx + point.roll * radius;
      const y = cy - point.pitch * radius;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.fillStyle = COLORS.player;
  ctx.beginPath();
  ctx.arc(cx + lastFrame.roll * radius, cy - lastFrame.pitch * radius, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawStickBox(
  ctx: CanvasRenderingContext2D,
  boxCx: number,
  boxCy: number,
  size: number,
  title: string,
  axes: string,
  x: number,
  y: number,
  deflection: number,
): void {
  const half = size / 2;
  ctx.fillStyle = '#100f0d';
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  ctx.fillRect(boxCx - half, boxCy - half, size, size);
  ctx.strokeRect(boxCx - half, boxCy - half, size, size);
  ctx.beginPath();
  ctx.moveTo(boxCx - half, boxCy);
  ctx.lineTo(boxCx + half, boxCy);
  ctx.moveTo(boxCx, boxCy - half);
  ctx.lineTo(boxCx, boxCy + half);
  ctx.stroke();
  ctx.fillStyle = COLORS.player;
  ctx.beginPath();
  ctx.arc(boxCx + clamp(x, -1, 1) * half, boxCy - clamp(y, -1, 1) * half, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.text;
  ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, boxCx, boxCy - half - 8);
  ctx.fillText(axes, boxCx, boxCy + half + 15);

  // 0-30 / 30-70 / 70-100 deflection zones with a live marker.
  const barY = boxCy + half + 20;
  const barW = size;
  const barX = boxCx - half;
  const segs: Array<[number, string]> = [
    [0.3, COLORS.zoneLow],
    [0.4, COLORS.zoneMid],
    [0.3, COLORS.zoneHigh],
  ];
  let cursor = barX;
  for (const [share, color] of segs) {
    ctx.fillStyle = color;
    ctx.fillRect(cursor, barY, barW * share, 6);
    cursor += barW * share;
  }
  ctx.fillStyle = COLORS.player;
  ctx.fillRect(barX + clamp(deflection, 0, 1) * barW - 1, barY - 2, 2, 10);
}

function drawSticks(ctx: CanvasRenderingContext2D, w: number, h: number, sticksHeight: number): void {
  const size = stickBoxSize(w);
  const boxCy = h - sticksHeight / 2 - 4;
  const leftCx = w * 0.28;
  const rightCx = w * 0.72;
  drawStickBox(
    ctx,
    leftCx,
    boxCy,
    size,
    t('trainer.canvas.left'),
    t('trainer.canvas.thrYaw'),
    lastFrame.yaw,
    lastFrame.throttle * 2 - 1,
    lastFrame.throttle,
  );
  drawStickBox(
    ctx,
    rightCx,
    boxCy,
    size,
    t('trainer.canvas.right'),
    t('trainer.canvas.pitchRoll'),
    lastFrame.roll,
    lastFrame.pitch,
    Math.max(Math.abs(lastFrame.roll), Math.abs(lastFrame.pitch)),
  );
  ctx.textAlign = 'left';
}

// ---------- lifecycle ----------
let resizeObserver: ResizeObserver | null = null;
let motionQuery: MediaQueryList | null = null;

function onMotionChange(event: MediaQueryListEvent): void {
  reducedMotion.value = event.matches;
  if (event.matches) trail.length = 0;
}

onMounted(() => {
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion.value = motionQuery.matches;
  motionQuery.addEventListener('change', onMotionChange);
  resizeObserver = new ResizeObserver(() => {
    if (resizeRaf !== 0) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      resizeCanvas();
      draw();
    });
  });
  if (wrapRef.value !== null) resizeObserver.observe(wrapRef.value);
  resizeCanvas();
  draw();
});

watch(locale, () => {
  draw();
});

onBeforeUnmount(() => {
  stopLoop();
  if (resizeRaf !== 0) cancelAnimationFrame(resizeRaf);
  resizeRaf = 0;
  resizeObserver?.disconnect();
  resizeObserver = null;
  motionQuery?.removeEventListener('change', onMotionChange);
  if (hidCapture !== null) {
    void hidCapture.close();
    hidCapture = null;
  }
});
</script>

<template>
  <section class="panel trainer-panel" aria-labelledby="trainer-title">
    <div class="panel-head">
      <h2 id="trainer-title">{{ t('panel.trainer') }}</h2>
      <span class="chip">{{ t('trainer.badge') }}</span>
    </div>

    <p class="empty">{{ t('trainer.intro') }}</p>

    <div class="trainer-layout">
      <div class="trainer-rail">
        <div class="trainer-controls">
          <label class="field">
            <span>{{ t('trainer.exercise') }}</span>
            <select v-model="selection" :disabled="status === 'running' || status === 'paused'">
              <option v-for="exercise in TRAINER_EXERCISES" :key="exercise.id" :value="exercise.id">
                {{
                  t('trainer.exerciseOption', {
                    title: exerciseTitle(exercise),
                    seconds: exercise.durationS,
                  })
                }}
              </option>
              <option value="full-session">{{ t('trainer.fullSessionOption') }}</option>
            </select>
          </label>
          <label class="field">
            <span>{{ t('trainer.inputSource') }}</span>
            <select
              v-model="inputSource"
              :disabled="status === 'running' || status === 'paused'"
              :aria-label="t('trainer.inputAria')"
            >
              <option value="demo">{{ t('trainer.sourceDemo') }}</option>
              <option value="gamepad">{{ t('trainer.sourceGamepad') }}</option>
              <option value="webhid">{{ t('trainer.sourceWebhid') }}</option>
            </select>
          </label>
          <button
            v-if="inputSource === 'webhid' && !hidConnected"
            type="button"
            class="btn btn-quiet"
            :disabled="!webHidSupported"
            @click="connectHid"
          >
            {{ t('trainer.connectHid') }}
          </button>
        </div>

        <p v-if="inputSource === 'demo'" class="alert alert-caution trainer-note" role="status">
          {{ t('trainer.demoWarning') }}
        </p>
        <p v-if="inputSource === 'webhid'" class="alert alert-caution trainer-note" role="status">
          {{ t('trainer.webhidWarning') }}
          <template v-if="hidStatus !== null">
            {{ t('trainer.webhidStatus', { status: hidStatus }) }}
          </template>
        </p>
        <p v-if="!webHidSupported && inputSource === 'webhid'" class="empty">
          {{ t('trainer.webhidUnavailable') }}
        </p>
        <p v-if="hidError !== null" class="alert alert-error" role="alert">{{ hidError }}</p>

        <div class="row trainer-actions">
          <button
            type="button"
            class="btn trainer-start"
            :disabled="runButtonsDisabled"
            @click="start(selection)"
          >
            {{ t('trainer.start') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="runButtonsDisabled"
            @click="start('full-session')"
          >
            {{ t('trainer.fullSession') }}
          </button>
          <button v-if="status === 'running'" type="button" class="btn btn-quiet" @click="pause">
            {{ t('trainer.pause') }}
          </button>
          <button v-if="status === 'paused'" type="button" class="btn btn-quiet" @click="resume">
            {{ t('trainer.resume') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="status !== 'running' && status !== 'paused'"
            @click="skip"
          >
            {{ t('trainer.skip') }}
          </button>
          <button
            type="button"
            class="btn btn-quiet"
            :disabled="status !== 'running' && status !== 'paused'"
            @click="stop"
          >
            {{ t('trainer.stop') }}
          </button>
          <button type="button" class="btn btn-quiet" @click="reset">{{ t('trainer.reset') }}</button>
          <button type="button" class="btn btn-quiet" :disabled="!canApply" @click="applyCapture">
            {{ t('trainer.apply') }}
          </button>
        </div>

        <p v-if="appliedNote !== null" class="empty" role="status">{{ appliedNote }}</p>
      </div>

      <div class="trainer-main">
        <div ref="wrapRef" class="trainer-canvas-wrap">
          <canvas
            ref="canvasRef"
            class="trainer-canvas"
            tabindex="0"
            role="img"
            :aria-label="canvasLabel"
            @pointermove="onPointer"
            @pointerdown="onPointer"
            @keydown="onKeyDown"
          ></canvas>
        </div>

        <p class="trainer-readout" aria-live="polite">{{ readout }}</p>
        <p class="chart-caption trainer-zones">{{ t('trainer.canvas.zones') }}</p>

        <div class="row trainer-badges">
          <span class="chip">{{ t('trainer.poll', { rate: formatHz(pollRate) }) }}</span>
          <span class="chip">{{ t('trainer.update', { rate: formatHz(updateRate) }) }}</span>
          <span v-if="rateWarning !== null" class="chip chip-caution">
            {{ t('trainer.lowRateChip') }}
          </span>
          <span v-else-if="updateRate !== null" class="chip chip-ok">{{ t('trainer.rateOk') }}</span>
        </div>
        <p v-if="rateWarning !== null" class="alert alert-caution" role="status">{{ rateWarning }}</p>

        <p class="chart-caption">
          {{
            t('trainer.recordedSource', {
              source: inputSource === 'demo' ? t('trainer.demoSource') : inputSource,
            })
          }}
        </p>
        <details class="ui-disclosure">
          <summary>{{ t('common.technicalDetails') }}</summary>
          <div class="ui-disclosure-body">
            <p>{{ t('technical.v5') }}</p>
          </div>
        </details>
      </div>
    </div>
  </section>
</template>
