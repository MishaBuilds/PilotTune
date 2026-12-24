/**
 * Streaming decoder for the real Betaflight Blackbox binary log format
 * (`.bbl` / `.bfl`), behind `IBlackboxParser` (ADR-007).
 *
 * Clean-room: implemented strictly from the public Blackbox format
 * documentation and its numeric interface facts (frame markers, predictor
 * and encoding ids, header line names). No code from GPL Betaflight or
 * blackbox-tools sources.
 *
 * Supported documented subset (honest limits in ADR-007):
 * - Text `H name:value` headers; `Field I/P/S/G/H name/signed/predictor/
 *   encoding` declarations; `Data version:2` only.
 * - Main `I`/`P` frames with predictors 0-11 (6 decoded as previous + 1)
 *   and encodings 0, 1, 3, 6, 7, 8, 9. Elias delta (4/5) and
 *   TAG2_3SVARIABLE (10) are rejected with a typed diagnostic.
 * - `S` slow frames and `G`/`H` GPS frames are decoded-and-discarded from
 *   their own specs; the GPS home-coordinate predictor (7) is unsupported
 *   in v0.1 and triggers a resync.
 * - `E` events with documented payload shapes; `E 0xFF "End of log\0"`
 *   ends a session. Multi-log `.bbl` files: sessions are discovered by the
 *   documented log start marker; inter-session bytes are ignored.
 * - Spec validation heuristic: the byte after a decoded frame must be a
 *   frame marker and `time` must not move backwards; rejected frames are
 *   skipped by scanning for the next `I` intraframe with history restored.
 * - A cut inside the final frame is a non-fatal `DROPPED_FRAME`; the frames
 *   before the cut are kept.
 */
import type {
  BetaflightFamily,
  BlackboxLogHeader,
  BlackboxParseDiagnostic,
  CraftIdentity,
  IBlackboxParser,
  ParseEvent,
  ParseIssue,
  ParseOptions,
  ParseSummary,
} from './types.js';
import { gateVersion } from './version-gate.js';
import {
  finalizeSessionSummaries,
  observeSessionTime,
  observeSessionValues,
  statsAt,
  type MutableSessionStats,
} from './session-stats.js';
import {
  ByteStream,
  END_OF_LOG_TEXT,
  EVENT_DISARM,
  EVENT_FLIGHT_MODE,
  EVENT_INFLIGHT_ADJUSTMENT,
  EVENT_LOGGING_RESUME,
  EVENT_LOG_END,
  EVENT_SYNC_BEEP,
  FRAME_E,
  FRAME_G,
  FRAME_H,
  FRAME_I,
  FRAME_P,
  FRAME_S,
  LOG_START_MARKER,
  SUPPORTED_ENCODINGS,
  SUPPORTED_PREDICTORS,
  PRED_1500,
  PRED_AVERAGE_2,
  PRED_HOME_COORD,
  PRED_INC,
  PRED_LAST_MAIN_FRAME_TIME,
  PRED_MINMOTOR,
  PRED_MINTHROTTLE,
  PRED_MOTOR_0,
  PRED_PREVIOUS,
  PRED_STRAIGHT_LINE,
  PRED_VBATREF,
  PRED_ZERO,
  ENC_NEG_14BIT,
  ENC_NULL,
  ENC_SIGNED_VB,
  ENC_TAG2_3S32,
  ENC_TAG8_4S16,
  ENC_TAG8_8SVB,
  ENC_UNSIGNED_VB,
  isFrameMarker,
  toUnsigned32,
  wrap32,
} from './binary-format.js';

const BATCH_FRAME_COUNT = 1000;
const MAX_RECORDED_ISSUES = 1000;
const MAX_HEADER_LINES = 512;
const MAX_HEADER_LINE_BYTES = 4096;

type ParserState = 'headers' | 'frames' | 'resync' | 'scan-session';

interface FieldDecl {
  readonly name: string;
  readonly signed: boolean;
  readonly predictor: number;
  readonly encoding: number;
}

/** One decode step: a single field or a documented multi-field group. */
type DecodeStep =
  | { readonly kind: 'single'; readonly index: number; readonly encoding: number }
  | { readonly kind: 'tag8'; readonly indexes: readonly number[] }
  | { readonly kind: 'tag2'; readonly indexes: readonly number[] }
  | { readonly kind: 'tag4'; readonly indexes: readonly number[] };

interface FrameSpec {
  readonly fields: readonly FieldDecl[];
  readonly program: readonly DecodeStep[];
  /** Index of the `motor[0]` field for the MOTOR_0 predictor; -1 when absent. */
  readonly motor0Index: number;
}

interface FrameHistory {
  prev1: number[];
  prev2: number[];
}

interface HeaderBlock {
  headers: Record<string, string>;
  headerLineCount: number;
}

/** Decode outcome for one frame attempt. */
export type FrameOutcome = 'ok' | 'need-more' | 'reject' | 'session-end';

/** Single-field encoding read: a delta or why the read failed. */
type DeltaRead = number | 'truncated' | 'invalid';

function diag(
  code: BlackboxParseDiagnostic['code'],
  message: string,
  rawVersion: string | null,
): BlackboxParseDiagnostic {
  return { code, message, rawVersion };
}

function nullishHeader(headers: Record<string, string>, key: string): string | null {
  const value = headers[key];
  return value === undefined || value === '' ? null : value;
}

function intHeader(headers: Record<string, string>, key: string): number | null {
  const raw = headers[key];
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) && Math.trunc(value) === value ? value : null;
}

/**
 * Binary-log identity. Real Betaflight headers spell `Craft name` /
 * `Firmware date`; PilotTune synthetic logs also accept the text-format
 * `craft_name` / `build_date` / `git_hash` keys. `Firmware date` maps to
 * `buildDate` and a parenthesized hash inside `Firmware revision` maps to
 * `gitHash` (documented interface mapping; [VERIFY] V-3: real-log equality
 * is not yet validated). A wrong guess can only block the same-session
 * gate, never fake a match.
 */
