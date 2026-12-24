/**
 * PR-20 Shareable Team Config Card.
 *
 * Two halves, zero dependencies:
 * - A compact, strictly validated `SharedConfigV1` <-> base64url wire format
 *   for the URL hash. Only small scalar fields travel: never a raw `.bbl` and
 *   never a raw `diff all` text.
 * - A pure 2D-canvas renderer for a 1200x630 PNG card (Discord / Telegram /
 *   Reddit). Drawing takes a structural context so Node tests can record calls
 *   without a real canvas.
 */
import { actualRateDps } from '@pilottune/stick-capture';

export const SHARE_HASH_PREFIX = 'share=';
export const MAX_SHARE_PAYLOAD_LENGTH = 4096;
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
export const CARD_FOOTER_URL = 'https://mishabuilds.github.io/PilotTune/';
export const MAX_SHARED_DELTAS = 8;
export const MAX_CARD_DELTAS = 6;

export type SharedHealth = 'pass' | 'caution' | 'fail' | 'insufficient-data' | 'none';
export type CardLocale = 'en' | 'ru';

interface CardCopy {
  readonly subtitle: string;
  readonly healthLabels: Readonly<Record<SharedHealth, string>>;
  readonly ratesTitle: string;
  readonly auditOnly: string;
  readonly axis: string;
  readonly center: string;
  readonly max: string;
  readonly expo: string;
  readonly rateChartTitle: string;
  readonly noRates: string;
  readonly deltasTitle: string;
  readonly deltasEmpty: string;
  readonly cameraNa: string;
  readonly cameraDeg: (deg: number) => string;
  readonly footerNoRaw: string;
  readonly maxDps: (value: number) => string;
}

const CARD_COPY: Readonly<Record<CardLocale, CardCopy>> = {
  en: {
    subtitle: 'SHAREABLE TEAM CONFIG CARD',
    healthLabels: {
      pass: 'Health: pass',
      caution: 'Health: caution',
      fail: 'Health: fail',
      'insufficient-data': 'Health: insufficient-data',
      none: 'Health: not checked',
    },
    ratesTitle: 'Actual Rates',
    auditOnly: 'Not in this share (audit only)',
    axis: 'Axis',
    center: 'Center',
    max: 'Max',
    expo: 'Expo',
    rateChartTitle: 'Rate curves (deg/s)',
    noRates: 'No rates in this share',
    deltasTitle: 'Selected deltas',
    deltasEmpty: 'Audit / Rates only',
    cameraNa: 'camera n/a',
    cameraDeg: (deg) => `camera ${deg} deg`,
    footerNoRaw: 'No raw .bbl included',
    maxDps: (value) => `±${value} deg/s`,
  },
  ru: {
    subtitle: 'КАРТОЧКА КОНФИГА ДЛЯ КОМАНДЫ',
    healthLabels: {
      pass: 'Здоровье: норма',
      caution: 'Здоровье: внимание',
      fail: 'Здоровье: отказ',
      'insufficient-data': 'Здоровье: мало данных',
      none: 'Здоровье: не проверено',
    },
    ratesTitle: 'Текущие Rates',
    auditOnly: 'Нет в этой карточке (только аудит)',
    axis: 'Ось',
    center: 'Центр',
    max: 'Макс',
    expo: 'Экспо',
    rateChartTitle: 'Кривые rates (град/с)',
    noRates: 'В карточке нет rates',
    deltasTitle: 'Выбранные изменения',
    deltasEmpty: 'Только аудит / rates',
    cameraNa: 'камера н/д',
    cameraDeg: (deg) => `камера ${deg}°`,
    footerNoRaw: 'Без исходного .bbl',
    maxDps: (value) => `±${value} град/с`,
  },
};

export interface SharedRatesAxis {
  /** Actual Rates center rate in deg/s (`rc_rate * 10`). */
  readonly center: number;
  /** Actual Rates max rate in deg/s (`srate * 10`). */
  readonly max: number;
  /** Expo percent. `0` is a valid value and is preserved. */
  readonly expo: number;
}

export interface SharedRates {
  readonly roll: SharedRatesAxis;
  readonly pitch: SharedRatesAxis;
  readonly yaw: SharedRatesAxis;
}

export interface SharedDelta {
  readonly key: string;
  readonly oldValue: string;
  readonly newValue: string;
}

