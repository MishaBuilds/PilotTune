/**
 * docs/06 §3.3 PR-1 synthetic fixtures: both committed Blackbox fixtures and
 * their matching `diff all` snapshots parse end to end; raw headers and
 * settings are retained; identity pairs verify through the same-session
 * matcher.
 */
import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  digestSha256Hex,
  findCliSetting,
  gateCliSnapshot,
  matchSameSession,
  parseCliSettings,
  parseCliSnapshot,
  TextBlackboxParser,
} from '../src/index.js';
import type { BlackboxLogHeader, RawCliBackup } from '../src/index.js';
import { fixturePath, readFixture, readFixtureMeta } from './helpers/fixtures.js';
import { asChunks, collectEvents } from './helpers/log-text.js';

const MAX_FIXTURE_BYTES = 250 * 1024;

async function parseLog(relative: string): Promise<BlackboxLogHeader> {
  const text = await readFixture(relative);
  const events = await collectEvents(new TextBlackboxParser().parse(asChunks(text, 65536)));
  const first = events[0];
  const last = events[events.length - 1];
  if (first?.type !== 'header') throw new Error(`no header event for ${relative}`);
  if (last?.type !== 'summary') throw new Error(`no summary event for ${relative}`);
  return first.header;
}

async function loadBackup(relative: string): Promise<RawCliBackup> {
  const snapshot = await parseCliSnapshot(await readFixture(relative));
  const gated = gateCliSnapshot(snapshot);
  if (!gated.ok) throw new Error(`gate failed for ${relative}`);
  return gated.backup;
}

for (const family of ['bf-4.5', 'bf-2026.12'] as const) {
  describe(`docs/06 §3.3 committed fixture pair: ${family}`, () => {
    const logRelative = `blackbox/${family}-synthetic-basic.bbl`;
    const diffRelative = `cli/${family}/${family}-synthetic-basic.diff-all.txt`;

    it('fixture files stay under 250 KB with metadata sidecars', async () => {
      for (const relative of [logRelative, diffRelative]) {
        expect(statSync(fixturePath(relative)).size).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
        const meta = await readFixtureMeta(relative);
        expect(meta['provenance']).toBe('synthetic');
        expect(meta['license']).toBe('Apache-2.0');
        expect(typeof meta['generator']).toBe('string');
        expect(meta['verify']).toBeDefined();
      }
    });

    it('meta sha256 matches the actual fixture bytes', async () => {
      for (const relative of [logRelative, diffRelative]) {
        const text = await readFixture(relative);
        const meta = await readFixtureMeta(relative);
        expect(meta['sha256']).toBe(await digestSha256Hex(text));
      }
    });

    it('the .bbl log parses end to end with raw header retention', async () => {
      const header = await parseLog(logRelative);
      expect(header.rawHeaders['Product']).toBe('Betaflight');
      expect(header.rawHeaders['craft_name']).toBeDefined();
      expect(header.rawHeaders['Field names']).toContain('rcCommand[3]');
      expect(header.fieldNames[0]).toBe('time');
      expect(header.fieldNames).toContain('motor[3]');
      expect(header.fieldNames).toHaveLength(15);
      const meta = await readFixtureMeta(logRelative);
      expect(header.version.family).toBe(meta['family']);
    });

    it('frame count and timeline match the generator metadata', async () => {
      const text = await readFixture(logRelative);
      const events = await collectEvents(new TextBlackboxParser().parse(asChunks(text, 65536)));
      const summary = events[events.length - 1];
      const meta = await readFixtureMeta(logRelative);
      if (summary?.type !== 'summary') throw new Error('expected summary');
      expect(summary.summary.totalFrames).toBe(meta['frameCount']);
      expect(summary.summary.firstTimeUs).toBe(0);
      expect(summary.summary.lastTimeUs).toBe(
        ((meta['frameCount'] as number) - 1) * (1000000 / (meta['sampleRateHz'] as number)),
      );
      // Exactly one warning: the embedded G frame (P and S are tolerated).
      expect(summary.summary.issues).toHaveLength(1);
      expect(summary.summary.issues[0]?.code).toBe('MALFORMED_FRAME');
    });

    it('the diff all parses with identity extraction and zero preservation', async () => {
      const backup = await loadBackup(diffRelative);
      expect(backup.kind).toBe('diff-all');
      const meta = await readFixtureMeta(diffRelative);
      const identity = meta['identity'] as Record<string, string>;
      expect(backup.identity.craftName).toBe(identity['craft_name']);
      expect(backup.identity.buildDate).toBe(identity['build_date']);
      expect(backup.identity.gitHash).toBe(identity['git_hash']);
      const settings = parseCliSettings(backup);
      const zeroKeys = meta['zeroValueKeys'] as string[];
      for (const key of zeroKeys) {
        const setting = findCliSetting(settings, key);
        expect(setting?.rawValue).toBe('0');
        expect(setting?.value).toEqual({ kind: 'number', raw: '0', value: 0 });
      }
    });

    it('log identity and firmware family verify against the matching diff all', async () => {
      const backup = await loadBackup(diffRelative);
      const header = await parseLog(logRelative);
      const check = matchSameSession(backup, {
        identity: header.identity,
        family: header.version.family,
      });
      expect(check.status).toBe('verified');
      expect(check.pairVerified).toBe(true);
      expect(check.backupSha256).toBe(backup.sha256);
      expect(check.fields.map((field) => field.match)).toEqual([true, true, true]);
    });
  });
}

describe('docs/06 §3.3 family-specific fixture content', () => {
  it('BF 4.5: d_min_* base and d_* peak keys, jitter 8 with non-zero transition', async () => {
    const settings = parseCliSettings(await loadBackup('cli/bf-4.5/bf-4.5-synthetic-basic.diff-all.txt'));
    expect(findCliSetting(settings, 'd_min_roll')?.value.value).toBe(20);
    expect(findCliSetting(settings, 'd_roll')?.value.value).toBe(32);
    expect(findCliSetting(settings, 'motor_poles')?.value.value).toBe(14);
    expect(findCliSetting(settings, 'feedforward_jitter_factor')?.value.value).toBe(8);
    expect(findCliSetting(settings, 'feedforward_transition')?.value.value).toBe(25);
    expect(findCliSetting(settings, 'feedforward_boost')?.value.value).toBe(0);
    expect(findCliSetting(settings, 'dyn_idle_min_rpm')?.value.value).toBe(0);
  });

  it('BF 2026.12: d_* base and d_max_* peak keys, feedforward = 0, yaw-hold present', async () => {
    const backup = await loadBackup('cli/bf-2026.12/bf-2026.12-synthetic-basic.diff-all.txt');
    expect(backup.version.family).toBe('2026.12+');
    const settings = parseCliSettings(backup);
    expect(findCliSetting(settings, 'd_roll')?.value.value).toBe(20);
    expect(findCliSetting(settings, 'd_max_roll')?.value.value).toBe(32);
    expect(findCliSetting(settings, 'motor_poles')?.value.value).toBe(12);
    expect(findCliSetting(settings, 'feedforward')?.value.value).toBe(0);
    expect(findCliSetting(settings, 'feedforward_yaw_hold_gain')?.value.value).toBe(15);
    expect(findCliSetting(settings, 'feedforward_yaw_hold_time')?.value.value).toBe(20);
  });
});