function identityFromBinaryHeaders(headers: Record<string, string>): CraftIdentity {
  const craftName = nullishHeader(headers, 'craft_name') ?? nullishHeader(headers, 'Craft name');
  const buildDate = nullishHeader(headers, 'build_date') ?? nullishHeader(headers, 'Firmware date');
  let gitHash = nullishHeader(headers, 'git_hash');
  if (gitHash === null) {
    const revision = headers['Firmware revision'];
    if (revision !== undefined) {
      const match = /\(([0-9a-fA-F]{6,40})\)/.exec(revision);
      if (match !== null) gitHash = (match[1] ?? '').toLowerCase();
    }
  }
  return { craftName, buildDate, gitHash };
}

/** Parse a comma-separated documented integer list; null on any bad token. */
function parseIntList(raw: string): number[] | null {
  const values: number[] = [];
  for (const token of raw.split(',')) {
    const value = Number(token.trim());
    if (!Number.isFinite(value) || Math.trunc(value) !== value || value < 0) return null;
    values.push(value);
  }
  return values;
}

/**
 * Compile the decode program for one frame type: consecutive runs of the
 * group encodings form one step (TAG2_3S32 exactly 3 fields, TAG8_4S16
 * exactly 4, TAG8_8SVB up to 8).
 */
function compileProgram(
  fields: readonly FieldDecl[],
): { ok: true; program: readonly DecodeStep[] } | { ok: false; message: string } {
  const program: DecodeStep[] = [];
  let i = 0;
  while (i < fields.length) {
    const encoding = fields[i]?.encoding ?? -1;
    if (encoding === ENC_TAG8_8SVB) {
      const indexes: number[] = [];
      while (i < fields.length && indexes.length < 8 && fields[i]?.encoding === ENC_TAG8_8SVB) {
        indexes.push(i);
        i++;
      }
      program.push({ kind: 'tag8', indexes });
      continue;
    }
    if (encoding === ENC_TAG2_3S32 || encoding === ENC_TAG8_4S16) {
      const expected = encoding === ENC_TAG2_3S32 ? 3 : 4;
      const indexes: number[] = [];
      while (i < fields.length && indexes.length < expected && fields[i]?.encoding === encoding) {
        indexes.push(i);
        i++;
      }
      if (indexes.length !== expected) {
        return {
          ok: false,
          message: `encoding ${encoding} requires a consecutive group of exactly ${expected} fields`,
        };
      }
      program.push(encoding === ENC_TAG2_3S32 ? { kind: 'tag2', indexes } : { kind: 'tag4', indexes });
      continue;
    }
    program.push({ kind: 'single', index: i, encoding });
    i++;
  }
  return { ok: true, program };
}

/** Validate a frame spec against headers and compile its decode program. */
function buildFrameSpec(
  fields: readonly FieldDecl[],
  constants: SessionConstants,
): { ok: true; spec: FrameSpec } | { ok: false; message: string } {
  const programResult = compileProgram(fields);
  if (!programResult.ok) return { ok: false, message: programResult.message };
  const motor0Index = fields.findIndex((candidate) => candidate.name === 'motor[0]');
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (field === undefined) continue;
    if (!SUPPORTED_PREDICTORS.has(field.predictor)) {
      return { ok: false, message: `field "${field.name}" uses unsupported predictor ${field.predictor}` };
    }
    if (field.predictor === PRED_HOME_COORD) {
      // The G<->H home-coordinate field mapping is not documented precisely
      // enough for clean-room v0.1 (ADR-007).
      return {
        ok: false,
        message: `field "${field.name}" uses the GPS home-coordinate predictor (7), unsupported in v0.1`,
      };
    }
    if (field.predictor === PRED_MINTHROTTLE && constants.minThrottle === null) {
      return { ok: false, message: `field "${field.name}" predicts against minthrottle, which is absent from the header` };
    }
    if (field.predictor === PRED_VBATREF && constants.vbatRef === null) {
      return { ok: false, message: `field "${field.name}" predicts against vbatref, which is absent from the header` };
    }
    if (field.predictor === PRED_MINMOTOR && constants.motorOutputLow === null) {
      return {
        ok: false,
        message: `field "${field.name}" predicts against the motorOutput low bound, which is absent from the header`,
      };
    }
    if (field.predictor === PRED_MOTOR_0 && (motor0Index === -1 || motor0Index >= i)) {
      return { ok: false, message: `field "${field.name}" predicts motor[0], which is not decoded earlier in the frame` };
    }
  }
  return { ok: true, spec: { fields, program: programResult.program, motor0Index } };
}

interface SessionConstants {
  readonly minThrottle: number | null;
  readonly vbatRef: number | null;
  readonly motorOutputLow: number | null;
  readonly motorOutputHigh: number | null;
}

/**
 * Streaming decoder for real Betaflight binary `.bbl` / `.bfl` logs. Frame
 * decodes are transactional against the byte stream: a frame that needs
 * more bytes is rewound, so results are invariant to chunk boundaries
 * (including 1-byte chunks).
 */
