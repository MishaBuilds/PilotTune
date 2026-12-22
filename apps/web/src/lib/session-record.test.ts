/**
 * SessionRecordV1 assembly and PilotTuneProjectV1 round-trip through
 * `validateProjectJson`: full-loop and stick-first completeness, zero
 * preservation, and unsupported schema rejection.
 */
import { gateCliSnapshot, parseCliSnapshot } from '@pilottune/bb-parser';
import { buildRawStickStream, stickCaptureRecordFromStream } from '@pilottune/stick-capture';
import {
  buildChangePlan,
  buildStickFirstAudit,
  matchSameSession,
  validateProjectJson,
  type RawCliBackup,
  type StickCaptureRecord,
} from '@pilottune/tuner-rules';
import { describe, expect, it } from 'vitest';
import { assembleSessionRecord, buildProjectExport } from './session-record.js';

const DIFF_TEXT = [
  '# diff all',
  '# version',
  '# Betaflight / PT-SIM (PT-SIM) 4.5.0 Nov  1 2026 / 10:00:00 (pt4n5y0) API 12.22',
  '# board_name PT-SIM',
  '# build_date 2026-11-01T10:00:00Z',
  '# git_hash pt4n5y0',
  'set craft_name = PT-SYN-A',
  'set motor_poles = 14',
  'set camera_angle = 0',
  'set d_min_roll = 20',
  'set d_roll = 32',
  'set feedforward_jitter_factor = 8',
  'set feedforward_transition = 25',
  'set feedforward_boost = 0',
  '',
].join('\n');

async function gatedBackup(): Promise<RawCliBackup> {
  const snapshot = await parseCliSnapshot(DIFF_TEXT);
  const gated = gateCliSnapshot(snapshot);
  if (!gated.ok) throw new Error('fixture backup must gate');
  return gated.backup;
}

function captureRecord(): StickCaptureRecord {
  const n = 120;
  const stream = buildRawStickStream(
    'gamepad',
    Array.from({ length: n }, (_, i) => i / 60),
    new Array<number>(n).fill(0.05),
    new Array<number>(n).fill(-0.05),
    new Array<number>(n).fill(0),
    new Array<number>(n).fill(0.4),
  );
  return stickCaptureRecordFromStream(stream, {
    id: 'cap-1',
    capturedAt: '2026-12-22T12:00:00.000Z',
    deviceLabel: null,
  });
}

describe('session record assembly and project validation', () => {
  it('assembles a full-loop session that round-trips validateProjectJson', async () => {
    const backup = await gatedBackup();
    const record = assembleSessionRecord({
      mode: 'full-loop',
      profile: '5-inch-freestyle',
      createdAt: '2026-12-22T12:00:00.000Z',
      logReference: {
        fileName: 'flight.bbl',
        byteLength: 1024,
        sha256: 'a'.repeat(64),
      },
      backup,
      sameSession: matchSameSession(backup, {
        identity: backup.identity,
        family: backup.version.family,
      }),
      hardwareAudit: null,
      stickFirstAudit: null,
      stickCapture: null,
      questionnaire: null,
      segments: [],
      metrics: null,
      dspReports: [],
      mechanicalHealth: null,
      plan: null,
    });
    expect(record.id).toBe('session-full-loop-' + backup.sha256.slice(0, 12));
    const exportBundle = buildProjectExport([record], '0.1.0', '2026-12-22T12:00:00.000Z');
    expect(exportBundle.privacyWarning).toContain('raw diff all backup');
    const parsed = JSON.parse(exportBundle.jsonText) as unknown;
    const result = validateProjectJson(parsed);
    expect(result.ok).toBe(true);
  });

  it('builds a stick-first plan and rejects a session missing the capture', async () => {
    const backup = await gatedBackup();
    const planResult = buildChangePlan({
      backup,
      mode: 'stick-first',
      profile: 'tinywhoop-1s',
      createdAt: '2026-12-22T12:00:00.000Z',
      logIdentity: null,
      metrics: null,
      dspReports: [],
      segments: [],
      mechanicalHealth: null,
      stickFirstAudit: buildStickFirstAudit(backup),
      stickCapture: captureRecord(),
      questionnaire: {
        schemaVersion: 1,
        answers: [{ id: 'propwash', severity: 'mild', notes: null }],
        goals: ['indoor-control'],
        otherNotes: null,
      },
    });
    expect(planResult.ok).toBe(true);
    if (!planResult.ok) return;
    const plan = planResult.plan;
    // The FF conflict rule must reset transition to the raw zero token.
    const transition = plan.deltas.find((delta) => delta.key === 'feedforward_transition');
    expect(transition?.newValue).toBe('0');

    const base = {
      mode: 'stick-first' as const,
      profile: 'tinywhoop-1s' as const,
      createdAt: '2026-12-22T12:00:00.000Z',
      logReference: null,
      backup,
      sameSession: plan.sameSession,
      hardwareAudit: plan.hardwareAudit,
      stickFirstAudit: plan.stickFirstAudit,
      questionnaire: plan === null ? null : { schemaVersion: 1 as const, answers: [], goals: [], otherNotes: null },
      segments: [],
      metrics: null,
      dspReports: [],
      mechanicalHealth: plan.mechanicalHealth,
      plan,
    };
    const complete = assembleSessionRecord({ ...base, stickCapture: captureRecord() });
    expect(validateProjectJson(JSON.parse(JSON.stringify({ schemaVersion: 1, appVersion: '0.1.0', exportedAt: '2026-12-22T12:00:00.000Z', sessions: [complete] }))).ok).toBe(true);

    const incomplete = assembleSessionRecord({ ...base, stickCapture: null });
    const rejected = validateProjectJson(
      JSON.parse(
        JSON.stringify({
          schemaVersion: 1,
          appVersion: '0.1.0',
          exportedAt: '2026-12-22T12:00:00.000Z',
          sessions: [incomplete],
        }),
      ),
    );
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.code).toBe('INVALID_PROJECT');
      expect(rejected.message).toContain('stick-first session with a plan requires');
    }
  });

  it('rejects an unsupported schema version without partial import', async () => {
    const result = validateProjectJson({ schemaVersion: 2, appVersion: '0.2.0', exportedAt: 'x', sessions: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION');
    const missing = validateProjectJson({ appVersion: '0.1.0', exportedAt: 'x', sessions: [] });
    expect(missing.ok).toBe(false);
  });
});
