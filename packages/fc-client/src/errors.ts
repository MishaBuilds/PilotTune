/**
 * Stable error surface for the v0.2 FC client.
 *
 * Every failure path in this package maps to one of these codes so the UI can
 * show an honest status instead of a raw browser exception.
 */
export type FcClientErrorCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'DISCONNECTED'
  | 'TIMEOUT'
  | 'PROTOCOL_ERROR'
  | 'BACKUP_REQUIRED'
  | 'WRITE_FAILED';

export class FcClientError extends Error {
  readonly code: FcClientErrorCode;
  readonly detail: string | null;

  constructor(code: FcClientErrorCode, message: string, detail: string | null = null) {
    super(message);
    this.name = 'FcClientError';
    this.code = code;
    this.detail = detail;
  }
}
