/**
 * Raw CLI snapshot / `diff all` parser (docs/03-DATA-CONTRACTS.md section 2).
 *
 * The snapshot is version-agnostic: it keeps the verbatim raw text (line
 * endings preserved), a SHA-256 over the UTF-8 bytes, 1-based numbered lines,
 * the raw version text, and craft identity. Missing values stay null; `0` is
 * a valid value and is never replaced. Identity values are stored raw;
 * comparison-specific trimming lives in the same-session matcher.
 */
import { asciiTrim } from './ascii.js';
import { digestSha256Hex } from './sha256.js';
import type {
  CliBackupKind,
  CliValue,
  CraftIdentity,
  ParsedCliSetting,
  RawCliBackup,
  RawCliLine,
  RawCliSnapshot,
  VersionGateResult,
} from './types.js';
import { firstVersionToken, gateVersion, parseVersionNumbers } from './version-gate.js';

/** `set <key> = <value>` lines of a diff all / dump. Value kept verbatim after the separator. */
const SET_LINE_RE = /^set\s+([A-Za-z0-9_]+)\s*=\s*(.*)$/;

/** `# version` section marker of Betaflight CLI diff output. */
const VERSION_MARKER_RE = /^#\s*version\b/;

/**
 * Payload line after the `# version` marker: `# Betaflight / <board>
 * (<boardName>) <version> <date> / <time> (<hash>) API <api>`. The version is
 * taken from the structured slot after the board parenthetical, never from
 * the trailing API version token.
 */
const VERSION_PAYLOAD_RE = /^#\s*Betaflight\s+\/\s+\S+\s+\([^)]*\)\s+(\S+)/;

const BOARD_NAME_RE = /^#\s*board_name\s+(.+)$/;
const BUILD_DATE_RE = /^#\s*build_date\s+(.+)$/;
const GIT_HASH_RE = /^#\s*git_hash\s+(.+)$/;

/**
 * Split raw text into 1-based numbered lines. The line terminator (\n or
 * \r\n) is not part of `raw`; everything else, including internal whitespace
 * and blank lines, is preserved exactly.
 */
export function splitRawLines(rawText: string): RawCliLine[] {
  const lines: RawCliLine[] = [];
  let start = 0;
  let lineNumber = 1;
  for (let i = 0; i < rawText.length; i++) {
    if (rawText.charCodeAt(i) === 10 /* \n */) {
      let end = i;
      if (end > start && rawText.charCodeAt(end - 1) === 13 /* \r */) end--;
      lines.push({ lineNumber, raw: rawText.slice(start, end) });
      lineNumber++;
      start = i + 1;
    }
  }
  if (start < rawText.length) {
    let end = rawText.length;
    if (rawText.charCodeAt(end - 1) === 13 /* \r */) end--;
    lines.push({ lineNumber, raw: rawText.slice(start, end) });
  }
  return lines;
}

/**
 * Parse a raw CLI value token by shape into the CliValue union.
 * `0` parses as the number 0; numeric-shaped but non-finite tokens fall back
 * to `string` rather than being guessed.
 */
export function parseCliValue(raw: string): CliValue {
  const token = asciiTrim(raw);
  if (/^-?\d+(?:\.\d+)?$/.test(token)) {
    const value = Number(token);
    if (Number.isFinite(value)) {
      return { kind: 'number', raw, value };
    }
    return { kind: 'string', raw, value: token };
  }
  if (token === 'ON') return { kind: 'boolean', raw, value: true };
  if (token === 'OFF') return { kind: 'boolean', raw, value: false };
  if (token !== '' && /^[A-Z0-9_]+$/.test(token)) {
    return { kind: 'enum', raw, value: token };
  }
  return { kind: 'string', raw, value: token };
}

