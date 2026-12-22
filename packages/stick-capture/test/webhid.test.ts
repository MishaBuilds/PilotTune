/**
 * WebHID adapter: feature detection, device-agnostic picker, explicit
 * permission/absence errors, report parsing, disconnect, and close. Everything
 * runs on mocks; no real HID device or browser API is touched.
 */
import { describe, expect, it } from 'vitest';
import {
  createWebHidStickCapture,
  isWebHidSupported,
  parseSigned16AxisReport,
  WebHidError,
  type HidDeviceLike,
  type HidLike,
  type WebHidStatus,
} from '../src/index.js';

type Listener = (event: Event) => void;

class MockHidDevice implements HidDeviceLike {
  readonly vendorId = 0x1209;
  readonly productId = 0x4f54;
  readonly productName = 'EdgeTX Radio';
  opened = false;
  private listeners = new Map<string, Set<Listener>>();

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: Event = new Event(type)): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function hidReturning(devices: readonly HidDeviceLike[]): HidLike & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    async getDevices() {
      return devices;
    },
    async requestDevice(options) {
      calls.push(options);
      return devices;
    },
  };
}

function axisReport(roll: number, pitch: number, yaw: number, throttle: number): Event {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setInt16(0, roll, true);
  view.setInt16(2, pitch, true);
  view.setInt16(4, yaw, true);
  view.setInt16(6, throttle, true);
  return { reportId: 1, data: view } as unknown as Event;
}

describe('WebHID stick capture', () => {
  it('feature-detects WebHID structurally', () => {
    expect(isWebHidSupported({ hid: {} })).toBe(true);
    expect(isWebHidSupported({})).toBe(false);
    expect(isWebHidSupported(undefined)).toBe(false);
  });

  it('reports UNSUPPORTED and a status instead of throwing silently', async () => {
    const statuses: WebHidStatus[] = [];
    const capture = createWebHidStickCapture({ hid: null, onStatus: (s) => statuses.push(s) });
    await expect(capture.open()).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    expect(capture.status).toBe('unsupported');
    expect(statuses).toEqual(['unsupported']);
  });

  it('requests any HID device: no hard-coded VID/PID filter', async () => {
    const device = new MockHidDevice();
    const hid = hidReturning([device]);
    const capture = createWebHidStickCapture({ hid });
    await capture.open();
    expect(hid.calls).toEqual([{ filters: [] }]);
    await capture.close();
  });

  it('treats an empty picker result as NO_DEVICE', async () => {
    const capture = createWebHidStickCapture({ hid: hidReturning([]) });
    await expect(capture.open()).rejects.toMatchObject({ code: 'NO_DEVICE' });
    expect(capture.status).toBe('closed');
  });

  it('maps a SecurityError to PERMISSION_DENIED with status denied', async () => {
    const hid: HidLike = {
      async getDevices() {
        return [];
      },
      async requestDevice() {
        const error = new Error('denied');
        error.name = 'SecurityError';
        throw error;
      },
    };
    const capture = createWebHidStickCapture({ hid });
    await expect(capture.open()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(capture.status).toBe('denied');
  });

  it('maps a device open failure to OPEN_FAILED', async () => {
    const device = new MockHidDevice();
    device.open = async () => {
      throw new Error('busy');
    };
    const capture = createWebHidStickCapture({ hid: hidReturning([device]) });
    await expect(capture.open()).rejects.toMatchObject({ code: 'OPEN_FAILED' });
    expect(capture.status).toBe('denied');
  });

  it('opens the selected device, parses reports, and closes cleanly', async () => {
    const device = new MockHidDevice();
    const capture = createWebHidStickCapture({ hid: hidReturning([device]) });
    await capture.open();
    expect(device.opened).toBe(true);
    expect(capture.status).toBe('open');
    expect(capture.deviceLabel).toBe('EdgeTX Radio');
    expect(capture.poll()).toBeNull();

    device.emit('inputreport', axisReport(16384, 0, -16384, 32767));
    const frame = capture.poll();
    expect(frame).not.toBeNull();
    expect(frame?.roll).toBeCloseTo(0.5, 3);
    expect(frame?.pitch).toBeCloseTo(0, 3);
    expect(frame?.yaw).toBeCloseTo(-0.5, 3);
    expect(frame?.throttle).toBeCloseTo(1, 3);

    await capture.close();
    expect(device.opened).toBe(false);
    expect(capture.status).toBe('closed');
    expect(device.listenerCount('inputreport')).toBe(0);
    expect(device.listenerCount('disconnect')).toBe(0);
  });

  it('handles disconnect explicitly: status disconnected and poll null', async () => {
    const device = new MockHidDevice();
    const statuses: WebHidStatus[] = [];
    const capture = createWebHidStickCapture({
      hid: hidReturning([device]),
      onStatus: (s) => statuses.push(s),
    });
    await capture.open();
    device.emit('inputreport', axisReport(1000, 0, 0, 0));
    expect(capture.poll()).not.toBeNull();
    device.emit('disconnect');
    expect(capture.status).toBe('disconnected');
    expect(capture.poll()).toBeNull();
    expect(statuses).toEqual(['open', 'disconnected']);
  });

  it('accepts a device-specific report parser and ignores unusable reports', async () => {
    const device = new MockHidDevice();
    const capture = createWebHidStickCapture({
      hid: hidReturning([device]),
      parseReport: (report) => (report.reportId === 2 ? { roll: 0, pitch: 0, yaw: 0, throttle: 0 } : null),
    });
    await capture.open();
    device.emit('inputreport', axisReport(1, 2, 3, 4));
    expect(capture.poll()).toBeNull();
    device.emit('inputreport', { reportId: 2, data: new DataView(new ArrayBuffer(8)) } as unknown as Event);
    expect(capture.poll()).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
    await capture.close();
  });

  it('default parser rejects short reports and keeps zero axes as zero', () => {
    expect(parseSigned16AxisReport({ reportId: 1, data: new DataView(new ArrayBuffer(4)) })).toBeNull();
    const buffer = new ArrayBuffer(8);
    const data = new DataView(buffer);
    data.setInt16(6, -32767, true); // throttle center -> 0, not a default fill
    const frame = parseSigned16AxisReport({ reportId: 1, data });
    expect(frame).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
  });

  it('exposes a typed error class', () => {
    const error = new WebHidError('NO_DEVICE', 'none');
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('NO_DEVICE');
  });
});
