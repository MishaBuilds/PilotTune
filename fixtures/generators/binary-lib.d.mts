/**
 * Type declarations for the binary fixture encoder library
 * (fixtures/generators/binary-lib.mjs). The library itself is plain ESM
 * JavaScript so both Node generators and Vitest tests can import it.
 */

export const ENC: {
  readonly SIGNED_VB: number;
  readonly UNSIGNED_VB: number;
  readonly NEG_14BIT: number;
  readonly TAG8_8SVB: number;
  readonly TAG2_3S32: number;
  readonly TAG8_4S16: number;
  readonly NULL: number;
};

export const PRED: {
  readonly ZERO: number;
  readonly PREVIOUS: number;
  readonly STRAIGHT_LINE: number;
  readonly AVERAGE_2: number;
  readonly MINTHROTTLE: number;
  readonly MOTOR_0: number;
  readonly INC: number;
  readonly HOME_COORD: number;
  readonly P1500: number;
  readonly VBATREF: number;
  readonly LAST_MAIN_FRAME_TIME: number;
  readonly MINMOTOR: number;
};

export const FRAME_MARKER: {
  readonly I: number;
  readonly P: number;
  readonly S: number;
  readonly G: number;
  readonly H: number;
  readonly E: number;
};

export const EVENT: {
  readonly SYNC_BEEP: number;
  readonly INFLIGHT_ADJUSTMENT: number;
  readonly LOGGING_RESUME: number;
  readonly DISARM: number;
  readonly FLIGHT_MODE: number;
  readonly LOG_END: number;
};

export const LOG_START_MARKER: string;

export function writeUnsignedVB(value: number): number[];
export function writeSignedVB(value: number): number[];
export function writeNeg14Bit(value: number): number[];
export function writeTag8_8Svb(deltas: number[]): number[];
export function writeTag2_3S32(deltas: number[]): number[];
export function writeTag8_4S16(deltas: number[]): number[];

export interface FieldDecl {
  readonly name: string;
  readonly signed: boolean;
}

export interface SessionConstants {
  readonly minthrottle?: number;
  readonly vbatref?: number;
  readonly motorOutputLow?: number;
  readonly motorOutputHigh?: number;
}

export interface SessionOptions {
  readonly fields: FieldDecl[];
  readonly iPredictors: number[];
  readonly iEncodings: number[];
  readonly pPredictors: number[];
  readonly pEncodings: number[];
  readonly constants?: SessionConstants;
}

export class BinaryLogSession {
  constructor(options: SessionOptions);
  encodeMainFrame(type: 'I' | 'P', values: number[]): number[];
}

export interface HeaderLinesOptions {
  readonly extraHeaders?: string[];
  readonly fields: FieldDecl[];
  readonly iSigned: number[];
  readonly iPredictors: number[];
  readonly iEncodings: number[];
  readonly pPredictors: number[];
  readonly pEncodings: number[];
}

export function headerLines(options: HeaderLinesOptions): string[];

export function endOfLogFrame(): number[];
export function syncBeepFrame(timeUs: number): number[];
export function sha256Hex(bytes: Uint8Array): string;

export interface ModernFieldLayout {
  readonly fields: FieldDecl[];
  readonly iSigned: number[];
  readonly iPredictors: number[];
  readonly iEncodings: number[];
  readonly pPredictors: number[];
  readonly pEncodings: number[];
}

export function modernFieldLayout(): ModernFieldLayout;

export interface SynthState {
  rcRoll: number;
  rcPitch: number;
  rcYaw: number;
  rcThrottle: number;
  spRoll: number;
  spPitch: number;
  spYaw: number;
}

export function synthFrameValues(
  state: SynthState,
  iteration: number,
  dtUs: number,
  rxEvery: number,
  rnd: () => number,
): Record<string, number>;

export function mulberry32(seed: number): () => number;
