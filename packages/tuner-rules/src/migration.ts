/**
 * BF 4.5 <-> 2025.12 / 2026.12+ `diff all` migration wizard.
 *
 * Deterministic, zero-safety (`0` is a real value, checked with
 * `Number.isFinite`), and profile-aware: `profile N` / `rateprofile N`
 * sections are kept so a PID or rates setting never loses its owner.
 *
 * The D-term mapping is a value move, not a rename-only swap:
 * - 4.5:          base (floor) = d_min_<axis>, peak = d_<axis>
 * - 2025.12+:     base (floor) = d_<axis>,     peak (D Max) = d_max_<axis>
 *
 * With Dynamic D off (4.5 `d_min_<axis> === 0`) a naive swap would move the
 * active `d_<axis>` into `d_max_<axis>` and leave `d_<axis>` at zero. The
 * migration keeps the active D in `d_<axis>` and writes `d_max_<axis> = 0`.
 *
 * Anything not confirmed is never dropped silently and never renamed by
 * guess: it lands in `needsManualReview` (or `removed`) with the original
 * line preserved as a comment in the generated CLI script.
 */
import { AXES, FF_KEYS } from './adapters.js';
import { asciiTrim } from './ascii.js';
import type { Axis3, BetaflightFamily } from './types.js';

const SET_LINE_RE = /^set\s+([A-Za-z0-9_]+)\s*=\s*(.*)$/;
const PROFILE_RE = /^profile\s+(\d+)\s*$/;
const RATEPROFILE_RE = /^rateprofile\s+(\d+)\s*$/;
const SECTION_COMMENT_RE = /^#\s*(profile|rateprofile)\s+(\d+)\s*$/;
const MASTER_COMMENT_RE = /^#\s*master\b/;
const VERSION_MARKER_RE = /^#\s*version\b/;
const VERSION_PAYLOAD_RE = /^#\s*Betaflight\s+\/\s+\S+\s+\([^)]*\)\s+(\S+)/;
const VERSION_TOKEN_RE = /(?<![0-9A-Za-z_.])(\d{1,4}\.\d{1,2}(?:\.\d{1,4})?)(?![0-9.])/;
const VERSION_SHAPE_RE = /^(\d{1,4})\.(\d{1,2})(?:\.(\d{1,4}))?$/;

/** One migrated CLI fact, grouped by the table it appears in. */
export interface MigrationEntry {
  readonly section: string;
  readonly key: string;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly message: string;
}

/** Full wizard result. `ok: false` means nothing may be pasted. */
export interface MigrationResult {
  readonly ok: boolean;
  readonly error: string | null;
  readonly from: BetaflightFamily;
  readonly to: BetaflightFamily;
  readonly sourceVersion: string | null;
  readonly sourceFamily: BetaflightFamily | null;
  readonly headerWarnings: readonly string[];
  readonly warnings: readonly string[];
  readonly renamed: readonly MigrationEntry[];
  readonly removed: readonly MigrationEntry[];
  readonly needsManualReview: readonly MigrationEntry[];
  readonly changedDefaultsInfo: readonly MigrationEntry[];
  /** Migrated CLI lines, comments included, in source order. */
  readonly convertedLines: readonly string[];
  /** Ready-to-paste CLI block. It never contains `save`. */
  readonly cliScript: string;
}

export interface MigrationOptions {
  readonly from: BetaflightFamily;
  readonly to: BetaflightFamily;
}

interface SourceSetting {
  readonly key: string;
  readonly rawValue: string;
  readonly section: string;
  readonly lineIndex: number;
}

function familyForVersionToken(token: string | null): BetaflightFamily | null {
  if (token === null) return null;
  const match = VERSION_SHAPE_RE.exec(token);
  if (match === null) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return null;
  if (major === 4) return minor === 5 ? '4.5' : null;
  if (major === 2025) return minor === 12 ? '2025.12' : null;
  if (major === 2026) return minor === 12 ? '2026.12+' : null;
  if (major >= 2027) return '2026.12+';
  return null;
}

