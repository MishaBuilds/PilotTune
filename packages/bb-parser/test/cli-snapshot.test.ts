import { describe, expect, it } from 'vitest';
import {
  digestSha256Hex,
  findCliSetting,
  gateCliSnapshot,
  parseCliSettings,
  parseCliSnapshot,
  parseCliValue,
  splitRawLines,
} from '../src/index.js';

const DIFF_45 = [
  '# diff all',
  '# version',
  '# Betaflight / PT-SIM-F405 (PT-SIM) 4.5.0 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
  '# board_name PT-SIM-F405',
  '# build',
  '# build_date 2026-11-01T10:00:00Z',
  '# git_hash pt4n5y0',
  'set craft_name = PT-SYN-A',
  'set motor_poles = 14',
  'set d_min_roll = 20',
  'set d_roll = 32',
  'set feedforward_jitter_factor = 8',
  'set feedforward_boost = 0',
  'set dyn_idle_min_rpm = 0',
  'set feedforward_averaging = 2_POINT',
  'set rates_type = ACTUAL',
].join('\n');

describe('docs/03 §2 raw CLI snapshot: line preservation', () => {
  it('keeps rawText verbatim (CRLF/LF preserved) and numbers lines 1-based', async () => {
    const rawText = '# diff all\r\n# version\r\nset a = 1\nset b = 0\r\n';
    const snapshot = await parseCliSnapshot(rawText);
    expect(snapshot.rawText).toBe(rawText);
    expect(snapshot.lines.map((line) => [line.lineNumber, line.raw])).toEqual([
      [1, '# diff all'],
      [2, '# version'],
      [3, 'set a = 1'],
      [4, 'set b = 0'],
    ]);
  });

  it('splitRawLines keeps blank lines and a final line without newline', () => {
    const lines = splitRawLines('a\n\nb');
    expect(lines.map((line) => line.raw)).toEqual(['a', '', 'b']);
    expect(lines.map((line) => line.lineNumber)).toEqual([1, 2, 3]);
  });
});

describe('docs/03 §2 raw CLI snapshot: SHA-256 correctness', () => {
  it('digests a known vector ("abc") to the reference SHA-256', async () => {
    expect(await digestSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('snapshot.sha256 is the SHA-256 of the exact rawText bytes', async () => {
    const snapshot = await parseCliSnapshot(DIFF_45);
    expect(snapshot.sha256).toBe(await digestSha256Hex(DIFF_45));
    expect(snapshot.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('docs/03 §2 zero rule: 0 is data, never a default', () => {
  it('parseCliValue parses "0" as the number 0', () => {
    expect(parseCliValue('0')).toEqual({ kind: 'number', raw: '0', value: 0 });
    expect(parseCliValue(' 0 ')).toEqual({ kind: 'number', raw: ' 0 ', value: 0 });
  });

  it('zero-valued set lines keep raw "0" and numeric 0', async () => {
    const snapshot = await parseCliSnapshot(DIFF_45);
    const settings = parseCliSettings(snapshot);
    const boost = findCliSetting(settings, 'feedforward_boost');
    expect(boost?.rawValue).toBe('0');
    expect(boost?.value).toEqual({ kind: 'number', raw: '0', value: 0 });
    const dynIdle = findCliSetting(settings, 'dyn_idle_min_rpm');
    expect(dynIdle?.value).toEqual({ kind: 'number', raw: '0', value: 0 });
  });

  it('missing keys stay null / absent, never filled', async () => {
    const snapshot = await parseCliSnapshot('set motor_poles = 14\n');
    const settings = parseCliSettings(snapshot);
    expect(findCliSetting(settings, 'd_roll')).toBeNull();
    expect(snapshot.identity.craftName).toBeNull();
    expect(snapshot.identity.buildDate).toBeNull();
    expect(snapshot.identity.gitHash).toBeNull();
    expect(snapshot.boardName).toBeNull();
  });
});

describe('docs/03 §2 CliValue shapes by token form', () => {
  const VALUE_CASES: ReadonlyArray<
    readonly [string, 'number' | 'enum' | 'boolean' | 'string', string | number | boolean]
  > = [
    ['14', 'number', 14],
    ['-3.5', 'number', -3.5],
    ['0', 'number', 0],
    ['2_POINT', 'enum', '2_POINT'],
    ['ACTUAL', 'enum', 'ACTUAL'],
    ['ON', 'boolean', true],
    ['OFF', 'boolean', false],
    ['PT-SYN-A', 'string', 'PT-SYN-A'],
    ['on', 'string', 'on'],
  ];

  for (const [raw, kind, value] of VALUE_CASES) {
    it(`parses ${raw} as ${kind}`, () => {
      const parsed = parseCliValue(raw);
      expect(parsed.kind).toBe(kind);
      expect(parsed.value).toBe(value);
    });
  }
});

describe('docs/03 §2 diff all parse: identity and version extraction', () => {
  it('extracts craft_name, build_date, git_hash, board name, and version', async () => {
    const snapshot = await parseCliSnapshot(DIFF_45);
    expect(snapshot.kind).toBe('diff-all');
    expect(snapshot.rawVersion).toBe('4.5.0');
    expect(snapshot.identity.craftName).toBe('PT-SYN-A');
    expect(snapshot.identity.buildDate).toBe('2026-11-01T10:00:00Z');
    expect(snapshot.identity.gitHash).toBe('pt4n5y0');
    expect(snapshot.boardName).toBe('PT-SIM-F405');
  });

  it('classifies headerless text as kind unknown', async () => {
    const snapshot = await parseCliSnapshot('set motor_poles = 14\n');
    expect(snapshot.kind).toBe('unknown');
  });

  it('gateCliSnapshot produces a RawCliBackup carrying the gated version', async () => {
    const snapshot = await parseCliSnapshot(DIFF_45);
    const gated = gateCliSnapshot(snapshot);
    expect(gated.ok).toBe(true);
    if (gated.ok) {
      expect(gated.backup.kind).toBe('diff-all');
      expect(gated.backup.version.family).toBe('4.5');
      expect(gated.backup.version.raw).toBe('4.5.0');
      expect(gated.backup.sha256).toBe(snapshot.sha256);
    }
  });
});
