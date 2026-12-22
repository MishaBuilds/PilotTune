import { describe, expect, it } from 'vitest';
import {
  firstVersionToken,
  gateCliSnapshot,
  gateVersion,
  parseBetaflightVersion,
  parseCliSnapshot,
} from '../src/index.js';
import type { BetaflightFamily } from '../src/index.js';

const ACCEPT_CASES: ReadonlyArray<readonly [string, BetaflightFamily, number, number, number | null]> = [
  ['4.5.0', '4.5', 4, 5, 0],
  ['4.5.9', '4.5', 4, 5, 9],
  ['4.5', '4.5', 4, 5, null],
  ['2025.12.0', '2025.12', 2025, 12, 0],
  ['2025.12', '2025.12', 2025, 12, null],
  ['2026.12.0', '2026.12+', 2026, 12, 0],
  ['2027.03', '2026.12+', 2027, 3, null],
  ['2027.03.1', '2026.12+', 2027, 3, 1],
];

const REJECT_UNSUPPORTED: readonly string[] = [
  '4.4.11',
  '4.6.0',
  '4.3.0',
  '2026.06.0',
  '2025.11.2',
  '3.5.7',
];

describe('docs/03 §1 version gate: accept matrix', () => {
  for (const [token, family, major, minor, patch] of ACCEPT_CASES) {
    it(`accepts ${token} as family ${family}`, () => {
      const gate = gateVersion(token);
      expect(gate.ok).toBe(true);
      if (gate.ok) {
        expect(gate.version.family).toBe(family);
        expect(gate.version.major).toBe(major);
        expect(gate.version.minor).toBe(minor);
        expect(gate.version.patch).toBe(patch);
        expect(gate.version.raw).toBe(token);
      }
    });
  }

  for (const token of REJECT_UNSUPPORTED) {
    it(`rejects ${token} with VERSION_UNSUPPORTED, raw retained`, () => {
      expect(gateVersion(token)).toEqual({
        ok: false,
        code: 'VERSION_UNSUPPORTED',
        rawVersion: token,
      });
    });
  }

  it('rejects a malformed version with VERSION_UNPARSEABLE and retains the raw text', () => {
    expect(gateVersion('not-a-version')).toEqual({
      ok: false,
      code: 'VERSION_UNPARSEABLE',
      rawVersion: 'not-a-version',
    });
    expect(gateVersion('4.x.0')).toEqual({
      ok: false,
      code: 'VERSION_UNPARSEABLE',
      rawVersion: '4.x.0',
    });
  });

  it('rejects a missing version with VERSION_HEADER_MISSING and null rawVersion', () => {
    expect(gateVersion(null)).toEqual({
      ok: false,
      code: 'VERSION_HEADER_MISSING',
      rawVersion: null,
    });
  });
});

describe('docs/03 §1 version gate: token extraction', () => {
  it('extracts the firmware version from a # version payload line, not the API token', () => {
    expect(
      firstVersionToken(
        '# Betaflight / PT-SIM-F405 (PT-SIM) 4.4.11 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
      ),
    ).toBe('4.4.11');
  });

  it('extracts the version from a header value like "Betaflight 4.5.0"', () => {
    expect(firstVersionToken('Betaflight 4.5.0')).toBe('4.5.0');
    expect(firstVersionToken('Betaflight 2026.12.0')).toBe('2026.12.0');
  });

  it('parseBetaflightVersion returns a gated version only for accepted families', () => {
    expect(parseBetaflightVersion('4.5.0')?.family).toBe('4.5');
    expect(parseBetaflightVersion('4.4.11')).toBeNull();
    expect(parseBetaflightVersion('garbage')).toBeNull();
  });
});

describe('docs/03 §1 invariant: the gate runs before any key mapping', () => {
  it('a rejected 4.4 diff all never becomes a RawCliBackup', async () => {
    const text = [
      '# diff all',
      '# version',
      '# Betaflight / PT-SIM-F405 (PT-SIM) 4.4.11 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
      'set motor_poles = 14',
    ].join('\n');
    const snapshot = await parseCliSnapshot(text);
    const gated = gateCliSnapshot(snapshot);
    expect(gated.ok).toBe(false);
    if (!gated.ok && !gated.gate.ok) {
      expect(gated.gate.code).toBe('VERSION_UNSUPPORTED');
      expect(gated.gate.rawVersion).toBe('4.4.11');
    }
  });

  it('a diff all without a # version section is rejected with VERSION_HEADER_MISSING', async () => {
    const snapshot = await parseCliSnapshot('set motor_poles = 14\nset d_roll = 32\n');
    expect(snapshot.rawVersion).toBeNull();
    const gated = gateCliSnapshot(snapshot);
    expect(gated.ok).toBe(false);
    if (!gated.ok && !gated.gate.ok) expect(gated.gate.code).toBe('VERSION_HEADER_MISSING');
  });

  it('a # version section without a parseable version is rejected with VERSION_UNPARSEABLE', async () => {
    const payload = '# Betaflight / PT-SIM-F405 (PT-SIM) broken Nov  1 2026 / 10:00:00 (x) API 12.22';
    const text = ['# version', payload].join('\n');
    const snapshot = await parseCliSnapshot(text);
    const gated = gateCliSnapshot(snapshot);
    expect(gated.ok).toBe(false);
    if (!gated.ok && !gated.gate.ok) {
      expect(gated.gate.code).toBe('VERSION_UNPARSEABLE');
      // The version slot token is retained, not the trailing API version.
      expect(gated.gate.rawVersion).toBe('broken');
    }
  });
});
