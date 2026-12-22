/**
 * SessionRecordV1 / PilotTuneProjectV1 assembly (docs/03 sections 11-12).
 *
 * The log file is never embedded: `LogReference` stores name, byte length,
 * and the SHA-256 of the file bytes so the user can re-import and verify.
 * The raw `diff all` backup IS embedded (report reproducibility) and the
 * export carries a privacy warning. DSP sample arrays become plain arrays
 * so the JSON round-trips; `validateProjectJson` accepts both shapes.
 */
import type { Sha256Hex } from '@pilottune/tuner-rules';
import type {
  DspReport,
  FftReport,
  MechanicalHealthReport,
} from '@pilottune/dsp-engine';
import type {
  FlightSegment,
  PilotMetrics,
  RawCliBackup,
  SameSessionCheck,
  StickCaptureRecord,
  StickFirstAudit,
  FlightSymptomQuestionnaire,
} from '@pilottune/tuner-rules';
import type {
  ChangePlan,
  CraftProfile,
  DspReport as RulesDspReport,
  HardwareAudit,
  LogReference,
  PilotTuneProjectV1,
  SessionRecordV1,
  TuneMode,
  IsoDateTime,
} from '@pilottune/tuner-rules';

export interface AssembleSessionInput {
  readonly mode: TuneMode;
  readonly profile: CraftProfile;
  readonly createdAt: IsoDateTime;
  readonly logReference: LogReference | null;
  readonly backup: RawCliBackup | null;
  readonly sameSession: SameSessionCheck | null;
  readonly hardwareAudit: HardwareAudit | null;
  readonly stickFirstAudit: StickFirstAudit | null;
  readonly stickCapture: StickCaptureRecord | null;
  readonly questionnaire: FlightSymptomQuestionnaire | null;
  readonly segments: readonly FlightSegment[];
  readonly metrics: PilotMetrics | null;
  readonly dspReports: readonly DspReport[];
  readonly mechanicalHealth: MechanicalHealthReport | null;
  readonly plan: ChangePlan | null;
}

function sessionId(input: AssembleSessionInput): string {
  const anchor =
    input.backup !== null
      ? input.backup.sha256.slice(0, 12)
      : (input.logReference?.sha256 ?? 'nointro').slice(0, 12);
  return `session-${input.mode}-${anchor}`;
}

/** Convert DSP typed-array sample columns to plain arrays for JSON export. */
export function toJsonSafeDspReports(reports: readonly DspReport[]): readonly RulesDspReport[] {
  const convertAxis = (axis: FftReport['axes']['roll'] | null): FftReport['axes']['roll'] | null => {
    if (axis === null) return null;
    return {
      ...axis,
      frequenciesHz: Array.from(axis.frequenciesHz),
      psd: Array.from(axis.psd),
    } as unknown as FftReport['axes']['roll'];
  };
  const convertFft = (fft: FftReport | null): FftReport | null => {
    if (fft === null) return null;
    return {
      ...fft,
      axes: {
        roll: convertAxis(fft.axes.roll),
        pitch: convertAxis(fft.axes.pitch),
        yaw: convertAxis(fft.axes.yaw),
      },
    };
  };
  // Plain-array sample columns are exactly what validateProjectJson accepts
  // after a JSON round-trip; the in-memory Float64Array field type is the
  // pre-serialization view (same boundary cast validateProjectJson makes).
  return reports.map((report) => ({
    ...report,
    fftFiltered: convertFft(report.fftFiltered),
    fftUnfiltered: convertFft(report.fftUnfiltered),
  })) as unknown as readonly RulesDspReport[];
}

export function assembleSessionRecord(input: AssembleSessionInput): SessionRecordV1 {
  return {
    id: sessionId(input),
    createdAt: input.createdAt,
    profile: input.profile,
    mode: input.mode,
    logReference: input.logReference,
    rawCliBackup: input.backup,
    sameSession: input.sameSession,
    hardwareAudit: input.hardwareAudit,
    stickFirstAudit: input.stickFirstAudit,
    stickCapture: input.stickCapture,
    questionnaire: input.questionnaire,
    segments: input.segments,
    metrics: input.metrics,
    dspReports: toJsonSafeDspReports(input.dspReports),
    mechanicalHealth: input.mechanicalHealth,
    plan: input.plan,
  };
}

export const PRIVACY_WARNING =
  'PilotTune export contains the raw diff all backup text (craft name, settings, build metadata). The Blackbox log itself is NOT embedded. Keep this file private; share only if you have removed identifying values.';

export function assembleProject(
  sessions: readonly SessionRecordV1[],
  appVersion: string,
  exportedAt: IsoDateTime,
): PilotTuneProjectV1 {
  return { schemaVersion: 1, appVersion, exportedAt, sessions };
}

export function projectFileName(exportedAt: IsoDateTime): string {
  const stamp = exportedAt.replace(/[:.]/g, '-');
  return `pilottune-project-${stamp}.json`;
}

export interface ProjectExport {
  readonly fileName: string;
  readonly jsonText: string;
  readonly privacyWarning: string;
}

export function buildProjectExport(
  sessions: readonly SessionRecordV1[],
  appVersion: string,
  exportedAt: IsoDateTime,
): ProjectExport {
  return {
    fileName: projectFileName(exportedAt),
    jsonText: JSON.stringify(assembleProject(sessions, appVersion, exportedAt), null, 2),
    privacyWarning: PRIVACY_WARNING,
  };
}

/** SHA-256 over raw file bytes (browser Web Crypto; log bytes are not text). */
export async function digestFileSha256Hex(file: Blob): Promise<Sha256Hex> {
  const subtle = globalThis.crypto.subtle;
  if (subtle === undefined) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment');
  }
  const digest = await subtle.digest('SHA-256', await file.arrayBuffer());
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += (view[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}