export class BinaryBlackboxParser implements IBlackboxParser {
  async *parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent> {
    const signal = options?.signal ?? null;
    const stream = new ByteStream();
    const emit: ParseEvent[] = [];
    const issues: ParseIssue[] = [];
    let issueListTruncated = false;

    let state: ParserState = 'headers';
    let sessionIndex = 0;
    let block: HeaderBlock = { headers: {}, headerLineCount: 0 };
    let firstFamily: BetaflightFamily | null = null;
    let aborted = false;
    let terminal: BlackboxParseDiagnostic | null = null;
    let parseFinished = false;

    // ---------- session decode context ----------
    let iSpec: FrameSpec | null = null;
    let pSpec: FrameSpec | null = null;
    let sSpec: FrameSpec | null = null;
    let gSpec: FrameSpec | null = null;
    let hSpec: FrameSpec | null = null;
    let constants: SessionConstants = {
      minThrottle: null,
      vbatRef: null,
      motorOutputLow: null,
      motorOutputHigh: null,
    };
    let mainHistory: FrameHistory = { prev1: [], prev2: [] };
    const otherHistory = new Map<string, FrameHistory>();
    let lastMainFrameTimeRaw: number | null = null;
    let lastRawTimeU = -1;
    let wrapBase = 0;
    let maxTimeStepUs = 0;
    let iIntervalFrames: number | null = null;
    let resyncEpisodeOpen = false;

    // ---------- columns ----------
    let fieldNames: string[] = [];
    let timeColumn: number[] = [];
    let valueColumns: Record<string, number[]> = {};
    let batchStartIndex = 0;
    let totalFrames = 0;
    let firstTimeUs: number | null = null;
    let lastTimeUs: number | null = null;
    const sessionStats: Array<MutableSessionStats | undefined> = [];

    const recordIssue = (issue: ParseIssue): void => {
      if (issues.length < MAX_RECORDED_ISSUES) {
        issues.push(issue);
        return;
      }
      if (!issueListTruncated) {
        issueListTruncated = true;
        issues.push({
          code: issue.code,
          message: `issue list truncated at ${MAX_RECORDED_ISSUES} entries; further issues not recorded`,
          frameIndex: null,
        });
      }
    };

    const flushBatch = (): void => {
      if (timeColumn.length === 0) return;
      const columns: Record<string, Float64Array> = {};
      for (const name of Object.keys(valueColumns)) {
        columns[name] = Float64Array.from(valueColumns[name] ?? []);
      }
      emit.push({
        type: 'batch',
        batch: {
          startIndex: batchStartIndex,
          frameCount: timeColumn.length,
          timeUs: Float64Array.from(timeColumn),
          columns,
        },
      });
      batchStartIndex += timeColumn.length;
      timeColumn = [];
      for (const name of Object.keys(valueColumns)) {
        valueColumns[name] = [];
      }
    };

    /** Parse one declared optional frame spec (S/G/H); null when undeclared. */
    const optionalSpec = (
      nameKey: string,
      signedKey: string,
      predictorKey: string,
      encodingKey: string,
    ): { spec: FrameSpec | null; error: string | null } => {
      const nameLine = block.headers[nameKey];
      if (nameLine === undefined) return { spec: null, error: null };
      const specNames = nameLine.split(',').map((value) => value.trim());
      const signedList = block.headers[signedKey] === undefined ? null : parseIntList(block.headers[signedKey] ?? '');
      const predictorList = parseIntList(block.headers[predictorKey] ?? '');
      const encodingList = parseIntList(block.headers[encodingKey] ?? '');
      if (predictorList === null || encodingList === null) {
        return { spec: null, error: `${predictorKey} or ${encodingKey} is not a valid integer list` };
      }
      if (predictorList.length !== specNames.length || encodingList.length !== specNames.length) {
        return { spec: null, error: `${predictorKey}/${encodingKey} length mismatch against ${nameKey}` };
      }
      if (!encodingList.every((value) => SUPPORTED_ENCODINGS.has(value))) {
        return { spec: null, error: `${encodingKey} uses an id v0.1 cannot decode` };
      }
      const fields: FieldDecl[] = specNames.map((name, index) => ({
        name,
        signed: (signedList?.[index] ?? 0) === 1,
        predictor: predictorList[index] ?? PRED_ZERO,
        encoding: encodingList[index] ?? ENC_UNSIGNED_VB,
      }));
      const result = buildFrameSpec(fields, constants);
      if (!result.ok) return { spec: null, error: result.message };
      return { spec: result.spec, error: null };
    };

    /** Close the current header block: gate, validate, emit `header`. */
    const finishHeaderBlock = (): void => {
      const headers = block.headers;
      const dataVersion = intHeader(headers, 'Data version');
      if (dataVersion !== 2) {
        terminal = diag(
          'MALFORMED_HEADER',
          dataVersion === null
            ? `header block ${sessionIndex + 1} has no usable 'Data version' header`
            : `Data version ${dataVersion} is not supported (v0.1 decodes Data version 2 only)`,
          null,
        );
        return;
      }
      const versionValue = headers['Firmware revision'];
      if (versionValue === undefined) {
        terminal =
          sessionIndex === 0
            ? diag('VERSION_HEADER_MISSING', 'no firmware version header found', null)
            : diag(
                'MALFORMED_HEADER',
                `new session header block ${sessionIndex + 1} ended without a 'Firmware revision' line`,
                null,
              );
        return;
      }
      const gate = gateVersion(versionValue);
      if (!gate.ok) {
        terminal = diag(
          gate.code,
          gate.code === 'VERSION_UNSUPPORTED'
            ? `firmware ${gate.rawVersion ?? ''} is not in the supported families (4.5, 2025.12, 2026.12+)`
            : `firmware version text is not parseable: ${JSON.stringify(versionValue)}`,
          gate.rawVersion,
        );
        return;
      }
      if (sessionIndex > 0 && firstFamily !== null && gate.version.family !== firstFamily) {
        terminal = diag(
          'VERSION_UNSUPPORTED',
          `session ${sessionIndex + 1} firmware ${gate.version.raw} (family ${gate.version.family}) does not match the first session family ${firstFamily}`,
          gate.version.raw,
        );
        return;
      }
      if (sessionIndex === 0) firstFamily = gate.version.family;

      const iNames = headers['Field I name'];
      if (iNames === undefined) {
        terminal = diag('MALFORMED_HEADER', `header block ${sessionIndex + 1} has no 'Field I name' line`, null);
        return;
      }
      const names = iNames.split(',').map((name) => name.trim());
      if (names.length === 0 || names.some((name) => name === '')) {
        terminal = diag('MALFORMED_HEADER', `'Field I name' is empty or contains an empty name`, null);
        return;
      }
      if (new Set(names).size !== names.length) {
        terminal = diag('MALFORMED_HEADER', `'Field I name' contains duplicate names`, null);
        return;
      }
      if (!names.includes('time')) {
        terminal = diag('MALFORMED_HEADER', `'Field I name' must declare a 'time' field`, null);
        return;
      }

      const iSignedList = headers['Field I signed'] === undefined ? null : parseIntList(headers['Field I signed'] ?? '');
      if (headers['Field I signed'] !== undefined && iSignedList === null) {
        terminal = diag('MALFORMED_HEADER', `'Field I signed' is not a valid integer list`, null);
        return;
      }
      const iPredictors = parseIntList(headers['Field I predictor'] ?? '');
      const iEncodings = parseIntList(headers['Field I encoding'] ?? '');
      if (iPredictors === null || iEncodings === null) {
        terminal = diag('MALFORMED_HEADER', `'Field I predictor'/'Field I encoding' is not a valid integer list`, null);
        return;
      }
      if (iPredictors.length !== names.length || iEncodings.length !== names.length) {
        terminal = diag('MALFORMED_HEADER', `'Field I' lists have different lengths than 'Field I name'`, null);
        return;
      }
      if (iSignedList !== null && iSignedList.length !== names.length) {
        terminal = diag('MALFORMED_HEADER', `'Field I signed' has a different length than 'Field I name'`, null);
        return;
      }
      if (!iEncodings.every((value) => SUPPORTED_ENCODINGS.has(value))) {
        terminal = diag(
          'FIELD_MAPPING_UNAVAILABLE',
          `'Field I encoding' uses an id v0.1 cannot decode (supported: 0,1,3,6,7,8,9; Elias delta 4/5 and 10 are rejected)`,
          null,
        );
        return;
      }
      const pPredictors = parseIntList(headers['Field P predictor'] ?? '');
      const pEncodings = parseIntList(headers['Field P encoding'] ?? '');
      if (pPredictors === null || pEncodings === null) {
        terminal = diag('MALFORMED_HEADER', `'Field P predictor'/'Field P encoding' is not a valid integer list`, null);
        return;
      }
      if (pPredictors.length !== names.length || pEncodings.length !== names.length) {
        terminal = diag('MALFORMED_HEADER', `'Field P' lists have a different length than 'Field I name'`, null);
        return;
      }
      if (!pEncodings.every((value) => SUPPORTED_ENCODINGS.has(value))) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', `'Field P encoding' uses an id v0.1 cannot decode`, null);
        return;
      }

      let nextConstants: SessionConstants = {
        minThrottle: intHeader(headers, 'minthrottle'),
        vbatRef: intHeader(headers, 'vbatref'),
        motorOutputLow: null,
        motorOutputHigh: null,
      };
      const motorOutputRaw = headers['motorOutput'];
      if (motorOutputRaw !== undefined) {
        const parts = motorOutputRaw.split(',');
        if (parts.length === 2) {
          const low = Number(parts[0]);
          const high = Number(parts[1]);
          if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
            nextConstants = { ...nextConstants, motorOutputLow: low, motorOutputHigh: high };
          }
        }
      }
      constants = nextConstants;

