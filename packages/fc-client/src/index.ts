/**
 * v0.2 flight-controller boundary: WebSerial MSP v1 metadata reads and
 * guarded CLI access, behind an injectable transport.
 *
 * Experimental: the transport is unit-tested on mocks only. WebSerial on a
 * real flight controller is not validated yet.
 */
export {
  FcClientError,
  type FcClientErrorCode,
} from './errors.js';
export {
  encodeMspV1,
  MspV1Parser,
  MSP_COMMANDS,
  MSP_V1_REQUEST_PREFIX,
  MSP_V1_RESPONSE_PREFIX,
  type MspFrame,
} from './msp.js';
export {
  DEFAULT_BAUD_RATE,
  isWebSerialSupported,
  requestWebSerialTransport,
  WebSerialTransport,
  type NavigatorWithSerial,
  type SerialLike,
  type SerialPortLike,
  type SerialTransport,
} from './transport.js';
export {
  FcClient,
  type BackupConfirmation,
  type CliBackupRead,
  type CliBatchResult,
  type CliCommandResponse,
  type FcClientOptions,
  type FcMetadata,
  type FcStatus,
  type SaveResult,
} from './client.js';

export const FC_CLIENT_PACKAGE = '@pilottune/fc-client' as const;
export const FC_CLIENT_AVAILABLE = true as const;
/** Honest UI badge: mock-tested only, no real FC validation yet. */
export const FC_CLIENT_EXPERIMENTAL = true as const;