function parseSettingsFromLines(lines: readonly RawCliLine[]): ParsedCliSetting[] {
  const settings: ParsedCliSetting[] = [];
  for (const line of lines) {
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

/** Derive the `set key = value` entries of a snapshot on demand. */
export function parseCliSettings(snapshot: RawCliSnapshot): ParsedCliSetting[] {
  return parseSettingsFromLines(snapshot.lines);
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
 * Kind heuristic: text carrying a `# version`-style header (typical of
 * `diff all` output) is 'diff-all'; anything else is 'unknown'. Kept simple
 * on purpose; the gate does not depend on it.
 */
function detectKind(lines: readonly RawCliLine[]): CliBackupKind {
  for (const line of lines) {
    if (/^#\s*(version|diff)\b/.test(line.raw)) return 'diff-all';
  }
  return 'unknown';
}

/**
 * Raw version text from the `# version` section. Returns the isolated version
 * token when found, the raw payload line when the section exists but no
 * version token can be isolated (retained for the unparseable diagnostic),
 * or null when there is no `# version` section at all.
 */
function extractDiffVersion(lines: readonly RawCliLine[]): string | null {
  const markerIndex = lines.findIndex((line) => VERSION_MARKER_RE.test(line.raw));
  if (markerIndex === -1) return null;
  const markerLine = lines[markerIndex];
  if (markerLine === undefined) return null;
  // "# version 4.5.0" inline form
  const inline = firstVersionToken(markerLine.raw.replace(VERSION_MARKER_RE, ''));
  if (inline !== null) return inline;
  // "# version" followed by the payload line ("# Betaflight / ... 4.5.0 ...")
  for (let i = markerIndex + 1; i < Math.min(markerIndex + 6, lines.length); i++) {
    const line = lines[i];
    if (line === undefined || !line.raw.startsWith('#')) break;
    const payload = VERSION_PAYLOAD_RE.exec(line.raw);
    if (payload !== null) {
      const token = payload[1] ?? '';
      if (parseVersionNumbers(token) !== null) return token;
      // The version slot is not version-shaped; retain the slot text so the
      // unparseable diagnostic keeps the exact source token.
      return token;
    }
  }
  const fallback = lines[markerIndex + 1];
  return fallback !== undefined && fallback.raw.startsWith('#') ? fallback.raw : '';
}

function headerCapture(lines: readonly RawCliLine[], re: RegExp): string | null {
  for (const line of lines) {
    const match = re.exec(line.raw);
    if (match !== null) return match[1] ?? null;
  }
  return null;
}

function emptyToNull(value: string | null): string | null {
  return value === null || value === '' ? null : value;
}

/**
 * Parse a raw CLI text into a version-agnostic snapshot. Async because the
 * SHA-256 uses Web Crypto (`crypto.subtle.digest`).
 */
export async function parseCliSnapshot(rawText: string): Promise<RawCliSnapshot> {
  const lines = splitRawLines(rawText);
  const settings = parseSettingsFromLines(lines);
  const craftNameSetting = findCliSetting(settings, 'craft_name');
  const identity: CraftIdentity = {
    craftName: craftNameSetting === null ? null : craftNameSetting.rawValue,
    buildDate: headerCapture(lines, BUILD_DATE_RE),
    gitHash: headerCapture(lines, GIT_HASH_RE),
  };
  return {
    kind: detectKind(lines),
    rawText,
    sha256: await digestSha256Hex(rawText),
    lines,
    rawVersion: extractDiffVersion(lines),
    identity,
    boardName: emptyToNull(headerCapture(lines, BOARD_NAME_RE)),
  };
}

export type GatedCliBackup =
  | { readonly ok: true; readonly backup: RawCliBackup }
  | { readonly ok: false; readonly gate: VersionGateResult };

/**
 * Run the version gate on a snapshot. On ok, produce the RawCliBackup that
 * versioned adapters and write plans require. Invariant: a non-null
 * `rawVersion` implies a `# version` marker, which also makes the kind
 * heuristic report 'diff-all', so forcing kind here never upgrades a dump.
 */
export function gateCliSnapshot(snapshot: RawCliSnapshot): GatedCliBackup {
  const gate = gateVersion(snapshot.rawVersion);
  if (!gate.ok) return { ok: false, gate };
  return { ok: true, backup: { ...snapshot, kind: 'diff-all', version: gate.version } };
}