      const iFields: FieldDecl[] = names.map((name, index) => ({
        name,
        signed: (iSignedList?.[index] ?? 0) === 1,
        predictor: iPredictors[index] ?? PRED_ZERO,
        encoding: iEncodings[index] ?? ENC_UNSIGNED_VB,
      }));
      const pFields: FieldDecl[] = names.map((name, index) => ({
        name,
        signed: (iSignedList?.[index] ?? 0) === 1,
        predictor: pPredictors[index] ?? PRED_ZERO,
        encoding: pEncodings[index] ?? ENC_UNSIGNED_VB,
      }));
      const iResult = buildFrameSpec(iFields, constants);
      if (!iResult.ok) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', iResult.message, null);
        return;
      }
      const pResult = buildFrameSpec(pFields, constants);
      if (!pResult.ok) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', pResult.message, null);
        return;
      }
      iSpec = iResult.spec;
      pSpec = pResult.spec;

      const sResult = optionalSpec('Field S name', 'Field S signed', 'Field S predictor', 'Field S encoding');
      if (sResult.error !== null) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', sResult.error, null);
        return;
      }
      const gResult = optionalSpec('Field G name', 'Field G signed', 'Field G predictor', 'Field G encoding');
      if (gResult.error !== null) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', gResult.error, null);
        return;
      }
      const hResult = optionalSpec('Field H name', 'Field H signed', 'Field H predictor', 'Field H encoding');
      if (hResult.error !== null) {
        terminal = diag('FIELD_MAPPING_UNAVAILABLE', hResult.error, null);
        return;
      }
      sSpec = sResult.spec;
      gSpec = gResult.spec;
      hSpec = hResult.spec;

      fieldNames = names;
      timeColumn = [];
      valueColumns = {};
      for (const name of names) {
        if (name === 'time') continue;
        valueColumns[name] = [];
      }
      mainHistory = {
        prev1: new Array<number>(names.length).fill(0),
        prev2: new Array<number>(names.length).fill(0),
      };
      otherHistory.clear();
      lastMainFrameTimeRaw = null;
      lastRawTimeU = -1;
      wrapBase = 0;
      maxTimeStepUs = 0;
      iIntervalFrames = intHeader(headers, 'I interval');
      resyncEpisodeOpen = false;

      const header: BlackboxLogHeader = {
        sessionIndex,
        version: gate.version,
        rawVersion: versionValue,
        identity: identityFromBinaryHeaders(headers),
        firmwareName: nullishHeader(headers, 'Firmware type'),
        boardInfo: nullishHeader(headers, 'Board information') ?? nullishHeader(headers, 'board_info'),
        rawHeaders: { ...headers },
        fieldNames: names,
      };
      emit.push({ type: 'header', header });
      state = 'frames';
    };

    /** Predictor value for one field index; history comes from `history`. */
    const predictorValue = (
      field: FieldDecl,
      index: number,
      history: FrameHistory,
      frameValues: readonly number[],
      motor0Index: number,
    ): number => {
      const prev = history.prev1[index] ?? 0;
      const prev2 = history.prev2[index] ?? 0;
      switch (field.predictor) {
        case PRED_ZERO:
          return 0;
        case PRED_PREVIOUS:
          return prev;
        case PRED_STRAIGHT_LINE:
          // Documented straight-line extrapolation from the two last values.
          return wrap32(2 * prev - prev2);
        case PRED_AVERAGE_2:
          // C truncating division over the int32-wrapped sum.
          return Math.trunc(wrap32(prev + prev2) / 2);
        case PRED_MINTHROTTLE:
          return constants.minThrottle ?? 0;
        case PRED_MOTOR_0:
          // motor[0] decoded earlier in the same frame.
          return motor0Index >= 0 ? (frameValues[motor0Index] ?? 0) : 0;
        case PRED_INC:
          // v0.1 simplification (ADR-007): previous + 1.
          return wrap32(prev + 1);
        case PRED_1500:
          return 1500;
        case PRED_VBATREF:
          return constants.vbatRef ?? 0;
        case PRED_LAST_MAIN_FRAME_TIME:
          return lastMainFrameTimeRaw ?? 0;
        case PRED_MINMOTOR:
          return constants.motorOutputLow ?? 0;
        default:
          return 0; // unreachable: header validation rejected other ids
      }
    };

    /** Run a compiled decode program into `values`; history is read-only. */
    const runDecodeProgram = (
      spec: FrameSpec,
      history: FrameHistory,
      values: number[],
    ): 'ok' | 'need-more' | 'reject' => {
      for (const step of spec.program) {
        if (step.kind === 'single') {
          const field = spec.fields[step.index];
          if (field === undefined) return 'reject';
          const pred = predictorValue(field, step.index, history, values, spec.motor0Index);
          const delta = readSingleDelta(step.encoding);
          if (typeof delta === 'string') {
            return delta === 'truncated' ? 'need-more' : 'reject';
          }
          values[step.index] = finalizeValue(pred, delta, field.signed);
          continue;
        }
        const deltas = readGroupDeltas(step);
        if (typeof deltas === 'string') {
          return deltas === 'truncated' ? 'need-more' : 'reject';
        }
        for (let k = 0; k < step.indexes.length; k++) {
          const index = step.indexes[k] ?? -1;
          const field = index >= 0 ? spec.fields[index] : undefined;
          if (field === undefined) return 'reject';
          const pred = predictorValue(field, index, history, values, spec.motor0Index);
          const delta = deltas[k] ?? 0;
          values[index] = finalizeValue(pred, delta, field.signed);
        }
      }
      return 'ok';
    };

    const finalizeValue = (predictor: number, delta: number, signed: boolean): number => {
      const value = wrap32(predictor + delta);
      return signed ? value : toUnsigned32(value);
    };

    /** Single-field encodings; `truncated` means the frame may still arrive. */
    const readSingleDelta = (encoding: number): DeltaRead => {
      switch (encoding) {
        case ENC_UNSIGNED_VB: {
          const result = stream.readUnsignedVB();
          return typeof result === 'string' ? result : result.value;
        }
        case ENC_SIGNED_VB: {
          const result = stream.readSignedVB();
          return typeof result === 'string' ? result : result.value;
        }
        case ENC_NEG_14BIT: {
          const result = stream.readNeg14Bit();
          return typeof result === 'string' ? result : result.value;
        }
        case ENC_NULL:
          return 0;
        default:
          return 'invalid'; // unreachable: header validation rejected other ids
      }
    };

    const readGroupDeltas = (
      step: Extract<DecodeStep, { kind: 'tag8' | 'tag2' | 'tag4' }>,
    ): number[] | 'truncated' | 'invalid' => {
      if (step.kind === 'tag8') return stream.readTag8_8Svb(step.indexes.length);
      if (step.kind === 'tag2') return stream.readTag2_3S32();
      return stream.readTag8_4S16();
    };

    /** Decode one main (I or P) frame, validate, and commit or reject. */
    interface DecodedMainFrame {
      values: number[];
      rawTime: number;
      rawU: number;
      wrapBase: number;
    }

    /**
     * Transactional main-frame decode: validates without touching history,
     * columns, or counters. `lastRawU`/`base` are the caller's time state.
     */
    const tryDecodeMainFrame = (
      type: 'I' | 'P',
      history: FrameHistory,
      lastRawU: number,
      base: number,
    ): { outcome: FrameOutcome; frame?: DecodedMainFrame } => {
      const spec = type === 'I' ? iSpec : pSpec;
      if (spec === null) return { outcome: 'reject' };
      const values = new Array<number>(spec.fields.length).fill(0);
      const result = runDecodeProgram(spec, history, values);
      if (result !== 'ok') return { outcome: result };

      const timeIndex = fieldNames.indexOf('time');
      const rawTime = timeIndex >= 0 ? values[timeIndex] : undefined;
      if (rawTime === undefined) return { outcome: 'reject' };
      const rawU = toUnsigned32(rawTime | 0);
      let nextBase = base;
      if (lastRawU >= 0) {
        if (rawU < lastRawU && lastRawU - rawU < 0x80000000) {
          // time moved backwards: damaged frame (spec validation heuristic).
          return { outcome: 'reject' };
        }
        if (rawU < lastRawU) nextBase += 0x100000000; // documented 32-bit microsecond wrap
      }

      // Spec validation heuristic: the byte after the frame must be a valid
      // frame marker (accepted at the true end of stream).
      const after = stream.byteAt(0);
      if (after === null && !stream.isEnded) return { outcome: 'need-more' };
      if (after !== null && !isFrameMarker(after)) return { outcome: 'reject' };

      return { outcome: 'ok', frame: { values, rawTime: rawTime | 0, rawU, wrapBase: nextBase } };
    };

    /** Commit a validated main frame: history shift, columns, counters. */
    const commitMainFrame = (frame: DecodedMainFrame, type: 'I' | 'P'): void => {
      // An I intraframe resets the predictor pair to its own values (verified
      // against blackbox_decode on real BF 4.5 logs); P frames shift it.
      if (type === 'I') {
        mainHistory.prev1 = frame.values;
        mainHistory.prev2 = frame.values;
      } else {
        mainHistory.prev2 = mainHistory.prev1;
        mainHistory.prev1 = frame.values;
      }
      lastMainFrameTimeRaw = frame.rawTime;
      lastRawTimeU = frame.rawU;
      wrapBase = frame.wrapBase;
      const absoluteUs = wrapBase + frame.rawU;
      if (lastTimeUs !== null) maxTimeStepUs = Math.max(maxTimeStepUs, absoluteUs - lastTimeUs);
      timeColumn.push(absoluteUs);
      for (let index = 0; index < fieldNames.length; index++) {
        const name = fieldNames[index];
        if (name === undefined || name === 'time') continue;
        const column = valueColumns[name];
        const value = frame.values[index];
        if (column === undefined || value === undefined) continue;
        column.push(value);
      }
      totalFrames++;
      if (firstTimeUs === null) firstTimeUs = absoluteUs;
      lastTimeUs = absoluteUs;
      const session = statsAt(sessionStats, sessionIndex);
      observeSessionTime(session, absoluteUs);
      observeSessionValues(session, fieldNames, frame.values);
      if (timeColumn.length >= BATCH_FRAME_COUNT) flushBatch();
    };

    const decodeMainFrame = (type: 'I' | 'P'): FrameOutcome => {
      const result = tryDecodeMainFrame(type, mainHistory, lastRawTimeU, wrapBase);
      if (result.outcome !== 'ok' || result.frame === undefined) return result.outcome;
      commitMainFrame(result.frame, type);
      return 'ok';
    };

    /**
     * Decode one non-main (S/G/H) frame with its own history. Values are
     * decoded and discarded; only frame-sync integrity matters.
     */
    const decodeOtherFrame = (spec: FrameSpec, historyKey: string): FrameOutcome => {
      let history = otherHistory.get(historyKey);
      if (history === undefined) {
        history = {
          prev1: new Array<number>(spec.fields.length).fill(0),
          prev2: new Array<number>(spec.fields.length).fill(0),
        };
        otherHistory.set(historyKey, history);
      }
      const snapshotPrev1 = [...history.prev1];
      const snapshotPrev2 = [...history.prev2];
      const values = new Array<number>(spec.fields.length).fill(0);
      const result = runDecodeProgram(spec, history, values);
      if (result !== 'ok') {
        if (result === 'reject') {
          history.prev1 = snapshotPrev1;
          history.prev2 = snapshotPrev2;
        }
        return result;
      }
      history.prev2 = history.prev1;
      history.prev1 = values;
      // S/G/H frames stay out of session stats: they run at a different rate
      // and would mix units with main-frame columns.
      return 'ok';
    };

    /** Decode one `E` event frame; `session-end` on the end-of-log event. */
    const decodeEventFrame = (): FrameOutcome => {
      // The event type is a single byte (documented), not a varint.
      const eventType = stream.readByte();
      if (eventType === null) return 'need-more';
      switch (eventType) {
        case EVENT_SYNC_BEEP:
        case EVENT_DISARM: {
          const value = stream.readUnsignedVB();
          return typeof value === 'string' ? (value === 'truncated' ? 'need-more' : 'reject') : 'ok';
        }
        case EVENT_INFLIGHT_ADJUSTMENT: {
          const func = stream.readByte();
          if (func === null) return 'need-more';
          if ((func & 0x80) !== 0) {
            // Float payload: 4 bytes. The exact float byte layout is a
            // documented unknown ([VERIFY], ADR-007); only the byte count
            // matters for frame sync here.
            const bytes = stream.readBytes(4);
            return bytes === null ? 'need-more' : 'ok';
          }
          const value = stream.readSignedVB();
          return typeof value === 'string' ? (value === 'truncated' ? 'need-more' : 'reject') : 'ok';
        }
        case EVENT_LOGGING_RESUME:
        case EVENT_FLIGHT_MODE: {
          const first = stream.readUnsignedVB();
          if (typeof first === 'string') return first === 'truncated' ? 'need-more' : 'reject';
          const second = stream.readUnsignedVB();
          return typeof second === 'string' ? (second === 'truncated' ? 'need-more' : 'reject') : 'ok';
        }
        case EVENT_LOG_END: {
          const bytes = stream.readBytes(END_OF_LOG_TEXT.length + 1);
          if (bytes === null) return 'need-more';
          let matches = bytes[END_OF_LOG_TEXT.length] === 0;
          for (let i = 0; matches && i < END_OF_LOG_TEXT.length; i++) {
            if (bytes[i] !== END_OF_LOG_TEXT.charCodeAt(i)) matches = false;
          }
          return matches ? 'session-end' : 'reject';
        }
        default:
          // Unknown event code: the payload shape is not in the log, so the
          // frame length is unknown. Resync at the next intraframe.
          return 'reject';
      }
    };

    const enterResync = (frameKind: string): void => {
      if (!resyncEpisodeOpen) {
        resyncEpisodeOpen = true;
        recordIssue({
          code: 'MALFORMED_FRAME',
          message: `damaged ${frameKind} frame rejected; scanning for the next I intraframe to resynchronize`,
          frameIndex: totalFrames,
        });
      }
    };

    const exitResync = (skippedBytes: number): void => {
      resyncEpisodeOpen = false;
      recordIssue({
        code: 'MALFORMED_FRAME',
        message: `resynchronized on an I intraframe after skipping ${skippedBytes} bytes`,
        frameIndex: totalFrames,
      });
    };

    // ---------- header state ----------

    /**
     * Consume header lines while they parse as printable `H key:value` lines.
     * A non-'H' or non-printable line closes the header block without being
     * consumed (the payload starts there). False when more bytes are needed.
     */
    const pumpHeaders = (): boolean => {
      for (;;) {
        if (stream.available === 0) return false;
        if (terminal !== null) return false;
        const first = stream.byteAt(0);
        if (first === null) return false;
        if (first !== 0x48 /* 'H' */) {
          finishHeaderBlock();
          return terminal === null;
        }
        // Find the newline of the candidate header line without consuming.
        let newlineIndex = -1;
        for (let i = 0; i < Math.min(stream.available, MAX_HEADER_LINE_BYTES); i++) {
          if (stream.byteAt(i) === 0x0a) {
            newlineIndex = i;
            break;
          }
        }
        if (newlineIndex === -1) {
          if (stream.available >= MAX_HEADER_LINE_BYTES) {
            // Not a header line: binary payload right after the headers.
            finishHeaderBlock();
            return terminal === null;
          }
          return false; // need the rest of the line
        }
        const lineLength = newlineIndex + 1;
        let printable = true;
        const bodyEnd = newlineIndex > 0 && stream.byteAt(newlineIndex - 1) === 0x0d ? newlineIndex - 1 : newlineIndex;
        for (let i = 0; i < bodyEnd; i++) {
          const byte = stream.byteAt(i);
          if (byte === null || byte < 0x20 || byte > 0x7e) {
            printable = false;
            break;
          }
        }
        if (!printable) {
          // Binary payload right after the headers.
          finishHeaderBlock();
          return terminal === null;
        }
        const lineBytes = stream.readBytes(lineLength);
        if (lineBytes === null) return false; // unreachable
        if (block.headerLineCount >= MAX_HEADER_LINES) {
          terminal = diag('MALFORMED_HEADER', `header block ${sessionIndex + 1} exceeds ${MAX_HEADER_LINES} lines`, null);
          return false;
        }
        let text = new TextDecoder('utf-8').decode(lineBytes.subarray(0, lineLength - 1));
        if (text.endsWith('\r')) text = text.slice(0, -1);
        const body = text.charCodeAt(1) === 32 /* space */ ? text.slice(2) : text.slice(1);
        const colon = body.indexOf(':');
        if (colon !== -1) {
          const key = body.slice(0, colon).trim();
          if (key !== '') block.headers[key] = body.slice(colon + 1);
        }
        block.headerLineCount++;
      }
    };

    // ---------- frame / resync / scan-session states ----------

    const sessionMarkerBytes = new TextEncoder().encode(LOG_START_MARKER);

    const recordTruncatedFrame = (): void => {
      recordIssue({
        code: 'DROPPED_FRAME',
        message: 'truncated final frame at end of stream dropped',
        frameIndex: null,
      });
    };

    /** Run one frame attempt transactionally; handles shared outcomes. */
    const attemptFrame = (decode: () => FrameOutcome, kind: string): boolean => {
      // Returns true when the state machine should keep pumping.
      const frameStart = stream.mark();
      stream.skip(1);
      const outcome = decode();
      if (outcome === 'need-more') {
        stream.restore(frameStart);
        if (stream.isEnded) {
          recordTruncatedFrame();
          parseFinished = true;
          return false;
        }
        return false;
      }
      if (outcome === 'reject') {
        enterResync(kind);
        state = 'resync';
        return true;
      }
      if (outcome === 'session-end') {
        flushBatch();
        state = 'scan-session';
        return true;
      }
      return true;
    };

    /** Pump frame/resync/scan-session states; false when more bytes are needed. */
    const pumpFrames = (): boolean => {
      for (;;) {
        if (terminal !== null || parseFinished) return false;
        if (state === 'scan-session') {
          const idx = stream.indexOf(sessionMarkerBytes);
          if (idx === -1) {
            if (stream.isEnded) {
              parseFinished = true;
              return false;
            }
            // Keep the last marker.length - 1 bytes for a split marker.
            const skippable = Math.max(0, stream.available - (sessionMarkerBytes.length - 1));
            if (skippable === 0) return false;
            stream.skip(skippable);
            return false;
          }
          if (idx > 0) {
            recordIssue({
              code: 'MALFORMED_FRAME',
              message: `${idx} bytes between sessions ignored (documented: non-Blackbox data between sessions is skipped)`,
              frameIndex: null,
            });
          }
          stream.skip(idx + sessionMarkerBytes.length);
          // Documented limit: a session starts only here, after an End of log
          // event. A truncated session without one is merged into the previous
          // flight's summary.
          sessionIndex++;
          block = { headers: {}, headerLineCount: 0 };
          state = 'headers';
          if (!pumpHeaders()) return false;
          continue;
        }
        if (state === 'resync') {
          let scanned = 0;
          for (;;) {
            const idx = stream.indexOf(new Uint8Array([FRAME_I]));
            if (idx === -1) {
              if (stream.isEnded) {
                // No intraframe anywhere ahead: unreadable tail.
                recordIssue({
                  code: 'DROPPED_FRAME',
                  message: `no resync point found after a damaged frame; ${scanned} trailing bytes unreadable`,
                  frameIndex: totalFrames,
                });
                parseFinished = true;
                return false;
              }
              stream.skip(Math.max(0, stream.available - 1));
              return false;
            }
            stream.skip(idx);
            scanned += idx;
            const candidateStart = stream.mark();
            stream.skip(1);
            const first = tryDecodeMainFrame('I', mainHistory, lastRawTimeU, wrapBase);
            if (first.outcome === 'need-more') {
              stream.restore(candidateStart);
              return false;
            }
            if (first.outcome === 'ok' && first.frame !== undefined) {
              // A bare I marker also occurs inside compressed payload. Confirm
              // the candidate by decoding the next main frame from its
              // tentative history and checking that the time step is plausible.
              const frame = first.frame;
              const afterFirst = stream.mark();
              const nextMarker = stream.byteAt(0);
              // A candidate time must be within one I interval of the last
              // good frame; random payload bytes that happen to be 0x49
              // decode to arbitrary (often huge) absolute times.
              let confirmed = true;
              if (lastRawTimeU >= 0 && maxTimeStepUs > 0 && iIntervalFrames !== null) {
                const gap = frame.wrapBase + frame.rawU - (wrapBase + lastRawTimeU);
                if (gap < 0 || gap > maxTimeStepUs * (iIntervalFrames + 2)) confirmed = false;
              }
              if (confirmed && (nextMarker === FRAME_I || nextMarker === FRAME_P)) {
                stream.skip(1);
                const tentative: FrameHistory = { prev1: frame.values, prev2: mainHistory.prev1 };
                const next = tryDecodeMainFrame(
                  nextMarker === FRAME_I ? 'I' : 'P',
                  tentative,
                  frame.rawU,
                  frame.wrapBase,
                );
                if (next.outcome === 'need-more') {
                  stream.restore(candidateStart);
                  return false;
                }
                if (next.outcome !== 'ok' || next.frame === undefined) {
                  confirmed = false;
                } else {
                  const step = next.frame.wrapBase + next.frame.rawU - (frame.wrapBase + frame.rawU);
                  if (step < 0 || (maxTimeStepUs > 0 && step > maxTimeStepUs * 64)) confirmed = false;
                }
                stream.restore(afterFirst);
              }
              if (confirmed) {
                stream.restore(candidateStart);
                stream.skip(1);
                if (decodeMainFrame('I') === 'ok') {
                  state = 'frames';
                  exitResync(scanned);
                  break;
                }
              }
            }
            // Not a real intraframe: continue scanning after its marker.
            stream.restore(candidateStart);
            stream.skip(1);
            scanned += 1;
            continue;
          }
          continue;
        }
        // state === 'frames'
        const marker = stream.byteAt(0);
        if (marker === null) {
          if (stream.isEnded) {
            parseFinished = true;
            return false;
          }
          return false;
        }
        if (marker === FRAME_I || marker === FRAME_P) {
          const type: 'I' | 'P' = marker === FRAME_I ? 'I' : 'P';
          if (!attemptFrame(() => decodeMainFrame(type), type)) return false;
          continue;
        }
        if (marker === FRAME_S) {
          const spec = sSpec;
          if (spec === null) {
            enterResync('S');
            state = 'resync';
            continue;
          }
          if (!attemptFrame(() => decodeOtherFrame(spec, 'S'), 'S')) return false;
          continue;
        }
        if (marker === FRAME_G || marker === FRAME_H) {
          const spec = marker === FRAME_G ? gSpec : hSpec;
          const kind = marker === FRAME_G ? 'G' : 'H';
          if (spec === null) {
            enterResync(kind);
            state = 'resync';
            continue;
          }
          if (!attemptFrame(() => decodeOtherFrame(spec, kind), kind)) return false;
          continue;
        }
        if (marker === FRAME_E) {
          if (!attemptFrame(decodeEventFrame, 'E')) return false;
          continue;
        }
        // Not a frame marker: mid-payload corruption. Resync at the next I.
        enterResync('unknown-marker');
        state = 'resync';
      }
    };

    // ---------- main streaming loop ----------
    for await (const chunk of input) {
      if (signal !== null && signal.aborted) {
        aborted = true;
        break;
      }
      stream.push(chunk);
      if (state === 'headers') pumpHeaders();
      if (state !== 'headers' && terminal === null) pumpFrames();
      if (emit.length > 0) {
        const out = emit.splice(0);
        for (const event of out) yield event;
      }
      if (terminal !== null || parseFinished) break;
    }
    if (!stream.isEnded) stream.end();
    if (!aborted && terminal === null && !parseFinished) {
      // Final pump at end of stream.
      if (state === 'headers') pumpHeaders();
      if (state !== 'headers' && terminal === null) pumpFrames();
      if (emit.length > 0) {
        const out = emit.splice(0);
        for (const event of out) yield event;
      }
    }

    if (terminal !== null) {
      if (emit.length > 0) {
        const out = emit.splice(0);
        for (const event of out) yield event;
      }
      yield { type: 'error', error: terminal };
      return;
    }

    flushBatch();
    if (emit.length > 0) {
      const out = emit.splice(0);
      for (const event of out) yield event;
    }
    const summary: ParseSummary = {
      totalFrames,
      firstTimeUs,
      lastTimeUs,
      issues,
      sessions: finalizeSessionSummaries(sessionStats),
    };
    yield { type: 'summary', summary };
  }
}