/** Version token of a `diff all` header, or null when absent/unreadable. */
export function diffAllVersionToken(text: string): string | null {
  const lines = text.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => VERSION_MARKER_RE.test(line));
  if (markerIndex === -1) return null;
  const markerLine = lines[markerIndex] ?? '';
  const inline = VERSION_TOKEN_RE.exec(markerLine.replace(VERSION_MARKER_RE, ''));
  if (inline !== null) return inline[1] ?? null;
  for (let i = markerIndex + 1; i < Math.min(markerIndex + 6, lines.length); i++) {
    const line = lines[i] ?? '';
    if (!line.startsWith('#')) break;
    const payload = VERSION_PAYLOAD_RE.exec(line);
    if (payload !== null) return payload[1] ?? null;
  }
  return null;
}

/** Gated family of a `diff all` text, or null when the version is unknown. */
export function diffAllFamily(text: string): BetaflightFamily | null {
  return familyForVersionToken(diffAllVersionToken(text));
}

function sectionFromLine(raw: string): string | null {
  const trimmed = asciiTrim(raw);
  const profile = PROFILE_RE.exec(trimmed);
  if (profile !== null) return `profile ${profile[1] ?? ''}`;
  const rateprofile = RATEPROFILE_RE.exec(trimmed);
  if (rateprofile !== null) return `rateprofile ${rateprofile[1] ?? ''}`;
  const sectionComment = SECTION_COMMENT_RE.exec(trimmed);
  if (sectionComment !== null) return `${sectionComment[1] ?? ''} ${sectionComment[2] ?? ''}`;
  if (MASTER_COMMENT_RE.test(trimmed)) return 'master';
  return null;
}

function isModern(family: BetaflightFamily): boolean {
  return family !== '4.5';
}

function numeric(raw: string): number | null {
  const value = Number(asciiTrim(raw));
  return Number.isFinite(value) ? value : null;
}

function emptyResult(
  from: BetaflightFamily,
  to: BetaflightFamily,
  sourceVersion: string | null,
  sourceFamily: BetaflightFamily | null,
  error: string,
): MigrationResult {
  return {
    ok: false,
    error,
    from,
    to,
    sourceVersion,
    sourceFamily,
    headerWarnings: [],
    warnings: [],
    renamed: [],
    removed: [],
    needsManualReview: [],
    changedDefaultsInfo: [],
    convertedLines: [],
    cliScript: '',
  };
}

function entry(
  section: string,
  key: string,
  oldValue: string | null,
  newValue: string | null,
  message: string,
): MigrationEntry {
  return { section, key, oldValue, newValue, message };
}

/**
 * Migrate one `diff all` text. Only BF 4.5 <-> 2025.12/2026.12+ is supported.
 * A source version that does not match `from` is a hard error: 4.5 rules are
 * never applied to a 2025.12 dump.
 */
