/**
 * Streaming parser for the text-based Blackbox-like log format used by the
 * PilotTune v0.1 synthetic fixtures (ADR-006). Clean-room design modeled on
 * the public Betaflight text log concept only (interface facts); no code from
 * GPL-3.0 Betaflight sources.
 *
 * Format:
 * - `H key:value` header lines (e.g. `H Firmware revision:Betaflight 4.5.0`,
 *   `H Field names:time,rcCommand[0],...`).
 * - `I v1,v2,...` intra frames with values in declared Field names order,
 *   `time` (integer microseconds) first.
 * - `P`, `E`, `S` lines accepted loosely (counted internally; the summary
 *   contract has no field for them).
 * - `G` and unknown leading characters are skipped with a warning issue.
 * - A later `H` line after frames begins a new session: a new `header` event
 *   is emitted and batches continue with global startIndex. The parse-level
 *   identity anchor stays the FIRST session's header event. A second session
 *   whose firmware family differs from the first is a terminal
 *   VERSION_UNSUPPORTED error carrying the second session's raw version.
 *
 * Invariants (docs/03 section 4): version gate before any column mapping;
 * `header` first on success, `summary` last; a gate failure emits a single
 * terminal `error` and nothing else; columns are discovered from the header,
 * never filled with zeros; `columns[name].length === frameCount` and
 * `timeUs.length === frameCount`; results are invariant to chunk boundaries
 * (including 1-byte chunks).
 */
import { asciiTrim } from './ascii.js';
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

const BATCH_FRAME_COUNT = 1000;
/** Issue list cap so a pathological stream cannot grow the summary without bound. */
const MAX_RECORDED_ISSUES = 1000;
/** Bound pathological header / no-newline inputs (same limits as binary parser). */
const MAX_HEADER_LINE_BYTES = 4096;
const MAX_HEADER_LINES = 512;
const MAX_PENDING_LINE_BYTES = 64 * 1024;

type ParserState = 'header' | 'frames';

interface HeaderBlockState {
  headers: Record<string, string>;
  headerLineCount: number;
}

/**
 * Streaming text Blackbox-like parser behind IBlackboxParser. Holds partial
 * line state across chunks; decoding uses TextDecoder in streaming mode so
 * multi-byte characters split across chunks survive.
 */
