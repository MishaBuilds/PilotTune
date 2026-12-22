import { describe, expect, it } from 'vitest';
import {
  gateCliSnapshot,
  matchSameSession,
  parseCliSnapshot,
  stickFirstSameSession,
} from '../src/index.js';
import type { LogIdentitySource, RawCliBackup } from '../src/index.js';

interface DiffOpts {
  readonly version?: string;
  readonly craft?: string | null;
  readonly build?: string | null;
  readonly git?: string | null;
}

function diffWith(opts: DiffOpts = {}): string {
  const version = opts.version ?? '4.5.0';
  const lines = [
    '# diff all',
    '# version',
    `# Betaflight / PT-SIM-F405 (PT-SIM) ${version} Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22`,
  ];
  if (opts.build !== null) lines.push(`# build_date ${opts.build ?? '2026-11-01T10:00:00Z'}`);
  if (opts.git !== null) lines.push(`# git_hash ${opts.git ?? 'pt4n5y0'}`);
  if (opts.craft !== null) lines.push(`set craft_name = ${opts.craft ?? 'PT-SYN-A'}`);
  lines.push('set motor_poles = 14');
  return lines.join('\n');
}

async function backupFromDiff(opts: DiffOpts = {}): Promise<RawCliBackup> {
  const snapshot = await parseCliSnapshot(diffWith(opts));
  const gated = gateCliSnapshot(snapshot);
  if (!gated.ok) throw new Error('gate failed unexpectedly');
  return gated.backup;
}

interface LogOpts {
  readonly family?: LogIdentitySource['family'];
  readonly craft?: string | null;
  readonly build?: string | null;
  readonly git?: string | null;
}

function logIdentityWith(opts: LogOpts = {}): LogIdentitySource {
  return {
    family: opts.family ?? '4.5',
    identity: {
      craftName: opts.craft === undefined ? 'PT-SYN-A' : opts.craft,
      buildDate: opts.build === undefined ? '2026-11-01T10:00:00Z' : opts.build,
      gitHash: opts.git === undefined ? 'pt4n5y0' : opts.git,
    },
  };
}

describe('docs/03 §3 rule 6: verified requires no contradictions and >= 1 comparable field', () => {
  it('matching identity and family yields verified with pairVerified true', async () => {
    const backup = await backupFromDiff();
    const check = matchSameSession(backup, logIdentityWith());
    expect(check.status).toBe('verified');
    expect(check.pairVerified).toBe(true);
    expect(check.backupSha256).toBe(backup.sha256);
    expect(check.backupFirmware).toBe('4.5');
    expect(check.logFirmware).toBe('4.5');
    expect(check.fields.map((field) => [field.field, field.match])).toEqual([
      ['craftName', true],
      ['buildDate', true],
      ['gitHash', true],
    ]);
  });
});

describe('docs/03 §3 rule 4: any both-present unequal field yields mismatch', () => {
  const MISMATCH_CASES: ReadonlyArray<
    readonly [string, LogOpts, 0 | 1 | 2]
  > = [
    ['craftName', { craft: 'PT-SYN-B' }, 0],
    ['buildDate', { build: '2026-11-02T10:00:00Z' }, 1],
    ['gitHash', { git: 'otherhash' }, 2],
  ];

  for (const [field, logOpts, index] of MISMATCH_CASES) {
    it(`a ${field} mismatch blocks verification`, async () => {
      const backup = await backupFromDiff();
      const check = matchSameSession(backup, logIdentityWith(logOpts));
      expect(check.status).toBe('mismatch');
      expect(check.pairVerified).toBe(false);
      expect(check.fields[index]?.match).toBe(false);
    });
  }

  it('craft_name and build_date compare case-sensitively', async () => {
    const backup = await backupFromDiff();
    expect(matchSameSession(backup, logIdentityWith({ craft: 'pt-syn-a' })).status).toBe('mismatch');
    expect(
      matchSameSession(backup, logIdentityWith({ build: '2026-11-01t10:00:00z' })).status,
    ).toBe('mismatch');
  });
});

