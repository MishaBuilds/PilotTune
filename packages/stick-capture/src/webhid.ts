/**
 * Minimal WebHID stick-capture adapter behind the existing
 * `WebHidStickAdapter` seam.
 *
 * The adapter is device-agnostic: it never filters on one VID/PID. The user
 * picks any HID device in the browser picker (EdgeTX radios, RadioMaster,
 * Jumper, ...), and the report-to-axes mapping stays injectable because the
 * HID report layout is device-specific ([VERIFY] V-5). The default parser
 * reads four little-endian signed 16-bit axes (roll, pitch, yaw, throttle).
 *
 * No WebHID global is touched here: callers pass a `HidLike` object (the
 * browser's `navigator.hid`), so every branch is unit-testable on mocks.
 */
import type { QuadStickFrame } from './types.js';
import type { WebHidStickAdapter } from './capture.js';

export interface HidInputReport {
  readonly reportId: number;
  readonly data: DataView;
}

export interface HidDeviceFilter {
  readonly vendorId?: number;
  readonly productId?: number;
  readonly usagePage?: number;
  readonly usage?: number;
}

export interface HidDeviceLike {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName?: string;
  open(): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: 'inputreport' | 'disconnect', listener: (event: Event) => void): void;
  removeEventListener(type: 'inputreport' | 'disconnect', listener: (event: Event) => void): void;
}

export interface HidLike {
  getDevices(): Promise<readonly HidDeviceLike[]>;
  requestDevice(options: {
    readonly filters: readonly HidDeviceFilter[];
    readonly exclusionFilters?: readonly HidDeviceFilter[];
  }): Promise<readonly HidDeviceLike[]>;
}

/** Structural feature detection: no WebHID types are required in lib.dom. */
export function isWebHidSupported(navigatorLike: { readonly hid?: unknown } | undefined): boolean {
  return navigatorLike !== undefined && navigatorLike.hid !== undefined && navigatorLike.hid !== null;
}

export type WebHidErrorCode =
  | 'UNSUPPORTED'
  | 'NO_DEVICE'
  | 'PERMISSION_DENIED'
  | 'OPEN_FAILED';

export class WebHidError extends Error {
  readonly code: WebHidErrorCode;

  constructor(code: WebHidErrorCode, message: string) {
    super(message);
    this.name = 'WebHidError';
    this.code = code;
  }
}

export type WebHidStatus = 'closed' | 'open' | 'disconnected' | 'denied' | 'unsupported';

export interface WebHidStickCapture extends WebHidStickAdapter {
  readonly status: WebHidStatus;
  readonly deviceLabel: string | null;
}

export interface WebHidCaptureOptions {
  /** `navigator.hid`, or null when the browser has no WebHID. */
  readonly hid: HidLike | null;
  /** Device picker options; defaults to an empty filter list (all devices). */
  readonly requestOptions?: {
    readonly filters: readonly HidDeviceFilter[];
    readonly exclusionFilters?: readonly HidDeviceFilter[];
  };
  /** Device-specific report parser; defaults to four signed 16-bit axes. */
  readonly parseReport?: (report: HidInputReport) => QuadStickFrame | null;
  /** Called on every status change (open, disconnect, denial, close). */
  readonly onStatus?: (status: WebHidStatus) => void;
}

/**
 * Default report parser: four little-endian signed 16-bit axes.
 * roll/pitch/yaw map to -1..1, throttle to 0..1. Returns null when the
 * report is too short or a value is not finite. Device layouts that differ
 * must inject their own parser; nothing is guessed from the report ID.
 */
export function parseSigned16AxisReport(report: HidInputReport): QuadStickFrame | null {
  const data = report.data;
  if (data.byteLength < 8) return null;
  const zero = (value: number): number => (value === 0 ? 0 : value);
  const roll = zero(data.getInt16(0, true) / 32767);
  const pitch = zero(-data.getInt16(2, true) / 32767);
  const yaw = zero(data.getInt16(4, true) / 32767);
  const throttleRaw = data.getInt16(6, true) / 32767;
  const throttle = zero((throttleRaw + 1) / 2);
  if (![roll, pitch, yaw, throttle].every((value) => Number.isFinite(value))) return null;
  return { roll, pitch, yaw, throttle };
}

interface HidInputReportEventLike extends Event {
  readonly reportId: number;
  readonly data: DataView;
}

/**
 * Create a WebHID capture. `open()` asks the browser for a device (user
 * gesture required by the WebHID spec), opens it, and starts listening.
 * Disconnect and permission denial are reported as explicit statuses, never
 * silent failures.
 */
export function createWebHidStickCapture(options: WebHidCaptureOptions): WebHidStickCapture {
  const parseReport = options.parseReport ?? parseSigned16AxisReport;
  let status: WebHidStatus = options.hid === null ? 'unsupported' : 'closed';
  let device: HidDeviceLike | null = null;
  let latest: QuadStickFrame | null = null;

  const setStatus = (next: WebHidStatus): void => {
    status = next;
    options.onStatus?.(next);
  };

  const onInputReport = (event: Event): void => {
    const report = event as HidInputReportEventLike;
    const frame = parseReport({ reportId: report.reportId, data: report.data });
    if (frame !== null) latest = frame;
  };

  const onDisconnect = (): void => {
    latest = null;
    device = null;
    setStatus('disconnected');
  };

  const detach = (): void => {
    if (device === null) return;
    device.removeEventListener('inputreport', onInputReport);
    device.removeEventListener('disconnect', onDisconnect);
  };

  return {
    get status(): WebHidStatus {
      return status;
    },
    get deviceLabel(): string | null {
      if (device === null) return null;
      return device.productName ?? `HID ${device.vendorId.toString(16)}:${device.productId.toString(16)}`;
    },
    async open(): Promise<void> {
      const hid = options.hid;
      if (hid === null) {
        setStatus('unsupported');
        throw new WebHidError(
          'UNSUPPORTED',
          'WebHID is not available in this browser; use the Gamepad adapter or import a capture JSON.',
        );
      }
      let devices: readonly HidDeviceLike[];
      try {
        devices = await hid.requestDevice(
          options.requestOptions ?? { filters: [] },
        );
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        if (name === 'SecurityError') {
          setStatus('denied');
          throw new WebHidError(
            'PERMISSION_DENIED',
            'WebHID permission was denied; allow the device in the browser and retry.',
          );
        }
        throw error;
      }
      const selected = devices[0];
      if (selected === undefined) {
        throw new WebHidError('NO_DEVICE', 'No HID device was selected.');
      }
      device = selected;
      try {
        await selected.open();
      } catch (error) {
        detach();
        device = null;
        setStatus('denied');
        throw new WebHidError(
          'OPEN_FAILED',
          `Could not open the HID device: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      selected.addEventListener('inputreport', onInputReport);
      selected.addEventListener('disconnect', onDisconnect);
      latest = null;
      setStatus('open');
    },
    poll(): QuadStickFrame | null {
      return status === 'open' ? latest : null;
    },
    async close(): Promise<void> {
      const current = device;
      detach();
      device = null;
      latest = null;
      if (current !== null) {
        try {
          await current.close();
        } catch {
          // A device that vanished cannot be closed; the disconnect path
          // already reported it. Closing stays best-effort.
        }
      }
      if (status !== 'unsupported') setStatus('closed');
    },
  };
}