export interface SharedConfigV1 {
  readonly version: 1;
  readonly craftName: string;
  readonly craftClass: string;
  readonly bfVersion: string;
  readonly cameraAngleDeg: number | null;
  readonly rates: SharedRates | null;
  readonly health: SharedHealth;
  readonly deltas: readonly SharedDelta[];
}

export type ShareDecodeErrorCode =
  | 'EMPTY'
  | 'TOO_LARGE'
  | 'BAD_ENCODING'
  | 'BAD_JSON'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_SCHEMA';

export type ShareDecodeResult =
  | { readonly ok: true; readonly config: SharedConfigV1 }
  | { readonly ok: false; readonly code: ShareDecodeErrorCode; readonly message: string };

const HEALTH_TO_WIRE: Readonly<Record<SharedHealth, string>> = {
  pass: 'p',
  caution: 'c',
  fail: 'f',
  'insufficient-data': 'i',
  none: 'x',
};

const WIRE_TO_HEALTH: ReadonlyMap<string, SharedHealth> = new Map([
  ['p', 'pass'],
  ['c', 'caution'],
  ['f', 'fail'],
  ['i', 'insufficient-data'],
  ['x', 'none'],
]);

const WIRE_KEYS = new Set(['v', 'n', 'c', 'f', 'a', 'r', 'h', 'd']);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isBounded(value: unknown, min: number, max: number): value is number {
  return isFiniteNumber(value) && value >= min && value <= max;
}

function isBoundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const padded =
    text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

interface WireConfig {
  v: 1;
  n: string;
  c: string;
  f: string;
  a: number | null;
  r?: [number, number, number][];
  h: string;
  d?: [string, string, string][];
}

function toWire(config: SharedConfigV1): WireConfig {
  const wire: WireConfig = {
    v: 1,
    n: config.craftName,
    c: config.craftClass,
    f: config.bfVersion,
    a: config.cameraAngleDeg,
    h: HEALTH_TO_WIRE[config.health],
  };
  if (config.rates !== null) {
    wire.r = [
      [config.rates.roll.center, config.rates.roll.max, config.rates.roll.expo],
      [config.rates.pitch.center, config.rates.pitch.max, config.rates.pitch.expo],
      [config.rates.yaw.center, config.rates.yaw.max, config.rates.yaw.expo],
    ];
  }
  if (config.deltas.length > 0) {
    wire.d = config.deltas.map(
      (delta): [string, string, string] => [delta.key, delta.oldValue, delta.newValue],
    );
  }
  return wire;
}

function invalid(message: string): ShareDecodeResult {
  return { ok: false, code: 'INVALID_SCHEMA', message };
}

function validateRatesAxis(value: unknown, path: string): SharedRatesAxis | string {
  if (!Array.isArray(value) || value.length !== 3) return `${path} must be [center, max, expo]`;
  const [center, max, expo] = value as unknown[];
  if (!isBounded(center, 0, 2000)) return `${path} center must be 0..2000 deg/s`;
  if (!isBounded(max, 0, 3000)) return `${path} max must be 0..3000 deg/s`;
  if (!isBounded(expo, 0, 100)) return `${path} expo must be 0..100`;
  return { center, max, expo };
}

