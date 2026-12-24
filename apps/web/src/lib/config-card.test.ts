import { describe, expect, it } from 'vitest';
import {
  buildShareUrl,
  CARD_FOOTER_URL,
  decodeSharedConfig,
  drawConfigCard,
  encodeSharedConfig,
  MAX_SHARE_PAYLOAD_LENGTH,
  readShareHash,
  type CardContext,
  type SharedConfigV1,
} from './config-card.js';

const SAMPLE: SharedConfigV1 = {
  version: 1,
  craftName: 'Demo 5" Race',
  craftClass: '5-inch-racing',
  bfVersion: '2026.12.1',
  cameraAngleDeg: 55,
  rates: {
    roll: { center: 500, max: 800, expo: 0 },
    pitch: { center: 500, max: 800, expo: 0 },
    yaw: { center: 600, max: 900, expo: 10 },
  },
  health: 'pass',
  deltas: [
    { key: 'd_gain', oldValue: '45', newValue: '50' },
    { key: 'ff_transition', oldValue: '1', newValue: '0' },
  ],
};

function payloadText(payload: string): string {
  const padded = payload.replace(/-/g, '+').replace(/_/g, '/');
  return atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

/** Unpadded base64url, the only form the decoder accepts. */
function toPayload(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface FakeContext extends CardContext {
  readonly texts: string[];
}

function fakeContext(): FakeContext {
  const texts: string[] = [];
  return {
    texts,
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineWidth: 1,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    fillText: (text) => {
      texts.push(text);
    },
    measureText: (text) => ({ width: text.length * 8 }),
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arc: () => undefined,
    stroke: () => undefined,
    fill: () => undefined,
    save: () => undefined,
    restore: () => undefined,
  };
}

describe('shared config wire format', () => {
  it('round-trips every field, including expo = 0', () => {
    const decoded = decodeSharedConfig(encodeSharedConfig(SAMPLE));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.config).toEqual(SAMPLE);
    expect(decoded.config.rates?.roll.expo).toBe(0);
  });

  it('carries no raw .bbl or diff all text and only small validated fields', () => {
    const text = payloadText(encodeSharedConfig(SAMPLE));
    expect(text).not.toContain('.bbl');
    expect(text).not.toContain('diff all');
    expect(text).not.toContain('motor_poles');
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(['a', 'c', 'd', 'f', 'h', 'n', 'r', 'v']);
  });

  it('rejects an oversized payload before decoding', () => {
    const result = decodeSharedConfig('A'.repeat(MAX_SHARE_PAYLOAD_LENGTH + 1));
    expect(result).toMatchObject({ ok: false, code: 'TOO_LARGE' });
  });

  it('rejects corrupt base64, non-JSON, wrong versions and wrong schemas', () => {
    expect(decodeSharedConfig('bad!')).toMatchObject({ ok: false, code: 'BAD_ENCODING' });
    expect(decodeSharedConfig(toPayload('not json'))).toMatchObject({ ok: false, code: 'BAD_JSON' });
    expect(decodeSharedConfig(toPayload(JSON.stringify({ v: 2 })))).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_VERSION',
    });
    expect(
      decodeSharedConfig(
        toPayload(JSON.stringify({ v: 1, n: 'x', c: 'c', f: 'f', a: null, h: 'p', raw: 'x' })),
      ),
    ).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    expect(
      decodeSharedConfig(toPayload(JSON.stringify({ v: 1, n: 'x', c: 'c', f: 'f', a: 120, h: 'p' }))),
    ).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
  });

  it('rejects prototype-property health keys instead of accepting them', () => {
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const payload = toPayload(
        JSON.stringify({ v: 1, n: 'x', c: 'c', f: 'f', a: null, h: key }),
      );
      const result = decodeSharedConfig(payload);
      expect(result).toMatchObject({ ok: false, code: 'INVALID_SCHEMA' });
    }
  });

  it('never treats a zero rate or zero expo as missing', () => {
    const zero: SharedConfigV1 = {
      ...SAMPLE,
      rates: {
        roll: { center: 0, max: 0, expo: 0 },
        pitch: { center: 0, max: 0, expo: 0 },
        yaw: { center: 0, max: 0, expo: 0 },
      },
    };
    const decoded = decodeSharedConfig(encodeSharedConfig(zero));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.config.rates?.pitch).toEqual({ center: 0, max: 0, expo: 0 });
  });

  it('reads only share hashes and reports an empty one', () => {
    expect(readShareHash('#top')).toBeNull();
    expect(readShareHash('#share=')).toMatchObject({ ok: false, code: 'EMPTY' });
    expect(readShareHash(`#share=${encodeSharedConfig(SAMPLE)}`)).toMatchObject({ ok: true });
  });

  it('builds a shareable URL on the current origin', () => {
    const url = buildShareUrl(SAMPLE, 'https://example.test/PilotTune/?x=1');
    expect(url.startsWith('https://example.test/PilotTune/?x=1#share=')).toBe(true);
    expect(decodeSharedConfig(url.split('#share=')[1] ?? '')).toMatchObject({ ok: true });
  });
});

describe('config card drawing', () => {
  it('draws identity, rates, health and the no-raw footer', () => {
    const ctx = fakeContext();
    drawConfigCard(ctx, SAMPLE);
    const text = ctx.texts.join('\n');
    expect(text).toContain('PilotTune');
    expect(text).toContain('Demo 5" Race');
    expect(text).toContain('5-inch-racing');
    expect(text).toContain('BF 2026.12.1');
    expect(text).toContain('Health: pass');
    expect(text).toContain('Actual Rates');
    expect(text).toContain(CARD_FOOTER_URL);
    expect(text).toContain('No raw .bbl included');
  });

  it('redraws localized Russian labels and health status', () => {
    const ctx = fakeContext();
    drawConfigCard(ctx, SAMPLE, 'ru');
    const text = ctx.texts.join('\n');
    expect(text).toContain('КАРТОЧКА КОНФИГА ДЛЯ КОМАНДЫ');
    expect(text).toContain('Здоровье: норма');
    expect(text).toContain('Текущие Rates');
    expect(text).toContain('Выбранные изменения');
    expect(text).toContain('Без исходного .bbl');
    expect(text).not.toContain('Health: pass');
    expect(text).not.toContain('No raw .bbl included');
  });

  it('shows Audit / Rates only and at most six deltas', () => {
    const auditCtx = fakeContext();
    drawConfigCard(auditCtx, { ...SAMPLE, rates: null, deltas: [] });
    expect(auditCtx.texts.join('\n')).toContain('Audit / Rates only');

    const manyCtx = fakeContext();
    const deltas = Array.from({ length: 8 }, (_, index) => ({
      key: `key_${index}`,
      oldValue: '1',
      newValue: '2',
    }));
    drawConfigCard(manyCtx, { ...SAMPLE, deltas });
    const text = manyCtx.texts.join('\n');
    expect(text).toContain('key_5');
    expect(text).not.toContain('key_6');
    expect(text).not.toContain('key_7');
  });
});
