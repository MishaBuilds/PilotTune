/**
 * Worker glue with the fake-port pattern: the parser Worker protocol from
 * `@pilottune/bb-parser` and the app's DSP worker handler both run
 * end-to-end over an in-memory port pair with real transfer detachment.
 */
import {
  createParserWorkerHandler,
  type ParserWorkerRequest,
  type ParserWorkerResponse,
} from '@pilottune/bb-parser';
import type { BlackboxLogHeader, BlackboxParseDiagnostic, BlackboxFrameBatch } from '@pilottune/bb-parser';
import type { FlightSegment, GyroStreamInput } from '@pilottune/dsp-engine';
import { buildBlackboxRcCommandStream } from '@pilottune/stick-capture';
import { describe, expect, it, vi } from 'vitest';
import { createDspWorkerHandler } from './dsp-handler.js';
import type {
  DspRunRequest,
  DspWorkerResponse,
  DspWorkerResultResponse,
} from './dsp-protocol.js';
import { createFakePortPair } from '../test-helpers/fake-port.js';

const LOG_TEXT = [
  'H Product:Betaflight',
  'H Firmware revision:Betaflight 4.5.0',
  'H craft_name:PT-T',
  'H Field names:time,rcCommand[0],rcCommand[1],rcCommand[2],rcCommand[3]',
  'I 0,10,-10,5,1500',
  'I 500,10,-10,5,1500',
  'I 1000,20,-20,6,1400',
  '',
].join('\n');

function textChunks(text: string, size: number): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) {
    const view = bytes.subarray(i, Math.min(i + size, bytes.length));
    chunks.push(new Uint8Array(view));
  }
  return chunks;
}

describe('parser worker handler over a fake port', () => {
  it('streams chunks to a summary with transfer-detached buffers', async () => {
    const { main, worker } = createFakePortPair();
    const handler = createParserWorkerHandler((message, transfer) => {
      worker.postMessage(message, transfer);
    });
    worker.onmessage = (message: unknown): void => {
      handler.handleMessage(message as ParserWorkerRequest);
    };

    let finished: (() => void) | null = null;
    const done = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const header: BlackboxLogHeader[] = [];
    const batches: BlackboxFrameBatch[] = [];
    const errors: BlackboxParseDiagnostic[] = [];
    main.onmessage = (message: unknown): void => {
      const response = message as ParserWorkerResponse;
      if (response.type === 'event') {
        if (response.event.type === 'header') header.push(response.event.header);
        if (response.event.type === 'batch') batches.push(response.event.batch);
        if (response.event.type === 'error') errors.push(response.event.error);
        if (response.event.type === 'summary') finished?.();
      }
      if (response.type === 'error') {
        errors.push(response.error);
        finished?.();
      }
    };

    // 7-byte chunks cross every frame boundary; buffers must be transferable.
    const owned = textChunks(LOG_TEXT, 7).map((chunk) => {
      const copy = new Uint8Array(chunk);
      return { sequence: 0, buffer: copy.buffer as ArrayBuffer, bytes: copy };
    });
    main.postMessage({ type: 'start', options: {} });
    let sequence = 0;
    for (const chunk of owned) {
      chunk.sequence = sequence++;
      main.postMessage({ type: 'chunk', sequence: chunk.sequence, buffer: chunk.buffer }, [
        chunk.buffer,
      ]);
      expect(chunk.bytes.byteLength).toBe(0); // detached by the transfer
    }
    main.postMessage({ type: 'end' });
    await done;

    expect(errors).toHaveLength(0);
    expect(header).toHaveLength(1);
    expect(header[0]?.identity.craftName).toBe('PT-T');
    expect(batches).toHaveLength(1);
    expect(batches[0]?.frameCount).toBe(3);
  });

  it('maps an unsupported version to a terminal error with no batches', async () => {
    const errorEvents: BlackboxParseDiagnostic[] = [];
    const handler = createParserWorkerHandler((message) => {
      if (message.type === 'event' && message.event.type === 'error') {
        errorEvents.push(message.event.error);
      }
    });
    const badText = LOG_TEXT.replace('4.5.0', '4.4.0');
    handler.handleMessage({ type: 'start', options: {} });
    for (const chunk of textChunks(badText, 32)) {
      handler.handleMessage({
        type: 'chunk',
        sequence: 0,
        buffer: new Uint8Array(chunk).buffer as ArrayBuffer,
      });
    }
    handler.handleMessage({ type: 'end' });
    await vi.waitFor(() => {
      expect(errorEvents.length).toBe(1);
    });
    expect(errorEvents[0]?.code).toBe('VERSION_UNSUPPORTED');
    expect(errorEvents[0]?.rawVersion).toBe('4.4.0');
  });
});

function resultAt(responses: readonly DspWorkerResponse[], index: number): DspWorkerResultResponse {
  const response = responses[index];
  if (response === undefined || response.type !== 'result') {
    throw new Error(`expected result response at ${index}`);
  }
  return response;
}