/** Strict wire validation: unknown keys, bad types, and out-of-range values are rejected. */
/** Strict wire validation: unknown keys, bad types, and out-of-range values are rejected. */
function validateWire(raw: unknown): ShareDecodeResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid('payload must be a JSON object');
  }
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!WIRE_KEYS.has(key)) return invalid(`unknown field "${key}"`);
  }
  if (record['v'] !== 1) {
    return { ok: false, code: 'UNSUPPORTED_VERSION', message: 'only shared config version 1 is supported' };
  }
  const craftName = record['n'];
  const craftClass = record['c'];
  const bfVersion = record['f'];
  if (!isBoundedString(craftName, 1, 48)) return invalid('craft name must be 1..48 characters');
  if (!isBoundedString(craftClass, 1, 32)) return invalid('craft class must be 1..32 characters');
  if (!isBoundedString(bfVersion, 1, 24)) return invalid('firmware version must be 1..24 characters');

  let cameraAngleDeg: number | null = null;
  if (record['a'] !== null) {
    if (!isBounded(record['a'], 0, 90)) return invalid('camera angle must be null or 0..90 deg');
    cameraAngleDeg = record['a'];
  }

  const health = WIRE_TO_HEALTH.get(String(record['h']));
  if (health === undefined) return invalid('health must be one of p, c, f, i, x');

  let rates: SharedRates | null = null;
  if (record['r'] !== undefined) {
    const rawRates = record['r'];
    if (!Array.isArray(rawRates) || rawRates.length !== 3) return invalid('rates must be three axes');
    const roll = validateRatesAxis(rawRates[0], 'roll');
    const pitch = validateRatesAxis(rawRates[1], 'pitch');
    const yaw = validateRatesAxis(rawRates[2], 'yaw');
    for (const axis of [roll, pitch, yaw]) {
      if (typeof axis === 'string') return invalid(axis);
    }
    rates = {
      roll: roll as SharedRatesAxis,
      pitch: pitch as SharedRatesAxis,
      yaw: yaw as SharedRatesAxis,
    };
  }

  const deltas: SharedDelta[] = [];
  if (record['d'] !== undefined) {
    const rawDeltas = record['d'];
    if (!Array.isArray(rawDeltas) || rawDeltas.length > MAX_SHARED_DELTAS) {
      return invalid(`deltas must be an array of at most ${MAX_SHARED_DELTAS}`);
    }
    for (const entry of rawDeltas) {
      if (!Array.isArray(entry) || entry.length !== 3) return invalid('each delta must be [key, old, new]');
      const [key, oldValue, newValue] = entry as unknown[];
      if (!isBoundedString(key, 1, 64) || !/^[A-Za-z0-9_.:-]+$/.test(key)) {
        return invalid('delta key must be 1..64 safe characters');
      }
      if (!isBoundedString(oldValue, 0, 48) || !isBoundedString(newValue, 0, 48)) {
        return invalid('delta values must be at most 48 characters');
      }
      deltas.push({ key, oldValue, newValue });
    }
  }

  return {
    ok: true,
    config: {
      version: 1,
      craftName,
      craftClass,
      bfVersion,
      cameraAngleDeg,
      rates,
      health,
      deltas,
    },
  };
}

/** Encode a validated config as base64url. Throws on an invalid config or size overflow. */
export function encodeSharedConfig(config: SharedConfigV1): string {
  const wire = toWire(config);
  const check = validateWire(wire);
  if (!check.ok) throw new Error(`invalid shared config: ${check.message}`);
  const bytes = new TextEncoder().encode(JSON.stringify(wire));
  const encoded = toBase64Url(bytes);
  if (encoded.length > MAX_SHARE_PAYLOAD_LENGTH) {
    throw new Error(`shared config is too large (${encoded.length} > ${MAX_SHARE_PAYLOAD_LENGTH})`);
  }
  return encoded;
}

/** Strict decode: any corrupt, oversized, or schema-invalid payload is a clean error. */
export function decodeSharedConfig(payload: string): ShareDecodeResult {
  if (payload.length === 0) return { ok: false, code: 'EMPTY', message: 'the share payload is empty' };
  if (payload.length > MAX_SHARE_PAYLOAD_LENGTH) {
    return {
      ok: false,
      code: 'TOO_LARGE',
      message: `the share payload exceeds ${MAX_SHARE_PAYLOAD_LENGTH} characters`,
    };
  }
  const bytes = fromBase64Url(payload);
  if (bytes === null) {
    return { ok: false, code: 'BAD_ENCODING', message: 'the share payload is not valid base64url' };
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, code: 'BAD_ENCODING', message: 'the share payload is not valid UTF-8' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'BAD_JSON', message: 'the share payload is not valid JSON' };
  }
  return validateWire(parsed);
}

/** `null` means "not a share link"; a result means the hash claimed to be one. */
export function readShareHash(hash: string): ShareDecodeResult | null {
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!clean.startsWith(SHARE_HASH_PREFIX)) return null;
  return decodeSharedConfig(clean.slice(SHARE_HASH_PREFIX.length));
}

/** Build the full shareable URL for the current page and config. */
export function buildShareUrl(config: SharedConfigV1, baseHref: string): string {
  const url = new URL(baseHref);
  url.hash = `${SHARE_HASH_PREFIX}${encodeSharedConfig(config)}`;
  return url.toString();
}

