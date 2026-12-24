/**
 * Session store: the single composition-root state for both modes
 * (docs/01 section 6). Everything heavy runs in workers; this store only
 * owns state transitions, gate results, and the assembled plan.
 *
 * Typed-array holders use `shallowRef` so Pinia never proxies megabytes of
 * sample data. Stream arrays are transferred to the DSP worker on the first
 * analysis run; the bounded timeline view is built before the transfer.
 */
import {
  gateCliSnapshot,
  parseCliSnapshot,
  type BlackboxFrameBatch,
  type BlackboxLogHeader,
  type BlackboxParseDiagnostic,
  type BlackboxSessionSummary,
  type ParseSummary,
  type RawCliSnapshot,
  type VersionGateResult,
} from '@pilottune/bb-parser';
import type {
  DspReport,
  MechanicalHealthReport,
  MetricQuality,
  MotorPolesAudit,
  ParseEvidence,
  PowerCliValues,
  PowerReport,
} from '@pilottune/dsp-engine';
import {
  createGamepadCapture,
  createWebHidStickCapture,
  computePilotMetrics,
  computeDeflectionHistogram,
  isWebHidSupported,
  stickCaptureRecordFromStream,
  stickRateWarning,
  validateStickCaptureRecord,
  LOW_STICK_RATE_HZ,
  MIN_STICK_FIRST_CAPTURE_S,
  WebHidError,
  type DeflectionHistogram,
  type HidLike,
  type PilotMetrics,
  type QuadStickFrame,
  type RawStickStream,
  type StickCaptureRates,
  type StickCaptureSession,
  type WebHidStatus,
  type WebHidStickCapture,
} from '@pilottune/stick-capture';
import {
  buildChangePlan,
  buildHardwareAudit,
  buildStickFirstAudit,
  findCliSetting,
  matchSameSession,
  parseCliSettings,
  stickFirstHealthReport,
  stickFirstSameSession,
  toNumericSetting,
  validateProjectJson,
  type ChangePlan,
  type CraftProfile,
  type FlightSegment,
  type FlightSymptomQuestionnaire,
  type HardwareAudit,
  type ManeuverKind,
  type PlanBlocker,
  type PilotTuneProjectV1,
  type ProjectImportResult,
  type RawCliBackup as RulesBackup,
  type SameSessionCheck,
  type Sha256Hex,
  type StickCaptureRecord,
  type StickFirstAudit,
  type SessionRecordV1,
  type TuneMode,
} from '@pilottune/tuner-rules';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import type { CameraAnglePayload, DspRunRequest, DspWorkerResponse } from '../lib/dsp-protocol.js';
import {
  buildSessionStreams,
  buildStickDeflection,
  buildTimeline,
  collectStreamBuffers,
  type LogStreams,
  type TimelineData,
} from '../lib/streams.js';
import {
  assembleSessionRecord,
  buildProjectExport,
  digestFileSha256Hex,
  type ProjectExport,
} from '../lib/session-record.js';
import { parseLogFile } from '../lib/parse-log.js';

export const MANEUVER_KINDS: readonly ManeuverKind[] = [
  'hover',
  'slow-throttle-sweeps',
  'snap-rolls',
  'snap-flips',
  'yaw-spins',
  'punch-outs',
  'split-s',
  'land',
];

export type ParseState = 'idle' | 'parsing' | 'done' | 'error' | 'aborted';

export interface BackupRejection {
  readonly gate: VersionGateResult;
}

const missingMotorPoles: MotorPolesAudit = {
  motorPoles: null,
  expectedMotorPoles: null,
  motorPolesStatus: 'missing',
};

function parseEvidenceOf(summary: ParseSummary | null): ParseEvidence {
  if (summary === null) return { totalFrames: 0, malformedFrames: 0, otherIssueCount: 0 };
  let malformed = 0;
  let other = 0;
  for (const issue of summary.issues) {
    if (issue.code === 'MALFORMED_FRAME') malformed++;
    else other++;
  }
  return { totalFrames: summary.totalFrames, malformedFrames: malformed, otherIssueCount: other };
}

/** Gamepad axes to QuadStickFrame; standard mapping, clamped by the capture. */
function readGamepadFrame(): QuadStickFrame | null {
  if (typeof navigator === 'undefined' || navigator.getGamepads === undefined) return null;
  const pads = navigator.getGamepads();
  for (const pad of pads) {
    if (pad === null) continue;
    const a = pad.axes;
    if (a.length < 4) continue;
    return {
      roll: a[0] ?? 0,
      pitch: -(a[1] ?? 0),
      yaw: a[2] ?? 0,
      throttle: ((a[3] ?? -1) + 1) / 2,
    };
  }
  return null;
}

