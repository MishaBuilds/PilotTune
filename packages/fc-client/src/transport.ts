/**
 * Injectable serial transport plus the WebSerial edge adapter.
 *
 * Everything above this file is pure logic over `SerialTransport`, so the
 * whole client is testable with an in-memory mock and no flight controller.
 * No WebSerial global is touched here: callers pass a structural
 * `navigatorLike` object.
 */
import { FcClientError } from './errors.js';

export interface SerialReadResult {
  readonly value: Uint8Array | null;
  readonly done: boolean;
}

export interface SerialReaderLike {
  read(): Promise<SerialReadResult>;
  cancel(): Promise<void>;
  releaseLock(): void;
}

export interface SerialWriterLike {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  releaseLock(): void;
}

export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: { getReader(): SerialReaderLike } | null;
  readonly writable: { getWriter(): SerialWriterLike } | null;
}

export interface SerialLike {
  requestPort(options?: unknown): Promise<SerialPortLike>;
  getPorts?(): Promise<readonly SerialPortLike[]>;
}

export interface NavigatorWithSerial {
  readonly serial?: SerialLike | undefined;
}

/**
 * A transport is one open serial connection. `read` resolves with the next
 * chunk, or null when the FC closed the port.
 */
export interface SerialTransport {
  open(): Promise<void>;
  close(): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  read(): Promise<Uint8Array | null>;
}

/** Structural feature detection: no WebSerial types are required in lib.dom. */
export function isWebSerialSupported(navigatorLike: NavigatorWithSerial | undefined): boolean {
  return navigatorLike?.serial !== undefined && navigatorLike.serial !== null;
}

export const DEFAULT_BAUD_RATE = 115200;

export class WebSerialTransport implements SerialTransport {
  private readonly port: SerialPortLike;
  private readonly baudRate: number;
  private reader: SerialReaderLike | null = null;
  private writer: SerialWriterLike | null = null;

  constructor(port: SerialPortLike, baudRate: number = DEFAULT_BAUD_RATE) {
    this.port = port;
    this.baudRate = baudRate;
  }

  async open(): Promise<void> {
    try {
      await this.port.open({ baudRate: this.baudRate });
    } catch (error) {
      throw openError(error);
    }
    this.reader = this.port.readable?.getReader() ?? null;
    this.writer = this.port.writable?.getWriter() ?? null;
    if (this.reader === null || this.writer === null) {
      await this.close();
      throw new FcClientError('DISCONNECTED', 'Serial port opened without readable/writable streams');
    }
  }

  async write(data: Uint8Array): Promise<void> {
    const writer = this.writer;
    if (writer === null) throw new FcClientError('DISCONNECTED', 'Serial port is not open');
    try {
      await writer.write(data);
    } catch (error) {
      throw new FcClientError('DISCONNECTED', 'Serial write failed', String(error));
    }
  }

  async read(): Promise<Uint8Array | null> {
    const reader = this.reader;
    if (reader === null) throw new FcClientError('DISCONNECTED', 'Serial port is not open');
    try {
      const result = await reader.read();
      return result.done ? null : result.value;
    } catch (error) {
      throw new FcClientError('DISCONNECTED', 'Serial read failed', String(error));
    }
  }

  async close(): Promise<void> {
    try {
      await this.reader?.cancel().catch(() => undefined);
    } finally {
      this.reader?.releaseLock();
      this.reader = null;
      this.writer?.releaseLock();
      this.writer = null;
      await this.port.close().catch(() => undefined);
    }
  }
}

function openError(error: unknown): FcClientError {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  if (name === 'SecurityError' || name === 'NotAllowedError' || name === 'NotFoundError') {
    return new FcClientError('PERMISSION_DENIED', 'Serial access was denied or no port was selected', message);
  }
  return new FcClientError('DISCONNECTED', 'Could not open the serial port', message);
}

/**
 * Ask the browser for a port and wrap it. The picker must be called from a
 * user gesture; cancelling it maps to PERMISSION_DENIED.
 */
export async function requestWebSerialTransport(
  navigatorLike: NavigatorWithSerial | undefined,
  options: { baudRate?: number; requestOptions?: unknown } = {},
): Promise<WebSerialTransport> {
  const serial = navigatorLike?.serial;
  if (serial === undefined || serial === null) {
    throw new FcClientError('UNSUPPORTED', 'WebSerial is not available in this browser');
  }
  let port: SerialPortLike;
  try {
    port = await serial.requestPort(options.requestOptions);
  } catch (error) {
    throw openError(error);
  }
  return new WebSerialTransport(port, options.baudRate ?? DEFAULT_BAUD_RATE);
}
