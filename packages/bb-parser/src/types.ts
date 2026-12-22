/**
 * Contract types mirrored from docs/03-DATA-CONTRACTS.md sections 1-4.1.
 * The document is the source of truth; these shapes must stay in sync with it.
 * Zero rule: `0` is a valid value everywhere; absence is `null`, never a default.
 */

// ---------- Section 0: conventions ----------

/** Exactly 64 lowercase hex characters. */
export type Sha256Hex = string;

// ---------- Section 1: firmware version gate ----------

export type BetaflightFamily = '4.5' | '2025.12' | '2026.12+';

export interface BetaflightVersion {
  readonly family: BetaflightFamily;
  readonly raw: string; // exact version text found in the backup or log header
  readonly major: number;
  readonly minor: number;
  readonly patch: number | null;
}

export type VersionGateErrorCode =
  | 'VERSION_HEADER_MISSING'
  | 'VERSION_UNPARSEABLE'
  | 'VERSION_UNSUPPORTED';

export type VersionGateResult =
  | { readonly ok: true; readonly version: BetaflightVersion }
  | {
      readonly ok: false;
      readonly code: VersionGateErrorCode;
      readonly rawVersion: string | null;
    };

// ---------- Section 2: raw CLI snapshot ----------

export type CliBackupKind = 'diff-all' | 'dump' | 'unknown';

export interface RawCliLine {
  readonly lineNumber: number; // 1-based
  readonly raw: string; // exact line content without the line terminator
}

export interface CraftIdentity {
  readonly craftName: string | null;
  readonly buildDate: string | null;
  readonly gitHash: string | null;
}

/**
 * Version-agnostic snapshot. It is created before the version gate and keeps
 * the raw text even when the version is unsupported.
 */
export interface RawCliSnapshot {
  readonly kind: CliBackupKind;
  readonly rawText: string; // verbatim source text, line endings preserved
  readonly sha256: Sha256Hex; // SHA-256 of UTF-8 bytes of rawText
  readonly lines: readonly RawCliLine[];
  readonly rawVersion: string | null;
  readonly identity: CraftIdentity;
  readonly boardName: string | null;
}

/**
 * A diff all snapshot after the version gate accepted its firmware.
 * Only RawCliBackup may be passed to versioned adapters or a write plan.
 */
export interface RawCliBackup extends RawCliSnapshot {
  readonly kind: 'diff-all';
  readonly version: BetaflightVersion;
}

export type CliValue =
  | { readonly kind: 'number'; readonly raw: string; readonly value: number }
  | { readonly kind: 'enum'; readonly raw: string; readonly value: string }
  | { readonly kind: 'boolean'; readonly raw: string; readonly value: boolean }
  | { readonly kind: 'string'; readonly raw: string; readonly value: string };

export interface ParsedCliSetting {
  readonly key: string;
  readonly rawValue: string;
  readonly value: CliValue;
  readonly lineNumber: number;
  readonly rawLine: string;
}

// ---------- Section 3: same-session gate ----------

export type IdentityField = 'craftName' | 'buildDate' | 'gitHash';

export interface IdentityFieldCheck {
  readonly field: IdentityField;
  readonly backupValue: string | null;
  readonly logValue: string | null;
  readonly match: boolean | null; // null when either side is missing
}

export type SameSessionStatus =
  | 'verified'
  | 'mismatch'
  | 'insufficient-identity'
  | 'firmware-mismatch'
  | 'missing-backup'
  | 'not-applicable-stick-first';

export interface SameSessionCheck {
  readonly status: SameSessionStatus;
  readonly backupSha256: Sha256Hex | null;
  readonly backupFirmware: BetaflightFamily | null;
  readonly logFirmware: BetaflightFamily | null;
  readonly fields: readonly IdentityFieldCheck[];
  /** True only for status === 'verified'. Always false for Stick-First. */
  readonly pairVerified: boolean;
}

// ---------- Section 4: Blackbox parsing ----------

export interface BlackboxLogHeader {
  readonly version: BetaflightVersion;
  readonly rawVersion: string;
  readonly identity: CraftIdentity;
  readonly firmwareName: string | null;
  readonly boardInfo: string | null;
  readonly rawHeaders: Readonly<Record<string, string>>;
  readonly fieldNames: readonly string[]; // discovered names, not assumed
}

export interface BlackboxFrameBatch {
  readonly startIndex: number;
  readonly frameCount: number;
  readonly timeUs: Float64Array;
  /** Raw column names discovered from the gated header. Column arrays are transferable. */
  readonly columns: Readonly<Record<string, Float64Array>>;
}

export interface ParseIssue {
  readonly code:
    | 'DROPPED_FRAME'
    | 'MALFORMED_FRAME'
    | 'UNKNOWN_COLUMN'
    | 'MISSING_COLUMN'
    | 'UNSUPPORTED_FIELD_LAYOUT';
  readonly message: string;
  readonly frameIndex: number | null;
}

export interface ParseSummary {
  readonly totalFrames: number;
  readonly firstTimeUs: number | null;
  readonly lastTimeUs: number | null;
  readonly issues: readonly ParseIssue[];
}

export interface ParseOptions {
  readonly signal?: AbortSignal;
}

export interface BlackboxParseDiagnostic {
  readonly code:
    | 'VERSION_HEADER_MISSING'
    | 'VERSION_UNPARSEABLE'
    | 'VERSION_UNSUPPORTED'
    | 'MALFORMED_HEADER'
    | 'TRUNCATED_STREAM'
    | 'FIELD_MAPPING_UNAVAILABLE';
  readonly message: string;
  readonly rawVersion: string | null;
}

export type ParseEvent =
  | { readonly type: 'header'; readonly header: BlackboxLogHeader }
  | { readonly type: 'batch'; readonly batch: BlackboxFrameBatch }
  | { readonly type: 'summary'; readonly summary: ParseSummary }
  | { readonly type: 'error'; readonly error: BlackboxParseDiagnostic };

export interface IBlackboxParser {
  parse(
    input: AsyncIterable<Uint8Array>,
    options?: ParseOptions,
  ): AsyncIterable<ParseEvent>;
}

// ---------- Section 4.1: Worker protocol ----------

export type ParserWorkerRequest =
  | { readonly type: 'start'; readonly options: ParseOptions }
  | { readonly type: 'chunk'; readonly sequence: number; readonly buffer: ArrayBuffer }
  | { readonly type: 'end' }
  | { readonly type: 'cancel' };

export type ParserWorkerResponse =
  | { readonly type: 'event'; readonly event: ParseEvent }
  | { readonly type: 'ack'; readonly sequence: number }
  | { readonly type: 'error'; readonly error: BlackboxParseDiagnostic };
