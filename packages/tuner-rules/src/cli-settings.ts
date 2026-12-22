/**
 * Minimal `set key = value` reader over a raw CLI snapshot (docs/03 section 2).
 * Mirrors the bb-parser semantics without importing it: keys and raw tokens
 * are read from the raw lines; `0` is a valid value; presence is separate from
 * value; nothing is ever filled from a documented default.
 */
import { asciiTrim } from './ascii.js';
import type {
  CliValue,
  EnumCliSetting,
  FeedforwardAveraging,
  NumericCliSetting,
  ParsedCliSetting,
  RawCliSnapshot,
} from './types.js';

/** `set <key> = <value>` line; the value token is kept verbatim after `=`. */
const SET_LINE_RE = /^set\s+([A-Za-z0-9_]+)\s*=\s*(.*)$/;

const FF_AVERAGING_OPTIONS: readonly FeedforwardAveraging[] = [
  'OFF',
  '2_POINT',
  '3_POINT',
  '4_POINT',
];

/**
 * Parse a raw CLI value token by shape. Numeric-shaped but non-finite tokens
 * fall back to `string` rather than being guessed.
 */
export function parseCliValue(raw: string): CliValue {
  const token = asciiTrim(raw);
  if (/^-?\d+(?:\.\d+)?$/.test(token)) {
    const value = Number(token);
    if (Number.isFinite(value)) return { kind: 'number', raw, value };
    return { kind: 'string', raw, value: token };
  }
  if (token === 'ON') return { kind: 'boolean', raw, value: true };
  if (token === 'OFF') return { kind: 'boolean', raw, value: false };
  if (token !== '' && /^[A-Z0-9_]+$/.test(token)) {
    return { kind: 'enum', raw, value: token };
  }
  return { kind: 'string', raw, value: token };
}

/** Derive the `set key = value` entries of a snapshot on demand. */
export function parseCliSettings(source: RawCliSnapshot): ParsedCliSetting[] {
  const settings: ParsedCliSetting[] = [];
  for (const line of source.lines) {
    const match = SET_LINE_RE.exec(line.raw);
    if (match === null) continue;
    const key = match[1];
    if (key === undefined) continue;
    const rawValue = match[2] ?? '';
    settings.push({
      key,
      rawValue,
      value: parseCliValue(rawValue),
      lineNumber: line.lineNumber,
      rawLine: line.raw,
    });
  }
  return settings;
}

/** Find one setting by exact key; null when absent. Zero stays "0". */
export function findCliSetting(
  settings: readonly ParsedCliSetting[],
  key: string,
): ParsedCliSetting | null {
  for (const setting of settings) {
    if (setting.key === key) return setting;
  }
  return null;
}

/**
 * Typed numeric view of a setting. Null when the key is absent or the token
 * is not a finite number; a present non-numeric value is treated as unusable
 * (the raw token always remains available in the snapshot/audit).
 */
export function toNumericSetting(setting: ParsedCliSetting | null): NumericCliSetting | null {
  if (setting === null || setting.value.kind !== 'number') return null;
  if (!Number.isFinite(setting.value.value)) return null;
  return {
    key: setting.key,
    rawValue: setting.rawValue,
    value: setting.value.value,
    lineNumber: setting.lineNumber,
  };
}

/** Typed enum view constrained to the known feedforward averaging options. */
export function toAveragingSetting(setting: ParsedCliSetting | null): EnumCliSetting<FeedforwardAveraging> | null {
  if (setting === null || setting.value.kind !== 'enum') return null;
  const option = FF_AVERAGING_OPTIONS.find((option) => option === setting.value.value);
  if (option === undefined) return null;
  return {
    key: setting.key,
    rawValue: setting.rawValue,
    value: option,
    lineNumber: setting.lineNumber,
  };
}

/**
 * Is the setting's value the firmware "off" token? `OFF` (boolean or enum
 * shaped) means off; `ON` means on; anything else is not a toggle we decide.
 */
export function isCliOff(setting: ParsedCliSetting): boolean {
  if (setting.value.kind === 'boolean') return setting.value.value === false;
  if (setting.value.kind === 'enum') return setting.value.value === 'OFF';
  return false;
}
