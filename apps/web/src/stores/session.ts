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
  type BlackboxLogHeader,
  type BlackboxParseDiagnostic,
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
} from '@pilottune/dsp-engine';
import {
  createGamepadCapture,
  computePilotMetrics,
  stickCaptureRecordFromStream,
  validateStickCaptureRecord,
  MIN_STICK_FIRST_CAPTURE_S,
  type PilotMetrics,
  type QuadStickFrame,
  type RawStickStream,
  type StickCaptureSession,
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
  type TuneMode,
} from '@pilottune/tuner-rules';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import type { CameraAnglePayload, DspRunRequest, DspWorkerResponse } from '../lib/dsp-protocol.js';
import {
  buildLogStreams,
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
  const logHeader = shallowRef<BlackboxLogHeader | null>(null);
  const logSummary = shallowRef<ParseSummary | null>(null);
  const streams = shallowRef<LogStreams | null>(null);
  const timeline = shallowRef<TimelineData | null>(null);
  let parseAbort: AbortController | null = null;

  // ---------- analysis ----------
  const analysisBusy = ref(false);
  const analysisDone = ref(false);
  const dspReports = shallowRef<readonly DspReport[]>([]);
  const health = shallowRef<MechanicalHealthReport | null>(null);
  const metrics = shallowRef<PilotMetrics | null>(null);
  const hints = shallowRef<readonly FlightSegment[]>([]);
  const hintsQuality = shallowRef<MetricQuality>({ status: 'ok', reasons: [] });
  const cameraAngleInput = ref('');
  let dspWorker: Worker | null = null;
  let streamsInWorker = false;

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
  let captureSession: StickCaptureSession | null = null;
  let captureStart = 0;
  let captureRaf = 0;

  // ---------- plan / project ----------
  const plan = shallowRef<ChangePlan | null>(null);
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
    parseAbort = new AbortController();
    parseState.value = 'parsing';
    parseFrames.value = 0;
    parseError.value = null;
    logHeader.value = null;
    logSummary.value = null;
    segments.value = [];
    hints.value = [];
    dspReports.value = [];
    health.value = null;
    metrics.value = null;
    analysisDone.value = false;
    streamsInWorker = false;
    const sha = await digestFileSha256Hex(file);
    logInfo.value = { fileName: file.name, byteLength: file.size, sha256: sha };
    try {
      const result = await parseLogFile(
        file,
        () =>
          new Worker(new URL('../workers/parser.worker.ts', import.meta.url), {
            type: 'module',
          }),
        {
          signal: parseAbort.signal,
          onFramesSeen: (frames) => {
            parseFrames.value = frames;
          },
        },
      );
      if (result.cancelled) {
        parseState.value = 'aborted';
        return;
      }
      if (result.error !== null) {
        parseError.value = result.error;
        parseState.value = 'error';
        return;
      }
      logHeader.value = result.header;
      logSummary.value = result.summary;
      if (result.header !== null) {
        const built = buildLogStreams(result.batches, result.header);
        streams.value = built;
        timeline.value = buildTimeline(built);
      }
      parseState.value = 'done';
    } catch (error) {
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
      if (message.type !== 'result') return;
      dspReports.value = message.reports;
      health.value = message.health;
      metrics.value = message.metrics;
      hints.value = message.hints;
      hintsQuality.value = message.hintsQuality;
      analysisBusy.value = false;
      analysisDone.value = true;
    };
    // A failed deserialization must not leave the UI stuck in "computing".
    worker.onmessageerror = () => {
      analysisBusy.value = false;
    };
    dspWorker = worker;
    return worker;
  }

  function runAnalysis(): void {
    const current = streams.value;
    if (current === null || parseState.value !== 'done') return;
    const worker = ensureDspWorker();
    analysisBusy.value = true;
    if (!streamsInWorker) {
      const request: DspRunRequest = {
        type: 'run',
        gyro: current.gyro,
        setpoint: current.setpoint,
        throttle: current.throttle,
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
  function startCapture(): void {
    if (capturing.value) return;
    captureSession = createGamepadCapture({
      poll: readGamepadFrame,
      clock: () => performance.now() / 1000,
    });
    captureSamples.value = 0;
    captureElapsedS.value = 0;
    captureError.value = null;
    captureInsufficient.value = false;
    capturing.value = true;
    captureStart = performance.now();
    const tick = (): void => {
      if (captureSession === null) return;
      captureSession.tick();
      captureSamples.value = captureSession.recordedCount;
      captureElapsedS.value = (performance.now() - captureStart) / 1000;
      captureRaf = requestAnimationFrame(tick);
    };
    captureRaf = requestAnimationFrame(tick);
  }

  function stopCapture(): void {
    if (!capturing.value) return;
    cancelAnimationFrame(captureRaf);
    capturing.value = false;
    const session = captureSession;
    captureSession = null;
    if (session === null) return;
    const stream = session.finish();
    stickStream.value = stream;
    const durationS =
      stream.timeS.length > 1
        ? stream.timeS[stream.timeS.length - 1]! - stream.timeS[0]!
        : 0;
    captureInsufficient.value = durationS < MIN_STICK_FIRST_CAPTURE_S;
    captureRecord.value = stickCaptureRecordFromStream(stream, {
      id: `capture-${Date.now()}`,
      capturedAt: new Date().toISOString(),
      deviceLabel: 'Gamepad API device',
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
    const record = parsed as StickCaptureRecord;
    captureRecord.value = record;
    captureInsufficient.value = record.durationS < MIN_STICK_FIRST_CAPTURE_S;
  }

  function computeStickFirstMetrics(): void {
    const stream = stickStream.value;
    if (stream === null) {
      stickMetrics.value = null;
      return;
    }
    stickMetrics.value = computePilotMetrics({ mode: 'stick-first', stream });
  }

  function setQuestionnaire(next: FlightSymptomQuestionnaire): void {
    questionnaire.value = next;
  }

  // ---------- plan ----------
  function buildPlanNow(): void {
    const backupValue = backup.value;
    if (backupValue === null) {
      plan.value = null;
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
      planBlockers.value = null;
    } else {
      plan.value = null;
      planBlockers.value = result.blockers;
    }
  }

  // ---------- project export / import ----------
  /**
   * Build the export bundle. The caller (a user-gesture handler) downloads
   * it and shows the embedded privacy warning; the log bytes never enter
   * the JSON.
   */
  function exportSession(): ProjectExport | null {
    if (backup.value === null && logInfo.value === null) return null;
    const record = assembleSessionRecord({
      mode: mode.value,
      profile: profile.value,
      createdAt: new Date().toISOString(),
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
    return buildProjectExport([record], '0.1.0', new Date().toISOString());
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
    logHeader,
    logSummary,
    timeline,
    analysisBusy,
    analysisDone,
    dspReports,
    health,
    metrics,
    hints,
    hintsQuality,
    cameraAngleInput,
    cameraAngleFromBackup,
    segments,
    confirmedSegments,
    stickAudit,
    capturing,
    captureSamples,
    captureElapsedS,
    captureInsufficient,
    captureError,
    captureRecord,
    stickMetrics,
    questionnaire,
    plan,
    planBlockers,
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
    setQuestionnaire,
    buildPlanNow,
    exportSession,
    importProjectFile,
  };
});
