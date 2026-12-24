/**
 * @pilottune/bb-parser public surface.
 *
 * PR-1: firmware version gate, raw CLI snapshot / `diff all` parsing,
 * same-session matching, streaming text Blackbox-like log parser, and the
 * parser Worker protocol pieces (docs/03-DATA-CONTRACTS.md sections 1-4.1).
 */
export const BB_PARSER_PACKAGE = '@pilottune/bb-parser' as const;

export type {
  BetaflightFamily,
  BetaflightVersion,
  VersionGateErrorCode,
  VersionGateResult,
  CliBackupKind,
  RawCliLine,
  CraftIdentity,
  RawCliSnapshot,
  RawCliBackup,
  CliValue,
  ParsedCliSetting,
  IdentityField,
  IdentityFieldCheck,
  SameSessionStatus,
  SameSessionCheck,
  BlackboxLogHeader,
  BlackboxFrameBatch,
  BlackboxSessionSummary,
  ParseIssue,
  ParseSummary,
  ParseOptions,
  BlackboxParseDiagnostic,
  ParseEvent,
  IBlackboxParser,
  ParserWorkerRequest,
  ParserWorkerResponse,
} from './types.js';

export type { VersionNumbers } from './version-gate.js';
export {
  familyForVersion,
  firstVersionToken,
  gateVersion,
  parseBetaflightVersion,
  parseVersionNumbers,
} from './version-gate.js';

export { digestSha256Hex } from './sha256.js';

export {
  findCliSetting,
  gateCliSnapshot,
  parseCliSettings,
  parseCliSnapshot,
  parseCliValue,
  splitRawLines,
} from './cli-snapshot.js';
export type { GatedCliBackup } from './cli-snapshot.js';

export { matchSameSession, stickFirstSameSession } from './same-session.js';
export type { LogIdentitySource } from './same-session.js';

export { TextBlackboxParser } from './text-parser.js';

export { BinaryBlackboxParser } from './binary-parser.js';
export type { FrameOutcome } from './binary-parser.js';

export { AutoDetectBlackboxParser } from './auto-parser.js';

export {
  ByteStream,
  isFrameMarker,
  signExtend,
  wrap32,
  toUnsigned32,
  zigzagDecode,
  LOG_START_MARKER,
  END_OF_LOG_TEXT,
  FRAME_E,
  FRAME_G,
  FRAME_H,
  FRAME_I,
  FRAME_P,
  FRAME_S,
} from './binary-format.js';
export type { VarIntResult } from './binary-format.js';

export {
  createParserWorkerHandler,
  DEFAULT_MAX_RETAINED_BATCH_BYTES,
  MAX_UNACKED_CHUNKS,
  ParserWorkerDriver,
} from './worker.js';
export type {
  ParserWorkerDriverOptions,
  ParserWorkerHandler,
  ParserWorkerPort,
  ParserWorkerRunResult,
  PostResponseFn,
} from './worker.js';