describe('dsp worker handler over a fake port', () => {
  function synthRun(segments: readonly FlightSegment[]): DspRunRequest {
    // 4 s at 2 kHz: long enough for 1024-sample FFT windows inside segments.
    const n = 8000;
    const timeS = Float64Array.from({ length: n }, (_, i) => i / 2000);
    const gyroDps = new Float32Array(n * 3);
    const roll = Float32Array.from({ length: n }, (_, i) => Math.sin(i / 50) * 30);
    for (let i = 0; i < n; i++) {
      gyroDps[3 * i] = roll[i] ?? 0;
      gyroDps[3 * i + 1] = 0;
      gyroDps[3 * i + 2] = 0;
    }
    const gyro: GyroStreamInput = {
      kind: 'gyro',
      timeS,
      gyroDps,
      unfilteredGyroDps: null,
      fullScaleDps: 2000,
      scaleSource: 'verified-adapter',
    };
    const rc = buildBlackboxRcCommandStream({
      timeS: Array.from(timeS),
      rcRoll: Array.from(roll),
      rcPitch: new Array<number>(n).fill(0),
      rcYaw: new Array<number>(n).fill(0),
      rcThrottle: new Array<number>(n).fill(1500),
      scale: {
        rollFullScale: 500,
        pitchFullScale: 500,
        yawFullScale: 500,
        throttleMin: 1000,
        throttleMax: 2000,
        source: 'verified-adapter',
        verified: true,
      },
    });
    return {
      type: 'run',
      gyro,
      setpoint: {
        kind: 'setpoint',
        timeS,
        rollDps: roll,
        pitchDps: new Float32Array(n),
        yawDps: new Float32Array(n),
      },
      throttle: { timeS, throttle: Float32Array.from({ length: n }, () => 0.5) },
      vbat: {
        timeS,
        raw: Float32Array.from({ length: n }, (_, i) => 1680 - i * 0.02),
        source: 'vbatLatest',
      },
      current: null,
      powerCli: {
        vbatSagCompensation: 0,
        tpaMode: 'D',
        tpaRate: 65,
        tpaBreakpoint: 1350,
        thrustLinear: 0,
        forceBatteryCellCount: null,
      },
      motors: null,
      rc,
      segments,
      motorPoles: { motorPoles: 12, expectedMotorPoles: 12, motorPolesStatus: 'ok' },
      parse: { totalFrames: n, malformedFrames: 0, otherIssueCount: 0 },
      cameraAngle: { deg: 30, source: 'user' },
    };
  }

  it('computes reports, health, metrics, and hints from a run message', () => {
    const responses: DspWorkerResponse[] = [];
    const handler = createDspWorkerHandler((message) => responses.push(message));
    const segments: FlightSegment[] = [
      {
        id: 's1',
        kind: 'hover',
        startS: 0.1,
        endS: 3.0,
        suggestedByHeuristic: false,
        confirmedByPilot: true,
        heuristicConfidence: null,
      },
    ];
    handler.handleMessage(synthRun(segments));
    expect(responses).toHaveLength(1);
    const result = resultAt(responses, 0);
    expect(result.emptyReason).toBeNull();
    expect(result.reports.map((report) => report.group)).toEqual([
      'all',
      'hover',
      'punch-outs',
      'split-s',
    ]);
    const hover = result.reports.find((report) => report.group === 'hover');
    expect(hover?.quality.status).not.toBe('disabled');
    expect(hover?.fftFiltered).not.toBeNull();
    const punch = result.reports.find((report) => report.group === 'punch-outs');
    expect(punch?.quality.reasons).toContain('NO_CONFIRMED_SEGMENTS');
    expect(result.health?.scope).toBe('full-loop');
    expect(result.metrics?.inputSource).toBe('blackbox-rc-command');
    expect(result.metrics?.cameraRollYaw?.cameraAngleDeg).toBe(30);
    expect(Array.isArray(result.hints)).toBe(true);
    expect(result.power?.vbatSource).toBe('vbatLatest');
    expect(result.power?.cellCount).toBe(4);
    expect(result.power?.internalResistanceMilliOhm).toBeNull();
  });

  it('responds with NO_STREAMS before any run and reuses streams on recompute', () => {
    const responses: DspWorkerResponse[] = [];
    const handler = createDspWorkerHandler((message) => responses.push(message));
    handler.handleMessage({
      type: 'recompute',
      segments: [],
      cameraAngle: null,
      motorPoles: synthRun([]).motorPoles,
      powerCli: synthRun([]).powerCli,
    });
    expect(resultAt(responses, 0).emptyReason).toBe('NO_STREAMS');
    expect(resultAt(responses, 0).reports).toHaveLength(0);

    handler.handleMessage(synthRun([]));
    expect(resultAt(responses, 1).emptyReason).toBeNull();
    // Recompute with a confirmed segment reuses the stored streams.
    handler.handleMessage({
      type: 'recompute',
      segments: [
        {
          id: 's2',
          kind: 'split-s',
          startS: 0.2,
          endS: 3.2,
          suggestedByHeuristic: false,
          confirmedByPilot: true,
          heuristicConfidence: null,
        },
      ],
      cameraAngle: null,
      motorPoles: synthRun([]).motorPoles,
      powerCli: synthRun([]).powerCli,
    });
    const splitS = resultAt(responses, 2).reports.find((report) => report.group === 'split-s');
    expect(splitS?.quality.status).not.toBe('disabled');
  });

  it('returns an error response instead of throwing when analysis fails', () => {
    const responses: DspWorkerResponse[] = [];
    const handler = createDspWorkerHandler((message) => responses.push(message));
    const broken = synthRun([]);
    handler.handleMessage({
      ...broken,
      motorPoles: null as unknown as DspRunRequest['motorPoles'],
    });
    expect(responses).toHaveLength(1);
    expect(responses[0]?.type).toBe('error');
    if (responses[0]?.type === 'error') {
      expect(responses[0].message.length).toBeGreaterThan(0);
    }
  });
});