describe('docs/03 §3 rule 2: trim outer ASCII whitespace, preserve internal, lowercase git hash', () => {
  it('outer whitespace is trimmed before comparison; raw tokens are stored as written', async () => {
    // The separator whitespace after '=' is not part of the token; trailing
    // whitespace is preserved in the stored raw value.
    const backup = await backupFromDiff({ craft: 'PT-SYN-A  ', git: '  pt4n5y0  ' });
    expect(backup.identity.craftName).toBe('PT-SYN-A  ');
    const check = matchSameSession(backup, logIdentityWith());
    expect(check.status).toBe('verified');
  });

  it('internal whitespace is preserved, so "PT  SYN" != "PT SYN"', async () => {
    const backup = await backupFromDiff({ craft: 'PT  SYN-A' });
    const check = matchSameSession(backup, logIdentityWith({ craft: 'PT SYN-A' }));
    expect(check.status).toBe('mismatch');
  });

  it('git hash comparison is case-insensitive', async () => {
    const backup = await backupFromDiff({ git: 'PT4N5Y0' });
    const check = matchSameSession(backup, logIdentityWith({ git: 'pt4n5y0' }));
    expect(check.status).toBe('verified');
    expect(check.fields[2]?.match).toBe(true);
  });
});

describe('docs/03 §3 rule 3: firmware family match is required', () => {
  it('different families yield firmware-mismatch even with matching identity', async () => {
    const backup = await backupFromDiff();
    const check = matchSameSession(backup, logIdentityWith({ family: '2026.12+' }));
    expect(check.status).toBe('firmware-mismatch');
    expect(check.pairVerified).toBe(false);
    expect(check.logFirmware).toBe('2026.12+');
  });
});

describe('docs/03 §3 rule 5: zero comparable fields yields insufficient-identity', () => {
  it('all identity fields missing on both sides', async () => {
    const backup = await backupFromDiff({ craft: null, build: null, git: null });
    const check = matchSameSession(backup, logIdentityWith({ craft: null, build: null, git: null }));
    expect(check.status).toBe('insufficient-identity');
    expect(check.pairVerified).toBe(false);
    expect(check.fields.every((field) => field.match === null)).toBe(true);
  });

  it('one-sided fields (backup craft only, log build only) have no comparable pair', async () => {
    const backup = await backupFromDiff({ build: null, git: null });
    const check = matchSameSession(backup, logIdentityWith({ craft: null, git: null }));
    expect(check.status).toBe('insufficient-identity');
  });

  it('one comparable field is enough when nothing contradicts', async () => {
    const backup = await backupFromDiff({ build: null, git: null });
    const check = matchSameSession(backup, logIdentityWith({ build: null, git: null }));
    expect(check.status).toBe('verified');
    expect(check.fields[1]?.match).toBeNull();
    expect(check.fields[2]?.match).toBeNull();
  });
});

describe('docs/03 §3 rule 1: missing backup status', () => {
  it('a null backup yields missing-backup with null hash and firmware', () => {
    const check = matchSameSession(null, logIdentityWith());
    expect(check.status).toBe('missing-backup');
    expect(check.backupSha256).toBeNull();
    expect(check.backupFirmware).toBeNull();
    expect(check.logFirmware).toBe('4.5');
    expect(check.pairVerified).toBe(false);
    expect(check.fields).toEqual([]);
  });
});

describe('docs/03 §3 rule 9: Stick-First is not a pair verification', () => {
  it('stickFirstSameSession reports not-applicable with backup hash retained', async () => {
    const backup = await backupFromDiff();
    const check = stickFirstSameSession(backup);
    expect(check.status).toBe('not-applicable-stick-first');
    expect(check.pairVerified).toBe(false);
    expect(check.backupSha256).toBe(backup.sha256);
    expect(check.backupFirmware).toBe('4.5');
    expect(check.logFirmware).toBeNull();
    expect(check.fields).toEqual([]);
  });
});