export function migrateDiffAll(text: string, options: MigrationOptions): MigrationResult {
  const { from, to } = options;
  const sourceVersion = diffAllVersionToken(text);
  const sourceFamily = familyForVersionToken(sourceVersion);

  if (from === to) {
    return emptyResult(from, to, sourceVersion, sourceFamily, 'Source and target firmware are the same; pick a different target.');
  }
  const supported =
    (from === '4.5' && isModern(to)) || (isModern(from) && to === '4.5');
  if (!supported) {
    return emptyResult(
      from,
      to,
      sourceVersion,
      sourceFamily,
      'Only BF 4.5 <-> 2025.12/2026.12+ migration is supported.',
    );
  }
  if (sourceVersion === null) {
    return emptyResult(
      from,
      to,
      sourceVersion,
      sourceFamily,
      'No `# version` header found. Paste the full `diff all` output so the source firmware can be checked.',
    );
  }
  if (sourceFamily !== from) {
    return emptyResult(
      from,
      to,
      sourceVersion,
      sourceFamily,
      `Source version ${sourceVersion} is ${sourceFamily ?? 'unsupported'}, not the selected ${from}. Rules for ${from} were not applied.`,
    );
  }

  const forward = from === '4.5';
  const renamed: MigrationEntry[] = [];
  const removed: MigrationEntry[] = [];
  const manual: MigrationEntry[] = [];
  const defaults: MigrationEntry[] = [];
  const warnings: string[] = [];

  const lines = text.split(/\r?\n/);
  const settings: SourceSetting[] = [];
  const settingBySectionKey = new Map<string, SourceSetting>();

  let scanSection = 'master';
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index] ?? '';
    const section = sectionFromLine(raw);
    if (section !== null) {
      scanSection = section;
      continue;
    }
    const match = SET_LINE_RE.exec(asciiTrim(raw));
    if (match === null) continue;
    const key = match[1];
    if (key === undefined) continue;
    const setting: SourceSetting = { key, rawValue: match[2] ?? '', section: scanSection, lineIndex: index };
    settings.push(setting);
    const mapKey = `${scanSection}\u0000${key}`;
    if (!settingBySectionKey.has(mapKey)) settingBySectionKey.set(mapKey, setting);
  }

  const read = (section: string, key: string): SourceSetting | null =>
    settingBySectionKey.get(`${section}\u0000${key}`) ?? null;

  const out: string[] = [];
  const handledDPairs = new Set<string>();

  const pushReview = (section: string, raw: string, message: string): void => {
    out.push(`# REVIEW (${section}): ${raw}`);
    out.push(`#   ${message}`);
  };

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index] ?? '';
    const trimmed = asciiTrim(raw);

    if (trimmed === '') continue;
    if (/^save\s*$/.test(trimmed)) {
      warnings.push('The source contained `save`; it was removed. Paste, review, then save yourself.');
      continue;
    }
    if (sectionFromLine(raw) !== null) {
      out.push(raw);
      continue;
    }
    const match = SET_LINE_RE.exec(trimmed);
    if (match === null) {
      out.push(raw);
      continue;
    }

    const key = match[1] ?? '';
    const rawValue = match[2] ?? '';
    const section = settings.find((setting) => setting.lineIndex === index)?.section ?? 'master';
    const sectionLabel = section;

    const dMatch = /^(d_min_|d_max_|d_)(roll|pitch|yaw)$/.exec(key);
    if (dMatch !== null) {
      const prefix = dMatch[1] ?? '';
      const axis = (dMatch[2] ?? '') as Axis3;
      if (!AXES.includes(axis)) {
        out.push(raw);
        continue;
      }
      const pairId = `${section}\u0000${axis}\u0000d`;
      const baseKey = forward ? `d_min_${axis}` : `d_${axis}`;
      const peakKey = forward ? `d_${axis}` : `d_max_${axis}`;
      if (prefix === (forward ? 'd_max_' : 'd_min_')) {
        manual.push(
          entry(sectionLabel, key, rawValue, null, `${key} belongs to the other firmware family. Check this dump and the D pair manually.`),
        );
        pushReview(sectionLabel, raw, 'Unexpected D key for this firmware family; not migrated.');
        continue;
      }
      if (handledDPairs.has(pairId)) continue;
      handledDPairs.add(pairId);

      const base = read(section, baseKey);
      const peak = read(section, peakKey);
      if (base === null || peak === null) {
        manual.push(
          entry(
            sectionLabel,
            `${baseKey} / ${peakKey}`,
            `${baseKey}=${base?.rawValue ?? 'absent'}, ${peakKey}=${peak?.rawValue ?? 'absent'}`,
            null,
            'Only one key of the D pair is in the diff. The other may equal its default and be omitted. Run `dump all` or check the D pair by hand.',
          ),
        );
        pushReview(sectionLabel, raw, 'Incomplete D pair; run `dump all` or verify both D values manually.');
        continue;
      }

      const baseValue = numeric(base.rawValue);
      const peakValue = numeric(peak.rawValue);
      if (baseValue === null || peakValue === null || baseValue < 0 || peakValue < 0) {
        manual.push(
          entry(
            sectionLabel,
            `${baseKey} / ${peakKey}`,
            `${baseKey}=${base.rawValue}, ${peakKey}=${peak.rawValue}`,
            null,
            'The D pair is not a finite non-negative number. Nothing was migrated.',
          ),
        );
        pushReview(sectionLabel, raw, 'Non-numeric or negative D value; not migrated.');
        continue;
      }

      if (forward) {
        if (baseValue === 0) {
          out.push(`set d_${axis} = ${peak.rawValue}`);
          out.push(`set d_max_${axis} = 0`);
          renamed.push(
            entry(
              sectionLabel,
              `d_${axis} / d_max_${axis}`,
              `d_min_${axis}=${base.rawValue}, d_${axis}=${peak.rawValue}`,
              `d_${axis}=${peak.rawValue}, d_max_${axis}=0`,
              'Dynamic D was off; naive swap would zero out active D!',
            ),
          );
        } else {
          out.push(`set d_${axis} = ${base.rawValue}`);
          out.push(`set d_max_${axis} = ${peak.rawValue}`);
          renamed.push(
            entry(
              sectionLabel,
              `d_${axis} / d_max_${axis}`,
              `d_min_${axis}=${base.rawValue}, d_${axis}=${peak.rawValue}`,
              `d_${axis}=${base.rawValue}, d_max_${axis}=${peak.rawValue}`,
              'Base D (floor) moves to d_*; peak D moves to d_max_*.',
            ),
          );
        }
      } else if (peakValue === 0) {
        out.push(`set d_min_${axis} = 0`);
        out.push(`set d_${axis} = ${base.rawValue}`);
        renamed.push(
          entry(
            sectionLabel,
            `d_min_${axis} / d_${axis}`,
            `d_${axis}=${base.rawValue}, d_max_${axis}=${peak.rawValue}`,
            `d_min_${axis}=0, d_${axis}=${base.rawValue}`,
            'D Max was off; the active D stays in d_* and is not zeroed.',
          ),
        );
      } else {
        out.push(`set d_min_${axis} = ${base.rawValue}`);
        out.push(`set d_${axis} = ${peak.rawValue}`);
        renamed.push(
          entry(
            sectionLabel,
            `d_min_${axis} / d_${axis}`,
            `d_${axis}=${base.rawValue}, d_max_${axis}=${peak.rawValue}`,
            `d_min_${axis}=${base.rawValue}, d_${axis}=${peak.rawValue}`,
            'Base D (floor) moves to d_min_*; D Max moves to d_*.',
          ),
        );
      }
      continue;
    }

    if (forward && key === 'debug_mode' && asciiTrim(rawValue) === 'GYRO_SCALED') {
      removed.push(
        entry(sectionLabel, key, rawValue, null, 'debug_mode = GYRO_SCALED was removed in 2025.12+.'),
      );
      manual.push(
        entry(
          sectionLabel,
          key,
          rawValue,
          null,
          'GYRO_SCALED no longer exists. In 2025.12+ MULTI_GYRO_SCALED is the replacement; it is not substituted automatically, so review it manually.',
        ),
      );
      out.push(`# REMOVED in 2025.12+: ${raw}`);
      continue;
    }

    if (/align/i.test(key)) {
      manual.push(
        entry(
          sectionLabel,
          key,
          rawValue,
          null,
          'Gyro/board alignment and runtime alignment are [VERIFY] across families. Confirm the physical orientation after the upgrade.',
        ),
      );
      out.push(`# REVIEW [VERIFY] (${sectionLabel}): ${raw}`);
      continue;
    }

    const rename =
      forward && key === 'simplified_dmax_gain'
        ? { next: 'simplified_d_max_gain', note: 'Key renamed between families.' }
        : !forward && key === 'simplified_d_max_gain'
          ? { next: 'simplified_dmax_gain', note: 'Key renamed between families.' }
          : forward && key === 'dshot_idle_value'
            ? { next: 'motor_idle', note: 'Renamed. Default 550 (700 on brushed) applies only when the key is absent; the pasted value is kept.' }
            : !forward && key === 'motor_idle'
              ? { next: 'dshot_idle_value', note: 'Renamed. Default 550 (700 on brushed) applies only when the key is absent; the pasted value is kept.' }
              : null;

    const wrongSideKey =
      (forward && (key === 'simplified_d_max_gain' || key === 'motor_idle')) ||
      (!forward && (key === 'simplified_dmax_gain' || key === 'dshot_idle_value'));
    if (wrongSideKey) {
      manual.push(
        entry(sectionLabel, key, rawValue, null, `${key} belongs to the other firmware family. Check whether this dump is mixed-version.`),
      );
      pushReview(sectionLabel, raw, 'Unexpected key for this firmware family; not renamed.');
      continue;
    }

    if (rename !== null) {
      out.push(`set ${rename.next} = ${rawValue}`);
      renamed.push(entry(sectionLabel, `${key} -> ${rename.next}`, rawValue, rawValue, rename.note));
      continue;
    }

    out.push(raw);
  }

  // Feedforward defaults and the jitter/transition conflict are profile-scoped.
  const ffSmooth = FF_KEYS.smoothFactor;
  const ffAveraging = FF_KEYS.averaging;
  const ffJitter = FF_KEYS.jitterFactor;
  const ffTransition = FF_KEYS.transition;

  for (const key of [ffSmooth, ffAveraging]) {
    const hits = settings.filter((setting) => setting.key === key);
    const first = hits[0] ?? null;
    if (first === null) {
      defaults.push(
        entry(
          'all profiles',
          key,
          'absent',
          forward ? (key === ffSmooth ? '65' : '2_POINT') : key === ffSmooth ? '25' : 'OFF',
          forward
            ? key === ffSmooth
              ? 'Default changed from 25 (4.5) to 65 (2025.12+).'
              : 'Default changed from OFF (4.5) to 2_POINT (2025.12+).'
            : key === ffSmooth
              ? 'Default changed from 65 (2025.12+) to 25 (4.5).'
              : 'Default changed from 2_POINT (2025.12+) to OFF (4.5).',
        ),
      );
      continue;
    }
    for (const hit of hits) {
      defaults.push(
        entry(
          hit.section,
          key,
          hit.rawValue,
          hit.rawValue,
          forward
            ? key === ffSmooth
              ? 'Carried from 4.5. Default is now 65, not 25.'
              : 'Carried from 4.5. Default is now 2_POINT, not OFF.'
            : key === ffSmooth
              ? 'Carried to 4.5. Default is now 25, not 65.'
              : 'Carried to 4.5. Default is now OFF, not 2_POINT.',
        ),
      );
    }
  }

  const conflictSections = new Set<string>();
  for (const setting of settings) {
    if (setting.key !== ffJitter) continue;
    const jitter = numeric(setting.rawValue);
    const transitionSetting = read(setting.section, ffTransition);
    const transition = transitionSetting === null ? null : numeric(transitionSetting.rawValue);
    if (jitter !== null && jitter > 0 && transition !== null && transition > 0 && !conflictSections.has(setting.section)) {
      conflictSections.add(setting.section);
      warnings.push(
        `${setting.section}: feedforward_jitter_factor = ${setting.rawValue} and feedforward_transition = ${transitionSetting?.rawValue ?? ''} are both active. Recommended: set feedforward_transition = 0.`,
      );
    }
  }

  const headerWarnings: string[] = [];
  if (to === '2026.12+') {
    headerWarnings.push(
      'Upgrading to 2026.12 resets settings to defaults. Re-apply this script after the upgrade.',
    );
    headerWarnings.push(
      'The 2026.12 PID tab shows physical units, not raw CLI values. Do not confuse the two ([VERIFY] raw CLI mapping).',
    );
  }
  if (forward) {
    headerWarnings.push('D-term values were moved (not just renamed). Review every d_* / d_max_* line.');
  } else {
    headerWarnings.push('D-term values were moved back to the 4.5 d_min_* / d_* layout. Review every line.');
  }

  const cliScript = [
    `# PilotTune migration: BF ${from} -> BF ${to}`,
    '# Save a full backup first & review every flagged line before pasting!',
    `# Source version: ${sourceVersion}`,
    ...headerWarnings.map((warning) => `# WARNING: ${warning}`),
    ...warnings.map((warning) => `# WARNING: ${warning}`),
    ...out,
    '# Manual review is required for every line marked REVIEW/REMOVED.',
    '# When you are done reviewing: save',
  ].join('\n');

  return {
    ok: true,
    error: null,
    from,
    to,
    sourceVersion,
    sourceFamily,
    headerWarnings,
    warnings,
    renamed,
    removed,
    needsManualReview: manual,
    changedDefaultsInfo: defaults,
    convertedLines: out,
    cliScript,
  };
}