export const useSessionStore = defineStore('session', () => {
  // ---------- mode / profile ----------
  const mode = ref<TuneMode>('full-loop');
  const profile = ref<CraftProfile>('unknown');

  // ---------- diff all backup ----------
  const backupBusy = ref(false);
  const backupSnapshot = shallowRef<RawCliSnapshot | null>(null);
  const backup = shallowRef<RulesBackup | null>(null);
  const backupRejection = shallowRef<BackupRejection | null>(null);

  // ---------- log ----------
  const logInfo = shallowRef<{ fileName: string; byteLength: number; sha256: Sha256Hex } | null>(null);
  const parseState = ref<ParseState>('idle');
  const parseFrames = ref(0);
  const parseError = shallowRef<BlackboxParseDiagnostic | null>(null);
  const logRetentionLimited = ref(false);
  const selectedSessionIndex = ref(0);
  const logHeaders = shallowRef<ReadonlyMap<number, BlackboxLogHeader>>(new Map());
  const logHeader = computed<BlackboxLogHeader | null>({
    get: () => {
      const direct = logHeaders.value.get(selectedSessionIndex.value);
      if (direct !== undefined) return direct;
      const firstIndex = logSessions.value[0]?.index ?? 0;
      return logHeaders.value.get(firstIndex) ?? null;
    },
    set: (next) => {
      const nextHeaders = new Map(logHeaders.value);
      if (next === null) nextHeaders.delete(selectedSessionIndex.value);
      else nextHeaders.set(selectedSessionIndex.value, next);
      logHeaders.value = nextHeaders;
    },
  });
  const logSummary = shallowRef<ParseSummary | null>(null);
  const logBatches = shallowRef<readonly BlackboxFrameBatch[]>([]);
  const logSessions = shallowRef<readonly BlackboxSessionSummary[]>([]);
  const streams = shallowRef<LogStreams | null>(null);
  const timeline = shallowRef<TimelineData | null>(null);
  /** Bounded Roll/Pitch/Yaw deflection summary for the MDI heatmap. */
  const stickDeflection = shallowRef<DeflectionHistogram | null>(null);
  const selectedSession = computed<BlackboxSessionSummary | null>(() => {
    return logSessions.value.find((session) => session.index === selectedSessionIndex.value) ?? null;
  });
  let parseAbort: AbortController | null = null;
  let parseGeneration = 0;

  // ---------- analysis ----------
  const analysisBusy = ref(false);
  const analysisDone = ref(false);
  const analysisError = ref<string | null>(null);
  const dspReports = shallowRef<readonly DspReport[]>([]);
  const health = shallowRef<MechanicalHealthReport | null>(null);
  const metrics = shallowRef<PilotMetrics | null>(null);
  const hints = shallowRef<readonly FlightSegment[]>([]);
  const hintsQuality = shallowRef<MetricQuality>({ status: 'ok', reasons: [] });
  const powerReport = shallowRef<PowerReport | null>(null);
  const cameraAngleInput = ref('');
  let dspWorker: Worker | null = null;
  let streamsInWorker = false;
  let pendingPlanRebuild = false;

  // A camera-angle override must recompute DSP/metrics with the new angle;
  // without this watch the panel keeps the stale report.
  watch(cameraAngleInput, () => {
    if (streamsInWorker) runAnalysis();
  });

  // Profile changes MOTOR_POLES expectations in the hardware audit, which
  // feeds the Mechanical Health Check inside the DSP worker.
  watch(profile, () => {
    if (streamsInWorker) runAnalysis();
  });

  // Switching workflow must never leave a capture rAF/WebHID stream alive.
  watch(mode, () => {
    stopCapture();
  });

  // ---------- segments ----------
  const segments = shallowRef<readonly FlightSegment[]>([]);
  let segmentSeq = 0;

  // ---------- stick-first ----------
  const stickAudit = shallowRef<StickFirstAudit | null>(null);
  const capturing = ref(false);
  const captureSamples = ref(0);
  const captureElapsedS = ref(0);
  const captureInsufficient = ref(false);
  const captureError = ref<string | null>(null);
  const captureRecord = shallowRef<StickCaptureRecord | null>(null);
  const stickStream = shallowRef<RawStickStream | null>(null);
  const stickMetrics = shallowRef<PilotMetrics | null>(null);
  const questionnaire = shallowRef<FlightSymptomQuestionnaire | null>(null);
  const captureSource = ref<'gamepad' | 'webhid'>('gamepad');
  const captureRates = shallowRef<StickCaptureRates | null>(null);
  const captureStatus = ref<WebHidStatus | null>(null);
  const captureWarning = computed(() =>
    captureRates.value === null ? null : stickRateWarning(captureRates.value),
  );
  const webHidSupported = computed(
    () =>
      typeof navigator !== 'undefined' &&
      isWebHidSupported(navigator as Navigator & { hid?: unknown }),
  );
  let captureSession: StickCaptureSession | null = null;
  let hidCapture: WebHidStickCapture | null = null;
  let captureOpening = false;
  let captureStart = 0;
  let captureRaf = 0;
  let captureGeneration = 0;

  // ---------- demos ----------
  const demoBusy = ref<'race' | 'whoop' | null>(null);
  const demoError = ref<string | null>(null);
  const demoNotice = ref<string | null>(null);
  let demoAutoPlan = false;

  // ---------- plan / project ----------
  const plan = shallowRef<ChangePlan | null>(null);
  const planEvidenceRevision = ref<string | null>(null);
  const planBlockers = shallowRef<readonly PlanBlocker[] | null>(null);
  const importError = ref<string | null>(null);
  const importedProject = shallowRef<PilotTuneProjectV1 | null>(null);

  // ---------- computed gates ----------
  const sameSession = computed<SameSessionCheck | null>(() => {
    if (backup.value === null) return null;
    if (mode.value === 'stick-first') return stickFirstSameSession(backup.value);
    if (logHeader.value === null) return matchSameSession(backup.value, null);
    return matchSameSession(backup.value, {
      identity: logHeader.value.identity,
      family: logHeader.value.version.family,
    });
  });

  const hardwareAudit = computed<HardwareAudit | null>(() => {
    if (backup.value === null) return null;
    return buildHardwareAudit(backup.value, profile.value);
  });

  const motorPolesAudit = computed<MotorPolesAudit>(() => {
    const audit = hardwareAudit.value;
    if (audit === null) return missingMotorPoles;
    return {
      motorPoles: audit.motorPoles === null ? null : audit.motorPoles.value,
      expectedMotorPoles: audit.expectedMotorPoles,
      motorPolesStatus: audit.motorPolesStatus,
    };
  });

  /** CLI values for the power audit; absent keys stay null (0 stays 0). */
  const powerCli = computed<PowerCliValues>(() => {
    const empty: PowerCliValues = {
      vbatSagCompensation: null,
      tpaMode: null,
      tpaRate: null,
      tpaBreakpoint: null,
      thrustLinear: null,
      forceBatteryCellCount: null,
    };
    if (backup.value === null) return empty;
    const settings = parseCliSettings(backup.value);
    const numeric = (key: string): number | null =>
      toNumericSetting(findCliSetting(settings, key))?.value ?? null;
    const tpaMode = findCliSetting(settings, 'tpa_mode');
    return {
      vbatSagCompensation: numeric('vbat_sag_compensation'),
      tpaMode: tpaMode === null ? null : tpaMode.rawValue,
      tpaRate: numeric('tpa_rate'),
      tpaBreakpoint: numeric('tpa_breakpoint'),
      thrustLinear: numeric('thrust_linear'),
      forceBatteryCellCount: numeric('force_battery_cell_count'),
    };
  });

  const cameraAngleFromBackup = computed<number | null>(() => {
    if (backup.value === null) return null;
    const setting = findCliSetting(parseCliSettings(backup.value), 'camera_angle');
    return toNumericSetting(setting)?.value ?? null;
  });

  const resolvedCameraAngle = computed<CameraAnglePayload | null>(() => {
    const fromBackup = cameraAngleFromBackup.value;
    if (fromBackup !== null && fromBackup >= 0 && fromBackup <= 90) {
      return { deg: fromBackup, source: 'cli-backup' };
    }
    const user = Number(cameraAngleInput.value);
    if (cameraAngleInput.value !== '' && Number.isFinite(user) && user >= 0 && user <= 90) {
      return { deg: user, source: 'user' };
    }
    return null;
  });

  const confirmedSegments = computed(() =>
    segments.value.filter((segment) => segment.confirmedByPilot),
  );

  /** Honest gate for the plan section, shown verbatim in the UI. */
  const planGate = computed<{
    ok: boolean;
    reason: string | null;
  }>(() => {
    if (backupRejection.value !== null) {
      return {
        ok: false,
        reason: `Firmware version rejected: ${backupRejection.value.gate.ok === false ? backupRejection.value.gate.rawVersion ?? 'missing' : ''}`,
      };
    }
    if (backup.value === null) return { ok: false, reason: 'No gated diff all backup loaded.' };
    if (mode.value === 'full-loop') {
      const status = sameSession.value?.status ?? null;
      if (logHeader.value === null) return { ok: false, reason: 'No Blackbox log parsed yet.' };
      if (status !== 'verified') {
        return { ok: false, reason: `Same-session gate status: ${status ?? 'missing'}.` };
      }
      return { ok: true, reason: null };
    }
    if (stickAudit.value === null) return { ok: false, reason: 'No Stick-First audit yet.' };
    if (captureRecord.value === null) return { ok: false, reason: 'No stick capture recorded.' };
    if (captureInsufficient.value) {
      return {
        ok: false,
        reason: `Capture is shorter than ${MIN_STICK_FIRST_CAPTURE_S.toFixed(1)} s; metrics are insufficient.`,
      };
    }
    if (questionnaire.value === null) {
      return { ok: false, reason: 'Flight symptom questionnaire is not saved.' };
    }
    return { ok: true, reason: null };
  });

  /** Evidence snapshot a plan was built from; any change makes that plan stale. */
  const evidenceRevision = computed(() =>
    JSON.stringify({
      mode: mode.value,
      profile: profile.value,
      backupSha256: backup.value?.sha256 ?? null,
      backupVersion: backup.value?.version.raw ?? null,
      segments: segments.value,
      questionnaire: questionnaire.value,
      capture: captureRecord.value,
      captureInsufficient: captureInsufficient.value,
      health: health.value,
      cameraAngle: resolvedCameraAngle.value,
    }),
  );

  const activePlan = computed<ChangePlan | null>(() => {
    const candidate = plan.value;
    if (candidate === null) return null;
    if (candidate.mode !== mode.value || candidate.profile !== profile.value) return null;
    if (!planGate.value.ok) return null;
    if (
      planEvidenceRevision.value === null ||
      planEvidenceRevision.value !== evidenceRevision.value
    ) {
      return null;
    }
    return candidate;
  });

  const stalePlanBlocked = computed(() => plan.value !== null && activePlan.value === null);

  // ---------- actions ----------
  function setMode(next: TuneMode): void {
    mode.value = next;
  }

  function setProfile(next: CraftProfile): void {
    profile.value = next;
  }

  async function loadBackupText(text: string): Promise<void> {
    backupBusy.value = true;
    try {
      const snapshot = await parseCliSnapshot(text);
      backupSnapshot.value = snapshot;
      const gated = gateCliSnapshot(snapshot);
      if (gated.ok) {
        backup.value = gated.backup as unknown as RulesBackup;
        backupRejection.value = null;
        stickAudit.value = buildStickFirstAudit(gated.backup as unknown as RulesBackup);
      } else {
        backup.value = null;
        stickAudit.value = null;
        backupRejection.value = { gate: gated.gate };
      }
      plan.value = null;
      planEvidenceRevision.value = null;
      planBlockers.value = null;
    } finally {
      backupBusy.value = false;
    }
  }

  async function loadLogFile(file: File): Promise<void> {
    if (!/\.(bbl|bfl)$/i.test(file.name)) {
      parseError.value = {
        code: 'MALFORMED_HEADER',
        message: 'Unsupported file type; expected .bbl or .bfl',
        rawVersion: null,
      };
      parseState.value = 'error';
      return;
    }
    // A newer load owns the state: abort the old parse and ignore its late
    // events through the generation token.
    parseAbort?.abort();
    const controller = new AbortController();
    parseAbort = controller;
    const generation = ++parseGeneration;
    parseState.value = 'parsing';
    parseFrames.value = 0;
    parseError.value = null;
    logRetentionLimited.value = false;
    analysisError.value = null;
    logHeaders.value = new Map();
    logSummary.value = null;
    logBatches.value = [];
    logSessions.value = [];
    selectedSessionIndex.value = 0;
    streams.value = null;
    timeline.value = null;
    stickDeflection.value = null;
    hintsQuality.value = { status: 'ok', reasons: [] };
    segments.value = [];
    hints.value = [];
    powerReport.value = null;
    dspReports.value = [];
    health.value = null;
    metrics.value = null;
    analysisDone.value = false;
    pendingPlanRebuild = false;
    plan.value = null;
    planEvidenceRevision.value = null;
    planBlockers.value = null;
    resetDspWorker();
    const sha = await digestFileSha256Hex(file);
    if (generation !== parseGeneration) return;
    logInfo.value = { fileName: file.name, byteLength: file.size, sha256: sha };
    try {
      const result = await parseLogFile(
        file,
        () =>
          new Worker(new URL('../workers/parser.worker.ts', import.meta.url), {
            type: 'module',
          }),
        {
          signal: controller.signal,
          onFramesSeen: (frames) => {
            if (generation === parseGeneration) parseFrames.value = frames;
          },
        },
      );
      if (generation !== parseGeneration) return;
      if (result.cancelled) {
        parseState.value = 'aborted';
        return;
      }
      if (result.error !== null) {
        parseError.value = result.error;
        parseState.value = 'error';
        return;
      }
      const headerMap = new Map<number, BlackboxLogHeader>(result.headers);
      if (headerMap.size === 0 && result.header !== null) {
        headerMap.set(result.summary?.sessions[0]?.index ?? 0, result.header);
      }
      logHeaders.value = headerMap;
      logSummary.value = result.summary;
      logBatches.value = result.batches;
      logSessions.value = result.summary?.sessions ?? [];
      selectedSessionIndex.value = logSessions.value[0]?.index ?? 0;
      logRetentionLimited.value = result.batchesTruncated;
      const selectedHeader = logHeader.value;
      if (selectedHeader !== null && !result.batchesTruncated) {
        const built = buildSessionStreams(
          result.batches,
          selectedHeader,
          selectedSession.value,
        );
        streams.value = built;
        stickDeflection.value = buildStickDeflection(built);
        timeline.value = buildTimeline(built);
      }
      parseState.value = 'done';
    } catch (error) {
      if (generation !== parseGeneration) return;
      parseError.value = {
        code: 'TRUNCATED_STREAM',
        message: `parse failed: ${String(error)}`,
        rawVersion: null,
      };
      parseState.value = 'error';
    }
  }

  function abortParse(): void {
    parseAbort?.abort();
  }

  // ---------- DSP worker ----------
  function ensureDspWorker(): Worker {
    if (dspWorker !== null) return dspWorker;
    const worker = new Worker(new URL('../workers/dsp.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<DspWorkerResponse>) => {
      const message = event.data;
      if (message.type === 'error') {
        handleDspFailure(message.message);
        return;
      }
      if (message.type !== 'result') return;
      analysisError.value = null;
      dspReports.value = message.reports;
      health.value = message.health;
      metrics.value = message.metrics;
      hints.value = message.hints;
      hintsQuality.value = message.hintsQuality;
      powerReport.value = message.power;
      analysisBusy.value = false;
      analysisDone.value = true;
      if (demoAutoPlan) {
        demoAutoPlan = false;
        buildPlanNow();
      } else if (pendingPlanRebuild) {
        pendingPlanRebuild = false;
        buildPlanNow();
      }
    };
    // A crashed/malformed worker must not leave the UI stuck in "computing".
    worker.onmessageerror = () => {
      handleDspFailure('DSP worker response could not be deserialized');
    };
    worker.onerror = (event) => {
      event.preventDefault();
      handleDspFailure(event.message || 'DSP worker crashed');
    };
    dspWorker = worker;
    return worker;
  }

  function handleDspFailure(message: string): void {
    analysisBusy.value = false;
    analysisDone.value = false;
    analysisError.value = message;
    pendingPlanRebuild = false;
    demoAutoPlan = false;
    if (dspWorker !== null) {
      dspWorker.terminate();
      dspWorker = null;
    }
    streamsInWorker = false;
    // Transferred stream buffers belonged to the dead worker.
    streams.value = null;
    stickDeflection.value = null;
    timeline.value = null;
  }

  /** Drop the DSP worker so a new flight can never inherit old results. */
  function resetDspWorker(): void {
    if (dspWorker !== null) {
      dspWorker.terminate();
      dspWorker = null;
    }
    streamsInWorker = false;
    // A terminated worker never posts a result, so clear the pending UI state
    // here or the Run button stays disabled forever.
    analysisBusy.value = false;
    pendingPlanRebuild = false;
  }

  /**
   * Switch the visible flight inside a multi-session `.bbl`. Rebuilds streams
   * from retained batches (no re-parse), clears every derived result, and
   * re-runs the analysis when one had already run.
   */
  function selectSession(index: number): void {
    if (index === selectedSessionIndex.value) return;
    if (!logSessions.value.some((session) => session.index === index)) return;
    const wasAnalyzed = analysisDone.value;
    const hadPlan = plan.value !== null;
    selectedSessionIndex.value = index;
    segments.value = [];
    hints.value = [];
    powerReport.value = null;
    dspReports.value = [];
    health.value = null;
    metrics.value = null;
    analysisDone.value = false;
    analysisError.value = null;
    plan.value = null;
    planEvidenceRevision.value = null;
    planBlockers.value = null;
    resetDspWorker();
    pendingPlanRebuild = wasAnalyzed && hadPlan;
    const header = logHeader.value;
    const rebuilt =
      header === null || logRetentionLimited.value
        ? null
        : buildSessionStreams(logBatches.value, header, selectedSession.value);
    streams.value = rebuilt;
    stickDeflection.value = rebuilt === null ? null : buildStickDeflection(rebuilt);
    timeline.value = rebuilt === null ? null : buildTimeline(rebuilt);
    if (wasAnalyzed && rebuilt !== null) runAnalysis();
  }

  function runAnalysis(): void {
    const current = streams.value;
    if (current === null || parseState.value !== 'done') return;
    const worker = ensureDspWorker();
    analysisError.value = null;
    analysisBusy.value = true;
    if (!streamsInWorker) {
      const request: DspRunRequest = {
        type: 'run',
        gyro: current.gyro,
        setpoint: current.setpoint,
        throttle: current.throttle,
        vbat: current.vbat,
        current: current.current,
        powerCli: powerCli.value,
        motors: current.motors,
        rc: current.rc,
        segments: segments.value,
        motorPoles: motorPolesAudit.value,
        parse: parseEvidenceOf(logSummary.value),
        cameraAngle: resolvedCameraAngle.value,
      };
      worker.postMessage(request, collectStreamBuffers(current));
      streamsInWorker = true;
      return;
    }
    worker.postMessage({
      type: 'recompute',
      segments: segments.value,
      cameraAngle: resolvedCameraAngle.value,
      motorPoles: motorPolesAudit.value,
      powerCli: powerCli.value,
    });
  }

  function requestRecompute(): void {
    if (!streamsInWorker) return;
    runAnalysis();
  }

  // ---------- segments ----------
  function addSegment(kind: ManeuverKind, startS: number, endS: number): void {
    if (!(Number.isFinite(startS) && Number.isFinite(endS) && endS > startS)) return;
    segmentSeq++;
    segments.value = [
      ...segments.value,
      {
        id: `manual-${segmentSeq}`,
        kind,
        startS,
        endS,
        suggestedByHeuristic: false,
        confirmedByPilot: true,
        heuristicConfidence: null,
      },
    ];
    requestRecompute();
  }

  function confirmSegment(id: string): void {
    segments.value = segments.value.map((segment) =>
      segment.id === id ? { ...segment, confirmedByPilot: true } : segment,
    );
    hints.value = hints.value.filter((hint) => hint.id !== id);
    requestRecompute();
  }

  function editSegment(
    id: string,
    change: Partial<Pick<FlightSegment, 'kind' | 'startS' | 'endS'>>,
  ): void {
    segments.value = segments.value.map((segment) => {
      if (segment.id !== id) return segment;
      const startS = change.startS ?? segment.startS;
      const endS = change.endS ?? segment.endS;
      if (!(Number.isFinite(startS) && Number.isFinite(endS) && endS > startS)) {
        return segment;
      }
      // Editing a suggestion makes it a manual label (docs/03 section 6).
      return {
        ...segment,
        kind: change.kind ?? segment.kind,
        startS,
        endS,
        suggestedByHeuristic: false,
        heuristicConfidence: null,
        confirmedByPilot: true,
      };
    });
    hints.value = hints.value.filter((hint) => hint.id !== id);
    requestRecompute();
  }

  function removeSegment(id: string): void {
    segments.value = segments.value.filter((segment) => segment.id !== id);
    requestRecompute();
  }

  function acceptHint(id: string): void {
    const hint = hints.value.find((candidate) => candidate.id === id);
    if (hint === undefined) return;
    // Accepting keeps suggestedByHeuristic true and marks it confirmed.
    segments.value = [...segments.value, { ...hint, confirmedByPilot: true }];
    hints.value = hints.value.filter((candidate) => candidate.id !== id);
    requestRecompute();
  }

  /** Editing a suggestion turns it into a manual label (docs/03 section 6). */
  function editHintAsManual(id: string): void {
    const hint = hints.value.find((candidate) => candidate.id === id);
    if (hint === undefined) return;
    segmentSeq++;
    segments.value = [
      ...segments.value,
      {
        id: `manual-${segmentSeq}`,
        kind: hint.kind,
        startS: hint.startS,
        endS: hint.endS,
        suggestedByHeuristic: false,
        confirmedByPilot: true,
        heuristicConfidence: null,
      },
    ];
    hints.value = hints.value.filter((candidate) => candidate.id !== id);
    requestRecompute();
  }

  function rejectHint(id: string): void {
    hints.value = hints.value.filter((candidate) => candidate.id !== id);
  }

  // ---------- stick capture ----------
  async function startCapture(source: 'gamepad' | 'webhid' = captureSource.value): Promise<void> {
    if (capturing.value || captureOpening) return;
    const generation = ++captureGeneration;
    captureOpening = true;
    captureSource.value = source;
    captureError.value = null;
    captureRates.value = null;
    captureStatus.value = null;
    if (source === 'webhid') {
      const hid =
        typeof navigator === 'undefined'
          ? null
          : ((navigator as Navigator & { hid?: HidLike }).hid ?? null);
      const adapter = createWebHidStickCapture({
        hid,
        onStatus: (status) => {
          captureStatus.value = status;
        },
      });
      try {
        await adapter.open();
      } catch (error) {
        captureError.value =
          error instanceof WebHidError ? `${error.code}: ${error.message}` : String(error);
        if (generation === captureGeneration) captureOpening = false;
        return;
      }
      if (generation !== captureGeneration) {
        // Unmounted / mode changed while the browser picker was open.
        void adapter.close();
        return;
      }
      hidCapture = adapter;
    }
    captureSession = createGamepadCapture({
      poll: source === 'webhid' ? () => hidCapture?.poll() ?? null : readGamepadFrame,
      clock: () => performance.now() / 1000,
      source,
    });
    captureSamples.value = 0;
    captureElapsedS.value = 0;
    captureInsufficient.value = false;
    capturing.value = true;
    captureStart = performance.now();
    const tick = (): void => {
      if (captureSession === null || generation !== captureGeneration) return;
      captureSession.tick();
      captureSamples.value = captureSession.recordedCount;
      captureRates.value = captureSession.rates;
      captureElapsedS.value = (performance.now() - captureStart) / 1000;
      captureRaf = requestAnimationFrame(tick);
    };
    captureRaf = requestAnimationFrame(tick);
    captureOpening = false;
  }

  function stopCapture(): void {
    // Always cancel the rAF loop and release WebHID, including during
    // unmount/mode-switch races while the device picker is still pending.
    captureGeneration++;
    if (captureRaf !== 0) {
      cancelAnimationFrame(captureRaf);
      captureRaf = 0;
    }
    captureOpening = false;
    const session = captureSession;
    const hadHid = hidCapture !== null;
    const wasCapturing = capturing.value;
    capturing.value = false;
    captureSession = null;
    if (hidCapture !== null) {
      void hidCapture.close();
      hidCapture = null;
    }
    if (!wasCapturing && session === null && !hadHid) return;
    const deviceLabel =
      captureSource.value === 'webhid' ? 'WebHID device' : 'Gamepad API device';
    if (session === null) return;
    const rates = session.rates;
    captureRates.value = rates;
    const stream = session.finish();
    stickStream.value = stream;
    stickDeflection.value = computeDeflectionHistogram({
      timeS: stream.timeS,
      roll: stream.roll,
      pitch: stream.pitch,
      yaw: stream.yaw,
    });
    const durationS =
      stream.timeS.length > 1
        ? stream.timeS[stream.timeS.length - 1]! - stream.timeS[0]!
        : 0;
    captureInsufficient.value = durationS < MIN_STICK_FIRST_CAPTURE_S;
    captureRecord.value = stickCaptureRecordFromStream(stream, {
      id: `capture-${Date.now()}`,
      capturedAt: new Date().toISOString(),
      deviceLabel,
    });
  }

  async function importCaptureFile(file: File): Promise<void> {
    captureError.value = null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      captureError.value = 'Capture file is not valid JSON.';
      return;
    }
    const validation = validateStickCaptureRecord(parsed);
    if (!validation.ok) {
      captureError.value = `${validation.code}: ${validation.message}`;
      return;
    }
    stickStream.value = validation.stream;
    stickDeflection.value = computeDeflectionHistogram({
      timeS: validation.stream.timeS,
      roll: validation.stream.roll,
      pitch: validation.stream.pitch,
      yaw: validation.stream.yaw,
    });
    const record = parsed as StickCaptureRecord;
    captureRecord.value = record;
    captureInsufficient.value = record.durationS < MIN_STICK_FIRST_CAPTURE_S;
    const updateRate = record.timebase.effectiveRxRateHz;
    captureRates.value = {
      pollCount: record.sampleCount,
      axisUpdateCount: record.sampleCount,
      pollRateHz: record.timebase.sampleRateHz,
      axisUpdateRateHz: updateRate,
      lowRate: updateRate === null || updateRate < LOW_STICK_RATE_HZ,
    };
  }

  function computeStickFirstMetrics(): void {
    const stream = stickStream.value;
    if (stream === null) {
      stickMetrics.value = null;
      return;
    }
    stickMetrics.value = computePilotMetrics({ mode: 'stick-first', stream });
  }

  /**
   * Feed a trainer capture into the live session: the same RawStickStream
   * path as a radio capture, so PilotMetrics and the MDI heatmap update at
   * once. Demo input is labelled as such; it never pretends to be a radio.
   */
  function applyTrainerCapture(
    stream: RawStickStream,
    options: { readonly demo: boolean; readonly rates: StickCaptureRates },
  ): void {
    stickStream.value = stream;
    stickDeflection.value = computeDeflectionHistogram({
      timeS: stream.timeS,
      roll: stream.roll,
      pitch: stream.pitch,
      yaw: stream.yaw,
    });
    const durationS =
      stream.timeS.length > 1
        ? stream.timeS[stream.timeS.length - 1]! - stream.timeS[0]!
        : 0;
    captureInsufficient.value = durationS < MIN_STICK_FIRST_CAPTURE_S;
    captureSource.value = stream.source;
    captureRates.value = options.rates;
    captureRecord.value = stickCaptureRecordFromStream(stream, {
      id: `trainer-${Date.now()}`,
      capturedAt: new Date().toISOString(),
      deviceLabel: options.demo
        ? 'Demo input (pointer/keys) - not a radio'
        : 'Stick trainer capture',
    });
    computeStickFirstMetrics();
  }

  function setQuestionnaire(next: FlightSymptomQuestionnaire): void {
    questionnaire.value = next;
  }

  // ---------- one-click demos ----------
  /**
   * Full Loop demo: loads the paired 2026.12 backup + compact binary log,
   * applies scripted demo labels (not heuristics), runs the worker analysis,
   * and builds the plan when the worker result arrives.
   */
  async function loadRaceDemo(): Promise<void> {
    if (demoBusy.value !== null) return;
    demoBusy.value = 'race';
    demoError.value = null;
    demoNotice.value = null;
    try {
      // Demo payloads are loaded on click so the Start bundle stays small.
      const [{ DEMO_RACE_BACKUP }, { DEMO_RACE_SEGMENTS, demoRaceLogBytes }] =
        await Promise.all([import('../demo/demo-assets.js'), import('../demo/demo.js')]);
      setMode('full-loop');
      setProfile('5-inch-racing');
      await loadBackupText(DEMO_RACE_BACKUP);
      if (backup.value === null) {
        demoError.value = 'Demo backup was rejected by the firmware gate.';
        return;
      }
      const bytes = demoRaceLogBytes();
      const file = new File([bytes as unknown as BlobPart], 'demo-5inch-race.bbl', {
        type: 'application/octet-stream',
      });
      await loadLogFile(file);
      if (parseState.value !== 'done') {
        demoError.value = 'Demo log did not parse; see the log panel for the diagnostic.';
        return;
      }
      segments.value = DEMO_RACE_SEGMENTS;
      demoAutoPlan = true;
      runAnalysis();
      demoNotice.value =
        '5-inch race demo loaded: paired backup + binary log, scripted demo labels, worker analysis running.';
    } finally {
      demoBusy.value = null;
    }
  }

  /**
   * Stick-First demo: BF 4.5 whoop backup (dshot_idle_value + RPM keys), the
   * committed 60 Hz stick capture, and a scripted questionnaire. The 60 Hz
   * capture honestly degrades tremor/CMV and the plan shows its safe delta.
   */
  async function loadWhoopDemo(): Promise<void> {
    if (demoBusy.value !== null) return;
    demoBusy.value = 'whoop';
    demoError.value = null;
    demoNotice.value = null;
    try {
      const [
        { DEMO_WHOOP_BACKUP, DEMO_WHOOP_STICK_JSON },
        { DEMO_WHOOP_QUESTIONNAIRE },
      ] = await Promise.all([import('../demo/demo-assets.js'), import('../demo/demo.js')]);
      setMode('stick-first');
      setProfile('tinywhoop-1s');
      await loadBackupText(DEMO_WHOOP_BACKUP);
      if (backup.value === null) {
        demoError.value = 'Demo backup was rejected by the firmware gate.';
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(DEMO_WHOOP_STICK_JSON);
      } catch {
        demoError.value = 'Demo stick capture is not valid JSON.';
        return;
      }
      const validation = validateStickCaptureRecord(parsed);
      if (!validation.ok) {
        demoError.value = `${validation.code}: ${validation.message}`;
        return;
      }
      const record = parsed as StickCaptureRecord;
      stickStream.value = validation.stream;
      stickDeflection.value = computeDeflectionHistogram({
        timeS: validation.stream.timeS,
        roll: validation.stream.roll,
        pitch: validation.stream.pitch,
        yaw: validation.stream.yaw,
      });
      captureRecord.value = record;
      captureInsufficient.value = record.durationS < MIN_STICK_FIRST_CAPTURE_S;
      const updateRate = record.timebase.effectiveRxRateHz;
      captureRates.value = {
        pollCount: record.sampleCount,
        axisUpdateCount: record.sampleCount,
        pollRateHz: record.timebase.sampleRateHz,
        axisUpdateRateHz: updateRate,
        lowRate: updateRate === null || updateRate < LOW_STICK_RATE_HZ,
      };
      questionnaire.value = DEMO_WHOOP_QUESTIONNAIRE;
      computeStickFirstMetrics();
      buildPlanNow();
      demoNotice.value =
        'TinyWhoop demo loaded: BF 4.5 backup + 60 Hz stick capture; tremor is disabled and CMV is degraded by design.';
    } finally {
      demoBusy.value = null;
    }
  }

  // ---------- plan ----------
  function buildPlanNow(): void {
    if (analysisBusy.value) return;
    const backupValue = backup.value;
    if (backupValue === null) {
      plan.value = null;
      planEvidenceRevision.value = null;
      planBlockers.value = [
        { code: 'BACKUP_MISSING', message: 'no gated diff all backup; no plan can be built' },
      ];
      return;
    }
    const createdAt = new Date().toISOString();
    const result =
      mode.value === 'stick-first'
        ? buildChangePlan({
            backup: backupValue,
            mode: 'stick-first',
            profile: profile.value,
            createdAt,
            logIdentity: null,
            metrics: stickMetrics.value,
            dspReports: [],
            segments: [],
            mechanicalHealth: stickFirstHealthReport(hardwareAudit.value ?? buildHardwareAudit(backupValue, profile.value)),
            stickFirstAudit: stickAudit.value,
            stickCapture: captureRecord.value,
            questionnaire: questionnaire.value,
          })
        : buildChangePlan({
            backup: backupValue,
            mode: 'full-loop',
            profile: profile.value,
            createdAt,
            logIdentity:
              logHeader.value === null
                ? null
                : { identity: logHeader.value.identity, family: logHeader.value.version.family },
            metrics: metrics.value,
            dspReports: dspReports.value,
            segments: segments.value,
            mechanicalHealth: health.value,
            stickFirstAudit: null,
            stickCapture: null,
            questionnaire: null,
          });
    if (result.ok) {
      plan.value = result.plan;
      planEvidenceRevision.value = evidenceRevision.value;
      planBlockers.value = null;
    } else {
      plan.value = null;
      planEvidenceRevision.value = null;
      planBlockers.value = result.blockers;
    }
  }

  // ---------- project export / import ----------
  const APP_VERSION = '0.2.0-alpha';

  /** One session record, shared by project export and the local garage. */
  function assembleCurrentRecord(createdAt: string): SessionRecordV1 | null {
    if (backup.value === null && logInfo.value === null) return null;
    return assembleSessionRecord({
      mode: mode.value,
      profile: profile.value,
      createdAt,
      logReference:
        logInfo.value === null
          ? null
          : {
              fileName: logInfo.value.fileName,
              byteLength: logInfo.value.byteLength,
              sha256: logInfo.value.sha256,
            },
      backup: backup.value,
      sameSession: sameSession.value,
      hardwareAudit: hardwareAudit.value,
      stickFirstAudit: mode.value === 'stick-first' ? stickAudit.value : null,
      stickCapture: mode.value === 'stick-first' ? captureRecord.value : null,
      questionnaire: mode.value === 'stick-first' ? questionnaire.value : null,
      segments: segments.value,
      metrics: mode.value === 'stick-first' ? stickMetrics.value : metrics.value,
      dspReports: mode.value === 'stick-first' ? [] : dspReports.value,
      mechanicalHealth:
        mode.value === 'stick-first'
          ? stickFirstHealthReport(
              hardwareAudit.value ?? buildHardwareAudit(backup.value!, profile.value),
            )
          : health.value,
      plan: plan.value,
    });
  }

  /** Current state as a SessionRecordV1 for the IndexedDB fleet history. */
  function snapshotSessionRecord(): SessionRecordV1 | null {
    return assembleCurrentRecord(new Date().toISOString());
  }

  /**
   * Build the export bundle. The caller (a user-gesture handler) downloads
   * it and shows the embedded privacy warning; the log bytes never enter
   * the JSON.
   */
  function exportSession(): ProjectExport | null {
    const createdAt = new Date().toISOString();
    const record = assembleCurrentRecord(createdAt);
    if (record === null) return null;
    return buildProjectExport([record], APP_VERSION, createdAt);
  }

  async function importProjectFile(file: File): Promise<void> {
    importError.value = null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      importError.value = 'Project file is not valid JSON.';
      return;
    }
    const result: ProjectImportResult = validateProjectJson(parsed);
    if (result.ok) {
      importedProject.value = result.project;
    } else {
      importError.value = `${result.code}: ${result.message}`;
      importedProject.value = null;
    }
  }

  return {
    mode,
    profile,
    backupBusy,
    backupSnapshot,
    backup,
    backupRejection,
    logInfo,
    parseState,
    parseFrames,
    parseError,
    logRetentionLimited,
    logHeaders,
    logHeader,
    logSummary,
    logBatches,
    logSessions,
    selectedSessionIndex,
    selectedSession,
    timeline,
    stickDeflection,
    analysisBusy,
    analysisDone,
    analysisError,
    dspReports,
    health,
    metrics,
    hints,
    hintsQuality,
    powerReport,
    cameraAngleInput,
    cameraAngleFromBackup,
    resolvedCameraAngle,
    segments,
    confirmedSegments,
    stickAudit,
    capturing,
    captureSamples,
    captureElapsedS,
    captureInsufficient,
    captureError,
    captureRecord,
    captureSource,
    captureRates,
    captureWarning,
    captureStatus,
    webHidSupported,
    stickMetrics,
    questionnaire,
    demoBusy,
    demoError,
    demoNotice,
    plan,
    planBlockers,
    evidenceRevision,
    activePlan,
    stalePlanBlocked,
    sameSession,
    hardwareAudit,
    motorPolesAudit,
    planGate,
    importError,
    importedProject,
    setMode,
    setProfile,
    loadBackupText,
    loadLogFile,
    abortParse,
    selectSession,
    runAnalysis,
    addSegment,
    confirmSegment,
    editSegment,
    removeSegment,
    acceptHint,
    editHintAsManual,
    rejectHint,
    startCapture,
    stopCapture,
    importCaptureFile,
    computeStickFirstMetrics,
    applyTrainerCapture,
    setQuestionnaire,
    loadRaceDemo,
    loadWhoopDemo,
    buildPlanNow,
    snapshotSessionRecord,
    exportSession,
    importProjectFile,
  };
});