export class TextBlackboxParser implements IBlackboxParser {
  async *parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent> {
    const signal = options?.signal ?? null;
    const decoder = new TextDecoder('utf-8');
    let pending = ''; // partial line carried across chunks

    let state: ParserState = 'header';
    let sessionIndex = 0;
    let block: HeaderBlockState = { headers: {}, headerLineCount: 0 };
    let firstFamily: BetaflightFamily | null = null;

    let fieldNames: string[] = [];
    let timeColumn: number[] = [];
    let valueColumns: Record<string, number[]> = {};
    let batchStartIndex = 0;
    // Mirrors `state === 'frames'`; explicit flag because closure assignments
    // to `state` are invisible to control-flow narrowing at the EOF section.
    let inFrames = false;

    let totalFrames = 0;
    let firstTimeUs: number | null = null;
    let lastTimeUs: number | null = null;
    const sessionStats: Array<MutableSessionStats | undefined> = [];
    const issues: ParseIssue[] = [];
    let issueListTruncated = false;
    let lineNumber = 0;

    const emit: ParseEvent[] = [];
    let terminal: BlackboxParseDiagnostic | null = null;
    let aborted = false;

    const diag = (
      code: BlackboxParseDiagnostic['code'],
      message: string,
      rawVersion: string | null,
    ): BlackboxParseDiagnostic => ({ code, message, rawVersion });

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

    /** Gate the closed header block; on success push a `header` event. */
    const finishHeaderBlock = (): void => {
      const versionValue = block.headers['Firmware revision'];
      if (versionValue === undefined) {
        // Gate-first: a closed header block without a version line is a
        // missing version. A NEW SESSION block that lacks the version line
        // is structurally malformed (the version line is what opens it).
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
        // Multi-session rule: the whole file must be one firmware family.
        terminal = diag(
          'VERSION_UNSUPPORTED',
          `session ${sessionIndex + 1} firmware ${gate.version.raw} (family ${gate.version.family}) does not match the first session family ${firstFamily}`,
          gate.version.raw,
        );
        return;
      }
      if (sessionIndex === 0) firstFamily = gate.version.family;

      const fieldNamesValue = block.headers['Field names'];
      if (fieldNamesValue === undefined) {
        terminal = diag('MALFORMED_HEADER', `header block ${sessionIndex + 1} has no 'Field names' line`, null);
        return;
      }
      const names = fieldNamesValue.split(',').map((name) => asciiTrim(name));
      if (names.length === 0 || names.some((name) => name === '')) {
        terminal = diag('MALFORMED_HEADER', `'Field names' is empty or contains an empty name`, null);
        return;
      }
      if (names[0] !== 'time') {
        terminal = diag('MALFORMED_HEADER', `'time' must be the first declared field name`, null);
        return;
      }
      if (new Set(names).size !== names.length) {
        terminal = diag('MALFORMED_HEADER', `'Field names' contains duplicate names`, null);
        return;
      }

      const header: BlackboxLogHeader = {
        sessionIndex,
        version: gate.version,
        rawVersion: versionValue,
        identity: identityFromHeaders(block.headers),
        firmwareName: nullishHeader(block.headers, 'Product'),
        boardInfo: nullishHeader(block.headers, 'board_info'),
        rawHeaders: { ...block.headers },
        fieldNames: names,
      };
      emit.push({ type: 'header', header });
      state = 'frames';
      inFrames = true;

      fieldNames = names;
      timeColumn = [];
      valueColumns = {};
      for (let i = 1; i < names.length; i++) {
        valueColumns[names[i] ?? ''] = [];
      }
      batchStartIndex = totalFrames;
    };

    const processIntraFrame = (lineRaw: string): void => {
      const body = lineRaw.charCodeAt(1) === 32 /* space */ ? lineRaw.slice(2) : lineRaw.slice(1);
      const tokens = body.split(',');
      if (tokens.length !== fieldNames.length) {
        recordIssue({
          code: 'MALFORMED_FRAME',
          message: `I frame at line ${lineNumber} has ${tokens.length} values, expected ${fieldNames.length}; frame skipped`,
          frameIndex: totalFrames,
        });
        return;
      }
      const values: number[] = [];
      for (const token of tokens) {
        const value = Number(asciiTrim(token));
        if (!Number.isFinite(value)) {
          recordIssue({
            code: 'MALFORMED_FRAME',
            message: `I frame at line ${lineNumber} has a non-finite value (${JSON.stringify(token)}); frame skipped`,
            frameIndex: totalFrames,
          });
          return;
        }
        values.push(value);
      }
      const timeUs = values.at(0);
      if (timeUs === undefined) return; // unreachable: fieldNames is non-empty
      timeColumn.push(timeUs);
      for (let i = 1; i < fieldNames.length; i++) {
        const name = fieldNames[i];
        const column = name === undefined ? undefined : valueColumns[name];
        const value = values.at(i);
        // Unreachable after the arity check; guards noUncheckedIndexedAccess
        // without ever replacing a finite zero with a default.
        if (column === undefined || value === undefined) continue;
        column.push(value);
      }
      totalFrames++;
      if (firstTimeUs === null) firstTimeUs = timeUs;
      lastTimeUs = timeUs;
      const session = statsAt(sessionStats, sessionIndex);
      observeSessionTime(session, timeUs);
      observeSessionValues(session, fieldNames, values);
      if (timeColumn.length >= BATCH_FRAME_COUNT) flushBatch();
    };

    const processLine = (lineRaw: string): void => {
      if (lineRaw === '') return; // blank lines tolerated
      lineNumber++;
      const lead = lineRaw.charCodeAt(0);
      if (lead === 72 /* 'H' */) {
        if (lineRaw.length > MAX_HEADER_LINE_BYTES) {
          terminal = diag(
            'MALFORMED_HEADER',
            `header line ${lineNumber} exceeds ${MAX_HEADER_LINE_BYTES} bytes`,
            null,
          );
          return;
        }
        if (state === 'frames') {
          // Any H line after frames starts a new session's header block.
          flushBatch();
          sessionIndex++;
          block = { headers: {}, headerLineCount: 0 };
          state = 'header';
          inFrames = false;
        }
        if (block.headerLineCount >= MAX_HEADER_LINES) {
          terminal = diag(
            'MALFORMED_HEADER',
            `header block ${sessionIndex + 1} exceeds ${MAX_HEADER_LINES} lines`,
            null,
          );
          return;
        }
        const colon = lineRaw.indexOf(':', 1);
        if (colon === -1) {
          recordIssue({
            code: 'MALFORMED_FRAME',
            message: `header line ${lineNumber} has no ':' separator; ignored`,
            frameIndex: null,
          });
          return;
        }
        const key = asciiTrim(lineRaw.slice(1, colon));
        if (key === '') return;
        block.headers[key] = lineRaw.slice(colon + 1);
        block.headerLineCount++;
        return;
      }
      if (state === 'header') {
        // First non-header line closes the header block; gate before mapping.
        finishHeaderBlock();
        if (terminal !== null) return;
      }
      if (lead === 73 /* 'I' */) {
        processIntraFrame(lineRaw);
        return;
      }
      if (lead === 80 /* 'P' */ || lead === 69 /* 'E' */ || lead === 83 /* 'S' */) {
        // Loose acceptance: counted, first raw token kept; the ParseSummary
        // contract has no field for these, so nothing is exposed.
        return;
      }
      if (lead === 71 /* 'G' */) {
        // Design choice (documented): the ParseIssue union has no dedicated
        // code for a known-but-unsupported frame type, so G frames are
        // skipped with MALFORMED_FRAME and an explicit message.
        recordIssue({
          code: 'MALFORMED_FRAME',
          message: `GPS 'G' frame at line ${lineNumber} skipped: not part of the v0.1 columnar layout`,
          frameIndex: null,
        });
        return;
      }
      recordIssue({
        code: 'MALFORMED_FRAME',
        message: `unknown line type at line ${lineNumber} skipped: ${JSON.stringify(lineRaw.slice(0, 12))}`,
        frameIndex: null,
      });
    };

    // ---------- main streaming loop ----------
    for await (const chunk of input) {
      if (signal !== null && signal.aborted) {
        aborted = true;
        break;
      }
      const decoded = decoder.decode(chunk, { stream: true });
      if (decoded !== '') {
        if (pending.length + decoded.length > MAX_PENDING_LINE_BYTES && !decoded.includes('\n')) {
          terminal = diag(
            'MALFORMED_HEADER',
            `line exceeds ${MAX_PENDING_LINE_BYTES} bytes without a newline`,
            null,
          );
          break;
        }
        pending += decoded;
      }
      const newline = pending.lastIndexOf('\n');
      if (newline !== -1) {
        const complete = pending.slice(0, newline + 1);
        pending = pending.slice(newline + 1);
        let lineStart = 0;
        for (let i = 0; i < complete.length; i++) {
          if (complete.charCodeAt(i) === 10 /* \n */) {
            let end = i;
            if (end > lineStart && complete.charCodeAt(end - 1) === 13 /* \r */) end--;
            processLine(complete.slice(lineStart, end));
            lineStart = i + 1;
            if (terminal !== null) break;
          }
        }
        if (terminal !== null) break;
        if (pending.length > MAX_PENDING_LINE_BYTES) {
          terminal = diag(
            'MALFORMED_HEADER',
            `line exceeds ${MAX_PENDING_LINE_BYTES} bytes without a newline`,
            null,
          );
          break;
        }
      }
      if (emit.length > 0) {
        const out = emit.splice(0);
        for (const event of out) yield event;
      }
    }

    const decodedTail = decoder.decode();
    if (decodedTail !== '') pending += decodedTail;
    if (pending.length > MAX_PENDING_LINE_BYTES && terminal === null && !aborted) {
      terminal = diag(
        'MALFORMED_HEADER',
        `line exceeds ${MAX_PENDING_LINE_BYTES} bytes without a newline`,
        null,
      );
    }

    if (terminal !== null) {
      // Yield events accumulated before the terminal error (for example the
      // first session's header) so no batch ever follows an error but prior
      // events are not lost when the error hits mid-chunk.
      if (emit.length > 0) {
        const out = emit.splice(0);
        for (const event of out) yield event;
      }
      yield { type: 'error', error: terminal };
      return;
    }

    if (state === 'header' && !aborted) {
      if (pending !== '' && block.headers['Firmware revision'] === undefined && block.headerLineCount > 0) {
        // Cut in the middle of a header block before any version line.
        terminal = diag(
          'MALFORMED_HEADER',
          'stream ended inside a header block before a firmware version was found',
          null,
        );
        yield { type: 'error', error: terminal };
        return;
      }
      finishHeaderBlock();
      if (terminal !== null) {
        yield { type: 'error', error: terminal };
        return;
      }
    }

    if (!aborted && pending !== '' && inFrames) {
      // Truncated tail: keep the frames before the cut; warn, not fatal.
      recordIssue({
        code: 'DROPPED_FRAME',
        message: `truncated final line at end of stream dropped (line ${lineNumber + 1})`,
        frameIndex: null,
      });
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

function nullishHeader(headers: Record<string, string>, key: string): string | null {
  const value = headers[key];
  // Only the empty string is treated as absent; "0" and other values are data.
  return value === undefined || value === '' ? null : value;
}

function identityFromHeaders(headers: Record<string, string>): CraftIdentity {
  return {
    craftName: nullishHeader(headers, 'craft_name'),
    buildDate: nullishHeader(headers, 'build_date'),
    gitHash: nullishHeader(headers, 'git_hash'),
  };
}