// ---------- 1200x630 PNG card ----------

/** The subset of CanvasRenderingContext2D the card uses; fakeable in tests. */
export interface CardContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  lineWidth: number;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  stroke(): void;
  fill(): void;
  save(): void;
  restore(): void;
}

const COLORS = {
  bg: '#100f0d',
  panel: '#181612',
  panelStrong: '#211e18',
  line: '#353028',
  text: '#f2ede2',
  muted: '#b7ae9e',
  accent: '#ff8a1f',
  ok: '#9ed65c',
  warn: '#f4c95d',
  fail: '#ff6b6b',
  roll: '#ff8a1f',
  pitch: '#9ed65c',
  yaw: '#7cc4e8',
} as const;

function healthColor(health: SharedHealth): string {
  switch (health) {
    case 'pass':
      return COLORS.ok;
    case 'caution':
      return COLORS.warn;
    case 'fail':
      return COLORS.fail;
    default:
      return COLORS.muted;
  }
}

function healthLabel(health: SharedHealth, copy: CardCopy): string {
  return copy.healthLabels[health];
}

function mono(ctx: CardContext, size: number, weight = '400'): void {
  ctx.font = `${weight} ${size}px "SFMono-Regular", Consolas, "Liberation Mono", monospace`;
}

function sans(ctx: CardContext, size: number, weight = '400'): void {
  ctx.font = `${weight} ${size}px "Inter", "Segoe UI", system-ui, sans-serif`;
}

const RATE_AXES = ['roll', 'pitch', 'yaw'] as const;
type RateAxis = (typeof RATE_AXES)[number];

const AXIS_COLORS: Readonly<Record<RateAxis, string>> = {
  roll: COLORS.roll,
  pitch: COLORS.pitch,
  yaw: COLORS.yaw,
};

function drawRatesTable(
  ctx: CardContext,
  config: SharedConfigV1,
  x: number,
  y: number,
  copy: CardCopy,
): number {
  sans(ctx, 20, '700');
  ctx.fillStyle = COLORS.text;
  ctx.fillText(copy.ratesTitle, x, y);
  let cursor = y + 34;
  if (config.rates === null) {
    sans(ctx, 18);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(copy.auditOnly, x, cursor);
    return cursor + 10;
  }
  mono(ctx, 16);
  ctx.fillStyle = COLORS.muted;
  const columns = [x, x + 110, x + 235, x + 350];
  const headers = [copy.axis, copy.center, copy.max, copy.expo];
  headers.forEach((header, index) => ctx.fillText(header, columns[index] ?? x, cursor));
  cursor += 28;
  for (const axis of RATE_AXES) {
    const rates = config.rates[axis];
    mono(ctx, 18);
    ctx.fillStyle = AXIS_COLORS[axis];
    ctx.fillText(axis, x, cursor);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(String(rates.center), x + 110, cursor);
    ctx.fillText(String(rates.max), x + 235, cursor);
    ctx.fillText(`${rates.expo}%`, x + 350, cursor);
    cursor += 30;
  }
  return cursor;
}

function drawRateChart(
  ctx: CardContext,
  config: SharedConfigV1,
  x: number,
  y: number,
  w: number,
  h: number,
  copy: CardCopy,
): void {
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  sans(ctx, 16, '700');
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(copy.rateChartTitle, x + 16, y + 26);
  if (config.rates === null) {
    sans(ctx, 16);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(copy.noRates, x + 16, y + h / 2);
    return;
  }
  const left = x + 18;
  const right = x + w - 18;
  const top = y + 48;
  const bottom = y + h - 30;
  const middle = (top + bottom) / 2;
  const half = (bottom - top) / 2;
  let maxDps = 100;
  for (const axis of RATE_AXES) {
    const rates = config.rates[axis];
    maxDps = Math.max(maxDps, Math.abs(actualRateDps(1, { rcRate: rates.center / 10, srate: rates.max / 10, expo: rates.expo })));
  }
  maxDps = Math.ceil(maxDps / 100) * 100;
  ctx.strokeStyle = COLORS.line;
  ctx.beginPath();
  ctx.moveTo(left, middle);
  ctx.lineTo(right, middle);
  ctx.moveTo((left + right) / 2, top);
  ctx.lineTo((left + right) / 2, bottom);
  ctx.stroke();
  const samples = 48;
  for (const axis of RATE_AXES) {
    const rates = config.rates[axis];
    const axisRates = { rcRate: rates.center / 10, srate: rates.max / 10, expo: rates.expo };
    ctx.strokeStyle = AXIS_COLORS[axis];
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let index = 0; index <= samples; index += 1) {
      const stick = -1 + (2 * index) / samples;
      const px = left + ((stick + 1) / 2) * (right - left);
      const py = middle - (actualRateDps(stick, axisRates) / maxDps) * half;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  sans(ctx, 14);
  let legendX = left;
  for (const axis of RATE_AXES) {
    ctx.fillStyle = AXIS_COLORS[axis];
    ctx.fillText(axis, legendX, bottom + 22);
    legendX += 70;
  }
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(copy.maxDps(maxDps), right - 90, bottom + 22);
}

function drawDeltas(
  ctx: CardContext,
  config: SharedConfigV1,
  x: number,
  y: number,
  copy: CardCopy,
): void {
  sans(ctx, 20, '700');
  ctx.fillStyle = COLORS.text;
  ctx.fillText(copy.deltasTitle, x, y);
  let cursor = y + 30;
  if (config.deltas.length === 0) {
    sans(ctx, 18);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(copy.deltasEmpty, x, cursor);
    return;
  }
  for (const delta of config.deltas.slice(0, MAX_CARD_DELTAS)) {
    mono(ctx, 16);
    ctx.fillStyle = COLORS.accent;
    ctx.fillText(delta.key, x, cursor);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`${delta.oldValue} -> ${delta.newValue}`, x + 250, cursor);
    cursor += 24;
  }
}

/** Draw the whole 1200x630 card at logical coordinates. */
export function drawConfigCard(
  ctx: CardContext,
  config: SharedConfigV1,
  locale: CardLocale = 'en',
): void {
  const copy = CARD_COPY[locale] ?? CARD_COPY.en;
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(0, 0, CARD_WIDTH, 8);

  // Header.
  sans(ctx, 42, '800');
  ctx.fillStyle = COLORS.text;
  ctx.fillText('PilotTune', 48, 82);
  sans(ctx, 18, '600');
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(copy.subtitle, 48, 114);

  const health = config.health;
  ctx.fillStyle = COLORS.panelStrong;
  ctx.fillRect(880, 46, 272, 54);
  ctx.strokeStyle = healthColor(health);
  ctx.lineWidth = 2;
  ctx.strokeRect(880, 46, 272, 54);
  sans(ctx, 18, '700');
  ctx.fillStyle = healthColor(health);
  ctx.fillText(healthLabel(health, copy), 898, 80);

  // Craft identity.
  sans(ctx, 44, '800');
  ctx.fillStyle = COLORS.text;
  ctx.fillText(config.craftName, 48, 186);
  sans(ctx, 19, '600');
  ctx.fillStyle = COLORS.accent;
  ctx.fillText(config.craftClass, 48, 220);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(`BF ${config.bfVersion}`, 300, 220);
  const angle =
    config.cameraAngleDeg === null
      ? copy.cameraNa
      : copy.cameraDeg(config.cameraAngleDeg);
  ctx.fillText(angle, 470, 220);

  // Rates table and chart.
  const tableEnd = drawRatesTable(ctx, config, 48, 272, copy);
  drawRateChart(ctx, config, 600, 248, 552, 250, copy);
  drawDeltas(ctx, config, 48, Math.max(tableEnd + 26, 434), copy);

  // Footer: what is and is not inside this card.
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, CARD_HEIGHT - 52);
  ctx.lineTo(CARD_WIDTH - 48, CARD_HEIGHT - 52);
  ctx.stroke();
  mono(ctx, 16);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(CARD_FOOTER_URL, 48, CARD_HEIGHT - 24);
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.ok;
  ctx.fillText(copy.footerNoRaw, CARD_WIDTH - 48, CARD_HEIGHT - 24);
  ctx.textAlign = 'left';
}

/** Render the card into a real canvas at 1200x630. Returns false without a 2D context. */
export function renderConfigCard(
  canvas: HTMLCanvasElement,
  config: SharedConfigV1,
  locale: CardLocale = 'en',
): boolean {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return false;
  drawConfigCard(ctx, config, locale);
  return true;
}
